"""Round navigation and Adaptive-only Performance contracts."""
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
  facts: s.SCHEDULE_FACTS,
}));
"""


def read(relative: str) -> str:
    return (ROOT / relative).read_text(encoding="utf-8")


def runtime() -> dict:
    if NODE is None:
        pytest.skip("node is required for schedule/risk contracts")
    result = subprocess.run(
        [NODE, "--input-type=module", "-e", NODE_SCRIPT],
        env=dict(os.environ, SCHEDULE_TS=SCHEDULE_TS),
        capture_output=True, text=True, encoding="utf-8", timeout=60,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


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


def test_shared_navigator_is_rendered_in_the_top_bar() -> None:
    shell = read("web/components/DashboardShell.tsx")
    assert "RoundNavProvider" in shell and "<RoundNavigator" in shell
    nav = read("web/components/dashboard/roundNav.tsx")
    for label in ("Previous round", "Next round", 'aria-label="Round"', "When picks update", "SCHEDULE_FACTS", "nextScheduledInfo"):
        assert label in nav
    assert "config.rounds.map" in nav  # options come from the surface's real rounds only
    assert "nextScheduledRoundDate" not in nav.split("UpdateSheet")[0]  # no fabricated option dates


def test_all_surfaces_register_rounds_and_use_the_round_url_param() -> None:
    for path in (
        "web/components/v3/V3Daily.tsx",
        "web/components/v3/V3Markets.tsx",
        "web/components/v3/V3Tickets.tsx",
        "web/components/v3/PerformanceOverview.tsx",
    ):
        source = read(path)
        assert "useRoundNav(" in source, path
        assert "useRoundParam(" in source and "'round'" in source, path
        assert "surface: '" in source, path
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
    rounds = read("web/lib/v3/rounds.ts")
    assert "settled: Boolean(round.settled)" in rounds


def test_tickets_select_any_tracked_round_and_keep_the_overall_ledger_separate() -> None:
    tickets = read("web/components/v3/V3Tickets.tsx")
    assert "state.proposals.rounds.find((item) => item.round_date === round.value)" in tickets
    assert "RoundDates" in tickets or "roundDates" in tickets
    assert "current overall ledger" in tickets
    assert "Viewing a past tracked round" in tickets
    assert "activePendingExposure" in tickets
    assert "That round is not in the tracked proposal set" in tickets
    assert "ticketStake(ticket, ledger)" in tickets and "ticketReturn(ticket, activeIndex" in tickets
    assert "date={activeRound.round_date}" in tickets
    assert "Ledger" in tickets and 'value="flat"' in tickets and 'value="adaptive"' in tickets


def test_performance_primary_view_is_adaptive_with_complete_round_history() -> None:
    source = read("web/components/v3/PerformanceOverview.tsx")
    assert "const LEDGER: LedgerKey = 'adaptive'" in source
    assert 'value="flat"' not in source and "onValueChange={(value) => setLedger" not in source
    assert "proposalRecord.rounds.map" in source and "[...history].reverse()" in source
    assert "proposalRecord.mel.series" in source
    for header in ("Round", "Tickets", "Legs", "Staked", "Returned", "Net", "ROI", "Bankroll after", "Exposure", "Drawdown"):
        assert header in source
    assert "settled rounds · staked" in source
    assert "['Round', 'Selected', 'Landed', 'Lost', 'Void', 'Pending', 'Staked', 'Net', 'ROI']" in source
    assert "melRisk(" in source and "RISK_REFERENCE" in source
    research = source.index("Research and technical details")
    flat = source.index("Flat ledger (research only)")
    assert research < flat
    assert "terminalRounds === 0" in source
    assert "not in the Adaptive ledger" in source


def test_markets_keeps_strict_58_and_removes_its_in_card_round_selector() -> None:
    markets = read("web/components/v3/V3Markets.tsx")
    assert "qualifies" in markets
    assert 'aria-label="Round"' not in markets
    assert "useRoundParam('round'" in markets
    assert "That round is not available on Markets" in markets
    assert "useRoundNav(" in markets


def test_no_selection_or_settlement_logic_was_changed_for_navigation() -> None:
    assert bankroll.MEL_BASE_FRACTION == 0.0025 and bankroll.MEL_SLOPE == 0.0175 and bankroll.MEL_DRAWDOWN_SCALE == 0.20
    schedule = read("web/lib/v3/schedule.ts")
    assert "MEL_BASE_FRACTION = 0.0025" in schedule and "MEL_SLOPE = 0.0175" in schedule and "MEL_DRAWDOWN_SCALE = 0.2" in schedule
    forward = read("web/lib/v3/forward.ts")
    assert "export function legCountsForRound" in forward
    assert "ticketStake" in forward and "policies?.mel?.stake" in forward and "policies?.flat?.stake" in forward
