"""Synthetic tests for the engine daily pool, checks, strength and selection."""
from __future__ import annotations

import copy
import json
import random

import pytest

from pipeline.engine import config, learning, selection, tickets
from pipeline.markets import MARKETS

MAIN_CODES = (
    "E0", "E1", "E2", "E3", "EC", "SC0", "SC1", "SC2", "SC3",
    "D1", "D2", "I1", "I2", "SP1", "SP2", "F1", "F2", "N1",
    "B1", "P1", "T1", "G1",
)


def side(gf6=1.5, ga6=1.5, gf12=1.5, ga12=1.5, n6=6, n12=12, under25=0, over25=0, points6=10, points12=20):
    return {
        "windows": {
            "overall6": {
                "n": n6, "gf_pm": gf6, "ga_pm": ga6,
                "points": points6, "points_pm": points6 / n6 if n6 else None,
            },
            "overall12": {
                "n": n12, "gf_pm": gf12, "ga_pm": ga12,
                "points": points12, "points_pm": points12 / n12 if n12 else None,
            },
        },
        "streaks": {"overall": {"under25": under25, "over25": over25}},
    }


def form_fixture(d="E0", h="Home", a="Away", home=None, away=None):
    return {"d": d, "h": h, "a": a, "home": home or side(), "away": away or side()}


def sidecar(*fixtures):
    return {"fixtures": list(fixtures)}


def make_row(
    m="GOAL_RANGE_FT:2+", pc=0.5, lr=0.4, ln=300,
    hr=0.5, hn=20, ar=0.5, an=20,
    d="E0", h="Home", a="Away", k="15:00", st="pending",
):
    return {
        "d": d, "h": h, "a": a, "k": k, "m": m, "pc": pc,
        "lr": lr, "ln": ln, "hr": hr, "hn": hn, "ar": ar, "an": an, "st": st,
    }


def document(rows, date="2026-12-05", kind="round"):
    return {"date": date, "kind": kind, "rows": rows}


def evaluate(row, fixture=None):
    market = selection.MARKET_BY_ID[row["m"]]
    return selection.evaluate_candidate(
        row, market, row["pc"], fixture if fixture is not None else form_fixture(),
    )


def evaluate_pc(row, pc, fixture=None):
    market = selection.MARKET_BY_ID[row["m"]]
    return selection.evaluate_candidate(
        row, market, pc, fixture if fixture is not None else form_fixture(),
    )


def test_price_comes_from_raw_pc_while_chance_stays_learned():
    row = make_row(pc=0.5, hr=0.5, ar=0.5, lr=0.4)
    candidate = evaluate_pc(row, 0.55)
    assert candidate["pc_raw"] == 0.5
    assert candidate["pc"] == 0.55
    assert candidate["fair"] == 2.0
    assert candidate["est_price"] == pytest.approx(1.86)
    assert candidate["edge"] == pytest.approx(0.55 * 1.86 - 1)
    assert candidate["tier"] == "Value"


def test_fair_band_and_tier_use_raw_fair():
    raw_below = evaluate_pc(make_row(pc=0.75, hr=0.7, ar=0.7, lr=0.7 / 1.2), 0.7)
    assert not raw_below["checks"]["fair_band"]["pass"]
    assert raw_below["tier"] is None

    raw_value = evaluate_pc(make_row(pc=0.5, hr=0.65, ar=0.65, lr=0.65 / 1.2), 0.65)
    assert raw_value["checks"]["fair_band"]["pass"]
    assert raw_value["tier"] == "Value"


def test_zero_adjustment_edge_is_exactly_minus_seven_percent():
    candidate = evaluate(make_row(pc=0.5))
    assert candidate["edge"] == pytest.approx(-0.07)
    assert candidate["edge"] == -0.07


def test_v3_prob_field_uses_p_not_pc():
    row = make_row(pc=0.45, lr=0.4, hr=0.55, ar=0.55)
    row["p"] = 0.55
    result = selection.select(document([row]), sidecar(form_fixture()), None, {"E0"}, prob_field="p")
    assert len(result["picks"]) == 1
    pick = result["picks"][0]
    assert pick["pc_raw"] == 0.55
    assert pick["pc"] == pytest.approx(0.55)
    assert pick["fair"] == pytest.approx(1 / 0.55)
    assert pick["tier"] == "Value"


def test_market_pool_is_every_production_market():
    pool = selection.market_pool()
    assert len(pool) == len(MARKETS) == 178
    assert set(pool) == {market.id for market in MARKETS}
    counts = selection.pool_family_counts()
    assert sum(counts.values()) == 178
    assert counts["CORRECT_SCORE"] == 23
    assert counts["MORE_GOALS_HALF"] == 3


def test_fair_band_boundaries():
    assert evaluate(make_row(pc=1 / 1.35, hr=1 / 1.35, ar=1 / 1.35, lr=(1 / 1.35) / 1.2))["checks"]["fair_band"]["pass"]
    assert evaluate(make_row(pc=1 / 3.5, hr=1 / 3.5, ar=1 / 3.5, lr=(1 / 3.5) / 1.2))["checks"]["fair_band"]["pass"]
    assert not evaluate(make_row(pc=0.8, hr=0.8, ar=0.8, lr=0.8 / 1.2))["checks"]["fair_band"]["pass"]
    assert not evaluate(make_row(pc=0.2, hr=0.2, ar=0.2, lr=0.2 / 1.2))["checks"]["fair_band"]["pass"]


def test_stand_out_rejects_low_lift_and_zero_lr():
    low_lift = evaluate(make_row(pc=0.5, lr=0.5))
    assert not low_lift["checks"]["stand_out"]["pass"]
    zero_lr = evaluate(make_row(pc=0.5, lr=0.0))
    assert not zero_lr["checks"]["stand_out"]["pass"]
    baseline = evaluate(make_row())
    assert baseline["checks"]["stand_out"]["pass"]
    assert baseline["lift"] == 1.25


def test_team_estimate_shrinks_to_the_league_prior_and_uses_the_mean():
    candidate = evaluate(make_row(pc=0.5, lr=0.4, hr=0.8, hn=100, ar=0.2, an=100))
    shrink_home = (100 * 0.8 + 20 * 0.4) / 120
    shrink_away = (100 * 0.2 + 20 * 0.4) / 120
    team_estimate = (shrink_home + shrink_away) / 2
    assert candidate["te"] == pytest.approx(round(team_estimate, 6))
    assert candidate["checks"]["team_records"]["pass"]

    small_n = evaluate(make_row(hn=7))
    assert not small_n["checks"]["team_records"]["pass"]

    deviated = evaluate(make_row(pc=0.3, lr=0.2, hr=0.8, hn=100, ar=0.8, an=100))
    assert not deviated["checks"]["team_records"]["pass"]
    assert deviated["dev_team"] > config.TEAM_DEV_MAX

    baseline = evaluate(make_row())
    assert baseline["checks"]["team_records"]["pass"]
    assert baseline["te"] == pytest.approx((0.45 + 0.45) / 2)


def test_form_ratio_rejects_when_last_six_falls_short():
    fixture = form_fixture(
        home=side(gf6=0.5, ga6=0.5, gf12=1.5, ga12=1.5),
    )
    candidate = evaluate(make_row(), fixture)
    assert not candidate["checks"]["form"]["pass"]
    assert "last-6" in candidate["checks"]["form"]["reason"]


def test_form_rejects_active_under25_streak_for_totals():
    fixture = form_fixture(away=side(under25=3))
    candidate = evaluate(make_row(), fixture)
    assert not candidate["checks"]["form"]["pass"]
    assert "under-2.5" in candidate["checks"]["form"]["reason"]
    assert candidate["form"]["under25_streak"] == 3


def test_form_unavailable_below_four_matches_is_neutral():
    fixture = form_fixture(home=side(n6=3))
    candidate = evaluate(make_row(), fixture)
    assert candidate["checks"]["form"]["pass"]
    assert candidate["form"]["available"] is False
    assert candidate["form"]["points"] == 0


def test_team_goals_form_uses_scoring_team_only():
    bad_away = side(gf6=0.5, gf12=2.0)
    fixture = form_fixture(home=side(gf6=3.0, gf12=1.0), away=bad_away)
    home_team = evaluate(
        make_row(m="TEAM_GOALS:I1 2+", pc=0.5, hr=0.5, ar=0.5), fixture,
    )
    assert home_team["checks"]["form"]["pass"]
    away_team = evaluate(
        make_row(m="TEAM_GOALS:I2 2+", pc=0.5, hr=0.5, ar=0.5), fixture,
    )
    assert not away_team["checks"]["form"]["pass"]


def test_tier_boundaries_from_fair():
    assert learning.tier_for_fair(1.35) == "Solid"
    assert learning.tier_for_fair(1.5999) == "Solid"
    assert learning.tier_for_fair(1.60) == "Value"
    assert learning.tier_for_fair(2.1999) == "Value"
    assert learning.tier_for_fair(2.20) == "Upside"
    assert learning.tier_for_fair(3.50) == "Upside"
    assert learning.tier_for_fair(3.51) is None
    assert learning.tier_for_fair(1.3499) is None


def _spread_rows(counts, markets=None):
    markets = markets or [
        "GOAL_RANGE_FT:2+", "TEAM_GOALS:I1 1+", "RESULT_AND_GOALS:1&2+",
        "DC_AND_GOALS:1X&2+", "GOAL_RANGE_1H:I1+",
    ]
    rows = []
    fixtures = []
    index = 0
    for pc, count in counts:
        for _ in range(count):
            home = f"Home{index}"
            away = f"Away{index}"
            league = MAIN_CODES[index % len(MAIN_CODES)]
            rows.append(make_row(
                m=markets[index % len(markets)], pc=pc, lr=pc / 1.2,
                hr=pc, ar=pc, d=league, h=home, a=away,
            ))
            fixtures.append(form_fixture(d=league, h=home, a=away))
            index += 1
    return rows, sidecar(*fixtures)


def divisions(rows):
    return {row["d"] for row in rows}


def test_no_tier_minimums_and_upside_cap():
    solid_rows, solid_form = _spread_rows([(0.70, 10)])
    solid = selection.select(document(solid_rows), solid_form, None, divisions(solid_rows))
    assert len(solid["picks"]) == 10
    assert solid["tier_counts"]["Solid"] == 10

    upside_rows, upside_form = _spread_rows([(0.35, 10)])
    upside = selection.select(document(upside_rows), upside_form, None, divisions(upside_rows))
    assert len(upside["picks"]) == config.UPSIDE_CAP
    assert upside["skip_counts"].get("upside cap") == 10 - config.UPSIDE_CAP


def test_chance_ranking_comes_before_strength():
    rows, form = _spread_rows([(0.60, 3), (0.50, 3)])
    result = selection.select(document(rows), form, None, divisions(rows))
    pcs = [pick["pc"] for pick in result["picks"]]
    assert pcs == sorted(pcs, reverse=True)
    assert pcs[:3] == [0.6, 0.6, 0.6]


def test_guarded_family_is_excluded_from_the_pool():
    rows, form = _spread_rows([(0.5, 2)], markets=["GOAL_RANGE_FT:2+"])
    state = {
        "guarded_families": ["GOAL_RANGE_FT"],
        "cohorts": {},
    }
    result = selection.select(document(rows), form, state, divisions(rows))
    assert result["picks"] == []
    assert result["skipped_guard"] == 2
    assert result["guarded_families"] == ["GOAL_RANGE_FT"]


def test_league_and_family_spread_caps():
    markets = [
        "GOAL_RANGE_FT:2+", "GOAL_RANGE_FT:3+", "GOAL_RANGE_FT:4+",
        "GOAL_RANGE_1H:I1+", "GOAL_RANGE_2H:II1+", "TEAM_GOALS:I1 1+",
        "TEAM_GOALS:I2 1+", "HALF_GOAL_COMBOS:I1+&II1+",
        "RESULT_AND_GOALS:1&2+", "DC_AND_GOALS:1X&2+",
    ]
    rows = []
    fixtures = []
    for index in range(10):
        home = f"Home{index}"
        away = f"Away{index}"
        rows.append(make_row(
            m=markets[index], pc=0.5, lr=0.5 / 1.2, hr=0.5, ar=0.5,
            d="E0", h=home, a=away,
        ))
        fixtures.append(form_fixture(d="E0", h=home, a=away))
    league_result = selection.select(document(rows), sidecar(*fixtures), None, {"E0"})
    assert len(league_result["picks"]) == config.MAX_PER_LEAGUE
    assert league_result["skip_counts"].get("league cap") == 10 - config.MAX_PER_LEAGUE

    rows = []
    fixtures = []
    for index in range(10):
        home = f"Home{index}"
        away = f"Away{index}"
        league = MAIN_CODES[index % len(MAIN_CODES)]
        rows.append(make_row(
            m="GOAL_RANGE_FT:2+", pc=0.5, lr=0.5 / 1.2, hr=0.5, ar=0.5,
            d=league, h=home, a=away,
        ))
        fixtures.append(form_fixture(d=league, h=home, a=away))
    family_result = selection.select(document(rows), sidecar(*fixtures), None, {"E0"})
    assert len(family_result["picks"]) == config.MAX_PER_FAMILY
    assert family_result["skip_counts"].get("family cap") == 10 - config.MAX_PER_FAMILY


def test_fixture_cap_skip_reason():
    markets = [
        "GOAL_RANGE_FT:2+", "GOAL_RANGE_FT:3+", "GOAL_RANGE_FT:4+",
        "GOAL_RANGE_1H:I1+", "GOAL_RANGE_2H:II1+",
    ]
    rows = [
        make_row(m=market, pc=0.5, lr=0.5 / 1.2, hr=0.5, ar=0.5, d="E0", h="Home", a="Away")
        for market in markets
    ]
    result = selection.select(
        document(rows), sidecar(form_fixture(d="E0", h="Home", a="Away")), None, {"E0"},
    )
    assert len(result["picks"]) == 1
    assert result["skip_counts"].get("fixture cap") == len(markets) - 1


def test_fewer_than_twenty_is_allowed():
    rows, form = _spread_rows([(0.5, 3)])
    result = selection.select(document(rows), form, None, divisions(rows))
    assert len(result["picks"]) == 3


def test_order_is_deterministic_and_outcomes_are_ignored():
    rows, form = _spread_rows([(0.7, 2), (0.5, 2), (0.35, 2)])
    first = selection.select(document(rows), form, None, divisions(rows))
    built_first = tickets.build_tickets(first["picks"])

    shuffled = copy.deepcopy(rows)
    random.Random(7).shuffle(shuffled)
    for row in shuffled:
        row["st"] = "lost"
        row["ht"] = "1-0"
        row["ft"] = "2-1"
    second = selection.select(document(shuffled), form, None, divisions(shuffled))
    built_second = tickets.build_tickets(second["picks"])

    status_only = copy.deepcopy(rows)
    for row in status_only:
        row["st"] = "lost"
        row["ht"] = "1-0"
        row["ft"] = "2-1"
    third = selection.select(document(status_only), form, None, divisions(status_only))

    assert json.dumps(first["picks"], sort_keys=True) == json.dumps(second["picks"], sort_keys=True)
    assert json.dumps(built_first, sort_keys=True) == json.dumps(built_second, sort_keys=True)
    assert json.dumps(first["picks"], sort_keys=True) == json.dumps(third["picks"], sort_keys=True)


def test_extra_league_row_is_never_picked():
    row = make_row(d="AUT", pc=0.5)
    result = selection.select(document([row]), sidecar(form_fixture(d="AUT")), None, {"AUT"})
    assert result["picks"] == []
    assert result["skipped_extra"] == 1
    assert result["candidates"] == 0


def test_result_double_chance_and_btts_can_be_picked():
    rows = [
        make_row(m="RESULT:1", pc=0.714, lr=0.595, hr=0.714, ar=0.714, d="E0", h="HomeA", a="AwayA"),
        make_row(m="DOUBLE_CHANCE:1X", pc=0.714, lr=0.595, hr=0.714, ar=0.714, d="E1", h="HomeB", a="AwayB"),
        make_row(m="BTTS:GG", pc=0.714, lr=0.595, hr=0.714, ar=0.714, d="E2", h="HomeC", a="AwayC"),
    ]
    form = sidecar(
        form_fixture(d="E0", h="HomeA", a="AwayA"),
        form_fixture(d="E1", h="HomeB", a="AwayB"),
        form_fixture(d="E2", h="HomeC", a="AwayC"),
    )
    result = selection.select(document(rows), form, None, divisions(rows))
    assert {pick["m"] for pick in result["picks"]} == {
        "RESULT:1", "DOUBLE_CHANCE:1X", "BTTS:GG",
    }


def test_direction_aware_form_rejects_each_violating_case():
    fewer = evaluate(
        make_row(m="GOAL_RANGE_FT:0-2"),
        form_fixture(home=side(gf6=1.8, ga6=1.8, gf12=1.5, ga12=1.5)),
    )
    assert fewer["form"]["direction"] == "fewer"
    assert not fewer["checks"]["form"]["pass"]

    over_streak = evaluate(
        make_row(m="GOAL_RANGE_FT:0-2"),
        form_fixture(home=side(over25=3)),
    )
    assert not over_streak["checks"]["form"]["pass"]
    assert "over-2.5" in over_streak["checks"]["form"]["reason"]

    result = evaluate(
        make_row(m="RESULT:1", pc=0.714, lr=0.595, hr=0.714, ar=0.714),
        form_fixture(home=side(points6=3, points12=20)),
    )
    assert result["form"]["direction"] == "result"
    assert not result["checks"]["form"]["pass"]

    combined = evaluate(
        make_row(m="RESULT_AND_GOALS:1&2+", pc=0.714, lr=0.595, hr=0.714, ar=0.714),
        form_fixture(home=side(points6=3, points12=20)),
    )
    assert combined["form"]["direction"] == "combined"
    assert not combined["checks"]["form"]["pass"]


def test_neutral_markets_get_zero_form_points_and_pass():
    for market in ("PARITY:PAR", "BTTS:NG", "DOUBLE_CHANCE:12", "CORRECT_SCORE:0:0"):
        candidate = evaluate(make_row(m=market))
        assert candidate["checks"]["form"]["pass"], market
        assert candidate["form"]["points"] == 0, market
        assert candidate["form"]["direction"] == "not_applicable", market


def test_family_cap_holds_with_many_double_chance_candidates():
    rows = []
    fixtures = []
    for index in range(10):
        league = MAIN_CODES[index]
        home = f"Home{index}"
        away = f"Away{index}"
        rows.append(make_row(
            m="DOUBLE_CHANCE:1X", pc=0.714, lr=0.595, hr=0.714, ar=0.714,
            d=league, h=home, a=away,
        ))
        fixtures.append(form_fixture(d=league, h=home, a=away))
    result = selection.select(document(rows), sidecar(*fixtures), None, divisions(rows))
    assert len(result["picks"]) == config.MAX_PER_FAMILY
    assert result["skip_counts"].get("family cap") == 10 - config.MAX_PER_FAMILY


def test_guard_and_cohorts_cover_non_goal_families():
    row = make_row(m="RESULT:1", pc=0.714, lr=0.595, hr=0.714, ar=0.714, d="E0")
    state = {"guarded_families": ["RESULT"], "cohorts": {}}
    result = selection.select(
        document([row]), sidecar(form_fixture()), state, {"E0"},
    )
    assert result["picks"] == []
    assert result["skipped_guard"] == 1


def test_ht_dependent_markets_need_division_ht_data():
    row = make_row(m="GOAL_RANGE_1H:I1+")
    skipped = selection.select(document([row]), sidecar(form_fixture()), None, set())
    assert skipped["skipped_ht"] == 1
    assert skipped["candidates"] == 0
    considered = selection.select(document([row]), sidecar(form_fixture()), None, {"E0"})
    assert considered["skipped_ht"] == 0
    assert considered["candidates"] == 1
