"""Synthetic acceptance contracts for the isolated V3 preview engine."""
from __future__ import annotations

import json
from collections import defaultdict

import pytest

from pipeline import daily_best, ticket_construction, v3_recommendations as v3
from pipeline.markets import MARKETS, MARKET_BY_ID
from pipeline.model.additional_markets import AUGMENTED_IDS


def leg(home: str, market: str, pc: float, odds: float, away: str = "Away", div: str = "E0") -> dict:
    return {"d": div, "h": home, "a": away, "k": "20:00", "m": market, "pc": pc, "odds": odds}


def row(home: str, market: str, pc: float, away: str = "Away", div: str = "E0") -> dict:
    return {
        "d": div, "h": home, "a": away, "k": "20:00", "m": market,
        "p": pc, "pc": pc, "lr": 0.50, "ln": 100,
        "hr": 0.55, "hn": 10, "ar": 0.45, "an": 8,
    }


def fixture(home: str, prices: dict, away: str = "Away", div: str = "E0") -> dict:
    return {"div": div, "home": home, "away": away, "kickoff": "20:00", "prices": prices}


def document(rows: list[dict]) -> dict:
    return {"date": "2026-11-24", "rows": rows}


def snapshot(fixtures: list[dict]) -> dict:
    return {
        "round_date": "2026-11-24", "fetched_at": "2026-11-24T13:00:00+00:00",
        "fixtures": fixtures, "started_not_priced": [],
    }


def by_type(tickets: list[dict], key: str) -> dict:
    return next(ticket for ticket in tickets if ticket["type"] == key)


def test_exact_tier_whitelist_is_production_only_and_research_is_inactive() -> None:
    families: dict[str, set[str]] = defaultdict(set)
    for market_id in v3.AUTOMATIC_IDS:
        families[market_id.split(":", 1)[0]].add(market_id)
    assert {name: len(ids) for name, ids in families.items()} == {
        "RESULT": 3, "DOUBLE_CHANCE": 3, "BTTS": 2, "GOAL_RANGE_FT": 9,
        "HALF_RESULT": 3, "GOAL_RANGE_1H": 11, "HTFT": 9, "TEAM_GOALS": 8,
        "HTFT_AND_GOALS": 4, "RESULT_AND_GOALS": 6, "DC_AND_GOALS": 6,
        "HTFT_COMBO": 9, "HTFT_DC": 9, "HALF_GOAL_COMBOS": 1,
    }
    assert len(v3.TIER_A_IDS) == 48
    assert len(v3.TIER_B_IDS) == 35
    assert len(v3.AUTOMATIC_IDS) == 83
    assert all(market_id in MARKET_BY_ID for market_id in v3.AUTOMATIC_IDS)
    assert v3.TIER_A_IDS.isdisjoint(v3.TIER_B_IDS)
    assert v3.AUTOMATIC_IDS.isdisjoint(v3.WINNING_MARGIN_IDS)
    assert not any(market_id.startswith("CORRECT_SCORE:") for market_id in v3.AUTOMATIC_IDS)
    assert v3.AUTOMATIC_IDS.isdisjoint(AUGMENTED_IDS)
    assert not any(market_id.split(":", 1)[0] in v3.RESEARCH_FAMILIES for market_id in v3.AUTOMATIC_IDS)
    # Existing HT ranges and representative basic combinations are explicit.
    assert {"GOAL_RANGE_1H:I0-1", "GOAL_RANGE_1H:I1-2", "GOAL_RANGE_1H:I2+"} <= v3.TIER_A_IDS
    assert {
        "HTFT_AND_GOALS:1-1&2+", "HTFT_AND_GOALS:2-2&3+",
        "RESULT_AND_GOALS:1&0-2", "DC_AND_GOALS:X2&2+",
        "HTFT_COMBO:X-1&ng", "HTFT_DC:1X-X2", "HALF_GOAL_COMBOS:I1+&II1+",
    } <= v3.TIER_B_IDS
    assert "RESULT_AND_BTTS:1&gg" not in MARKET_BY_ID
    assert "BTTS_AND_GOALS:GG&3+" not in MARKET_BY_ID
    assert v3.policy_document()["research_markets_activated"] is False


def test_daily_selection_is_parity_after_filtering_and_caps_twelve_without_padding() -> None:
    rows = []
    fixtures = []
    for index in range(15):
        home = f"H{index:02d}"
        away = f"A{index:02d}"
        pc = 0.40 + index * 0.01
        rows.extend((row(home, "RESULT:1", pc, away), row(home, "MARGIN:HP 1", 0.99, away)))
        fixtures.append(fixture(home, {"RESULT:1": 1.90, "MARGIN:HP 1": 1.90}, away))
    core, expanded = v3.candidate_menu(document(rows), snapshot(fixtures))
    preview = v3.select_daily_preview(expanded)
    expected = daily_best.visible_rows(daily_best.select_daily(v3.automatic_candidates(core)))
    assert [(item["h"], item["m"]) for item in preview["rows"]] == [
        (item["h"], item["m"]) for item in expected
    ]
    assert len(preview["rows"]) == 12
    assert len({(item["d"], item["h"], item["a"]) for item in preview["rows"]}) == 12
    assert all(item["m"] == "RESULT:1" for item in preview["rows"])
    assert preview["label"] == "V3 preview — not part of the forward performance record"


def test_daily_pool_keeps_low_pc_but_rejects_started_short_unpriced_and_invalid_rows() -> None:
    rows = [
        row("LowPc", "BTTS:GG", 0.20), row("Short", "RESULT:1", 0.60),
        row("Started", "RESULT:1", 0.90), row("Invalid", "RESULT:1", 1.0),
        row("Unpriced", "RESULT:1", 0.60), row("MarginOnly", "MARGIN:HP 1", 0.90),
    ]
    snap = snapshot([
        fixture("LowPc", {"BTTS:GG": 1.80}), fixture("Short", {"RESULT:1": 1.19}),
        fixture("Started", {"RESULT:1": 1.80}), fixture("Invalid", {"RESULT:1": 1.80}),
        fixture("Unpriced", {}), fixture("MarginOnly", {"MARGIN:HP 1": 1.80}),
    ])
    snap["started_not_priced"] = [{"div": "E0", "home": "Started", "away": "Away"}]
    core, _expanded = v3.candidate_menu(document(rows), snap)
    preview = v3.select_daily_preview(core)
    assert [(item["h"], item["pc"]) for item in preview["rows"]] == [("LowPc", 0.20)]
    assert preview["eligible_fixtures"] == 1


def test_required_celtic_feyenoord_contrast_uses_tier_a_around_three() -> None:
    candidates = [
        leg("Celtic", "MARGIN:HH 1 3+", 0.474, 2.11, "Celtic Opp"),
        leg("Feyenoord", "MARGIN:HP 1", 0.641, 1.56, "Feyenoord Opp"),
        leg("Tier A Home", "RESULT:1", 0.56, 1.80, "Home Opp"),
        leg("Tier A BTTS", "BTTS:GG", 0.62, 1.60, "BTTS Opp"),
    ]
    tickets = v3.construct_ticket_previews(candidates, candidates)
    around3 = by_type(tickets, "around3")
    assert around3["status"] == "available"
    assert {(item["h"], item["m"]) for item in around3["legs"]} == {
        ("Tier A Home", "RESULT:1"), ("Tier A BTTS", "BTTS:GG"),
    }
    assert around3["combined_probability"] == pytest.approx(0.3472)
    assert around3["combined_odds"] == pytest.approx(2.88)
    assert around3["construction"]["band"] == "preferred"
    assert around3["construction"]["market_pool"] == "tier_a_b"
    assert around3["construction"]["expanded_market_fallback"] is False
    assert not any(item["m"] in v3.WINNING_MARGIN_IDS for item in around3["legs"])


def test_high_probability_and_five_ten_specs_use_core_distinct_fixtures() -> None:
    menu = [
        leg("A", "RESULT:1", 0.80, 1.70, "AA"),
        leg("B", "BTTS:GG", 0.75, 1.80, "BB"),
        leg("C", "DOUBLE_CHANCE:1X", 0.85, 1.70, "CC"),
        leg("D", "GOAL_RANGE_FT:2+", 0.70, 1.70, "DD"),
    ]
    tickets = v3.construct_ticket_previews(menu)
    best = by_type(tickets, "best2")
    assert best["label"] == "High-probability"
    assert 2 <= len(best["legs"]) <= 3
    assert best["construction"]["band"] == "no_band"
    combo = by_type(tickets, "around5")
    assert combo["label"] == "4.00+ multi-bet"
    assert 3 <= len(combo["legs"]) <= 5
    assert combo["combined_odds"] >= 4.00
    assert combo["construction"]["band"] == "preferred"
    for ticket in tickets:
        keys = {(item["d"], item["h"], item["a"]) for item in ticket["legs"]}
        assert len(keys) == len(ticket["legs"])


def test_individual_price_tiers_and_unavailable_allocation_are_visible() -> None:
    preferred = by_type(v3.construct_ticket_previews([
        leg("A", "RESULT:1", 0.8, 1.25, "AA"), leg("B", "RESULT:1", 0.8, 1.30, "BB"),
    ]), "best2")
    assert preferred["construction"]["individual_price_tier"] == "preferred"
    relaxed = by_type(v3.construct_ticket_previews([
        leg("A", "RESULT:1", 0.8, 1.15, "AA"), leg("B", "RESULT:1", 0.8, 1.30, "BB"),
    ]), "best2")
    assert relaxed["construction"]["individual_price_tier"] == "relaxed_1_10"
    assert relaxed["construction"]["individual_floor_message"] == "preferred individual-odds floor relaxed to 1.10"
    lowest = by_type(v3.construct_ticket_previews([
        leg("A", "RESULT:1", 0.8, 1.05, "AA"), leg("B", "RESULT:1", 0.8, 1.30, "BB"),
    ]), "best2")
    assert lowest["construction"]["individual_price_tier"] == "relaxed_below_1_10"
    unavailable = by_type(v3.construct_ticket_previews([leg("Only", "RESULT:1", 0.8, 2.0)]), "best2")
    assert unavailable["status"] == "unavailable"
    assert unavailable["legs"] == []
    assert unavailable["allocation"] == {"state": "unbet"}


def test_combined_odds_band_fallbacks_and_bounded_dp_are_disclosed(monkeypatch: pytest.MonkeyPatch) -> None:
    outside = by_type(v3.construct_ticket_previews([leg("A", "RESULT:1", 0.6, 2.00)]), "around3")
    assert outside["construction"]["band"] == "outside"
    assert outside["construction"]["band_message"] == "outside preferred range"
    assert outside["label"] == "2.50–4.00 combo"
    compliant = by_type(v3.construct_ticket_previews([
        leg("A", "RESULT:1", 0.6, 2.00), leg("B", "RESULT:1", 0.6, 2.00),
    ]), "around3")
    assert compliant["construction"]["band"] == "preferred"
    assert 2.50 <= compliant["combined_odds"] <= 4.00
    unavailable = by_type(v3.construct_ticket_previews([
        leg("A", "RESULT:1", 0.8, 1.20, "AA"), leg("B", "RESULT:1", 0.8, 1.20, "BB"),
        leg("C", "RESULT:1", 0.8, 1.20, "CC"),
    ]), "around5")
    assert unavailable["status"] == "unavailable"
    assert unavailable["reason"] == "unavailable — no compliant 4.00+ combination from the eligible priced pool"
    assert unavailable["legs"] == []
    assert unavailable["label"] == "4.00+ multi-bet"
    monkeypatch.setattr(ticket_construction, "EXACT_COMBINATION_CAP", 0)
    bounded = by_type(v3.construct_ticket_previews([
        leg("A", "RESULT:1", 0.8, 1.50, "AA"), leg("B", "RESULT:1", 0.8, 1.60, "BB"),
    ]), "best2")
    assert bounded["construction"]["method"] == "bounded_dp"
    assert bounded["construction"]["exact"] is False
    assert "no global maximum-pc optimality claim" in bounded["construction"]["note"]


def test_expanded_fallback_is_only_for_an_unavailable_core_ticket() -> None:
    margins = [
        leg("Celtic", "MARGIN:HH 1 3+", 0.474, 2.11, "Celtic Opp"),
        leg("Feyenoord", "MARGIN:HP 1", 0.641, 1.56, "Feyenoord Opp"),
    ]
    best = by_type(v3.construct_ticket_previews([], margins), "best2")
    assert best["status"] == "available"
    assert best["construction"]["expanded_market_fallback"] is True
    assert best["construction"]["expanded_market_message"] == v3.EXPANDED_MESSAGE
    assert best["construction"]["market_pool"] == "expanded"
    core = [leg("Tier A Home", "RESULT:1", 0.56, 1.80, "Home Opp"), leg("Tier A BTTS", "BTTS:GG", 0.62, 1.60, "BTTS Opp")]
    around3 = by_type(v3.construct_ticket_previews(core, margins + core), "around3")
    assert around3["construction"]["expanded_market_fallback"] is False
    assert not any(item["m"] in v3.WINNING_MARGIN_IDS for item in around3["legs"])


def _window(n: int = 12) -> dict:
    htft = {code: None for code in ("1-1", "1-X", "1-2", "X-1", "X-X", "X-2", "2-1", "2-X", "2-2")}
    htft["X-1"] = 0.25 if n else None
    return {
        "n": n, "w": 6 if n else 0, "d": 3 if n else 0, "l": 3 if n else 0,
        "gf": 18 if n else 0, "ga": 12 if n else 0,
        "btts": {"count": 7 if n else 0, "rate": 7 / n if n else None},
        "over25": {"count": 8 if n else 0, "rate": 8 / n if n else None},
        "ht": {"n": n, "1": 0.5 if n else None, "X": 0.25 if n else None, "2": 0.25 if n else None},
        "htft": {"n": n, **htft},
    }


def descriptive(n: int = 12) -> dict:
    team = {
        "windows": {"venue12": _window(n)},
        "streaks": {"venue": {
            "win": 2 if n else 0, "unbeaten": 4 if n else 0, "winless": 0,
            "losing": 0, "drawing": 0, "btts": 3 if n else 0,
            "no_btts": 0, "over25": 2 if n else 0, "under25": 0,
        }},
    }
    return {"fixtures": [{
        "d": "E0", "h": "Home", "a": "Away", "home": team, "away": team,
        "h2h": {
            "n": 4, "w": 2, "d": 1, "l": 1, "gf": 7, "ga": 5,
            "btts": {"count": 3, "rate": 0.75}, "over25": {"count": 2, "rate": 0.5},
        },
    }]}


def test_explanations_are_deterministic_combo_aware_and_sample_sized() -> None:
    candidate = leg("Home", "BTTS:GG", 0.62, 1.60)
    source = row("Home", "BTTS:GG", 0.62)
    first = v3.explain_candidate(candidate, source, descriptive()["fixtures"][0])
    second = v3.explain_candidate(candidate, source, descriptive()["fixtures"][0])
    assert first == second
    assert json.dumps(first, sort_keys=True) == json.dumps(second, sort_keys=True)
    assert "League historical rate 50.0% (n=100)" in first["reason"]
    text = "\n".join(first["evidence"]["summary"])
    assert "Home venue last 12" in text
    assert "BTTS 7/12" in text
    assert "over 2.5 8/12" in text
    assert "current venue streaks" in text
    assert "Head-to-head n=4" in text
    assert first["evidence"]["note"] == v3.HISTORICAL_NOTE
    assert v3.combination_parts("HTFT_AND_GOALS:1-1&2+") == [
        MARKET_BY_ID["HTFT:1-1"].plain, "Total goals: 2+",
    ]
    assert v3.combination_parts("RESULT_AND_GOALS:1&0-2") == ["Full-time: home win", "Total goals: 0-2"]
    assert v3.combination_parts("DC_AND_GOALS:X2&2+") == ["Full-time: draw or away win", "Total goals: 2+"]
    assert v3.combination_parts("HTFT_COMBO:X-1&ng") == [
        MARKET_BY_ID["HTFT:X-1"].plain, "At least one team does not score",
    ]


def test_htft_evidence_uses_applicable_n_and_missing_history_is_not_zero_probability() -> None:
    candidate = leg("Home", "HTFT:X-1", 0.30, 3.20)
    explained = v3.explain_candidate(candidate, row("Home", "HTFT:X-1", 0.30), descriptive()["fixtures"][0])
    assert "Home venue HT/FT X-1: 3/12 (25.0%), applicable n=12." in explained["evidence"]["summary"]
    missing = v3.explain_candidate(candidate, {}, None)
    assert missing["reason"].startswith("Historical evidence unavailable")
    assert "No historical sample is available for this recommendation." in missing["evidence"]["unavailable"]
    assert "0.0%" not in missing["reason"]
    empty = descriptive(0)["fixtures"][0]
    empty_h2h = v3.explain_candidate(candidate, {}, empty)
    assert "Home venue history unavailable (n=0)." in empty_h2h["evidence"]["unavailable"]
    assert "Home HT/FT history for X-1 unavailable (applicable n=0)." in empty_h2h["evidence"]["unavailable"]


def test_preview_is_repeatable_does_not_mutate_catalogue_and_public_policy_has_no_prices() -> None:
    before = tuple(market.id for market in MARKETS)
    rows = [row("Home", "RESULT:1", 0.56), row("Home", "BTTS:GG", 0.62)]
    snap = snapshot([fixture("Home", {"RESULT:1": 1.80, "BTTS:GG": 1.60})])
    first = v3.build_preview(document(rows), snap, descriptive())
    second = v3.build_preview(document(rows), snap, descriptive())
    assert v3.preview_text(first) == v3.preview_text(second)
    assert tuple(market.id for market in MARKETS) == before
    public = json.dumps(v3.policy_document(), sort_keys=True)
    assert '"odds"' not in public and '"prices"' not in public and "2.11" not in public
    assert first["tickets"][0]["preview_label"] == v3.TICKET_PREVIEW_LABEL
