"""Daily result visibility and selection-identity contracts."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
RESULTS_TS = (ROOT / "web" / "lib" / "v3" / "results.ts").resolve().as_uri()
DAILY_TS = (ROOT / "web" / "lib" / "dailyBest.ts").resolve().as_uri()
NODE_SCRIPT = r"""
const results = await import(process.env.RESULTS_TS);
const daily = await import(process.env.DAILY_TS);
const candidates = [
  { d: 'E0', h: 'A', a: 'B', m: 'BTTS:GG', pc: 0.60, odds: 1.80 },
  { d: 'E0', h: 'C', a: 'D', m: 'RESULT:1', pc: 0.55, odds: 1.90 },
  { d: 'E0', h: 'E', a: 'F', m: 'GOAL_RANGE_FT:2+', pc: 0.50, odds: 2.00 },
];
const before = daily.selectDaily(candidates, daily.parseBand('1.70-2.30'));
const rows = [
  { d: 'E0', h: 'A', a: 'B', m: 'BTTS:GG', st: 'landed', ht: '1-0', ft: '2-1' },
  { d: 'E0', h: 'C', a: 'D', m: 'RESULT:1', st: 'lost', ht: '0-0', ft: '0-1' },
  { d: 'E0', h: 'E', a: 'F', m: 'GOAL_RANGE_FT:2+', st: 'pending', ht: null, ft: null },
  { d: 'E0', h: 'G', a: 'H', m: 'BTTS:GG', st: 'void', ht: null, ft: null },
];
const index = results.buildOutcomeIndex(rows);
const mapped = candidates.map((candidate) => results.displayResultFor(candidate, index, true));
const after = daily.selectDaily(candidates, daily.parseBand('1.70-2.30'));
const identities = (selection) => selection.rows.map((row) => [row.d, row.h, row.a, row.m].join('|'));
const pendingOnly = results.buildOutcomeIndex([
  { d: 'E0', h: 'A', a: 'B', m: 'BTTS:GG', st: 'pending', ht: null, ft: null },
]);
const settled = results.buildOutcomeIndex([
  { d: 'E0', h: 'A', a: 'B', m: 'BTTS:GG', st: 'landed', ht: '1-0', ft: '2-1' },
]);
const voidCandidate = { d: 'E0', h: 'G', a: 'H', m: 'BTTS:GG' };
const pendingScoreCandidate = { d: 'E0', h: 'P', a: 'Q', m: 'BTTS:GG' };
const pendingScoreIndex = results.buildOutcomeIndex([
  { d: 'E0', h: 'P', a: 'Q', m: 'BTTS:GG', st: 'pending', ht: '1-0', ft: '2-1' },
]);
console.log(JSON.stringify({
  void: results.displayResultFor(voidCandidate, index, true),
  pendingScore: results.displayResultFor(pendingScoreCandidate, pendingScoreIndex, true),
  before: identities(before), after: identities(after),
  mapped: mapped.map((item) => item ? { status: item.status, label: item.label, variant: item.variant, score: item.score, sourcePending: item.sourcePending } : null),
  upcoming: results.displayResultFor(candidates[0], index, false),
  pendingRoundAvailable: results.hasAvailableResults(rows), 
  pendingOnlyAvailable: results.hasAvailableResults([...pendingOnly.values()]),
  settledAvailable: results.hasAvailableResults([...settled.values()]),
}));
"""


def runtime() -> dict:
    if NODE is None:
        pytest.skip("node is required for result contracts")
    result = subprocess.run(
        [NODE, "--input-type=module", "-e", NODE_SCRIPT],
        env=dict(os.environ, RESULTS_TS=RESULTS_TS, DAILY_TS=DAILY_TS),
        capture_output=True, text=True, encoding="utf-8", timeout=60,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


def test_result_statuses_scores_and_source_pending_are_distinct() -> None:
    out = runtime()
    assert out["mapped"][0] == {
        "status": "landed", "label": "Landed", "variant": "success",
        "score": "HT 1-0 · FT 2-1", "sourcePending": False,
    }
    assert out["mapped"][1]["label"] == "Lost" and out["mapped"][1]["variant"] == "destructive"
    assert out["mapped"][2] == {
        "status": "pending", "label": "SOURCE PENDING", "variant": "secondary",
        "score": None, "sourcePending": True,
    }
    assert out["void"] == {
        "status": "void", "label": "Void", "variant": "secondary",
        "score": None, "sourcePending": False,
    }
    assert out["pendingScore"]["label"] == "Pending"
    assert out["pendingScore"]["sourcePending"] is False
    assert out["pendingScore"]["score"] == "HT 1-0 · FT 2-1"
    assert out["upcoming"] is None
    assert out["pendingRoundAvailable"] is True
    assert out["pendingOnlyAvailable"] is False
    assert out["settledAvailable"] is True


def test_results_do_not_change_selection_identity_order_or_count() -> None:
    out = runtime()
    assert out["before"] == out["after"]
    assert len(out["after"]) == 3


def test_daily_and_card_connect_status_without_fabricating_results() -> None:
    daily = (ROOT / "web/components/v3/V3Daily.tsx").read_text(encoding="utf-8")
    card = (ROOT / "web/components/v3/RecommendationCard.tsx").read_text(encoding="utf-8")
    assert "displayResultFor(candidate, outcomeIndex, isPastRound)" in daily
    assert "Results are still pending from the data provider." in daily
    assert "result.label" in card and "result.score" in card and "result.variant" in card
    assert "if (!isPastRound) return null;" in (ROOT / "web/lib/v3/results.ts").read_text(encoding="utf-8")
