"""Daily pool, hard checks and strength-ordered selection.

Every check must pass; nothing is ever relaxed.  The only neutral state is
``form unavailable`` when the last-6 window has fewer than four matches.
"""
from __future__ import annotations

from collections import Counter
import math

from ..config import load_divisions
from ..markets import MARKET_BY_ID, MARKETS
from . import config, learning

_POOL_CACHE: tuple[str, ...] | None = None

# Only these fields reach selection; status/score columns are deliberately absent.
ROW_FIELDS = ("d", "h", "a", "k", "m", "p", "pc", "lr", "ln", "hr", "hn", "ar", "an")
MAIN_DIVISIONS = frozenset(league.code for league in load_divisions())


def strip_row(row: dict) -> dict:
    """Project a stored row onto the selection contract (no st/ht/ft)."""
    return {name: row.get(name) for name in ROW_FIELDS}


def market_pool() -> tuple[str, ...]:
    """Daily-pool market ids: every production market in the catalogue."""
    global _POOL_CACHE
    if _POOL_CACHE is None:
        _POOL_CACHE = tuple(market.id for market in MARKETS)
    return _POOL_CACHE


def v4_market(market) -> bool:
    if market.family not in config.V4_FAMILIES:
        return False
    if market.family not in ("GOAL_RANGE_FT", "GOAL_RANGE_1H", "GOAL_RANGE_2H"):
        return True
    code = market.code
    if code.startswith("II"):
        code = code[2:]
    elif code.startswith("I"):
        code = code[1:]
    return (
        code == "0"
        or (len(code) == 2 and code[0].isdigit() and code[1] == "+")
        or (len(code) == 3 and code[:2] == "0-" and code[2].isdigit())
    )


def v4_market_pool() -> tuple[str, ...]:
    return tuple(market.id for market in MARKETS if v4_market(market))


def pool_family_counts() -> dict[str, int]:
    return dict(sorted(Counter(market.family for market in MARKETS).items()))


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


def _goal_direction(token: str) -> str | None:
    if token.endswith("+"):
        return "more"
    if "-" in token:
        return "fewer"
    return None


def _team_goal_side(family: str, code: str) -> str:
    prefix = code.split(" ", 1)[0]
    if family == "TEAM_GOALS":
        return "home" if prefix == "I1" else "away"
    return "home" if prefix in ("I1", "II1") else "away"


def _result_side(token: str) -> str | None:
    return {"1": "home", "2": "away"}.get(token)


def _dc_side(token: str) -> str | None:
    return {"1X": "home", "X2": "away"}.get(token)


def _htft_side(code: str) -> str | None:
    return _result_side(code.split("-", 1)[1]) if "-" in code else None


def _goals_part(kind: str, sides=("home", "away"), mode="total") -> dict:
    return {"kind": kind, "sides": tuple(sides), "mode": mode}


def _result_part(side: str | None) -> list[dict]:
    return [{"kind": "result", "side": side}] if side else []


def _form_parts(family: str, code: str) -> list[dict]:
    if family == "GOAL_RANGE_FT":
        direction = _goal_direction(code)
        return [_goals_part(direction)] if direction else []
    if family in ("GOAL_RANGE_1H", "GOAL_RANGE_2H"):
        token = code[1:] if family == "GOAL_RANGE_1H" else code[2:]
        direction = _goal_direction(token)
        return [_goals_part(direction)] if direction else []
    if family in ("TEAM_GOALS", "TEAM_GOALS_HALF"):
        token = code.split(" ", 1)[1]
        direction = "fewer" if token == "0" else "more"
        return [_goals_part(direction, (_team_goal_side(family, code),), "scored")]
    if family == "BTTS":
        return [_goals_part("more")] if code == "GG" else []
    if family in ("BTTS_1H", "BTTS_2H"):
        return [_goals_part("more")] if code.endswith("GG") else []
    if family == "HALF_GOAL_COMBOS":
        first, second = code.split("&")
        directions = [_goal_direction(first[1:]), _goal_direction(second[2:])]
        if directions[0] and directions[0] == directions[1]:
            return [_goals_part(directions[0])]
        return []
    if family == "RESULT_AND_GOALS":
        result_code, goal_code = code.split("&", 1)
        parts = _result_part(_result_side(result_code[0]))
        direction = _goal_direction(goal_code)
        if direction:
            parts.append(_goals_part(direction))
        return parts
    if family == "DC_AND_GOALS":
        dc_code, goal_code = code.split("&", 1)
        parts = _result_part(_dc_side(dc_code))
        direction = _goal_direction(goal_code)
        if direction:
            parts.append(_goals_part(direction))
        return parts
    if family == "HTFT_AND_GOALS":
        htft_code, goal_code = code.split("&", 1)
        parts = _result_part(_htft_side(htft_code))
        direction = _goal_direction(goal_code)
        if direction:
            parts.append(_goals_part(direction))
        return parts
    if family == "HTFT":
        return _result_part(_htft_side(code))
    if family == "HTFT_COMBO":
        htft_code, btts = code.split("&", 1)
        parts = _result_part(_htft_side(htft_code))
        if btts == "gg":
            parts.append(_goals_part("more"))
        return parts
    if family == "HTFT_DC":
        return _result_part(_dc_side(code.split("-", 1)[1]))
    if family == "HALF_RESULT":
        return _result_part({"I1": "home", "I2": "away"}.get(code))
    if family == "SECOND_HALF_RESULT":
        return _result_part({"II1": "home", "II2": "away"}.get(code))
    if family == "HALF_DC":
        return _result_part({"I1X": "home", "IX2": "away"}.get(code))
    if family == "SECOND_HALF_DC":
        return _result_part({"II1X": "home", "IIX2": "away"}.get(code))
    if family == "RESULT":
        return _result_part(_result_side(code))
    if family == "DOUBLE_CHANCE":
        return _result_part(_dc_side(code))
    if family == "MARGIN":
        return _result_part("home" if code.startswith(("HP 1", "HH 1")) else "away")
    if family == "WIN_BOTH_HALVES":
        return _result_part({"DP 1": "home", "DP 2": "away"}.get(code))
    if family == "WIN_TO_NIL":
        return _result_part({"SP 1": "home", "SP 2": "away"}.get(code))
    return []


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


def _points_value(block: dict, window: str) -> tuple[int, float | None]:
    stats = (block.get("windows") or {}).get(window) or {}
    n = int(stats.get("n") or 0)
    points_pm = stats.get("points_pm")
    if points_pm is None and stats.get("points") is not None and n > 0:
        points_pm = float(stats["points"]) / n
    return n, points_pm


def _max_streak(fixture: dict, sides: tuple[str, ...], key: str) -> int | None:
    values = []
    for side in sides:
        block = fixture.get(side) or {}
        overall = ((block.get("streaks") or {}).get("overall")) or {}
        if key not in overall:
            return None
        values.append(int(overall.get(key) or 0))
    return max(values) if values else None


def _ratio_points(ratio: float, kind: str) -> float:
    if kind == "more":
        scaled = (ratio - config.FORM_RATIO_MIN) / config.FORM_POINTS_SPAN
    else:
        scaled = (config.FORM_RATIO_MAX - ratio) / config.FORM_POINTS_SPAN
    return config.FORM_POINTS_MAX * max(0.0, min(1.0, scaled))


def _evaluate_goals_part(part: dict, fixture: dict) -> dict:
    sides = part["sides"]
    mode = part["mode"]
    kind = part["kind"]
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

    if not available:
        return {
            "kind": kind, "mode": mode, "sides": detail, "ratio": None,
            "available": False, "pass": True, "points": 0.0, "streak": None,
            "reason": "form unavailable (short window or long window empty)",
        }

    ratio = min(ratios) if kind == "more" else max(ratios)
    pass_form = ratio >= config.FORM_RATIO_MIN if kind == "more" else ratio <= config.FORM_RATIO_MAX
    reason = "ok"
    if not pass_form:
        reason = (
            "last-6 goals per match below 0.9 x last-12" if kind == "more"
            else "last-6 goals per match above 1.1 x last-12"
        )

    streak = None
    if mode == "total":
        streak_key = "under25" if kind == "more" else "over25"
        streak = _max_streak(fixture, sides, streak_key)
        if streak is not None:
            limit = config.UNDER25_STREAK_MIN if kind == "more" else config.OVER25_STREAK_MIN
            if streak >= limit:
                pass_form = False
                reason = (
                    f"active under-2.5 streak of {streak}" if kind == "more"
                    else f"active over-2.5 streak of {streak}"
                )

    return {
        "kind": kind, "mode": mode, "sides": detail, "ratio": round(ratio, 4),
        "available": True, "pass": pass_form, "points": round(_ratio_points(ratio, kind), 6),
        "streak": streak, "reason": reason,
    }


def _evaluate_result_part(part: dict, fixture: dict) -> dict:
    side = part["side"]
    block = fixture.get(side) or {}
    n6, points6 = _points_value(block, f"overall{config.FORM_SHORT_WINDOW}")
    n12, points12 = _points_value(block, f"overall{config.FORM_LONG_WINDOW}")
    if n6 < config.FORM_MIN_N or n12 <= 0 or points6 is None or points12 is None or points12 <= 0:
        return {
            "kind": "result", "side": side, "ratio": None, "available": False,
            "pass": True, "points": 0.0, "reason": "form unavailable (short window or long window empty)",
        }
    ratio = points6 / points12
    pass_form = ratio >= config.FORM_RATIO_MIN
    return {
        "kind": "result", "side": side, "ratio": round(ratio, 4), "available": True,
        "pass": pass_form,
        "points": round(
            config.FORM_POINTS_MAX * max(
                0.0,
                min(1.0, (ratio - config.FORM_RATIO_MIN) / config.FORM_POINTS_SPAN),
            ), 6,
        ),
        "reason": "ok" if pass_form else "backed side's points per game below 0.9 x last-12",
    }


def evaluate_form(family: str, code: str, fixture: dict | None) -> dict:
    parts = _form_parts(family, code)
    if not parts:
        return {
            "mode": "none", "sides": [], "ratio": None, "available": False,
            "under25_streak": None, "over25_streak": None, "points": 0.0,
            "pass": True, "direction": "not_applicable", "parts": [],
            "reason": "not applicable",
        }
    if fixture is None:
        return {
            "mode": "none", "sides": [], "ratio": None, "available": False,
            "under25_streak": None, "over25_streak": None, "points": 0.0,
            "pass": True, "direction": "combined", "parts": parts,
            "reason": "form unavailable (no sidecar fixture)",
        }

    evaluated = []
    for part in parts:
        if part["kind"] == "result":
            evaluated.append(_evaluate_result_part(part, fixture))
        else:
            evaluated.append(_evaluate_goals_part(part, fixture))
    applicable = [part for part in evaluated if part["available"]]
    if not applicable:
        return {
            "mode": "none", "sides": [], "ratio": None, "available": False,
            "under25_streak": None, "over25_streak": None, "points": 0.0,
            "pass": True, "direction": "combined", "parts": evaluated,
            "reason": "form unavailable (short window or long window empty)",
        }

    goals_parts = [part for part in applicable if part["kind"] in ("more", "fewer")]
    under25 = next((part["streak"] for part in goals_parts if part["kind"] == "more" and part["mode"] == "total"), None)
    over25 = next((part["streak"] for part in goals_parts if part["kind"] == "fewer" and part["mode"] == "total"), None)
    failing = next((part for part in applicable if not part["pass"]), None)
    direction = "combined" if len(evaluated) > 1 else evaluated[0]["kind"]
    return {
        "mode": goals_parts[0]["mode"] if goals_parts else "result",
        "sides": goals_parts[0]["sides"] if goals_parts else [],
        "ratio": goals_parts[0]["ratio"] if goals_parts else applicable[0]["ratio"],
        "available": True,
        "under25_streak": under25,
        "over25_streak": over25,
        "points": round(max(part["points"] for part in applicable), 6),
        "pass": failing is None,
        "direction": direction,
        "parts": evaluated,
        "reason": failing["reason"] if failing else "ok",
    }


def evaluate_candidate(
    row: dict, market, pc: float, fixture: dict | None, prob_field: str = "pc",
    *, fair_min: float | None = None, fair_max: float | None = None,
) -> dict:
    explicit_min = fair_min is not None
    explicit_max = fair_max is not None
    fair_min = config.FAIR_MIN if fair_min is None else fair_min
    fair_max = config.FAIR_MAX if fair_max is None else fair_max
    raw_pc = row.get(prob_field)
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

    fair_ok = fair is not None and (
        (fair >= fair_min or (explicit_min and math.isclose(fair, fair_min, rel_tol=1e-15)))
        and (fair <= fair_max or (explicit_max and math.isclose(fair, fair_max, rel_tol=1e-15)))
    )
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


def _choose(
    passing: list[dict], *, total_picks: int = config.TOTAL_PICKS,
    max_per_league: int = config.MAX_PER_LEAGUE,
    max_per_family: int = config.MAX_PER_FAMILY,
    upside_cap: int | None = config.UPSIDE_CAP,
) -> tuple[list[dict], list[dict], dict]:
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
        if len(selected) >= total_picks:
            break
        if not fixture_open(candidate):
            continue
        if league_count[candidate["d"]] >= max_per_league:
            continue
        if family_count[candidate["family"]] >= max_per_family:
            continue
        if candidate["tier"] == "Upside" and upside_cap is not None and upside_used >= upside_cap:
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
        elif league_count[candidate["d"]] >= max_per_league:
            reason = "league cap"
        elif family_count[candidate["family"]] >= max_per_family:
            reason = "family cap"
        elif candidate["tier"] == "Upside" and upside_cap is not None and upside_used >= upside_cap:
            reason = "upside cap"
        elif len(selected) >= total_picks:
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
    prob_field: str = "pc",
    *, rules: str = "v3",
) -> dict:
    """Run the hard checks and the single selection pass."""
    pool = v4_market_pool() if rules == "v4" else market_pool()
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
        raw_pc = row.get(prob_field)
        if raw_pc is None or not 0 < float(raw_pc) < 1:
            skipped_invalid_pc += 1
            continue
        considered += 1

        adj = learning.adjustment(learning_state, market_id, raw_pc)
        pc = max(1e-6, min(1.0 - 1e-6, float(raw_pc) + adj))
        fixture = fixtures.get((row.get("d"), row.get("h"), row.get("a")))
        candidate = evaluate_candidate(
            row, market, pc, fixture, prob_field=prob_field,
            fair_min=config.V4_FAIR_MIN if rules == "v4" else None,
            fair_max=config.V4_FAIR_MAX if rules == "v4" else None,
        )
        for name, check in candidate["checks"].items():
            if not check["pass"]:
                rejections[name] += 1
        if candidate["passing"]:
            passing.append(candidate)

    if rules == "v4":
        passing.sort(key=lambda c: (-c["strength"], -c["pc"], c["d"], c["h"], c["a"], c["m"]))
        picks, skips, skip_counts = _choose(
            passing, total_picks=config.V4_TOTAL_PICKS,
            max_per_league=config.V4_MAX_PER_LEAGUE,
            max_per_family=config.V4_MAX_PER_FAMILY, upside_cap=None,
        )
    else:
        passing.sort(key=lambda c: (-c["pc"], -c["strength"], c["d"], c["h"], c["a"], c["m"]))
        picks, skips, skip_counts = _choose(passing)
    tier_counts = {name: 0 for name in config.TIER_NAMES}
    for pick in picks:
        tier_counts[pick["tier"]] = tier_counts.get(pick["tier"], 0) + 1

    result = {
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
    if rules == "v4":
        result["rules"] = "v4"
    return result
