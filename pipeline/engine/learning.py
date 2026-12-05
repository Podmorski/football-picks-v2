"""Walk-forward learning over settled Daily-pool rows.

The target round only ever sees rows from strictly earlier ``kind == "round"``
files.  A cohort is market family x tier (tier taken from the raw, unadjusted
probability).  Adjustments are shrunk residual means, capped at +/- LEARN_CAP.
"""
from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path

from ..markets import MARKET_BY_ID
from . import config

SEED_PATH = Path(__file__).resolve().parent / "learning_seed.json"


def tier_for_fair(fair: float | None) -> str | None:
    """Solid/Value/Upside for a fair odds value, or None outside the band."""
    if fair is None:
        return None
    for index, tier in enumerate(config.TIERS):
        low, high = tier["fair_min"], tier["fair_max"]
        last = index == len(config.TIERS) - 1
        if low <= fair and (fair < high or (last and fair <= high)):
            return tier["name"]
    return None

def tier_for_pc(pc: float | None) -> str | None:
    if pc is None or not 0 < pc < 1:
        return None
    return tier_for_fair(1.0 / pc)


def family_of(market_id: str) -> str:
    market = MARKET_BY_ID.get(market_id)
    if market is not None:
        return market.family
    return market_id.split(":", 1)[0]


def cohort_key(market_id: str, raw_pc: float | None) -> str | None:
    tier = tier_for_pc(raw_pc)
    if tier is None:
        return None
    return f"{family_of(market_id)}|{tier}"


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def _state_from_aggregates(
    target_date: str,
    pool_ids,
    version: str,
    counts: dict,
    residual: dict,
    dates: dict,
    family_counts: dict,
    family_residual: dict,
    family_dates: dict,
) -> dict:
    """Finalise cohorts/families from n, residual-sum and distinct-date counts."""
    cohorts = {}
    for key in sorted(counts):
        n = counts[key]
        n_dates = dates[key]
        mean = residual[key] / n if n else 0.0
        if n >= config.LEARN_MIN_ROWS and n_dates >= config.LEARN_MIN_DATES:
            adj = _clamp(
                mean * n / (n + config.LEARN_SHRINK_K),
                -config.LEARN_CAP,
                config.LEARN_CAP,
            )
        else:
            adj = 0.0
        cohorts[key] = {
            "n": n,
            "dates": n_dates,
            "residual": round(mean, 6),
            "adj": round(adj, 6),
        }

    families = {}
    guarded = []
    for family in sorted(family_counts):
        n = family_counts[family]
        n_dates = family_dates[family]
        mean = family_residual[family] / n if n else 0.0
        shrunk = _clamp(mean * n / (n + config.LEARN_SHRINK_K), -config.LEARN_CAP, config.LEARN_CAP)
        guard = (
            n >= config.GUARD_MIN_ROWS
            and n_dates >= config.GUARD_MIN_DATES
            and shrunk <= config.GUARD_RESIDUAL_MAX
        )
        families[family] = {
            "n": n,
            "dates": n_dates,
            "residual": round(mean, 6),
            "shrunk": round(shrunk, 6),
            "guard": guard,
        }
        if guard:
            guarded.append(family)

    return {
        "version": version,
        "cutoff": target_date,
        "pool": list(pool_ids),
        "cohorts": cohorts,
        "families": families,
        "guarded_families": guarded,
        "rows": sum(counts.values()),
    }


def build_state(target_date: str, documents: list[dict], pool_ids) -> dict:
    """Versioned walk-forward state fitted on rows dated strictly before T."""
    pool = set(pool_ids)
    counts = defaultdict(int)
    residual = defaultdict(float)
    dates = defaultdict(set)
    family_counts = defaultdict(int)
    family_residual = defaultdict(float)
    family_dates = defaultdict(set)
    for document in documents:
        if document.get("kind") != "round":
            continue
        if document.get("date", "") >= target_date:
            continue
        for row in document.get("rows", []):
            market_id = row.get("m")
            status = row.get("st")
            if market_id not in pool or status not in ("landed", "lost"):
                continue
            pc = row.get("pc")
            if pc is None or not 0 < float(pc) < 1:
                continue
            family = family_of(market_id)
            family_counts[family] += 1
            family_residual[family] += (1.0 if status == "landed" else 0.0) - float(pc)
            family_dates[family].add(document["date"])

            key = cohort_key(market_id, pc)
            if key is None:
                continue
            counts[key] += 1
            residual[key] += (1.0 if status == "landed" else 0.0) - float(pc)
            dates[key].add(document["date"])

    date_counts = {key: len(values) for key, values in dates.items()}
    family_date_counts = {key: len(values) for key, values in family_dates.items()}
    return _state_from_aggregates(
        target_date, pool_ids, config.LEARNING_VERSION,
        counts, residual, date_counts, family_counts, family_residual, family_date_counts,
    )


def build_state_v3(target_date: str, documents: list[dict], pool_ids, seed: dict) -> dict:
    """Seeded walk-forward state: lab seed plus rows dated > seed cutoff and < T."""
    pool = set(pool_ids)
    seed_cutoff = seed.get("cutoff", "")
    counts = defaultdict(int)
    residual = defaultdict(float)
    seed_dates = defaultdict(int)
    new_dates = defaultdict(set)
    family_counts = defaultdict(int)
    family_residual = defaultdict(float)
    family_seed_dates = defaultdict(int)
    family_new_dates = defaultdict(set)

    for key, agg in (seed.get("cohorts") or {}).items():
        counts[key] = int(agg.get("n", 0))
        residual[key] = float(agg.get("resid_sum", 0.0))
        seed_dates[key] = int(agg.get("dates", 0))
    for family, agg in (seed.get("families") or {}).items():
        family_counts[family] = int(agg.get("n", 0))
        family_residual[family] = float(agg.get("resid_sum", 0.0))
        family_seed_dates[family] = int(agg.get("dates", 0))

    for document in documents:
        if document.get("kind") != "round":
            continue
        doc_date = document.get("date", "")
        if not doc_date or doc_date <= seed_cutoff or doc_date >= target_date:
            continue
        for row in document.get("rows", []):
            market_id = row.get("m")
            status = row.get("st")
            if market_id not in pool or status not in ("landed", "lost"):
                continue
            p = row.get("p")
            if p is None or not 0 < float(p) < 1:
                continue
            family = family_of(market_id)
            family_counts[family] += 1
            family_residual[family] += (1.0 if status == "landed" else 0.0) - float(p)
            family_new_dates[family].add(doc_date)

            key = cohort_key(market_id, p)
            if key is None:
                continue
            counts[key] += 1
            residual[key] += (1.0 if status == "landed" else 0.0) - float(p)
            new_dates[key].add(doc_date)

    date_counts = {key: seed_dates[key] + len(new_dates[key]) for key in counts}
    family_date_counts = {
        family: family_seed_dates[family] + len(family_new_dates[family])
        for family in family_counts
    }
    return _state_from_aggregates(
        target_date, pool_ids, config.LEARNING_VERSION_V3,
        counts, residual, date_counts, family_counts, family_residual, family_date_counts,
    )


def load_seed() -> dict:
    return json.loads(SEED_PATH.read_text(encoding="utf-8"))


def guarded_families(state: dict | None) -> set[str]:
    if not state:
        return set()
    return set(state.get("guarded_families") or ())


def adjustment(state: dict | None, market_id: str, raw_pc: float | None) -> float:
    if not state:
        return 0.0
    key = cohort_key(market_id, raw_pc)
    if key is None:
        return 0.0
    cohort = state.get("cohorts", {}).get(key, {})
    return float(cohort.get("adj", 0.0))
