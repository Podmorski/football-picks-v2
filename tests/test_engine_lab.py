"""Walk-forward lab: leakage boundaries, incremental learning, rule-sets, determinism."""
from __future__ import annotations

import datetime as dt
import json

import numpy as np

from pipeline import descriptive
from pipeline.engine import learning as engine_learning
from pipeline.engine import selection
from pipeline.engine.lab import IncrementalLearning, build_summary, summarise
from pipeline.engine.rulesets import RULESETS, RULESET_BY_NAME
from pipeline.model import live
from pipeline.parse import Match


def make_match(day, home, away, fthg, ftag, hthg, htag, odds=None):
    return Match(
        season="2024-25",
        date=dt.date(2024, 8, 1) + dt.timedelta(days=day),
        home=home,
        away=away,
        fthg=fthg,
        ftag=ftag,
        hthg=hthg,
        htag=htag,
        odds=odds or {},
    )


def synthetic_matches(seed=7):
    rng = np.random.default_rng(seed)
    teams = ["A", "B", "C", "D", "E", "F", "G", "H"]
    matches = []
    for day in range(0, 200, 3):
        for index in range(0, len(teams), 2):
            home, away = teams[index], teams[index + 1]
            fthg, ftag = int(rng.integers(0, 4)), int(rng.integers(0, 4))
            matches.append(make_match(day, home, away, fthg, ftag, fthg // 2, ftag // 2,
                                      {"AvgH": 2.0, "AvgD": 3.0, "AvgA": 4.0}))
    return matches


def make_row(m, pc, st):
    return {
        "d": "E0", "h": "A", "a": "B", "k": "12:00", "m": m,
        "p": pc, "pc": pc, "pl": pc, "pp": pc,
        "lr": 0.4, "ln": 300, "hr": 0.4, "hn": 20, "ar": 0.3, "an": 20,
        "c": "Medium", "s": 0.1, "st": st, "ht": None, "ft": None,
    }


def make_doc(date_str, rows):
    return {"date": date_str, "kind": "round", "rows": rows}


def test_incremental_learning_matches_build_state():
    pool = tuple(sorted(selection.market_pool()))
    docs = [
        make_doc("2019-08-03", [
            make_row("GOAL_RANGE_FT:2+", 0.55, "landed"),
            make_row("GOAL_RANGE_FT:3+", 0.40, "lost"),
            make_row("BTTS:GG", 0.52, "landed"),
        ]),
        make_doc("2019-08-06", [
            make_row("GOAL_RANGE_FT:2+", 0.48, "lost"),
            make_row("GOAL_RANGE_FT:3+", 0.38, "landed"),
        ]),
    ]
    accumulator = IncrementalLearning(pool)
    for document in docs:
        accumulator.add_document(document)
    target = "2019-08-07"
    assert accumulator.state(target) == engine_learning.build_state(target, docs, pool)


def test_incremental_learning_resume_round_trips():
    pool = tuple(sorted(selection.market_pool()))
    accumulator = IncrementalLearning(pool)
    accumulator.add_document(make_doc("2019-08-03", [make_row("GOAL_RANGE_FT:2+", 0.55, "landed")]))
    restored = IncrementalLearning.from_json(json.loads(json.dumps(accumulator.to_json())), pool)
    restored.add_document(make_doc("2019-08-06", [make_row("BTTS:GG", 0.52, "lost")]))
    docs = [
        make_doc("2019-08-03", [make_row("GOAL_RANGE_FT:2+", 0.55, "landed")]),
        make_doc("2019-08-06", [make_row("BTTS:GG", 0.52, "lost")]),
    ]
    assert restored.state("2019-08-07") == engine_learning.build_state("2019-08-07", docs, pool)


def test_learning_uses_only_settled_earlier_rows():
    pool = tuple(sorted(selection.market_pool()))
    accumulator = IncrementalLearning(pool)
    accumulator.add_document(make_doc("2019-08-03", [
        make_row("GOAL_RANGE_FT:2+", 0.55, "landed"),
        make_row("GOAL_RANGE_FT:2+", 0.48, "void"),
        make_row("GOAL_RANGE_FT:3+", 0.40, "pending"),
        make_row("GOAL_RANGE_FT:3+", 0.38, "lost"),
    ]))
    state = accumulator.state("2019-08-06")
    family = engine_learning.family_of("GOAL_RANGE_FT:2+")
    assert state["families"][family]["n"] == 2
    assert state["rows"] == 2
    assert state["guarded_families"] == []


def test_no_future_matches_reach_rows_or_form():
    matches = synthetic_matches()
    cutoff = dt.date(2024, 8, 1) + dt.timedelta(days=120)
    predictor = live.build_predictor(matches, cutoff, 365.0, 20.0)
    assert predictor.trained_matches == sum(1 for m in matches if m.date < cutoff)
    doc = {"date": cutoff.isoformat(), "fixture_list": [{"d": "E0", "k": "15:00", "h": "A", "a": "B"}]}
    all_sidecar = descriptive.round_sidecar(doc, descriptive.build_history(matches))
    before_sidecar = descriptive.round_sidecar(doc, descriptive.build_history([m for m in matches if m.date < cutoff]))
    assert descriptive.sidecar_text(all_sidecar) == descriptive.sidecar_text(before_sidecar)


def test_rulesets_differ_from_live_only_in_declared_fields():
    live_spec = RULESET_BY_NAME["LIVE"]
    for spec in RULESETS:
        differing = [key for key in spec if key not in ("name", "description", "overrides") and spec[key] != live_spec[key]]
        assert set(differing) == set(spec["overrides"]), f"{spec['name']}: differing={differing}"


def _synthetic_round(day, seed):
    r = seed % 7
    return {
        "date": day,
        "picks": 10, "landed": 5 + r, "lost": 5 - r, "void": 0, "expected": 5.5,
        "singles_staked": 6.0, "singles_returned": 6.0 + r * 0.2,
        "tickets_staked": {"Sure": 2.0, "Medium": 1.5, "Lucky": 0.5},
        "tickets_returned": {"Sure": 2.0 + r * 0.1, "Medium": 1.5, "Lucky": 0.5},
        "tiers": {"Solid": 3, "Value": 4, "Upside": 3},
        "families": {"GOAL_RANGE_FT": 5, "BTTS": 3, "RESULT": 2},
        "real_price_n": 4, "real_price_returned": 4.5,
        "net": 0.5 - r * 0.1, "bankroll_after": 1000.0 + r, "drawdown_after": 0.01,
    }


def _synthetic_state():
    names = [spec["name"] for spec in RULESETS]
    rounds = {"tune": {n: [] for n in names}, "holdout": {n: [] for n in names}}
    for index, name in enumerate(names):
        rounds["tune"][name] = [_synthetic_round(f"2019-08-0{index + 1}", index + j) for j in range(3)]
        rounds["holdout"][name] = [_synthetic_round(f"2023-08-0{index + 1}", index + j) for j in range(3)]
    return {
        "tune_dates": [dt.date(2019, 8, 3), dt.date(2019, 8, 6), dt.date(2019, 8, 10)],
        "holdout_dates": [dt.date(2023, 8, 5), dt.date(2023, 8, 6), dt.date(2023, 8, 8)],
        "rounds": rounds,
        "learning_seed_cutoff": "2025-05-25",
    }


def test_summary_is_deterministic_on_synthetic_data():
    state = _synthetic_state()
    first = json.dumps(build_summary(state), sort_keys=True)
    second = json.dumps(build_summary(state), sort_keys=True)
    assert first == second


def test_summary_promotion_verdict_present_for_non_live():
    summary = build_summary(_synthetic_state())
    for name, result in summary["holdout"]["results"].items():
        if name == "LIVE":
            assert "promotion" not in result
        else:
            assert set(result["promotion"]) == {"beats_live", "singles_return_pp_diff", "bootstrap_p", "max_drawdown_diff_pp", "tune_not_worse"}


def _write_cache_and_state(out_dir):
    names = [spec["name"] for spec in RULESETS]
    cache_dir = out_dir / "cache"
    cache_dir.mkdir()
    for index, day in enumerate(("2019-08-03", "2019-08-06", "2023-08-05")):
        per_rule_set = {name: _synthetic_round(day, index + 1) for name in names}
        (cache_dir / f"{day}.json").write_text(
            json.dumps(per_rule_set, sort_keys=True), encoding="utf-8",
        )
    pool = tuple(sorted(selection.market_pool()))
    accumulator = IncrementalLearning(pool)
    accumulator.add_document(make_doc("2019-08-02", [make_row("GOAL_RANGE_FT:2+", 0.55, "landed")]))
    (out_dir / "state.json").write_text(
        json.dumps({"learning": accumulator.to_json()}), encoding="utf-8",
    )


def test_summarise_rebuilds_from_cache(tmp_path):
    _write_cache_and_state(tmp_path)
    summary = summarise(tmp_path)
    assert (tmp_path / "summary.json").exists()
    assert (tmp_path / "learning-seed.json").exists()
    assert summary["rounds"]["tune"]["count"] == 2
    assert summary["rounds"]["holdout"]["count"] == 1
    assert summary["learning_seed_cutoff"] == "2023-08-05"
    assert summary["tune"]["results"]["LIVE"]["picks"] == 20
    seed = json.loads((tmp_path / "learning-seed.json").read_text(encoding="utf-8"))
    assert seed["engine"] == "engine-v2"
    assert seed["version"] == "engine-learning-v2-seeded"
    assert seed["cutoff"] == "2023-08-05"
