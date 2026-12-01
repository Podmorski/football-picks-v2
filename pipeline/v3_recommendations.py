"""V3 preview recommendation policy, selection and deterministic explanations.

This module never registers markets, changes probabilities or writes a forward
record. It reuses daily-best-v1 ranking and ticket-construction-v3 search with an
explicit production-market pool. Actual prices belong only in private previews.
"""
from __future__ import annotations

import json
from pathlib import Path

from . import daily_best, ticket_construction
from .markets import MARKET_BY_ID

POLICY_VERSION = "v3-recommendations-v1"
SCHEMA_VERSION = 1
PREVIEW_LABEL = "V3 preview — not part of the forward performance record"
TICKET_PREVIEW_LABEL = "V3 preview — not a frozen forward proposal or performance record."
EXPANDED_MESSAGE = "expanded-market fallback — no Tier-A/B construction available"
EXPANDED_UNAVAILABLE_MESSAGE = "expanded-market fallback attempted — no valid construction available"
HISTORICAL_NOTE = (
    "Historical evidence; not calibrated chances. "
    "Model probability remains the calibrated estimate."
)


def _ids(family: str, *codes: str) -> frozenset[str]:
    return frozenset(f"{family}:{code}" for code in codes)


# Tier A is deliberately a literal whitelist. In particular, GOAL_RANGE_1H
# covers the existing HT goal ranges; no second-half or research id is implied.
TIER_A_IDS = frozenset().union(
    _ids("RESULT", "1", "X", "2"),
    _ids("DOUBLE_CHANCE", "1X", "12", "X2"),
    _ids("BTTS", "GG", "NG"),
    _ids(
        "GOAL_RANGE_FT",
        "0-1", "0-2", "0-3", "0-4",
        "1+", "2+", "3+", "4+", "5+",
    ),
    _ids("HALF_RESULT", "I1", "IX", "I2"),
    _ids(
        "GOAL_RANGE_1H",
        "I0", "I1", "I2", "I3", "I1+", "I2+", "I3+",
        "I0-1", "I0-2", "I1-2", "I2-3",
    ),
    _ids(
        "HTFT",
        "1-1", "1-X", "1-2", "X-1", "X-X", "X-2", "2-1", "2-X", "2-2",
    ),
    _ids(
        "TEAM_GOALS",
        "I1 0", "I1 1+", "I1 2+", "I1 3+",
        "I2 0", "I2 1+", "I2 2+", "I2 3+",
    ),
)

# Every Tier-B id already exists in pipeline/markets.py. The similarly named
# RESULT_AND_BTTS / DC_AND_BTTS / BTTS_AND_GOALS ids are Task-17 research only
# and intentionally cannot appear here.
TIER_B_IDS = frozenset().union(
    _ids(
        "HTFT_AND_GOALS",
        "1-1&2+", "1-1&3+", "2-2&2+", "2-2&3+",
    ),
    _ids(
        "RESULT_AND_GOALS",
        "1&2+", "1&3+", "X&2+", "2&2+", "2&3+", "1&0-2",
    ),
    _ids(
        "DC_AND_GOALS",
        "1X&0-2", "1X&2+", "1X&3+", "X2&0-2", "X2&2+", "12&2+",
    ),
    _ids(
        "HTFT_COMBO",
        "1-1&gg", "1-1&ng", "X-1&gg", "X-1&ng", "X-X&gg",
        "X-2&gg", "X-2&ng", "2-2&gg", "2-2&ng",
    ),
    _ids(
        "HTFT_DC",
        "1X-1X", "1X-12", "1X-X2", "12-1X", "12-12", "12-X2",
        "X2-1X", "X2-12", "X2-X2",
    ),
    _ids("HALF_GOAL_COMBOS", "I1+&II1+"),
)

AUTOMATIC_IDS = TIER_A_IDS | TIER_B_IDS
WINNING_MARGIN_IDS = _ids("MARGIN", "HP 1", "HP 2", "HH 1 3+", "HH 2 3+")
RESEARCH_FAMILIES = frozenset({"RESULT_AND_BTTS", "DC_AND_BTTS", "BTTS_AND_GOALS"})


def policy_document() -> dict:
    """Price-free policy metadata suitable for a public response or test."""
    return {
        "schema_version": SCHEMA_VERSION,
        "policy_version": POLICY_VERSION,
        "preview_label": PREVIEW_LABEL,
        "ticket_preview_label": TICKET_PREVIEW_LABEL,
        "tier_a": sorted(TIER_A_IDS),
        "tier_b": sorted(TIER_B_IDS),
        "automatic_count": len(AUTOMATIC_IDS),
        "excluded": {
            "winning_margins": sorted(WINNING_MARGIN_IDS),
            "correct_score_prefix": "CORRECT_SCORE:",
            "research_families": sorted(RESEARCH_FAMILIES),
            "rule": "Only literal Tier-A/B ids are automatic; every production market remains explorable.",
        },
        "research_markets_activated": False,
        "forward_record_changed": False,
    }


def tier_for(market_id: str) -> str | None:
    if market_id in TIER_A_IDS:
        return "A"
    if market_id in TIER_B_IDS:
        return "B"
    return None


def automatic_candidates(candidates: list[dict]) -> list[dict]:
    """Filter a candidate pool without changing its ordering or numeric values."""
    return [candidate for candidate in candidates if str(candidate.get("m", "")) in AUTOMATIC_IDS]


def _fixture_stats(descriptive: dict | None, candidate: dict) -> dict | None:
    for fixture in (descriptive or {}).get("fixtures", []):
        if (fixture.get("d"), fixture.get("h"), fixture.get("a")) == (
            candidate.get("d"), candidate.get("h"), candidate.get("a"),
        ):
            return fixture
    return None


def _valid_rate(row: dict, rate_key: str, n_key: str) -> tuple[float, int] | None:
    rate = row.get(rate_key)
    n = row.get(n_key)
    if not isinstance(rate, (int, float)) or not isinstance(n, int) or n <= 0:
        return None
    return float(rate), n


def _pct(value: float) -> str:
    return f"{100.0 * value:.1f}%"


def _rate_sentence(label: str, sample: tuple[float, int] | None) -> str | None:
    if sample is None:
        return None
    rate, n = sample
    return f"{label} {_pct(rate)} (n={n})"


def combination_parts(market_id: str) -> list[str]:
    """Explain each part of a whitelisted combination in plain language."""
    market = MARKET_BY_ID[market_id]
    family, code = market.family, market.code
    result_words = {
        "1": "home win", "X": "draw", "2": "away win",
        "1X": "home win or draw", "12": "home or away win", "X2": "draw or away win",
    }
    if family in {"RESULT_AND_GOALS", "DC_AND_GOALS"}:
        result, goals = code.split("&", 1)
        return [f"Full-time: {result_words[result]}", f"Total goals: {goals}"]
    if family == "HTFT_AND_GOALS":
        htft, goals = code.split("&", 1)
        base = MARKET_BY_ID[f"HTFT:{htft}"].plain
        return [base, f"Total goals: {goals}"]
    if family == "HTFT_COMBO":
        htft, btts = code.split("&", 1)
        base = MARKET_BY_ID[f"HTFT:{htft}"].plain
        return [base, "Both teams score" if btts == "gg" else "At least one team does not score"]
    if family == "HTFT_DC":
        first, second = code.split("-", 1)
        return [f"Half-time: {result_words[first]}", f"Full-time: {result_words[second]}"]
    if family == "HALF_GOAL_COMBOS":
        first, second = code.split("&", 1)
        return [f"First-half goals: {first[1:]}", f"Second-half goals: {second[2:]}"]
    return [market.plain]


def _venue_summary(label: str, team: dict) -> tuple[str | None, str | None, dict]:
    window = team["windows"]["venue12"]
    n = int(window.get("n", 0))
    if n <= 0:
        return None, f"{label} venue history unavailable (n=0).", {"n": 0}
    summary = (
        f"{label} venue last {n}: W-D-L {window['w']}-{window['d']}-{window['l']}; "
        f"goals {window['gf']}-{window['ga']}; "
        f"BTTS {window['btts']['count']}/{n} ({_pct(window['btts']['rate'])}); "
        f"over 2.5 {window['over25']['count']}/{n} ({_pct(window['over25']['rate'])})."
    )
    streaks = team.get("streaks", {}).get("venue", {})
    current = [f"{name.replace('_', ' ')} {int(value)}" for name, value in streaks.items() if int(value) > 0]
    streak_text = (
        f"{label} current venue streaks: " + (", ".join(current) if current else "all listed streaks 0") + "."
    )
    detail = {
        "n": n,
        "wdl": [window["w"], window["d"], window["l"]],
        "gf": window["gf"],
        "ga": window["ga"],
        "btts": window["btts"],
        "over25": window["over25"],
        "ht": window["ht"],
        "htft": window["htft"],
        "streaks": streaks,
    }
    return summary, streak_text, detail


def explain_candidate(candidate: dict, source_row: dict | None = None, fixture: dict | None = None) -> dict:
    """Build stable text solely from row evidence and a descriptive sidecar."""
    market_id = str(candidate["m"])
    market = MARKET_BY_ID[market_id]
    row = source_row or {}
    summary: list[str] = []
    unavailable: list[str] = []
    row_samples = [
        _rate_sentence("League historical rate", _valid_rate(row, "lr", "ln")),
        _rate_sentence("Home-at-home historical rate", _valid_rate(row, "hr", "hn")),
        _rate_sentence("Away-at-away historical rate", _valid_rate(row, "ar", "an")),
    ]
    summary.extend(text for text in row_samples if text is not None)

    venue_details: dict[str, dict] = {}
    if fixture is None:
        unavailable.append("Descriptive venue, streak and head-to-head history unavailable for this fixture.")
    else:
        for label, key in (("Home", "home"), ("Away", "away")):
            venue, streaks, detail = _venue_summary(label, fixture[key])
            if venue is None:
                unavailable.extend(text for text in (streaks,) if text)
            else:
                summary.extend((venue, streaks or ""))
            venue_details[key] = detail
        h2h = fixture.get("h2h", {})
        n = int(h2h.get("n", 0))
        if n == 0:
            unavailable.append("No prior head-to-head meetings in loaded history (n=0).")
        else:
            summary.append(
                f"Head-to-head n={n}: current home W-D-L {h2h['w']}-{h2h['d']}-{h2h['l']}; "
                f"goals {h2h['gf']}-{h2h['ga']}; "
                f"BTTS {h2h['btts']['count']}/{n} ({_pct(h2h['btts']['rate'])}); "
                f"over 2.5 {h2h['over25']['count']}/{n} ({_pct(h2h['over25']['rate'])})."
            )

        # Add the directly relevant HT/FT historical frequency where the sidecar
        # has an exact matching bucket. Other HT markets retain their applicable
        # HT n in venue_details instead of inventing a total-goals frequency.
        if market.family in {"HTFT", "HTFT_AND_GOALS", "HTFT_COMBO"}:
            htft_code = market.code.split("&", 1)[0]
            for label, key in (("Home", "home"), ("Away", "away")):
                detail = venue_details[key]
                n = int(detail.get("htft", {}).get("n", 0))
                rate = detail.get("htft", {}).get(htft_code) if n else None
                if n <= 0 or rate is None:
                    unavailable.append(f"{label} HT/FT history for {htft_code} unavailable (applicable n={n}).")
                else:
                    count = round(rate * n)
                    summary.append(f"{label} venue HT/FT {htft_code}: {count}/{n} ({_pct(rate)}), applicable n={n}.")
        elif market.family == "HALF_RESULT":
            result_code = market.code[1:]
            for label, key in (("Home", "home"), ("Away", "away")):
                detail = venue_details[key]
                n = int(detail.get("ht", {}).get("n", 0))
                rate = detail.get("ht", {}).get(result_code) if n else None
                if n <= 0 or rate is None:
                    unavailable.append(f"{label} HT history unavailable (applicable n={n}).")
                else:
                    summary.append(f"{label} venue HT {result_code}: {_pct(rate)}, applicable n={n}.")

    if not summary:
        unavailable.append("No historical sample is available for this recommendation.")
        reason = "Historical evidence unavailable; calibrated model probability is shown without a history-based reason."
    else:
        reason = "; ".join(summary[:3])
        if not reason.endswith("."):
            reason += "."
    return {
        "reason": reason,
        "evidence": {
            "summary": [text for text in summary if text],
            "unavailable": unavailable,
            "venue": venue_details,
            "h2h_n": int((fixture or {}).get("h2h", {}).get("n", 0)) if fixture is not None else None,
            "note": HISTORICAL_NOTE,
        },
    }


def enrich_candidate(candidate: dict, source_row: dict | None, descriptive: dict | None) -> dict:
    market_id = str(candidate["m"])
    tier = tier_for(market_id)
    item = dict(candidate)
    item["tier"] = tier
    item["category"] = "Core" if tier == "A" else "Combo" if tier == "B" else "Expanded"
    item["plain"] = MARKET_BY_ID[market_id].plain
    item["parts"] = combination_parts(market_id) if market_id in AUTOMATIC_IDS else [MARKET_BY_ID[market_id].plain]
    item["model_ev"] = round(float(item["pc"]) * float(item["odds"]) - 1.0, 8)
    item["break_even"] = 1.0 / float(item["odds"])
    item.update(explain_candidate(item, source_row, _fixture_stats(descriptive, item)))
    return item


def candidate_menu(document: dict, snapshot: dict, descriptive: dict | None = None) -> tuple[list[dict], list[dict]]:
    """Return (automatic, expanded) priced/unstarted pools from existing machinery."""
    full = ticket_construction.candidate_menu(document, snapshot)
    rows = {
        (row.get("d"), row.get("h"), row.get("a"), row.get("m")): row
        for row in document.get("rows", [])
    }
    enriched = [
        enrich_candidate(
            candidate,
            rows.get((candidate["d"], candidate["h"], candidate["a"], candidate["m"])),
            descriptive,
        )
        for candidate in full
    ]
    return automatic_candidates(enriched), enriched


def select_daily_preview(candidates: list[dict]) -> dict:
    """Daily-best-v1 mechanics after the Tier-A/B filter, capped without padding."""
    selection = daily_best.select_daily(automatic_candidates(candidates))
    return {
        "label": PREVIEW_LABEL,
        "policy_version": POLICY_VERSION,
        "band": {"low": daily_best.BAND_LOW, "high": daily_best.BAND_HIGH},
        "min_odds": daily_best.MIN_ODDS,
        "limit": daily_best.DAILY_LIMIT,
        "rows": daily_best.visible_rows(selection),
        "eligible_fixtures": selection["eligible_fixtures"],
        "in_band_fixtures": selection["in_band_fixtures"],
        "outside_count": len(selection["outside"]),
        "rejected": selection["rejected"],
    }


PREVIEW_TICKET_SPECS = {
    "best2": {
        **ticket_construction.SPECS["best2"],
        "label": "High-probability",
        "profile": "highest_probability",
    },
    "around3": {
        "label": "2.50–4.00 combo", "target": 3.16, "low": 2.50, "high": 4.00,
        "floor": 2.00, "min_legs": 1, "max_legs": 3, "rank_distance": True,
        "required_fixtures": 1, "profile": "preferred_or_highest_probability",
        "unavailable": "unavailable — no eligible priced fixture",
    },
    "around5": {
        "label": "4.00+ multi-bet", "target": None, "low": 4.00, "high": None,
        "floor": 4.00, "min_legs": 3, "max_legs": 5, "rank_distance": False,
        "required_fixtures": 3, "profile": "minimum_combined_odds",
        "unavailable": "unavailable — fewer than three distinct eligible priced fixtures",
    },
}


def _preview_unavailable(menu: list[dict], key: str, reason: str | None = None) -> dict:
    spec = PREVIEW_TICKET_SPECS[key]
    tier, individual_min, _fixtures = ticket_construction._choose_tier(menu, spec["min_legs"])
    return {
        "type": key, "label": spec["label"], "status": "unavailable",
        "reason": reason or spec["unavailable"],
        "legs": [], "combined_probability": None, "combined_odds": None,
        "construction": {
            "policy": ticket_construction.CONSTRUCTION_VERSION_V3, "band": "unavailable",
            "band_message": "unavailable",
            "band_low": spec["low"], "band_high": spec["high"], "floor": spec["floor"],
            "individual_price_tier": tier,
            "individual_price_min": individual_min,
            "individual_floor_relaxed": tier != "preferred",
            "individual_floor_message": "" if tier == "preferred" else ticket_construction.PRICE_TIER_MESSAGE[tier],
            "overlap_relaxed": False, "overlap_message": "", "overlap_level": "none",
        },
        "_ranked": [],
    }


def _build_preview_ticket(menu: list[dict], key: str) -> dict:
    spec = PREVIEW_TICKET_SPECS[key]
    tier, individual_min, fixtures = ticket_construction._choose_tier(menu, spec["min_legs"])
    if len(fixtures) < spec["required_fixtures"]:
        return _preview_unavailable(menu, key)
    combos, method = ticket_construction.search(fixtures, spec)
    profile = spec["profile"]
    if profile == "highest_probability":
        ranked = sorted(combos, key=lambda legs: ticket_construction._rank_key(legs, spec))
        band, message = "no_band", "no combined-odds target"
    elif profile == "preferred_or_highest_probability":
        preferred = [
            legs for legs in combos
            if spec["low"] <= ticket_construction.combined(legs)[1] <= spec["high"]
        ]
        if preferred:
            ranked = sorted(preferred, key=lambda legs: ticket_construction._rank_key(legs, spec))
            band, message = "preferred", "in preferred range"
        else:
            ranked = sorted(combos, key=lambda legs: (
                -ticket_construction.combined(legs)[0],
                -(ticket_construction.combined(legs)[0] * ticket_construction.combined(legs)[1] - 1.0),
                len(legs), ticket_construction._identity(legs),
            ))
            band, message = "outside", "outside preferred range"
    else:
        ranked = sorted(
            (legs for legs in combos if ticket_construction.combined(legs)[1] >= spec["low"]),
            key=lambda legs: (
                -ticket_construction.combined(legs)[0],
                -(ticket_construction.combined(legs)[0] * ticket_construction.combined(legs)[1] - 1.0),
                len(legs), ticket_construction._identity(legs),
            ),
        )
        if not ranked:
            return _preview_unavailable(
                menu, key, "unavailable — no compliant 4.00+ combination from the eligible priced pool",
            )
        band, message = "preferred", "actual combined odds at least 4.00"
    best = ranked[0]
    probability, odds = ticket_construction.combined(best)
    return {
        "type": key, "label": spec["label"], "status": "available", "reason": "",
        "legs": best,
        "combined_probability": round(probability, 8),
        "combined_odds": round(odds, 6),
        "model_ev": round(probability * odds - 1.0, 6),
        "construction": {
            "policy": ticket_construction.CONSTRUCTION_VERSION_V3, "band": band,
            "band_message": message,
            "band_low": spec["low"], "band_high": spec["high"], "floor": spec["floor"],
            "achieved_odds": round(odds, 6),
            "individual_price_tier": tier,
            "individual_price_min": individual_min,
            "individual_floor_relaxed": tier != "preferred",
            "individual_floor_message": "" if tier == "preferred" else ticket_construction.PRICE_TIER_MESSAGE[tier],
            "overlap_relaxed": False, "overlap_message": "", "overlap_level": "none", **method,
        },
        "_ranked": ranked,
    }


def _apply_overlap(proposal: dict, chosen: list[list[dict]]) -> None:
    picked, level = ticket_construction._pick_with_overlap(proposal["_ranked"], chosen)
    chosen.append(picked)
    probability, odds = ticket_construction.combined(picked)
    proposal["legs"] = picked
    proposal["combined_probability"] = round(probability, 8)
    proposal["combined_odds"] = round(odds, 6)
    proposal["model_ev"] = round(probability * odds - 1.0, 6)
    proposal["construction"]["achieved_odds"] = round(odds, 6)
    proposal["construction"]["overlap_relaxed"] = level > 0
    proposal["construction"]["overlap_message"] = "cross-ticket overlap relaxation" if level > 0 else ""
    proposal["construction"]["overlap_level"] = "none" if level == 0 else "shared_leg" if level == 1 else "relaxed"


def construct_ticket_previews(core_menu: list[dict], expanded_menu: list[dict] | None = None) -> list[dict]:
    """Construct in v3 order, expanding only a ticket with no Tier-A/B option."""
    core = automatic_candidates(core_menu)
    chosen: list[list[dict]] = []
    selected = []
    for key in ticket_construction.ORDER:
        primary = _build_preview_ticket(core, key)
        proposal = primary
        expanded_attempted = False
        expanded_used = False
        if primary["status"] != "available" and expanded_menu is not None:
            expanded_attempted = True
            fallback = _build_preview_ticket(expanded_menu, key)
            if fallback["status"] == "available":
                primary.pop("_ranked", None)
                proposal = fallback
                expanded_used = True
            else:
                fallback.pop("_ranked", None)
        if proposal["status"] == "available":
            _apply_overlap(proposal, chosen)
        proposal.pop("_ranked", None)
        construction = proposal["construction"]
        construction["constructor_policy"] = ticket_construction.CONSTRUCTION_VERSION_V3
        construction["policy"] = POLICY_VERSION
        construction["market_pool"] = "expanded" if expanded_used else "tier_a_b"
        construction["expanded_market_attempted"] = expanded_attempted
        construction["expanded_market_fallback"] = expanded_used
        construction["expanded_market_message"] = (
            EXPANDED_MESSAGE if expanded_used
            else EXPANDED_UNAVAILABLE_MESSAGE if expanded_attempted
            else ""
        )
        if expanded_attempted and not expanded_used:
            proposal["reason"] = f"{proposal['reason']}; {EXPANDED_UNAVAILABLE_MESSAGE}"
        proposal["allocation"] = {"state": "preview_only" if proposal["status"] == "available" else "unbet"}
        proposal["preview_label"] = TICKET_PREVIEW_LABEL
        selected.append(proposal)
    return selected


def build_preview(document: dict, snapshot: dict, descriptive: dict | None = None) -> dict:
    """Build one deterministic private preview from an already frozen snapshot."""
    core, expanded = candidate_menu(document, snapshot, descriptive)
    return {
        "schema_version": SCHEMA_VERSION,
        "policy_version": POLICY_VERSION,
        "label": PREVIEW_LABEL,
        "round_date": document.get("date") or snapshot.get("round_date"),
        "snapshot_identity": {
            "round_date": snapshot.get("round_date"),
            "fetched_at": snapshot.get("fetched_at"),
        },
        "policy": policy_document(),
        "daily": {**select_daily_preview(core), "candidates": core},
        "tickets": construct_ticket_previews(core, expanded),
    }


def preview_text(payload: dict) -> str:
    return json.dumps(payload, ensure_ascii=False, sort_keys=True, indent=1) + "\n"


def write_preview(path: Path, document: dict, snapshot: dict, descriptive: dict | None = None) -> dict:
    payload = build_preview(document, snapshot, descriptive)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(preview_text(payload), encoding="utf-8")
    return payload
