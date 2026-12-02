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
