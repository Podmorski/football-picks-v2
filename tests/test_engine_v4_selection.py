"""Focus v4 ranking, fixture uniqueness and selection caps."""
from pipeline.engine import focus

M = "RESULT:1"
N = "RESULT:X"


def make_row(home, market=M, away="Away", division="E0", p=0.5):
    return {"d": division, "h": home, "a": away, "m": market, "p": p}


def test_ranked_includes_all_candidates_and_fixture_cap():
    seed = {"cutoff": "2026-11-15", "types": {M: [60, 13], N: [60, 6.5]}, "type_league": {}}
    state = focus.build_state("2026-12-19", [], seed)
    rows = [make_row("A", N), make_row("A", M), make_row("B", N)]
    chosen = focus.select_focus({"rows": rows}, None, state, set())
    assert [p["m"] for p in chosen["picks"]] == [M, N]
    assert chosen["skip_counts"]["fixture cap"] == 1
    assert len(chosen["focus"]["ranked"]["rows"]) == 3
    assert chosen["focus"]["ranked"]["fields"] == ["d", "h", "a", "m", "p", "score"]


def test_twenty_cap_no_league_or_family_caps_and_deterministic_ties():
    seed = {"cutoff": "2026-11-15", "types": {M: [60, 13], N: [60, 13]}, "type_league": {}}
    state = focus.build_state("2026-12-19", [], seed)
    rows = [make_row(f"H{i:02}") for i in range(25)]
    rows += [make_row("H00", N), make_row("H00", M, away="Z")]
    forward = focus.select_focus({"rows": rows}, None, state, set())
    reverse = focus.select_focus({"rows": list(reversed(rows))}, None, state, set())
    assert forward == reverse
    assert len(forward["picks"]) == 20
    assert [p["h"] for p in forward["picks"]] == ["H00", "H00"] + [f"H{i:02}" for i in range(1, 19)]
    assert forward["skip_counts"] == {"fixture cap": 1, "total cap": 6}
    assert len(forward["focus"]["ranked"]["rows"]) == 27
