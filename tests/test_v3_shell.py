"""V3 default route and single-shell contracts."""
from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def read(relative: str) -> str:
    return (ROOT / relative).read_text(encoding="utf-8")


def test_root_redirects_to_v3_without_changing_v3_routes() -> None:
    root = read("web/app/page.tsx")
    assert "redirect('/v3')" in root
    assert "VettedList" not in root and "readRoundIndex" not in root
    for route in (
        "web/app/v3/page.tsx", "web/app/v3/markets/page.tsx",
        "web/app/v3/tickets/page.tsx", "web/app/v3/performance/page.tsx",
    ):
        assert (ROOT / route).exists()


def test_v3_routes_use_one_pathname_aware_header() -> None:
    site_header = read("web/components/SiteHeader.tsx")
    v3_header = read("web/components/v3/V3Header.tsx")
    assert "pathname === '/v3' || pathname.startsWith('/v3/')" in site_header
    assert "<V3Header pathname={pathname} />" in site_header
    assert "pathname === '/login'" in site_header and "return null" in site_header
    for label in ("label: 'Daily'", "label: 'Markets'", "label: 'Tickets'", "label: 'Performance'"):
        assert label in v3_header
    for removed in ("Preview", "Legacy v2", "label: 'Report'"):
        assert removed not in v3_header
    assert v3_header.count("<ThemeToggle />") == 1
    assert v3_header.count("<SheetTrigger") == 1
    assert v3_header.count('aria-label="Open V3 menu"') == 1
    assert 'action="/api/logout/"' in v3_header
    layout = read("web/app/v3/layout.tsx")
    assert "return children" in layout
    assert "V3Shell" not in layout
    assert not (ROOT / "web/components/v3/V3Shell.tsx").exists()


def test_login_has_no_app_header_and_legacy_links_remain_in_footer() -> None:
    footer = read("web/components/SiteFooter.tsx")
    assert "pathname === '/login'" in footer and "return null" in footer
    for href in ("/explore", "/rounds", "/leagues", "/record", "/tickets", "/report", "/how-it-works"):
        assert f"href: '{href}'" in footer


def test_daily_preview_scaffolding_is_reduced_without_changing_mechanics() -> None:
    daily = read("web/components/v3/V3Daily.tsx")
    assert "Daily recommendations" in daily
    assert "How recommendations work" in daily
    assert "V3 preview selections are not included in the forward record yet." in daily
    assert "V3 preview — not part of the forward performance record" not in daily
    for control in ('aria-label="Round"', 'aria-label="League"', 'aria-label="Actual odds band"', ">Reset<"):
        assert control in daily
    assert "selectDaily(" in daily and "visibleDailyRows(" in daily
