"""Synthetic tests for staking, drawdown and round-atomic bank settlement."""
from __future__ import annotations

import pytest

from pipeline.engine import bank


def leg(price=2.0, market="GOAL_RANGE_FT:2+"):
    return {"d": "D", "h": "H", "a": "A", "m": market, "est_price": price}


def key(market="GOAL_RANGE_FT:2+"):
    return ("D", "H", "A", market)


def available(name, legs, stake=None):
    ticket = {"type": name, "status": "available", "legs": legs}
    if stake is not None:
        ticket["stake"] = stake
    return ticket


def test_stake_fraction_falls_linearly_to_the_floor():
    assert bank.fraction_for_drawdown(0.0) == pytest.approx(0.02)
    assert bank.fraction_for_drawdown(0.10) == pytest.approx(0.0125)
    assert bank.fraction_for_drawdown(0.20) == pytest.approx(0.005)
    assert bank.fraction_for_drawdown(0.30) == pytest.approx(0.005)


def test_round_stake_uses_available_bankroll():
    assert bank.round_stake(1000.0, 1000.0, 0.0) == pytest.approx(20.0)
    assert bank.round_stake(900.0, 1000.0, 0.0) == pytest.approx(11.25)
    assert bank.round_stake(1000.0, 1000.0, 200.0) == pytest.approx(16.0)


def test_pending_round_reserves_exposure_and_does_not_move_bankroll():
    ticket = available("Sure", [leg(2.0)])
    record, state = bank.settle_round(1000.0, 1000.0, 0.0, "2026-12-05", [ticket], {key(): "pending"})
    assert record["terminal"] is False
    assert record["staked"] == 10.0
    assert record["exposure"] == 10.0
    assert record["bankroll_after"] == 1000.0
    assert state == {"bankroll": 1000.0, "peak": 1000.0, "unresolved": 10.0}


def test_lost_void_and_landed_arithmetic():
    ticket = available("Sure", [leg(2.0)])
    lost, state = bank.settle_round(1000.0, 1000.0, 0.0, "D", [ticket], {key(): "lost"})
    assert lost["net"] == -10.0
    assert state["bankroll"] == 990.0
    assert state["peak"] == 1000.0

    void, state = bank.settle_round(1000.0, 1000.0, 0.0, "D", [ticket], {key(): "void"})
    assert void["net"] == 0.0
    assert void["returned"] == 10.0
    assert state["bankroll"] == 1000.0

    landed, state = bank.settle_round(1000.0, 1000.0, 0.0, "D", [ticket], {key(): "landed"})
    assert landed["net"] == 10.0
    assert state["bankroll"] == 1010.0
    assert state["peak"] == 1010.0


def test_all_void_ticket_returns_the_stake():
    ticket = available("Sure", [leg(2.0, "M1"), leg(3.0, "M2")])
    statuses = {key("M1"): "void", key("M2"): "void"}
    record, state = bank.settle_round(1000.0, 1000.0, 0.0, "D", [ticket], statuses)
    assert record["ticket_outcomes"]["Sure"]["status"] == "void"
    assert record["net"] == 0.0
    assert state["bankroll"] == 1000.0


def test_mixed_landed_and_void_multiplies_only_the_landed_prices():
    ticket = available("Sure", [leg(2.0, "M1"), leg(3.0, "M2")])
    statuses = {key("M1"): "landed", key("M2"): "void"}
    record, state = bank.settle_round(1000.0, 1000.0, 0.0, "D", [ticket], statuses)
    assert record["returned"] == 20.0
    assert record["net"] == 10.0
    assert state["bankroll"] == 1010.0


def test_any_lost_leg_loses_the_ticket():
    ticket = available("Sure", [leg(2.0, "M1"), leg(3.0, "M2")])
    statuses = {key("M1"): "landed", key("M2"): "lost"}
    record, state = bank.settle_round(1000.0, 1000.0, 0.0, "D", [ticket], statuses)
    assert record["ticket_outcomes"]["Sure"]["status"] == "lost"
    assert state["bankroll"] == 990.0


def test_postponed_status_is_void_and_unavailable_share_is_unbet():
    assert bank.normalise_status("postponed") == "void"
    assert bank.normalise_status(None) == "pending"
    ticket = available("Sure", [leg(2.0)])
    unavailable = {"type": "Medium", "status": "unavailable", "reason": "no combination"}
    record, state = bank.settle_round(
        1000.0, 1000.0, 0.0, "D", [ticket, unavailable], {key(): "void"},
    )
    assert record["ticket_stakes"]["Medium"] == 0.0
    assert record["staked"] == 10.0
    assert state["bankroll"] == 1000.0


def test_frozen_round_uses_the_stored_stakes():
    ticket = available("Sure", [leg(2.0)])
    ticket["stake"] = 7.50
    record, state = bank.settle_frozen_round(
        1000.0, 1000.0, 0.0, "D", [ticket], {key(): "landed"}, "live",
    )
    assert record["staked"] == 7.50
    assert record["returned"] == 15.00
    assert record["net"] == 7.50
    assert state["bankroll"] == 1007.50


def test_frozen_pending_round_reserves_its_frozen_stake():
    ticket = available("Sure", [leg(2.0)])
    ticket["stake"] = 7.50
    record, state = bank.settle_frozen_round(
        1000.0, 1000.0, 0.0, "D", [ticket], {key(): "pending"}, "live",
    )
    assert record["terminal"] is False
    assert state["bankroll"] == 1000.0
    assert state["unresolved"] == 7.50


def single(pc, est_price, index=0):
    return {
        "d": f"D{index}", "h": f"H{index}", "a": f"A{index}",
        "m": f"M{index}", "pc": pc, "fair": 1 / pc, "est_price": est_price,
    }


def test_singles_are_equal_while_learning_is_inactive():
    picks = [single(0.5, 1.4, index) for index in range(3)]
    built, total = bank.build_singles(picks, 20.0, 1000.0, learning_active=False)
    assert [item["stake"] for item in built] == [4.0, 4.0, 4.0]
    assert total == 12.0
    assert all(item["kelly_fraction"] is None for item in built)
    assert all(item["edge"] == pytest.approx(-0.3) for item in built)


def test_positive_edge_single_is_larger_and_capped_at_one_percent():
    picks = [single(0.5, 2.4, index=0)]
    built, total = bank.build_singles(picks, 20.0, 1000.0, learning_active=True)
    assert built[0]["edge"] == pytest.approx(0.2)
    assert built[0]["stake"] == pytest.approx(10.0)
    assert built[0]["stake"] <= 0.01 * 1000.0
    assert total <= 12.0


def test_negative_edge_single_takes_the_floor_share():
    picks = [single(0.5, 1.4, index=0)]
    built, total = bank.build_singles(picks, 20.0, 1000.0, learning_active=True)
    assert built[0]["edge"] == pytest.approx(-0.3)
    assert built[0]["kelly_fraction"] is None
    assert built[0]["stake"] == pytest.approx(12.0)
    assert total == 12.0


def test_singles_never_exceed_the_singles_budget():
    picks = [single(0.5, 2.4, index=index) for index in range(3)]
    built, total = bank.build_singles(picks, 20.0, 1000.0, learning_active=True)
    assert total <= 12.0
    assert sum(item["stake"] for item in built) == pytest.approx(12.0)


def test_evidence_gated_positive_edge_beats_the_floor_and_stays_in_budget():
    positive = single(0.55, 1.86, index=0)
    floors = [single(0.50, 1.40, index=index) for index in range(1, 10)]
    built, total = bank.build_singles([positive, *floors], 20.0, 1000.0, learning_active=True)
    assert built[0]["edge"] == pytest.approx(0.023)
    assert built[0]["kelly_fraction"] == pytest.approx(0.25 * 0.023 / 0.86, abs=1e-6)
    assert built[0]["stake"] > built[1]["stake"]
    assert built[0]["stake"] <= 0.01 * 1000.0
    assert total <= 12.0


def test_negative_adjustment_takes_the_floor_stake():
    built, total = bank.build_singles([single(0.45, 1.86)], 20.0, 1000.0, learning_active=True)
    assert built[0]["edge"] == pytest.approx(0.45 * 1.86 - 1)
    assert built[0]["kelly_fraction"] is None
    assert built[0]["stake"] == pytest.approx(12.0)
    assert total == 12.0


def test_v2_settlement_pays_the_raw_est_price():
    decision = {
        "singles": [{
            "d": "D0", "h": "H0", "a": "A0", "m": "M0",
            "pc": 0.55, "est_price": 1.86, "stake": 6.0,
        }],
        "tickets": [],
        "bank_before": {"stake_pool": 10.0},
    }
    statuses = {("D0", "H0", "A0", "M0"): "landed"}
    record, state = bank.settle_frozen_round_v2(
        1000.0, 1000.0, 0.0, "D", decision, statuses, "live",
    )
    assert record["singles_returned"] == pytest.approx(6.0 * 1.86)
    assert record["net"] == pytest.approx(6.0 * 1.86 - 6.0)
    assert state["bankroll"] == pytest.approx(1000.0 + 6.0 * 1.86 - 6.0)


def test_v2_settlement_singles_and_tickets():
    decision = {
        "singles": [
            {**single(0.5, 2.0, 0), "stake": 6.0},
            {**single(0.5, 3.0, 1), "stake": 6.0},
        ],
        "tickets": [
            {**available("Sure", [leg(2.0, "M0")]), "stake": 4.0},
            {**available("Lucky", [leg(3.0, "M1")]), "stake": 4.0},
            {"type": "Medium", "status": "unavailable", "stake": 0.0, "reason": "x"},
        ],
        "bank_before": {"stake_pool": 20.0},
    }
    statuses = {
        key("M0"): "landed",
        key("M1"): "lost",
        ("D0", "H0", "A0", "M0"): "landed",
        ("D1", "H1", "A1", "M1"): "void",
    }
    record, state = bank.settle_frozen_round_v2(
        1000.0, 1000.0, 0.0, "D", decision, statuses, "live",
    )
    assert record["singles_staked"] == 12.0
    assert record["tickets_staked"] == 8.0
    assert record["singles_returned"] == 18.0
    assert record["tickets_returned"] == 8.0
    assert record["returned"] == 26.0
    assert record["net"] == 6.0
    assert state["bankroll"] == 1006.0
    assert record["terminal"] is True


def test_v2_pending_single_reserves_only_pending_exposure():
    decision = {
        "singles": [{**single(0.5, 2.0, 0), "stake": 6.0}],
        "tickets": [
            {**available("Sure", [leg(2.0, "M0")]), "stake": 4.0},
            {"type": "Medium", "status": "unavailable", "stake": 0.0, "reason": "x"},
        ],
        "bank_before": {"stake_pool": 10.0},
    }
    statuses = {
        key("M0"): "landed",
        ("D0", "H0", "A0", "M0"): "pending",
    }
    record, state = bank.settle_frozen_round_v2(
        1000.0, 1000.0, 0.0, "D", decision, statuses, "live",
    )
    assert record["terminal"] is False
    assert record["exposure"] == 6.0
    assert record["tickets_returned"] == 8.0
    assert state["bankroll"] == 1000.0
    assert state["unresolved"] == 6.0
