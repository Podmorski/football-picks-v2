"""Synthetic tests for v2 ticket construction: likely legs and tie-breaks."""
from __future__ import annotations

import json

import pytest

from pipeline.engine import config, tickets


def pick(pc, index=0, tier="Value", strength=0.1, market="GOAL_RANGE_FT:2+"):
    fair = 1.0 / pc
    return {
        "d": f"L{index}",
        "h": f"Home{index}",
        "a": f"Away{index}",
        "k": "15:00",
        "m": market,
        "plain": "test market",
        "tier": tier,
        "pc": pc,
        "fair": round(fair, 6),
        "est_price": round(fair * config.EST_MARGIN, 6),
        "strength": strength,
    }


def spec(name):
    return next(item for item in config.TICKET_TYPES if item["name"] == name)


def test_sure_obeys_legs_and_fair_and_is_not_a_forced_single():
    picks = [pick(0.8, index) for index in range(3)]
    ticket = tickets.build_ticket(picks, spec("Sure"))
    assert ticket["status"] == "available"
    assert ticket["legs_count"] == 3
    assert ticket["combined_chance"] == pytest.approx(0.8 ** 3, abs=1e-6)
    assert ticket["combined_fair"] == pytest.approx(1 / (0.8 ** 3), abs=1e-5)


def test_sure_prefers_one_legal_leg_when_it_has_the_highest_chance():
    picks = [pick(0.60, 0), pick(0.55, 1), pick(0.50, 2)]
    ticket = tickets.build_ticket(picks, spec("Sure"))
    assert ticket["status"] == "available"
    assert ticket["legs_count"] == 1
    assert ticket["combined_chance"] == 0.60


def test_sure_leg_floor_rejects_low_probability_legs():
    ticket = tickets.build_ticket([pick(0.59)], spec("Sure"))
    assert ticket["status"] == "unavailable"
    assert "pc >= 0.60" in ticket["reason"]


def test_medium_obeys_two_to_five_legs_floor_and_fair_window():
    ticket = tickets.build_ticket([pick(0.6, 0), pick(0.6, 1)], spec("Medium"))
    assert ticket["status"] == "available"
    assert ticket["legs_count"] == 2
    assert 2.00 <= ticket["combined_fair"] <= 5.00
    assert ticket["combined_chance"] == pytest.approx(0.36, abs=1e-6)
    below = tickets.build_ticket([pick(0.49, 0), pick(0.49, 1)], spec("Medium"))
    assert below["status"] == "unavailable"


def test_medium_excludes_upside_legs():
    picks = [pick(0.6, 0, tier="Upside"), pick(0.6, 1, tier="Upside")]
    ticket = tickets.build_ticket(picks, spec("Medium"))
    assert ticket["status"] == "unavailable"
    assert "no Upside legs" in ticket["reason"]


def test_lucky_needs_two_to_eight_legs_and_fair_at_least_five():
    picks = [pick(0.5, index) for index in range(3)]
    ticket = tickets.build_ticket(picks, spec("Lucky"))
    assert ticket["status"] == "available"
    assert ticket["legs_count"] == 3
    assert ticket["combined_fair"] >= 5.00
    assert ticket["combined_chance"] == pytest.approx(0.125, abs=1e-9)
    low = tickets.build_ticket([pick(0.44, 0), pick(0.44, 1), pick(0.44, 2)], spec("Lucky"))
    assert low["status"] == "unavailable"


def test_unavailable_when_too_few_eligible_legs():
    ticket = tickets.build_ticket([pick(0.6)], spec("Medium"))
    assert ticket["status"] == "unavailable"
    assert "needs 2-5" in ticket["reason"]


def test_unavailable_when_no_combination_fits_the_fair_window():
    picks = [pick(0.8, 0), pick(0.8, 1)]
    ticket = tickets.build_ticket(picks, spec("Lucky"))
    assert ticket["status"] == "unavailable"
    assert "no eligible combination" in ticket["reason"]


def test_build_tickets_uses_disjoint_legs():
    picks = [pick(0.6, 0), pick(0.6, 1), pick(0.5, 2), pick(0.5, 3), pick(0.5, 4), pick(0.5, 5)]
    built = tickets.build_tickets(picks)
    assert [ticket["status"] for ticket in built] == ["available"] * 3
    identities = []
    for ticket in built:
        identities.extend(
            (leg["d"], leg["h"], leg["a"], leg["m"]) for leg in ticket["legs"]
        )
    assert len(identities) == len(set(identities))
    assert built[0]["legs_count"] == 1
    assert built[1]["legs_count"] == 2
    assert built[2]["legs_count"] == 3


def test_medium_and_lucky_are_built_from_the_remainder():
    picks = [pick(0.6, 0), pick(0.6, 1), pick(0.6, 2), pick(0.6, 3)]
    built = tickets.build_tickets(picks)
    sure = {(leg["d"], leg["h"], leg["a"], leg["m"]) for leg in built[0]["legs"]}
    medium = {(leg["d"], leg["h"], leg["a"], leg["m"]) for leg in built[1]["legs"]}
    lucky = {
        (leg["d"], leg["h"], leg["a"], leg["m"])
        for leg in built[2].get("legs", [])
    }
    assert not (sure & medium)
    assert not (sure & lucky)
    assert not (medium & lucky)


def test_ticket_tie_break_prefers_strength_then_identity():
    custom = {
        "name": "Test", "min_legs": 3, "max_legs": 3,
        "fair_min": 0.0, "fair_max": None, "leg_pc_min": 0.0, "exclude_tier": None,
    }
    # Equal chance, min leg pc and strength; identity breaks the tie.
    picks = [pick(0.6, 0), pick(0.6, 1), pick(0.5, 2), pick(0.5, 3), pick(0.5, 4)]
    ticket = tickets.build_ticket(picks, custom)
    assert [leg["d"] for leg in ticket["legs"]] == ["L0", "L1", "L2"]

    # Equal chance and min leg pc; higher strength sum wins even when identity is later.
    picks = [
        pick(0.6, 0, strength=0.1), pick(0.6, 1, strength=0.1),
        pick(0.5, 2, strength=0.1), pick(0.5, 3, strength=0.9), pick(0.5, 4, strength=0.1),
    ]
    ticket = tickets.build_ticket(picks, custom)
    assert [leg["d"] for leg in ticket["legs"]] == ["L0", "L1", "L3"]


def test_ticket_output_is_deterministic():
    picks = [pick(0.7, 0), pick(0.6, 1), pick(0.5, 2), pick(0.45, 3)]
    first = json.dumps(tickets.build_tickets(picks), sort_keys=True)
    second = json.dumps(tickets.build_tickets(picks), sort_keys=True)
    assert first == second
