"""Walk-forward research into candidate checks and v4 selection."""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import io
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

from .. import descriptive, markets, ranking
from ..config import RAW_DIR, load_divisions, season_code
from ..fixtures import Fixture
from ..model import live
from ..parse import Match, ODDS_COLUMNS, normalise, parse_date, parse_float, parse_int, read_text
from ..picks import read_results
from . import bank, config, selection
from .lab import HALF_LIFE_DAYS, K, compute_round_dates
from .value_lab import prematch_only, price_column, stats_probabilities, write_cache, read_cache

CHECKS = ("stand_out", "team_records", "form")
PERIODS = ("tune", "holdout")
FILTERS = ("agreement", "dispersion", "luck", "rest")
SEED = 20261216
RESAMPLES = 2000
PRICE_COLS = tuple(source + suffix for source in ("Avg", "Max")
                   for suffix in ("H", "D", "A", ">2.5", "<2.5"))
MARKET_INDEX = {market.id: i for i, market in enumerate(markets.MARKETS)}


def direction(market):
    code = market.code
    if market.family == "BTTS":
        return {"GG": "more", "NG": "fewer"}.get(code)
    if market.family == "RESULT":
        return {"1": "home", "2": "away"}.get(code)
    if market.family == "DOUBLE_CHANCE":
        return {"1X": "home", "X2": "away"}.get(code)
    if market.family == "TEAM_GOALS":
        code = code.split(" ", 1)[1]
    elif market.family.startswith("GOAL_RANGE_"):
        code = code.removeprefix("II").removeprefix("I")
    else:
        return None
    if code.endswith("+") and code[:-1].isdigit():
        return "more"
    if code == "0" or (code.startswith("0-") and code[2:].isdigit()):
        return "fewer"
    return None


def team_side(market):
    if market.family != "TEAM_GOALS":
        return None
    return {"I1": "home", "I2": "away"}.get(market.code.split(" ", 1)[0])


def dispersion(prices):
    prices = prematch_only(prices)
    pairs = [(prices.get("Max" + suffix), prices.get("Avg" + suffix)) for suffix in ("H", "D", "A")]
    if any(a is None or b is None or a <= 1 or b <= 1 or not math.isfinite(a) or not math.isfinite(b)
           for a, b in pairs):
        return None
    return max(a / b - 1 for a, b in pairs)


def history_features(matches, shots, day):
    """Return team luck and rest from prior division matches only."""
    prior = sorted((m for m in matches if m.date < day), key=lambda m: m.date)
    recent = [m for m in prior if m.date >= day - dt.timedelta(days=365)]
    goals = targets = 0
    for m in recent:
        s = shots.get((m.date, m.home, m.away))
        if s is not None:
            goals += m.fthg + m.ftag
            targets += sum(s)
    conv = goals / targets if targets else None
    team_matches = defaultdict(list)
    last = {}
    for m in prior:
        s = shots.get((m.date, m.home, m.away))
        for team, scored, sot in ((m.home, m.fthg, s[0] if s else None),
                                  (m.away, m.ftag, s[1] if s else None)):
            last[team] = m.date
            if s is not None:
                team_matches[team].append((scored, sot))
    luck = {}
    for team, games in team_matches.items():
        games = games[-8:]
        luck[team] = (sum(g - conv * s for g, s in games) / len(games)
                      if len(games) >= 5 and conv is not None else None)
    rest = {team: (day - date).days if (day - date).days <= 30 else None for team, date in last.items()}
    return luck, rest


def load_data(divisions):
    """Parse only selected pre-match columns; never access closing prices."""
    by_division, shots, prices = {}, {}, {}
    odds_columns = tuple(prematch_only({name: None for name in ODDS_COLUMNS}))
    selected = set(odds_columns) | set(PRICE_COLS) | {
        "Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "HTHG", "HTAG", "Time", "HST", "AST"}
    for league in divisions:
        matches = []
        for year in range(2015, 2027):
            path = RAW_DIR / season_code(year) / f"{league.code}.csv"
            if not path.exists():
                continue
            rows = csv.reader(io.StringIO(read_text(path)))
            header = next(rows, [])
            index = {normalise(name): i for i, name in enumerate(header) if normalise(name) in selected}
            def cell(row, name):
                i = index.get(name)
                return row[i] if i is not None and i < len(row) else ""
            for row in rows:
                day = parse_date(cell(row, "Date"))
                home, away = normalise(cell(row, "HomeTeam")), normalise(cell(row, "AwayTeam"))
                hg, ag = parse_int(cell(row, "FTHG")), parse_int(cell(row, "FTAG"))
                if day is None or not home or not away or hg is None or ag is None:
                    continue
                odds = prematch_only({name: value for name in odds_columns
                                      if (value := parse_float(cell(row, name))) is not None})
                match = Match(f"{year}-{(year + 1) % 100:02d}", day, home, away, hg, ag,
                              parse_int(cell(row, "HTHG")), parse_int(cell(row, "HTAG")),
                              normalise(cell(row, "Time")) or None, odds)
                matches.append(match)
                hst, ast = parse_int(cell(row, "HST")), parse_int(cell(row, "AST"))
                if hst is not None and ast is not None and hst >= 0 and ast >= 0:
                    shots[(league.code, day, home, away)] = (hst, ast)
                prices[(league.code, day.isoformat(), home, away)] = prematch_only({
                    name: value for name in PRICE_COLS if (value := parse_float(cell(row, name))) is not None
                    and math.isfinite(value) and value > 1})
        by_division[league.code] = matches
    return by_division, shots, prices


def replay(out, limit=None, resume=False):
    divisions = load_divisions()
    by_division, shots, prices = load_data(divisions)
    all_matches = [m for matches in by_division.values() for m in matches]
    results = read_results(all_matches)
    days, seasons = compute_round_dates(all_matches)
    days = [day for day in days if seasons[day] in range(2021, 2026)]
    if limit is not None:
        days = days[:limit]
    history = descriptive.build_history(all_matches)
    by_date = defaultdict(list)
    for div, matches in by_division.items():
        for match in matches:
            by_date[(div, match.date)].append(match)
    pool = set(selection.v4_market_pool())
    shots_by_division = defaultdict(dict)
    for (div, date, home, away), value in shots.items():
        shots_by_division[div][(date, home, away)] = value
    for day in days:
        iso = day.isoformat()
        period = "tune" if seasons[day] in (2021, 2022) else "holdout"
        if resume and (Path(out) / "cache" / (iso + ".json")).exists():
            print(f"{iso} {period} cached", flush=True)
            continue
        fixtures = [Fixture(div=league.code, date=m.date, time=m.time, home=m.home, away=m.away,
                            odds=prematch_only(m.odds))
                    for league in divisions for m in by_date[(league.code, day)]]
        predictors = {}
        for league in divisions:
            if not by_division[league.code]:
                continue
            try:
                predictors[league.code] = live.build_predictor(by_division[league.code], day, HALF_LIFE_DAYS, K)
            except ValueError:
                continue
        document = ranking.build_ranking(predictors, fixtures, day, calibration={}, min_fair=0.0,
                                         excluded=set(), picker_factors=None)
        document["kind"] = "round"
        ranking.settle_document(document, results)
        sidecar = descriptive.round_sidecar({"date": iso, "fixture_list": [
            {"d": f.div, "k": f.time, "h": f.home, "a": f.away} for f in fixtures]}, history)
        ht_divisions = selection.ht_divisions_from_form(sidecar)
        form = selection.form_index(sidecar)
        stats, features = {}, {}
        for league in divisions:
            div = league.code
            matches = by_date[(div, day)]
            if not matches or div not in predictors:
                continue
            probs = stats_probabilities(predictors[div], [m.home for m in matches], [m.away for m in matches],
                                        [prematch_only(m.odds) for m in matches])
            for match, vector in zip(matches, probs):
                stats[(div, match.home, match.away)] = vector
            features[div] = history_features(by_division[div], shots_by_division[div], day)
        rows = []
        for row in document["rows"]:
            market = markets.MARKET_BY_ID.get(row["m"])
            p = row.get("p")
            status = bank.normalise_status(row.get("st"))
            if (row["m"] not in pool or market is None or (market.needs_ht and row["d"] not in ht_divisions)
                    or p is None or not 0 < p < 1 or not config.V4_FAIR_MIN <= 1 / p <= config.V4_FAIR_MAX
                    or status not in ("landed", "lost")):
                continue
            key = (row["d"], row["h"], row["a"])
            if key not in stats:
                continue
            check = selection.evaluate_candidate(selection.strip_row(row), market, p, form.get(key), prob_field="p",
                                                 fair_min=config.V4_FAIR_MIN, fair_max=config.V4_FAIR_MAX)
            odds = prices.get((row["d"], iso, row["h"], row["a"]), {})
            luck, rest = features[row["d"]]
            priced = market.id in ("RESULT:1", "RESULT:X", "RESULT:2", "GOAL_RANGE_FT:3+", "GOAL_RANGE_FT:0-2")
            rows.append({"d": row["d"], "h": row["h"], "a": row["a"], "m": row["m"], "family": market.family,
                         "p": p, "p_stats": float(stats[key][MARKET_INDEX[market.id]]), "landed": int(status == "landed"),
                         "strength": check["strength"], "checks": {name: check["checks"][name]["pass"] for name in CHECKS},
                         "direction": direction(market), "team_side": team_side(market), "dispersion": dispersion(odds),
                         "luck_home": luck.get(row["h"]), "luck_away": luck.get(row["a"]),
                         "rest_home": rest.get(row["h"]), "rest_away": rest.get(row["a"]),
                         "price_avg": odds.get(price_column(market.id, "Avg")) if priced else None,
                         "price_max": odds.get(price_column(market.id, "Max")) if priced else None})
        write_cache(out, {"date": iso, "season": seasons[day], "period": period, "rows": rows})
        print(f"{iso} {period} rows={len(rows)}", flush=True)


def bucket(row, kind, cuts):
    if kind == "agreement":
        if row.get("p_stats") is None:
            return None
        gap = row["p_stats"] - row["p"]
        return "disagree" if gap < -0.03 else "agree" if gap > 0.03 else "neutral"
    if kind == "dispersion":
        value = row.get("dispersion")
        if value is None or cuts is None:
            return None
        return "low" if value <= cuts[0] else "middle" if value <= cuts[1] else "high"
    if kind == "rest":
        values = (row.get("rest_home"), row.get("rest_away"))
        if any(v is None for v in values):
            return None
        value = min(values)
        return "<=3" if value <= 3 else "4-6" if value <= 6 else ">=7"
    direction_value = row.get("direction")
    if direction_value not in ("more", "fewer", "home", "away"):
        return None
    home, away = row.get("luck_home"), row.get("luck_away")
    side = row.get("team_side")
    if side:
        value = home if side == "home" else away
    elif home is None or away is None:
        return None
    elif direction_value in ("more", "fewer"):
        value = (home + away) / 2
    else:
        value = home - away if direction_value == "home" else away - home
    if value is None:
        return None
    category = "goals-" + direction_value if direction_value in ("more", "fewer") else "result"
    return category + "/" + ("overperforming" if value > 0.25 else "underperforming" if value < -0.25 else "neutral")


def _date_totals(rows):
    totals = defaultdict(lambda: [0.0, 0])
    for date, row in rows:
        totals[date][0] += row["landed"] - row["p"]
        totals[date][1] += 1
    return totals


def _interval(totals):
    if not totals:
        return None
    data = np.array([totals[k] for k in sorted(totals)], dtype=float)
    rng = np.random.RandomState(SEED)
    draws = rng.randint(0, len(data), size=(RESAMPLES, len(data)))
    sampled = data[draws].sum(axis=1)
    return [float(x) for x in np.percentile(sampled[:, 0] / sampled[:, 1], [5, 95])]


def metrics(rows):
    n = len(rows)
    if not n:
        return {"n": 0, "dates": 0, "mean_p": None, "landed_rate": None, "residual": None,
                "ci90": None, "n_priced": 0, "n_priced_avg": 0, "n_priced_max": 0,
                "roi_avg": None, "roi_max": None}
    mean_p = sum(r["p"] for _, r in rows) / n
    landed = sum(r["landed"] for _, r in rows) / n
    result = {"n": n, "dates": len({d for d, _ in rows}), "mean_p": mean_p,
              "landed_rate": landed, "residual": landed - mean_p, "ci90": _interval(_date_totals(rows))}
    for source in ("avg", "max"):
        priced = [r for _, r in rows if r.get("price_" + source) is not None]
        result["n_priced_" + source] = len(priced)
        result["roi_" + source] = sum(r["landed"] * r["price_" + source] - 1 for r in priced) / len(priced) if priced else None
    result["n_priced"] = sum(r.get("price_avg") is not None and r.get("price_max") is not None for _, r in rows)
    return result


def select_rows(rows, exclusions, cuts):
    candidates = [r for r in rows if all(r["checks"][name] for name in CHECKS)
                  and not any(bad is not None and bucket(r, kind, cuts) == bad for kind, bad in exclusions.items())]
    candidates.sort(key=lambda r: (-r["strength"], -r["p"], r["d"], r["h"], r["a"], r["m"]))
    selected, fixtures, divisions, families = [], set(), Counter(), Counter()
    for row in candidates:
        fixture = (row["d"], row["h"], row["a"])
        if fixture in fixtures or divisions[row["d"]] >= 3 or families[row["family"]] >= 3:
            continue
        selected.append(row)
        fixtures.add(fixture)
        divisions[row["d"]] += 1
        families[row["family"]] += 1
        if len(selected) == 10:
            break
    return selected


def paired_interval(base, variant, dates):
    if not dates:
        return None
    a, b = _date_totals(base), _date_totals(variant)
    data = np.array([[*a.get(d, (0, 0)), *b.get(d, (0, 0))] for d in sorted(dates)], dtype=float)
    rng = np.random.RandomState(SEED)
    draws = rng.randint(0, len(data), size=(RESAMPLES, len(data)))
    samples = data[draws].sum(axis=1)
    valid = (samples[:, 1] > 0) & (samples[:, 3] > 0)
    if not valid.any():
        return None
    diff = samples[valid, 2] / samples[valid, 3] - samples[valid, 0] / samples[valid, 1]
    return [float(x) for x in np.percentile(diff, [5, 95])]


def summarise(out):
    out = Path(out)
    if not (out / "cache").is_dir():
        raise FileNotFoundError(f"lab cache not found: {out / 'cache'}")
    documents = read_cache(out)
    passed = lambda r: all(r["checks"][name] for name in CHECKS)
    tune_disp = [r["dispersion"] for doc in documents if doc["period"] == "tune" for r in doc["rows"]
                 if passed(r) and r.get("dispersion") is not None]
    cuts = [float(x) for x in np.quantile(tune_disp, [1 / 3, 2 / 3])] if tune_disp else None
    grouped = defaultdict(list)
    labels = {
        "checks": ("passes all",) + tuple("fails only " + name for name in CHECKS),
        "agreement": ("disagree", "neutral", "agree"),
        "dispersion": ("low", "middle", "high"),
        "luck": tuple(category + "/" + level for category in ("goals-more", "goals-fewer", "result")
                      for level in ("overperforming", "neutral", "underperforming")),
        "rest": ("<=3", "4-6", ">=7"),
    }
    for period in PERIODS:
        for kind, names in labels.items():
            for name in names:
                grouped[(period, kind, name)] = []
    dates = {period: [] for period in PERIODS}
    for doc in documents:
        period, date = doc["period"], doc["date"]
        dates[period].append(date)
        for row in doc["rows"]:
            failed = [name for name in CHECKS if not row["checks"][name]]
            if not failed:
                grouped[(period, "checks", "passes all")].append((date, row))
                for kind in FILTERS:
                    name = bucket(row, kind, cuts)
                    if name is not None:
                        grouped[(period, kind, name)].append((date, row))
            elif len(failed) == 1:
                grouped[(period, "checks", "fails only " + failed[0])].append((date, row))
    groups = [{"period": p, "group": g, "bucket": b, **metrics(rows)}
              for (p, g, b), rows in sorted(grouped.items())]
    worst = {}
    for kind in FILTERS:
        candidates = [g for g in groups if g["period"] == "tune" and g["group"] == kind and g["n"] >= 300]
        worst[kind] = min(candidates, key=lambda g: (g["residual"], g["bucket"]))["bucket"] if candidates else None
    variants = {"baseline": {}}
    variants.update({kind: {kind: worst[kind]} for kind in FILTERS})
    variants["all filters"] = worst.copy()
    selections = {period: {name: [] for name in variants} for period in PERIODS}
    for doc in documents:
        for name, excluded in variants.items():
            selections[doc["period"]][name].extend((doc["date"], row) for row in select_rows(doc["rows"], excluded, cuts))
    simulations = {}
    for period in PERIODS:
        simulations[period] = {}
        for name in variants:
            rows = selections[period][name]
            result = metrics(rows)
            result["picks_per_date"] = len(rows) / len(dates[period]) if dates[period] else None
            base = selections[period]["baseline"]
            base_res = metrics(base)["residual"]
            result["difference"] = result["residual"] - base_res if result["residual"] is not None and base_res is not None else None
            result["difference_ci90"] = paired_interval(base, rows, dates[period])
            simulations[period][name] = result
    adoption = {}
    for name in list(FILTERS) + ["all filters"]:
        tune, hold = simulations["tune"][name], simulations["holdout"][name]
        ci = hold["difference_ci90"]
        available = worst[name] is not None if name in worst else any(v is not None for v in worst.values())
        adoption[name] = "ADOPT" if (available and hold["difference"] is not None and hold["difference"] >= 0.01
                                       and ci is not None and ci[0] > 0 and tune["difference"] is not None
                                       and tune["difference"] > 0 and hold["picks_per_date"] >= 6) else "REJECT"
    summary = {"dispersion_cuts_tune": cuts, "worst_tune_buckets": worst, "groups": groups,
               "simulations": simulations, "adoption": adoption}
    out.mkdir(parents=True, exist_ok=True)
    (out / "summary.json").write_text(json.dumps(summary, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    (out / "report.md").write_text(render_report(summary), encoding="utf-8")
    return summary


def render_report(summary):
    def fmt(value):
        return "—" if value is None else f"{value:.4f}"
    def ci(value):
        return "—" if value is None else f"[{fmt(value[0])}, {fmt(value[1])}]"
    lines = ["| Item | Impact | Effort | Owner |", "|---|---|---|---|",
             "| Layer checks | Research candidate selection | Research | Analyst |", "",
             "## Pre-registered adoption rule", "",
             "ADOPT if holdout residual minus baseline is at least +0.01, the 90% date-bootstrap interval of the difference excludes 0, the tune difference has the same sign, and holdout picks per date are at least 6. Otherwise REJECT.",
             "Only tune buckets with at least 300 observations are eligible; unavailable filters are rejected.", "",
             "## Filter decisions", "", "| Filter | Worst tune bucket | Decision |", "|---|---|---|"]
    for name, decision in summary["adoption"].items():
        lines.append(f"| {name} | {summary['worst_tune_buckets'].get(name) or '—'} | {decision} |")
    lines += ["", f"Tune dispersion tercile cuts: {summary['dispersion_cuts_tune']}", "",
              "## Candidate groups", "", "Candidate feature buckets use rows passing all existing checks.", "",
              "| Period | Group | Bucket | N | Dates | Mean p | Landed | Residual | 90% CI | Priced avg/max | ROI avg | ROI max |",
              "|---|---|---|---:|---:|---:|---:|---:|---|---|---:|---:|"]
    for g in summary["groups"]:
        lines.append(f"| {g['period']} | {g['group']} | {g['bucket']} | {g['n']} | {g['dates']} | {fmt(g['mean_p'])} | {fmt(g['landed_rate'])} | {fmt(g['residual'])} | {ci(g['ci90'])} | {g['n_priced_avg']}/{g['n_priced_max']} | {fmt(g['roi_avg'])} | {fmt(g['roi_max'])} |")
    lines += ["", "## Selection simulation", "", "| Period | Variant | N | Dates | Picks/date | Landed | Residual | 90% CI | Difference | Difference 90% CI | Priced avg/max | ROI avg | ROI max |",
              "|---|---|---:|---:|---:|---:|---:|---|---:|---|---|---:|---:|"]
    for period, variants in summary["simulations"].items():
        for name, g in variants.items():
            lines.append(f"| {period} | {name} | {g['n']} | {g['dates']} | {fmt(g['picks_per_date'])} | {fmt(g['landed_rate'])} | {fmt(g['residual'])} | {ci(g['ci90'])} | {fmt(g['difference'])} | {ci(g['difference_ci90'])} | {g['n_priced_avg']}/{g['n_priced_max']} | {fmt(g['roi_avg'])} | {fmt(g['roi_max'])} |")
    return "\n".join(lines) + "\n"


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=RAW_DIR / "lab" / "layers")
    parser.add_argument("--limit", type=int)
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--summarise-only", action="store_true")
    args = parser.parse_args(argv)
    if args.limit is not None and args.limit < 0:
        parser.error("--limit must be non-negative")
    if not args.summarise_only:
        replay(args.out, args.limit, args.resume)
    summarise(args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
