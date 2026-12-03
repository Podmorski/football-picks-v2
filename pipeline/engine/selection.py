"""Daily pool, hard checks and strength-ordered selection.

Every check must pass; nothing is ever relaxed.  The only neutral state is
``form unavailable`` when the last-6 window has fewer than four matches.
"""
from __future__ import annotations

import re
from collections import Counter

from ..config import load_divisions
from ..markets import MARKET_BY_ID, MARKETS
from . import config, learning

_PLUS_CONDITION = re.compile(r"^(\d+)\+$")
_POOL_CACHE: tuple[str, ...] | None = None

# Only these fields reach selection; status/score columns are deliberately absent.
ROW_FIELDS = ("d", "h", "a", "k", "m", "pc", "lr", "ln", "hr", "hn", "ar", "an")
MAIN_DIVISIONS = frozenset(league.code for league in load_divisions())


def strip_row(row: dict) -> dict:
    """Project a stored row onto the selection contract (no st/ht/ft)."""
    return {name: row.get(name) for name in ROW_FIELDS}


def _goal_tokens(market) -> list[str]:
    family, code = market.family, market.code
    if family == "GOAL_RANGE_1H":
        return [code[1:]]
    if family == "GOAL_RANGE_2H":
        return [code[2:]]
    if family == "GOAL_RANGE_FT":
        return [code]
    if family in ("TEAM_GOALS", "TEAM_GOALS_HALF"):
        return [code.split(" ", 1)[1]]
    if family == "HALF_GOAL_COMBOS":
        first, second = code.split("&")
        return [first[1:], second[2:]]
    if family in ("RESULT_AND_GOALS", "DC_AND_GOALS", "HTFT_AND_GOALS"):
        return [code.split("&", 1)[1]]
    return []


def is_plus_condition(token: str) -> bool:
    match = _PLUS_CONDITION.match(token or "")
    return bool(match) and int(match.group(1)) >= 1


def market_pool() -> tuple[str, ...]:
    """Daily-pool market ids: listed families whose goal conditions are N+ (N>=1)."""
    global _POOL_CACHE
    if _POOL_CACHE is None:
        ids = []
        for market in MARKETS:
            if market.family not in config.MARKET_FAMILIES:
                continue
            tokens = _goal_tokens(market)
            if tokens and all(is_plus_condition(token) for token in tokens):
                ids.append(market.id)
        _POOL_CACHE = tuple(ids)
    return _POOL_CACHE


def form_index(sidecar: dict | None) -> dict[tuple, dict]:
    if not sidecar:
        return {}
    return {
        (fixture["d"], fixture["h"], fixture["a"]): fixture
        for fixture in sidecar.get("fixtures", [])
    }


def ht_divisions_from_form(sidecar: dict | None) -> set[str]:
    """Divisions whose historical sidecar windows actually carry half-time data."""
    divisions = set()
    if not sidecar:
        return divisions
    for fixture in sidecar.get("fixtures", []):
        for side in ("home", "away"):
            block = fixture.get(side) or {}
            long_window = (block.get("windows") or {}).get("overall12") or {}
            if ((long_window.get("ht") or {}).get("n") or 0) > 0:
                divisions.add(fixture["d"])
                break
    return divisions


def _form_sides(family: str, code: str) -> tuple[tuple[str, ...], str]:
    if family == "TEAM_GOALS":
        prefix = code.split(" ", 1)[0]
        return (("home",) if prefix == "I1" else ("away",)), "scored"
    if family == "TEAM_GOALS_HALF":
        prefix = code.split(" ", 1)[0]
        return (("home",) if prefix in ("I1", "II1") else ("away",)), "scored"
    return ("home", "away"), "total"


def _window_value(block: dict, window: str, mode: str) -> tuple[int, float | None]:
    stats = (block.get("windows") or {}).get(window) or {}
    n = int(stats.get("n") or 0)
    if mode == "scored":
        return n, stats.get("gf_pm")
    scored = stats.get("gf_pm")
    conceded = stats.get("ga_pm")
    if scored is None or conceded is None:
        return n, None
    return n, scored + conceded


def evaluate_form(family: str, code: str, fixture: dict | None) -> dict:
    sides, mode = _form_sides(family, code)
    if fixture is None:
        return {
            "mode": mode,
            "sides": [],
            "ratio": None,
            "available": False,
            "under25_streak": None,
            "points": 0.0,
            "pass": True,
            "reason": "form unavailable (no sidecar fixture)",
        }

    detail = []
    ratios = []
    available = True
    for side in sides:
        block = fixture.get(side) or {}
        n6, value6 = _window_value(block, f"overall{config.FORM_SHORT_WINDOW}", mode)
        n12, value12 = _window_value(block, f"overall{config.FORM_LONG_WINDOW}", mode)
        if n6 < config.FORM_MIN_N or n12 <= 0 or value6 is None or value12 is None or value12 <= 0:
            available = False
            ratio = None
        else:
            ratio = value6 / value12
            ratios.append(ratio)
        detail.append({
            "side": side,
            "n6": n6,
            "n12": n12,
            "value6": None if value6 is None else round(value6, 4),
            "value12": None if value12 is None else round(value12, 4),
            "ratio": None if ratio is None else round(ratio, 4),
        })

    under25_streak = None
    under25_ok = True
    if mode == "total" and available:
        streaks = []
        for side in sides:
            block = fixture.get(side) or {}
            overall = ((block.get("streaks") or {}).get("overall")) or {}
            streaks.append(int(overall.get("under25") or 0))
        under25_streak = max(streaks) if streaks else 0
        under25_ok = under25_streak < config.UNDER25_STREAK_MIN

    ratio_value = min(ratios) if available and ratios else None
    form_pass = True
    reason = "ok"
    if available:
        if ratio_value is None or ratio_value < config.FORM_RATIO_MIN:
            form_pass = False
            reason = "last-6 goals per match below 0.9 x last-12"
        elif not under25_ok:
            form_pass = False
            reason = f"active under-2.5 streak of {under25_streak}"
    else:
        reason = "form unavailable (short window or long window empty)"

    if available and ratio_value is not None:
        scaled = max(0.0, min(1.0, (ratio_value - config.FORM_RATIO_MIN) / config.FORM_POINTS_SPAN))
        points = config.FORM_POINTS_MAX * scaled
    else:
        points = 0.0

    return {
        "mode": mode,
        "sides": detail,
        "ratio": None if ratio_value is None else round(ratio_value, 4),
        "available": available,
        "under25_streak": under25_streak,
        "points": round(points, 6),
        "pass": form_pass,
        "reason": reason,
    }


def evaluate_candidate(row: dict, market, pc: float, fixture: dict | None) -> dict:
    raw_pc = row.get("pc")
    fair = 1.0 / float(raw_pc) if raw_pc is not None and float(raw_pc) > 0 else None
    lr = row.get("lr")
    ln = row.get("ln")
    hr = row.get("hr")
    hn = row.get("hn")
    ar = row.get("ar")
    an = row.get("an")

    lift = pc / lr if lr is not None and lr > 0 else None
    dev_h = abs(hr - pc) if hr is not None else None
    dev_a = abs(ar - pc) if ar is not None else None

    def shrink(rate, n):
        return (n * rate + config.TEAM_SHRINK_K * lr) / (n + config.TEAM_SHRINK_K)

    if lr is not None and hr is not None and ar is not None and hn is not None and an is not None:
        shrink_home = shrink(float(hr), int(hn))
        shrink_away = shrink(float(ar), int(an))
        team_estimate = (shrink_home + shrink_away) / 2.0
        dev_team = abs(team_estimate - pc)
    else:
        shrink_home = shrink_away = team_estimate = dev_team = None

    fair_ok = fair is not None and config.FAIR_MIN <= fair <= config.FAIR_MAX
    stand_ok = lr is not None and lr > 0 and lift is not None and lift >= config.LIFT_MIN
    team_ok = (
        hn is not None and an is not None
        and hn >= config.TEAM_N_MIN and an >= config.TEAM_N_MIN
        and team_estimate is not None and dev_team is not None
        and dev_team <= config.TEAM_DEV_MAX
    )
    form = evaluate_form(market.family, market.code, fixture)

    checks = {
        "fair_band": {"pass": fair_ok, "fair": None if fair is None else round(fair, 6)},
        "stand_out": {
            "pass": stand_ok,
            "lr": None if lr is None else round(lr, 6),
            "lift": None if lift is None else round(lift, 6),
        },
        "team_records": {
            "pass": team_ok,
            "hr": hr,
            "hn": hn,
            "ar": ar,
            "an": an,
            "shrink_home": None if shrink_home is None else round(shrink_home, 6),
            "shrink_away": None if shrink_away is None else round(shrink_away, 6),
            "te": None if team_estimate is None else round(team_estimate, 6),
            "dev_team": None if dev_team is None else round(dev_team, 6),
            "dev_home": None if dev_h is None else round(dev_h, 6),
            "dev_away": None if dev_a is None else round(dev_a, 6),
        },
        "form": {
            "pass": form["pass"],
            "available": form["available"],
            "ratio": form["ratio"],
            "reason": form["reason"],
        },
    }
    passing = all(check["pass"] for check in checks.values())

    lift_part = (pc - lr) if lr is not None else 0.0
    dev_part = (config.TEAM_DEV_MAX - dev_team) if dev_team is not None else 0.0
    strength = lift_part + dev_part + float(form["points"])

    raw_pc = row.get("pc")
    tier = learning.tier_for_fair(fair)
    raw_tier = learning.tier_for_pc(raw_pc)
    est_price = fair * config.EST_MARGIN if fair is not None else None
    edge = pc * est_price - 1.0 if est_price is not None else None

    form_text = (
        f"form {form['ratio']:.2f}x" if form["available"] and form["ratio"] is not None
        else "form n/a"
    )
    team_text = (
        f"team est {team_estimate:.3f} (dev {dev_team:.3f})" if team_estimate is not None
        else "team est n/a"
    )
    if fair is None or est_price is None or lift is None:
        summary = (
            f"{market.plain} - chance {pc:.1%}; pricing unavailable; "
            f"lift {'n/a' if lift is None else f'{lift:.2f}x'}; {team_text}; {form_text}"
        )
    else:
        summary = (
            f"{market.plain} - chance {pc:.1%}, fair {fair:.2f}, est {est_price:.2f}; "
            f"lift {lift:.2f}x; {team_text}; {form_text}"
        )

    return {
        "d": row.get("d"),
        "h": row.get("h"),
        "a": row.get("a"),
        "k": row.get("k"),
        "m": market.id,
        "family": market.family,
        "code": market.code,
        "plain": market.plain,
        "tier": tier,
        "raw_tier": raw_tier,
        "pc_raw": None if raw_pc is None else round(float(raw_pc), 6),
        "pc": round(pc, 6),
        "fair": None if fair is None else round(fair, 6),
        "est_price": None if est_price is None else round(est_price, 6),
        "edge": None if edge is None else round(edge, 6),
        "lr": None if lr is None else round(lr, 6),
        "ln": ln,
        "lift": None if lift is None else round(lift, 6),
        "hr": hr,
        "hn": hn,
        "ar": ar,
        "an": an,
        "te": None if team_estimate is None else round(team_estimate, 6),
        "dev_team": None if dev_team is None else round(dev_team, 6),
        "dev_home": None if dev_h is None else round(dev_h, 6),
        "dev_away": None if dev_a is None else round(dev_a, 6),
        "strength": round(strength, 6),
        "form": form,
        "checks": checks,
        "passing": passing,
        "summary": summary,
    }


def _choose(passing: list[dict]) -> tuple[list[dict], list[dict], dict]:
    fixtures_seen: set[tuple] = set()
    league_count: Counter = Counter()
    family_count: Counter = Counter()
    upside_used = 0
    chosen: set[tuple] = set()
    selected: list[dict] = []

    def fixture_open(candidate: dict) -> bool:
        return (candidate["d"], candidate["h"], candidate["a"]) not in fixtures_seen

    def take(candidate: dict) -> None:
        nonlocal upside_used
        fixture = (candidate["d"], candidate["h"], candidate["a"])
        fixtures_seen.add(fixture)
        league_count[candidate["d"]] += 1
        family_count[candidate["family"]] += 1
        if candidate["tier"] == "Upside":
            upside_used += 1
        chosen.add((candidate["d"], candidate["h"], candidate["a"], candidate["m"]))
        selected.append(candidate)

    for candidate in passing:
        if len(selected) >= config.TOTAL_PICKS:
            break
        if not fixture_open(candidate):
            continue
        if league_count[candidate["d"]] >= config.MAX_PER_LEAGUE:
            continue
        if family_count[candidate["family"]] >= config.MAX_PER_FAMILY:
            continue
        if candidate["tier"] == "Upside" and upside_used >= config.UPSIDE_CAP:
            continue
        take(candidate)

    skips = []
    skip_counts: Counter = Counter()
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
            "d": candidate["d"],
            "h": candidate["h"],
            "a": candidate["a"],
            "m": candidate["m"],
            "family": candidate["family"],
            "tier": candidate["tier"],
            "pc": candidate["pc"],
            "strength": candidate["strength"],
            "reason": reason,
        })

    return selected, skips, dict(sorted(skip_counts.items()))


def select(
    document: dict,
    sidecar: dict | None,
    learning_state: dict | None,
    ht_divisions: set[str] | None = None,
) -> dict:
    """Run the hard checks and the single chance-ranked selection pass."""
    pool = market_pool()
    pool_set = set(pool)
    fixtures = form_index(sidecar)
    if ht_divisions is None:
        ht_divisions = ht_divisions_from_form(sidecar)

    considered = 0
    skipped_ht = 0
    skipped_invalid_pc = 0
    skipped_extra = 0
    skipped_guard = 0
    guarded = learning.guarded_families(learning_state)
    rejections: Counter = Counter()
    passing: list[dict] = []

    for source in document.get("rows", []):
        row = strip_row(source)
        market_id = row.get("m")
        if market_id not in pool_set:
            continue
        if row.get("d") not in MAIN_DIVISIONS:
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
        candidate = evaluate_candidate(row, market, pc, fixture)
        for name, check in candidate["checks"].items():
            if not check["pass"]:
                rejections[name] += 1
        if candidate["passing"]:
            passing.append(candidate)

    passing.sort(key=lambda c: (-c["pc"], -c["strength"], c["d"], c["h"], c["a"], c["m"]))
    picks, skips, skip_counts = _choose(passing)
    tier_counts = {name: 0 for name in config.TIER_NAMES}
    for pick in picks:
        tier_counts[pick["tier"]] = tier_counts.get(pick["tier"], 0) + 1

    return {
        "date": document.get("date"),
        "market_pool": list(pool),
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
