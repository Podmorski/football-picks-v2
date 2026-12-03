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


def test_cohorts_and_families_cover_non_goal_markets():
    docs = [
        document(f"2026-01-{day:02d}", [row(market="RESULT:1") for _ in range(10)])
        for day in range(1, 11)
    ]
    state = learning.build_state("2026-02-01", docs, selection.market_pool())
    assert "RESULT|Value" in state["cohorts"]
    assert state["families"]["RESULT"]["n"] == 100
    assert state["families"]["RESULT"]["dates"] == 10


def _guard_state(landed, lost, days=10):
    total = landed + lost
    base, remainder = divmod(total, days)
    docs = []
    landed_remaining = landed
    for day in range(1, days + 1):
        day_total = base + (1 if day <= remainder else 0)
        day_landed = min(landed_remaining, day_total)
        landed_remaining -= day_landed
        rows = [row(st="landed") for _ in range(day_landed)]
        rows.extend(row(st="lost") for _ in range(day_total - day_landed))
        docs.append(document(f"2026-01-{day:02d}", rows))
    return learning.build_state("2026-02-01", docs, selection.market_pool())


def test_guard_switches_on_at_rows_dates_and_residual_thresholds():
    state = _guard_state(130, 170)
    family = state["families"]["GOAL_RANGE_FT"]
    assert family["n"] == 300
    assert family["dates"] == 10
    assert family["guard"] is True
    assert state["guarded_families"] == ["GOAL_RANGE_FT"]
    assert learning.guarded_families(state) == {"GOAL_RANGE_FT"}

    recovered = _guard_state(140, 160)
    assert recovered["families"]["GOAL_RANGE_FT"]["guard"] is False
    assert recovered["guarded_families"] == []

    few_rows = _guard_state(100, 190)
    assert few_rows["families"]["GOAL_RANGE_FT"]["n"] == 290
    assert few_rows["families"]["GOAL_RANGE_FT"]["guard"] is False

    few_dates_docs = []
    for day in range(1, 9):
        rows = [row(st="landed") for _ in range(20)] + [row(st="lost") for _ in range(20)]
        few_dates_docs.append(document(f"2026-01-{day:02d}", rows))
    few_dates = learning.build_state("2026-02-01", few_dates_docs, selection.market_pool())
    assert few_dates["families"]["GOAL_RANGE_FT"]["n"] == 320
    assert few_dates["families"]["GOAL_RANGE_FT"]["dates"] == 8
    assert few_dates["families"]["GOAL_RANGE_FT"]["guard"] is False
