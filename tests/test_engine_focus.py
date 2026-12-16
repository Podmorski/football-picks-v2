"""Focus state and selection contract."""
import copy

import pytest

from pipeline.engine import focus, selection

M = "RESULT:1"
HT = "HALF_DC:I1X"


def row(home="A", market=M, p=0.5, division="E0", away="B", **extra):
    return {"d": division, "h": home, "a": away, "m": market, "p": p, **extra}


def state(types=None, leagues=None):
    seed = {"cutoff": "2026-11-15", "types": types or {M: [60, 13.0]}, "type_league": leagues or {}}
    return focus.build_state("2026-12-19", [], seed)


def choose(rows, book=None, ht=None, sidecar=None):
    return focus.select_focus({"rows": rows}, sidecar, book or state(), ht)


def test_score_and_qualifying_types():
    assert focus.score_key(60, 13) == pytest.approx(0.05)
    book = state({M: [60, 13], "RESULT:X": [59, 30], "RESULT:2": [60, 0], "BTTS:GG": [60, -1]},
                 {f"{M}|E0": [50, 5]})
    result = choose([row(), row("C", "RESULT:X"), row("D", "RESULT:2"), row("E", "BTTS:GG")], book)
    assert [p["m"] for p in result["picks"]] == [M]
    pick = result["picks"][0]
    assert pick["strength"] == pytest.approx(0.07)
    assert pick["focus"] == {"score": 0.07, "type_n": 60, "type_diff": 0.2167,
                             "league_n": 50, "league_diff": 0.1}
    assert result["rejections"]["type_record"] == 3
    assert not pick["passing"]  # display checks do not gate Focus
    assert result["focus"]["types"] == [{"m": M, "plain": pick["plain"], "n": 60, "diff": 0.2167, "score": 0.05}]


@pytest.mark.parametrize("fair,allowed", [(1.79, False), (1.8, True), (2.9, True), (2.91, False)])
def test_candidate_fair_band(fair, allowed):
    result = choose([row(p=1 / fair)])
    assert bool(result["picks"]) is allowed
    assert result["rejections"]["fair_band"] == (not allowed)


def test_needs_ht_and_invalid_probabilities():
    book = state({M: [60, 13], HT: [60, 13]})
    rows = [row(market=HT), row("C", p=None), row("D", p=1)]
    assert choose(rows, book)["skipped_ht"] == 1
    assert choose(rows, book)["skipped_invalid_pc"] == 2
    sidecar = {"fixtures": [{"d": "E0", "h": "A", "a": "B", "home": {"windows": {"overall12": {"ht": {"n": 1}}}}}]}
    assert selection.ht_divisions_from_form(sidecar) == {"E0"}
    assert len(choose(rows, book, sidecar=sidecar)["picks"]) == 1


def test_state_cutoffs_filters_and_learning_band():
    seed = {"cutoff": "2026-11-15", "types": {M: [60, 13]}, "type_league": {}}
    original = copy.deepcopy(seed)
    def doc(date, rows, kind="round"):
        return {"date": date, "kind": kind, "rows": rows}
    valid = [row(p=1 / fair, st="landed") for fair in (1.5, 2.9)]
    invalid = [row(p=1 / fair, st="lost") for fair in (1.49, 2.91)] + [
        row(st="pending"), row(st="void"), row(st="landed", division="XX"),
        row(st="lost", market="unknown"), row(st="landed", p=None),
    ]
    docs = [doc("2026-11-15", valid), doc("2026-11-16", valid + invalid),
            doc("2026-12-19", valid), doc("2026-12-20", valid), doc("2026-11-17", valid, "other")]
    result = focus.build_state("2026-12-19", docs, seed)
    assert seed == original
    assert result["types"][M][0] == 62
    assert result["types"][M][1] == pytest.approx(13 + 1 - 1 / 1.5 + 1 - 1 / 2.9)
    assert result["type_league"][f"{M}|E0"][0] == 2
    assert result["history_rows"] == 62


def test_seed_loads_both_maps():
    seed = focus.load_seed()
    assert seed["version"] == "focus-seed-v1"
    assert seed["cutoff"] == "2026-11-15"
    assert seed["rounds"] == 231
    assert seed["types"] and seed["type_league"]
