"""Synthetic tests for engine freezing, postponed settlement, ledger and learning."""
from __future__ import annotations

import json
from datetime import date, datetime, timezone
from pathlib import Path

import pytest

from pipeline import ranking
from pipeline.engine import run as engine_run
from pipeline.engine import selection


DATE = "2026-11-28"
NEXT_DATE = "2026-11-29"
MARKET = "GOAL_RANGE_FT:2+"
PCS = (0.60, 0.55, 0.55, 0.50, 0.50, 0.50)
MAIN_CODES = ("E0", "E1", "E2", "E3", "EC", "SC0")


def side(gf6=1.5, ga6=1.5, gf12=1.5, ga12=1.5, n6=6, n12=12, under25=0):
    return {
        "windows": {
            "overall6": {"n": n6, "gf_pm": gf6, "ga_pm": ga6},
            "overall12": {"n": n12, "gf_pm": gf12, "ga_pm": ga12, "ht": {"n": n12}},
        },
        "streaks": {"overall": {"under25": under25}},
    }


def fixture(d, h, a):
    return {"d": d, "h": h, "a": a, "k": "12:00", "home": side(), "away": side(), "h2h": {}}


def make_row(d, h, a, kickoff="12:00", status="pending", pc=0.5):
    return {
        "d": d, "h": h, "a": a, "k": kickoff, "m": MARKET,
        "p": pc, "pc": pc, "pl": pc, "pp": pc,
        "lr": pc / 1.2, "ln": 300, "hr": pc, "hn": 20, "ar": pc, "an": 20,
        "c": "Medium", "s": 0.1, "st": status, "ht": None, "ft": None,
    }


def write_round(picks_dir: Path, round_date: str, fixtures, status="pending", kickoff="12:00"):
    rows = [
        make_row(league, home, away, kickoff=kickoff, status=status, pc=PCS[index])
        for index, (league, home, away) in enumerate(fixtures)
    ]
    document = {
        "date": round_date, "label": round_date, "weekday": "Saturday",
        "kind": "round", "rows": rows,
    }
    picks_dir.mkdir(parents=True, exist_ok=True)
    (picks_dir / f"{round_date}.json").write_text(
        json.dumps(ranking.encode(document), sort_keys=True) + "\n", encoding="utf-8",
    )


def write_sidecar(form_dir: Path, round_date: str, fixtures):
    form_dir.mkdir(parents=True, exist_ok=True)
    payload = {"fixtures": [fixture(league, home, away) for league, home, away in fixtures]}
    (form_dir / f"{round_date}.json").write_text(
        json.dumps(payload, sort_keys=True) + "\n", encoding="utf-8",
    )


def setup_rounds(tmp_path, dates=(DATE,), status="pending"):
    picks_dir = tmp_path / "picks"
    form_dir = tmp_path / "form"
    engine_dir = tmp_path / "engine"
    fixtures = [(MAIN_CODES[index], f"Home{index}", f"Away{index}") for index in range(6)]
    for round_date in dates:
        write_round(picks_dir, round_date, fixtures, status=status)
        write_sidecar(form_dir, round_date, fixtures)
    return picks_dir, form_dir, engine_dir


def fake_provenance(round_date, path):
    return {"file": str(path), "first_commit": "synthetic", "ok": True}


def run_once(picks_dir, form_dir, engine_dir, **kwargs):
    return engine_run.run_engine(
        picks_dir=picks_dir, form_dir=form_dir, engine_dir=engine_dir,
        provenance_checker=fake_provenance, **kwargs,
    )


def decision(engine_dir, round_date):
    return json.loads((engine_dir / "rounds" / f"{round_date}.json").read_text(encoding="utf-8"))


def test_kickoff_hh_mm_is_europe_london():
    winter = {"date": "2026-12-05", "fixture_list": [{"k": "12:00"}]}
    summer = {"date": "2026-08-01", "fixture_list": [{"k": "12:00"}]}
    assert engine_run.earliest_kickoff(winter) == datetime(
        2026, 12, 5, 12, 0, tzinfo=timezone.utc,
    )
    assert engine_run.earliest_kickoff(summer) == datetime(
        2026, 8, 1, 11, 0, tzinfo=timezone.utc,
    )
    assert engine_run.freeze_deadline(winter) == datetime(
        2026, 12, 5, 11, 0, tzinfo=timezone.utc,
    )
    assert engine_run.freeze_deadline(summer) == datetime(
        2026, 8, 1, 10, 0, tzinfo=timezone.utc,
    )


def test_postponed_rule_day_one_and_day_three():
    rows = [
        {"d": "E0", "h": "A", "a": "X", "m": MARKET, "st": "pending"},
        {"d": "E0", "h": "B", "a": "Y", "m": MARKET, "st": "landed"},
    ]
    document = {"date": DATE, "rows": rows}
    key_a = ("E0", "A", "X", MARKET)
    assert engine_run.effective_statuses(document, date(2026, 11, 28))[key_a] == "pending"
    assert engine_run.effective_statuses(document, date(2026, 11, 29))[key_a] == "void"

    other_division = [
        {"d": "E0", "h": "A", "a": "X", "m": MARKET, "st": "pending"},
        {"d": "D1", "h": "B", "a": "Y", "m": MARKET, "st": "landed"},
    ]
    document = {"date": DATE, "rows": other_division}
    assert engine_run.effective_statuses(document, date(2026, 11, 29))[key_a] == "pending"

    only_pending = [{"d": "E0", "h": "A", "a": "X", "m": MARKET, "st": "pending"}]
    document = {"date": DATE, "rows": only_pending}
    assert engine_run.effective_statuses(document, date(2026, 11, 30))[key_a] == "pending"
    assert engine_run.effective_statuses(document, date(2026, 12, 1))[key_a] == "void"


def test_missing_leg_status_becomes_postponed_after_day_three():
    document = {"date": DATE, "rows": []}
    key = ("E0", "A", "X", MARKET)
    assert engine_run.effective_statuses(document, date(2026, 11, 28), [key])[key] == "pending"
    assert engine_run.effective_statuses(document, date(2026, 12, 1), [key])[key] == "void"


def test_no_live_freeze_after_kickoff_minus_sixty(tmp_path):
    picks_dir, form_dir, engine_dir = setup_rounds(tmp_path)
    run_once(
        picks_dir, form_dir, engine_dir, today="2026-11-28",
        now=datetime(2026, 11, 28, 11, 0, tzinfo=timezone.utc),
    )
    assert not (engine_dir / "rounds" / f"{DATE}.json").exists()
    assert json.loads((engine_dir / "index.json").read_text())['rounds'][0]['state'] == "missed"

    run_once(
        picks_dir, form_dir, engine_dir, today="2026-11-28",
        now=datetime(2026, 11, 28, 10, 59, tzinfo=timezone.utc),
    )
    assert (engine_dir / "rounds" / f"{DATE}.json").exists()
    frozen = decision(engine_dir, DATE)
    assert frozen["label"] == "live"
    assert len(frozen["picks"]) == 6
    assert len(frozen["tickets"]) == 3
    assert frozen["learning"]["version"] == "engine-learning-v2"
    assert frozen["singles_staked"] == pytest.approx(12.0)
    assert frozen["tickets_staked"] == pytest.approx(8.0)
    assert frozen["staked"] == pytest.approx(20.0)
    assert frozen["bank_before"]["bankroll"] == 1000.0


def test_decision_file_is_never_rewritten(tmp_path):
    picks_dir, form_dir, engine_dir = setup_rounds(tmp_path)
    run_once(
        picks_dir, form_dir, engine_dir, today="2026-11-28",
        now=datetime(2026, 11, 28, 10, 0, tzinfo=timezone.utc),
    )
    path = engine_dir / "rounds" / f"{DATE}.json"
    before = path.read_bytes()

    fixtures = [(MAIN_CODES[index], f"Home{index}", f"Away{index}") for index in range(6)]
    write_round(picks_dir, DATE, fixtures, status="landed")
    run_once(
        picks_dir, form_dir, engine_dir, today="2026-11-29",
        now=datetime(2026, 11, 28, 10, 0, tzinfo=timezone.utc),
    )
    assert path.read_bytes() == before
    ledger = json.loads((engine_dir / "ledger.json").read_text())
    assert ledger["rounds"][0]["picks"]["landed"] == 6
    assert ledger["bank"]["bankroll"] > 1000.0


def test_replay_is_refused_when_provenance_fails(tmp_path):
    picks_dir, form_dir, engine_dir = setup_rounds(tmp_path, dates=(DATE, NEXT_DATE))

    def failing(round_date, path):
        raise SystemExit("provenance failed")

    with pytest.raises(SystemExit):
        engine_run.run_engine(
            replay_dates=[DATE, NEXT_DATE], today="2026-12-02",
            now=datetime(2026, 12, 2, tzinfo=timezone.utc),
            picks_dir=picks_dir, form_dir=form_dir, engine_dir=engine_dir,
            provenance_checker=failing,
        )
    assert not (engine_dir / "rounds" / f"{DATE}.json").exists()

    with pytest.raises(SystemExit):
        engine_run.run_engine(
            replay_dates=["2026-11-24"], today="2026-12-02",
            now=datetime(2026, 12, 2, tzinfo=timezone.utc),
            picks_dir=picks_dir, form_dir=form_dir, engine_dir=engine_dir,
            provenance_checker=fake_provenance,
        )


def test_second_run_with_unchanged_inputs_changes_no_bytes(tmp_path):
    picks_dir, form_dir, engine_dir = setup_rounds(tmp_path, dates=(DATE, NEXT_DATE))
    kwargs = dict(
        today="2026-11-27", now=datetime(2026, 11, 27, 12, 0, tzinfo=timezone.utc),
    )
    run_once(picks_dir, form_dir, engine_dir, **kwargs)
    first = {
        path.relative_to(engine_dir).as_posix(): path.read_bytes()
        for path in sorted(engine_dir.rglob("*.json"))
    }
    run_once(picks_dir, form_dir, engine_dir, **kwargs)
    second = {
        path.relative_to(engine_dir).as_posix(): path.read_bytes()
        for path in sorted(engine_dir.rglob("*.json"))
    }
    assert first == second


def test_sunday_stake_reserves_saturday_exposure(tmp_path):
    picks_dir, form_dir, engine_dir = setup_rounds(tmp_path, dates=(DATE, NEXT_DATE))
    run_once(
        picks_dir, form_dir, engine_dir, today="2026-11-27",
        now=datetime(2026, 11, 27, 12, 0, tzinfo=timezone.utc),
    )
    saturday = decision(engine_dir, DATE)
    sunday = decision(engine_dir, NEXT_DATE)
    assert saturday["staked"] == 20.0
    assert sunday["bank_before"]["unresolved"] == saturday["staked"]
    assert sunday["bank_before"]["stake_pool"] == pytest.approx(19.6)
    assert sunday["staked"] == pytest.approx(19.6)
    ledger = json.loads((engine_dir / "ledger.json").read_text())
    assert ledger["bank"]["bankroll"] == 1000.0
    assert ledger["bank"]["unresolved"] == pytest.approx(39.6)


def test_replay_settles_ledger_index_and_learning(tmp_path):
    picks_dir, form_dir, engine_dir = setup_rounds(tmp_path, dates=(DATE, NEXT_DATE), status="landed")
    result = run_once(
        picks_dir, form_dir, engine_dir, replay_dates=[DATE, NEXT_DATE],
        today="2026-12-02", now=datetime(2026, 12, 2, tzinfo=timezone.utc),
    )
    ledger = result["ledger"]
    assert len(ledger["rounds"]) == 2
    assert all(round_["picks"]["landed"] == 6 for round_ in ledger["rounds"])
    assert all(round_["picks"]["expected"] == pytest.approx(3.2) for round_ in ledger["rounds"])
    assert all(round_["picks"]["singles_return"] > 6.0 for round_ in ledger["rounds"])
    assert ledger["bank"]["bankroll"] > 1000.0
    index = result["index"]
    assert [round_["state"] for round_ in index["rounds"]] == ["settled", "settled"]
    assert result["learning"]["next_target"] == "2026-11-30"
    assert result["learning"]["version"] == "engine-learning-v2"


def test_replayed_decisions_carry_provenance_and_label(tmp_path):
    picks_dir, form_dir, engine_dir = setup_rounds(tmp_path, dates=(DATE, NEXT_DATE), status="landed")
    run_once(
        picks_dir, form_dir, engine_dir, replay_dates=[DATE, NEXT_DATE],
        today="2026-12-02", now=datetime(2026, 12, 2, tzinfo=timezone.utc),
    )
    for round_date in (DATE, NEXT_DATE):
        payload = decision(engine_dir, round_date)
        assert payload["label"] == "replayed"
        assert payload["provenance"]["ok"] is True
        assert all("stake" in ticket for ticket in payload["tickets"])
    assert decision(engine_dir, DATE)["staked"] == pytest.approx(20.0)
    assert decision(engine_dir, NEXT_DATE)["staked"] > 20.0


def test_v1_decision_settles_without_rewriting_the_file(tmp_path):
    picks_dir, form_dir, engine_dir = setup_rounds(tmp_path, status="landed")
    payload = {
        "engine": "engine-v1",
        "date": DATE,
        "label": "replayed",
        "round_label": DATE,
        "picks": [],
        "tickets": [
            {"type": "Sure", "status": "available", "legs": [
                {"d": "E0", "h": "Home0", "a": "Away0", "m": MARKET, "est_price": 2.0},
            ], "stake": 10.0},
            {"type": "Medium", "status": "available", "legs": [
                {"d": "E1", "h": "Home1", "a": "Away1", "m": MARKET, "est_price": 2.0},
            ], "stake": 6.0},
        ],
        "staked": 16.0,
    }
    rounds_dir = engine_dir / "rounds"
    rounds_dir.mkdir(parents=True)
    path = rounds_dir / f"{DATE}.json"
    path.write_text(json.dumps(payload, sort_keys=True), encoding="utf-8")
    before = path.read_bytes()

    result = run_once(
        picks_dir, form_dir, engine_dir, today="2026-12-02",
        now=datetime(2026, 12, 2, tzinfo=timezone.utc),
    )
    assert path.read_bytes() == before
    record = result["ledger"]["rounds"][0]
    assert record["staked"] == 16.0
    assert "singles_staked" not in record
    assert result["ledger"]["bank"]["bankroll"] == pytest.approx(1016.0)


def test_check_audit_is_outcome_blind_and_deterministic(tmp_path):
    picks_dir, form_dir, engine_dir = setup_rounds(tmp_path, status="landed")
    document = engine_run.load_round_documents(picks_dir)[DATE]
    decisions = {DATE: {"picks": []}}
    first = engine_run.build_check_audit(
        decisions, {DATE: document}, {DATE: "settled"}, form_dir, selection.market_pool(),
    )
    second = engine_run.build_check_audit(
        decisions, {DATE: document}, {DATE: "settled"}, form_dir, selection.market_pool(),
    )
    assert first == second

    altered = json.loads(json.dumps(document))
    for row in altered["rows"]:
        row["st"] = "lost"
        row["ht"] = "1-0"
        row["ft"] = "2-1"
    changed = engine_run.build_check_audit(
        decisions, {DATE: altered}, {DATE: "settled"}, form_dir, selection.market_pool(),
    )
    for group, values in first["cumulative"].items():
        assert changed["cumulative"][group]["n"] == values["n"]
        assert changed["cumulative"][group]["mean_pc"] == values["mean_pc"]
    assert first["cumulative"]["passed_not_picked"]["landed_rate"] == 1.0
    assert changed["cumulative"]["passed_not_picked"]["landed_rate"] == 0.0


def write_custom_round(picks_dir, round_date, fixtures):
    """Write a round whose rows have p != pc to expose which field the engine uses."""
    rows = []
    for index, (league, home, away) in enumerate(fixtures):
        p = PCS[index]
        pc = round(p * 0.9, 4)
        rows.append({
            "d": league, "h": home, "a": away, "k": "12:00", "m": MARKET,
            "p": p, "pc": pc, "pl": pc, "pp": pc,
            "lr": p / 1.2, "ln": 300, "hr": p, "hn": 20, "ar": p, "an": 20,
            "c": "Medium", "s": 0.1, "st": "pending", "ht": None, "ft": None,
        })
    document = {
        "date": round_date, "label": round_date, "weekday": "Saturday",
        "kind": "round", "rows": rows,
    }
    picks_dir.mkdir(parents=True, exist_ok=True)
    (picks_dir / f"{round_date}.json").write_text(
        json.dumps(ranking.encode(document), sort_keys=True) + "\n", encoding="utf-8",
    )


def _setup_custom(picks_dir, form_dir, round_date, fixtures):
    write_custom_round(picks_dir, round_date, fixtures)
    form_dir.mkdir(parents=True, exist_ok=True)
    (form_dir / f"{round_date}.json").write_text(
        json.dumps(
            {"fixtures": [fixture(league, home, away) for league, home, away in fixtures]},
            sort_keys=True,
        ) + "\n",
        encoding="utf-8",
    )


def test_v2_round_before_v3_from_uses_v2_code_path(tmp_path):
    picks_dir, form_dir, engine_dir = tmp_path / "picks", tmp_path / "form", tmp_path / "engine"
    round_date = "2026-12-05"
    fixtures = [(MAIN_CODES[index], f"Home{index}", f"Away{index}") for index in range(6)]
    _setup_custom(picks_dir, form_dir, round_date, fixtures)
    run_once(picks_dir, form_dir, engine_dir, today="2026-12-05",
             now=datetime(2026, 12, 5, 10, 0, tzinfo=timezone.utc))
    payload = decision(engine_dir, round_date)
    assert payload["engine"] == "engine-v2"
    assert payload["learning"]["version"] == "engine-learning-v2"
    pc_by_key = {
        (league, home, away): round(PCS[index] * 0.9, 4)
        for index, (league, home, away) in enumerate(fixtures)
    }
    for pick in payload["picks"]:
        assert "min_price" not in pick
        assert pick["pc_raw"] == pytest.approx(pc_by_key[(pick["d"], pick["h"], pick["a"])])
    assert all("min_price" not in ticket for ticket in payload["tickets"])

    before = (engine_dir / "rounds" / f"{round_date}.json").read_bytes()
    run_once(picks_dir, form_dir, engine_dir, today="2026-12-05",
             now=datetime(2026, 12, 5, 10, 0, tzinfo=timezone.utc))
    assert (engine_dir / "rounds" / f"{round_date}.json").read_bytes() == before


def test_v3_round_uses_p_and_min_price(tmp_path):
    picks_dir, form_dir, engine_dir = tmp_path / "picks", tmp_path / "form", tmp_path / "engine"
    round_date = "2026-12-08"
    fixtures = [(MAIN_CODES[index], f"Home{index}", f"Away{index}") for index in range(6)]
    _setup_custom(picks_dir, form_dir, round_date, fixtures)
    run_once(picks_dir, form_dir, engine_dir, today="2026-12-08",
             now=datetime(2026, 12, 8, 10, 0, tzinfo=timezone.utc))
    payload = decision(engine_dir, round_date)
    assert payload["engine"] == "engine-v3"
    assert payload["learning"]["version"] == "engine-learning-v3-seeded"
    p_by_key = {
        (league, home, away): PCS[index]
        for index, (league, home, away) in enumerate(fixtures)
    }
    for pick in payload["picks"]:
        raw_p = p_by_key[(pick["d"], pick["h"], pick["a"])]
        assert pick["pc_raw"] == pytest.approx(raw_p)
        assert pick["fair"] == pytest.approx(round(1 / raw_p, 6))
        assert pick["min_price"] == pytest.approx(round(1 / pick["pc"], 6))
    for ticket in payload["tickets"]:
        if ticket["status"] == "available":
            assert ticket["min_price"] * ticket["combined_chance"] == pytest.approx(1.0, abs=1e-5)
