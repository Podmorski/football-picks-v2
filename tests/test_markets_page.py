"""Markets page: frozen Focus ranking, filtered fixture cap and loading state."""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGE = ROOT / "web" / "app" / "markets" / "page.tsx"
LOADING = ROOT / "web" / "app" / "markets" / "loading.tsx"
QUERY = ROOT / "web" / "components" / "lean" / "QuerySelect.tsx"


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_markets_caps_after_filter_and_first_per_fixture() -> None:
    source = read(PAGE)
    assert re.search(r"const MAX_VISIBLE = 20;", source)
    assert "readFocusRanked(selected.decision)" in source
    assert "readRoundResults(selected.date)" in source
    assert "new Set(rows.map((row) => row.d))" in source
    assert "[row.d, row.h, row.a, row.m].join('|')" in source
    assert "const filtered = rows.filter" in source
    assert "const uniqueFixtures = filtered.filter" in source
    assert "[row.d, row.h, row.a].join('|')" in source
    assert "if (seenFixtures.has(fixture)) return false" in source
    assert "seenFixtures.add(fixture)" in source
    assert "uniqueFixtures.slice(0, MAX_VISIBLE)" in source
    assert source.index("const filtered") < source.index("const uniqueFixtures") < source.index("const visible")
    assert "Best {visible.length} of {filtered.length} qualifying" in source
    assert "LIMITS" not in source
    assert "Show more" not in source
    assert 'param="min"' not in source


def test_filters_preserved_and_one_row_layout() -> None:
    source = read(PAGE)
    for param in ("round", "league", "group", "market"):
        assert f'param="{param}"' in source
    assert "resetParams={['market']}" in source
    assert "row.d !== league" in source
    assert "meta?.group !== group" in source
    assert "row.m !== market" in source
    assert source.count("visible.map") == 1
    assert "filtered.map" not in source
    assert "md:grid-cols-" in source
    assert "md:hidden" in source
    assert "(1 / row.p).toFixed(2)" in source
    assert "typeById.get(row.m)" in source
    assert "Type record" in source


def test_focus_empty_states() -> None:
    source = read(PAGE)
    assert "!selected.decision.focus" in source
    assert "The ranked list starts with the 19 Dec round. Pick a newer round." in source
    assert "No bet in this selection passed the checks." in source


def test_markets_loading_uses_the_existing_skeleton() -> None:
    source = read(LOADING)
    assert "SkeletonRows" in source
    assert 'role="status"' in source
    assert "Loading markets." in source


def test_filter_selects_can_shrink_to_their_grid_column() -> None:
    source = read(QUERY)
    assert "className={className ?? 'grid min-w-0 gap-1 text-xs font-medium text-muted-foreground'}" in source
    assert 'className="w-full min-w-0 max-w-full truncate' in source


def test_round_results_decoder_reads_compact_sidecars() -> None:
    source = read(ROOT / "web" / "lib" / "engine.ts")
    assert "export function readRoundResults" in source
    assert "`engine/results/${date}.json`" in source
    assert "raw.fields.forEach" in source
    assert "readRoundRows" not in source
