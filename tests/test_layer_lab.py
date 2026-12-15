import datetime as dt
import json
from types import SimpleNamespace

import pytest

from pipeline import markets
from pipeline.engine import layer_lab as lab


def test_direction_mapping():
    cases = {"RESULT:1": "home", "RESULT:2": "away", "RESULT:X": None,
             "DOUBLE_CHANCE:1X": "home", "DOUBLE_CHANCE:X2": "away", "DOUBLE_CHANCE:12": None,
             "BTTS:GG": "more", "BTTS:NG": "fewer", "GOAL_RANGE_FT:3+": "more",
             "GOAL_RANGE_FT:0-2": "fewer", "GOAL_RANGE_1H:I0": "fewer",
             "GOAL_RANGE_2H:II2+": "more", "TEAM_GOALS:I1 0": "fewer",
             "TEAM_GOALS:I2 2+": "more"}
    for market_id, expected in cases.items():
        assert lab.direction(markets.MARKET_BY_ID[market_id]) == expected
    assert lab.team_side(markets.MARKET_BY_ID["TEAM_GOALS:I1 0"]) == "home"
    assert lab.team_side(markets.MARKET_BY_ID["TEAM_GOALS:I2 2+"]) == "away"


def test_dispersion_and_non_closing_prices():
    prices = {"MaxH": 3., "AvgH": 2., "MaxD": 4., "AvgD": 4., "MaxA": 5., "AvgA": 4., "MaxCH": 100.}
    assert lab.dispersion(prices) == 0.5
    prices["MaxCH"] = 99999.
    assert lab.dispersion(prices) == 0.5
    del prices["AvgA"]
    assert lab.dispersion(prices) is None


def test_luck_and_rest_use_only_prior_matches():
    day = dt.date(2022, 1, 10)
    matches = [SimpleNamespace(date=day - dt.timedelta(days=i), home="A", away="B", fthg=2, ftag=1)
               for i in (1, 2, 3, 4, 5)]
    shots = {(m.date, m.home, m.away): (4, 2) for m in matches}
    luck, rest = lab.history_features(matches, shots, day)
    assert luck["A"] == pytest.approx(0)
    assert rest["A"] == 1
    current = SimpleNamespace(date=day, home="A", away="B", fthg=100, ftag=0)
    shots[(day, "A", "B")] = (1, 1)
    assert lab.history_features(matches + [current], shots, day) == (luck, rest)
    shots.pop((matches[0].date, "A", "B"))
    assert lab.history_features(matches, shots, day)[0]["A"] is None
    assert lab.history_features(matches, shots, day + dt.timedelta(days=31))[1]["A"] is None


def test_buckets():
    row = {"p": 0.5, "p_stats": 0.46, "dispersion": 0.2, "direction": "home", "team_side": None,
           "luck_home": 0.3, "luck_away": 0., "rest_home": 3, "rest_away": 7}
    assert lab.bucket(row, "agreement", [0.1, 0.3]) == "disagree"
    assert lab.bucket(row, "dispersion", [0.1, 0.3]) == "middle"
    assert lab.bucket(row, "luck", None) == "result/overperforming"
    assert lab.bucket(row, "rest", None) == "<=3"
    row.update(direction="fewer", team_side="away", luck_away=-0.4, rest_home=5, rest_away=7)
    assert lab.bucket(row, "luck", None) == "goals-fewer/underperforming"
    assert lab.bucket(row, "rest", None) == "4-6"
    row["rest_home"] = None
    assert lab.bucket(row, "rest", None) is None


def test_summarise_deterministic_and_selection(tmp_path):
    cache = tmp_path / "cache"
    cache.mkdir()
    for date, period in (("2022-01-01", "tune"), ("2023-01-01", "holdout")):
        rows = []
        for i in range(8):
            rows.append({"d": f"D{i}", "h": f"H{i}", "a": f"A{i}", "m": "RESULT:1", "family": f"F{i}",
                         "p": 0.5, "p_stats": 0.6, "landed": i % 2, "strength": i,
                         "checks": {name: True for name in lab.CHECKS}, "direction": "home", "team_side": None,
                         "dispersion": 0.1, "luck_home": 0.5, "luck_away": 0.0, "rest_home": 5, "rest_away": 7,
                         "price_avg": 2.0, "price_max": 2.1})
        rows.append({**rows[0], "checks": {"stand_out": False, "team_records": True, "form": True}})
        (cache / f"{date}.json").write_text(json.dumps({"date": date, "season": 2021, "period": period, "rows": rows}))
    summary = lab.summarise(tmp_path)
    report = (tmp_path / "report.md").read_text()
    assert report.startswith("| Item | Impact | Effort | Owner |")
    assert report.index("Pre-registered adoption rule") < report.index("Filter decisions")
    assert {g["bucket"] for g in summary["groups"]} >= {"passes all", "fails only stand_out", "agree"}
    assert set(summary["adoption"]) == set(lab.FILTERS) | {"all filters"}
    assert set(summary["adoption"].values()) == {"REJECT"}
    assert summary["simulations"]["holdout"]["baseline"]["n"] == 8
    lab.summarise(tmp_path)
    assert (tmp_path / "report.md").read_text() == report


def test_adoption_uses_paired_dates_and_tune_threshold(tmp_path):
    cache = tmp_path / "cache"
    cache.mkdir()
    for period, start in (("tune", dt.date(2022, 1, 1)), ("holdout", dt.date(2023, 1, 1))):
        for offset in range(30):
            date = (start + dt.timedelta(days=offset)).isoformat()
            rows = []
            for i in range(20):
                rows.append({"d": f"D{i}", "h": f"H{i}", "a": f"A{i}", "m": "RESULT:1", "family": f"F{i}",
                             "p": 0.5, "p_stats": 0.4 if i < 10 else 0.6, "landed": int(i >= 10),
                             "strength": 1 if i < 10 else 0, "checks": {name: True for name in lab.CHECKS},
                             "direction": None, "team_side": None, "dispersion": None, "luck_home": None,
                             "luck_away": None, "rest_home": None, "rest_away": None, "price_avg": None, "price_max": None})
            (cache / f"{date}.json").write_text(json.dumps({"date": date, "period": period, "rows": rows}))
    summary = lab.summarise(tmp_path)
    assert summary["worst_tune_buckets"]["agreement"] == "disagree"
    assert summary["adoption"]["agreement"] == "ADOPT"
    assert summary["simulations"]["holdout"]["agreement"]["difference_ci90"] == [1.0, 1.0]
    assert summary["simulations"]["holdout"]["agreement"]["picks_per_date"] == 10


def test_load_data_never_uses_closing_odds(tmp_path, monkeypatch):
    monkeypatch.setattr(lab, "RAW_DIR", tmp_path)
    season = tmp_path / lab.season_code(2021)
    season.mkdir()
    csv_path = season / "D.csv"
    template = ("Date,HomeTeam,AwayTeam,FTHG,FTAG,HTHG,HTAG,HST,AST,AvgH,AvgD,AvgA,MaxH,MaxD,MaxA,PSCH,AvgCH\n"
                "01/08/2021,A,B,2,1,1,0,4,3,2,3,4,2.1,3.1,4.1,{},{}\n")
    league = SimpleNamespace(code="D")
    csv_path.write_text(template.format(1.1, 100))
    first = lab.load_data([league])
    csv_path.write_text(template.format(999, 0.01))
    second = lab.load_data([league])
    assert first == second
    assert "PSCH" not in first[0]["D"][0].odds
    assert lab.dispersion(next(iter(first[2].values()))) == lab.dispersion(next(iter(second[2].values())))
