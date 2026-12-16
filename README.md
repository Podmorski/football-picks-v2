# football-picks-v2

Football Spark — private web app that picks football bets from statistical probability and tracks a ticket bank.

- `pipeline/` downloads football-data.co.uk results (22 main divisions), fits the goals model,
  publishes rounds and runs the engine (picks, tickets, bank, learning).
- `web/` is the Next.js app (Today, Markets, Tickets, History) behind a login.
- `.github/workflows/update.yml` runs the pipeline on schedule; `ci.yml` runs tests and the build.

From 19 Dec 2026, Focus learns from landed/lost bets at fair odds 1.50–2.90; residual is landed minus model chance, scored as residual sum / (n + 200).
Types qualify at n ≥ 60 and positive score; candidate score adds type and type-by-league scores, with fair odds 1.80–2.90.
The engine freezes at most 20 picks, one per match; old checks are informational. Markets filters the frozen ranking and joins round results.
The Focus seed is pipeline/engine/focus_seed.json, cutoff 2026-11-15; state uses rounds after the cutoff and before the target round.

Run locally: `python -m pipeline.run`, `python -m pipeline.run_model`, `python -m pipeline.engine.run`,
`npm --prefix web run dev`. Data credit: https://football-data.co.uk/
