"""Integration coverage for v4 freezes, settlement and audit."""
import json
from datetime import datetime, timezone

import pytest

from pipeline import ranking
from pipeline.engine import focus, run as engine_run, selection


DATE = "2026-12-19"
LEAGUES = ("E0", "E1", "E2", "E3", "EC", "SC0", "SC1", "SC2", "SC3")
MARKETS = ("RESULT:1", "GOAL_RANGE_FT:3+", "BTTS:GG")


def setup_round(tmp_path, round_date=DATE):
    picks_dir, form_dir, engine_dir = tmp_path / "picks", tmp_path / "form", tmp_path / "engine"
    picks_dir.mkdir()
    rows = []
    for index, league in enumerate(LEAGUES):
        p = (0.52, 0.50, 0.49)[index % 3]
        rows.append({
            "d": league, "h": f"Home{index}", "a": f"Away{index}", "k": "12:00",
            "m": MARKETS[index % 3], "p": p, "pc": 0.7, "pl": p, "pp": p,
            "lr": p / 1.2, "ln": 300, "hr": p, "hn": 20, "ar": p, "an": 20,
            "c": "Medium", "s": 0.1, "st": "pending", "ht": None, "ft": None,
        })
    document = {"date": round_date, "label": round_date, "weekday": "Saturday", "kind": "round", "rows": rows}
    path = picks_dir / f"{round_date}.json"
    path.write_text(json.dumps(ranking.encode(document), sort_keys=True) + "\n", encoding="utf-8")
    return picks_dir, form_dir, engine_dir, document


def run_once(paths, round_date, hour=10):
    return engine_run.run_engine(
        picks_dir=paths[0], form_dir=paths[1], engine_dir=paths[2], today=round_date,
        now=datetime.fromisoformat(f"{round_date}T{hour:02}:00:00+00:00"),
    )


def test_v4_freeze_and_settle_at_take_price(tmp_path, monkeypatch):
    monkeypatch.setattr(engine_run, "V5_FROM", "2099-01-01")
    monkeypatch.setattr(focus, "load_seed", lambda: {
        "cutoff": "2026-11-15", "types": {market: [100, 10.0] for market in MARKETS}, "type_league": {},
    })
    paths = setup_round(tmp_path)
    run_once(paths, DATE)
    decision_path = paths[2] / "rounds" / f"{DATE}.json"
    frozen_bytes = decision_path.read_bytes()
    payload = json.loads(frozen_bytes)
    assert payload["engine"] == "engine-v4"
    assert payload["rules"] == "v4"
    assert len(payload["picks"]) == 9
    assert payload["focus"]["version"] == "focus-v1"
    assert len(payload["focus"]["ranked"]["rows"]) == 9
    assert all(1.80 <= pick["fair"] <= 2.90 for pick in payload["picks"])
    assert all(pick["min_price"] == round(1 / pick["pc"], 6) for pick in payload["picks"])
    assert payload["singles"] == [] and payload["singles_staked"] == 0.0
    assert payload["bank_before"]["stake_fraction"] == 0.01
    assert payload["bank_before"]["stake_pool"] == 10.0
    assert payload["bank_before"]["singles_budget"] == 0.0
    assert payload["bank_before"]["tickets_budget"] == 10.0
    assert [ticket["type"] for ticket in payload["tickets"]] == ["Double", "Treble"]
    windows = {"Double": (3.0, 4.5, 6.0), "Treble": (5.0, 12.0, 4.0)}
    used = set()
    for ticket in payload["tickets"]:
        assert ticket["status"] == "available"
        low, high, stake = windows[ticket["type"]]
        assert low <= ticket["price"] <= high
        assert ticket["stake"] == stake
        legs = {(leg["d"], leg["h"], leg["a"], leg["m"]) for leg in ticket["legs"]}
        assert not used.intersection(legs)
        used.update(legs)

    document = paths[3]
    for row in document["rows"]:
        row.update(st="landed", ht="1-0", ft="2-1")
    (paths[0] / f"{DATE}.json").write_text(
        json.dumps(ranking.encode(document), sort_keys=True) + "\n", encoding="utf-8",
    )
    result = run_once(paths, DATE, hour=16)
    assert decision_path.read_bytes() == frozen_bytes
    expected_return = sum(round(ticket["stake"] * ticket["price"], 2) for ticket in payload["tickets"])
    assert result["ledger"]["bank"]["bankroll"] == pytest.approx(1000 + expected_return - 10)
    record = result["ledger"]["rounds"][0]
    assert record["stake_fraction"] == 0.01
    assert record["picks"]["singles_return"] == pytest.approx(sum(p["min_price"] for p in payload["picks"]))
    assert result["learning"]["check_audit"]["cumulative"]["picked"]["n"] == len(payload["picks"])


def test_v4_audit_uses_full_pool_and_focus_fair_band(tmp_path):
    paths = setup_round(tmp_path)
    document = paths[3]
    source = document["rows"][0]
    document["rows"] = [
        {**source, "st": "landed"},
        {**source, "h": "outside", "p": 0.6, "st": "landed"},
        {**source, "h": "excluded", "m": "RESULT_AND_GOALS:1&2+", "st": "landed"},
    ]
    audit = engine_run.build_check_audit(
        {DATE: {"engine": "engine-v4", "picks": []}}, {DATE: document},
        {DATE: "settled"}, paths[1], selection.market_pool(),
    )
    groups = audit["cumulative"]
    assert groups["passed_not_picked"]["n"] == 2
    assert groups["passed_not_picked"]["mean_pc"] == 0.52
    assert groups["failed_fair_band"]["n"] == 1


def test_pre_v4_round_remains_v3(tmp_path):
    round_date = "2026-12-13"
    paths = setup_round(tmp_path, round_date)
    run_once(paths, round_date)
    payload = json.loads((paths[2] / "rounds" / f"{round_date}.json").read_text(encoding="utf-8"))
    assert payload["engine"] == "engine-v3"
    assert "rules" not in payload
    assert payload["learning"]["version"] == "engine-learning-v3-seeded"


def test_ranked_results_only_update_status_without_changing_frozen_decision(tmp_path, monkeypatch):
    monkeypatch.setattr(engine_run, "V5_FROM", "2099-01-01")
    monkeypatch.setattr(focus, "load_seed", lambda: {
        "cutoff": "2026-11-15", "types": {market: [100, 10.0] for market in MARKETS}, "type_league": {},
    })
    paths = setup_round(tmp_path)
    document = paths[3]
    document["rows"].append({**document["rows"][0], "h": "Excluded", "p": 0.9})
    source_path = paths[0] / f"{DATE}.json"
    source_path.write_text(json.dumps(ranking.encode(document), sort_keys=True) + "\n", encoding="utf-8")
    run_once(paths, DATE)
    decision_path = paths[2] / "rounds" / f"{DATE}.json"
    frozen = decision_path.read_bytes()
    decision = json.loads(frozen)
    ranked = decision["focus"]["ranked"]
    indexes = [ranked["fields"].index(field) for field in ("d", "h", "a", "m")]
    keys = {tuple(row[index] for index in indexes) for row in ranked["rows"]}
    result_path = paths[2] / "results" / f"{DATE}.json"
    payload = json.loads(result_path.read_text(encoding="utf-8"))
    assert payload["date"] == DATE
    assert payload["fields"] == ["d", "h", "a", "m", "k", "lr", "st", "ht", "ft"]
    assert [tuple(row[:4]) for row in payload["rows"]] == sorted(keys)
    assert all(row[1] != "Excluded" for row in payload["rows"])
    assert all(row[4] == "12:00" and row[5] is not None and row[6] == "pending" for row in payload["rows"])
    assert b'\n ' not in result_path.read_bytes()

    document["rows"][0].update(st="landed", ht="1-0", ft="2-1")
    source_path.write_text(json.dumps(ranking.encode(document), sort_keys=True) + "\n", encoding="utf-8")
    engine_run.run_engine(picks_dir=paths[0], form_dir=paths[1], engine_dir=paths[2],
                          today="2026-12-22", now=datetime(2026, 12, 22, tzinfo=timezone.utc))
    updated = json.loads(result_path.read_text(encoding="utf-8"))
    first = next(row for row in updated["rows"] if row[1] == "Home0")
    assert first[6:] == ["landed", "1-0", "2-1"]
    assert any(row[6] == "void" for row in updated["rows"])
    assert decision_path.read_bytes() == frozen
    result_bytes = result_path.read_bytes()
    engine_run.run_engine(picks_dir=paths[0], form_dir=paths[1], engine_dir=paths[2],
                          today="2026-12-22", now=datetime(2026, 12, 22, tzinfo=timezone.utc))
    assert result_path.read_bytes() == result_bytes
    assert decision_path.read_bytes() == frozen
