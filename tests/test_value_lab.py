"""Synthetic tests for the value lab; no archive or network access."""
import pytest

from pipeline.engine import value_lab as lab


def test_edge_profit_and_overround():
    assert lab.edge(0.5, 2.2) == pytest.approx(0.1)
    assert lab.bet_profit(True, 2.2) == pytest.approx(1.2)
    assert lab.bet_profit(False, 2.2) == -1
    assert lab.overround([2.0, 2.0]) == pytest.approx(0)
    assert lab.overround([1.9, 1.9]) == pytest.approx(2 / 1.9 - 1)
    assert lab.overround([1.9, None]) is None
    assert lab.overround([]) is None


def test_price_column_mapping_and_fair_probabilities():
    assert lab.price_column("RESULT:1", "PS") == "PSH"
    assert lab.price_column("RESULT:X", "Avg") == "AvgD"
    assert lab.price_column("RESULT:2", "Max") == "MaxA"
    assert lab.price_column("GOAL_RANGE_FT:3+", "PS") == "P>2.5"
    assert lab.price_column("GOAL_RANGE_FT:0-2", "B365") == "B365<2.5"
    assert lab.ah_columns("PS") == ("PAHH", "PAHA")
    fair = lab.fair_probabilities({"PSH": 2.0, "PSD": 4.0, "PSA": 4.0,
                                   "P>2.5": 2.0, "P<2.5": 2.0})
    assert fair["RESULT:1"] == pytest.approx(0.5)
    assert fair["GOAL_RANGE_FT:3+"] == pytest.approx(0.5)


def test_closing_columns_are_not_accessed_by_price_reader():
    class CheckedRow(dict):
        def get(self, key, default=None):
            assert key in lab.PRICE_COLUMNS or key == "AHh"
            return super().get(key, default)

    prematch = {"PSH": "2.1", "P>2.5": "1.9", "AHh": "-0.5", "PAHH": "1.95"}
    first = CheckedRow(prematch, PSCH="1.01", MaxCH="50", AHCh="3", B365CAHH="5")
    second = CheckedRow(prematch, PSCH="100", MaxCH="1.01", AHCh="-2", B365CAHH="1.01")
    assert lab.prices_from_row(first) == lab.prices_from_row(second)
    assert lab.prices_from_row(first) == {"PSH": 2.1, "P>2.5": 1.9, "AHh": -0.5, "PAHH": 1.95}


def test_prematch_only_removes_closing_columns():
    clean = {"PSH": 2.1, "AvgH": 2.2, "P>2.5": 1.9, "PAHH": 1.95}
    closing = {key: 4.0 for key in ("PSCH", "PSCD", "PSCA", "PC>2.5", "PC<2.5", "PSC>2.5",
                                      "AvgCH", "MaxCH", "B365CH", "BFECX", "FooC>2.5", "FooC<2.5",
                                      "AvgCAHH", "AHCh")}
    assert lab.prematch_only({**clean, **closing}) == clean
    assert lab.prematch_only(clean) == clean


def test_straight_market_filter():
    ids = {market.id for _, market in lab.STRAIGHT}
    assert {"GOAL_RANGE_FT:3+", "GOAL_RANGE_FT:0-2", "GOAL_RANGE_1H:I0",
            "GOAL_RANGE_2H:II0", "GOAL_RANGE_2H:II1+", "TEAM_GOALS:I1 0"} <= ids
    assert "GOAL_RANGE_FT:1-2" not in ids
    assert all(not name.startswith(("CORRECT_SCORE:", "HTFT:")) for name in ids)


def test_bootstrap_is_deterministic_and_round_based():
    dates = {"2023-01-01": (2.0, 2), "2023-01-03": (-2.0, 2)}
    ci = lab.bootstrap_roi(dates)
    assert ci == lab.bootstrap_roi(dates)
    assert ci == pytest.approx([-1, 1])
    assert lab.bootstrap_roi({}) is None


def test_cache_round_trip_and_summary(tmp_path):
    document = {"date": "2023-08-05", "season": 2023, "period": "holdout",
                "markets": ["RESULT:1", "GOAL_RANGE_FT:3+"],
                "fixtures": [{"div": "E0", "h": "A", "a": "B", "p_anchor": [0.6, 0.5],
                              "p_stats": [0.55, 0.45], "landed": [1, 0],
                              "prices": {"PSH": 2.0, "PSD": 4.0, "PSA": 4.0,
                                         "P>2.5": 2.0, "P<2.5": 2.0,
                                         "PAHH": 1.9, "PAHA": 1.9, "AHh": 0}}]}
    lab.write_cache(tmp_path, document)
    assert lab.read_cache(tmp_path) == [document]
    summary = lab.summarise(tmp_path)
    cell = next(row for row in summary["priced_value"] if row["period"] == "holdout"
                and row["outcome"] == "RESULT:1" and row["model"] == "anchor"
                and row["source"] == "PS" and row["min_edge"] == 0 and row["band"] == "all")
    assert (cell["n"], cell["hit_rate"], cell["roi"]) == (1, 1, 1)
    assert cell["roi_ci95"] == [1, 1]
    assert any(row["market"] == "AH" and row["source"] == "PS" for row in summary["margins"])
    assert (tmp_path / "report.md").read_text().startswith("| Item | Impact | Effort | Owner |")
    assert (tmp_path / "summary.json").exists()
