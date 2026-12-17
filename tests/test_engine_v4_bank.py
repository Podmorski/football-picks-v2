"""Synthetic coverage for v4 ticket building, staking and settlement."""
import pytest

from pipeline.engine import bank, config, tickets
from pipeline.settlement import leg_key, ticket_outcome


def pick(index, pc=0.5, price=None, strength=0.1):
    result = {
        "d": f"D{index}", "h": f"H{index}", "a": f"A{index}", "m": "M",
        "pc": pc, "fair": 1 / pc, "est_price": 1.5, "strength": strength,
    }
    if price is not None:
        result["min_price"] = price
    return result


@pytest.mark.parametrize("drawdown, expected", [
    (-0.1, 0.01), (0, 0.01), (0.125, 0.0075), (0.25, 0.005), (0.5, 0.005),
])
def test_v4_drawdown_fraction(drawdown, expected):
    assert bank.fraction_for_drawdown_v4(drawdown) == pytest.approx(expected)


def test_v4_round_stake_uses_available_bankroll():
    assert bank.round_stake_v4(1000, 1000, 200) == pytest.approx(8)
    assert bank.round_stake_v4(875, 1000, 75) == pytest.approx(6)
    assert bank.round_stake_v4(1000, 1000, 1200) == 0


def test_v4_stakes_split_and_leave_unavailable_share_unbet():
    built, stakes, total = bank.build_ticket_stakes_v4([
        {"type": "Double", "status": "available"},
        {"type": "Treble", "status": "available"},
    ], 30)
    assert stakes == {"Double": 18, "Treble": 12}
    assert [ticket["stake"] for ticket in built] == [18, 12]
    assert total == 30
    built, stakes, total = bank.build_ticket_stakes_v4([
        {"type": "Double", "status": "unavailable"},
        {"type": "Treble", "status": "available"},
    ], 30)
    assert stakes == {"Double": 0, "Treble": 12}
    assert [ticket["stake"] for ticket in built] == [0, 12]
    assert total == 12
    _, stakes, total = bank.build_ticket_stakes_v4([
        {"type": "Double", "status": "available"},
        {"type": "Treble", "status": "available"},
    ], 0.03)
    assert total <= 0.03
    assert sum(stakes.values()) == pytest.approx(total)


def test_v4_tickets_are_disjoint_and_use_prices_not_fairs():
    picks = [pick(i, pc=0.5, price=1.9 if i == 0 else None) for i in range(5)]
    built = tickets.build_tickets_v4(picks)
    assert [ticket["type"] for ticket in built] == ["Double", "Treble"]
    assert [ticket["status"] for ticket in built] == ["available", "available"]
    assert [ticket["legs_count"] for ticket in built] == [2, 3]
    keys = [leg_key(leg) for ticket in built for leg in ticket["legs"]]
    assert len(set(keys)) == len(keys) == 5
    assert built[0]["price"] == built[0]["min_price"] == 3.8
    assert built[0]["combined_fair"] == 4.0
    assert built[0]["combined_chance"] == 0.25
    assert [(leg["price"], leg["min_price"]) for leg in built[0]["legs"]] == [(1.9, 1.9), (2.0, 2.0)]
    for ticket, spec in zip(built, config.V4_TICKET_TYPES):
        assert spec["price_min"] <= ticket["price"] <= spec["price_max"]


@pytest.mark.parametrize("price, expected", [(1.49, False), (1.5, True), (2.25, True), (2.26, False)])
def test_double_price_window_includes_boundaries(price, expected):
    result = tickets.build_tickets_v4([pick(0, price=2), pick(1, price=price)])[0]
    assert (result["status"] == "available") is expected
    if not expected:
        assert "[3.00, 4.50]" in result["reason"]


@pytest.mark.parametrize("price, expected", [(4.99, False), (5.0, True), (12.0, True), (12.01, False)])
def test_treble_price_window_includes_boundaries(price, expected):
    picks = [pick(0, pc=0.9, price=2), pick(1, pc=0.9, price=2)]
    picks += [pick(2, pc=0.1, price=price), pick(3, pc=0.1, price=1), pick(4, pc=0.1, price=1)]
    double, treble = tickets.build_tickets_v4(picks)
    assert [leg["d"] for leg in double["legs"]] == ["D0", "D1"]
    assert (treble["status"] == "available") is expected
    if not expected:
        assert "[5.00, 12.00]" in treble["reason"]


def test_v4_treble_window_and_unavailable_reasons():
    # Double is impossible; Treble uses all three remaining legs.
    built = tickets.build_tickets_v4([pick(i, price=1.4) for i in range(3)])
    assert built[0]["status"] == "unavailable"
    assert "[3.00, 4.50]" in built[0]["reason"]
    assert built[1]["status"] == "unavailable"
    assert "[5.00, 12.00]" in built[1]["reason"]
    built = tickets.build_tickets_v4([pick(0)])
    assert "only 1 remaining" in built[0]["reason"]
    assert "needs 3" in built[1]["reason"]


def test_v4_ticket_tiebreaks_strength_then_identity():
    picks = [pick(0), pick(1), pick(2, strength=0.9)]
    double = tickets.build_tickets_v4(picks)[0]
    assert [leg["d"] for leg in double["legs"]] == ["D0", "D2"]


@pytest.mark.parametrize("states, expected_return", [
    (["landed", "landed"], 60), (["landed", "lost"], 0),
    (["landed", "void"], 20), (["void", "void"], 10),
])
def test_v4_settlement_matches_shared_ticket_outcome(states, expected_return):
    legs = [{**pick(0), "price": 2.0}, {**pick(1), "price": 3.0}]
    statuses = {leg_key(leg): status for leg, status in zip(legs, states)}
    expected = ticket_outcome(legs, statuses, 10, price_key="price")
    decision = {"tickets": [{"type": "Double", "status": "available", "legs": legs, "stake": 10}]}
    record, _ = bank.settle_frozen_round_v2(
        875, 1000, 0, "D", decision, statuses, "live",
        price_key="price", fraction_fn=bank.fraction_for_drawdown_v4,
    )
    assert expected["return"] == expected_return
    assert record["tickets"]["Double"]["return"] == expected["return"]
    assert record["tickets"]["Double"]["status"] == expected["status"]
    assert record["stake_fraction"] == 0.0075


def test_price_key_applies_to_singles_without_est_price():
    single = {"d": "D", "h": "H", "a": "A", "m": "M", "price": 2.5, "stake": 4}
    record, _ = bank.settle_frozen_round_v2(
        1000, 1000, 0, "D", {"singles": [single]}, {leg_key(single): "landed"}, "live", price_key="price",
    )
    assert record["singles_returned"] == 10


def test_default_v2_settlement_still_pays_est_price():
    single = {"d": "D0", "h": "H0", "a": "A0", "m": "M0", "pc": 0.55, "est_price": 1.86, "stake": 6.0}
    record, state = bank.settle_frozen_round_v2(
        1000.0, 1000.0, 0.0, "D", {"singles": [single], "tickets": [], "bank_before": {"stake_pool": 10.0}},
        {leg_key(single): "landed"}, "live",
    )
    assert record["singles_returned"] == pytest.approx(6.0 * 1.86)
    assert record["net"] == pytest.approx(6.0 * 1.86 - 6.0)
    assert state["bankroll"] == pytest.approx(1000.0 + 6.0 * 1.86 - 6.0)
    assert record["stake_fraction"] == 0.02
