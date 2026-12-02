"""Dry-run replay of the engine over published rounds.

Usage::

    python -m pipeline.engine.replay --dates 2026-11-28,2026-11-29 \\
        --out data/raw/engine-dryrun

Provenance (first commit of each picks file vs the first kick-off, plus a
non-status field comparison against HEAD) runs in the CLI only.  The written
JSON is sorted and timestamp-free, so two runs are byte-identical.
"""
from __future__ import annotations

import argparse
import json
import subprocess
from datetime import datetime
from pathlib import Path

from .. import ranking
from ..config import ROOT_DIR
from . import bank, config, learning, selection, tickets

ENGINE_VERSION = "engine-replay-v1"
STATUS_FIELDS = ("st", "ht", "ft")


def resolve_round_path(picks_dir: Path, round_date: str) -> Path:
    full = picks_dir / f"{round_date}.full.json"
    if full.exists():
        return full
    return picks_dir / f"{round_date}.json"


def learning_documents(picks_dir: Path) -> list[dict]:
    dates = sorted(
        path.stem for path in picks_dir.glob("*.json")
        if not path.name.endswith(".full.json")
    )
    return [ranking.load(resolve_round_path(picks_dir, date)) for date in dates]


def statuses_for(document: dict) -> dict[tuple, str]:
    statuses = {}
    for row in document.get("rows", []):
        key = (row.get("d"), row.get("h"), row.get("a"), row.get("m"))
        statuses[key] = bank.normalise_status(row.get("st"))
    return statuses


def _git(*args: str) -> str:
    result = subprocess.run(
        ["git", "-C", str(ROOT_DIR), *args],
        capture_output=True, text=True, check=True,
    )
    return result.stdout


def _masked(document: dict) -> dict:
    fields = [name for name in document["fields"] if name not in STATUS_FIELDS]
    positions = [document["fields"].index(name) for name in fields]
    masked = dict(document)
    masked["fields"] = fields
    masked["rows"] = [[row[index] for index in positions] for row in document["rows"]]
    return masked


def _canonical(document: dict) -> str:
    return json.dumps(_masked(document), sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def check_provenance(round_date: str, path: Path) -> dict:
    relative = path.relative_to(ROOT_DIR).as_posix()
    log = _git("log", "--diff-filter=A", "--reverse", "--format=%H%x09%cI", "--", relative)
    line = log.strip().splitlines()[0]
    commit_sha, commit_time = line.split("\t", 1)
    old_document = json.loads(_git("show", f"{commit_sha}:{relative}"))
    head_document = json.loads(path.read_text(encoding="utf-8"))

    kickoffs = [fixture.get("k") for fixture in head_document.get("fixture_list", []) if fixture.get("k")]
    earliest = min(kickoffs) if kickoffs else None
    kickoff_time = f"{round_date}T{earliest}:00+00:00" if earliest else None
    commit_dt = datetime.fromisoformat(commit_time)
    kickoff_dt = datetime.fromisoformat(kickoff_time) if kickoff_time else None
    fields_identical = _canonical(old_document) == _canonical(head_document)
    before_kickoff = kickoff_dt is not None and commit_dt < kickoff_dt

    record = {
        "file": relative,
        "first_commit": commit_sha,
        "commit_time": commit_time,
        "earliest_kickoff": kickoff_time,
        "before_kickoff": before_kickoff,
        "non_status_fields_identical": fields_identical,
        "ok": bool(before_kickoff and fields_identical),
    }
    if not record["ok"]:
        print(json.dumps(record, indent=1, sort_keys=True))
        raise SystemExit(
            f"provenance failed for {relative}: first commit {commit_time}, "
            f"earliest kickoff {kickoff_time}, fields identical={fields_identical}"
        )
    return record


def _write(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(payload, sort_keys=True, indent=1, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )


def run(dates: list[str], out_dir: Path, picks_dir: Path, form_dir: Path, provenance: bool = True) -> dict:
    pool = selection.market_pool()
    documents = learning_documents(picks_dir)

    print(f"Market pool ({len(pool)}):")
    for market_id in pool:
        print(f"  {market_id}")

    bankroll = config.INITIAL_BANKROLL
    peak = config.INITIAL_BANKROLL
    unresolved = 0.0
    rounds = []

    for round_date in dates:
        path = resolve_round_path(picks_dir, round_date)
        document = ranking.load(path)
        if document.get("kind") != "round":
            raise SystemExit(f"{path} is kind={document.get('kind')!r}, not a round")

        provenance_record = check_provenance(round_date, path) if provenance else None
        sidecar_path = form_dir / f"{round_date}.json"
        sidecar = json.loads(sidecar_path.read_text(encoding="utf-8"))
        ht_divisions = selection.ht_divisions_from_form(sidecar)
        state = learning.build_state(round_date, documents, pool)
        chosen = selection.select(document, sidecar, state, ht_divisions)
        built = tickets.build_tickets(chosen["picks"])

        record, bank_state = bank.settle_round(
            bankroll, peak, unresolved, round_date, built, statuses_for(document),
        )
        bankroll = bank_state["bankroll"]
        peak = bank_state["peak"]
        unresolved = bank_state["unresolved"]

        rounds.append({
            "date": round_date,
            "label": "replayed",
            "provenance": provenance_record,
            "learning_state": state,
            "selection": chosen,
            "tickets": built,
            "bank": record,
        })

        print(f"\n{round_date}: {chosen['candidates']} candidates, "
              f"{chosen['passing']} passed, {len(chosen['picks'])} picked "
              f"{chosen['tier_counts']}")
        print(f"  rejections: {chosen['rejections']}")
        for pick in chosen["picks"]:
            print(f"  {pick['d']:>3} {pick['h']} v {pick['a']} | {pick['m']} | "
                  f"pc {pick['pc']:.4f} fair {pick['fair']:.3f} est {pick['est_price']:.3f} | "
                  f"{pick['tier']} strength {pick['strength']:.4f}")
        for ticket in built:
            if ticket["status"] == "available":
                print(f"  {ticket['type']}: {ticket['legs_count']} legs, chance "
                      f"{ticket['combined_chance']:.4f}, fair {ticket['combined_fair']:.3f}, "
                      f"est {ticket['est_odds']:.3f}")
            else:
                print(f"  {ticket['type']}: unavailable - {ticket['reason']}")
        print(f"  bank {record['bankroll_before']:.2f} -> {record['bankroll_after']:.2f} "
              f"(stake {record['staked']:.2f}, net {record['net']})")

    payload = {
        "engine": ENGINE_VERSION,
        "label": "replayed",
        "dates": dates,
        "initial_bankroll": config.INITIAL_BANKROLL,
        "market_pool": list(pool),
        "rounds": rounds,
        "bank": {
            "bankroll": round(bankroll, 4),
            "peak": round(peak, 4),
            "unresolved": round(unresolved, 4),
            "drawdown": round(bank.drawdown_of(bankroll, peak), 6),
        },
    }
    _write(out_dir / "replay.json", payload)
    _write(out_dir / "market-pool.json", {
        "engine": ENGINE_VERSION,
        "families": list(config.MARKET_FAMILIES),
        "markets": list(pool),
    })
    return payload


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Replay the engine on published rounds (dry run).")
    parser.add_argument("--dates", required=True, help="comma-separated round dates, oldest first")
    parser.add_argument("--out", default="data/raw/engine-dryrun")
    parser.add_argument("--picks-dir", default=str(ROOT_DIR / "picks"))
    parser.add_argument("--form-dir", default=str(ROOT_DIR / "web" / "public" / "data" / "descriptive"))
    parser.add_argument("--no-provenance", action="store_true", help="skip CLI git provenance")
    args = parser.parse_args(argv)

    dates = [value.strip() for value in args.dates.split(",") if value.strip()]
    run(
        dates,
        Path(args.out),
        Path(args.picks_dir),
        Path(args.form_dir),
        provenance=not args.no_provenance,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
