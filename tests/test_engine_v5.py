"""V5 Focus, nested tickets, stake splits and immutable settlement."""
import json
from datetime import datetime, timezone
from math import prod

import pytest

from pipeline import ranking
from pipeline.engine import config, focus, run as engine_run, selection

DATE = "2026-12-22"
MARKETS = ("RESULT:1", "GOAL_RANGE_FT:3+", "BTTS:GG")
EXCLUDED = "DOUBLE_CHANCE:X2"


def row(index, market="RESULT:1", p=0.5):
    return {
        "d": "E0", "h": f"Home{index}", "a": f"Away{index}", "k": "12:00",
        "m": market, "p": p, "pc": 0.7, "pl": p, "pp": p,
        "lr": p / 1.2, "ln": 300, "hr": p, "hn": 20, "ar": p, "an": 20,
        "c": "Medium", "s": 0.1, "st": "pending", "ht": None, "ft": None,
    }


def seed():
    return {"cutoff": "2026-11-15", "types": {
        MARKETS[0]: [100, 30.0], MARKETS[1]: [100, 6.0],
        MARKETS[2]: [100, 3.0], EXCLUDED: [100, 30.0],
    }, "type_league": {}}


def setup_round(tmp_path, monkeypatch, count=9, round_date=DATE):
    monkeypatch.setattr(focus, "load_seed", lambda *args: seed())
    picks_dir, form_dir, engine_dir = tmp_path / "picks", tmp_path / "form", tmp_path / "engine"
    picks_dir.mkdir()
    rows = [row(i, MARKETS[i % 3], (0.48, 0.50, 0.52)[i % 3]) for i in range(count)]
    rows.append(row("excluded", EXCLUDED))
    document = {"date": round_date, "label": round_date, "weekday": "Tuesday", "kind": "round", "rows": rows}
    path = picks_dir / f"{round_date}.json"
    path.write_text(json.dumps(ranking.encode(document), sort_keys=True) + "\n", encoding="utf-8")
    return picks_dir, form_dir, engine_dir, document


def run_once(paths, round_date=DATE, hour=10):
    return engine_run.run_engine(
        picks_dir=paths[0], form_dir=paths[1], engine_dir=paths[2], today=round_date,
        now=datetime.fromisoformat(f"{round_date}T{hour:02}:00:00+00:00"),
    )


def frozen(paths, round_date=DATE):
    path = paths[2] / "rounds" / f"{round_date}.json"
    return json.loads(path.read_text(encoding="utf-8"))


def identity(pick):
    return tuple(pick[k] for k in ("d", "h", "a", "m"))


def test_v5_freeze_nested_stakes_and_settlement(tmp_path, monkeypatch):
    paths = setup_round(tmp_path, monkeypatch)
    result = run_once(paths)
    path = paths[2] / "rounds" / f"{DATE}.json"
    before = path.read_bytes()
    decision = json.loads(before)
    assert decision["engine"] == "engine-v5" and decision["rules"] == "v5"
    assert result["ledger"]["engine"] == result["index"]["engine"] == "engine-v5"
    assert decision["focus"]["version"] == "focus-v2"
    assert (decision["focus"]["fair_min"], decision["focus"]["fair_max"], decision["focus"]["learn_fair_min"], decision["focus"]["allowed_count"]) == (1.8, 6.9, 1.8, 116)
    assert EXCLUDED not in {p["m"] for p in decision["picks"]}
    assert len(decision["picks"]) == 9
    assert decision["singles"] == [] and decision["bank_before"]["stake_pool"] == 10
    ordered = sorted(decision["picks"], key=lambda p: (-p["learned_pc"], -p["p"], identity(p)))
    assert [t["type"] for t in decision["tickets"]] == ["Double", "Treble", "5-fold"]
    for ticket, size, stake in zip(decision["tickets"], (2, 3, 5), (5, 3, 2)):
        assert ticket["status"] == "available" and ticket["stake"] == stake
        assert [identity(p) for p in ticket["legs"]] == [identity(p) for p in ordered[:size]]
        assert ticket["combined_chance"] == round(prod(p["p"] for p in ordered[:size]), 6)
        assert ticket["price"] == ticket["min_price"] == round(prod(round(1 / p["p"], 6) for p in ordered[:size]), 6)
    for pick in decision["picks"]:
        n, residual = seed()["types"][pick["m"]]
        assert pick["learned_pc"] == pytest.approx(pick["p"] + min(0.05, focus.score_key(n, residual)))
    for source in paths[3]["rows"]:
        source.update(st="landed", ht="1-0", ft="2-1")
    (paths[0] / f"{DATE}.json").write_text(json.dumps(ranking.encode(paths[3]), sort_keys=True) + "\n", encoding="utf-8")
    result = run_once(paths, hour=16)
    assert path.read_bytes() == before
    expected = round(sum(t["stake"] * t["price"] for t in decision["tickets"]), 2)
    for ticket in decision["tickets"]:
        outcome = result["ledger"]["rounds"][0]["tickets"][ticket["type"]]
        assert outcome["return"] == pytest.approx(ticket["stake"] * ticket["price"], abs=0.00001)
    assert result["ledger"]["bank"]["bankroll"] == pytest.approx(1000 + expected - 10)
    assert result["ledger"]["rounds"][0]["picks"]["singles_return"] == pytest.approx(sum(p["min_price"] for p in decision["picks"]))
    assert result["learning"]["check_audit"]["cumulative"]["picked"]["n"] == 9


def test_short_pool_leaves_fivefold_share_unbet(tmp_path, monkeypatch):
    paths = setup_round(tmp_path, monkeypatch, count=4)
    run_once(paths)
    decision = frozen(paths)
    assert decision["tickets"][-1] == {"type": "5-fold", "status": "unavailable", "reason": "only 4 pick(s), needs 5", "stake": 0.0}
    assert decision["stakes"] == {"Double": 5.0, "Treble": 3.0, "5-fold": 0.0}
    assert decision["staked"] == 8.0


@pytest.mark.parametrize("fair,expected", [(1.79, False), (1.80, True), (6.90, True), (6.91, False)])
def test_v5_selection_and_learning_boundaries(fair, expected):
    allowed = focus.load_allowed()
    state = focus.build_state(DATE, [{"date": "2026-12-21", "kind": "round", "rows": [
        {**row(1, p=1 / fair), "st": "landed"}, {**row(2, EXCLUDED, p=1 / fair), "st": "landed"},
    ]}], seed(), allowed=allowed, fair_min=1.8, fair_max=6.9)
    assert state["types"]["RESULT:1"][0] == 100 + expected
    assert state["types"][EXCLUDED][0] == 100
    chosen = focus.select_focus({"rows": [row(1, p=1 / fair), row(2, EXCLUDED, p=1 / fair)]}, None, state,
                                 allowed=allowed, fair_min=1.8, fair_max=6.9, learn_fair_min=1.8,
                                 version=config.FOCUS_V5_VERSION, learned=True)
    assert bool(chosen["picks"]) is expected
    assert EXCLUDED not in {p["m"] for p in chosen["picks"]}


def test_v5_audit_whitelist_and_band(tmp_path):
    document = {"date": DATE, "rows": [
        {**row(1, p=1 / 6.9), "st": "landed"},
        {**row(2, p=1 / 6.91), "st": "landed"},
        {**row(3, EXCLUDED), "st": "landed"},
    ]}
    audit = engine_run.build_check_audit({DATE: {"engine": "engine-v5", "picks": []}}, {DATE: document},
                                         {DATE: "settled"}, tmp_path, selection.market_pool())
    assert audit["cumulative"]["failed_fair_band"]["n"] == 1
    assert sum(group["n"] for group in audit["cumulative"].values()) >= 2
    assert audit["rounds"][0]["date"] == DATE
    picked_audit = engine_run.build_check_audit(
        {DATE: {"engine": "engine-v5", "picks": document["rows"]}}, {DATE: document},
        {DATE: "settled"}, tmp_path, selection.market_pool(),
    )
    assert picked_audit["cumulative"]["picked"]["n"] == 2


def test_december_19_is_v5(tmp_path, monkeypatch):
    day = "2026-12-19"
    paths = setup_round(tmp_path, monkeypatch, round_date=day)
    run_once(paths, day)
    decision = frozen(paths, day)
    assert decision["engine"] == "engine-v5" and decision["rules"] == "v5"
    assert [t["type"] for t in decision["tickets"]] == ["Double", "Treble", "5-fold"]
