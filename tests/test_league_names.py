"""League names: generated registry, reader and disabled select options."""
from __future__ import annotations

import json
from pathlib import Path

from pipeline.config import load_divisions

ROOT = Path(__file__).resolve().parents[1]
LEAGUES = ROOT / "web" / "public" / "data" / "leagues.json"
QUERY = ROOT / "web" / "components" / "lean" / "QuerySelect.tsx"
MARKETS = ROOT / "web" / "app" / "markets" / "page.tsx"
ENGINE_TS = ROOT / "web" / "lib" / "engine.ts"
RUN_MODEL = ROOT / "pipeline" / "run_model.py"


def test_generated_leagues_match_yaml_divisions_in_order() -> None:
    expected = [
        {"code": league.code, "name": league.name, "country": league.country, "tier": league.tier}
        for league in load_divisions()
    ]
    payload = json.loads(LEAGUES.read_text(encoding="utf-8"))
    assert len(payload["leagues"]) == 22
    assert payload["leagues"] == expected


def test_run_model_writes_the_league_registry() -> None:
    source = RUN_MODEL.read_text(encoding="utf-8")
    assert '"leagues.json"' in source
    assert "for league in load_divisions()" in source
    assert "stats_only" not in source


def test_markets_select_shows_every_league_with_disabled_options() -> None:
    source = MARKETS.read_text(encoding="utf-8")
    assert "readLeagues()" in source
    assert "leagueLabel(league.code, leagues)" in source
    assert "no matches" in source
    assert "disabled: !codesInRound.has(league.code)" in source
    assert "Statistics only" not in source
    assert "stats_only" not in source


def test_query_select_supports_disabled_options() -> None:
    source = QUERY.read_text(encoding="utf-8")
    assert "disabled?: boolean" in source
    assert "disabled={option.disabled}" in source
    assert "optgroup" not in source


def test_engine_reader_exposes_full_league_label() -> None:
    source = ENGINE_TS.read_text(encoding="utf-8")
    assert "export function readLeagues" in source
    assert "export function leagueLabel" in source
    assert "`${league.country} · ${league.name}`" in source
