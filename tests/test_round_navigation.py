"""Simplified round selector and funded-run Performance contracts."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from pipeline import bankroll

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
SCHEDULE_TS = (ROOT / "web" / "lib" / "v3" / "schedule.ts").resolve().as_uri()
FORWARD_TS = (ROOT / "web" / "lib" / "v3" / "forward.ts").resolve().as_uri()

NODE_SCRIPT = r"""
const s = await import(process.env.SCHEDULE_TS);
const published = [
  { date: '2026-11-24', label: 'Tuesday 24 Nov', settled: true },
  { date: '2026-11-28', label: 'Saturday 28 Nov', settled: true },
  { date: '2026-11-29', label: 'Sunday 29 Nov', settled: true },
];
console.log(JSON.stringify({
  nextFromMonday: s.nextScheduledRoundDate('2026-11-30'),
  nextFromSaturday: s.nextScheduledRoundDate('2026-11-28'),
  nextFromWednesday: s.nextScheduledRoundDate('2026-12-02'),
  phaseFuture: s.roundPhase('2026-12-03', '2026-12-01', false),
  phaseToday: s.roundPhase('2026-12-01', '2026-12-01', false),
  phasePastUnsettled: s.roundPhase('2026-11-28', '2026-12-01', false),
  phasePastSettled: s.roundPhase('2026-11-29', '2026-12-01', true),
  scheduledMissing: s.nextScheduledInfo('2026-11-30', published),
  scheduledPresent: s.nextScheduledInfo('2026-12-01', [...published, { date: '2026-12-01', label: 'Tuesday 1 Dec', settled: false }]),
  riskZero: s.melRisk(0),
  riskTen: s.melRisk(0.10),
  riskTwenty: s.melRisk(0.20),
  riskAbove: s.melRisk(0.35),
  chart4: s.shouldShowFundedChart(4, 1100, 1000),
  chart5: s.shouldShowFundedChart(5, 1100, 1000),
  chart5flat: s.shouldShowFundedChart(5, 1000, 1000),
  chart5tiny: s.shouldShowFundedChart(5, 1000.01, 1000),
  chart5one: s.shouldShowFundedChart(5, 1001, 1000),
  facts: s.SCHEDULE_FACTS,
}));
"""

FUNDED_SCRIPT = r"""
const f = await import(process.env.FORWARD_TS);
const leg = (h, m, odds) => ({ d: 'E0', h, a: h + 'Away', k: '20:00', m, pc: 0.6, fair: 1.67, odds });
const ticket = (type, stake, legDef) => ({
  type, label: type, status: 'available', reason: '', flat_stake: stake * 5, legs: [legDef],
  combined_probability: 0.6, combined_odds: 2,
  policies: { flat: { stake: stake * 5 }, mel: { stake } }, mel: { stake },
});
const proposals = { rounds: [{ round_date: '2026-11-29', proposals: [
  ticket('best2', 10, leg('A', 'RESULT:1', 2)),
  ticket('around3', 10, leg('B', 'BTTS:GG', 2)),
  ticket('around5', 0, leg('C', 'RESULT:2', 2)),
] }] };
const docs = [{ date: '2026-11-29', rows: [
  { d: 'E0', h: 'A', a: 'AAway', m: 'RESULT:1', st: 'landed', ht: '1-0', ft: '2-0' },
  { d: 'E0', h: 'B', a: 'BAway', m: 'BTTS:GG', st: 'landed', ht: '1-1', ft: '2-1' },
  { d: 'E0', h: 'C', a: 'CAway', m: 'RESULT:2', st: 'lost', ht: '0-0', ft: '0-1' },
] }];
const indexes = f.outcomeIndexes(docs);
const rows = f.ticketRows(proposals, indexes, 'adaptive', '2026-12-01');
const funded = f.fundedTicketRows(rows);
console.log(JSON.stringify({
  isFunded: [f.isFundedStake(0), f.isFundedStake(10), f.isFundedStake(-1)],
  allTickets: f.ticketCounts(rows),
  fundedTickets: f.ticketCounts(funded),
  allLegs: f.legCountsForRound(proposals.rounds[0], indexes.get('2026-11-29'), true),
  fundedLegs: f.fundedLegCountsForRound(proposals.rounds[0], indexes.get('2026-11-29'), true, 'adaptive'),
}));
"""


def read(relative: str) -> str:
    return (ROOT / relative).read_text(encoding="utf-8")


def run_node(script: str, module_var: str, module_uri: str) -> dict:
    if NODE is None:
        pytest.skip("node is required for TypeScript contracts")
    result = subprocess.run(
        [NODE, "--input-type=module", "-e", script],
        env=dict(os.environ, **{module_var: module_uri}),
        capture_output=True, text=True, encoding="utf-8", timeout=60,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


def runtime() -> dict:
    return run_node(NODE_SCRIPT, "SCHEDULE_TS", SCHEDULE_TS)


def funded_runtime() -> dict:
    return run_node(FUNDED_SCRIPT, "FORWARD_TS", FORWARD_TS)


def test_schedule_helpers_use_only_real_round_days() -> None:
    out = runtime()
    assert out["nextFromMonday"] == "2026-12-01"
    assert out["nextFromSaturday"] == "2026-11-28"
    assert out["nextFromWednesday"] == "2026-12-05"
    assert out["phaseFuture"] == "Upcoming"
    assert out["phaseToday"] == "Current"
    assert out["phasePastUnsettled"] == "Past"
    assert out["phasePastSettled"] == "Completed"


def test_next_scheduled_round_is_not_promised_without_fixtures() -> None:
    out = runtime()
    missing = out["scheduledMissing"]
    assert missing["date"] == "2026-12-01" and missing["published"] is False
    assert missing["state"].startswith("Awaiting fixtures")
    present = out["scheduledPresent"]
    assert present["published"] is True and present["date"] == "2026-12-01"
    assert present["state"].startswith("Today")
    assert any("Tuesday" in fact and "Saturday" in fact and "Sunday" in fact for fact in out["facts"])
    assert any("10:00, 14:00 and 16:00" in fact for fact in out["facts"])
    assert any("Friday 15:00, 18:00 and 21:00" in fact for fact in out["facts"])


def test_risk_indicator_matches_the_mel_formula() -> None:
    out = runtime()
    for name, drawdown in (("riskZero", 0.0), ("riskTen", 0.10), ("riskTwenty", 0.20), ("riskAbove", 0.35)):
        expected = bankroll.mel_total_stake(1000.0, drawdown) / 1000.0
        assert out[name]["fraction"] == pytest.approx(expected, rel=1e-9)
        assert out[name]["statement"] == (
            f"{out[name]['label']} — {out[name]['drawdown'] * 100:g}% drawdown; "
            f"next-round exposure is capped at {out[name]['fraction'] * 100:g}% of available bankroll."
        )
    assert out["riskZero"]["label"] == "Standard risk" and out["riskZero"]["fraction"] == pytest.approx(0.02)
    assert out["riskTen"]["label"] == "Reduced risk" and out["riskTen"]["fraction"] == pytest.approx(0.01125)
    assert out["riskTwenty"]["label"] == "Minimum risk" and out["riskTwenty"]["fraction"] == pytest.approx(0.0025)


def test_funded_chart_is_hidden_below_five_rounds_or_without_a_change() -> None:
    out = runtime()
    assert out["chart4"] is False
    assert out["chart5"] is True
    assert out["chart5flat"] is False
    assert out["chart5tiny"] is False
    assert out["chart5one"] is True


def test_funded_helpers_exclude_zero_stake_tickets() -> None:
    out = funded_runtime()
    assert out["isFunded"] == [False, True, False]
    assert out["allTickets"]["landed"] == 2 and out["allTickets"]["lost"] == 1 and out["allTickets"]["settled"] == 3
    assert out["fundedTickets"]["landed"] == 2 and out["fundedTickets"]["lost"] == 0 and out["fundedTickets"]["settled"] == 2
    assert out["allLegs"]["landed"] == 2 and out["allLegs"]["lost"] == 1 and out["allLegs"]["settled"] == 3
    assert out["fundedLegs"]["landed"] == 2 and out["fundedLegs"]["lost"] == 0 and out["fundedLegs"]["settled"] == 2


def test_round_selector_is_a_plain_dropdown_and_daily_owns_the_schedule_text() -> None:
    shell = read("web/components/DashboardShell.tsx")
    assert "RoundNavProvider" in shell and "<RoundNavigator" in shell
    nav = read("web/components/dashboard/roundNav.tsx")
    assert 'aria-label="Round"' in nav and "config.rounds.map" in nav
    for removed in (
        "Previous round", "Next round", '"Previous round"', "When picks update", "SCHEDULE_FACTS",
        "nextScheduledInfo", "PhaseBadge", "ChevronLeft", "ChevronRight", "<Sheet", "<Badge",
    ):
        assert removed not in nav, removed
    daily = read("web/components/v3/V3Daily.tsx")
    assert "When picks update" in daily and "SCHEDULE_FACTS" in daily and "nextScheduledInfo" in daily


def test_daily_markets_and_tickets_register_the_dropdown_but_performance_does_not() -> None:
    for path in (
        "web/components/v3/V3Daily.tsx",
        "web/components/v3/V3Markets.tsx",
        "web/components/v3/V3Tickets.tsx",
    ):
        source = read(path)
        assert "useRoundNav(" in source, path
        assert "useRoundParam(" in source and "'round'" in source, path
        assert "surface: '" in source, path
    performance = read("web/components/v3/PerformanceOverview.tsx")
    assert "useRoundNav(" not in performance
    assert "useRoundParam(" not in performance
    assert 'aria-label="Round"' not in performance
    assert "Selected round detail" not in performance
    assert "not in the Adaptive ledger" not in performance
    assert 'aria-label="Round"' not in read("web/components/v3/V3Markets.tsx")
    assert 'aria-label="Round"' not in read("web/components/v3/V3Tickets.tsx")
    assert "<select" not in read("web/components/v3/V3Daily.tsx")
    for path in ("web/components/v3/V3Markets.tsx", "web/components/v3/V3Tickets.tsx"):
        source = read(path)
        for removed in ("Previous round", "Next round", "PhaseBadge"):
            assert removed not in source, (path, removed)


def test_round_url_persistence_is_unchanged() -> None:
    params = read("web/lib/v3/useParam.ts")
    assert "new URLSearchParams(window.location.search).get(key)" in params
    assert "window.history.replaceState" in params
    assert "'popstate'" in params
    assert "params.set(key, fallback)" in params
    shell = read("web/components/DashboardShell.tsx")
    assert "new URLSearchParams(window.location.search).get('round')" in shell
    assert "router.push" in shell


def test_daily_keeps_default_selection_and_attaches_outcomes_to_the_selected_round() -> None:
    daily = read("web/components/v3/V3Daily.tsx")
    assert "selectDaily(selectedPreview?.daily.candidates ?? [], parseBand(DEFAULT_BAND))" in daily
    assert "selectedPreview = previewRounds.find" in daily
    assert "loadV3Round(activeDate)" in daily
    assert "buildOutcomeIndex(roundState" in daily
    assert "displayResultFor(candidate, outcomeIndex, isPastRound)" in daily
    assert "SuggestedCombinations" in daily and "selectedPreview.tickets" in daily


def test_tickets_select_any_tracked_round_and_keep_the_overall_ledger_separate() -> None:
    tickets = read("web/components/v3/V3Tickets.tsx")
    assert "state.proposals.rounds.find((item) => item.round_date === round.value)" in tickets
    assert "roundDates" in tickets
    assert "current overall ledger" in tickets
    assert "Viewing a past tracked round" in tickets
    assert "activePendingExposure" in tickets
    assert "That round is not in the tracked proposal set" in tickets
    assert "ticketStake(ticket, ledger)" in tickets and "ticketReturn(ticket, activeIndex" in tickets
    assert "date={activeRound.round_date}" in tickets
    assert "const LEDGER: LedgerKey = 'adaptive'" in tickets
    assert 'value="flat"' not in tickets and 'value="adaptive"' not in tickets
    assert "Flat ledger (research only)" in tickets and "Research and technical details" in tickets


def test_performance_primary_view_shows_proposal_and_funded_records() -> None:
    source = read("web/components/v3/PerformanceOverview.tsx")
    assert "const LEDGER: LedgerKey = 'adaptive'" in source
    for label in ("Adaptive bankroll", "Daily picks", "Proposal round history", "Proposal record",
                  "Funded ticket record", "Current bankroll", "Total profit", "Current risk",
                  "Started with", "How staking changes with losses", "Research and technical details", "Data status"):
        assert label in source
    assert "record.mel_staked" in source and "record.terminal" in source
    assert "fundedTicketRows" in source and "fundedLegCountsForRound" in source
    assert "fundedRoundCount" in source and "shouldShowFundedChart" in source
    assert "MEL-v1" not in source and "RISK_REFERENCE" not in source
    assert "picksSeries" not in source and "ticketSeries" not in source
    assert "value=\"flat\"" not in source
    research = source.index("Research and technical details")
    all_proposals = source.index("All-proposal ticket outcomes")
    ticket_table = source.index("Ticket type")
    assert research < all_proposals < ticket_table
    assert "['Round', 'Proposal record', 'Funded ticket record', 'Funded leg record', 'Staked', 'Returned', 'Net', 'Bankroll after']" in source
    assert "['Round', 'Selected', 'Landed', 'Lost', 'Void', 'Pending', 'Staked', 'Net', 'ROI']" in source
    assert "[...history].reverse()" in source


def test_public_ledger_funded_rounds_and_unchanged_totals() -> None:
    record = json.loads((ROOT / "web" / "public" / "data" / "proposed-tickets-record.json").read_text(encoding="utf-8"))
    funded = [round_["round_date"] for round_ in record["rounds"] if round_["mel_staked"] > 0 and round_["terminal"]]
    assert funded == ["2026-11-29"]
    assert sum(1 for round_ in record["rounds"] if round_["terminal"]) == 3
    assert len(funded) == 1
    by_date = {round_["round_date"]: round_ for round_ in record["rounds"]}
    assert by_date["2026-11-24"]["mel_staked"] == 0
    assert by_date["2026-11-24"]["available"] == 0
    assert "2026-11-24" not in funded
    assert by_date["2026-11-28"]["mel_staked"] == 0
    assert "2026-11-28" not in funded
    assert record["mel"]["staked"] == pytest.approx(20.0)
    assert record["mel"]["returned"] == pytest.approx(41.5453, rel=1e-6)
    assert record["mel"]["net"] == pytest.approx(21.5453, rel=1e-6)
    assert record["mel"]["roi"] == pytest.approx(1.077265, rel=1e-6)
    assert record["mel"]["bankroll"] == pytest.approx(1021.5453, rel=1e-6)


def test_markets_keeps_strict_58_and_uses_the_shared_dropdown() -> None:
    markets = read("web/components/v3/V3Markets.tsx")
    assert "qualifies" in markets
    assert 'aria-label="Round"' not in markets
    assert "useRoundParam('round'" in markets
    assert "That round is not available on Markets" in markets
    assert "useRoundNav(" in markets


def test_no_selection_or_settlement_logic_was_changed() -> None:
    assert bankroll.MEL_BASE_FRACTION == 0.0025 and bankroll.MEL_SLOPE == 0.0175 and bankroll.MEL_DRAWDOWN_SCALE == 0.20
    schedule = read("web/lib/v3/schedule.ts")
    assert "MEL_BASE_FRACTION = 0.0025" in schedule and "MEL_SLOPE = 0.0175" in schedule and "MEL_DRAWDOWN_SCALE = 0.2" in schedule
    forward = read("web/lib/v3/forward.ts")
    assert "export function legCountsForRound" in forward
    assert "export function fundedLegCountsForRound" in forward and "export function fundedTicketRows" in forward
    assert "ticketStake" in forward and "policies?.mel?.stake" in forward and "policies?.flat?.stake" in forward
