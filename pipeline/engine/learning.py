"""Walk-forward learning over settled Daily-pool rows.

The target round only ever sees rows from strictly earlier ``kind == "round"``
files.  A cohort is market family x tier (tier taken from the raw, unadjusted
probability).  Adjustments are shrunk residual means, capped at +/- LEARN_CAP.
"""
from __future__ import annotations

from collections import defaultdict

from ..markets import MARKET_BY_ID
from . import config


def tier_for_fair(fair: float | None) -> str | None:
    """Solid/Value/Upside for a fair odds value, or None outside the band."""
    if fair is None:
        return None
    for index, tier in enumerate(config.TIERS):
        low, high = tier["fair_min"], tier["fair_max"]
        last = index == len(config.TIERS) - 1
        if low <= fair and (fair < high or (last and fair <= high)):
            return tier["name"]
    return None

def tier_for_pc(pc: float | None) -> str | None:
    if pc is None or not 0 < pc < 1:
        return None
    return tier_for_fair(1.0 / pc)


def family_of(market_id: str) -> str:
    market = MARKET_BY_ID.get(market_id)
    if market is not None:
        return market.family
    return market_id.split(":", 1)[0]


def cohort_key(market_id: str, raw_pc: float | None) -> str | None:
    tier = tier_for_pc(raw_pc)
    if tier is None:
        return None
    return f"{family_of(market_id)}|{tier}"


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def build_state(target_date: str, documents: list[dict], pool_ids) -> dict:
    """Versioned walk-forward state fitted on rows dated strictly before T."""
    pool = set(pool_ids)
    counts = defaultdict(int)
    residual = defaultdict(float)
    dates = defaultdict(set)
    family_counts = defaultdict(int)
    family_residual = defaultdict(float)
    family_dates = defaultdict(set)
    for document in documents:
        if document.get("kind") != "round":
            continue
        if document.get("date", "") >= target_date:
            continue
        for row in document.get("rows", []):
            market_id = row.get("m")
            status = row.get("st")
            if market_id not in pool or status not in ("landed", "lost"):
                continue
            pc = row.get("pc")
            if pc is None or not 0 < float(pc) < 1:
                continue
            family = family_of(market_id)
            family_counts[family] += 1
            family_residual[family] += (1.0 if status == "landed" else 0.0) - float(pc)
            family_dates[family].add(document["date"])

            key = cohort_key(market_id, pc)
            if key is None:
                continue
            counts[key] += 1
            residual[key] += (1.0 if status == "landed" else 0.0) - float(pc)
            dates[key].add(document["date"])

    cohorts = {}
    for key in sorted(counts):
        n = counts[key]
        n_dates = len(dates[key])
        mean = residual[key] / n if n else 0.0
        if n >= config.LEARN_MIN_ROWS and n_dates >= config.LEARN_MIN_DATES:
            adj = _clamp(
                mean * n / (n + config.LEARN_SHRINK_K),
                -config.LEARN_CAP,
                config.LEARN_CAP,
            )
        else:
            adj = 0.0
        cohorts[key] = {
            "n": n,
            "dates": n_dates,
            "residual": round(mean, 6),
            "adj": round(adj, 6),
        }

    families = {}
    guarded = []
    for family in sorted(family_counts):
        n = family_counts[family]
        n_dates = len(family_dates[family])
        mean = family_residual[family] / n if n else 0.0
        shrunk = _clamp(mean * n / (n + config.LEARN_SHRINK_K), -config.LEARN_CAP, config.LEARN_CAP)
        guard = (
            n >= config.GUARD_MIN_ROWS
            and n_dates >= config.GUARD_MIN_DATES
            and shrunk <= config.GUARD_RESIDUAL_MAX
        )
        families[family] = {
            "n": n,
            "dates": n_dates,
            "residual": round(mean, 6),
            "shrunk": round(shrunk, 6),
            "guard": guard,
        }
        if guard:
            guarded.append(family)

    return {
        "version": config.LEARNING_VERSION,
        "cutoff": target_date,
        "pool": list(pool_ids),
        "cohorts": cohorts,
        "families": families,
        "guarded_families": guarded,
        "rows": sum(counts.values()),
    }


def guarded_families(state: dict | None) -> set[str]:
    if not state:
        return set()
    return set(state.get("guarded_families") or ())


def adjustment(state: dict | None, market_id: str, raw_pc: float | None) -> float:
    if not state:
        return 0.0
    key = cohort_key(market_id, raw_pc)
    if key is None:
        return 0.0
    cohort = state.get("cohorts", {}).get(key, {})
    return float(cohort.get("adj", 0.0))
