"""Simplified Daily/Markets and global footer contracts."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
DAILY_ROUND_TS = (ROOT / "web" / "lib" / "v3" / "dailyRound.ts").resolve().as_uri()
MARKETS_TS = (ROOT / "web" / "lib" / "v3" / "markets.ts").resolve().as_uri()
DAILY_TS = (ROOT / "web" / "lib" / "dailyBest.ts").resolve().as_uri()
NODE_SCRIPT = r"""
const dailyRound = await import(process.env.DAILY_ROUND_TS);
const markets = await import(process.env.MARKETS_TS);
const daily = await import(process.env.DAILY_TS);
const rounds = [
  { round_date: '2026-11-28', daily: { rows: [] } },
  { round_date: '2026-11-29', daily: { rows: [1] } },
  { round_date: '2026-12-01', daily: { rows: [1] } },
  { round_date: '2026-12-03', daily: { rows: [1] } },
];
const selected = [
  { d: 'E0', h: 'A', a: 'B', m: 'RESULT:1', pc: 0.58, odds: null },
  { d: 'E0', h: 'C', a: 'D', m: 'RESULT:1', pc: 0.59, odds: null },
  { d: 'E0', h: 'E', a: 'F', m: 'RESULT:1', pc: 0.70, odds: 1.80 },
];
const qualified = selected.filter(markets.qualifies);
const exact = daily.selectMarketRows(qualified);
console.log(JSON.stringify({
  upcoming: dailyRound.chooseDailyRound(rounds, '2026-12-02')?.round_date ?? null,
  completed: dailyRound.chooseDailyRound(rounds, '2026-12-04')?.round_date ?? null,
  allCompleted: dailyRound.chooseDailyRound(rounds.filter((r) => r.round_date < '2026-12-03'), '2026-12-04')?.round_date ?? null,
  threshold: [0.58, 0.5801, 0.57].map((pc) => markets.qualifies({ pc })),
  qualified: qualified.map((row) => row.h),
  exact: exact.map((row) => ({ h: row.h, pc: row.pc, odds: row.odds })),
}));
"""


def read(relative: str) -> str:
    return (ROOT / relative).read_text(encoding="utf-8")


def runtime() -> dict:
    if NODE is None:
        pytest.skip("node is required for simplification contracts")
    result = subprocess.run(
        [NODE, "--input-type=module", "-e", NODE_SCRIPT],
        env=dict(os.environ, DAILY_ROUND_TS=DAILY_ROUND_TS, MARKETS_TS=MARKETS_TS, DAILY_TS=DAILY_TS),
        capture_output=True, text=True, encoding="utf-8", timeout=60,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


def test_daily_round_prefers_upcoming_with_recommendations_then_latest_completed() -> None:
    out = runtime()
    assert out["upcoming"] == "2026-12-03"
    assert out["completed"] == "2026-12-03"
    assert out["allCompleted"] == "2026-12-01"


def test_markets_uses_strict_58_threshold_and_keeps_unpriced_qualified_rows() -> None:
    out = runtime()
    assert out["threshold"] == [False, True, False]
    assert out["qualified"] == ["C", "E"]
    assert out["exact"] == [
        {"h": "E", "pc": 0.7, "odds": 1.8},
        {"h": "C", "pc": 0.59, "odds": None},
    ]
    markets = read("web/components/v3/V3Markets.tsx")
    assert "qualifies" in markets and "pc > 0.58" not in markets
    assert "Refinement" not in markets and "applyRefinement" not in markets
    assert "No candidates above 58% for this selection." in read("web/lib/v3/markets.ts")


def test_footer_blocks_are_removed_from_every_page_and_agents_rule() -> None:
    forbidden = (
        "Data: football-data.co.uk",
        "Derived counts and rates only — no raw match data is republished. Predictions are probabilities, not",
    )
    for path in list((ROOT / "web" / "app").rglob("*.tsx")) + list((ROOT / "web" / "components").rglob("*.tsx")):
        text = path.read_text(encoding="utf-8")
        for phrase in forbidden:
            assert phrase not in text, f"{phrase} in {path}"
    agents = read("AGENTS.md")
    assert 'Footer: "Data: football-data.co.uk"' not in agents


def test_daily_has_no_selector_controls_and_keeps_simplified_disclosures() -> None:
    daily = read("web/components/v3/V3Daily.tsx")
    for selector in ('aria-label="Round"', 'aria-label="League"', 'aria-label="Odds range"', "<select", "Reset"):
        assert selector not in daily
    assert "Best bets" in daily and "How recommendations work" in daily
    assert "SuggestedCombinations" in daily
    assert "Suggested combinations" in read("web/components/v3/SuggestedCombinations.tsx")
    assert "High-probability" in read("web/components/v3/SuggestedCombinations.tsx")
    assert "2.50–4.00 combo" in read("web/components/v3/SuggestedCombinations.tsx")
    assert "4.00+ multi-bet" in read("web/components/v3/SuggestedCombinations.tsx")
