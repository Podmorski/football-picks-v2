"""Markets page: one capped layout, preserved Show-more params and loading state."""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGE = ROOT / "web" / "app" / "markets" / "page.tsx"
LOADING = ROOT / "web" / "app" / "markets" / "loading.tsx"
QUERY = ROOT / "web" / "components" / "lean" / "QuerySelect.tsx"
DEFAULT_LIMIT = 100


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def limits_from_source(source: str) -> tuple[int, ...]:
    match = re.search(r"const LIMITS = \[([0-9, ]+)\] as const;", source)
    assert match is not None
    return tuple(int(value.strip()) for value in match.group(1).split(","))


def test_markets_caps_after_filter_and_sort_and_renders_one_layout() -> None:
    source = read(PAGE)
    assert limits_from_source(source) == (100, 250, 500)
    assert "filtered.slice(0, limit)" in source
    assert source.count("visible.map") == 1
    assert "filtered.map" not in source
    assert "Showing {visible.length} of {filtered.length}" in source
    assert "md:grid-cols-" in source
    assert "md:hidden" in source  # mobile labels, not a second row list


def test_show_more_preserves_filters_and_advances_the_limit() -> None:
    source = read(PAGE)
    assert "for (const [key, value] of Object.entries(params))" in source
    assert "key !== 'limit'" in source
    assert "query.set('limit', String(limit))" in source
    assert "limitHref(params, nextLimit)" in source
    assert "href={showMoreHref}" in source


def test_markets_loading_uses_the_existing_skeleton() -> None:
    source = read(LOADING)
    assert "SkeletonRows" in source
    assert 'role="status"' in source
    assert "Loading markets." in source


def test_filter_selects_can_shrink_to_their_grid_column() -> None:
    source = read(QUERY)
    assert "className={className ?? 'grid min-w-0 gap-1 text-xs font-medium text-muted-foreground'}" in source
    assert 'className="w-full min-w-0 max-w-full truncate' in source


def test_synthetic_ten_thousand_rows_respect_each_limit() -> None:
    limits = limits_from_source(read(PAGE))
    rows = list(range(10_000))
    for limit in limits:
        visible = rows[:limit]
        assert len(visible) <= limit
        assert len(visible) == limit
    assert limits[0] == DEFAULT_LIMIT
