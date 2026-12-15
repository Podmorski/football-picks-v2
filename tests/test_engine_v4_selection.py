"""Selection contract for engine v4."""
from collections import Counter

import pytest

from pipeline.engine import config, selection
from pipeline.markets import MARKET_BY_ID, MARKETS


LEAGUES = ("E0", "E1", "E2", "E3", "EC", "SC0", "SC1", "SC2", "SC3", "D1", "D2", "I1")
MARKET_IDS = ("RESULT:X", "DOUBLE_CHANCE:12", "BTTS:GG", "GOAL_RANGE_FT:2+",
              "GOAL_RANGE_1H:I1+", "GOAL_RANGE_2H:II1+", "TEAM_GOALS:I1 1+")


def row(index, market="RESULT:X", fair=2.0, league=None, lr=None):
    pc = 1 / fair
    return {
        "d": league or LEAGUES[index % len(LEAGUES)], "h": f"Home{index}",
        "a": f"Away{index}", "k": "15:00", "m": market, "pc": pc,
        "lr": pc / 1.2 if lr is None else lr, "ln": 300,
        "hr": pc, "hn": 20, "ar": pc, "an": 20,
    }


def select(rows, **kwargs):
    return selection.select({"date": "2026-12-05", "rows": rows}, None, None,
                            set(LEAGUES), **kwargs)


@pytest.mark.parametrize("market_id", [
    "GOAL_RANGE_FT:3+", "GOAL_RANGE_FT:0-2", "GOAL_RANGE_1H:I1+",
    "GOAL_RANGE_2H:II0", "TEAM_GOALS:I1 1+", "RESULT:X",
])
def test_v4_market_keeps_straight_markets(market_id):
    assert selection.v4_market(MARKET_BY_ID[market_id])


@pytest.mark.parametrize("market_id", [
    "GOAL_RANGE_FT:2", "GOAL_RANGE_FT:1-3", "GOAL_RANGE_1H:I1-2",
    "HALF_DC:I1X", "HTFT_DC:1X-1X", "TEAM_GOALS_HALF:I1 0",
])
def test_v4_market_rejects_other_markets(market_id):
    assert not selection.v4_market(MARKET_BY_ID[market_id])


def test_v4_pool_order_and_correct_scores():
    pool = selection.v4_market_pool()
    assert pool == tuple(m.id for m in MARKETS if selection.v4_market(m))
    assert not any(m.id in pool for m in MARKETS if m.family == "CORRECT_SCORE")
    assert set(m.family for m in MARKETS if m.id in pool) == set(config.V4_FAMILIES)


@pytest.mark.parametrize("fair,expected", [(1.79, False), (1.8, True), (3.2, True), (3.21, False)])
def test_v4_fair_band(fair, expected):
    result = select([row(0, fair=fair)], rules="v4")
    assert bool(result["picks"]) is expected
    assert result["rejections"].get("fair_band", 0) == (0 if expected else 1)


def test_v4_caps_and_strength_order():
    rows = [row(i, MARKET_IDS[i % len(MARKET_IDS)]) for i in range(20)]
    result = select(rows, rules="v4")
    picks = result["picks"]
    assert result["rules"] == "v4"
    assert result["market_pool"] == list(selection.v4_market_pool())
    assert len(picks) == config.V4_TOTAL_PICKS
    assert max(Counter(p["d"] for p in picks).values()) <= 3
    assert max(Counter(p["family"] for p in picks).values()) <= 3
    assert len({(p["d"], p["h"], p["a"]) for p in picks}) == len(picks)
    assert result["skip_counts"].get("total cap", 0) > 0

    high_chance = row(0, fair=1.9, lr=0.46)
    strong = row(1, fair=2.2, lr=0.35)
    ranked = select([high_chance, strong], rules="v4")["picks"]
    assert [p["h"] for p in ranked] == ["Home1", "Home0"]
    assert ranked[0]["strength"] > ranked[1]["strength"]
    assert ranked[0]["pc"] < ranked[1]["pc"]


def test_v4_spread_caps_and_no_upside_cap():
    league_rows = [row(i, MARKET_IDS[i % len(MARKET_IDS)], league="E0") for i in range(7)]
    league_result = select(league_rows, rules="v4")
    assert len(league_result["picks"]) == 3
    assert league_result["skip_counts"]["league cap"] == 4

    family_result = select([row(i) for i in range(7)], rules="v4")
    assert len(family_result["picks"]) == 3
    assert family_result["skip_counts"]["family cap"] == 4

    same_fixture = [row(0, market=m) for m in MARKET_IDS]
    fixture_result = select(same_fixture, rules="v4")
    assert len(fixture_result["picks"]) == 1
    assert fixture_result["skip_counts"]["fixture cap"] == len(MARKET_IDS) - 1

    upside_rows = [row(i, MARKET_IDS[i % len(MARKET_IDS)], fair=3.0) for i in range(7)]
    upside_result = select(upside_rows, rules="v4")
    assert len(upside_result["picks"]) == 7
    assert all(p["tier"] == "Upside" for p in upside_result["picks"])
    assert "upside cap" not in upside_result["skip_counts"]


def test_default_rules_remain_v3():
    rows = [row(i, MARKET_IDS[i % len(MARKET_IDS)], fair=3.0) for i in range(7)]
    default = select(rows)
    assert default == select(rows, rules="v3")
    assert "rules" not in default
    assert len(default["picks"]) == config.UPSIDE_CAP
