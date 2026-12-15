# football-picks-v2

Private web app that picks football bets from statistical probability and tracks a ticket bank.

- `pipeline/` downloads football-data.co.uk results (22 main divisions), fits the goals model,
  publishes rounds and runs the engine (picks, tickets, bank, learning).
- `web/` is the Next.js app (Today, Markets, Tickets, History) behind a login.
- `.github/workflows/update.yml` runs the pipeline on schedule; `ci.yml` runs tests and the build.

Run locally: `python -m pipeline.run`, `python -m pipeline.run_model`, `python -m pipeline.engine.run`,
`npm --prefix web run dev`. Data credit: https://football-data.co.uk/
