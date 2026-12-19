"""Exhaustive ticket search over the selected picks.

Combined chance is the product of leg probabilities (so combined fair is the
product of leg fairs).  No rule is relaxed: when no combination fits, the
ticket is ``unavailable`` with a precise reason.
"""
from __future__ import annotations

from itertools import combinations
from math import prod

from . import config


def _identity(legs: list[dict]) -> tuple:
    return tuple(sorted((leg["d"], leg["h"], leg["a"], leg["m"]) for leg in legs))


def _combine(legs: list[dict]) -> tuple[float, float, float]:
    chance = 1.0
    fair = 1.0
    est_odds = 1.0
    for leg in legs:
        chance *= float(leg["pc"])
        fair *= float(leg["fair"])
        est_odds *= float(leg["est_price"])
    return chance, fair, est_odds


def build_ticket(picks: list[dict], spec: dict, min_price: bool = False) -> dict:
    name = spec["name"]
    min_legs, max_legs = int(spec["min_legs"]), int(spec["max_legs"])
    fair_min, fair_max = spec["fair_min"], spec["fair_max"]
    leg_pc_min = float(spec.get("leg_pc_min", 0.0))
    exclude_tier = spec.get("exclude_tier")
    eligible = [
        pick for pick in picks
        if float(pick["pc"]) >= leg_pc_min
        and (exclude_tier is None or pick.get("tier") != exclude_tier)
    ]

    if len(eligible) < min_legs:
        return {
            "type": name,
            "status": "unavailable",
            "reason": (
                f"only {len(eligible)} eligible leg(s) at pc >= {leg_pc_min:.2f}"
                + (f" and no {exclude_tier} legs" if exclude_tier else "")
                + f", needs {min_legs}-{max_legs}"
            ),
        }

    best = None
    best_key = None
    for size in range(min_legs, min(max_legs, len(eligible)) + 1):
        for combo in combinations(range(len(eligible)), size):
            legs = [eligible[index] for index in combo]
            chance, fair, est_odds = _combine(legs)
            if fair < fair_min:
                continue
            if fair_max is not None and fair > fair_max:
                continue
            min_leg_pc = min(float(leg["pc"]) for leg in legs)
            strength_sum = sum(float(leg.get("strength") or 0.0) for leg in legs)
            identity = _identity(legs)
            key = (-chance, -min_leg_pc, -strength_sum, size, identity)
            if best_key is None or key < best_key:
                best_key = key
                best = (legs, chance, fair, est_odds)

    if best is None:
        if fair_max is not None:
            reason = f"no eligible combination gives combined fair odds in [{fair_min:.2f}, {fair_max:.2f}]"
        else:
            reason = f"no eligible combination gives combined fair odds >= {fair_min:.2f}"
        return {"type": name, "status": "unavailable", "reason": reason}

    legs, chance, fair, est_odds = best
    payload = {
        "type": name,
        "status": "available",
        "legs_count": len(legs),
        "legs": [_leg_payload(leg) for leg in legs],
        "combined_chance": round(chance, 6),
        "combined_fair": round(fair, 6),
        "est_odds": round(est_odds, 6),
    }
    if min_price:
        payload["min_price"] = round(1.0 / chance, 6)
    return payload


def _leg_payload(leg: dict) -> dict:
    return {
        "d": leg["d"],
        "h": leg["h"],
        "a": leg["a"],
        "k": leg.get("k"),
        "m": leg["m"],
        "plain": leg.get("plain"),
        "tier": leg.get("tier"),
        "pc": leg["pc"],
        "fair": leg["fair"],
        "est_price": leg["est_price"],
    }


def build_tickets(picks: list[dict], min_price: bool = False) -> list[dict]:
    """Sure, then Medium and Lucky from the remaining disjoint legs."""
    used: set[tuple] = set()
    built = []
    for spec in config.TICKET_TYPES:
        available = [
            pick for pick in picks
            if (pick["d"], pick["h"], pick["a"], pick["m"]) not in used
        ]
        ticket = build_ticket(available, spec, min_price=min_price)
        built.append(ticket)
        if ticket["status"] == "available":
            for leg in ticket["legs"]:
                used.add((leg["d"], leg["h"], leg["a"], leg["m"]))
    return built


def build_tickets_v5(picks: list[dict]) -> list[dict]:
    """Build nested tickets from the highest learned probabilities."""
    ordered = sorted(picks, key=lambda p: (-float(p["learned_pc"]), -float(p["p"]),
                                            (p["d"], p["h"], p["a"], p["m"])))
    built = []
    for spec in config.V5_TICKET_TYPES:
        size = spec["legs"]
        if len(ordered) < size:
            built.append({"type": spec["name"], "status": "unavailable",
                          "reason": f"only {len(ordered)} pick(s), needs {size}"})
            continue
        legs = ordered[:size]
        prices = [round(1.0 / float(leg["p"]), 6) for leg in legs]
        payload_legs = [{**_leg_payload(leg), "min_price": round(price, 6), "price": round(price, 6)}
                        for leg, price in zip(legs, prices)]
        price = round(prod(prices), 6)
        built.append({"type": spec["name"], "status": "available", "legs_count": size,
                      "legs": payload_legs, "combined_chance": round(prod(float(leg["p"]) for leg in legs), 6),
                      "combined_fair": round(prod(float(leg["fair"]) for leg in legs), 6),
                      "price": price, "min_price": price})
    return built


def build_tickets_v4(picks: list[dict]) -> list[dict]:
    """Build Double, then Treble from the remaining disjoint picks."""
    used: set[tuple] = set()
    built = []
    for spec in config.V4_TICKET_TYPES:
        available = [
            pick for pick in picks
            if (pick["d"], pick["h"], pick["a"], pick["m"]) not in used
        ]
        size = int(spec["legs"])
        if len(available) < size:
            built.append({
                "type": spec["name"], "status": "unavailable",
                "reason": f"only {len(available)} remaining leg(s), needs {size}",
            })
            continue

        best = None
        best_key = None
        for combo in combinations(available, size):
            chance = fair = price = 1.0
            for leg in combo:
                pc = float(leg["pc"])
                chance *= pc
                fair *= float(leg["fair"])
                price *= float(leg["min_price"]) if "min_price" in leg else 1.0 / pc
            if not spec["price_min"] <= price <= spec["price_max"]:
                continue
            key = (
                -chance,
                -min(float(leg["pc"]) for leg in combo),
                -sum(float(leg.get("strength") or 0.0) for leg in combo),
                _identity(combo),
            )
            if best_key is None or key < best_key:
                best_key = key
                best = (combo, chance, fair, price)

        if best is None:
            built.append({
                "type": spec["name"], "status": "unavailable",
                "reason": (
                    f"no {size}-leg combination gives combined price in "
                    f"[{spec['price_min']:.2f}, {spec['price_max']:.2f}]"
                ),
            })
            continue

        legs, chance, fair, price = best
        payload_legs = []
        for leg in legs:
            leg_price = round(float(leg["min_price"]) if "min_price" in leg else 1.0 / float(leg["pc"]), 6)
            payload_legs.append({**_leg_payload(leg), "min_price": leg_price, "price": leg_price})
            used.add((leg["d"], leg["h"], leg["a"], leg["m"]))
        price = round(price, 6)
        built.append({
            "type": spec["name"], "status": "available", "legs_count": size,
            "legs": payload_legs, "combined_chance": round(chance, 6),
            "combined_fair": round(fair, 6), "price": price, "min_price": price,
        })
    return built
