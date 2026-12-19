# AGENTS.md — football-picks-v2

## Product

Football Spark is a private web app that ranks football bets by statistical probability. Pipeline: download -> model -> engine.
Web: Daily, Markets, Tickets and Rounds behind a server-side login. The engine freezes one decision
per round, settles it, keeps a bank ledger and a walk-forward learning state. No bookmaker prices,
proposals, value, reports, backtests or preview apps are part of the product.

## Stack

Python 3.12 pipeline; TypeScript, Next.js 16 and React 19 web app in `web/`.
Python dependencies use `requirements.txt`; web uses npm and deploys to Vercel.

## Checks (definition of done)

- Tests: `/home/nikola/.venvs/picks-v2/bin/python -m pytest -q`
- Build: `npm --prefix web run build`

## Release

- Main release branch: `main` · Remote: `Podmorski/football-picks-v2`.
- Local preview: `npm --prefix web run dev` → http://localhost:3000 (default; `PORT` can override).
- Production: push to `main` → Vercel deploys → https://keciksdva.vercel.app.
- Vercel Root Directory: `web`; deployments for `sprint/*` and `fix/*` are disabled.

## Agent limits

- Never edit `.env*`, secrets, credentials, lockfiles, or deploy config without explicit instruction.
- Never commit `data/raw/`; the v1 repo `/home/nikola/code/Work/Betting` is read-only.
- Round files with picks may only be edited for settlement (`st`, `ht`, `ft`); frozen engine decisions are never overwritten.
- Generated data JSON under `web/public/data/` and `picks/` is written only by the pipeline.

## Locations

- Repo: `/home/nikola/code/Work/football-picks-v2` (GitHub `Podmorski/football-picks-v2`, PUBLIC, `main`).
- Python venv: `/home/nikola/.venvs/picks-v2` (Python 3.12); interpreter `/home/nikola/.venvs/picks-v2/bin/python` (`python` is not on PATH). Node 24. Next.js app in `web/`.
- Live: https://keciksdva.vercel.app — Vercel project `football-picks-v2`, Root Directory `web`.
  Push to `main` deploys through Vercel's git integration, including github-actions data commits
  (no deploy hook: it doubled every build). Never print secrets or tokens.
- v1 `/home/nikola/code/Work/Betting` is READ-ONLY reference. Never modify it.

## Environment quirks

- No file-creation tool: create with `printf 'PLACEHOLDER\n' > path`, then fill with `edit_file`.
- Terminal cannot `cd` inside a command: use the working-directory option or `env -C <repo> ...`;
  git via `git -C <repo> ...`. No shell substitutions (`$VAR`, `$(...)`, backticks, `<(...)`).
- Do not bypass permission rules. If a command is blocked, STOP and ask.
- Screenshot capture is disabled; do not recreate Playwright or screenshot workflows.

## Timing guards (no pushes)

- Fri 14:30-21:30 UTC, Sat/Sun 04:30-10:00 UTC. Scheduled workflow runs are exempt.

## Hard rules

- Never commit raw downloaded CSVs (`data/raw/` is gitignored). Commit code and derived JSON only.
- No bookmaker prices, no paid services, no new data sources unless a task says so.
- Downloads: https://football-data.co.uk/ (no www), User-Agent
  `football-picks-v2 (+https://github.com/Podmorski/football-picks-v2)`, >= 1 s between requests,
  past seasons cached.
- Model inputs use matches before the fixture date; odds inputs are PRE-MATCH only. Use only the 22
  main divisions for round picks.
- A round file with picks is never edited except for settlement (`st`, `ht`, `ft`).
- Never leave `main` broken: pytest and `npm run build` green before each push.

## Architecture

1. **Download** — `python -m pipeline.run` fetches the 22 main divisions (E0-EC, SC0-SC3, D1-D2,
   I1-I2, SP1-SP2, F1-F2, N1, B1, P1, T1, G1) from 2015-16 onward (`pipeline/leagues.yaml`).
   Raw files stay in `data/raw/`; legacy league JSON, if built, goes to `data/raw/site/` and is
   never committed. The app covers these 22 main divisions only.
2. **Model** — `python -m pipeline.run_model` fits the odds-anchored Dixon-Coles goals engine per half,
   prices all 178 markets from one half-score grid, publishes `picks/YYYY-MM-DD.json`, settles rounds
   and writes `web/public/data/descriptive/<date>.json` and `markets.json`.
   `--settle-only` settles every eligible past round without publishing. `model.json` and `picker.json`
   are model artefacts read by the model runs.
3. **Engine** — `python -m pipeline.engine.run` freezes `web/public/data/engine/rounds/<date>.json`,
   settles them from current round statuses, writes `engine/results/<date>.json` for ranked markets,
   and rewrites `ledger.json`, `learning.json` and `index.json`.
   Frozen decisions are not overwritten except for the owner-directed 2026-12-19/20 replays.
   New rounds use engine-v5 from 2026-12-19. Stakes are computed from bankroll minus unresolved exposure.
   Live freeze only before the earliest kickoff minus 60 minutes; kickoff `HH:MM` is Europe/London.
4. **Web** — `web/` reads only `engine/index.json`, `engine/rounds/<date>.json`, `engine/ledger.json`,
   `engine/learning.json`, `engine/results/<date>.json`, `markets.json`, and `descriptive/<date>.json`
   (MatchStats). Markets reads the frozen focus ranking from `engine/rounds/<date>.json` and results
   from `engine/results/<date>.json`. No selection, ticket or bank logic exists in TypeScript; pages render
   frozen engine output. Phases come from `engine/index.json`, never a server-side today.

## Engine rules and constants

- Engine version `engine-v5` for rounds dated >= `2026-12-19` (`V5_FROM`), `engine-v3` from
  `2026-12-08` (`V3_FROM`) until then; earlier rounds (incl. the 5/6 Dec decisions) stay `engine-v2`.
  The 2026-11-28/29 decisions are frozen v1. Ledger and settlement handle v1-v5; v4 code remains for
  settlement and tests, but no frozen v4 round exists. On the owner instruction, the 2026-12-19/20
  v4 decisions were replaced by v5 replays, labelled `replayed` and provenance-checked against the Friday
  snapshot. `REPLAY_DATES` includes 2026-11-28, 2026-11-29, 2026-12-19 and 2026-12-20.
- v5 Focus: use the 116-market `pipeline/engine/allowed_markets.json` whitelist and fair odds
  1.80-6.90 for learning and selection, seeded from `focus_seed_v5.json`. Type score adjusts
  `learned_pc` by at most 0.05; ranking otherwise follows v4. Nested Double, Treble and 5-fold
  use the top 2, 3 and 5 learned chances, with 50/30/20 of the v4 stake pool; unavailable share
  is unbet. Tickets settle at the product of raw `1/p` prices. Singles remain unstaked.
- v4 Focus: learn from landed/lost rows with fair odds 1.50-2.90; residual is `landed - p` and
  score is residual sum / (n + 200). A bet type qualifies at n >= 60 and score > 0; candidate score
  is type score + type-by-league score. Candidates have fair odds 1.80-2.90; select at most 20, one
  per fixture. Seed from `pipeline/engine/focus_seed.json` (cutoff 2026-11-15); state adds rounds
  dated > cutoff and < T. Old hard checks are display-only for v4. Singles are listed but unstaked.
- v4 tickets: disjoint Double (2 legs, price 3.00-4.50), then Treble (3 legs, price 5.00-12.00),
  maximizing combined chance. Tickets-only bank: 1% of available bankroll at 0% drawdown, fading to 0.5%
  at >= 25%; split 60/40, unavailable share unbet. Settle at take-at price, product of `1/learned_pc`.
  Lab 2021-26 found no edge vs bookmaker prices, so "take at >= X" is a break-even guide, not a promise.
- Daily pool: every production market in `pipeline/markets.py`; HT-dependent markets need historical
  HT data in the division. The fair band (1.35-3.50) does the practical filtering; no family or
  goal-condition whitelist.
- Hard checks (never relaxed): fair odds 1.35-3.50; league lift >= 1.10; n >= 8 per team record;
  team estimate `te = mean(shrink(hr,hn), shrink(ar,an))`, `shrink(r,n) = (n*r + 20*lr)/(n+20)`,
  `|te - pc| <= 0.08`. Form is direction-aware: more-goals parts need last-6 >= 0.9 x last-12 and
  no under-2.5 streak >= 3 on totals; fewer-goals parts need last-6 <= 1.1 x last-12 and no
  over-2.5 streak >= 3; result-backed parts need backed-side points per game last-6 >= 0.9 x
  last-12; combined markets must pass every part. Neutral markets pass with 0 form points; last-6
  n < 4 is unavailable/neutral.
- Selection: chance-ranked (`pc` desc, then strength desc, then identity), one pass, caps only:
  total 20, 1 per fixture, max 4 per league, max 8 per family, Upside <= 4. No tier minimums;
  fewer than 20 is allowed. Strength = (pc-lr) + (0.08-|te-pc|) + form points. A guarded family is
  excluded from the pool.
- Raw chance (v3): rounds >= `V3_FROM` use row field `p` (raw model chance) wherever v2 used `pc`;
  picker factors no longer affect selection, tiers, fair odds, est price or edge. Every v3 pick stores
  `min_price = 1/learned_pc` and every v3 ticket stores `min_price = 1/combined learned chance` (the
  break-even price the web renders as "Bet at >= X.XX").
- Tickets are disjoint, built Sure -> Medium -> Lucky. Sure 1-3 legs, fair >= 1.60, leg pc >= 0.60.
  Medium 2-5 legs, fair 2.00-5.00, leg pc >= 0.50, no Upside legs. Lucky 2-8 legs, fair >= 5.00,
  leg pc >= 0.45. Choose max combined pc, min-leg pc, strength sum, fewer legs, identity.
- Bank: round budget 2.00% of available bankroll at 0% drawdown, fading to 0.50% at >= 20%; 60%
  singles split equally (evidence-gated when learning is active) and 40% tickets split 50/30/20.
  Unavailable ticket share is unbet. Bankroll/peak move once per round only when all singles and
  tickets are terminal.
- Singles edge = `learned_pc * est_price - 1`, with `est_price = (1/raw_pc) * 0.93`; positive edge uses `k = 0.25*edge/(est_price-1)`, stake capped
  at 1% of available bankroll; otherwise floor share; all singles scaled to the 60% budget.
- Bet-type guard: per family, n >= 300 and >= 10 dates and shrunk residual <= -0.03 excludes the
  family until it recovers. Guard state is written to learning.json and new decisions.
- Learning: version `engine-learning-v2` (family x raw-pc tier, adjustments from settled rows before
  the target date) for v2 rounds; version `engine-learning-v3-seeded` for v3 rounds, seeded from
  `pipeline/engine/learning_seed.json` (cutoff 2026-05-31, residual `landed - p`) plus settled rows from
  published round files dated > 2026-05-31 and < T. Both shrink by n/(n+200), cap at +/-0.05 and share
  the same gates (inactive below 50 rows or 10 dates; guard below 300 rows or 10 dates).
  `learning.json` also carries the check audit: every Daily-pool candidate re-scored with st/ht/ft
  stripped, grouped picked / passed_not_picked / failed_<check> with n, mean pc, landed and residual.
- Postponed: a pending/missing leg becomes void after round date + 1 day when another fixture in the
  same division is settled, or after round date + 3 days. Round files are never edited.

## Schedule (`update.yml`, UTC)

- Tue 10:00, 14:00, 16:00; Fri 15:00, 18:00, 21:00; Sat 05:00, 08:00; Sun 05:00, 08:00.
- Sun 12:00, 18:00, Mon 06:00/12:00, Wed 06:00/12:00 and Thu 06:00 are settle-only retries; every run also
  attempts every eligible past round. Round days are Tuesday, Saturday and Sunday.

## Owner actions

- Set `APP_USERNAME`, `APP_PASSWORD` and `APP_SESSION_SECRET` (>= 32 random chars) in Vercel; verify
  the custom login. Vercel Authentication remains an independent safety net until then.
- The `VERCEL_DEPLOY_HOOK` secret is unused and can be deleted from GitHub and Vercel.
