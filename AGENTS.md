# AGENTS.md — football-picks-v2 handover

Read this first. It is the durable context for any worker on this repo.

## Product

Private web app that, for each Tuesday, Saturday and Sunday round, ranks football bets by statistical
probability. It shows a probability-sorted picker: choose League and Bet (Any bet, a whole group, or
one market), sorted high-to-low, with a ticket builder and suggested 2-5 leg tickets. It is a
statistics app — probabilities, not certainties — covering every Mozzart market that can be settled
from half-time and full-time scores. Next goal: show Mozzart's actual price next to our fair odds.

## Locations

- Repo: `/home/nikola/code/Work/football-picks-v2` (GitHub `Podmorski/football-picks-v2`, PUBLIC, `main`).
- Python venv: `/home/nikola/.venvs/picks-v2` (Python 3.12). Node 24. Next.js app in `web/` (server mode;
  ordinary pages are statically prerendered).
- Live: https://football-picks-v2.vercel.app — Vercel project `football-picks-v2`, Root Directory `web`,
  GitHub connected (push to `main` deploys). Repo secret `VERCEL_DEPLOY_HOOK`: `update.yml` POSTs it
  after a data commit by `github-actions[bot]`. Never print secrets or tokens.
- v1 project `/home/nikola/code/Work/Betting` is READ-ONLY reference (on hold). Never modify it.

## Environment quirks

- No file-creation tool: create with `printf 'PLACEHOLDER\n' > path`, then fill with `edit_file`.
- Terminal cannot `cd` inside a command: use the working-directory option or
  `env -C /home/nikola/code/Work/football-picks-v2 ...`; git via `git -C <repo> ...`.
- No shell substitutions (`$VAR`, `$(...)`, backticks, `<(...)`).
- `npx vercel deploy --prod` is blocked; `--environment production` works. Do NOT bypass permission
  rules (no `--dangerously-skip-permissions` or similar) — if blocked, STOP and ask.
- Vercel CLI deploys must run from the **repo root** (Root Directory is `web`); running from `web/`
  fails with "Root Directory web does not exist". Use `VERCEL_ORG_ID`/`VERCEL_PROJECT_ID` from
  `web/.vercel/project.json` when there is no root link.
- Screenshots: screenshot capture is disabled and both screenshot workflows were removed. Do not
  recreate Playwright capture scripts, workflows or screenshot artifacts.

## Timing guards (no pushes)

- Sat/Sun 04:30-10:00, Fri 14:30-21:30 UTC. The step-0 price dispatches are exempt.

## Hard rules

- Never commit raw downloaded CSVs (`data/raw/` is gitignored). Commit code and derived JSON only.
- Mozzart prices are NEVER committed to the public GitHub repo.
- Downloads: https://football-data.co.uk/ (no www), User-Agent
  `football-picks-v2 (+https://github.com/Podmorski/football-picks-v2)`, ≥ 1 s between requests,
  past seasons cached.
- Model inputs use only matches before the fixture date; odds inputs use PRE-MATCH columns only
  (never closing columns `PSC*`/`AvgC*`/`B365C*`).
- Never publish a synthetic round to production. A round file with picks is never edited (only
  settled). An empty round file is replaced when fixtures appear.
- Never leave `main` broken: pytest and `npm run build` green before each push.

- No paid services, no new data sources unless a task says so.

## Owner decisions (do not reverse)

- No favourites flag or switch. No forced 1.70 floor. No 5-10 / 10+ bands on the dashboard.
- Stand-out, Best combos and By play views were removed; do not bring them back.
- Higher-paying bets are wanted; heavy short-priced favourites are not the goal.

## Architecture: data → model → calibration → ranking → round files → site

1. **Data** — `pipeline/download.py` + `pipeline/run.py` fetch 22 main football-data.co.uk divisions
   (E0–EC, SC0–SC3, D1–D2, I1–I2, SP1–SP2, F1–F2, N1, B1, P1, T1, G1) with HT scores and pre-match
   odds, seasons 2015-16 onward (`pipeline/leagues.yaml`). 16 "extra" leagues (`new/*.csv`) are
   FT-only, stats only, no round picks. Only divisions present in `fixtures.csv` get round picks.
2. **Model** — `pipeline/model/` per-division, odds-anchored Dixon-Coles goals engine per half
   (`goals_engine.py`); every market is priced from one half-score grid (`grid.py`). Tuning and
   decisions live in `pipeline/model/decisions.json` (half_life_days 365, k 20).
3. **Calibration** — `pipeline/model/empirical.py` computes league / home-at-home / away-at-away
   rates for all markets; `pipeline/model/ranking_backtest.py` fits a multiplicative factor per
   ranking × group × minimum-odds level, walk-forward, and writes `model.json`.
4. **Picker** — `pipeline/ranking.py` builds every one of the 178 markets per fixture with the model
   probability, league rate and a calibrated `pc` (group × 20-80% band, walk-forward from
   `pipeline/model/picker_backtest.py`; `picker.json` also carries the per-season factors). The
   dashboard sorts by probability and keeps "vs league usual" as a column. An odds floor (`?min=`,
   default 1.50) is applied to fair odds before the best-per-match pick; there is no >80% rule.
5. **Round files** — `picks/YYYY-MM-DD.json` (compact: fixtures once + array rows). Published and
   settled by `run_model.py`; future rounds carry every market. The already-published 21/22 Nov
   rounds are never edited; their all-market companions are `picks/<date>.full.json`, verified on the
   model fields (19,076/19,076 and 6,810/6,810 identical, 0 different).
6. **Site** — `web/` (Next.js server mode with static page prerendering) reads `web/public/data/*.json`. Best bets has two modes:
   **Daily best** (bet = Any) is a curated list of up to 12 unique fixtures with an actual frozen Mozzart
   price, actual odds ≥ 1.20, 0 < `pc` < 1 (from `row.pc ?? row.p`) and no correct score. It prefers the
   selected actual-odds band (`?band=`; default `1.70-2.30`, also `1.20-1.69`, `2.31-4.00`, `4.01+` and
   `all` = All 1.20+): per fixture take the highest pc inside the band, else the candidate nearest the
   band by absolute log-odds distance; rank in-band rows by pc then model EV, then outside rows by
   distance then pc/EV, identity last. A selected league reruns the same ranking and adds “Show all
   eligible games” (`?show=all`), which removes the 12 cap; every league with fixtures stays selectable
   with an “in band / fixtures” count. Legacy `?min=` links map to an actual-odds floor (`min=1.70` →
   `1.70+`, `min=any`/`1.20` → `all`). **Group or exact market** leaves Daily best: every eligible
   fixture with no probability, price, band or vetting gate; group shows one row per fixture by highest
   pc and lists every group option in opened details; an exact market shows every fixture for that
   market (including unpriced rows, sorted by pc, with fair odds and no actual-EV claim). Optional
   `?refine=` choices (`pc50`, `pc58`, `fair150`, `fair200`; default all) report the hidden row count and
   offer Show all. Reset restores All leagues + Daily best + 1.70–2.30 + the default round. Opened
   details retain neutral diagnostics and `MatchStats`; correct score stays hidden. On activated rounds
   the default All-leagues/1.70–2.30 list is read from the frozen private Daily-best file; league/band/
   Show all/group/exact-market views are exploration and never change that record. Explore keeps its
   older picker, and Value remains a separate experimental page. `/tickets` shows frozen automatic
   proposals first and browser-saved tickets second. `/` server-redirects to `/v3`; V3 primary
   navigation is Daily · Markets · Tickets · Performance with one theme control and logout. Legacy
   routes remain protected and accessible from footer links. Report and How-it-works label TYPE_RULE
   and the old inclusive 58% / fair-1.20 cohort as legacy research that does not measure the Daily-best
   list.
7. **Mozzart prices (private)** — `pipeline/mozzart/` fetches one pass per round (Sat 08:00, Tue
   16:00 UTC) into the **private** repo `Podmorski/football-picks-prices` (`rounds/`, `frozen/`,
   `record.json`, `usage.json`). The v2 hard cap is 90 requests/month; it refuses when the provider
   reports < 60 left. At build time `web/scripts/fetch-prices.mjs` clones the private repo over SSH
   (deploy key in Vercel env `PRICES_SSH_KEY`, `PRICED=1` in Production) and writes the gitignored
   `mozzart-prices.json` / `mozzart-record.json`. Prices are never committed to the public repo.
   The app has its own server-side login gate; Vercel Authentication remains an independent rollout
   safeguard until the owner supplies the three auth environment variables and verifies the custom gate.

## Schedule (update.yml, UTC)

- Tue 10:00, 14:00, 16:00 — Tuesday round retries; Wed 06:00, 12:00 — Tuesday settlement retries.
- Fri 15:00, 18:00, 21:00 — publish BOTH weekend rounds when their fixtures exist.
- Sat 05:00, 08:00; Sun 05:00, 08:00 — weekend retries.
- Sun 12:00, 18:00 — settle-only retries for Saturday and every earlier eligible round.
- Mon 06:00, 12:00 — settle only (Sunday, Saturday and every earlier eligible round), never publish.
- Round days are Tuesday, Saturday and Sunday; Friday is never a round day. Every run also attempts every
  eligible past round; missing football-data results stay Pending for the next retry rather than becoming void.
- `prices.yml`: Sat/Sun 05:00, 06:30, 08:00, 09:30; Tue 13:00, 14:30, 16:00, 17:30 — one pass per
  round. A round that already has a snapshot exits with 0 requests; fixtures kicking off within 20 min
  of the fetch are marked started and not priced.

## Current state

- Milestone 5b. Picker calibration factors are walk-forward per target season (2019-20..2025-26 +
  the live 2026-27 factors fitted on all prior seasons); `picker.json` exposes `season_factors` and
  the combo backtest uses them. The Record picker table was already walk-forward and is unchanged.
- Odds floor `?min=` (default 1.50) is applied to fair odds before the best-per-match pick; the
  Any-bet >80% rule is gone. Target-payout tickets (`?target=`, `?legs=`) replace the best 2-5
  suggestions; the combo backtest is per target × max legs, one ticket per round date across all
  divisions playing that date (walk-forward, floor 1.50), with a return 95% CI bootstrapped over dates.
- 21 Nov (122 fixtures, 19,076 rows) and 22 Nov (44 fixtures, 6,810 rows) are published; companions
  (`picks/*.full.json`) add 2,640 / 1,022 market rows and are verified on the model fields.
- Dashboard UI (5d): top 10 + Show all (N = matches), per-match view (`?match=`), per-leg/ticket
  results on target tickets, and "Suggested tickets — past rounds" with per-target tallies.
- Settle runs now also settle `picks/<date>.full.json` companions (the dashboard reads them), and
  `rebuild_index` ignores `*.full.json` (no duplicate rounds). The example round is restricted to the
  22 main divisions, so the FT-only extra leagues never enter picks, match lists or tickets.
- Prices (Sat 21 Nov): the scheduled Sat 08:00 `prices.yml` run did not fire (GitHub's scheduler
  delayed the Fri update runs to 23:26/02:00); the first kickoff was 10:30, under the 2 h guard, so it
  was not dispatched. The private store is empty, the prebuild embeds 0 snapshots, site 302.
- Prices (21 Nov): the 09:51 first pass was cut to 1 page by the rate-limit header
  (`X-RateLimit-Limit=1, X-RateLimit-Remaining=0, X-RateLimit-Reset=1` — 1 req/s). The client now
  waits/reset with up to 3 retries and ignores rate-limit signals as quota. A 10:06 completion fetch
  merged 93 priced fixtures (the first T1 price kept, new fixtures stamped 10:06), 29 unmatched,
  0 started; 20 pages, budget 21/90. Aliases were added for the 29 unmatched names (future fetches
  only; 21 Nov is not re-fetched).
- Vetting engine: `pipeline/vetting.py` has C1-C12 as pure checks (C7 a flag, never a filter) and a
  `DEFAULT_RULE` (C1 0.45, C2-C4, C6, C7 flag). The dashboard is now the live vetted list using that
  rule; the old picker UI is unused. **Cancelled**: the Stage A/B rule backtest and C9 (there is no
  xG/AxG in the football-data.co.uk CSVs; coverage is 0).
- `/explore` keeps the pre-M6 M4/M5 picker (filters, sorting, Show all, odds floor, match
  view, tickets, past-ticket results); the FIX TASK removed its main-list Mozzart labels. Top nav is
  "Best bets | Explore". The Best bets page has a "Minimum fair odds" dropdown (1.40/1.70/2.00, URL
  `?min=`, default 1.70) applied before the per-match best; on 21 Nov that gives 71/54/19 passing
  matches at 1.40/1.70/2.00.
- Record has "Record at Mozzart prices" (all passing / passing+value / any value; per round and
  cumulative; return at the Mozzart price with a CI bootstrapped over round dates). It is empty until
  settled rounds carry frozen prices. Both `vetted_record.py` and `value_record.py` key prices by
  `(round_date, div, home, away, market)`, so a repeated fixture uses only its own round's snapshot;
  historical snapshots are used as-is (no migration or refetch).
- Production is private (Vercel Authentication; 302), priced (`PRICED=1` + read-only `vercel-read`).
- 262 tests passing. `npm run build` green (50 pages).
- Rounds fixes (21 Nov): `web/lib/vetted.ts` is now the single selection used by Best bets and
  `/rounds` (`DEFAULT_RULE`, min fair 1.70, one passing pick per match, highest probability).
  `/rounds` dedupes by date, reads the `*.full.json` companion first (the page does), and shows
  "Results pending" until a row is landed/lost. `index.json` was regenerated (3 rounds, one per
  date). Under that rule the 14 Nov example is 10 of 26 landed; 21 Nov is 70 passing picks, all
  pending; 22 Nov is 19 passing, all pending. The old "13 of 15 landed" was the 14 Nov example
  under the superseded top-15/pc>0.8 rule.
- Mozzart surfaces: Best bets and Explore no longer show the Mozzart price, vs-fair label, red
  flags, "Only where Mozzart pays..." toggle or C7 tick on the main lists. The price appears only
  in the tap-open details (Best bets card details, Explore row expansion, per-match drill-down).
  Price fetching and "Record at Mozzart prices" are unchanged. `tests/test_explore.py` pins the new
  `Picker.tsx` hash; the pin was updated because this task required the Explore label cleanup. The
  ticket calculator at the bottom of a page is treated as an opened detail surface and still shows
  combined Mozzart/payout.
- Screenshots (removed 1 Dec): screenshot capture is disabled. The public `screens.yml` and the
  private priced-screens workflow were removed, every screenshot workflow run and artifact was
  deleted, and no screenshot task or review requirement exists. Do not recreate Playwright capture
  workflows, `web/scripts/screens.mjs`, `web/screens/`, or local screenshot output.
- Task 8 (21 Nov): Correct score is hidden from the Best bets and Explore UI (dropdowns, lists,
  match views, tickets) but stays in `markets.py` / `markets.json` and Record history.
  `web/lib/vetted.ts` exposes `isHiddenMarketId` (prefix `CORRECT_SCORE:`) and both pickers filter it.
- Two historical rules remain defined for research/Value/legacy code: `ANY_RULE` (alias of
  `DEFAULT_RULE`) and `TYPE_RULE` (used when
  a group or one market is chosen). TYPE_RULE has no probability floor and no minimum odds: lift
  `p >= usual x 1.25` and `p >= usual + 3 pts`; home-at-home and away-at-away records each >= usual
  with n >= 8; `|model - empirical| <= max(5 pts, 0.25 x p)` where empirical is the team-based count
  estimate (home-at-home and away-at-away, each shrunk to the league usual by n/(n+20), then
  averaged), not the league usual; `fair <= 6.00`. The two definitions live in
  `pipeline/vetting.py` (`type_evaluate`) and `web/lib/vetting.ts` (`evaluateTypeCandidate`).
  `lift = pc / league usual` and is displayed only. A group shows one passing bet per match with the
  highest probability, a single market every passing fixture; both sort by probability. Strong under
  TYPE_RULE is the top third (`ceil(n/3)`) of the displayed passing rows; under ANY_RULE it stays
  probability >= 55%. The min-fair-odds selector is hidden when a type rule is active.
- Bet dropdown counts (Best bets): each group and single-market option shows the number of matches
  passing TYPE_RULE for the current round + league, e.g. `HT/FT (36)`. Zero-count options stay
  selectable and show the empty state plus up to 3 closest candidates with the failed check and value.
  Counts reflect the min-fair dropdown (default 1.70). On 21 Nov (all leagues) the group counts are
  Combos 45, HT/FT 46, Goals 18, BTTS 14, Half-time 45, Team goals 54, Result & double chance 31.
- `/report` (49th page) shows: (a) the TYPE_RULE group backtest from
  `web/public/data/type_backtest.json` (walk-forward goals model and empirical rates before every round,
  calibration from `picker.json` season factors, seasons 2019-20..2025-26, one pick per match per group
  by highest probability, return at fair odds, 95% CI over round dates, 2000 resamples, seed 20261025);
  (b) current Best bets 58% Any-bet results per settled round and cumulative from
  `web/public/data/best-bets-record.json`, rebuilt by `pipeline/report.py` after every `run_model` pass:
  passing, settled, landed, pending and expected; legacy TYPE_RULE/ANY_RULE cohorts are research only;
  (c) Record at Mozzart prices (cumulative aggregates from `mozzart-vetted-record.json`) and price
  status (per-round priced/matched/unmatched, monthly requests vs 90, last price run) from
  `mozzart-status.json`, both embedded only in the priced build; (d) a Last updated time; (e) Value
  tracking from `value-record.json`. Top nav is Best bets | Value bets | Explore | Report. Regenerate the TYPE_RULE table with half-life 365 after picker factors
  change:
  `python -c "import json; from pathlib import Path; from pipeline.config import RAW_DIR, WEB_DATA_DIR, load_divisions, load_extras; from pipeline.run import cached_seasons; from pipeline.run_model import load_by_division; from pipeline.model import type_backtest; d=load_divisions(); by=load_by_division(RAW_DIR,d,load_extras(),cached_seasons(RAW_DIR)); f=json.loads((WEB_DATA_DIR/'picker.json').read_text())['season_factors']; type_backtest.write({l.code: by.get(l.code,[]) for l in d}, 365.0, WEB_DATA_DIR/'type_backtest.json', f)`.
  Explore keeps its M4/M5 picker behaviour; only the correct-score removal applies there.
- Reporting: weekly reporting is automatic via `/report` (rebuilt by every `run_model` pass, including
  the Monday settle); screenshot capture is disabled.
- Cards/colours (21 Nov): Best bets cards and opened details have no check ticks or condition chips;
  Strong/Possible are neutral badges. Green is used only for Landed, red only for Lost, grey for
  Pending/Void (Best bets and Explore). The Value badge is amber; min play text is neutral.
- Task 9 (21 Nov): agreement "empirical" is the team-based count estimate (`team_empirical` in
  `pipeline/vetting.py`, `teamEmpirical` in `web/lib/vetting.ts`): home-at-home and away-at-away, each
  shrunk to the league usual by n/(n+20), then averaged. C4 and T4 use it; card details label it
  "team empirical". Before/after group counts on 21 Nov (league usual -> team empirical, no min fair):
  Combos 27->51, HT/FT 23->55, Goals 11->20, BTTS 9->14, Half-time 37->53, Team goals 41->64,
  Result & DC 24->51. With the default min fair 1.70 the dropdown counts are 45/46/18/14/45/54/31.
- Min fair odds is shown in every Bet view (Any, group, single market): 1.40/1.70/2.00/2.50, URL
  `?min=`, default 1.70, applied before the per-match best; dropdown counts reflect it. Dropdowns are
  full width on mobile; round buttons are oldest-left; /report says "Walk-forward over
  2019-20..2025-26" and footnotes "highest probability".
- Min play: `min_play = ceil_2dp(1.05 / p)` (floating-point-safe epsilon). Every Best bets card and
  Explore row shows "Play only at odds >= X.XX"; the opened card adds "needs N in 10 at that price;
  our chance P%". Neutral colour. Value rows are those with Mozzart >= min_play.
- Value bets (`/value`, top nav "Value bets"): Mozzart snapshot price >= min_play, team records and
  agreement pass, fair <= 6; one per match by highest edge `price x p - 1`, sorted edge. Amber Value
  badge. The Best bets ticket builder has "Value legs only" (default ON) and shows combined min play.
- Value tracking: `pipeline/mozzart/value_record.py` runs in `update.yml` after `run_model` (the
  workflow checks out the private store as `prices-private`). It writes
  `web/public/data/value-record.json` (aggregates only): bets, landed, needed (sum 1/price), profit
  units, return, 95% CI over round dates (2000, seed 20261025), split by group and odds band, cumulative
  profit series. `/report` renders it. It is empty until the 21/22 Nov settle. The settled cohort matches
  the web `selectValue` exactly: t3 team records, t4 agreement and t6 fair <= 6; t1 lift is not required
  and the UI min-fair dropdown is not applied; min_play and fair <= 6 apply, one per match by highest
  edge, sorted by edge.
- Task 11 (21 Nov): fixed two reporting defects. (a) `value_record.py` selected the complete TYPE_RULE
  (including t1 lift) while the web Value selection used only t3/t4/t6; the pipeline now matches the web
  contract (t1 not required, no min-fair dropdown, min_play + fair <= 6, one per match highest edge,
  sorted edge). (b) both `value_record.py` and `vetted_record.py` keyed prices by fixture/market without
  the round date; both now key by `(round_date, div, home, away, market)`. Tests in
  `tests/test_value_record.py` and `tests/test_vetted_record.py` include the web contract source check,
  t1=false inclusion, each required-check exclusion, min-play/fair-cap exclusions, one-per-match/edge
  ordering, pending/void/unpriced semantics and two-date price isolation.
- Task 12 (21 Nov): Best bets and Value distinguish loading, fetch failure, unpriced build, no snapshot
  for the active round, snapshot-but-no-qualifying bets, and available bets. Best bets stays usable
  without prices; the price state is a separate note, and league/group counts depend only on round +
  markets, not prices. Round headings/labels/kind come from the active client round via `roundMeta`
  (including a directly linked example not in the buttons); page h1s are generic (`Best bets`,
  `Value bets`, `Explore`). Empty states are factual (no candidates / none at the minimum fair odds /
  `0 of N candidates passed` with `Highest-probability candidates that failed`). Strong/Possible
  definitions sit beside the Best bets list. How-it-works, Record and Report copy is current
  (Tuesday/Saturday/Sunday, division coverage, minimum playable odds, Mozzart snapshots, unproven
  Value); Report's single TYPE_RULE research table is labelled before the UI minimum-fair filter,
  highest probability and fair-odds returns. ComboRecord's Mozzart footnote is conditional.
- Validation limits (21 Nov): local Playwright remains blocked by the four missing system libraries.
  The state/round-identity/label contracts are source- and build-tested and captured in the private
  priced screenshots; delayed-fetch, keyboard, mobile interactions, the Ranked/Strict toggles, the
  all-options match details and the odds reset were not exercised locally.
- Task 13 (21 Nov): Best-bets group/single-market views are market-first. Ranked — all candidates is
  the default; Strict checks only is optional and is the existing TYPE_RULE exactly. Ranked applies
  only league + visible minimum odds, then group one-per-match by highest displayed probability /
  single market every eligible fixture, sorted by probability; no TYPE_RULE gate. Correct score stays
  hidden. Strong is probability >= 55% in every Best-bets view (top-third removed). The min control has
  Any odds; group/market default any odds when the URL has no min, Any bet defaults 1.70, explicit
  numeric minima are preserved. Counts follow league + mode + min odds; min-odds zero shows the
  available count and Show all odds; strict zero shows Show ranked candidates and the
  highest-probability failed checks. Opened group details list all Ranked (or strict-passing) options
  per match, plus neutral diagnostics (league usual/lift, team records, team empirical/agreement, fair,
  Pass / Does not pass). Report's TYPE_RULE table is the STRICT_checks cohort, not Ranked; Ranked
  profitability is not established.
- Task 14 (21 Nov): the complete Ranked/Strict walk-forward audit is
  `pipeline/model/ranked_backtest.py`, with synthetic contracts in `tests/test_ranked_backtest.py` and
  aggregate-only output in `web/public/data/ranked_backtest.json`. It uses the same 22 divisions,
  2019-20..2025-26, Tuesday/Saturday/Sunday rounds, half-life 365, pre-round goals/empirical fitting and
  `picker.json` target-season factors as the TYPE_RULE backtest. Displayed probability is calibrated `pc`
  (raw p × group/band factor, clipped to .001-.999), fair is `1/pc`, and raw p is used only by t4. Any odds
  means no floor. Strict reproduced every compared field in `type_backtest.json` exactly before the file
  was written. Ranked is one highest-pc candidate per match; Strict is one highest-pc passing candidate;
  the separate rejected diagnostic is EVERY settleable visible candidate failing Strict before selection,
  not a strategy or paired causal cohort. Return CIs use 2000 date-cluster bootstrap draws, seed 20261025.
  Full run: 9m03s, Strict parity exact; 42,904/42,939 eligible fixtures per group depending on HT coverage.
  Strict fixture coverage is Combos 37.98%, HT/FT 42.30%, Goals 13.96%, BTTS 4.37%, Half-time 34.59%,
  Team goals 43.24%, Result & DC 36.17%. Ranked landed/predicted is respectively
  .5893/.5883, .6814/.6821, .9353/.9324, .8077/.8115, .8865/.8872, .8035/.7994, .7724/.7717;
  Strict is .5011/.4922, .5366/.5373, .4043/.3987, .3601/.3739, .5510/.5483, .5487/.5489,
  .6094/.6027. The rejected candidate cohorts are 94.75%-99.28% of eligible candidates by group and
  their predicted-minus-landed differences range from -0.88 to +0.17 percentage points. Strict therefore
  removes substantial coverage without a consistent calibration improvement; this is descriptive, not a
  causal or profitability conclusion. Non-exclusive t1/t3/t4/t6 counts, fixture counts, sample sizes,
  outcomes and all fair-return CIs are in the JSON; t1 and t3 are the broadest checks, and overlaps matter.
  All 31 visible HT/FT-group markets are reported separately as secondary exploratory cohorts, including
  zero-selection Strict markets and small-sample warnings. Seven have zero Strict selections; the Strict
  HTFT_COMBO:X-1&ng, X-2&ng and HTFT_DC:X2-1X cohorts have only 44, 2 and 30 selections. Do not cherry-pick
  the positive fair-return tails across these multiple comparisons. HT/FT realised historical return is
  not measurable from current data.
  Exact historical actual-bookmaker mappings are only RESULT:1/X/2 -> Bet365 PRE-MATCH B365H/D/A,
  GOAL_RANGE_FT:3+ -> B365>2.5 and GOAL_RANGE_FT:0-2 -> B365<2.5. No average/closing/similar-market or
  Mozzart substitution. No primary Ranked cohort has a mapped selected row, so its realised return is
  unknown. Strict Goals has 1,487 priced of 5,996 selections (24.80%), actual-subset return +0.68%,
  95% CI -2.96%..+4.49%; Strict Result & DC has 4,639 of 15,531 (29.87%), -3.05%, CI -5.69%..-0.18%.
  These are priced subsets, not whole-group realised returns. Other markets lack exact historical prices.
  Fair-odds return is model-price accounting, never evidence of positive expected value by itself.
  Regenerate the complete audit (no season/division shortening) with
  `/home/nikola/.venvs/picks-v2/bin/python -m pipeline.model.ranked_backtest` from the repo root. It refuses
  to write if Strict parity differs. The site does not read `ranked_backtest.json`; no selection, rule,
  threshold, UI, workflow, price or existing generated-data behaviour was changed.
- Task 15 (22 Nov): automatic next-day settlement uses `run_model --settle-only` and the shared
  `settle_round_files` path for every eligible past round and its `.full.json` companion. Only `st`, `ht`
  and `ft` may change; same-day/future rounds are never settled, real rounds are never regenerated as
  examples, and `pipeline.run` preserves existing team `upcoming` predictions until a normal publish run
  replaces them. Missing football-data results stay Pending (`SOURCE PENDING`) for the next retry; an
  available FT result can still void only HT-dependent rows. Source-backed rows still Pending after a
  pass alert/fail, including partial settlement. Index, public Record/Report and the workflow's Value
  record use the existing rebuild/commit/deploy-hook path. New settle-only cron retries are Sun 12:00
  and 18:00, Mon 06:00 and Wed 06:00/12:00 UTC; Mon 12:00 remains settle-only and every other update
  also attempts every earlier eligible round. Focused schedule/settlement/alert tests: 15 passing.
  Full validation: 281 pytest tests passing; `npm run build` green (50 pages).
  Live verification after the Sunday guard: the normal download made 39 requests and refreshed all 22
  current-season main files, but the latest main-division result date was still 16 Nov with no 21 Nov
  results. Saturday therefore changed 0 landed / 0 lost / 0 void and left all 40,792 main+companion
  rows Pending across 122 fixtures. No timestamp-only data commit was made; Sun 12:00/18:00 remain
  the next trusted retries.
- Task 16 (22 Nov): opened match details now show descriptive HT/FT history from
  `pipeline/descriptive.py`, generated as sidecars in `web/public/data/descriptive/YYYY-MM-DD.json`.
  Cutoff is strict: completed matches before the fixture date only; same-day/later results and missing FT
  rows never count. Each team gets overall and venue-specific last-6/last-12 windows with actual n
  (never padded), W/D/L, goals and per-match rates, 3/1/0 points, BTTS and over-2.5 frequencies, FT/HT
  `1/X/2` frequencies (historical match perspective) and all nine HT/FT frequencies (HT-applicable n).
  Streaks run from the most recent completed match backwards and are 0 when the latest result does not
  satisfy: win, unbeaten, winless, losing, drawing, BTTS, no-BTTS, over-2.5, under-2.5, overall and
  venue-specific. H2H covers prior loaded main-division league meetings: total n and current-home W/D/L,
  goals, BTTS/over-2.5, plus up to 6 recent dates/scores; reversed home/away meetings use the current
  home perspective. No H2H and n=0 rates are available-data states (`null`), never zero chances.
  Sidecar schema is `schema_version: 1`, `definitions_version: descriptive-v1`, with no generated
  timestamp; identical inputs produce byte-identical JSON. `run_model` backfills every indexed round
  after settlement and before index/report rebuilding, so published round files and companions are read
  only and never modified. Coverage: 14 Nov 48 fixtures, 21 Nov 122, 22 Nov 44. `MatchStats.tsx` is the
  single shared component embedded only inside opened details in Best bets and Explore, with independent
  loading/error/unavailable states. Frequencies are labelled historical, not calibrated chances. No
  probability, Ranked/Strict, dropdown, ticket, price, settlement, ranking or filter behaviour changes;
  these statistics do not currently influence rankings.
- Task 17 (23 Nov): 23 additional score-settleable candidates are defined research-only in
  `pipeline/model/additional_markets.py`; they are NOT registered in `markets.py`. Nineteen are unique;
  four requested HT/FT+BTTS candidates (`1-X&gg`, `1-2&gg`, `2-1&gg`, `2-X&gg`) are logically exact
  duplicates of existing `HTFT:1-X`, `1-2`, `2-1`, `2-X` and are excluded from the augmented registry.
  The impossible NG counterparts remain absent. Candidate ids use existing groups only: HT/FT or Combos.
  Catalogue evidence uses the existing read-only v1 Mozzart snapshot dated 24 Sep 2026; no private
  checkout was available locally and no Mozzart request or budget was used. Snapshot-confirmed are
  `RESULT_AND_BTTS:1&gg`, `2&gg`, `DC_AND_BTTS:1X&gg`, `X2&gg`, `BTTS_AND_GOALS:GG&3+` and
  `HTFT_AND_GOALS:X-X&3+`; the other 17 remain unconfirmed or technically blocked. The full
  walk-forward audit in `pipeline/model/additional_market_backtest.py` uses the same 22 divisions,
  2019-20..2025-26, round schedule, half-life 365, pre-round goals/empirical fitting and existing
  target-season picker factors, without refitting or closing odds. It writes aggregate-only
  `web/public/data/additional_markets_backtest.json` (29,398 bytes): every candidate's selections,
  dates, landed/raw-pc calibration, median fair odds, fair return and 2000-date bootstrap CI, plus
  descriptive Ranked-group impact. Full run: 5m43s, 303 MiB peak, 23/23 candidate cohorts. All candidates
  have 42,904 or 42,939 selections over 891 dates and are not small-sample. Combos selection changes on
  2,904/42,939 fixtures (6.76%; additional winners `NG&0-2` 2,882, `1X&ng` 20, `X2&ng` 2); HT/FT changes
  none. Changed selections: current landed .4735 / mean pc .4642; augmented .4793 / .4965. This is
  descriptive, not an improvement or profit claim. Every candidate's realised historical bookmaker
  return is not measurable from current data. Positive fair-return tails are multiple comparisons and
  must not drive activation. Nothing is activated in rounds/UI; production selections, rounds,
  calibration, prices, workflows and existing backtests are unchanged. Regenerate with
  `/home/nikola/.venvs/picks-v2/bin/python -m pipeline.model.additional_market_backtest` from the repo
  root. Activation still requires current-catalogue confirmation and owner review.
- Task 18 (23 Nov): Phase A fresh trusted download still found no 21/22 Nov results; latest source dates
  reached 18-20 Nov only. Both rounds remain SOURCE PENDING (40,792 + 14,642 main+companion rows), 0
  landed/lost/void. Scheduled Sun/Mon settle runs fired and completed settlement, private checkout,
  Value record, data commit and deploy; the cause is football-data absence, not matching or CI.
  Best bets now follows the unified inclusive 58% contract above. Report's Best-bets record is rebuilt
  from the exact 58% Any-bet selection; TYPE_RULE remains legacy research only. Automatic tickets live
  in the private store at `proposals/YYYY-MM-DD.json`, frozen once from the first usable snapshot
  identity (`round_date` + `fetched_at`) and never regenerated. They use production markets only,
  `pc >= 0.58`, one highest-pc priced leg per match, no correct score, and no started fixtures. The three
  proposals are 2 best games, Around 3.00 (2.70-3.30) and Around 5.00 (4.50-5.50), each 2-5 legs except
  best-2 exactly two; band failures use closest actual odds without threshold relaxation or filler.
  Combined probability is the pc product (model estimate); actual odds are the product of frozen prices.
  Flat allocation is 50/30/20 units; unavailable allocations remain unbet. Adaptive policy v1 is
  quarter Kelly, 1% ticket cap, 2% round cap, half stakes at >=10% drawdown, zero at >=20% until a new
  bankroll high, with previous unresolved exposure reserved. Stakes/policy/state are frozen with each
  proposal. Paper settlement uses round-file leg outcomes: any lost leg loses, pending waits for every
  terminal leg, void legs are 1.00, all-void returns stake. Public aggregate is
  `web/public/data/proposed-tickets-record.json` and contains no actual prices; private proposals are
  preloaded only into priced builds as gitignored `proposed-tickets-private.json`. Public and unpriced
  builds show an explicit unpriced state. The price CLI calls `ensure_proposals` after an existing/first
  snapshot with no extra requests; update.yml rebuilds the aggregate. No proposal history is backfilled.
  No Task-17 candidate is active. Full validation: 325 pytest tests passing; `npm run build` green
  (50 pages). Live proposal generation was not exercised because no private checkout was locally
  available; synthetic lifecycle tests cover it. The next loaded future round date was 24 Nov with zero
  fixtures, so no future proposal round was yet eligible.
- Task 19 (23 Nov): read-only audit independently reproduced the 14 Nov 58% Any-bet selection:
  48 passing, 45 landed, 0 lost, 3 Void. It also found `pipeline/report.py` was reporting those Void
  rows as Pending. The fixture had been generated retrospectively after the round; model inputs still
  use a strict pre-fixture cutoff. 44/48 selected plays were `GOAL_RANGE_FT:1+`; median fair odds
  ~1.055. A fresh football-data check (22 current files + fixtures, required UA/spacing) found no
  21/22 Nov result rows and latest results on 16 Nov, while fixtures.csv held 166 rows for those
  dates. v1's result path still uses football-data for core leagues; its widened-league fallback uses
  The Odds API final scores only; PulseScore is odds, not results. API-Football raw fixtures expose
  HT/FT score fields but v1 only persisted fixtures and its free plan has a ±1-day date gate.
- Task 20 (23 Nov): corrected Void semantics in `pipeline/report.py`: `lost` and `void` are explicit,
  `settled = landed + lost`, `pending = passing - landed - lost - void`, and reconciliation is asserted.
  The generated record now shows 14 Nov Passing 48, Landed 45, Lost 0, Void 3, Pending 0; 21/22 Nov stay
  Pending. Report labels the row exactly “Retrospective example generated after the fixture; not
  forward performance” and includes the 44/48 goal-range and ~1.055 median-fair context. A separate
  deterministic public dataset `web/public/data/retrospective-tickets.json` is generated by
  `pipeline/retrospective_tickets.py` for 14/21/22 Nov (`retrospective-model-fair-v1`): production
  rows, pc>=0.58, no correct score, one highest-pc leg per match, model-fair 2-best/Around3/Around5,
  flat 50/30/20 only, no adaptive ledger and no Mozzart prices. Every round/cumulative block states
  “Retrospective simulation — generated after the round; not a frozen pre-match recommendation.” and
  “Model-fair odds — not realised bookmaker returns.” My tickets shows this separately from forward
  actual-price proposals and defaults to retrospective when no forward proposal exists. The update
  workflow runs retrospective `settle`, which updates statuses only and never regenerates legs.
  Proposal readiness marker is `proposal-readiness-v1`, activation date **2026-11-24**. Snapshot-backed
  rounds on/after that date require a valid 3-proposal private file; the price CLI returns 3, aggregate
  CLI returns 2, and priced prebuild throws actionably when it is missing. Rounds without fixtures or a
  usable snapshot, and pre-activation snapshots, are exempt. Public proposal-record fetch failures are
  visible in My tickets. The capped API-Football diagnostic made exactly 2 requests: 21 Nov was
  rejected by the free-plan date gate; 22 Nov returned “Page field do not exist” because the probe sent
  page=1 on its first request. No retry was made; quota headers were limit 100 / remaining 99. The probe
  first-page request is fixed for any future owner-approved run, but no HT/FT coverage was obtained and
  no settlement integration exists. API-Football licensing docs still return HTTP 403. Probe summarisation
  does not require a local `fixtures.csv`, so public CI passes without gitignored cache data. Full
  validation: 340 pytest tests passing; `npm run build` green (50 pages).
- Task 23 (23 Nov): Phase 1 of the daily Best-bets work. `web/lib/dailyBest.ts` is the pure Daily-best
  contract (Node-type-stripping friendly, type-only imports): `parseBand`, `legacyMinToBand`,
  `inBand`/`bandDistance`, `dailyPool`, `chooseOnePerFixture`, `selectDaily`, `visibleDailyRows`,
  `selectGroupRows`, `selectMarketRows`, `applyRefinement`, `decodeRankRows`. `VettedList.tsx` now uses
  it: default Daily best (≤12 unique priced fixtures, actual odds ≥ 1.20, band 1.70–2.30), league +
  Show all, group/exact-market unrestricted views, opt-in refinements with hidden counts, Reset, and
  daily card arithmetic (actual odds, break-even 1/p, model EV p×o−1). No 58%, ANY_RULE, TYPE_RULE,
  Strength/Value badge or probability/odds gate remains in Best bets. `/rounds` keeps its frozen tally,
  relabelled legacy research; Report and How-it-works label the 58% cohort as legacy and not the
  current Daily-best record. `tests/test_daily_best.py` runs the TypeScript module under Node 24 and
  pins band selection, the 1.20 floor, the 12-unique cap, nearest-band fill, All 1.20+ ordering, exact
  HTFT:X-1 inclusion (12/12 E3 fixtures on 21 Nov, all pc < 58%, all unpriced locally), group options,
  refinements, Reset and legacy labels. Explore/Picker, forward proposals, MEL-v1, ticket construction
  and published-pick reconstructions are untouched. This supersedes the 58% Best-bets defaults in
  Tasks 18 and 21 Phase 4; their pipeline records stay frozen as legacy research. Phase 2 (forward
  Daily-best performance record) is not started.

- Task 24 (23 Nov): Phase 2 automatic tickets use `ticket-construction-v3` (proposal schema 3,
  evaluation `ticket-construction-v3+mel-v1`). Order and labels: **High-probability** (2–3 legs, no
  combined-odds target, highest combined pc then model EV then fewer legs then identity),
  **Around 3.00** (1–3 legs, 2.70–3.30, floor 2.00), **5–10 combo** (3–5 legs, 5.00–10.00, floor
  3.00). The candidate pool is the full priced production menu with exact frozen actual prices,
  unstarted fixtures, no correct score, 0<pc<1 and odds>1; no 58% or vetting gate. Individual prices
  relax only as far as needed: every leg >=1.20 (preferred), then >=1.10
  (“preferred individual-odds floor relaxed to 1.10”), then any >1.00
  (“individual-odds preference relaxed below 1.10; lowest available prices used”). Band fallbacks:
  preferred band; outside band by nearest boundary log-distance above the floor; otherwise highest
  actual combined odds. Redundant flags: `band`, `band_message`, `achieved_odds`,
  `individual_price_tier`, `individual_floor_relaxed/message`, `overlap_relaxed/message/level`.
  Availability: High-probability needs 2 distinct priced fixtures, Around 3.00 needs 1, 5–10 needs 3;
  otherwise the precise reason is stored and the flat allocation stays unbet. Cross-ticket overlap is
  soft: no fixture reuse, then exact shared legs only (at most one shared leg per pair, no fixture in
  all three), then recorded “cross-ticket overlap relaxation”. Different markets from the same fixture
  are unsupported dependence: flat proposals stay, but all new MEL stakes are zero with reason
  “unsupported same-fixture dependence”; exact shared legs remain supported. MEL-v1 formulas are
  unchanged (the no-forced-Kelly diagnostic now caps a single ticket’s total at its 1% ticket cap).
  v2/v3 ledgers are separated by `schema_version`: aggregation, adaptive replay, policy state, forward
  proposals and forward validation read schema 3 only; schema-1/2 proposal files remain readable and
  are never regenerated (`ensure_proposals` returns an existing frozen file unchanged).
  `ticket_construction.construct` and `CONSTRUCTION_VERSION` stay frozen at v2 for
  published-pick reconstructions; new proposals call `construct_v3` and `CONSTRUCTION_VERSION_V3`.
  `PROPOSAL_ACTIVATION_DATE` remains 2026-11-24; the first eligible round with a frozen schema-3
  proposal starts the v3 evaluation. Full validation: 432 pytest tests; `npm run build` green (50
  pages). Public forward aggregates (`proposed-tickets-record.json`, `forward-proposals.json`,
  `forward-validation.json`, `preregistration.json`) are regenerated by the next `update.yml` pass.

- Task 25 (23 Nov): Phase 3 freezes the default Daily-best list as `daily-best-v1`.
  `pipeline/daily_best.py` mirrors the Phase-1 TypeScript selection exactly: All leagues, actual
  odds 1.70–2.30, priced and unstarted production markets, 0<pc<1, actual odds >=1.20, no correct
  score, no 58%/vetting/EV gate; per fixture highest pc in band else nearest boundary by log-odds
  distance; global in-band pc/EV then outside distance/pc/EV; 12 unique fixtures; ties by pc, model
  EV, deterministic division/home/away/market identity. Private storage is
  `prices/daily-best/YYYY-MM-DD.json` with the frozen ordered identities, each pc and actual price,
  snapshot identity, eligible counts and fallback metadata. `daily-best/activation.json` is written
  when the feature first becomes operational (`marker: daily-best-v1`, `activation_date:
  2026-11-23`); the first eligible round is 2026-11-24. Pre-activation snapshots are exempt and not
  backfilled; after activation a missing frozen file fails the price CLI (return 4) and the priced
  prebuild with an actionable error. Existing files are returned byte-identically and later snapshots
  never change them. Settlement uses the round-file `st` outcomes with one unit per pick: landed returns
  the frozen actual odds, lost 0, void 1, pending excluded from settled staked/returned/net and shown
  as pending exposure. `pipeline/mozzart/cli.py` freezes after proposals; `update.yml` runs
  `pipeline.daily_best aggregate` to write the price-free public `web/public/data/daily-best-record.json`
  (per-round and cumulative counts, expected landed, staked/returned/net/ROI, pending exposure,
  market-group and in-band/fallback splits). Actual-odds/model-EV aggregates appear only after 10
  settled picks; the whole-round bootstrap 95% interval (2000 resamples, seed 20261025) appears only
  after 30 settled rounds, otherwise “insufficient forward rounds for an interval”. The priced
  prebuild writes gitignored `web/public/data/daily-best-private.json`; unpriced builds show an
  explicit unavailable state. On a frozen default round `VettedList.tsx` renders the frozen rows in
  frozen order and uses their frozen pc/price; league/band/Show all/group/exact-market views are
  labelled exploration and never alter the record. Pre-activation rounds show a preview labelled
  “pre-activation preview; not part of the forward record”. Report adds “Daily best — forward
  actual-price record” and keeps the 58%/1.20 cohort under legacy research. `/rounds` shows the frozen
  tally for activated rounds and legacy/example semantics otherwise. `tests/test_daily_best_record.py`
  pins TypeScript/Python identity-and-order parity, band/cap selection, freeze immutability, activation
  exemption/actionable missing files, landed/lost/void/pending arithmetic, pending exclusion, the
  30-round interval threshold, exploration isolation and price-free public JSON. Full validation: 443
  pytest tests; `npm run build` green (50 pages). The committed public record is empty with
  `activation: null` until the first 2026-11-24 private snapshot is frozen and the next `update.yml`
  pass runs.

- Failure alerts: `pipeline/alerts.py` makes `update.yml` fail when a round has fixtures but nothing was
  published or settling found results but changed nothing (return 3 from `run_model`), and makes
  `prices.yml` fail when a price fetch priced < 50% of fixtures (return 5 from the CLI). `prices.yml`
  commits the private store with `if: always()` so a failed pass is still recorded; the deploy hook
  runs only on success.

- Task 21 Phase 3 (23 Nov): MEL-v1 is the frozen paper staking policy in `pipeline/bankroll.py`
  (`POLICY_VERSION = "mel-v1"`). At round start B is settled bankroll, H peak, D=(H-B)/H,
  U unresolved prior stakes, A=max(0,B-U), m(D)=max(0,1-D/0.20), S=A*(0.0025+0.0175*m(D));
  that is 2.00% at 0% drawdown, 1.125% at 10%, 0.25% at 20%+. A=0 is a solvency exception with no
  new stake. Displayed pc is unchanged. Each leg gets a separate q from its group x pc-band cohort: per-
  round-date mean residual y-pc, block-bootstrap 10th percentile capped at zero, fallback -0.05 when
  fewer than 30 prior contributing dates exist. q and cohort are frozen on the leg. Binary pre-match
  scenarios iterate every unique leg, reuse exact shared legs once, use cross-fixture conditional
  independence, sum to one, and define ticket net +odds-1 / -1. Allocation maximises the joint expected
  log objective with SLSQP under sum(s)=S, 0<=s_j<=S/2 and positive-wealth constraints; solver status,
  scenario assumptions and a simultaneous q-0.05 stress re-solve are stored. Negative robust EV still
  receives S and displays "mandatory exposure; no positive-edge claim". Comparators are diagnostic only:
  fixed-fractional 10% of A at 50/30/20, no-forced quarter-Kelly (1% ticket cap, 2% total cap with
  drawdown multiplier, may return zero), probability-weighted, SLSQP minimum-variance on the joint
  covariance (duplicate/singular tickets are handled under constraints, never a pseudoinverse), and
  martingale capped/uncapped reporting. Aggregate keys are `flat`, `mel` and `benchmarks`; every policy
  consumes the same frozen proposals, including the round-atomic settlement. Focused tests: 10 in
  `tests/test_bankroll.py`.

- Task 21 Phase 2 (23 Nov): automatic construction is `pipeline/ticket_construction.py` under frozen policy
  `ticket-construction-v2` (proposal schema 2). It uses the full per-fixture production menu with an
  exact frozen pre-match price and no 58% gate: a candidate needs 0<pc<1, odds>1, no CORRECT_SCORE,
  unstarted fixture, exact round/division/home/away/market identity. Each ticket uses at most one market
  per fixture. Specs: 2 best games exactly 2 fixtures, preferred 1.35-1.65, floor 1.20; Around 3.00
  2-5 fixtures, preferred 2.70-3.30, floor 2.00; Around 5.00 2-5 fixtures, preferred 4.50-5.50, floor
  3.00. Preferred individual odds 1.10; cheaper legs require the visible "preferred individual-odds
  floor relaxed" metadata. Ranking is combined pc, model_EV, fewer legs, log-distance to target, then
  deterministic identity. Visible fallbacks: in preferred band; outside preferred band; below
  meaningful payout floor (highest available payout). Cross-ticket construction is best2, around3,
  around5 with soft non-overlap; any relaxation is recorded as "cross-ticket overlap relaxation".
  Search is exact up to 250,000 estimated combinations, otherwise a deterministic bounded DP
  (2% log-odds buckets, 3 states per bucket) that records `exact: false` and makes no global
  optimality claim. `PROPOSAL_ACTIVATION_DATE` remains 2026-11-24; frozen files are never rebuilt.
  Focused tests: 25 in `tests/test_proposed_tickets.py`; full suite 353 passing. Superseded by Task 24
  for new automatic proposals; v2 remains the frozen constructor used by published-pick reconstructions.

- Task 21 Phase 1 (23 Nov): shared ticket settlement is `pipeline/settlement.py`. One gross-multiplier rule is used by forward flat, forward adaptive and retrospective model-fair ledgers: any lost leg 0; all void 1; mixed landed/void the product of actual prices for landed legs only; pending no money movement. Forward accounting is round-atomic in `pipeline/proposed_tickets.py` (`aggregate_records`, `replay_adaptive`): bankroll/peak/maximum drawdown advance once after every available ticket in a round is terminal, otherwise the round's whole stake is reserved as unresolved exposure. Ticket order cannot change bankroll, peak or drawdown. Retrospective aggregates now expose counts only; their staked/returned/profit/ROI and any cumulative-profit headline are removed from the JSON, TypeScript types and My tickets. Individual retrospective fair accounting remains only beside the two retrospective disclaimers. Focused Phase-1 tests: 39 passing (`tests/test_settlement_accounting.py`, proposal/retrospective/contract/report tests).

- Task 21 Phase 4 (23 Nov): the Best-bets dashboard keeps the unified inclusive 58% contract but Any
  bet now defaults to minimum fair 1.20 (fair odds = 1/pc, so the preferred band is 58.0%-83.3%);
  group and single-market views keep the Any-odds default, and any odds remain selectable. An
  explicit `?min=` (numeric or `any`) is preserved; `?min=` absent uses the per-view default. The
  dropdown lists Any odds and 1.20/1.40/1.70/2.00/2.50 (plus an explicit non-standard numeric value).
  When no candidate meets the preferred settings, up to three highest-pc candidates outside them are
  shown in a separate factual section labelled either "58%+ candidates below the selected payout
  floor" (58% candidates exist but fail only the floor) or "Highest-probability candidates below
  58%"; they are never presented as passing. Opened details with an actual price show model chance
  pc, offered odds, break-even chance 1/o and model expected return pc x o - 1 as neutral arithmetic;
  no Value badge, Strength label or positive-EV gate exists and unpriced builds show no EV claim.
  `pipeline/report.py` applies the same 0.58 pc and 1.20 fair selection; the regenerated
  `best-bets-record.json` carries `min_fair: 1.20` and reconciles: 14 Nov retrospective example
  48 passing / 46 settled / 36 landed / 10 lost / 2 void / 0 pending (median selected fair 1.218,
  none GOAL_RANGE_FT:1+), 21 Nov 122 pending, 22 Nov 44 pending, cumulative 214 passing / 166
  pending. `web/lib/vetted.ts` `roundTally` now uses the same default contract for `/rounds`.
  Dropdown counts derive from the same preferred rows after league, mode and min-odds filters.

- Task 21 Phase 5 (23 Nov): API-Football is now a conservative next-day result fallback,
  `pipeline/api_football.py`. The 22 Nov diagnostic made 1 request (page 1, no `page` field, HTTP
  200, quota 100/97 after the later cache fetch, 938 provider events, 918 final with FT, 870 with
  HT+FT). Conservative exact/verified-alias matching covered 22 of the 44 round fixtures (19 exact,
  3 alias, 0 ambiguous); 22 stay unmatched because the provider identity is not verified. Two capped
  requests were made in total in this phase (probe + cache fetch), both for 2026-11-22 only. 21 Nov was
  not requested because the provider's free-plan gate excludes it. Settlement through
  `run_model --settle-only` changed only st/ht/ft: main 3,397 changed rows (927 landed, 2,470 lost,
  0 void), full 3,916 (1,313 landed, 2,603 lost, 0 void), leaving 3,413 main / 3,916 full rows pending
  across the 22 unmatched fixtures. Best bets on 22 Nov is 44 passing: 17 landed, 5 lost, 22 pending;
  21 Nov remains entirely SOURCE PENDING (122 fixtures, 40,792 main+companion rows). The adapter
  caches normalized fixtures only (never raw payloads) under gitignored `data/raw/api_football/`,
  records usage in `data/raw/api_football_usage.json`, enforces five requests per UTC day including
  pagination, requires provider-final FT with both HT and FT scores, and uses exact normalized
  equality after the evidenced alias table (no fuzzy threshold). Football-data always wins in
  `merge_results`; fallback only fills missing keys and only for the next-day windows
  Saturday->Sunday, Sunday->Monday, Tuesday->Wednesday. `update.yml` restores the cache with
  `actions/cache` and runs `python -m pipeline.api_football ensure` before `run_model`; a missing
  `API_FOOTBALL_KEY` makes zero requests and does not fail CI. API-Football licensing documentation
  still returned HTTP 403, so no licensing review is claimed. Focused tests: `tests/test_api_football.py`
  and the revised `tests/test_api_football_probe.py` (18 passing).

- Task 21 Phase 6 (23 Nov): `/report` now starts with four functional sections. **Data health**
  (`web/public/data/data-health.json`, written by `pipeline/data_health.py` on every `run_model`
  pass) lists each unsettled indexed round with pending/total fixtures and rows, settled counts by
  source (football-data / API-Football / unknown), fallback attempt (requests, final fixtures,
  matched/ambiguous/unmatched), source-pending reasons and the next update.yml retry. **Forward
  proposals** (`forward-proposals.json`, `pipeline/forward_proposals.py`) shows activation
  2026-11-24, policy/construction versions, the eligible round or the exact awaiting state, required
  proposal errors, construction bands, individual-floor/overlap relaxations, negative model-EV share,
  price-coverage counts and the frozen-price paper ledger note; it contains no actual prices.
  **Pre-registration** (`preregistration.json`, `pipeline/preregistration.py`) freezes
  ticket-construction-v3 and MEL-v1 formulas, parameters, scenario assumptions, settlement rules,
  the flat/MEL primary comparison, exploratory policies, one-sided alpha 0.05, 80% power, +2pp
  ROI-equivalent alternative (`log(1.02)`), N* rule, 156-round inconclusive rule, no early efficacy
  stopping, 20% drawdown/identity safety review and the adaptive stop rule; a change requires a new
  version and forward record. The v3 pre-registration is a separate evaluation from the earlier v2
  record and says so explicitly. **Forward validation** (`forward-validation.json`,
  `pipeline/forward_validation.py`) uses actual pre-match prices only, resamples whole round dates
  with every ticket/leg retained, replays bankroll/unresolved exposure/drawdown, and reports ROI and
  mean log-growth CIs, max drawdown, losing-round frequency, void/pending frequency, exposure by
  type/fixture/shared leg, construction fallbacks and negative-model-EV share, N*/evidence and
  safety. Empty stores report honest unavailable states rather than invented numbers. `update.yml`
  regenerates the forward files after the private checkout. Public aggregates carry no leg/ticket
  prices or raw provider responses. Phase-6 tests: `tests/test_data_health.py`,
  `tests/test_forward_proposals.py`, `tests/test_preregistration.py`,
  `tests/test_forward_validation.py` and the extended `tests/test_report.py`.

- Task 22 (23 Nov): the retrospective-model-fair dataset was replaced by versioned published-pick
  reconstructions in `pipeline/published_reconstructions.py` and
  `web/public/data/published-reconstructions.json` (`published-pick-reconstruction-v1`, schema 2).
  `pipeline/provenance/<date>.json` records the verified first-publication pool and hashes.
  Provenance: **14 Nov** first published by `5c59bf3` at 2026-11-18T16:26:10+01:00 as an `example`
  under `picks-build-round-v1`; it has **no pre-match publication** (fixtures were 14 Nov) and is
  labelled “Retrospective example round; no pre-match publication.” The first example file's 15
  published picks are the pool (`pool_hash` `54b4146f…`); current rows differ for some mapped picks
  and the historical `c7` market has no current catalogue equivalent, so current fields are not fully
  comparable and the pool is taken from the publication itself. **21 Nov** and **22 Nov** were first
  published by `8650c95` at 2026-11-20T11:12:47+00:00 as real rounds under
  `dashboard-lean-top15-v1` (Dashboard default: Any bet/any league/Lean/Show all, fair 1.50–4.00,
  league n ≥ 200, lift ≥ 0.2, one per match, top 15); both precede their fixtures and current
  prediction fields match the publication apart from st/ht/ft (`pool_hash`
  `bb9f1362…` and `a2992150…`). All three pools are 15 picks. Tickets are constructed later with
  ticket-construction-v2 on **model-fair** odds only; no verified usable pre-match actual snapshot
  was available to the worker for every selected leg, and no fair/actual price is mixed. Reconstructed
  combined model-fair odds: 14 Nov 2.392952 / 2.552239 / 5.917116; 21 Nov 2.502953 / 3.288525 /
  5.054197; 22 Nov 2.308612 / 3.124898 / 4.520989. Outcome-mask tests show masked and altered
  st/ht/ft produce byte-identical legs and construction metadata; only settlement differs, and
  `pool_menu`/`construct` contain no status read. My tickets separates forward frozen proposals,
  published-pick reconstructions (21/22 Nov) and the 14 Nov example; reconstructions show counts and
  status only, with no cumulative profit, ROI or bankroll. `update.yml` runs
  `pipeline.published_reconstructions settle`, which never regenerates legs. Reconstructions are not
  used by forward validation, MEL-v1, N*, forward ROI or the pre-registered record. The old
  `pipeline/retrospective_tickets.py`, its dataset and its tests were removed. Focused tests:
  `tests/test_published_reconstructions.py` plus updated settlement/contract tests.

- Task 26 (23 Nov): Phase 4 visual-only redesign, checkpoint A. The chart/UI kit is
  `class-variance-authority` 0.7.1, `@radix-ui/react-dialog` 1.3.1 (mobile navigation drawer) and
  `recharts` 3.10.1, added with the existing npm lockfile; all three declare React 19 peer support and
  the npm registry mirror had no 3.11.1 tarball, so 3.10.1 is pinned. Design tokens in
  `web/app/globals.css` are now slate-first: dark is the default (the theme script only switches to
  light when localStorage says `light`), one blue primary accent, green only for Landed, red only for
  Lost, grey for Pending/Void, amber for warnings, blue for selected controls. System font stack only;
  tabular numerals, 2px keyboard focus rings, 44px mobile targets, reduced-motion support and
  `color-scheme`. `web/components/ui/button.tsx` and `badge.tsx` use cva with the existing variant
  keys (including `value` for the Value page); `card.tsx` and `tabs.tsx` are restyled but keep their
  exports. New `web/components/ui/sheet.tsx` wraps Radix Dialog with a labelled title/description,
  Escape handling and a focus trap. The shell is `SiteHeader` (product name, primary nav Best bets ·
  Tickets · Report, theme toggle, mobile drawer) plus `SiteFooter` (data source, 18+ disclaimer and
  secondary Value/Explore/Rounds/Leagues/Record/How-it-works links). Secondary routes and their
  behaviour are unchanged. `web/components/performance-chart.tsx` is a client Recharts area chart
  that renders nothing with fewer than two real points. No selection, pipeline, price, generated-data
  or workflow file was touched.

- Task 26 checkpoint B (23 Nov): Best bets, Tickets and Report presentation only. The Best-bets
  filter area is one card with native labelled selects (League, Bet, odds band/refinement) and Reset;
  round buttons scroll horizontally on mobile. Daily-best cards are a two-column grid on wide screens
  (one column on mobile) with match/league first, play second, probability, and separated fair/actual
  odds; group and exact-market views stay stacked cards. Every selection expression, URL parameter,
  count, loading/error/empty wording, opened-details diagnostic and `MatchStats` embed is unchanged.
  Tickets keeps proposal order and all v3/allocation/status/record calculations, adds metric cards,
  and makes long leg lists native `<details>` disclosures; status text always accompanies colour.
  Report groups Daily best, forward proposals, data health, pre-registration, forward validation and
  legacy research into separated sections, collapses data health and pre-registration by default
  with a visible pending/version summary, and uses Recharts only for a real series
  (`web/components/performance-chart.tsx` renders nothing under two points; the legacy Value
  `profit_series` chart renders, the Daily-best cumulative chart is gated on at least one settled
  round and two points). `/` presentation was restyled without changing its selection inputs.
  `tests/test_task9.py`'s full-width-dropdown class pin was updated to the new control classes; it
  still asserts full-width mobile controls and a responsive grid. Full validation at this checkpoint:
  `npx tsc --noEmit` clean, 443 pytest tests passing, `npm run build` green (50 pages). Local
  screenshots/browser interaction remain unavailable, so the mobile drawer and touch behaviour were
  verified only from source and build output.

- Task 27 checkpoint A: the isolated V3 preview engine is `pipeline/v3_recommendations.py` under
  `v3-recommendations-v1`. Its literal automatic pool has 48 Tier-A and 35 Tier-B production ids;
  all nine HT/FT outcomes, all 11 existing HT goal ranges, standard FT goal lines, result/double
  chance, BTTS and FT team goals are core. Basic combos include `HTFT_AND_GOALS:1-1&2+`,
  `RESULT_AND_GOALS:1&0-2`, `DC_AND_GOALS:X2&2+`, `HTFT_COMBO:X-1&ng`, `HTFT_DC:1X-X2` and
  `HALF_GOAL_COMBOS:I1+&II1+`. There is no production HT-result+HT-goals family; result/DC+BTTS
  and BTTS+total-goals are Task-17 research-only and remain inactive. Winning margins, correct score,
  unspecified combinations and research ids are not automatic, but remain available to the later
  unrestricted explorer. Daily selection reuses Daily-best-v1 after the pool filter, including actual
  odds >=1.20, the 1.70-2.30 band and the 12-unique-fixture cap. Tickets reuse ticket-construction-v3
  per ticket; expanded production markets are attempted only when that ticket has no Tier-A/B
  construction and are labelled `expanded-market fallback — no Tier-A/B construction available`.
  The required synthetic Around-3 contrast selects Tier-A home win + BTTS, combined pc 0.3472 and
  actual odds 2.88, never Celtic 3+ or Feyenoord 2+ while that core construction exists. Deterministic
  explanations use only row evidence and descriptive sidecars, include applicable n and unavailable
  states, and label history as not calibrated chances. Actual-price previews are private output only;
  `policy_document()` is price-free. No market registry, model, calibration, proposal, settlement or
  forward-record file changed. Focused tests: `tests/test_v3_recommendations.py`; related Daily-best,
  proposal and research-market suites also pass.

- Task 27 checkpoint B: `/v3`, `/v3/markets`, `/v3/tickets` and `/v3/performance` are an isolated
  preview application with a Football Picks V3 / Preview shell, accessible Radix mobile navigation,
  legacy-v2/Report links and the existing footer. The routes do not import VettedList or Picker. The
  existing price CLI writes deterministic private `v3/YYYY-MM-DD.json` previews from an existing
  frozen snapshot with no additional provider requests; `fetch-prices.mjs` optionally embeds them as
  gitignored `v3-preview-private.json`. Public/unpriced builds remove that file and show explicit
  unpriced or missing-snapshot states. Daily supports round/league/actual-band/Reset, neutral Core or
  Combo cards, pc/fair/actual/break-even/model-EV arithmetic, deterministic reasons, full evidence and
  MatchStats. Tickets preserve all price-tier, band, overlap, bounded-DP and expanded-market labels;
  unavailable allocations are unbet and no MEL stake or retrospective profit appears. Markets uses
  the complete production catalogue, including correct score and margins, with zero-count selectable
  options, every exact-market row (including unpriced/started), optional refinements and separate
  no-fixture/fetch-failure/HT-missing/started/unpriced states. Performance reads only the existing
  public Daily-best, forward-ticket, validation, calibration, data-health and legacy-research files;
  it creates no V3 cohort and labels unpublished group expectations, extra odds bands, proposal
  snapshot ids and intervals unavailable. V3 is not cut over and requires owner review before any
  activation or forward-record use. Validation: 460 pytest tests passing; `npx tsc --noEmit` clean;
  `npm run build` green with 54 static pages. The unpriced export has no V3/private Mozzart price
  file. Local browser interaction/screenshots remain unavailable under the existing system-library
  restriction.

- Task 28 release verification and Update-data incident: the owner removed only `Tue 12:30-18:00`
  from the push guards; Tuesday publishing/settlement/price schedules and the Friday/weekend guards
  are unchanged. Failed Update-data run `46482378699` stopped at Settle proposals and rebuild public
  aggregate with `missing required frozen proposal file for snapshot round(s): 2026-11-28, 2026-11-29`.
  Price run `46293640074` showed the root cause: `minimum_variance` raised on SLSQP's `Positive
  directional derivative for linesearch`, so no proposal file was frozen. The failed run used `936e4bc`
  and contained no V3 code. Fix `cef1597` accepts an unsuccessful minimum-variance result only when
  its total and every bound are feasible, records `solver_warning` and the solver message in scenario
  metadata, and still raises on infeasible results. MEL-v1, readiness checks and alerts are unchanged.
  Private commit `5ff5395` froze the missing 28/29 Nov artifacts through the existing snapshot-only
  CLI with no provider request. Update-data rerun `46489061456` succeeded and produced the preserved
  `1f6c948 data: update`. Final V3 commits are `bc0eb6f` and `7747fdf` (rebased equivalents of
  `67dcc7f` and `2057e72`); `7747fdf` is the deployed application commit. Validation: focused 43 tests,
  full 463 pytest tests, clean TypeScript and 54 static pages; the unpriced export has no private
  prices and no unexpected public prediction/forward-record changes. CI run `46493425363` succeeded.
  Vercel deployment `dpl_3bFAvgTdE3YF2BmJtSYEhfexwBwu` is Ready and aliases
  `https://football-picks-v2.vercel.app`; `/v3`, `/v3/markets`, `/v3/tickets` and `/v3/performance`
  each return HTTP 302. No outcome-blind replay was started.

- Task 29 authentication: `output: 'export'` was removed because request-time access control requires
  server mode. Ordinary pages remain statically prerendered; `web/proxy.ts` (Next 16 proxy convention)
  gates every app, API and `/data/*` request except `/login`, `/api/login`, `/api/logout`, `favicon.ico`,
  `icon.svg` and framework static assets. Unauthenticated requests redirect to
  `/login/?next=<safe-internal-path>`; unsafe/absolute/protocol-relative/backslash next paths fall back
  to `/v3`. `/api/login` validates the owner-supplied credential server-side with SHA-256 plus
  `timingSafeEqual`, returns only “Invalid username or password.” on failure, and signs an expiring
  session with HMAC-SHA-256. The cookie is `HttpOnly`, `Secure` in production, `SameSite=Lax`, path `/`,
  and expires after seven days; it contains only version/account/timestamps. `/api/logout` clears it.
  The public splash is `/login`; app chrome is hidden there. The since-removed `screens.yml` ran `next start`
  and signed into a run-local synthetic account, never committed credentials (screenshot capture was
  removed in Task 37). The owner explicitly accepts
  the weak single-account credential risk. Production variables `APP_USERNAME`, `APP_PASSWORD` and
  `APP_SESSION_SECRET` (at least 32 characters, cryptographically random) are configured as sensitive
  Vercel values; values must never be committed, logged or printed. Application commit `ad9ba5e` was
  released as Vercel deployment `dpl_FvcUcKRTZnjBvgXNMUtq1uui4EA2`; CI run `46686966352` passed and
  the deployment is Ready at `https://football-picks-v2.vercel.app`. Vercel Authentication was then
  disabled for football-picks-v2 only (`ssoProtection: null`); git-fork protection, bypass settings,
  team settings and every other project were unchanged. Production verification: unauthenticated
  `/v3/` redirects to `/login/?next=%2Fv3%2F`; `/login/` serves the custom splash; invalid credentials
  return 401 without a cookie; the owner account returns 200 and opens the requested `/v3/markets/`;
  the cookie is HttpOnly/Secure/SameSite=Lax with a seven-day expiry; `/data/markets.json` is 307
  without the session and 200 with it; logout returns 303, clears the cookie and restores the 307
  redirect. Logout is stateless cookie clearing; a copied valid session remains usable until its
  seven-day expiry. Validation: 8 focused auth tests, 471 full pytest tests, clean TypeScript,
  57-route server build, and both local and production HTTP auth probes. No V3 selection, ticket,
  model, market, proposal or forward-record code changed.

- Task 30 V3 default dashboard and single shell: `/` is a server redirect to `/v3`; the login default
  remains `/v3` and safe requested internal paths are still respected. `SiteHeader` is pathname-aware:
  `/v3` and `/v3/*` render the single `V3Header` (blue pulse logo, Football Picks V3, Daily · Markets ·
  Tickets · Performance, one theme control, one mobile drawer and logout). The legacy/nested V3 header,
  Preview badge, Legacy v2 and Report header links were removed; `V3Shell.tsx` was deleted. `/login`
  remains header-free. Footer secondary links retain direct legacy routes, including legacy tickets and
  Report. Daily keeps all controls/data and moves the mechanics paragraph into a “How recommendations
  work” disclosure, with the factual line “V3 preview selections are not included in the forward record
  yet.” beside snapshot metadata. No selector, recommendation, ticket, market, record or generated data
  changed. Validation: 4 focused shell tests (36 focused shell/auth/contract tests together), 475 full
  pytest tests, clean TypeScript and 57-route build. Production deployment `dpl_9GVgKEdn39mHNbzXxbrk5Ns9m1dz`
  is Ready; CI run `46689613573` passed. Production probe: unauth `/` → 307
  `/login/?next=%2F`; default login next `/v3`; authenticated `/` → 307 `/v3`; all four V3 routes have
  exactly one V3 nav, one V3 drawer, one theme control and zero legacy nav/drawers; `/login` has none;
  logout returns 303 and relocks `/v3/`. Screenshot captures now target the four V3 routes plus legacy
  pages.

- Task 31 dashboard simplification and result visibility: visible branding is “Football Picks”; the
  login keeps only the logo, “Football stats app”, credential fields and required footer attribution.
  Internal `/v3` routes and code identifiers remain for compatibility, but V2/V3 product labels,
  preview-version strings and comparison links are absent from the normal UI. Daily controls are Round,
  League, Odds range and Reset; the selected range no longer says “— default”; mechanics sit in a
  small disclosure; the main count reads “N of M matches”; technical snapshot/version lines are not on
  the main page. Cards keep league/kickoff/match and the plain-language play, with only Chance, Odds and
  Model return as primary values. Fair odds, break-even, snapshot provenance, full evidence and
  MatchStats are behind “Why this pick”. Core/Combo badges, raw market ids, Play/technical labels and
  the long deterministic-reason block are removed. Past cards show Landed/green, Lost/red,
  Pending or Void/grey plus HT/FT when available; source-pending rows are labelled `SOURCE PENDING` and
  a past round with no results shows “Results are still pending from the data provider.” Upcoming
  cards never show results. Outcome display is a separate keyed lookup from public round `st/ht/ft`
  fields and does not alter preview candidates, selection, ordering or counts.
  Diagnosis: 29 Nov has 51 fixtures/9,078 main rows, all with HT and FT; **3,005 landed, 6,073 lost,
  0 void, 0 pending**. It is fully settled and absent from data-health unsettled rounds; the missing
  companion was not a settlement blocker. The V3 Daily selection contains 12 rows, all matched;
  **8 landed, 4 lost**. The cards previously lacked outcome wiring. Validation: 29 focused UI/auth/
  result tests, 479 full pytest tests, clean TypeScript, 57-route build. Application deployment
  `dpl_ERtrEZuyjQbbd1e3jN1GyYLUmxjr` is Ready; CI run `46703504107` passed. No recommendation,
  probability, market-selection, ticket, bankroll, credential or authentication code changed.

- Task 32 Commit A simplified Daily and Markets: the old footer data-source and responsible-gambling
  block was removed from every page and from the hard rules. Daily has no Round/League/Odds/Reset
  selector; `chooseDailyRound` uses the earliest current/upcoming preview round with recommendations,
  otherwise the latest completed one. It keeps the same Daily-best-v1 candidate selection, ordering and
  12-match cap. Daily now shows “Best bets — <round>”, the existing result cards, and three preview-only
  suggested combinations: High-probability (2–3 matches), 2.50–4.00 combo (1–3, highest probability in
  range else highest-probability available with an outside-range note), and 4.00+ multi-bet (3–5,
  highest probability at >=4.00, or a precise unavailable reason with no filler). Their engine exists
  only in `pipeline/v3_recommendations.py`; official proposal construction, schemas and forward ledgers
  are unchanged. Markets removed the refinement selector and hidden-count/Show-all behaviour and now
  shows only strict `pc > 0.58`, including qualifying unpriced rows, with “N matches above 58%” and
  “No candidates above 58% for this selection.” Visible branding remains Football Picks / Football
  stats app; no v2/v3 product labels or raw market ids appear in primary content. No model probability,
  market selection, proposal construction, bankroll, settlement or auth code changed. Focused UI/engine
  tests pass; Commit B will cover forward tickets, bank summary and Performance.

- Task 32 Commit B simplified Tickets and Performance: Tickets now shows the latest tracked forward-proposal
  round first, with only that proposal set's legs, combined probability/odds, allocation and outcomes. A
  compact top summary switches between the separate Flat and Adaptive forward ledgers and shows bankroll,
  available bankroll, staked, returned, net, ROI, ticket/leg win rates, exposure and drawdowns. Ticket
  and leg rates exclude pending; void uses existing settlement arithmetic. Daily's preview suggestions are
  explicitly separate and never receive a bankroll or forward ledger. Performance is a compact forward
  overview with six summary metrics, Data health, Picks and Tickets tabs, the Daily-best expected/landed
  calibration sentence, and charts only for genuine forward series with at least two points. Legacy
  cohorts, backtests, pre-registration, solver/version metadata and reconstruction/replay explanations
  live in a collapsed “Research and technical details” section. Public `web/public/data` files remain the
  source; no forward-record calculation changed. Focused accounting tests pin Flat/Adaptive separation,
  ticket/leg win rates, pending/void semantics, matching public aggregates and absence of preview-ledger
  mixing. Private previews were regenerated from existing snapshots only (no provider request) for the
  new 2.50–4.00 and 4.00+ profiles. Validation: 488 full pytest tests, clean TypeScript, 57-route build;
  no model, probability, market-selection, proposal constructor, bankroll formula or auth change.

- Task 33 Commit A dashboard shell, Daily and Markets: the official shadcn/ui dashboard example was
  inspected (MIT, Copyright 2023 shadcn); only its sidebar/inset-header/section-card/data-table layout
  structure was adapted. Required notice is `THIRD_PARTY_NOTICES.md`; no example data, admin features or
  dependencies were copied, and no new packages were added. `AppFrame` renders a standalone `/login`,
  the single `DashboardShell` for `/v3*`, or the legacy header/footer frame for other routes. The
  dashboard shell has a collapsible desktop sidebar, one mobile Sheet drawer, blue pulse logo, Football
  Picks branding, Daily/Markets/Tickets/Performance navigation, page title, latest-round indicator,
  one theme control and sign out. Both old footer text blocks and the old AGENTS footer requirement are
  removed. Daily remains selector-free and auto-selects current/upcoming with recommendations else the
  latest completed round; it keeps identical identities/order/cap. Daily now has two real metric cards,
  a desktop table (Match/Play/Chance/Odds/Model return/Result) and mobile cards, with expanded evidence.
  The three preview suggestions remain preview-only with no ledger. Markets keeps Round/League/Group/
  Exact market, strict `pc > 0.58`, no refinement, and uses a desktop table plus mobile cards with
  qualifying unpriced rows and results. Commit B will cover the final Tickets/Performance dashboard
  polish and full verification.

- Task 33 Commit B shadcn Tickets and Performance: Tickets uses four metric cards (current bankroll,
  available, net, ROI) plus a compact strip for staked/returned, winning tickets and legs, exposure and
  drawdowns. The Flat/Adaptive control uses the existing small Tabs primitive and the two ledgers never
  mix. Active tracked tickets show combined probability/odds, allocations, result and collapsible legs/
  fallbacks. The bank summary reads the matching forward-validation ledger and proposal identities from
  the private tracked-proposal preload; Daily previews remain explicitly separate with no bankroll.
  Performance uses four top cards, secondary settled/picks and exposure text, one real forward series
  chart, shadcn Picks/Tickets tabs, calibration summary, concise data health, and collapsed research/
  technical details. Full validation after the shell and responsive tables: 490 pytest tests, clean
  TypeScript, 57-route build. No selection, model, market-selection, proposal constructor, bankroll
  formula, settlement, credential or auth change.

- Task 34 faithful shadcn dashboard correction: the upstream example (`apps/v4/app/(app)/examples/dashboard`,
  MIT Copyright 2023 shadcn) was inspected again and its neutral token system ported directly into
  `web/app/globals.css`: white light background, black foreground/primary, neutral card/muted/border,
  sidebar tokens, blue chart series, radius 0.625rem and the reference dark equivalents. Light is now the
  default; dark remains via the existing theme control. `Card` and a new `ui/table` primitive follow the
  reference radius/border/shadow and h-10/p-2 data-table density. The desktop sidebar uses 16rem/3rem
  collapsed width with sidebar-accent active states; the mobile Sheet uses 18rem. The topbar is 12 units
  high with compact title, round indicator and one theme control. Content uses a 1600px maximum with
  p-4/lg:p-6 gaps. Section metrics use one shared MetricCard instead of nested bordered chips. Tickets
  replaces its card stack with four SectionCards, a Flat/Adaptive Tabs control, a compact text summary
  and one expandable data table. Daily and Markets use desktop data tables plus mobile rows/cards;
  Performance uses four cards, one genuine forward chart, Tabs and compact tables. Research remains in
  a collapsed disclosure. No dependency was added; `THIRD_PARTY_NOTICES.md` records the MIT source.
  Full validation: 491 pytest tests, clean TypeScript, 57-route build. No data, selection, ticket,
  bankroll, record or auth logic changed.

- Task 34 release: the shadcn visual correction is committed as `c5df2a2` (release verification task;
  the visual work was present uncommitted from the interrupted worker and was preserved unchanged). CI
  run `46730381303` and Screens run `46730623627` succeeded. Vercel deployment
  `dpl_7M1GcggwryYaZn277djogD2vDKnH` is Ready at commit `c5df2a2`; the documentation commit `5777e4e`
  followed and the production alias serves the latest Ready deployment of that identical application
  code at `https://football-picks-v2.vercel.app`. Production probe: unauthenticated `/v3/` → 307 to
  `/login/?next=%2Fv3%2F`, `/login/` 200, `/data/markets.json` 307. Light shadcn tokens are the
  default with dark still available via the theme control.

- Task 35 (1 Dec): shared round navigation and Adaptive-only Performance.
  `web/components/dashboard/roundNav.tsx` adds `RoundNavProvider` + `RoundNavigator`, rendered in the
  shadcn top bar by `DashboardShell`: previous/next arrows, a round `<select>`, a Past/Current/Upcoming/
  Completed badge, and a "When picks update" Sheet. Selection is `?round=YYYY-MM-DD`; once a surface
  knows its rounds the default is written to the URL, tab links carry the current round, and browser
  back/forward re-reads it. A requested date that is not available on a surface shows an unavailable
  note and falls back to that surface's own default. Available rounds are real per surface: Daily =
  embedded V3 preview rounds with recommendations (28 and 29 Nov), Markets = indexed rounds (14, 21,
  22, 24, 28 and 29 Nov), Tickets = tracked proposal rounds (24, 28 and 29 Nov), Performance = Adaptive
  ledger rounds (24, 28 and 29 Nov). No future date is offered as a round; the disclosure reports the
  next scheduled Tue/Sat/Sun date and "Awaiting fixtures — no published round yet" when the index has
  none. On 1 Dec, 29 Nov → previous 28 Nov works and next is disabled because no later round is
  published; the disclosure names 1 Dec as awaiting fixtures. `web/lib/v3/schedule.ts` holds the pure
  next-scheduled, phase and MEL-risk helpers; `useRoundParam` in `web/lib/v3/useParam.ts` validates and
  persists the round.
  Daily stays selector-free (the navigator is global). Selecting a round uses that preview's
  recommendation identities and reads Landed/Lost/Pending/Void plus scores from that round's files;
  `selectDaily`, the 12-unique cap and `chooseDailyRound` defaults are unchanged. Tickets can inspect
  every tracked proposal round: the current overall bank summary stays above and is labelled as the
  overall ledger, with a "Viewing a past tracked round" note, a phase badge and the selected round's
  pending exposure. Performance is Adaptive-only in the primary view (no Flat/Adaptive switch). Its top
  summary shows current bankroll, available after unresolved exposure, net units, ROI with settled
  rounds and staked, pending exposure, current and maximum drawdown, winning tickets and legs with
  denominators, settled rounds and total staked. A complete Adaptive round-history table covers every
  ledger round with ticket/leg records, staked, returned, net, ROI, bankroll after the round, exposure
  and drawdown; the navigator selection opens that round's detail while the full history stays visible.
  Flat remains only in "Research and technical details". The MEL-v1 risk indicator mirrors
  `pipeline/bankroll.py` (Standard 2.00% at 0% drawdown, Reduced 1.125% at 10%, Minimum 0.25% at 20%+)
  and states the current drawdown and capped exposure percentage without a profitability claim.
  `legCountsForRound` in `web/lib/v3/forward.ts` reuses the existing settlement helpers and
  `ledgerSummary` now also exposes `peak`; no selection, recommendation, ticket-construction, MEL
  formula, settlement, record or auth logic changed. Validation: 501 pytest tests, clean TypeScript,
  57-route build. Prerendered Performance HTML shows the three Adaptive rounds (24/28/29 Nov) and the
  Standard-risk line. Local priced screenshots remain unavailable.

- Task 35 release: commit `bd247b6`; CI run `46741653171` and Screens run `46741839073` succeeded.
  Vercel deployment `dpl_3vNgfYAtSxDDtXaoq7ZirkmeyC3k` is Ready at `bd247b6`; the documentation commit
  that follows serves the same application code through the production alias
  `https://football-picks-v2.vercel.app`. Production probe: unauthenticated `/v3/` and
  `/v3/performance/` → 307 to `/login/?next=...`, `/login/` 200, `/data/markets.json` 307.

- Task 36 (1 Dec): simplified round selector and funded-run Performance meaning.
  Daily, Markets and Tickets use one plain round `<select>` in the shared top bar; the previous/next
  arrows, phase badge, info button and duplicated round metadata are removed. `?round=` persistence is
  unchanged. "When picks update" moved to a small text disclosure under the Daily heading. Performance
  has no round selector and no selected-round detail section.
  **Funded definitions:** a funded ticket has actual stake > 0 in the selected ledger; a funded leg
  belongs to a funded ticket; a funded settled round has actual stake > 0 and its funded tickets are
  terminal. Primary funded win rates exclude zero-stake proposals from every denominator. All-proposal
  outcomes stay in "Research and technical details" for selection analysis (including zero-stake
  results); they are never used for the funded rates.
  Current ledger: **only 29 Nov is funded**; 24 Nov has no available proposal and 28 Nov has zero
  adaptive stake (unsupported same-fixture dependence). Funded tickets **2/2 landed** (100%); funded
  legs **5/5 landed** (100%); all-proposal tickets 2/6 landed (33.3%) and all-proposal legs 8/12
  (66.7%) remain research-only. The summary reports **1 funded round**, not 3 settled rounds.
  Bankroll 1021.55, staked 20.00, returned 41.55, net +21.55 and ROI +107.7% are unchanged.
  Performance header is four cards (current bankroll, total profit, funded ticket record, current
  risk); Available appears only in the Bank details disclosure. The visible MEL-v1 label and technical
  risk-reference panel are removed; a plain current-risk sentence and a "How staking changes with
  losses" disclosure remain. The funded-round history has only funded rounds (Round, Funded ticket
  record, Funded leg record, Staked, Returned, Net, Bankroll after), with exposure/drawdown in each
  row's expanded details. Rounds without funded bets are a collapsed list with the available reason and
  are not counted. The bankroll chart is hidden below 5 funded rounds or below a 1.00 bankroll change.
  Tabs are Adaptive bankroll (default) and Daily picks; data health is one compact
  "N rounds have missing results" disclosure. `fundedTicketRows`, `isFundedStake` and
  `fundedLegCountsForRound` live in `web/lib/v3/forward.ts`; `shouldShowFundedChart` lives in
  `web/lib/v3/schedule.ts`. No recommendation, ticket construction, MEL formula, settlement or auth
  logic changed. Validation: 505 pytest tests, clean TypeScript, 57-route build. Prerendered
  Performance HTML shows one funded round (29 Nov), the 2/2-funded calculation in the priced/hydrated
  build, and the compact line. In an unpriced build the private proposals are absent, so the Funded
  ticket record card shows "Unavailable" while the aggregate funded-round history remains.

- Task 36 release: commit `ea95ded`; CI run `46748712428` and Screens run `46748907332` succeeded.
  Vercel deployment `dpl_Hha7S8mGNnfQcQVUL8JBcHh4F6W3` is Ready at `ea95ded`; the documentation commit
  that follows serves the same application code through the production alias
  `https://football-picks-v2.vercel.app`. Production probe: unauthenticated `/v3/` and
  `/v3/performance/` → 307 to `/login/?next=...`, `/login/` 200.

- Task 37 (1 Dec): screenshot capture removed. The public `screens.yml` and the private
  `priced-screens` workflow were disabled via GitHub controls, then deleted; `web/scripts/screens.mjs`,
  the `web/screens/` ignore entry and the two screenshot-only tests were removed. All public Screens
  runs (47) and artifacts (16 `screens`) and private priced-screens runs (2) and artifacts (0) were
  deleted; both repos now report 0 screenshot runs and 0 screenshot artifacts. The local generated
  screenshot directory `Zed Backup/screens/` (16 desktop/mobile PNGs) was deleted and the empty
  directory removed; the parent backup directory was untouched. No application data, auth, prices,
  CI/Prices/Update workflows or model/ticket code changed. Do not recreate screenshot workflows,
  capture scripts, artifact paths or local screenshot output.

- Task 38 (2 Dec): complete Rounds history, next-round lifecycle and proposal-versus-funded
  Performance. "Rounds" is in the shadcn primary navigation (Daily · Markets · Tickets · Rounds ·
  Performance); the existing `/rounds` route renders inside `DashboardShell` and reuses the round
  index, data health, daily-best record, proposal record, published reconstructions and (priced builds)
  private proposals. No new performance database was created. `web/lib/v3/roundLifecycle.ts`
  classifies rounds as Example/retrospective, Partially settled/source pending, Completed, Settling,
  Active, recommendations/proposals frozen, published-awaiting-snapshot, fixtures-found-awaiting-
  publication, or awaiting-fixtures from index/data-health/proposal/daily evidence only. The next-round
  card never invents fixtures or picks: on 2 Dec the next scheduled round is Saturday 5 Dec and shows
  "Awaiting fixtures" with the weekend publishing schedule.
  The Rounds table lists every indexed round newest first (14, 21, 22, 24, 28 and 29 Nov) with state,
  fixtures with results / total, daily-pick record, proposal/ticket record, Adaptive staked/net and a
  details action. Current states: 29, 24 and 22 Completed; 28 and 21 Partially settled/source pending
  (28: 1 fixture/178 rows; 21: 2 fixtures/356 rows, not losses); 14 Example/retrospective. Fixture
  results: 14 48/48, 21 120/122, 22 44/44, 24 31/31, 28 98/99, 29 51/51. Details show fixtures and
  HT/FT scores, source-pending samples and retry, Daily-best outcomes, published-pick reconstructions
  (21/22 and the 14 example), forward proposal tickets/legs/allocations/outcomes and Adaptive
  staked/returned/net where applicable. Dataset lanes are explicit: forward frozen proposals +
  Daily-best picks (24/28/29), published-pick reconstruction (21/22), retrospective example (14). In an
  unpriced build private proposal detail falls back to the public aggregate note.
  Performance shows a Proposal record card (`2/6 landed`) with `Funded: 2/2 landed · 1 funded round`
  beneath it, and a Proposal round history containing every tracked proposal round (24, 28, 29),
  including zero-stake and unavailable rounds. 24 Nov shows No proposal with its unavailable reason;
  28 Nov shows 0/3 landed and zero Adaptive stake (unsupported same-fixture dependence); 29 Nov shows
  2/3 landed, 2/2 funded, 20.00 staked and 41.55 returned. Proposal and funded columns stay separate.
  The large missing-results panel is replaced by one small Data status disclosure linking to Rounds.
  Tickets is Adaptive-only in the primary view; Flat remains in Research and technical details. This
  supersedes Task 36's funded-only Performance history and Tickets ledger switch; funded calculations
  remain stake > 0 only and bankroll/ROI values are unchanged. `readMarkets`,
  `readPublishedReconstructions` and `readProposedTicketsPrivate` are build-time helpers; private files
  stay gitignored. No recommendation, proposal construction, bankroll, settlement or auth logic
  changed. Validation: 513 pytest tests, clean TypeScript, 57-route build. A local priced build (using
  the private checkout, then cleaned) confirmed the Rounds proposal records 29 2/3, 28 0/3 and 24 No
  proposal; the Performance funded line hydrates from the same private proposals in priced builds.

- Task 38 release: commit `c922022` (rebased from `7b3992f`); CI run `46862505433` succeeded. Vercel
  deployment `dpl_5QscTtHWmWxPt2Dp83vysz8Ry5jf` is Ready at `c922022`; the follow-up test/documentation
  commit serves the same application code through the production alias
  `https://football-picks-v2.vercel.app`. Production probe: unauthenticated `/rounds/` and
  `/v3/performance/` → 307 to `/login/?next=...`, `/login/` 200.

## Open items

- **Ranked audit complete; realised profitability remains mostly unmeasured**: Task 14's aggregate
  `ranked_backtest.json` covers Ranked, Strict, rejected-candidate diagnostics and exploratory HT/FT
  markets with fair-return CIs. It is research output only, not presented by the site as a strategy.
  Fair-odds returns are not realised profit; no primary Ranked cohort has exact historical bookmaker
  coverage, and HT/FT actual returns are not measurable from current data. Do not select an optimal
  group/check from observed returns or make causal claims from the different cohorts.

- **Rounds await source results**: 22 Nov is partly settled through the API-Football next-day fallback
  (22 of 44 fixtures; 17 landed / 5 lost / 22 pending on the 58% Best-bets list). 21 Nov remains fully
  SOURCE PENDING: it is outside the next-day window and football-data has not advanced beyond 20 Nov;
  the provider free-plan date gate excludes it, so no request is made. The fallback is active for future
  Saturday->Sunday, Sunday->Monday and Tuesday->Wednesday rounds. **Blocker:** the GitHub repository
  secret list contains `PRICES_DEPLOY_KEY`, `PULSESCORE_API_KEY` and `VERCEL_DEPLOY_HOOK`, but not
  `API_FOOTBALL_KEY`; CI therefore makes zero fallback requests until the owner adds that secret. The
  local 22 Nov settlement used the v1 `.env` key and never printed it. Older out-of-window rounds stay
  pending until football-data advances. API-Football licensing documentation returned HTTP 403; the
  licensing review is not claimed complete.
- **Record at Mozzart prices / Value tracking** fill after the 21/22 Nov settle (Mon 12:00) and the
  prices are frozen; 21 Nov is 93/122 priced, 22 Nov pending. The Value record is rebuilt by the next
  `update.yml` pass. **Stage A/B backtest and C9 are cancelled** — do not reintroduce them; there is
  no xG/AxG in the data.
- **Construction v3 activation**: the first eligible round with a frozen schema-3 proposal starts the
  `ticket-construction-v3+mel-v1` evaluation (activation boundary 2026-11-24). Pre-existing schema-1/2
  proposals stay frozen and are excluded from v3 aggregation, replay, policy state and forward
  validation; they are never pooled. The committed public forward JSON was regenerated to the v3
  version fields with an empty ledger and is rebuilt with real private data by the next `update.yml`
  pass.
- **Daily-best-v1 forward record**: starts with the first activated round, 2026-11-24. The committed
  `daily-best-record.json` is empty with `activation: null` until the private store has the marker and
  a frozen round; `update.yml` then rebuilds it. Actual-odds/model-EV aggregates are withheld until 10
  settled picks; the whole-round bootstrap interval is withheld until 30 settled rounds. No
  pre-activation round is backfilled, and no interactive league/band/market selection enters the record.
- **Recalibration**: `picker.json` and `combo.json` are recomputed once and committed. The combo
  backtest optimises one ticket per round date across all divisions playing that date. `type_backtest.json`
  is static too: regenerate it after recalibration so `/report` matches the live factors.
- **Authentication limitations**: the custom login uses one weak owner-chosen account with no MFA or
  rate limiting, and sessions are stateless: logout clears the browser cookie but cannot revoke a
  copied token before its seven-day expiry. Vercel Authentication is disabled for football-picks-v2
  only; do not alter team-level protection or another project.
- **Screenshots**: disabled and removed (1 Dec). Public and private screenshot workflows, runs and
  artifacts were deleted; no screenshot capture path remains. Do not recreate capture workflows,
  scripts, artifact paths or local screenshot output.
