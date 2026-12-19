"""Walk-forward Focus selection over settled bet-type records."""
from __future__ import annotations

import json
import math
from pathlib import Path

from ..markets import MARKET_BY_ID
from . import config, selection

SEED_PATH = Path(__file__).resolve().parent / "focus_seed.json"


def load_seed(path: Path = SEED_PATH) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def load_allowed(path: Path = config.FOCUS_V5_ALLOWED_PATH) -> set[str]:
    return set(json.loads(path.read_text(encoding="utf-8")))


def score_key(n: int, resid: float) -> float:
    return resid / (n + config.FOCUS_SHRINK)


def _probability(row: dict) -> float | None:
    try:
        p = float(row.get("p"))
    except (TypeError, ValueError):
        return None
    return p if 0 < p < 1 else None


def _in_band(p: float, low: float, high: float) -> bool:
    fair = 1.0 / p
    return (fair >= low or math.isclose(fair, low, rel_tol=1e-15)) and (
        fair <= high or math.isclose(fair, high, rel_tol=1e-15)
    )


def build_state(target_date: str, documents: list[dict], seed: dict, *,
                allowed: set[str] | None = None, fair_min: float = config.FOCUS_LEARN_FAIR_MIN,
                fair_max: float = config.FOCUS_FAIR_MAX) -> dict:
    """Copy the seed, then add only eligible settled rows strictly before T."""
    types = {key: [int(value[0]), float(value[1])] for key, value in seed.get("types", {}).items()}
    type_league = {key: [int(value[0]), float(value[1])] for key, value in seed.get("type_league", {}).items()}
    cutoff = seed.get("cutoff", "")
    for document in documents:
        doc_date = document.get("date", "")
        if document.get("kind") != "round" or not cutoff < doc_date < target_date:
            continue
        for row in document.get("rows", []):
            market_id, division = row.get("m"), row.get("d")
            status = row.get("st")
            if market_id not in MARKET_BY_ID or (allowed is not None and market_id not in allowed) or division not in selection.MAIN_DIVISIONS or status not in ("landed", "lost"):
                continue
            p = _probability(row)
            if p is None or not _in_band(p, fair_min, fair_max):
                continue
            residual = (1.0 if status == "landed" else 0.0) - p
            for mapping, key in ((types, market_id), (type_league, f"{market_id}|{division}")):
                aggregate = mapping.setdefault(key, [0, 0.0])
                aggregate[0] += 1
                aggregate[1] += residual
    return {"cutoff": cutoff, "types": types, "type_league": type_league,
            "history_rows": sum(value[0] for value in types.values())}


def select_focus(document: dict, sidecar: dict | None, state: dict, ht_divisions: set[str] | None = None, *,
                 allowed: set[str] | None = None, fair_min: float = config.FOCUS_FAIR_MIN,
                 fair_max: float = config.FOCUS_FAIR_MAX, learn_fair_min: float = config.FOCUS_LEARN_FAIR_MIN,
                 version: str = config.FOCUS_VERSION, learned: bool = False) -> dict:
    if ht_divisions is None:
        ht_divisions = selection.ht_divisions_from_form(sidecar)
    fixtures = selection.form_index(sidecar)
    types = state["types"]
    leagues = state["type_league"]
    qualifying = {m: score_key(n, residual) for m, (n, residual) in types.items()
                  if m in MARKET_BY_ID and (allowed is None or m in allowed) and n >= config.FOCUS_MIN_N and score_key(n, residual) > 0}
    type_records = []
    for market_id in sorted(qualifying, key=lambda m: (-qualifying[m], m)):
        n, residual = types[market_id]
        type_records.append({"m": market_id, "plain": MARKET_BY_ID[market_id].plain, "n": n,
                             "diff": round(residual / n, 4), "score": round(qualifying[market_id], 6)})

    ranked = []
    considered = skipped_ht = skipped_invalid = 0
    rejections = {"fair_band": 0, "type_record": 0}
    for source in document.get("rows", []):
        row = selection.strip_row(source)
        market = MARKET_BY_ID.get(row.get("m"))
        if market is None or (allowed is not None and market.id not in allowed) or row.get("d") not in selection.MAIN_DIVISIONS:
            continue
        if market.needs_ht and row["d"] not in ht_divisions:
            skipped_ht += 1
            continue
        p = _probability(row)
        if p is None:
            skipped_invalid += 1
            continue
        considered += 1
        if not _in_band(p, fair_min, fair_max):
            rejections["fair_band"] += 1
            continue
        if market.id not in qualifying:
            rejections["type_record"] += 1
            continue
        league_n, league_resid = leagues.get(f"{market.id}|{row['d']}", (0, 0.0))
        score = qualifying[market.id] + score_key(league_n, league_resid)
        ranked.append((score, row, market, p, league_n, league_resid))
    ranked.sort(key=lambda x: (-x[0], x[1]["d"], x[1]["h"], x[1]["m"], x[1]["a"]))

    picks, seen = [], set()
    skip_counts = {"fixture cap": 0, "total cap": 0}
    tier_counts = {name: 0 for name in config.TIER_NAMES}
    for score, row, market, p, league_n, league_resid in ranked:
        identity = (row["d"], row["h"], row["a"])
        if identity in seen:
            skip_counts["fixture cap"] += 1
            continue
        if len(picks) >= config.FOCUS_TOTAL_PICKS:
            skip_counts["total cap"] += 1
            continue
        seen.add(identity)
        candidate = selection.evaluate_candidate(
            row, market, p, fixtures.get(identity), prob_field="p",
            fair_min=fair_min, fair_max=fair_max,
        )
        n, residual = types[market.id]
        candidate.update(pc=p, strength=score, min_price=round(1.0 / p, 6), focus={
            "score": round(score, 6), "type_n": n, "type_diff": round(residual / n, 4),
            "league_n": league_n, "league_diff": round(league_resid / league_n, 4) if league_n else 0.0,
        })
        if learned:
            type_score = max(-0.05, min(0.05, score_key(n, residual)))
            candidate["p"] = p
            candidate["learned_pc"] = max(0.01, min(0.99, p + type_score))
        picks.append(candidate)
        if candidate["tier"] in tier_counts:
            tier_counts[candidate["tier"]] += 1
    result = {
        "candidates": considered, "passing": len(ranked), "skipped_ht": skipped_ht,
        "skipped_invalid_pc": skipped_invalid, "skipped_guard": 0, "guarded_families": [],
        "rejections": rejections, "skip_counts": skip_counts, "skips": [],
        "tier_counts": tier_counts, "ht_divisions": sorted(ht_divisions), "picks": picks,
        "focus": {
            "version": version, "fair_min": fair_min,
            "fair_max": fair_max, "learn_fair_min": learn_fair_min,
            "seed_cutoff": state["cutoff"], "history_rows": state["history_rows"],
            "types": type_records,
            "ranked": {"fields": ["d", "h", "a", "m", "p", "score"],
                       "rows": [[row["d"], row["h"], row["a"], row["m"], round(p, 6), round(score, 6)]
                                for score, row, _, p, _, _ in ranked]},
        },
    }
    if allowed is not None:
        result["focus"]["allowed_count"] = len(allowed)
    return result
