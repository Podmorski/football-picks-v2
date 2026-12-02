"""Complete round history, lifecycle and proposal-versus-funded contracts."""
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
LIFECYCLE_TS = (ROOT / "web" / "lib" / "v3" / "roundLifecycle.ts").resolve().as_uri()

NODE_SCRIPT = r"""
const m = await import(process.env.LIFECYCLE_TS);
const today = '2026-12-01';
const idx = (over = {}) => ({ date: '2026-11-29', kind: 'round', fixtures: 51, picks: 100, settled: true, ...over });
const health = (over = {}) => ({ date: '2026-11-29', fixtures: 51, pending_fixtures: 1, settled_fixtures: 50, next_retry: 'Tue 10:00 UTC', ...over });
console.log(JSON.stringify({
  example: m.classifyRound({ date: '2026-11-14', today, index: idx({ date: '2026-11-14', kind: 'example' }) }).label,
  partial: m.classifyRound({ date: '2026-11-28', today, index: idx({ date: '2026-11-28', settled: false }), health: health({ date: '2026-11-28' }) }).label,
  completed: m.classifyRound({ date: '2026-11-29', today, index: idx({ date: '2026-11-29' }) }).label,
  settling: m.classifyRound({ date: '2026-11-28', today, index: idx({ date: '2026-11-28', settled: false }) }).label,
  active: m.classifyRound({ date: '2026-12-01', today, index: idx({ date: '2026-12-01', settled: false }) }).label,
  frozen: m.classifyRound({ date: '2026-12-05', today, index: idx({ date: '2026-12-05' }), hasProposal: true }).label,
  snapshot: m.classifyRound({ date: '2026-12-05', today, index: idx({ date: '2026-12-05' }) }).label,
  publication: m.classifyRound({ date: '2026-12-05', today, index: idx({ date: '2026-12-05', picks: 0, settled: false }) }).label,
  fixtures: m.classifyRound({ date: '2026-12-05', today }).label,
  nextEmpty: m.nextRoundStatus('2026-12-01', []),
  nextFixtures: m.nextRoundStatus('2026-12-01', [{ date: '2026-12-01', today: '2026-12-01', index: idx({ date: '2026-12-01', picks: 0, settled: false }) }]),
  nextSnapshot: m.nextRoundStatus('2026-12-03', [{ date: '2026-12-05', today: '2026-12-03', index: idx({ date: '2026-12-05' }) }]),
  nextFrozen: m.nextRoundStatus('2026-12-03', [{ date: '2026-12-05', today: '2026-12-03', index: idx({ date: '2026-12-05' }), hasProposal: true }]),
  nextRetry: m.nextRoundStatus('2026-11-29', [{ date: '2026-11-29', today: '2026-11-29', index: idx({ date: '2026-11-29', settled: false }), health: health({ date: '2026-11-29' }) }]),
}));
"""


def read(relative: str) -> str:
    return (ROOT / relative).read_text(encoding="utf-8")


def runtime() -> dict:
    if NODE is None:
        pytest.skip("node is required for round lifecycle contracts")
    result = subprocess.run(
        [NODE, "--input-type=module", "-e", NODE_SCRIPT],
        env=dict(os.environ, LIFECYCLE_TS=LIFECYCLE_TS),
        capture_output=True, text=True, encoding="utf-8", timeout=60,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


def test_round_lifecycle_distinguishes_every_state() -> None:
    out = runtime()
    assert out["example"] == "Example/retrospective"
    assert out["partial"] == "Partially settled/source pending"
    assert out["completed"] == "Completed"
    assert out["settling"] == "Settling"
    assert out["active"] == "Active"
    assert out["frozen"] == "Upcoming — recommendations/proposals frozen"
    assert out["snapshot"] == "Upcoming — published, awaiting usable price snapshot"
    assert out["publication"] == "Fixtures found, awaiting publication"
    assert out["fixtures"] == "Awaiting fixtures"


def test_next_round_never_fabricates_fixtures_or_picks() -> None:
    out = runtime()
    empty = out["nextEmpty"]
    assert empty["date"] == "2026-12-01" and empty["published"] is False
    assert empty["state"]["label"] == "Awaiting fixtures"
    assert "Tuesday publishing" in empty["action"]
    fixtures = out["nextFixtures"]
    assert fixtures["published"] is True and fixtures["state"]["label"] == "Fixtures found, awaiting publication"
    assert out["nextSnapshot"]["state"]["label"].startswith("Upcoming — published")
    assert out["nextFrozen"]["state"]["label"].startswith("Upcoming — recommendations/proposals frozen")
    retry = out["nextRetry"]
    assert retry["state"]["label"] == "Partially settled/source pending"
    assert "Next retry Tue 10:00 UTC" in retry["action"]


def test_rounds_page_lists_every_indexed_round() -> None:
    page = read("web/app/rounds/page.tsx")
    assert "[...index.rounds]" in page
    assert "readRankRoundComplete(round.date)" in page
    assert "readProposedTicketsPrivate" in page
    assert "readPublishedReconstructions" in page
    assert "privateByDate.get(round.date)" in page
    assert "dailyByDate.get(round.date)" in page
    assert "reconstructionByDate.get(round.date)" in page
    assert "proposalByDate.get(round.date)" in page
    for forbidden in ("fundedHistory", "mel_staked > 0", "picks > 0"):
        assert forbidden not in page, forbidden
    index = json.loads((ROOT / "web" / "public" / "data" / "rounds" / "index.json").read_text(encoding="utf-8"))
    dates = {row["date"] for row in index["rounds"]}
    for date in ("2026-11-14", "2026-11-21", "2026-11-22", "2026-11-24", "2026-11-28", "2026-11-29"):
        assert date in dates


def test_round_details_use_the_correct_identities_and_pending_evidence() -> None:
    page = read("web/app/rounds/page.tsx")
    view = read("web/components/v3/RoundsView.tsx")
    assert "buildOutcomeIndex(rankRows)" in page
    assert "ticketRows({ rounds: [privateRound] }" in page
    assert "id={`round-${round.date}`}" in view and "href={`#round-${round.date}`}" in view
    assert "Not counted as losses" in view
    assert "source_pending_sample" in view
    assert "SOURCE PENDING" in view
    assert "Fixtures and HT/FT scores" in view
    assert "Published-pick reconstruction" in view and "Retrospective example" in view
    assert "Forward proposals" in view and "Daily-best frozen picks" in view
    assert "ticket.status !== 'available'" in view and "No valid construction is available." in view
    assert "Pending" in view and "Unavailable" in view
    assert "Picks appear after fixtures and a usable frozen snapshot are available." in view


def test_performance_includes_every_tracked_proposal_round_and_reasons() -> None:
    source = read("web/components/v3/PerformanceOverview.tsx")
    assert "Proposal round history" in source
    assert "[...history].reverse()" in source
    assert "proposalTickets" in source
    assert "unfundedReason" in source
    assert "Proposal record" in source and "Funded:" in source
    assert "Data status" in source and 'href="/rounds"' in source
    record = json.loads((ROOT / "web" / "public" / "data" / "proposed-tickets-record.json").read_text(encoding="utf-8"))
    assert [row["round_date"] for row in record["rounds"]] == ["2026-11-24", "2026-11-28", "2026-11-29"]
    by_date = {row["round_date"]: row for row in record["rounds"]}
    assert by_date["2026-11-24"]["available"] == 0
    assert by_date["2026-11-28"]["mel_staked"] == 0
    assert by_date["2026-11-29"]["mel_staked"] == 20.0


def test_proposal_and_funded_records_stay_distinct() -> None:
    record = json.loads((ROOT / "web" / "public" / "data" / "proposed-tickets-record.json").read_text(encoding="utf-8"))
    all_landed = sum(row["landed"] for row in record["types"].values())
    all_settled = sum(row["settled"] for row in record["types"].values())
    assert (all_landed, all_settled) == (2, 6)
    funded = [row["round_date"] for row in record["rounds"] if row["mel_staked"] > 0 and row["terminal"]]
    assert funded == ["2026-11-29"]
    source = read("web/components/v3/PerformanceOverview.tsx")
    assert "Proposal record" in source and "Funded ticket record" in source
    assert "fundedTicketRows" in source and "proposalTickets" in source


def test_tickets_primary_is_adaptive_with_flat_only_in_research() -> None:
    tickets = read("web/components/v3/V3Tickets.tsx")
    assert "const LEDGER: LedgerKey = 'adaptive'" in tickets
    assert 'value="flat"' not in tickets and 'value="adaptive"' not in tickets
    assert "Flat ledger (research only)" in tickets
    assert "Research and technical details" in tickets


def test_reconstructions_cannot_enter_forward_performance() -> None:
    performance = read("web/components/v3/PerformanceOverview.tsx")
    page = read("web/app/v3/performance/page.tsx")
    assert "published-reconstructions" not in performance and "readPublishedReconstructions" not in performance
    assert "published-reconstructions" not in page and "readPublishedReconstructions" not in page
    assert "readPublishedReconstructions" in read("web/app/rounds/page.tsx")


def test_rounds_nav_is_in_the_shadcn_shell() -> None:
    shell = read("web/components/DashboardShell.tsx")
    assert "{ href: '/rounds', label: 'Rounds', icon: ListChecks }" in shell
    assert "Daily', icon: CalendarDays" in shell and "Markets', icon: LineChart" in shell
    assert "Tickets', icon: Ticket" in shell and "Performance', icon: Gauge" in shell
    frame = read("web/components/AppFrame.tsx")
    assert "pathname === '/rounds' || pathname.startsWith('/rounds/')" in frame
    assert (ROOT / "web" / "app" / "rounds" / "page.tsx").exists()


def test_no_recommendation_bankroll_or_settlement_logic_changed() -> None:
    assert bankroll.MEL_BASE_FRACTION == 0.0025 and bankroll.MEL_SLOPE == 0.0175 and bankroll.MEL_DRAWDOWN_SCALE == 0.20
    forward = read("web/lib/v3/forward.ts")
    assert "policies?.mel?.stake" in forward and "policies?.flat?.stake" in forward
    assert "export function fundedTicketRows" in forward and "export function fundedLegCountsForRound" in forward
    proposed = read("pipeline/proposed_tickets.py")
    assert "CONSTRUCTION_VERSION_V3" in proposed
