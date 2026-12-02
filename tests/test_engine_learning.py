"""Synthetic tests for walk-forward learning adjustments."""
from __future__ import annotations

import pytest

from pipeline.engine import config, learning, selection

MARKET = "GOAL_RANGE_FT:2+"


def row(pc=0.5, st="landed", market=MARKET):
    return {"m": market, "pc": pc, "st": st}


def document(date, rows, kind="round"):
    return {"date": date, "kind": kind, "rows": rows}


def test_cohort_key_is_family_times_raw_tier():
    assert learning.cohort_key(MARKET, 0.5) == "GOAL_RANGE_FT|Value"
    assert learning.cohort_key(MARKET, 0.7) == "GOAL_RANGE_FT|Solid"
    assert learning.cohort_key(MARKET, 0.35) == "GOAL_RANGE_FT|Upside"
    assert learning.cohort_key(MARKET, 0.9) is None


def test_below_row_and_date_thresholds_gives_zero():
    docs = [document(f"2026-01-{day:02d}", [row() for _ in range(5)]) for day in range(1, 11)]
    state = learning.build_state("2026-02-01", docs, selection.market_pool())
    cohort = state["cohorts"]["GOAL_RANGE_FT|Value"]
    assert cohort["n"] == 50
    assert cohort["dates"] == 10
    assert cohort["adj"] != 0.0

    fewer_dates = [document(f"2026-01-{day:02d}", [row() for _ in range(10)]) for day in range(1, 5)]
    state = learning.build_state("2026-02-01", fewer_dates, selection.market_pool())
    cohort = state["cohorts"]["GOAL_RANGE_FT|Value"]
    assert cohort["n"] == 40
    assert cohort["adj"] == 0.0

    enough_dates = [document(f"2026-01-{day:02d}", [row() for _ in range(5)]) for day in range(1, 10)]
    state = learning.build_state("2026-02-01", enough_dates, selection.market_pool())
    cohort = state["cohorts"]["GOAL_RANGE_FT|Value"]
    assert cohort["n"] == 45
    assert cohort["dates"] == 9
    assert cohort["adj"] == 0.0


def test_adjustment_is_shrunk_and_capped():
    docs = [document(f"2026-01-{day:02d}", [row(pc=0.5, st="landed") for _ in range(100)]) for day in range(1, 11)]
    state = learning.build_state("2026-02-01", docs, selection.market_pool())
    cohort = state["cohorts"]["GOAL_RANGE_FT|Value"]
    assert cohort["n"] == 1000
    assert cohort["adj"] == pytest.approx(config.LEARN_CAP)
    assert learning.adjustment(state, MARKET, 0.5) == pytest.approx(config.LEARN_CAP)

    docs = [document(f"2026-01-{day:02d}", [row(pc=0.5, st="lost") for _ in range(100)]) for day in range(1, 11)]
    state = learning.build_state("2026-02-01", docs, selection.market_pool())
    assert state["cohorts"]["GOAL_RANGE_FT|Value"]["adj"] == pytest.approx(-config.LEARN_CAP)


def test_rows_dated_on_or_after_target_never_change_the_state():
    past = [document(f"2026-01-{day:02d}", [row() for _ in range(10)]) for day in range(1, 11)]
    target = "2026-02-01"
    baseline = learning.build_state(target, past, selection.market_pool())
    extra = past + [
        document("2026-02-01", [row(st="lost") for _ in range(200)]),
        document("2026-02-02", [row(st="lost") for _ in range(200)]),
    ]
    changed = learning.build_state(target, extra, selection.market_pool())
    assert baseline == changed


def test_only_landed_and_lost_rows_count():
    docs = [
        document(f"2026-01-{day:02d}", [row(st="pending"), row(st="void")]) for day in range(1, 11)
    ]
    state = learning.build_state("2026-02-01", docs, selection.market_pool())
    assert state["rows"] == 0
    assert state["cohorts"] == {}


def test_non_round_documents_are_ignored():
    docs = [document(f"2026-01-{day:02d}", [row() for _ in range(10)], kind="example") for day in range(1, 11)]
    state = learning.build_state("2026-02-01", docs, selection.market_pool())
    assert state["rows"] == 0
