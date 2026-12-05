"""Walk-forward engine lab: replay 9 rule-sets over 2019-20..2025-26 rounds.

Reads raw season CSVs, refits the live predictor per round date, rebuilds the
ranking rows and form sidecar, then runs the real selection / tickets / bank
code for every rule-set with walk-forward learning and the bet-type guard.
Outputs live only under data/raw/lab/ (gitignored). Nothing here writes to
picks/, web/public/data/engine/ or any committed data path.

Usage::

    python -m pipeline.engine.lab --out data/raw/lab [--limit N] [--resume]
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
from collections import Counter, defaultdict
from contextlib import contextmanager
from pathlib import Path

import numpy as np

from .. import descriptive, ranking
from ..config import RAW_DIR, load_divisions, season_code
from ..fixtures import Fixture
from ..markets import MARKET_BY_ID
from ..model import live
from ..parse import parse_season_csv
from ..picks import read_results
from . import bank, config, learning, selection, tickets
from .rulesets import LIVE_NAME, PROMOTION_RULE, RULESETS, RULESET_BY_NAME

# Chosen once in the committed model backtest (pipeline/model/decisions.json).
_DECISIONS_PATH = Path(__file__).resolve().parent.parent / "model" / "decisions.json"
_DECISIONS = json.loads(_DECISIONS_PATH.read_text(encoding="utf-8"))
HALF_LIFE_DAYS = float(_DECISIONS["hyperparameters"]["best"]["half_life_days"])
K = float(_DECISIONS["hyperparameters"]["best"]["k"])

BANK_START = config.INITIAL_BANKROLL
BOOTSTRAP_RESAMPLES = 2000
BOOTSTRAP_SEED = 20261203
PROMOTION_SINGLES_PP = 0.01
PROMOTION_BOOTSTRAP_P = 0.90
PROMOTION_DRAWDOWN_PP = 0.05
TUNE_STARTS = (2019, 2020, 2021, 2022)
HOLDOUT_STARTS = (2023, 2024, 2025)
TICKET_TYPES = ("Sure", "Medium", "Lucky")

_ODDS_RESULT = {"1": ("AvgH", "B365H"), "X": ("AvgD", "B365D"), "2": ("AvgA", "B365A")}


def _clamp(value, low, high):
    return max(low, min(high, value))


def _write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(payload, ensure_ascii=False, sort_keys=True, indent=1) + "\n",
        encoding="utf-8",
    )


class IncrementalLearning:
    """Accumulates exactly what learning.build_state computes from rows dated < T."""

    def __init__(self, pool_ids):
        self.pool = set(pool_ids)
        self.cohort_n = Counter()
        self.cohort_res = defaultdict(float)
        self.cohort_dates = defaultdict(set)
        self.family_n = Counter()
        self.family_res = defaultdict(float)
        self.family_dates = defaultdict(set)

    def add_document(self, document):
        doc_date = document.get("date", "")
        for row in document.get("rows", []):
            market_id = row.get("m")
            status = row.get("st")
            if market_id not in self.pool or status not in ("landed", "lost"):
                continue
            pc = row.get("pc")
            if pc is None or not 0 < float(pc) < 1:
                continue
            family = learning.family_of(market_id)
            residual = (1.0 if status == "landed" else 0.0) - float(pc)
            self.family_n[family] += 1
            self.family_res[family] += residual
            self.family_dates[family].add(doc_date)
            key = learning.cohort_key(market_id, pc)
            if key is None:
                continue
            self.cohort_n[key] += 1
            self.cohort_res[key] += residual
            self.cohort_dates[key].add(doc_date)

    def state(self, target_date):
        cohorts = {}
        for key in sorted(self.cohort_n):
            n = self.cohort_n[key]
            n_dates = len(self.cohort_dates[key])
            mean = self.cohort_res[key] / n if n else 0.0
            if n >= config.LEARN_MIN_ROWS and n_dates >= config.LEARN_MIN_DATES:
                adj = _clamp(mean * n / (n + config.LEARN_SHRINK_K), -config.LEARN_CAP, config.LEARN_CAP)
            else:
                adj = 0.0
            cohorts[key] = {"n": n, "dates": n_dates, "residual": round(mean, 6), "adj": round(adj, 6)}
        families = {}
        guarded = []
        for family in sorted(self.family_n):
            n = self.family_n[family]
            n_dates = len(self.family_dates[family])
            mean = self.family_res[family] / n if n else 0.0
            shrunk = _clamp(mean * n / (n + config.LEARN_SHRINK_K), -config.LEARN_CAP, config.LEARN_CAP)
            guard = (
                n >= config.GUARD_MIN_ROWS
                and n_dates >= config.GUARD_MIN_DATES
                and shrunk <= config.GUARD_RESIDUAL_MAX
            )
            families[family] = {"n": n, "dates": n_dates, "residual": round(mean, 6), "shrunk": round(shrunk, 6), "guard": guard}
            if guard:
                guarded.append(family)
        return {
            "version": config.LEARNING_VERSION,
            "cutoff": target_date,
            "pool": sorted(self.pool),
            "cohorts": cohorts,
            "families": families,
            "guarded_families": guarded,
            "rows": sum(self.cohort_n.values()),
        }

    def to_json(self):
        return {
            "cohort_n": dict(sorted(self.cohort_n.items())),
            "cohort_res": dict(sorted(self.cohort_res.items())),
            "cohort_dates": {k: sorted(v) for k, v in sorted(self.cohort_dates.items())},
            "family_n": dict(sorted(self.family_n.items())),
            "family_res": dict(sorted(self.family_res.items())),
            "family_dates": {k: sorted(v) for k, v in sorted(self.family_dates.items())},
        }

    @classmethod
    def from_json(cls, payload, pool_ids):
        obj = cls(pool_ids)
        obj.cohort_n = Counter(payload.get("cohort_n", {}))
        obj.cohort_res = defaultdict(float, payload.get("cohort_res", {}))
        obj.cohort_dates = defaultdict(set)
        for key, value in payload.get("cohort_dates", {}).items():
            obj.cohort_dates[key] = set(value)
        obj.family_n = Counter(payload.get("family_n", {}))
        obj.family_res = defaultdict(float, payload.get("family_res", {}))
        obj.family_dates = defaultdict(set)
        for key, value in payload.get("family_dates", {}).items():
            obj.family_dates[key] = set(value)
        return obj


@contextmanager
def _overrides(spec):
    saved = {}
    for attr, key in (("FAIR_MIN", "fair_min"), ("FAIR_MAX", "fair_max"), ("LIFT_MIN", "lift_min"), ("TEAM_DEV_MAX", "team_dev_max")):
        value = spec.get(key)
        if value is not None:
            saved[attr] = getattr(config, attr)
            setattr(config, attr, value)
    original_form = selection.evaluate_form
    if not spec.get("form_check", True):
        def no_form(family, code, fixture):
            result = dict(original_form(family, code, fixture))
            result["pass"] = True
            result["reason"] = "form check disabled (S2)"
            return result
        selection.evaluate_form = no_form
    try:
        yield
    finally:
        for attr, value in saved.items():
            setattr(config, attr, value)
        selection.evaluate_form = original_form


def _sort_key(candidate):
    return (-candidate["pc"], -candidate["strength"], candidate["d"], candidate["h"], candidate["a"], candidate["m"])


def _choose_tier_min(passing, tier_mins):
    fixtures_seen = set()
    league_count = Counter()
    family_count = Counter()
    upside_used = 0
    chosen = set()
    selected = []

    def take(candidate):
        nonlocal upside_used
        fixtures_seen.add((candidate["d"], candidate["h"], candidate["a"]))
        league_count[candidate["d"]] += 1
        family_count[candidate["family"]] += 1
        if candidate["tier"] == "Upside":
            upside_used += 1
        chosen.add((candidate["d"], candidate["h"], candidate["a"], candidate["m"]))
        selected.append(candidate)

    def open_slot(candidate):
        if (candidate["d"], candidate["h"], candidate["a"]) in fixtures_seen:
            return False
        if league_count[candidate["d"]] >= config.MAX_PER_LEAGUE:
            return False
        if family_count[candidate["family"]] >= config.MAX_PER_FAMILY:
            return False
        if candidate["tier"] == "Upside" and upside_used >= config.UPSIDE_CAP:
            return False
        return True

    by_tier = {tier: [c for c in passing if c["tier"] == tier] for tier in config.TIER_NAMES}
    for tier in config.TIER_NAMES:
        quota = int(tier_mins.get(tier, 0))
        for candidate in by_tier[tier]:
            if len(selected) >= config.TOTAL_PICKS:
                break
            if sum(1 for c in selected if c["tier"] == tier) >= quota:
                break
            if not open_slot(candidate):
                continue
            take(candidate)
    for candidate in passing:
        if len(selected) >= config.TOTAL_PICKS:
            break
        if (candidate["d"], candidate["h"], candidate["a"], candidate["m"]) in chosen:
            continue
        if not open_slot(candidate):
            continue
        take(candidate)

    skips = []
    skip_counts = Counter()
    for candidate in passing:
        identity = (candidate["d"], candidate["h"], candidate["a"], candidate["m"])
        if identity in chosen:
            continue
        fixture = (candidate["d"], candidate["h"], candidate["a"])
        if fixture in fixtures_seen:
            reason = "fixture cap"
        elif league_count[candidate["d"]] >= config.MAX_PER_LEAGUE:
            reason = "league cap"
        elif family_count[candidate["family"]] >= config.MAX_PER_FAMILY:
            reason = "family cap"
        elif candidate["tier"] == "Upside" and upside_used >= config.UPSIDE_CAP:
            reason = "upside cap"
        elif len(selected) >= config.TOTAL_PICKS:
            reason = "total cap"
        else:
            reason = "not selected"
        skip_counts[reason] += 1
        skips.append({
            "d": candidate["d"], "h": candidate["h"], "a": candidate["a"], "m": candidate["m"],
            "family": candidate["family"], "tier": candidate["tier"],
            "pc": candidate["pc"], "strength": candidate["strength"], "reason": reason,
        })
    return selected, skips, dict(sorted(skip_counts.items()))


def _select_checked(spec, document, pool_ids, pool_set, fixtures, guarded, learning_state, ht_divisions):
    main = selection.MAIN_DIVISIONS
    considered = 0
    skipped_ht = 0
    skipped_invalid_pc = 0
    skipped_extra = 0
    skipped_guard = 0
    rejections = Counter()
    passing = []
    for source in document.get("rows", []):
        row = selection.strip_row(source)
        market_id = row.get("m")
        if market_id not in pool_set:
            continue
        if row.get("d") not in main:
            skipped_extra += 1
            continue
        market = MARKET_BY_ID[market_id]
        if market.family in guarded:
            skipped_guard += 1
            continue
        if market.needs_ht and row.get("d") not in ht_divisions:
            skipped_ht += 1
            continue
        raw_pc = row.get("pc")
        if raw_pc is None or not 0 < float(raw_pc) < 1:
            skipped_invalid_pc += 1
            continue
        considered += 1
        adj = learning.adjustment(learning_state, market_id, raw_pc)
        pc = max(1e-6, min(1.0 - 1e-6, float(raw_pc) + adj))
        fixture = fixtures.get((row.get("d"), row.get("h"), row.get("a")))
        candidate = selection.evaluate_candidate(row, market, pc, fixture)
        for name, check in candidate["checks"].items():
            if not check["pass"]:
                rejections[name] += 1
        if candidate["passing"]:
            passing.append(candidate)
    passing.sort(key=_sort_key)
    tier_mins = spec.get("tier_mins")
    if tier_mins:
        picks, skips, skip_counts = _choose_tier_min(passing, tier_mins)
    else:
        picks, skips, skip_counts = selection._choose(passing)
    tier_counts = {name: 0 for name in config.TIER_NAMES}
    for pick in picks:
        tier_counts[pick["tier"]] = tier_counts.get(pick["tier"], 0) + 1
    return {
        "date": document.get("date"),
        "market_pool": list(pool_ids),
        "ht_divisions": sorted(ht_divisions),
        "candidates": considered,
        "skipped_ht": skipped_ht,
        "skipped_invalid_pc": skipped_invalid_pc,
        "skipped_extra": skipped_extra,
        "skipped_guard": skipped_guard,
        "guarded_families": sorted(guarded),
        "rejections": dict(sorted(rejections.items())),
        "passing": len(passing),
        "picks": picks,
        "tier_counts": tier_counts,
        "skip_counts": skip_counts,
        "skips": skips,
    }


def _select_no_checks(spec, document, pool_ids, pool_set, fixtures, guarded, learning_state, ht_divisions):
    main = selection.MAIN_DIVISIONS
    fair_min = spec.get("fair_min")
    fair_max = spec.get("fair_max")
    considered = 0
    skipped_ht = 0
    skipped_invalid_pc = 0
    skipped_extra = 0
    skipped_guard = 0
    skipped_fair = 0
    passing = []
    for source in document.get("rows", []):
        row = selection.strip_row(source)
        market_id = row.get("m")
        if market_id not in pool_set:
            continue
        if row.get("d") not in main:
            skipped_extra += 1
            continue
        market = MARKET_BY_ID[market_id]
        if market.family in guarded:
            skipped_guard += 1
            continue
        if market.needs_ht and row.get("d") not in ht_divisions:
            skipped_ht += 1
            continue
        raw_pc = row.get("pc")
        if raw_pc is None or not 0 < float(raw_pc) < 1:
            skipped_invalid_pc += 1
            continue
        considered += 1
        adj = learning.adjustment(learning_state, market_id, raw_pc)
        pc = max(1e-6, min(1.0 - 1e-6, float(raw_pc) + adj))
        fair = 1.0 / pc
        if not (fair_min <= fair <= fair_max):
            skipped_fair += 1
            continue
        passing.append({
            "d": row.get("d"), "h": row.get("h"), "a": row.get("a"),
            "k": row.get("k"), "m": market.id, "family": market.family,
            "code": market.code, "plain": market.plain,
            "tier": learning.tier_for_fair(fair),
            "pc": round(pc, 6), "fair": round(fair, 6),
            "est_price": round(fair * config.EST_MARGIN, 6),
            "pc_raw": round(float(raw_pc), 6),
            "strength": 0.0,
        })
    passing.sort(key=lambda c: (-c["pc"], c["d"], c["h"], c["a"], c["m"]))
    picks, skips, skip_counts = selection._choose(passing)
    tier_counts = {name: 0 for name in config.TIER_NAMES}
    for pick in picks:
        tier_counts[pick["tier"]] = tier_counts.get(pick["tier"], 0) + 1
    return {
        "date": document.get("date"),
        "market_pool": list(pool_ids),
        "ht_divisions": sorted(ht_divisions),
        "candidates": considered,
        "skipped_ht": skipped_ht,
        "skipped_invalid_pc": skipped_invalid_pc,
        "skipped_extra": skipped_extra,
        "skipped_guard": skipped_guard,
        "skipped_fair": skipped_fair,
        "guarded_families": sorted(guarded),
        "rejections": {},
        "passing": len(passing),
        "picks": picks,
        "tier_counts": tier_counts,
        "skip_counts": skip_counts,
        "skips": skips,
    }


def select(spec, document, sidecar, learning_state, ht_divisions):
    """Run the hard checks / caps for one rule-set, reusing the real engine code."""
    pool_ids = spec.get("pool_ids") or selection.market_pool()
    pool_set = set(pool_ids)
    fixtures = selection.form_index(sidecar)
    guarded = learning.guarded_families(learning_state)
    if spec.get("no_checks"):
        return _select_no_checks(spec, document, pool_ids, pool_set, fixtures, guarded, learning_state, ht_divisions)
    with _overrides(spec):
        return _select_checked(spec, document, pool_ids, pool_set, fixtures, guarded, learning_state, ht_divisions)


def _learning_active(learning_state, picks):
    return any(abs(learning.adjustment(learning_state, pick["m"], pick.get("pc_raw"))) > 1e-12 for pick in picks)


def real_price(market_id, odds):
    if not odds:
        return None
    family, _, code = market_id.partition(":")
    if family == "RESULT" and code in _ODDS_RESULT:
        column, fallback = _ODDS_RESULT[code]
        return odds.get(column) or odds.get(fallback)
    if family == "GOAL_RANGE_FT":
        if code == "3+":
            return odds.get("Avg>2.5") or odds.get("B365>2.5")
        if code == "0-2":
            return odds.get("Avg<2.5") or odds.get("B365<2.5")
    return None


def run_rule_set(spec, document, sidecar, learning_state, ht_divisions, bank_state, statuses, iso, odds_by_fixture):
    chosen = select(spec, document, sidecar, learning_state, ht_divisions)
    picks = chosen["picks"]
    stake_pool = bank.round_stake(bank_state["bankroll"], bank_state["peak"], bank_state["unresolved"])
    available_bankroll = max(0.0, float(bank_state["bankroll"]) - float(bank_state["unresolved"]))
    active = _learning_active(learning_state, picks)
    singles, singles_staked = bank.build_singles(picks, stake_pool, available_bankroll, active)
    built = tickets.build_tickets(picks)
    built, _stakes, tickets_staked = bank.build_ticket_stakes(built, stake_pool)
    decision = {
        "date": iso, "label": spec["name"],
        "singles": singles, "tickets": built, "picks": picks,
        "bank_before": {"stake_pool": stake_pool},
    }
    record, new_bank = bank.settle_frozen_round_v2(
        bank_state["bankroll"], bank_state["peak"], bank_state["unresolved"],
        iso, decision, statuses, spec["name"],
    )
    landed = sum(1 for p in picks if statuses.get((p["d"], p["h"], p["a"], p["m"])) == "landed")
    lost = sum(1 for p in picks if statuses.get((p["d"], p["h"], p["a"], p["m"])) == "lost")
    void = len(picks) - landed - lost
    expected = sum(float(p["pc"]) for p in picks)
    tiers = Counter(p["tier"] for p in picks if p.get("tier"))
    families = Counter(p["family"] for p in picks)
    real_price_n = 0
    real_price_returned = 0.0
    for p in picks:
        price = real_price(p["m"], odds_by_fixture.get((iso, p["h"], p["a"])))
        if price is None:
            continue
        real_price_n += 1
        status = statuses.get((p["d"], p["h"], p["a"], p["m"]))
        if status == "landed":
            real_price_returned += float(price)
        elif status == "void":
            real_price_returned += 1.0
    tickets_staked_map = dict(record["ticket_stakes"])
    tickets_returned_map = {}
    for ttype in TICKET_TYPES:
        tickets_returned_map[ttype] = (record.get("tickets") or {}).get(ttype, {}).get("return") or 0.0
    round_record = {
        "date": iso,
        "picks": len(picks),
        "landed": landed,
        "lost": lost,
        "void": void,
        "expected": round(expected, 6),
        "singles_staked": record["singles_staked"],
        "singles_returned": record["singles_returned"],
        "tickets_staked": tickets_staked_map,
        "tickets_returned": tickets_returned_map,
        "tiers": dict(sorted(tiers.items())),
        "families": dict(sorted(families.items())),
        "real_price_n": real_price_n,
        "real_price_returned": round(real_price_returned, 6),
        "net": record["net"] if record["net"] is not None else 0.0,
        "bankroll_after": record["bankroll_after"],
        "drawdown_after": record["drawdown_after"],
    }
    return round_record, new_bank


def load_matches(divisions, first_start=2015, last_start=2026):
    by_division = {}
    all_matches = []
    for league in divisions:
        matches = []
        for start in range(first_start, last_start + 1):
            path = RAW_DIR / season_code(start) / f"{league.code}.csv"
            if path.exists():
                matches.extend(parse_season_csv(path, f"{start}-{(start + 1) % 100:02d}").matches)
        by_division[league.code] = matches
        all_matches.extend(matches)
    return by_division, all_matches


def compute_round_dates(matches):
    date_count = Counter()
    date_season = defaultdict(Counter)
    for match in matches:
        date_count[match.date] += 1
        date_season[match.date][int(str(match.season).split("-")[0])] += 1
    round_dates = []
    season_of = {}
    for day in sorted(date_count):
        if day.weekday() not in (1, 5, 6):
            continue
        season_start = date_season[day].most_common(1)[0][0]
        if 2019 <= season_start <= 2025:
            round_dates.append(day)
            season_of[day] = season_start
    return round_dates, season_of


def _roi(records):
    staked = sum(float(r["singles_staked"]) for r in records)
    returned = sum(float(r["singles_returned"]) for r in records)
    return (returned - staked) / staked if staked else 0.0


def _bootstrap_residual_ci(records, rng):
    landed = np.array([r["landed"] for r in records], dtype=float)
    expected = np.array([r["expected"] for r in records], dtype=float)
    picks = np.array([r["picks"] for r in records], dtype=float)
    n = len(records)
    if n == 0 or picks.sum() == 0:
        return None, None, None
    samples = []
    for _ in range(BOOTSTRAP_RESAMPLES):
        idx = rng.randint(0, n, size=n)
        p = picks[idx].sum()
        samples.append((landed[idx].sum() - expected[idx].sum()) / p if p else 0.0)
    samples = np.array(samples)
    mean = (landed.sum() - expected.sum()) / picks.sum()
    return float(mean), float(np.percentile(samples, 2.5)), float(np.percentile(samples, 97.5))


def _bootstrap_singles_diff_p(a_records, b_records, rng):
    a_staked = np.array([r["singles_staked"] for r in a_records])
    a_returned = np.array([r["singles_returned"] for r in a_records])
    b_staked = np.array([r["singles_staked"] for r in b_records])
    b_returned = np.array([r["singles_returned"] for r in b_records])
    n = len(a_records)
    if n == 0:
        return 0.0
    count = 0
    for _ in range(BOOTSTRAP_RESAMPLES):
        idx = rng.randint(0, n, size=n)
        a_s = a_staked[idx].sum()
        b_s = b_staked[idx].sum()
        a_roi = (a_returned[idx].sum() - a_s) / a_s if a_s else 0.0
        b_roi = (b_returned[idx].sum() - b_s) / b_s if b_s else 0.0
        if (a_roi - b_roi) >= PROMOTION_SINGLES_PP:
            count += 1
    return count / BOOTSTRAP_RESAMPLES


def _result_block(name, records, rng):
    landed = sum(r["landed"] for r in records)
    expected = sum(r["expected"] for r in records)
    picks = sum(r["picks"] for r in records)
    residual, lo, hi = _bootstrap_residual_ci(records, rng)
    singles_staked = sum(r["singles_staked"] for r in records)
    singles_returned = sum(r["singles_returned"] for r in records)
    singles_return_pct = (singles_returned - singles_staked) / singles_staked * 100.0 if singles_staked else 0.0
    tickets_return_pct = {}
    for ttype in TICKET_TYPES:
        staked = sum(r["tickets_staked"].get(ttype, 0.0) for r in records)
        returned = sum(r["tickets_returned"].get(ttype, 0.0) for r in records)
        tickets_return_pct[ttype] = (returned - staked) / staked * 100.0 if staked else 0.0
    bank_final = records[-1]["bankroll_after"] if records else BANK_START
    max_drawdown = max((r["drawdown_after"] for r in records), default=0.0)
    losing_rounds = sum(1 for r in records if (r["net"] or 0.0) < 0.0)
    losing_share = losing_rounds / len(records) if records else 0.0
    tiers = Counter()
    families = Counter()
    real_price_n = 0
    real_price_returned = 0.0
    for r in records:
        for tier, count in r["tiers"].items():
            tiers[tier] += count
        for family, count in r["families"].items():
            families[family] += count
        real_price_n += r["real_price_n"]
        real_price_returned += r["real_price_returned"]
    real_price_return_pct = (real_price_returned - real_price_n) / real_price_n * 100.0 if real_price_n else 0.0
    real_price_coverage = real_price_n / picks if picks else 0.0
    family_top8 = [
        {"family": family, "picks": count}
        for family, count in families.most_common(8)
    ]
    return {
        "picks": picks,
        "landed": landed,
        "expected": round(expected, 6),
        "residual": round(residual, 6) if residual is not None else None,
        "residual_ci_lo": round(lo, 6) if lo is not None else None,
        "residual_ci_hi": round(hi, 6) if hi is not None else None,
        "singles_return_pct": round(singles_return_pct, 4),
        "tickets_return_pct": {t: round(v, 4) for t, v in tickets_return_pct.items()},
        "bank_final": round(float(bank_final), 4),
        "max_drawdown": round(float(max_drawdown), 6),
        "losing_round_share": round(losing_share, 6),
        "tier_mix": dict(sorted(tiers.items())),
        "family_mix_top8": family_top8,
        "real_price_return_pct": round(real_price_return_pct, 4),
        "real_price_coverage": round(real_price_coverage, 6),
    }


def build_summary(state):
    tune_dates = state["tune_dates"]
    holdout_dates = state["holdout_dates"]
    rounds = state["rounds"]
    tune_results = {}
    holdout_results = {}
    live_tune_records = rounds["tune"][LIVE_NAME]
    live_holdout_records = rounds["holdout"][LIVE_NAME]
    for spec in RULESETS:
        name = spec["name"]
        tune_results[name] = _result_block(name, rounds["tune"][name], np.random.RandomState(BOOTSTRAP_SEED))
        holdout_results[name] = _result_block(name, rounds["holdout"][name], np.random.RandomState(BOOTSTRAP_SEED))
        if name != LIVE_NAME:
            p = _bootstrap_singles_diff_p(rounds["holdout"][name], live_holdout_records, np.random.RandomState(BOOTSTRAP_SEED))
            pp_diff = (_roi(rounds["holdout"][name]) - _roi(live_holdout_records)) * 100.0
            dd_diff = (holdout_results[name]["max_drawdown"] - holdout_results[LIVE_NAME]["max_drawdown"]) * 100.0
            tune_ok = _roi(rounds["tune"][name]) >= _roi(live_tune_records)
            beats = (
                pp_diff >= PROMOTION_SINGLES_PP * 100.0
                and p >= PROMOTION_BOOTSTRAP_P
                and dd_diff <= PROMOTION_DRAWDOWN_PP * 100.0
                and tune_ok
            )
            holdout_results[name]["promotion"] = {
                "beats_live": bool(beats),
                "singles_return_pp_diff": round(pp_diff, 4),
                "bootstrap_p": round(p, 4),
                "max_drawdown_diff_pp": round(dd_diff, 4),
                "tune_not_worse": bool(tune_ok),
            }
    return {
        "rule_sets": [
            {"name": spec["name"], "description": spec["description"], "overrides": list(spec["overrides"])}
            for spec in RULESETS
        ],
        "promotion_rule": PROMOTION_RULE,
        "bootstrap": {"resamples": BOOTSTRAP_RESAMPLES, "seed": BOOTSTRAP_SEED},
        "rounds": {
            "tune": {
                "first_date": tune_dates[0].isoformat() if tune_dates else None,
                "last_date": tune_dates[-1].isoformat() if tune_dates else None,
                "count": len(tune_dates),
            },
            "holdout": {
                "first_date": holdout_dates[0].isoformat() if holdout_dates else None,
                "last_date": holdout_dates[-1].isoformat() if holdout_dates else None,
                "count": len(holdout_dates),
            },
        },
        "tune": {"results": tune_results},
        "holdout": {"results": holdout_results},
        "learning_seed_cutoff": state.get("learning_seed_cutoff"),
    }


def _season_of_date(iso):
    """Season start year for a round date, matching compute_round_dates."""
    year = int(iso[:4])
    month = int(iso[5:7])
    return year if month >= 7 else year - 1


def summarise(out_dir):
    """Rebuild summary.json and learning-seed.json from the cached replay.

    Reads the per-date round records from ``out_dir/cache/*.json`` and the
    walk-forward learning checkpoint from ``out_dir/state.json``. It never
    re-reads raw CSVs or refits the predictor, so it is a cheap, deterministic
    way to regenerate the two derived artefacts after a replay has finished.
    """
    out_dir = Path(out_dir)
    cache_dir = out_dir / "cache"
    if not cache_dir.is_dir():
        raise FileNotFoundError(f"lab cache not found: {cache_dir}")

    rounds = {period: {name: [] for name in RULESET_BY_NAME} for period in ("tune", "holdout")}
    completed_dates = []
    for path in sorted(cache_dir.glob("*.json")):
        iso = path.stem
        per_rule_set = json.loads(path.read_text(encoding="utf-8"))
        period = "tune" if _season_of_date(iso) in TUNE_STARTS else "holdout"
        completed_dates.append(iso)
        for name, record in per_rule_set.items():
            rounds[period][name].append(record)

    completed_dates.sort()
    tune_dates = [dt.date.fromisoformat(d) for d in completed_dates if _season_of_date(d) in TUNE_STARTS]
    holdout_dates = [dt.date.fromisoformat(d) for d in completed_dates if _season_of_date(d) in HOLDOUT_STARTS]
    cutoff = completed_dates[-1] if completed_dates else None

    summary = build_summary({
        "tune_dates": tune_dates,
        "holdout_dates": holdout_dates,
        "rounds": rounds,
        "learning_seed_cutoff": cutoff,
    })
    _write_json(out_dir / "summary.json", summary)

    state_path = out_dir / "state.json"
    if not state_path.exists():
        raise FileNotFoundError(f"lab state checkpoint not found: {state_path}")
    checkpoint = json.loads(state_path.read_text(encoding="utf-8"))
    pool = selection.market_pool()
    accum = IncrementalLearning.from_json(checkpoint.get("learning", {}), pool)
    seed = accum.state(cutoff)
    seed["engine"] = "engine-v2"
    seed["version"] = "engine-learning-v2-seeded"
    seed["cutoff"] = cutoff
    _write_json(out_dir / "learning-seed.json", seed)
    return summary


def run_lab(out_dir, limit=None, resume=False, progress=None):
    out_dir = Path(out_dir)
    divisions = load_divisions()
    by_division, all_matches = load_matches(divisions)
    results = read_results(all_matches)
    odds_by_fixture = {
        (match.date.isoformat(), match.home, match.away): dict(match.odds)
        for match in all_matches
    }
    round_dates, season_of = compute_round_dates(all_matches)
    if limit:
        round_dates = round_dates[:limit]
    history = descriptive.build_history(all_matches)
    pool = selection.market_pool()

    state_path = out_dir / "state.json"
    if resume and state_path.exists():
        saved = json.loads(state_path.read_text(encoding="utf-8"))
        completed = set(saved["completed_dates"])
        accum = IncrementalLearning.from_json(saved["learning"], pool)
        banks = saved["banks"]
        rounds = saved["rounds"]
    else:
        completed = set()
        accum = IncrementalLearning(pool)
        banks = {
            period: {name: {"bankroll": BANK_START, "peak": BANK_START, "unresolved": 0.0} for name in RULESET_BY_NAME}
            for period in ("tune", "holdout")
        }
        rounds = {
            period: {name: [] for name in RULESET_BY_NAME}
            for period in ("tune", "holdout")
        }

    tune_dates = [d for d in round_dates if season_of[d] in TUNE_STARTS]
    holdout_dates = [d for d in round_dates if season_of[d] in HOLDOUT_STARTS]

    # Write the rule-set list + promotion rule before any results.
    preliminary = {
        "rule_sets": [
            {"name": spec["name"], "description": spec["description"], "overrides": list(spec["overrides"])}
            for spec in RULESETS
        ],
        "promotion_rule": PROMOTION_RULE,
        "rounds": {
            "tune": {"first_date": tune_dates[0].isoformat() if tune_dates else None, "last_date": tune_dates[-1].isoformat() if tune_dates else None, "count": len(tune_dates)},
            "holdout": {"first_date": holdout_dates[0].isoformat() if holdout_dates else None, "last_date": holdout_dates[-1].isoformat() if holdout_dates else None, "count": len(holdout_dates)},
        },
    }
    _write_json(out_dir / "summary.json", preliminary)

    for day in round_dates:
        iso = day.isoformat()
        if iso in completed:
            continue
        period = "tune" if season_of[day] in TUNE_STARTS else "holdout"
        fixtures = []
        for league in divisions:
            for match in by_division[league.code]:
                if match.date == day:
                    fixtures.append(Fixture(div=league.code, date=match.date, time=match.time, home=match.home, away=match.away, odds=dict(match.odds)))
        predictors = {}
        for league in divisions:
            matches = by_division[league.code]
            if not matches:
                continue
            try:
                predictors[league.code] = live.build_predictor(matches, day, HALF_LIFE_DAYS, K)
            except ValueError:
                continue
        document = ranking.build_ranking(predictors, fixtures, day, calibration={}, min_fair=0.0, excluded=set(), picker_factors=None)
        document["kind"] = "round"
        ranking.settle_document(document, results)
        statuses = {
            (row["d"], row["h"], row["a"], row["m"]): bank.normalise_status(row.get("st"))
            for row in document["rows"]
        }
        sidecar_doc = {
            "date": iso,
            "fixture_list": [{"d": f.div, "k": f.time, "h": f.home, "a": f.away} for f in fixtures],
        }
        sidecar = descriptive.round_sidecar(sidecar_doc, history)
        ht_divisions = selection.ht_divisions_from_form(sidecar)
        learning_state = accum.state(iso)

        per_rule_set = {}
        for spec in RULESETS:
            name = spec["name"]
            bank_state = banks[period][name]
            round_record, new_bank = run_rule_set(
                spec, document, sidecar, learning_state, ht_divisions, bank_state, statuses, iso, odds_by_fixture,
            )
            banks[period][name] = new_bank
            rounds[period][name].append(round_record)
            per_rule_set[name] = round_record

        accum.add_document(document)
        completed.add(iso)
        _write_json(out_dir / "cache" / f"{iso}.json", per_rule_set)
        _write_json(state_path, {
            "completed_dates": sorted(completed),
            "learning": accum.to_json(),
            "banks": banks,
            "rounds": rounds,
        })
        if progress:
            progress(iso, period, {name: len(rounds[period][name]) for name in RULESET_BY_NAME})

    state = {
        "tune_dates": tune_dates,
        "holdout_dates": holdout_dates,
        "rounds": rounds,
        "learning_seed_cutoff": round_dates[-1].isoformat() if round_dates else None,
    }
    summary = build_summary(state)
    _write_json(out_dir / "summary.json", summary)

    seed = accum.state(round_dates[-1].isoformat() if round_dates else None)
    seed["engine"] = "engine-v2"
    seed["version"] = "engine-learning-v2-seeded"
    seed["cutoff"] = round_dates[-1].isoformat() if round_dates else None
    _write_json(out_dir / "learning-seed.json", seed)
    return summary


def main(argv=None):
    parser = argparse.ArgumentParser(description="Walk-forward engine lab (data/raw/lab only).")
    parser.add_argument("--out", default=str(RAW_DIR / "lab"))
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--summarise", action="store_true", help="rebuild summary.json and learning-seed.json from the cache (no replay)")
    args = parser.parse_args(argv)

    if args.summarise:
        summarise(args.out)
        return 0

    def progress(iso, period, counts):
        print(f"{iso} {period} " + " ".join(f"{n}:{c}" for n, c in counts.items()))

    run_lab(args.out, limit=args.limit, resume=args.resume, progress=progress)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
