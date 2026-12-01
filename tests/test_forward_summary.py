"""Forward ticket, bank summary and Performance presentation contracts."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
FORWARD_TS = (ROOT / "web" / "lib" / "v3" / "forward.ts").resolve().as_uri()
NODE_SCRIPT = r"""
const f = await import(process.env.FORWARD_TS);
const validation = {
  primary: {
    flat: { bankroll: 950, peak: 1000, staked: 200, returned: 150, net: -50, roi: -0.25, unresolved_exposure: 10, maximum_drawdown: 0.1, terminal_rounds: 2 },
    mel: { bankroll: 1000, peak: 1005, staked: 30, returned: 25, net: -5, roi: -0.166667, unresolved_exposure: 5, maximum_drawdown: 0.01, terminal_rounds: 2 },
  },
};
const leg = (h, m, odds) => ({ d: 'E0', h, a: h + 'Away', k: '20:00', m, pc: 0.6, fair: 1.67, odds });
const ticket = (type, stakeFlat, stakeAdaptive) => ({
  type, label: type, status: 'available', reason: '', flat_stake: stakeFlat, legs: [], combined_probability: 0.36, combined_odds: 4,
  policies: { flat: { stake: stakeFlat }, mel: { stake: stakeAdaptive } }, mel: { stake: stakeAdaptive },
});
const first = ticket('best2', 50, 10); first.legs = [leg('A', 'RESULT:1', 2), leg('B', 'BTTS:GG', 3)];
const second = ticket('around3', 30, 10); second.legs = [leg('C', 'RESULT:X', 3)];
const third = ticket('around5', 20, 10); third.legs = [leg('D', 'RESULT:2', 5), leg('E', 'BTTS:NG', 2), leg('F', 'RESULT:1', 2)];
const proposals = { rounds: [{ round_date: '2026-11-29', proposals: [first, second, third] }] };
const docs = [{ date: '2026-11-29', rows: [
  { d: 'E0', h: 'A', a: 'AAway', m: 'RESULT:1', st: 'landed', ht: '1-0', ft: '2-0' },
  { d: 'E0', h: 'B', a: 'BAway', m: 'BTTS:GG', st: 'void', ht: null, ft: null },
  { d: 'E0', h: 'C', a: 'CAway', m: 'RESULT:X', st: 'lost', ht: '0-0', ft: '0-1' },
  { d: 'E0', h: 'D', a: 'DAway', m: 'RESULT:2', st: 'pending', ht: null, ft: null },
  { d: 'E0', h: 'E', a: 'EAway', m: 'BTTS:NG', st: 'pending', ht: null, ft: null },
  { d: 'E0', h: 'F', a: 'FAway', m: 'RESULT:1', st: 'pending', ht: null, ft: null },
] }];
const indexes = f.outcomeIndexes(docs);
const adaptiveRows = f.ticketRows(proposals, indexes, 'adaptive', '2026-12-01');
const flatRows = f.ticketRows(proposals, indexes, 'flat', '2026-12-01');
console.log(JSON.stringify({
  flatSummary: f.ledgerSummary(validation, 'flat'),
  adaptiveSummary: f.ledgerSummary(validation, 'adaptive'),
  adaptiveRows,
  flatStakes: flatRows.map((row) => row.stake),
  ticketCounts: f.ticketCounts(adaptiveRows),
  legCounts: f.legCounts(proposals, indexes, '2026-12-01'),
  upcoming: f.ticketRows(proposals, indexes, 'adaptive', '2026-11-28').map((row) => row.result),
}));
"""


def read(relative: str) -> str:
    return (ROOT / relative).read_text(encoding="utf-8")


def runtime() -> dict:
    if NODE is None:
        pytest.skip("node is required for forward-ledger contracts")
    result = subprocess.run(
        [NODE, "--input-type=module", "-e", NODE_SCRIPT],
        env=dict(os.environ, FORWARD_TS=FORWARD_TS),
        capture_output=True, text=True, encoding="utf-8", timeout=60,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


def test_flat_and_adaptive_ledgers_stay_separate_and_expose_matching_arithmetic() -> None:
    out = runtime()
    assert out["flatSummary"]["bankroll"] == 950
    assert out["flatSummary"]["available"] == 940
    assert out["adaptiveSummary"]["bankroll"] == 1000
    assert out["adaptiveSummary"]["available"] == 995
    assert out["flatSummary"]["pendingExposure"] == 10
    assert out["adaptiveSummary"]["pendingExposure"] == 5
    assert out["flatStakes"] == [50, 30, 20]
    assert [row["stake"] for row in out["adaptiveRows"]] == [10, 10, 10]


def test_ticket_and_leg_rates_exclude_pending_and_follow_void_rules() -> None:
    out = runtime()
    rows = out["adaptiveRows"]
    assert [row["result"]["label"] for row in rows] == ["Landed", "Lost", "SOURCE PENDING"]
    assert rows[0]["returned"] == pytest.approx(20.0)
    assert rows[0]["net"] == pytest.approx(10.0)
    assert rows[1]["returned"] == 0 and rows[1]["net"] == -10
    assert rows[2]["returned"] is None and rows[2]["net"] is None
    assert out["ticketCounts"] == {"landed": 1, "lost": 1, "void": 0, "pending": 1, "settled": 2, "winRate": 0.5}
    assert out["legCounts"] == {"landed": 1, "lost": 1, "void": 1, "pending": 3, "settled": 2, "winRate": 0.5}
    assert out["upcoming"] == [None, None, None]


def test_public_forward_aggregates_describe_the_same_ledger() -> None:
    record = json.loads((ROOT / "web" / "public" / "data" / "proposed-tickets-record.json").read_text(encoding="utf-8"))
    validation = json.loads((ROOT / "web" / "public" / "data" / "forward-validation.json").read_text(encoding="utf-8"))
    assert record["mel"]["bankroll"] == pytest.approx(validation["primary"]["mel"]["bankroll"])
    assert record["mel"]["net"] == pytest.approx(validation["primary"]["mel"]["net"])
    assert record["mel"]["roi"] == pytest.approx(validation["primary"]["mel"]["roi"])
    assert record["flat"]["net"] == pytest.approx(validation["primary"]["flat"]["net"])
    assert record["flat"]["roi"] == pytest.approx(validation["primary"]["flat"]["roi"])


def test_tickets_use_tracked_proposals_and_never_preview_bankroll() -> None:
    tickets = read("web/components/v3/V3Tickets.tsx")
    assert "loadV3Proposals" in tickets and "loadV3ForwardValidation" in tickets
    assert "ledgerSummary" in tickets and "ticketRows" in tickets
    assert "Forward bank summary" in tickets and "Flat" in tickets and "Adaptive" in tickets
    assert "Winning tickets" in tickets and "Winning legs" in tickets
    assert "Suggested combinations on" in tickets and "no bankroll attached" in tickets
    assert "loadV3Previews" not in tickets and "V3TicketPreview" not in tickets


def test_performance_is_compact_forward_overview_with_funded_summary() -> None:
    source = read("web/components/v3/PerformanceOverview.tsx")
    for label in (
        "Adaptive bankroll", "Daily picks", "Current bankroll", "Total profit", "Funded ticket record",
        "Current risk", "Funded round history", "Rounds without funded bets", "Research and technical details",
        "Data is up to date",
    ):
        assert label in source
    assert "shouldShowFundedChart" in source
    assert "All-proposal ticket outcomes" in source
    assert "loadV3Proposals" in source and "ticketRows" in source
    assert "V3 preview" not in source
    assert "picksSeries" not in source and "ticketSeries" not in source
