"""Paper bank: round stake, ticket splits and round-atomic settlement.

Uses ``pipeline.settlement.ticket_outcome`` with each leg's estimated price
(``fair * EST_MARGIN``).  Bankroll and peak move once per round, only after
every available ticket in that round is terminal.
"""
from __future__ import annotations

from ..settlement import round_accounting, ticket_outcome
from . import config


def normalise_status(value: str | None) -> str:
    if value in ("void", "postponed"):
        return "void"
    if value in ("landed", "lost"):
        return value
    return "pending"


def fraction_for_drawdown(drawdown: float) -> float:
    """2.00% at 0% drawdown, falling linearly to 0.50% at >= 20%."""
    drawdown = max(0.0, min(float(drawdown), config.DRAWDOWN_FLOOR))
    span = config.STAKE_FRACTION_MAX - config.STAKE_FRACTION_MIN
    return config.STAKE_FRACTION_MAX - span * (drawdown / config.DRAWDOWN_FLOOR)


def fraction_for_drawdown_v4(drawdown: float) -> float:
    """1% at 0% drawdown, falling linearly to 0.5% at >= 25%."""
    drawdown = max(0.0, min(float(drawdown), config.V4_DRAWDOWN_FLOOR))
    span = config.V4_STAKE_FRACTION_MAX - config.V4_STAKE_FRACTION_MIN
    return config.V4_STAKE_FRACTION_MAX - span * (drawdown / config.V4_DRAWDOWN_FLOOR)


def drawdown_of(bankroll: float, peak: float) -> float:
    peak = float(peak)
    if peak <= 0:
        return 0.0
    return (peak - float(bankroll)) / peak


def round_stake(bankroll: float, peak: float, unresolved: float) -> float:
    available = max(0.0, float(bankroll) - float(unresolved))
    return fraction_for_drawdown(drawdown_of(bankroll, peak)) * available


def round_stake_v4(bankroll: float, peak: float, unresolved: float) -> float:
    available = max(0.0, float(bankroll) - float(unresolved))
    return fraction_for_drawdown_v4(drawdown_of(bankroll, peak)) * available


def _cap_to_budget(stakes: list[float], budget: float) -> list[float]:
    """Round to cents and remove any rounding overshoot from the last stake."""
    rounded = [round(float(stake), 2) for stake in stakes]
    total = round(sum(rounded), 2)
    if rounded and total > budget:
        rounded[-1] = round(max(0.0, rounded[-1] - (total - budget)), 2)
    return rounded


def equal_stakes(budget: float, count: int) -> list[float]:
    if count <= 0:
        return []
    budget = round(max(0.0, float(budget)), 2)
    return _cap_to_budget([budget / count] * count, budget)


def build_singles(
    picks: list[dict],
    stake_pool: float,
    available_bankroll: float,
    learning_active: bool,
) -> tuple[list[dict], float]:
    """Build singles stakes: equal while inactive, evidence-gated when active."""
    budget = round(max(0.0, float(stake_pool)) * config.SINGLES_SHARE, 2)
    count = len(picks)
    if count == 0:
        return [], 0.0

    edges = [float(pick["pc"]) * float(pick["est_price"]) - 1.0 for pick in picks]
    if not learning_active:
        stakes = equal_stakes(budget, count)
        fractions: list[float | None] = [None] * count
    else:
        floor_share = budget / count
        raw: list[float] = []
        fractions = []
        for pick, edge in zip(picks, edges):
            if edge > 0:
                price_edge = max(float(pick["est_price"]) - 1.0, 1e-9)
                fraction = config.SINGLES_KELLY_FRACTION * edge / price_edge
                raw.append(min(
                    fraction * available_bankroll,
                    config.SINGLES_MAX_BANKROLL_SHARE * available_bankroll,
                ))
                fractions.append(fraction)
            else:
                raw.append(floor_share)
                fractions.append(None)
        total_raw = sum(raw)
        if total_raw > budget and total_raw > 0:
            factor = budget / total_raw
            raw = [value * factor for value in raw]
        stakes = _cap_to_budget(raw, budget)

    singles = []
    for pick, edge, fraction, stake in zip(picks, edges, fractions, stakes):
        singles.append({
            "d": pick["d"],
            "h": pick["h"],
            "a": pick["a"],
            "k": pick.get("k"),
            "m": pick["m"],
            "plain": pick.get("plain"),
            "tier": pick.get("tier"),
            "pc": pick["pc"],
            "fair": pick["fair"],
            "est_price": pick["est_price"],
            "edge": round(edge, 6),
            "kelly_fraction": None if fraction is None else round(fraction, 6),
            "stake": stake,
        })
    return singles, round(sum(item["stake"] for item in singles), 2)


def build_ticket_stakes(tickets: list[dict], stake_pool: float) -> tuple[list[dict], dict, float]:
    budget = round(max(0.0, float(stake_pool)) * config.TICKETS_SHARE, 2)
    available = [ticket for ticket in tickets if ticket.get("status") == "available"]
    raw = [budget * config.SPLITS[ticket["type"]] for ticket in available]
    capped = _cap_to_budget(raw, budget)
    stakes = {ticket["type"]: 0.0 for ticket in tickets}
    for ticket, stake in zip(available, capped):
        ticket["stake"] = stake
        stakes[ticket["type"]] = stake
    for ticket in tickets:
        if ticket.get("status") != "available":
            ticket["stake"] = 0.0
    return tickets, stakes, round(sum(stakes.values()), 2)


def build_ticket_stakes_v4(tickets: list[dict], stake_pool: float, *, splits: dict = config.V4_SPLITS) -> tuple[list[dict], dict, float]:
    budget = round(max(0.0, float(stake_pool)), 2)
    available = [ticket for ticket in tickets if ticket.get("status") == "available"]
    raw = [budget * splits[ticket["type"]] for ticket in available]
    capped = _cap_to_budget(raw, budget)
    stakes = {ticket["type"]: 0.0 for ticket in tickets}
    for ticket, stake in zip(available, capped):
        ticket["stake"] = stake
        stakes[ticket["type"]] = stake
    for ticket in tickets:
        if ticket.get("status") != "available":
            ticket["stake"] = 0.0
    return tickets, stakes, round(sum(stakes.values()), 2)


def settle_frozen_round_v2(
    bankroll: float,
    peak: float,
    unresolved: float,
    round_date: str,
    decision: dict,
    statuses: dict[tuple, str],
    label: str,
    *,
    price_key: str = "est_price",
    fraction_fn=None,
) -> tuple[dict, dict]:
    """Settle a v2 decision: singles plus disjoint tickets, round-atomic."""
    if fraction_fn is None:
        fraction_fn = fraction_for_drawdown
    singles = decision.get("singles", [])
    tickets = decision.get("tickets", [])
    singles_staked = 0.0
    singles_returned = 0.0
    exposure = 0.0
    single_outcomes = []

    for single in singles:
        stake = float(single.get("stake") or 0.0)
        leg = {
            "d": single["d"], "h": single["h"], "a": single["a"],
            "m": single["m"], price_key: single[price_key],
        }
        outcome = ticket_outcome([leg], statuses, stake, price_key=price_key)
        singles_staked += stake
        if outcome["status"] == "pending":
            exposure += stake
        else:
            singles_returned += float(outcome["return"] or 0.0)
        single_outcomes.append({
            "d": single["d"], "h": single["h"], "a": single["a"], "m": single["m"],
            "stake": stake,
            "status": outcome["status"],
            "return": outcome["return"],
            "profit": outcome["profit"],
            "leg_statuses": outcome["leg_statuses"],
        })

    ticket_stakes = {}
    ticket_outcomes = {}
    tickets_staked = 0.0
    tickets_returned = 0.0
    pending_tickets = 0
    for ticket in tickets:
        stake = 0.0
        if ticket.get("status") == "available":
            stake = float(ticket.get("stake") or 0.0)
            outcome = ticket_outcome(ticket.get("legs", []), statuses, stake, price_key=price_key)
            tickets_staked += stake
            if outcome["status"] == "pending":
                pending_tickets += 1
                exposure += stake
            else:
                tickets_returned += float(outcome["return"] or 0.0)
            ticket_outcomes[ticket["type"]] = {
                "status": outcome["status"],
                "stake": stake,
                "return": outcome["return"],
                "profit": outcome["profit"],
                "leg_statuses": outcome["leg_statuses"],
            }
        ticket_stakes[ticket["type"]] = stake

    pending_singles = sum(1 for outcome in single_outcomes if outcome["status"] == "pending")
    terminal = pending_singles == 0 and pending_tickets == 0
    staked = round(singles_staked + tickets_staked, 2)
    returned = round(singles_returned + tickets_returned, 2)
    if terminal:
        net = round(returned - staked, 4)
        bankroll_after = bankroll + net
        peak_after = max(peak, bankroll_after)
        unresolved_after = unresolved
    else:
        net = None
        bankroll_after = bankroll
        peak_after = peak
        unresolved_after = unresolved + exposure

    record = {
        "round_date": round_date,
        "label": label,
        "drawdown_before": round(drawdown_of(bankroll, peak), 6),
        "stake_fraction": round(fraction_fn(drawdown_of(bankroll, peak)), 6),
        "stake_pool": round(float(decision.get("bank_before", {}).get("stake_pool", staked)), 4),
        "singles_staked": round(singles_staked, 2),
        "tickets_staked": round(tickets_staked, 2),
        "singles_returned": round(singles_returned, 2),
        "tickets_returned": round(tickets_returned, 2),
        "ticket_stakes": ticket_stakes,
        "terminal": terminal,
        "staked": staked,
        "returned": returned,
        "net": net,
        "exposure": round(exposure, 4),
        "tickets": ticket_outcomes,
        "singles": single_outcomes,
        "bankroll_before": round(float(bankroll), 4),
        "bankroll_after": round(float(bankroll_after), 4),
        "peak_after": round(float(peak_after), 4),
        "unresolved_before": round(float(unresolved), 4),
        "unresolved_after": round(float(unresolved_after), 4),
        "drawdown_after": round(drawdown_of(bankroll_after, peak_after), 6),
    }
    return record, {
        "bankroll": bankroll_after,
        "peak": peak_after,
        "unresolved": unresolved_after,
    }


def settle_round(
    bankroll: float,
    peak: float,
    unresolved: float,
    round_date: str,
    tickets: list[dict],
    statuses: dict[tuple, str],
) -> tuple[dict, dict]:
    """Settle one round; return (round record, new bank state)."""
    stake_pool = round_stake(bankroll, peak, unresolved)
    proposals = []
    ticket_stakes = {}
    for ticket in tickets:
        if ticket.get("status") != "available":
            ticket_stakes[ticket["type"]] = 0.0
            continue
        stake = round(stake_pool * config.SPLITS[ticket["type"]], 2)
        ticket_stakes[ticket["type"]] = stake
        proposals.append({
            "type": ticket["type"],
            "legs": ticket["legs"],
            "stake": stake,
            "status": "available",
        })

    accounting = round_accounting(
        proposals, statuses, lambda proposal: proposal["stake"], price_key="est_price",
    )

    if accounting["terminal"] and proposals:
        net = float(accounting["net"] or 0.0)
        bankroll_after = bankroll + net
        peak_after = max(peak, bankroll_after)
        unresolved_after = unresolved
    elif accounting["terminal"]:
        net = 0.0
        bankroll_after = bankroll
        peak_after = peak
        unresolved_after = unresolved
    else:
        net = None
        bankroll_after = bankroll
        peak_after = peak
        unresolved_after = unresolved + float(accounting["exposure"])

    outcomes = {}
    for outcome in accounting["outcomes"]:
        outcomes[outcome["proposal"]["type"]] = {
            "status": outcome["status"],
            "stake": outcome["stake"],
            "return": outcome["return"],
            "profit": outcome["profit"],
            "leg_statuses": outcome["leg_statuses"],
        }

    record = {
        "round_date": round_date,
        "label": "replayed",
        "drawdown_before": round(drawdown_of(bankroll, peak), 6),
        "stake_fraction": round(fraction_for_drawdown(drawdown_of(bankroll, peak)), 6),
        "stake_pool": round(stake_pool, 4),
        "ticket_stakes": ticket_stakes,
        "terminal": accounting["terminal"],
        "staked": round(float(accounting["staked"]), 4),
        "returned": None if accounting["returned"] is None else round(float(accounting["returned"]), 4),
        "net": None if net is None else round(net, 4),
        "exposure": round(float(accounting["exposure"]), 4),
        "ticket_outcomes": outcomes,
        "bankroll_before": round(float(bankroll), 4),
        "bankroll_after": round(float(bankroll_after), 4),
        "peak_after": round(float(peak_after), 4),
        "unresolved_before": round(float(unresolved), 4),
        "unresolved_after": round(float(unresolved_after), 4),
        "drawdown_after": round(drawdown_of(bankroll_after, peak_after), 6),
    }
    return record, {
        "bankroll": bankroll_after,
        "peak": peak_after,
        "unresolved": unresolved_after,
    }


def settle_frozen_round(
    bankroll: float,
    peak: float,
    unresolved: float,
    round_date: str,
    tickets: list[dict],
    statuses: dict[tuple, str],
    label: str,
) -> tuple[dict, dict]:
    """Settle a frozen decision using its stored ticket stakes."""
    proposals = []
    ticket_stakes = {}
    for ticket in tickets:
        stake = 0.0
        if ticket.get("status") == "available":
            stake = float(ticket.get("stake") or 0.0)
            proposals.append({
                "type": ticket["type"],
                "legs": ticket["legs"],
                "stake": stake,
                "status": "available",
            })
        ticket_stakes[ticket["type"]] = stake

    accounting = round_accounting(
        proposals, statuses, lambda proposal: proposal["stake"], price_key="est_price",
    )

    if accounting["terminal"] and proposals:
        net = float(accounting["net"] or 0.0)
        bankroll_after = bankroll + net
        peak_after = max(peak, bankroll_after)
        unresolved_after = unresolved
    elif accounting["terminal"]:
        net = 0.0
        bankroll_after = bankroll
        peak_after = peak
        unresolved_after = unresolved
    else:
        net = None
        bankroll_after = bankroll
        peak_after = peak
        unresolved_after = unresolved + float(accounting["exposure"])

    outcomes = {}
    for outcome in accounting["outcomes"]:
        outcomes[outcome["proposal"]["type"]] = {
            "status": outcome["status"],
            "stake": outcome["stake"],
            "return": outcome["return"],
            "profit": outcome["profit"],
            "leg_statuses": outcome["leg_statuses"],
        }

    record = {
        "round_date": round_date,
        "label": label,
        "drawdown_before": round(drawdown_of(bankroll, peak), 6),
        "stake_fraction": round(fraction_for_drawdown(drawdown_of(bankroll, peak)), 6),
        "stake_pool": round(sum(ticket_stakes.values()), 4),
        "ticket_stakes": ticket_stakes,
        "terminal": accounting["terminal"],
        "staked": round(float(accounting["staked"]), 4),
        "returned": None if accounting["returned"] is None else round(float(accounting["returned"]), 4),
        "net": None if net is None else round(net, 4),
        "exposure": round(float(accounting["exposure"]), 4),
        "ticket_outcomes": outcomes,
        "bankroll_before": round(float(bankroll), 4),
        "bankroll_after": round(float(bankroll_after), 4),
        "peak_after": round(float(peak_after), 4),
        "unresolved_before": round(float(unresolved), 4),
        "unresolved_after": round(float(unresolved_after), 4),
        "drawdown_after": round(drawdown_of(bankroll_after, peak_after), 6),
    }
    return record, {
        "bankroll": bankroll_after,
        "peak": peak_after,
        "unresolved": unresolved_after,
    }
