"""V3 application integration, empty states and public-record isolation."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from pipeline.mozzart import cli
from pipeline.mozzart import client

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
MARKETS_TS = (ROOT / "web" / "lib" / "v3" / "markets.ts").resolve().as_uri()
NODE_SCRIPT = r"""
const m = await import(process.env.V3_MARKETS_TS);
const out = {
  failed: m.marketEmptyMessage({failed:true,fixtures:0,rawCount:0,baseCount:0,htMissing:false}),
  fixtures: m.marketEmptyMessage({failed:false,fixtures:0,rawCount:0,baseCount:0,htMissing:false}),
  ht: m.marketEmptyMessage({failed:false,fixtures:2,rawCount:0,baseCount:0,htMissing:true}),
  threshold: m.marketEmptyMessage({failed:false,fixtures:2,rawCount:3,baseCount:0,htMissing:false}),
  selection: m.marketEmptyMessage({failed:false,fixtures:2,rawCount:0,baseCount:0,htMissing:false}),
  visible: m.marketEmptyMessage({failed:false,fixtures:2,rawCount:3,baseCount:3,htMissing:false}),
  unpriced: m.priceStateMessage('ready',true,false),
  snapshot: m.priceStateMessage('ready',false,false),
  priceError: m.priceStateMessage('error',false,false),
  priced: m.priceStateMessage('ready',false,true),
  started: m.PRICE_EMPTY.started,
  history: m.rowHistoryReason({lr:0.5,ln:100,hr:0.6,hn:10,ar:0.4,an:5}),
  missing: m.rowHistoryReason({lr:0,ln:0,hr:0,hn:0,ar:0,an:0}),
  thresholdStrict: [0.58, 0.5801, 0.57].map((pc) => m.qualifies({pc})),
};
console.log(JSON.stringify(out));
"""


def read(relative: str) -> str:
    return (ROOT / relative).read_text(encoding="utf-8")


def test_empty_states_are_explicit_and_never_fake_zero_probability() -> None:
    if NODE is None:
        pytest.skip("node is required for V3 empty-state contracts")
    result = subprocess.run(
        [NODE, "--input-type=module", "-e", NODE_SCRIPT],
        env=dict(os.environ, V3_MARKETS_TS=MARKETS_TS),
        capture_output=True, text=True, encoding="utf-8", timeout=60,
    )
    assert result.returncode == 0, result.stderr
    out = json.loads(result.stdout)
    assert out["failed"] == "Data fetch failure. The round or market catalogue could not be loaded."
    assert out["fixtures"] == "No fixtures are available for this round."
    assert "HT data is missing" in out["ht"]
    assert out["threshold"] == "No candidates above 58% for this selection."
    assert out["selection"] == "No rows exist for this market selection in the round data."
    assert out["visible"] is None
    assert "Unpriced build" in out["unpriced"]
    assert "No frozen price snapshot" in out["snapshot"]
    assert "Price data fetch failure" in out["priceError"]
    assert out["priced"] is None
    assert "Fixture started" in out["started"]
    assert out["history"] == "League historical rate 50.0% (n=100); Home-at-home historical rate 60.0% (n=10); Away-at-away historical rate 40.0% (n=5)."
    assert "unavailable" in out["missing"] and "0.0%" not in out["missing"]
    assert out["thresholdStrict"] == [False, True, False]


def test_existing_snapshot_generates_private_v3_preview_without_requests(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(cli, "PICKS_DIR", tmp_path)
    date = "2026-11-21"
    (tmp_path / f"{date}.json").write_text(json.dumps({
        "date": date, "kind": "round",
        "fixture_list": [{"d": "E0", "k": "20:00", "h": "Home", "a": "Away"}],
        "rows": [{
            "d": "E0", "k": "20:00", "h": "Home", "a": "Away", "m": "RESULT:1",
            "p": 0.56, "pc": 0.56, "pl": 0.56, "pp": 0.56,
            "lr": 0.5, "ln": 100, "hr": 0.55, "hn": 10, "ar": 0.45, "an": 8,
            "st": "pending", "ht": None, "ft": None,
        }],
    }), encoding="utf-8")
    prices = tmp_path / "prices"
    (prices / "rounds").mkdir(parents=True)
    (prices / "rounds" / f"{date}.json").write_text(json.dumps({
        "round_date": date, "fetched_at": "2026-11-21T10:00:00+00:00",
        "fixtures": [{"div": "E0", "home": "Home", "away": "Away", "kickoff": "20:00", "prices": {"RESULT:1": 1.80}}],
        "started_not_priced": [], "unmatched_fixtures": [],
    }), encoding="utf-8")

    def no_requests(*_args, **_kwargs):
        raise AssertionError("V3 preview generation must not request provider data")

    monkeypatch.setattr(client, "fetch_events", no_requests)
    assert cli.main(["--date", date, "--prices-dir", str(prices)]) == 0
    path = prices / "v3" / f"{date}.json"
    payload = json.loads(path.read_text(encoding="utf-8"))
    assert payload["policy_version"] == "v3-recommendations-v1"
    assert payload["daily"]["rows"][0]["m"] == "RESULT:1"
    assert len(payload["tickets"]) == 3
    assert not (ROOT / "web" / "public" / "data" / "v3" / f"{date}.json").exists()


def test_v3_routes_are_independent_and_legacy_components_are_not_reused() -> None:
    for route in ("web/app/v3/page.tsx", "web/app/v3/markets/page.tsx", "web/app/v3/tickets/page.tsx"):
        source = read(route)
        assert "VettedList" not in source and "components/Picker" not in source
    explorer = read("web/components/v3/V3Markets.tsx")
    assert "selectGroupRows" in explorer and "selectMarketRows" in explorer
    assert "selectDaily(" not in explorer and "DAILY_LIMIT" not in explorer
    assert "evaluateTypeCandidate" not in explorer and "isHiddenMarketId" not in explorer
    assert "CORRECT_SCORE" not in explorer  # catalogue-driven: correct score is not filtered out
    assert "disabled=" not in explorer  # zero-count groups/markets remain selectable
    assert "Exact markets include unpriced qualifying fixtures" in explorer
    assert "Refinement" not in explorer and "applyRefinement" not in explorer
    assert "No candidates above 58% for this selection." in read("web/lib/v3/markets.ts")
    shell = read("web/components/v3/V3Header.tsx")
    for label in ("Football Picks", "Daily", "Markets", "Tickets", "Performance"):
        assert label in shell
    assert "Football Picks V3" not in shell and "Preview" not in shell
    assert "Legacy v2" not in shell and "label: 'Report'" not in shell
    assert "SheetContent" in shell and "Open menu" in shell and "ThemeToggle" in shell


def test_private_preview_path_is_gitignored_and_preload_is_optional() -> None:
    ignored = read(".gitignore")
    assert "web/public/data/v3-preview-private.json" in ignored
    preload = read("web/scripts/fetch-prices.mjs")
    assert "join(cloneDir, 'v3')" in preload
    assert "V3_PREVIEW_OUT" in preload and "clean();" in preload
    assert "writeFileSync(V3_PREVIEW_OUT, JSON.stringify({ rounds: v3Previews }))" in preload
    # V3 previews are optional; no readiness error or provider request was added.
    assert "missingV3" not in preload and "fetch_events" not in preload


def test_performance_reads_existing_public_records_and_has_no_v3_cohort() -> None:
    source = read("web/app/v3/performance/page.tsx")
    for loader in (
        "readDailyBestRecord", "readForwardProposals", "readForwardValidation",
        "readPreregistration", "readRecord", "readDataHealth", "readBestBetsRecord", "readTypeBacktest",
    ):
        assert loader in source
    assert "readV3" not in source and "v3-preview-private" not in source
    assert "Preview selections are excluded" in source
    assert "no separate preview cohort" in source
    assert "Actual-price ROI" in source and "fair-odds accounting" in source
    assert "Snapshot identity unavailable" in source
    assert "additional actual-odds-band breakdowns are not published" in source
    assert "Retrospective example rounds were generated after their fixtures" in source
    assert "preview performance" in source


def test_no_v3_generated_public_prices_or_forward_record_writer() -> None:
    cli_source = read("pipeline/mozzart/cli.py")
    assert "prices_dir / \"v3\"" in cli_source
    assert "no extra requests" in cli_source
    performance = read("web/app/v3/performance/page.tsx")
    assert "write" not in performance.lower()
    public_policy = read("pipeline/v3_recommendations.py")
    assert '"forward_record_changed": False' in public_policy
