"""Walk-forward research on pre-match prices and straight-market calibration."""
from __future__ import annotations

import argparse
import csv
import io
import json
import math
import re
from collections import defaultdict
from dataclasses import replace
from itertools import product
from pathlib import Path

import numpy as np

from .. import markets
from ..config import RAW_DIR, load_divisions, season_code
from ..model.grid import joint_vector
from ..model.live import build_predictor
from ..parse import normalise, parse_date, parse_float, read_text
from .lab import HALF_LIFE_DAYS, K, compute_round_dates, load_matches

SOURCES = ("Avg", "Max", "B365", "PS")
OUTCOMES = ("RESULT:1", "RESULT:X", "RESULT:2", "GOAL_RANGE_FT:3+", "GOAL_RANGE_FT:0-2")
MODELS = ("anchor", "stats", "blend", "market_fair")
EDGES = (0.0, 0.03, 0.05, 0.10)
PRICE_BANDS = ("<1.50", "1.50-2.00", "2.00-3.00", ">=3.00", "all")
FAIR_BANDS = ("1.50-1.80", "1.80-2.20", "2.20-3.00", "3.00-5.00")
STRAIGHT_FAMILIES = {"RESULT", "DOUBLE_CHANCE", "BTTS", "TEAM_GOALS", "HALF_RESULT",
                     "SECOND_HALF_RESULT", "BTTS_1H", "BTTS_2H", "TEAM_GOALS_HALF"}
GOAL_FAMILIES = {"GOAL_RANGE_FT", "GOAL_RANGE_1H", "GOAL_RANGE_2H"}
BOOTSTRAP_SEED = 20261215
BOOTSTRAP_RESAMPLES = 2000


def prematch_only(odds):
    closing = {"PSCH", "PSCD", "PSCA", "PC>2.5", "PC<2.5"}
    return {key: value for key, value in odds.items()
            if key not in closing and "C>" not in key and "C<" not in key
            and not key.startswith(("PSC", "AvgC", "MaxC", "B365C", "BFEC"))
            and "CAH" not in key and key != "AHCh"}


def straight_market(market):
    if market.family in STRAIGHT_FAMILIES:
        return True
    if market.family not in GOAL_FAMILIES:
        return False
    code = market.code.removeprefix("II").removeprefix("I")
    return bool(re.fullmatch(r"(?:\d+\+|0-\d+)", code) or
                (market.family != "GOAL_RANGE_FT" and code == "0"))


STRAIGHT = tuple((i, m) for i, m in enumerate(markets.MARKETS) if straight_market(m))


def price_column(outcome, source):
    if outcome.startswith("RESULT:"):
        return source + {"1": "H", "X": "D", "2": "A"}[outcome.split(":")[1]]
    suffix = {"GOAL_RANGE_FT:3+": ">2.5", "GOAL_RANGE_FT:0-2": "<2.5"}[outcome]
    return ("P" if source == "PS" else source) + suffix


def ah_columns(source):
    return ("PAHH", "PAHA") if source == "PS" else (source + "AHH", source + "AHA")


PRICE_COLUMNS = frozenset(price_column(outcome, source) for outcome, source in product(OUTCOMES, SOURCES)) | frozenset(
    col for source in SOURCES for col in ah_columns(source))


def prices_from_row(row):
    prices = {}
    for name in PRICE_COLUMNS:
        value = parse_float(row.get(name))
        if value is not None and math.isfinite(value) and value > 1:
            prices[name] = value
    line = parse_float(row.get("AHh"))
    if line is not None and math.isfinite(line):
        prices["AHh"] = line
    return prices


def load_prices(divisions):
    prices = {}
    for league in divisions:
        for season in range(2021, 2026):
            path = RAW_DIR / season_code(season) / f"{league.code}.csv"
            if not path.exists():
                continue
            for row in csv.DictReader(io.StringIO(read_text(path))):
                date = parse_date(row.get("Date"))
                home, away = normalise(row.get("HomeTeam")), normalise(row.get("AwayTeam"))
                if date and home and away:
                    prices[(league.code, date.isoformat(), home, away)] = prices_from_row(row)
    return prices


def overround(prices):
    return sum(1.0 / value for value in prices) - 1.0 if prices and all(
        value is not None and math.isfinite(value) and value > 1 for value in prices) else None


def fair_probabilities(prices):
    result = {}
    for group in (OUTCOMES[:3], OUTCOMES[3:]):
        values = [prices.get(price_column(outcome, "PS")) for outcome in group]
        if overround(values) is not None:
            inverse = [1 / value for value in values]
            result.update({outcome: value / sum(inverse) for outcome, value in zip(group, inverse)})
    return result


def edge(probability, price):
    return probability * price - 1.0


def bet_profit(landed, price):
    return price - 1.0 if landed else -1.0


def bootstrap_roi(by_date, seed=BOOTSTRAP_SEED, resamples=BOOTSTRAP_RESAMPLES):
    """Percentile interval, resampling dates (not individual bets)."""
    if not by_date:
        return None
    data = np.asarray(list(by_date.values()), dtype=float)
    draws = np.random.RandomState(seed).randint(0, len(data), size=(resamples, len(data)))
    totals = data[draws].sum(axis=1)
    valid = totals[:, 1] > 0
    if not valid.any():
        return None
    return [float(x) for x in np.percentile(totals[valid, 0] / totals[valid, 1], [2.5, 97.5])]


def price_band(price):
    return "<1.50" if price < 1.5 else "1.50-2.00" if price < 2 else "2.00-3.00" if price < 3 else ">=3.00"


def fair_band(probability):
    if probability <= 0:
        return None
    odds = 1 / probability
    for (low, high), label in zip(((1.5, 1.8), (1.8, 2.2), (2.2, 3.0), (3.0, 5.0)), FAIR_BANDS):
        if low <= odds < high:
            return label
    return None


def stats_probabilities(predictor, home, away, odds):
    hi = np.array([predictor.team_index.get(name, predictor.unknown_index) for name in home], dtype=np.int32)
    ai = np.array([predictor.team_index.get(name, predictor.unknown_index) for name in away], dtype=np.int32)
    goals = predictor.goals
    lh, la = goals.anchored_lambdas(hi, ai, odds, use_odds=False)
    return np.asarray([markets.probabilities(joint_vector(
        h * goals.share_home, a * goals.share_away,
        h * (1 - goals.share_home), a * (1 - goals.share_away), goals.rho))
        for h, a in zip(lh, la)])


def write_cache(out, document):
    path = Path(out) / "cache" / (document["date"] + ".json")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(document, separators=(",", ":"), allow_nan=False), encoding="utf-8")


def read_cache(out):
    return [json.loads(path.read_text(encoding="utf-8")) for path in sorted((Path(out) / "cache").glob("*.json"))]


def replay(out, limit=None, resume=False):
    divisions = load_divisions()
    by_division, _ = load_matches(divisions)
    # Sanitize training odds too: build_predictor consumes historical Match objects.
    by_division = {division: [replace(match, odds=prematch_only(match.odds)) for match in matches]
                   for division, matches in by_division.items()}
    all_matches = [match for matches in by_division.values() for match in matches]
    days, seasons = compute_round_dates(all_matches)
    days = [day for day in days if seasons[day] in (2021, 2022, 2023, 2024, 2025)]
    if limit is not None:
        days = days[:limit]
    fixtures_by_date = defaultdict(list)
    for division, matches in by_division.items():
        for match in matches:
            fixtures_by_date[(division, match.date)].append(match)
    prices = load_prices(divisions)
    for day in days:
        iso = day.isoformat()
        if resume and (Path(out) / "cache" / (iso + ".json")).exists():
            continue
        period = "tune" if seasons[day] in (2021, 2022) else "holdout"
        document = {"date": iso, "season": seasons[day], "period": period,
                    "markets": [m.id for _, m in STRAIGHT], "fixtures": []}
        for league in divisions:
            fixtures = fixtures_by_date[(league.code, day)]
            if not fixtures:
                continue
            try:
                predictor = build_predictor(by_division[league.code], day, HALF_LIFE_DAYS, K)
            except ValueError:
                continue
            home, away = [m.home for m in fixtures], [m.away for m in fixtures]
            odds = [prematch_only(m.odds) for m in fixtures]
            anchor, _ = predictor.market_probabilities(home, away, odds)
            stats = stats_probabilities(predictor, home, away, odds)
            for row, match in enumerate(fixtures):
                document["fixtures"].append({
                    "div": league.code, "h": match.home, "a": match.away,
                    "p_anchor": [round(float(anchor[row, i]), 4) for i, _ in STRAIGHT],
                    "p_stats": [round(float(stats[row, i]), 4) for i, _ in STRAIGHT],
                    "landed": [None if (value := markets.settle(market, match.fthg, match.ftag, match.hthg, match.htag)) is None else int(value)
                               for _, market in STRAIGHT],
                    "prices": prices.get((league.code, iso, match.home, match.away), {}),
                })
        write_cache(out, document)
        print(f"{iso} {period} fixtures={len(document['fixtures'])}", flush=True)


def summarise_documents(documents):
    margins = defaultdict(list)
    calibration = defaultdict(lambda: [0, 0.0, 0])
    cells = defaultdict(lambda: defaultdict(lambda: [0.0, 0, 0]))
    for doc in documents:
        period, date, season = doc["period"], doc["date"], doc["season"]
        for fixture in doc["fixtures"]:
            prices = fixture["prices"]
            for source in SOURCES:
                groups = {"1X2": [price_column(x, source) for x in OUTCOMES[:3]],
                          "O/U 2.5": [price_column(x, source) for x in OUTCOMES[3:]],
                          "AH": ah_columns(source) if "AHh" in prices else ()}
                for group, columns in groups.items():
                    margin = overround([prices.get(col) for col in columns])
                    if margin is not None:
                        margins[("season", str(season), group, source)].append(margin)
                        margins[("division", fixture["div"], group, source)].append(margin)
            fair = fair_probabilities(prices)
            for market_id, anchor, stats, landed in zip(doc["markets"], fixture["p_anchor"], fixture["p_stats"], fixture["landed"]):
                if landed is None:
                    continue
                band = fair_band(anchor)
                family = market_id.split(":", 1)[0]
                if band:
                    for model, probability in (("anchor", anchor), ("stats", stats)):
                        acc = calibration[(period, family, band, model)]
                        acc[0] += 1
                        acc[1] += probability
                        acc[2] += landed
                if market_id not in OUTCOMES:
                    continue
                probabilities = {"anchor": anchor, "stats": stats, "blend": (anchor + stats) / 2,
                                 "market_fair": fair.get(market_id)}
                for model, source in product(MODELS, SOURCES):
                    probability = probabilities[model]
                    price = prices.get(price_column(market_id, source))
                    if probability is None or price is None:
                        continue
                    for minimum in EDGES:
                        if edge(probability, price) < minimum:
                            continue
                        for band in (price_band(price), "all"):
                            acc = cells[(period, market_id, model, source, minimum, band)][date]
                            acc[0] += bet_profit(landed, price)
                            acc[1] += 1
                            acc[2] += landed
    margin_rows = [{"group_by": group, "group": name, "market": market, "source": source,
                    "n": len(values), "mean_overround": sum(values) / len(values)}
                   for (group, name, market, source), values in sorted(margins.items())]
    calibration_rows = []
    for (period, family, band, model), (n, total_p, wins) in sorted(calibration.items()):
        rate = wins / n
        calibration_rows.append({"period": period, "family": family, "band": band, "model": model, "n": n,
                                 "mean_p": total_p / n, "landed_rate": rate, "residual": rate - total_p / n,
                                 "break_even_price": 1 / rate if rate else None,
                                 "price_plus_5_percent": 1.05 / rate if rate else None})
    value_rows = []
    for period in ("tune", "holdout"):
        keys = [(period, *rest) for rest in product(OUTCOMES, MODELS, SOURCES, EDGES, PRICE_BANDS)]
        # Draw full round dates, including rounds without bets in an individual cell.
        dates = sorted({doc["date"] for doc in documents if doc["period"] == period})
        date_index = {date: i for i, date in enumerate(dates)}
        profits = np.zeros((len(dates), len(keys)))
        counts = np.zeros_like(profits)
        hits = np.zeros(len(keys))
        for j, key in enumerate(keys):
            for date, (profit, count, wins) in cells.get(key, {}).items():
                i = date_index[date]
                profits[i, j], counts[i, j] = profit, count
                hits[j] += wins
        total_profit, total_count = profits.sum(axis=0), counts.sum(axis=0)
        boot_profit = np.zeros((0, len(keys)))
        boot_count = np.zeros_like(boot_profit)
        if dates:
            rng = np.random.RandomState(BOOTSTRAP_SEED)
            draws = rng.randint(0, len(dates), size=(BOOTSTRAP_RESAMPLES, len(dates)))
            weights = np.zeros((BOOTSTRAP_RESAMPLES, len(dates)))
            np.add.at(weights, (np.arange(BOOTSTRAP_RESAMPLES)[:, None], draws), 1)
            boot_profit, boot_count = weights @ profits, weights @ counts
        for j, (_, outcome, model, source, minimum, band) in enumerate(keys):
            n = int(total_count[j])
            ci = None
            if n:
                valid = boot_count[:, j] > 0
                if valid.any():
                    ci = [float(x) for x in np.percentile(boot_profit[valid, j] / boot_count[valid, j], [2.5, 97.5])]
            value_rows.append({"period": period, "outcome": outcome, "model": model, "source": source,
                               "min_edge": minimum, "band": band, "n": n,
                               "hit_rate": float(hits[j] / n) if n else None,
                               "roi": float(total_profit[j] / n) if n else None, "roi_ci95": ci})
    return {"margins": margin_rows, "priced_value": value_rows, "calibration": calibration_rows}


def fmt(value, percent=False):
    return "—" if value is None else (f"{value:.2%}" if percent else f"{value:.3f}")


def render_report(summary):
    rows = summary["priced_value"]
    lookup = {(r["period"], r["outcome"], r["model"], r["source"], r["min_edge"], r["band"]): r for r in rows}
    top = sorted((r for r in rows if r["period"] == "holdout" and r["n"] >= 300),
                 key=lambda r: r["roi"], reverse=True)[:15]
    counts = {period: sum(r["n"] for r in summary["calibration"] if r["period"] == period and r["model"] == "anchor")
              for period in ("tune", "holdout")}
    lines = ["| Item | Impact | Effort | Owner |", "|---|---|---|---|",
             f"| Priced value | {sum(r['n'] >= 30 for r in rows)} cells with at least 30 bets | Research | Analyst |",
             f"| Calibration | {sum(counts.values())} settled market observations | Research | Analyst |",
             f"| Margins | {len(summary['margins'])} season/division groups | Research | Analyst |", "",
             f"- Tune calibration covers {counts['tune']} settled market observations in the stated bands.",
             f"- Holdout calibration covers {counts['holdout']} settled market observations in the stated bands.",
             f"- {sum(r['n'] >= 30 for r in rows if r['period'] == 'tune')} tune value cells have at least 30 bets.",
             f"- {sum(r['n'] >= 30 for r in rows if r['period'] == 'holdout')} holdout value cells have at least 30 bets.",
             (f"- The highest holdout ROI among cells with at least 300 bets is {fmt(top[0]['roi'], True)} ({top[0]['n']} bets)."
              if top else "- No holdout value cell has at least 300 bets."),
             "", "## Best holdout cells", "", "| Outcome | Model | Source | Min edge | Band | N | ROI | 95% CI | Tune positive? |",
             "|---|---|---|---:|---|---:|---:|---|---|"]
    for r in top:
        tune = lookup[("tune", r["outcome"], r["model"], r["source"], r["min_edge"], r["band"])]
        positive = "—" if tune["roi"] is None else "yes" if tune["roi"] > 0 else "no"
        ci = r["roi_ci95"]
        interval = f"{fmt(ci[0], True)} to {fmt(ci[1], True)}" if ci else "—"
        lines.append(f"| {r['outcome']} | {r['model']} | {r['source']} | {r['min_edge']:.2f} | {r['band']} | {r['n']} | {fmt(r['roi'], True)} | {interval} | {positive} |")
    lines += ["", "## Margins", "", "| Group by | Group | Market | Source | N | Mean overround |", "|---|---|---|---|---:|---:|"]
    for r in summary["margins"]:
        lines.append(f"| {r['group_by']} | {r['group']} | {r['market']} | {r['source']} | {r['n']} | {fmt(r['mean_overround'], True)} |")
    lines += ["", "## Priced value (at least 30 bets)", "", "| Period | Outcome | Model | Source | Min edge | Band | N | Hit rate | ROI | 95% CI |", "|---|---|---|---|---:|---|---:|---:|---:|---|"]
    for r in rows:
        if r["n"] < 30:
            continue
        ci = r["roi_ci95"]
        interval = f"{fmt(ci[0], True)} to {fmt(ci[1], True)}" if ci else "—"
        lines.append(f"| {r['period']} | {r['outcome']} | {r['model']} | {r['source']} | {r['min_edge']:.2f} | {r['band']} | {r['n']} | {fmt(r['hit_rate'], True)} | {fmt(r['roi'], True)} | {interval} |")
    lines += ["", "## Unpriced calibration", "", "| Period | Family | Anchor fair band | Model | N | Mean p | Landed | Residual | Break-even price | Price for +5% |", "|---|---|---|---|---:|---:|---:|---:|---:|---:|"]
    for r in summary["calibration"]:
        lines.append(f"| {r['period']} | {r['family']} | {r['band']} | {r['model']} | {r['n']} | {fmt(r['mean_p'], True)} | {fmt(r['landed_rate'], True)} | {fmt(r['residual'], True)} | {fmt(r['break_even_price'])} | {fmt(r['price_plus_5_percent'])} |")
    return "\n".join(lines) + "\n"


def summarise(out):
    out = Path(out)
    summary = summarise_documents(read_cache(out))
    out.mkdir(parents=True, exist_ok=True)
    (out / "summary.json").write_text(json.dumps(summary, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    (out / "report.md").write_text(render_report(summary), encoding="utf-8")
    return summary


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=RAW_DIR / "lab" / "value")
    parser.add_argument("--limit", type=int)
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--summarise", action="store_true")
    args = parser.parse_args(argv)
    if args.limit is not None and args.limit < 0:
        parser.error("--limit must be non-negative")
    if not args.summarise:
        replay(args.out, args.limit, args.resume)
    summarise(args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
