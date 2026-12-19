"""Freeze round decisions, settle them, and maintain the engine ledger.

Usage::

    python -m pipeline.engine.run [--replay 2026-11-28,2026-11-29] \\
        [--today YYYY-MM-DD]

Kick-off ``HH:MM`` values are treated as Europe/London.  A live decision may only be
frozen before ``earliest kickoff - 60 minutes``; otherwise it is logged as a
missed freeze and no file is created.  Written decisions are never overwritten.
"""
from __future__ import annotations

import argparse
import json
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from .. import ranking
from ..config import ROOT_DIR
from ..markets import MARKET_BY_ID
from ..settlement import TERMINAL_STATUSES
from . import bank, config, focus, learning, replay, selection, tickets

ENGINE_VERSION_V2 = "engine-v2"
ENGINE_VERSION_V3 = "engine-v3"
ENGINE_VERSION_V4 = "engine-v4"
ENGINE_VERSION_V5 = "engine-v5"
ENGINE_VERSION = ENGINE_VERSION_V5
V3_FROM = "2026-12-08"
V4_FROM = "2026-12-19"
V5_FROM = "2026-12-19"
START_DATE = "2026-11-28"
REPLAY_DATES = ("2026-11-28", "2026-11-29", "2026-12-19", "2026-12-20")
LONDON = ZoneInfo("Europe/London")


def is_v3(round_date: str) -> bool:
    """True for rounds that use the v3 raw-chance / seeded-learning code path."""
    return round_date >= V3_FROM


def is_v4(round_date: str) -> bool:
    return round_date >= V4_FROM


def is_v5(round_date: str) -> bool:
    return round_date >= V5_FROM


def _decision_path(engine_dir: Path, round_date: str) -> Path:
    return engine_dir / "rounds" / f"{round_date}.json"


def load_round_documents(picks_dir: Path) -> dict[str, dict]:
    documents = {}
    for path in sorted(picks_dir.glob("*.json")):
        if path.name.endswith(".full.json"):
            continue
        document = ranking.load(replay.resolve_round_path(picks_dir, path.stem))
        if document.get("kind") != "round" or not document.get("rows"):
            continue
        documents[document["date"]] = document
    return documents


def earliest_kickoff(document: dict) -> datetime | None:
    kickoffs = [
        fixture.get("k") for fixture in document.get("fixture_list", []) if fixture.get("k")
    ]
    if not kickoffs:
        return None
    local = datetime.fromisoformat(f"{document['date']}T{min(kickoffs)}:00").replace(tzinfo=LONDON)
    return local.astimezone(timezone.utc)


def freeze_deadline(document: dict) -> datetime | None:
    kickoff = earliest_kickoff(document)
    return None if kickoff is None else kickoff - timedelta(minutes=60)


def can_freeze_live(document: dict, now: datetime) -> tuple[bool, datetime | None]:
    deadline = freeze_deadline(document)
    return (deadline is not None and now < deadline, deadline)


def effective_statuses(document: dict, today: date, extra_keys=()) -> dict[tuple, str]:
    """Round statuses plus the engine-only postponed rule (pending -> void)."""
    round_date = date.fromisoformat(document["date"])
    rows = document.get("rows", [])
    statuses: dict[tuple, str] = {}
    settled_by_division: dict[str, set[tuple]] = defaultdict(set)
    for row in rows:
        key = (row.get("d"), row.get("h"), row.get("a"), row.get("m"))
        status = bank.normalise_status(row.get("st"))
        statuses[key] = status
        if status in TERMINAL_STATUSES:
            settled_by_division[row.get("d")].add(
                (row.get("d"), row.get("h"), row.get("a")),
            )
    for key in extra_keys:
        statuses.setdefault(tuple(key), "pending")

    day_one = round_date + timedelta(days=1)
    day_three = round_date + timedelta(days=3)
    resolved = {}
    for key, status in statuses.items():
        if status != "pending":
            resolved[key] = status
            continue
        division, home, away, _market = key
        another_fixture_settled = any(
            fixture != (division, home, away)
            for fixture in settled_by_division.get(division, set())
        )
        if today >= day_one and another_fixture_settled:
            resolved[key] = "void"
        elif today >= day_three:
            resolved[key] = "void"
        else:
            resolved[key] = "pending"
    return resolved


def decision_keys(decision: dict) -> set[tuple]:
    keys = set()
    for pick in decision.get("picks", []):
        keys.add((pick["d"], pick["h"], pick["a"], pick["m"]))
    for single in decision.get("singles", []):
        keys.add((single["d"], single["h"], single["a"], single["m"]))
    for ticket in decision.get("tickets", []):
        for leg in ticket.get("legs", []):
            keys.add((leg["d"], leg["h"], leg["a"], leg["m"]))
    return keys


def round_state(document: dict, now: datetime, today: date | None = None) -> tuple[str, int, int]:
    if today is None:
        statuses = {
            (row.get("d"), row.get("h"), row.get("a"), row.get("m")): bank.normalise_status(row.get("st"))
            for row in document.get("rows", [])
        }
    else:
        statuses = effective_statuses(document, today)
    fixtures: dict[tuple, list[str]] = defaultdict(list)
    for key, status in statuses.items():
        fixtures[(key[0], key[1], key[2])].append(status)
    total = len(fixtures)
    settled = sum(
        1 for values in fixtures.values()
        if values and all(status in TERMINAL_STATUSES for status in values)
    )
    if total and settled == total:
        return "settled", total, settled
    if settled:
        return "settling", total, settled
    kickoff = earliest_kickoff(document)
    if kickoff is not None and now >= kickoff:
        return "active", total, settled
    return "frozen", total, settled


def _write_if_changed(path: Path, payload: dict, *, compact: bool = False) -> bool:
    path.parent.mkdir(parents=True, exist_ok=True)
    options = {"separators": (",", ":")} if compact else {"indent": 1}
    text = json.dumps(payload, sort_keys=True, ensure_ascii=False, **options) + "\n"
    if path.exists() and path.read_text(encoding="utf-8") == text:
        return False
    path.write_text(text, encoding="utf-8")
    return True


def write_round_results(engine_dir: Path, decision: dict, document: dict, today: date) -> None:
    ranked = decision.get("focus", {}).get("ranked")
    if ranked is None:
        return
    key_fields = ("d", "h", "a", "m")
    fields = [*key_fields, "k", "lr", "st", "ht", "ft"]
    indexes = [ranked["fields"].index(field) for field in key_fields]
    keys = {tuple(row[index] for index in indexes) for row in ranked["rows"]}
    statuses = effective_statuses(document, today, keys)
    rows_by_key = {
        tuple(row.get(field) for field in key_fields): row
        for row in document.get("rows", [])
        if tuple(row.get(field) for field in key_fields) in keys
    }
    rows = []
    for key in sorted(rows_by_key):
        row = rows_by_key[key]
        rows.append([row.get(field) if field != "st" else statuses[key] for field in fields])
    _write_if_changed(
        engine_dir / "results" / f"{decision['date']}.json",
        {"date": decision["date"], "fields": fields, "rows": rows}, compact=True,
    )


def load_decision(engine_dir: Path, round_date: str) -> dict | None:
    path = _decision_path(engine_dir, round_date)
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def write_decision(engine_dir: Path, payload: dict) -> bool:
    """Write only when absent; a frozen decision is never rewritten."""
    path = _decision_path(engine_dir, payload["date"])
    if path.exists():
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(payload, sort_keys=True, indent=1, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    return True


def learning_active_for(learning_state: dict, picks: list[dict]) -> bool:
    return any(
        abs(learning.adjustment(learning_state, pick["m"], pick.get("pc_raw"))) > 1e-12
        for pick in picks
    )


def freeze_round(
    round_date: str,
    document: dict,
    chosen: dict,
    learning_state: dict,
    bank_state: dict,
    label: str,
    provenance: dict | None,
) -> dict:
    v5 = is_v5(round_date)
    v4 = is_v4(round_date)
    stake_fn = bank.round_stake_v4 if v4 else bank.round_stake
    stake_pool = stake_fn(
        bank_state["bankroll"], bank_state["peak"], bank_state["unresolved"],
    )
    available_bankroll = max(
        0.0, float(bank_state["bankroll"]) - float(bank_state["unresolved"]),
    )
    active = learning_active_for(learning_state, chosen["picks"])
    if is_v3(round_date) and not v4:
        for pick in chosen["picks"]:
            pick["min_price"] = round(1.0 / float(pick["pc"]), 6)
    if v4:
        singles, singles_staked = [], 0.0
        if v5:
            built = tickets.build_tickets_v5(chosen["picks"])
            built, stakes, tickets_staked = bank.build_ticket_stakes_v4(built, stake_pool, splits=config.V5_SPLITS)
        else:
            built = tickets.build_tickets_v4(chosen["picks"])
            built, stakes, tickets_staked = bank.build_ticket_stakes_v4(built, stake_pool)
    else:
        singles, singles_staked = bank.build_singles(
            chosen["picks"], stake_pool, available_bankroll, active,
        )
        built = tickets.build_tickets(chosen["picks"], min_price=is_v3(round_date))
        built, stakes, tickets_staked = bank.build_ticket_stakes(built, stake_pool)
    staked = round(singles_staked + tickets_staked, 2)

    drawdown = bank.drawdown_of(bank_state["bankroll"], bank_state["peak"])
    payload = {
        "engine": ENGINE_VERSION_V5 if v5 else ENGINE_VERSION_V4 if v4 else ENGINE_VERSION_V3 if is_v3(round_date) else ENGINE_VERSION_V2,
        "date": round_date,
        "label": label,
        "round_label": document.get("label"),
        "learning": {
            "version": learning_state["version"],
            "cutoff": learning_state["cutoff"],
            "rows": learning_state["rows"],
            "active": active,
            "guard": {
                "guarded_families": learning_state.get("guarded_families", []),
                "families": learning_state.get("families", {}),
            },
        },
        "bank_before": {
            "bankroll": round(float(bank_state["bankroll"]), 4),
            "peak": round(float(bank_state["peak"]), 4),
            "unresolved": round(float(bank_state["unresolved"]), 4),
            "available": round(available_bankroll, 4),
            "drawdown": round(drawdown, 6),
            "stake_fraction": round((bank.fraction_for_drawdown_v4 if v4 else bank.fraction_for_drawdown)(drawdown), 6),
            "stake_pool": round(stake_pool, 4),
            "singles_budget": 0.0 if v4 else round(stake_pool * config.SINGLES_SHARE, 2),
            "tickets_budget": round(stake_pool if v4 else stake_pool * config.TICKETS_SHARE, 2),
        },
        "selection": {
            "candidates": chosen["candidates"],
            "passing": chosen["passing"],
            "skipped_ht": chosen["skipped_ht"],
            "skipped_invalid_pc": chosen["skipped_invalid_pc"],
            "skipped_guard": chosen["skipped_guard"],
            "guarded_families": chosen["guarded_families"],
            "rejections": chosen["rejections"],
            "skip_counts": chosen["skip_counts"],
            "skips": chosen["skips"],
            "tier_counts": chosen["tier_counts"],
            "ht_divisions": chosen["ht_divisions"],
        },
        "picks": chosen["picks"],
        "singles": singles,
        "singles_staked": singles_staked,
        "tickets": built,
        "tickets_staked": tickets_staked,
        "stakes": stakes,
        "staked": staked,
    }
    if v4:
        payload["rules"] = "v5" if v5 else "v4"
        payload["focus"] = chosen["focus"]
    if provenance is not None:
        payload["provenance"] = provenance
    return payload


def settle_decision(
    bank_state: dict,
    decision: dict,
    document: dict,
    today: date,
    now: datetime,
) -> tuple[dict, dict, dict]:
    keys = decision_keys(decision)
    statuses = effective_statuses(document, today, keys)
    v4 = decision.get("engine") in (ENGINE_VERSION_V4, ENGINE_VERSION_V5)
    has_singles = decision.get("engine") in (ENGINE_VERSION_V2, ENGINE_VERSION_V3, ENGINE_VERSION_V4, ENGINE_VERSION_V5) or "singles" in decision
    if has_singles:
        settlement_options = {"price_key": "price", "fraction_fn": bank.fraction_for_drawdown_v4} if v4 else {}
        record, new_state = bank.settle_frozen_round_v2(
            bank_state["bankroll"], bank_state["peak"], bank_state["unresolved"],
            decision["date"], decision, statuses, decision.get("label", "live"),
            **settlement_options,
        )
    else:
        record, new_state = bank.settle_frozen_round(
            bank_state["bankroll"], bank_state["peak"], bank_state["unresolved"],
            decision["date"], decision.get("tickets", []), statuses, decision.get("label", "live"),
        )

    pick_statuses = []
    rows_by_key = {
        (row.get("d"), row.get("h"), row.get("a"), row.get("m")): row
        for row in document.get("rows", [])
    }
    pick_results = []
    for pick in decision.get("picks", []):
        key = (pick["d"], pick["h"], pick["a"], pick["m"])
        status = statuses.get(key, "pending")
        pick_statuses.append(status)
        row = rows_by_key.get(key, {})
        pick_results.append({
            "d": pick["d"],
            "h": pick["h"],
            "a": pick["a"],
            "m": pick["m"],
            "st": status,
            "ht": row.get("ht"),
            "ft": row.get("ft"),
        })
    counts = Counter(pick_statuses)
    singles_return = 0.0
    for pick, status in zip(decision.get("picks", []), pick_statuses):
        if status == "landed":
            singles_return += float(pick["min_price" if v4 else "est_price"])
        elif status == "void":
            singles_return += 1.0
    pick_record = {
        "landed": counts.get("landed", 0),
        "lost": counts.get("lost", 0),
        "void": counts.get("void", 0),
        "pending": counts.get("pending", 0),
        "expected": round(sum(float(pick["pc"]) for pick in decision.get("picks", [])), 6),
        "singles_return": round(singles_return, 6),
    }

    state_name, fixtures, settled_fixtures = round_state(document, now, today)
    round_record = {
        "date": decision["date"],
        "label": decision.get("label", "live"),
        "state": state_name,
        "fixtures": fixtures,
        "settled_fixtures": settled_fixtures,
        "terminal": record["terminal"],
        "drawdown_before": record["drawdown_before"],
        "drawdown_after": record["drawdown_after"],
        "stake_fraction": record["stake_fraction"],
        "stake_pool": record["stake_pool"],
        "ticket_stakes": record["ticket_stakes"],
        "staked": record["staked"],
        "returned": record["returned"],
        "net": record["net"],
        "exposure": record["exposure"],
        "bankroll_before": record["bankroll_before"],
        "bankroll_after": record["bankroll_after"],
        "peak_after": record["peak_after"],
        "unresolved_before": record["unresolved_before"],
        "unresolved_after": record["unresolved_after"],
        "tickets": record.get("ticket_outcomes", record.get("tickets", {})),
        "picks": pick_record,
        "pick_results": pick_results,
    }
    if has_singles:
        round_record.update({
            "singles_staked": record["singles_staked"],
            "tickets_staked": record["tickets_staked"],
            "singles_returned": record["singles_returned"],
            "tickets_returned": record["tickets_returned"],
            "singles": record["singles"],
        })
    return record, new_state, round_record


AUDIT_GROUPS = (
    "picked",
    "passed_not_picked",
    "failed_fair_band",
    "failed_stand_out",
    "failed_team_records",
    "failed_form",
)


def _audit_add(stats: dict, group: str, pc: float, status: str) -> None:
    bucket = stats.setdefault(group, {"n": 0, "pc_sum": 0.0, "settled": 0, "landed": 0, "resid_sum": 0.0})
    bucket["n"] += 1
    bucket["pc_sum"] += pc
    if status in ("landed", "lost"):
        landed = 1.0 if status == "landed" else 0.0
        bucket["settled"] += 1
        bucket["landed"] += int(landed)
        bucket["resid_sum"] += landed - pc


def _audit_finalize(stats: dict) -> dict:
    output = {}
    for group in AUDIT_GROUPS:
        bucket = stats.get(group)
        if not bucket or bucket["n"] == 0:
            continue
        settled = bucket["settled"]
        output[group] = {
            "n": bucket["n"],
            "mean_pc": round(bucket["pc_sum"] / bucket["n"], 6),
            "settled": settled,
            "landed_rate": round(bucket["landed"] / settled, 6) if settled else None,
            "residual": round(bucket["resid_sum"] / settled, 6) if settled else None,
        }
    return output


def build_check_audit(
    decisions: dict[str, dict],
    documents: dict[str, dict],
    round_states: dict[str, str],
    form_dir: Path,
    pool_ids,
) -> dict:
    """Re-score every Daily-pool candidate from round rows, outcomes stripped."""
    pool_set = set(pool_ids)
    per_round = []
    cumulative: dict = {}
    for round_date in sorted(decisions):
        if round_states.get(round_date) != "settled":
            continue
        document = documents.get(round_date)
        decision = decisions[round_date]
        if document is None:
            continue
        v5 = decision.get("engine") == ENGINE_VERSION_V5
        v4 = decision.get("engine") in (ENGINE_VERSION_V4, ENGINE_VERSION_V5)
        round_pool = focus.load_allowed() if v5 else set(selection.market_pool()) if v4 else pool_set
        prob_field = "p" if decision.get("engine") in (ENGINE_VERSION_V3, ENGINE_VERSION_V4, ENGINE_VERSION_V5) else "pc"
        sidecar_path = form_dir / f"{round_date}.json"
        sidecar = json.loads(sidecar_path.read_text(encoding="utf-8")) if sidecar_path.exists() else None
        fixtures = selection.form_index(sidecar)
        ht_divisions = selection.ht_divisions_from_form(sidecar)
        picked = {
            (pick["d"], pick["h"], pick["a"], pick["m"])
            for pick in decision.get("picks", [])
        }
        round_stats: dict = {}
        for source in document.get("rows", []):
            row = selection.strip_row(source)
            market_id = row.get("m")
            if market_id not in round_pool:
                continue
            market = MARKET_BY_ID[market_id]
            if market.needs_ht and row.get("d") not in ht_divisions:
                continue
            pc = row.get(prob_field)
            if pc is None or not 0 < float(pc) < 1:
                continue
            fixture = fixtures.get((row.get("d"), row.get("h"), row.get("a")))
            options = {"fair_min": config.FOCUS_FAIR_MIN, "fair_max": config.FOCUS_V5_FAIR_MAX if v5 else config.FOCUS_FAIR_MAX} if v4 else {}
            candidate = selection.evaluate_candidate(row, market, float(pc), fixture, prob_field=prob_field, **options)
            identity = (row.get("d"), row.get("h"), row.get("a"), market_id)
            status = bank.normalise_status(source.get("st"))
            if identity in picked:
                groups = ["picked"]
            elif candidate["passing"]:
                groups = ["passed_not_picked"]
            else:
                groups = [f"failed_{name}" for name, check in candidate["checks"].items() if not check["pass"]]
            for group in groups:
                _audit_add(round_stats, group, float(pc), status)
                _audit_add(cumulative, group, float(pc), status)
        per_round.append({"date": round_date, "groups": _audit_finalize(round_stats)})
    return {
        "version": "engine-audit-v1",
        "rounds": per_round,
        "cumulative": _audit_finalize(cumulative),
    }


def run_engine(
    replay_dates: list[str] | None = None,
    today: str | date | None = None,
    now: datetime | None = None,
    picks_dir: Path | None = None,
    form_dir: Path | None = None,
    engine_dir: Path | None = None,
    provenance_checker=None,
) -> dict:
    picks_dir = Path(picks_dir or ROOT_DIR / "picks")
    form_dir = Path(form_dir or ROOT_DIR / "web" / "public" / "data" / "descriptive")
    engine_dir = Path(engine_dir or ROOT_DIR / "web" / "public" / "data" / "engine")
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    if isinstance(today, date):
        today_date = today
    elif today:
        today_date = date.fromisoformat(today)
    else:
        today_date = now.date()

    replay_list = list(replay_dates or [])
    provenance_records: dict[str, dict] = {}
    if replay_list:
        invalid = sorted(set(replay_list) - set(REPLAY_DATES))
        if invalid:
            raise SystemExit(f"replay is restricted to {REPLAY_DATES}; refused {invalid}")
        checker = provenance_checker or replay.check_provenance
        for round_date in replay_list:
            path = replay.resolve_round_path(picks_dir, round_date)
            provenance_records[round_date] = checker(round_date, path)

    documents = load_round_documents(picks_dir)
    learning_docs = [documents[round_date] for round_date in sorted(documents)]
    pool = selection.market_pool()
    eligible = sorted(round_date for round_date in documents if round_date >= START_DATE)
    seed = learning.load_seed()

    bank_state = {
        "bankroll": config.INITIAL_BANKROLL,
        "peak": config.INITIAL_BANKROLL,
        "unresolved": 0.0,
    }
    ledger_rounds = []
    decisions: dict[str, dict] = {}
    round_states: dict[str, str] = {}

    for round_date in eligible:
        document = documents[round_date]
        decision = load_decision(engine_dir, round_date)
        if decision is None:
            if replay_list:
                if round_date not in replay_list:
                    round_states[round_date] = "unfrozen"
                    continue
                label = "replayed"
            else:
                allowed, deadline = can_freeze_live(document, now)
                if not allowed:
                    print(f"{round_date}: missed freeze (deadline {deadline.isoformat() if deadline else 'no kickoff'})")
                    round_states[round_date] = "missed"
                    continue
                label = "live"

            sidecar_path = form_dir / f"{round_date}.json"
            sidecar = json.loads(sidecar_path.read_text(encoding="utf-8")) if sidecar_path.exists() else None
            ht_divisions = selection.ht_divisions_from_form(sidecar)
            if is_v4(round_date):
                learning_state = learning.build_state_v3(round_date, learning_docs, pool, seed)
                if is_v5(round_date):
                    allowed = focus.load_allowed()
                    focus_state = focus.build_state(
                        round_date, learning_docs, focus.load_seed(Path(__file__).resolve().parent / "focus_seed_v5.json"),
                        allowed=allowed, fair_min=config.FOCUS_V5_FAIR_MIN, fair_max=config.FOCUS_V5_FAIR_MAX,
                    )
                    chosen = focus.select_focus(
                        document, sidecar, focus_state, ht_divisions, allowed=allowed,
                        fair_min=config.FOCUS_V5_FAIR_MIN, fair_max=config.FOCUS_V5_FAIR_MAX,
                        learn_fair_min=config.FOCUS_V5_FAIR_MIN, version=config.FOCUS_V5_VERSION, learned=True,
                    )
                else:
                    focus_state = focus.build_state(round_date, learning_docs, focus.load_seed())
                    chosen = focus.select_focus(document, sidecar, focus_state, ht_divisions)
            elif is_v3(round_date):
                learning_state = learning.build_state_v3(round_date, learning_docs, pool, seed)
                chosen = selection.select(document, sidecar, learning_state, ht_divisions, prob_field="p")
            else:
                learning_state = learning.build_state(round_date, learning_docs, pool)
                chosen = selection.select(document, sidecar, learning_state, ht_divisions)
            decision = freeze_round(
                round_date, document, chosen, learning_state, bank_state, label,
                provenance_records.get(round_date),
            )
            write_decision(engine_dir, decision)
            print(
                f"{round_date}: frozen {label}: {len(chosen['picks'])} picks, "
                f"staked {decision['staked']:.2f}",
            )

        decisions[round_date] = decision
        write_round_results(engine_dir, decision, document, today_date)
        _record, bank_state, round_record = settle_decision(
            bank_state, decision, document, today_date, now,
        )
        ledger_rounds.append(round_record)
        round_states[round_date] = round_record["state"]
        print(
            f"{round_date}: {round_record['state']} "
            f"staked {round_record['staked']:.2f} "
            f"bank {round_record['bankroll_before']:.2f} -> {round_record['bankroll_after']:.2f}",
        )

    drawdown = bank.drawdown_of(bank_state["bankroll"], bank_state["peak"])
    ledger = {
        "engine": ENGINE_VERSION,
        "start_date": START_DATE,
        "initial_bankroll": config.INITIAL_BANKROLL,
        "bank": {
            "bankroll": round(float(bank_state["bankroll"]), 4),
            "peak": round(float(bank_state["peak"]), 4),
            "unresolved": round(float(bank_state["unresolved"]), 4),
            "drawdown": round(drawdown, 6),
        },
        "bank_series": [
            {
                "date": record["date"],
                "label": record["label"],
                "bankroll": record["bankroll_after"],
                "peak": record["peak_after"],
                "unresolved": record["unresolved_after"],
                "drawdown": record["drawdown_after"],
            }
            for record in ledger_rounds
        ],
        "rounds": ledger_rounds,
    }

    unfrozen = [round_date for round_date in eligible if round_date not in decisions]
    if unfrozen:
        next_target = unfrozen[0]
    elif eligible:
        next_target = (date.fromisoformat(eligible[-1]) + timedelta(days=1)).isoformat()
    else:
        next_target = today_date.isoformat()
    if is_v3(next_target):
        learning_state = learning.build_state_v3(next_target, learning_docs, pool, seed)
    else:
        learning_state = learning.build_state(next_target, learning_docs, pool)
    learning_payload = {
        "engine": ENGINE_VERSION,
        "next_target": next_target,
        **learning_state,
    }
    learning_payload["check_audit"] = build_check_audit(
        decisions, documents, round_states, form_dir, pool,
    )

    index_rounds = []
    records_by_date = {record["date"]: record for record in ledger_rounds}
    for round_date in eligible:
        document = documents[round_date]
        state_name, fixtures, settled_fixtures = round_state(document, now, today_date)
        decision = decisions.get(round_date)
        record = records_by_date.get(round_date)
        if decision is None:
            index_rounds.append({
                "date": round_date,
                "label": None,
                "state": round_states.get(round_date, "unfrozen"),
                "decision": False,
                "fixtures": fixtures,
                "settled_fixtures": settled_fixtures,
                "picks": None,
                "tickets": None,
                "staked": None,
                "returned": None,
                "net": None,
                "bankroll_after": None,
            })
            continue
        available_tickets = sum(
            1 for ticket in decision.get("tickets", []) if ticket.get("status") == "available"
        )
        index_rounds.append({
            "date": round_date,
            "label": decision.get("label"),
            "state": state_name,
            "decision": True,
            "fixtures": fixtures,
            "settled_fixtures": settled_fixtures,
            "picks": len(decision.get("picks", [])),
            "tickets": available_tickets,
            "staked": record["staked"] if record else None,
            "returned": record["returned"] if record else None,
            "net": record["net"] if record else None,
            "bankroll_after": record["bankroll_after"] if record else None,
        })

    index_payload = {
        "engine": ENGINE_VERSION,
        "start_date": START_DATE,
        "bank": ledger["bank"],
        "learning": {
            "version": learning_payload["version"],
            "cutoff": learning_payload["cutoff"],
        },
        "rounds": index_rounds,
    }

    _write_if_changed(engine_dir / "ledger.json", ledger)
    _write_if_changed(engine_dir / "learning.json", learning_payload)
    _write_if_changed(engine_dir / "index.json", index_payload)

    return {"ledger": ledger, "learning": learning_payload, "index": index_payload}


def _parse_now(value: str | None) -> datetime | None:
    if not value:
        return None
    parsed = datetime.fromisoformat(value)
    return parsed if parsed.tzinfo is not None else parsed.replace(tzinfo=timezone.utc)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Freeze, settle, bank and learn for the engine.")
    parser.add_argument("--replay", help="comma-separated replay dates (only 2026-11-28,2026-11-29)")
    parser.add_argument("--today", help="YYYY-MM-DD used by the postponed rule")
    parser.add_argument("--now", help="ISO datetime used by the live-freeze deadline (testing)")
    parser.add_argument("--picks-dir", default=str(ROOT_DIR / "picks"))
    parser.add_argument("--form-dir", default=str(ROOT_DIR / "web" / "public" / "data" / "descriptive"))
    parser.add_argument("--engine-dir", default=str(ROOT_DIR / "web" / "public" / "data" / "engine"))
    args = parser.parse_args(argv)

    replay_dates = [value.strip() for value in args.replay.split(",") if value.strip()] if args.replay else None
    run_engine(
        replay_dates=replay_dates,
        today=args.today,
        now=_parse_now(args.now),
        picks_dir=Path(args.picks_dir),
        form_dir=Path(args.form_dir),
        engine_dir=Path(args.engine_dir),
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
