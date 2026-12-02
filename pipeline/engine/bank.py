"""Paper bank: round stake, ticket splits and round-atomic settlement.

Uses ``pipeline.settlement.ticket_outcome`` with each leg's estimated price
(``fair * EST_MARGIN``).  Bankroll and peak move once per round, only after
every available ticket in that round is terminal.
"""
from __future__ import annotations

from ..settlement import round_accounting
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


def drawdown_of(bankroll: float, peak: float) -> float:
    peak = float(peak)
    if peak <= 0:
        return 0.0
    return (peak - float(bankroll)) / peak


def round_stake(bankroll: float, peak: float, unresolved: float) -> float:
    available = max(0.0, float(bankroll) - float(unresolved))
    return fraction_for_drawdown(drawdown_of(bankroll, peak)) * available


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
