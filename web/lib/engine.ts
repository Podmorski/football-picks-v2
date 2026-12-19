import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.join(process.cwd(), 'public', 'data');

// Bank and History stats start here; earlier rounds used a different model.
export const STATS_FROM = '2026-11-29';

function readJson<T>(relative: string): T {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, relative), 'utf8')) as T;
}

function has(relative: string): boolean {
  return fs.existsSync(path.join(DATA_DIR, relative));
}

export type EngineBank = { bankroll: number; peak: number; unresolved: number; drawdown: number };
export type EngineLearningRef = { version: string; cutoff: string };

export type EngineIndexRound = {
  date: string;
  label: string | null;
  state: string;
  decision: boolean;
  fixtures: number;
  settled_fixtures: number;
  picks: number | null;
  tickets: number | null;
  staked: number | null;
  returned: number | null;
  net: number | null;
  bankroll_after: number | null;
};

export type EngineIndex = {
  engine: string;
  start_date: string;
  bank: EngineBank;
  learning: EngineLearningRef;
  rounds: EngineIndexRound[];
};

export type EngineFormSide = {
  side: string;
  n6: number;
  n12: number;
  value6: number | null;
  value12: number | null;
  ratio: number | null;
};

export type EngineForm = {
  mode: string;
  sides: EngineFormSide[];
  ratio: number | null;
  available: boolean;
  under25_streak: number | null;
  points: number;
  pass: boolean;
  reason: string;
};

export type EngineCheck = { pass: boolean } & Record<string, unknown>;

export type EngineFocusPick = {
  score: number;
  type_n: number;
  type_diff: number;
  league_n: number;
  league_diff: number;
};

export type EngineFocus = {
  version: string;
  fair_min: number;
  fair_max: number;
  learn_fair_min: number;
  seed_cutoff: string;
  history_rows: number;
  types: { m: string; plain: string; n: number; diff: number; score: number }[];
  ranked: { fields: string[]; rows: (string | number)[][] };
};

export type FocusRankedRow = { d: string; h: string; a: string; m: string; p: number; score: number };

export type EnginePick = {
  d: string;
  h: string;
  a: string;
  k: string | null;
  m: string;
  family: string;
  code: string;
  plain: string;
  tier: string;
  pc_raw: number | null;
  pc: number;
  fair: number;
  est_price: number;
  lr: number | null;
  ln: number | null;
  lift: number | null;
  hr: number | null;
  hn: number | null;
  ar: number | null;
  an: number | null;
  te: number | null;
  dev_team: number | null;
  dev_home: number | null;
  dev_away: number | null;
  strength: number;
  min_price?: number | null;
  focus?: EngineFocusPick;
  form: EngineForm;
  checks: Record<string, EngineCheck>;
  passing: boolean;
  summary: string;
};

export type DisplayPick = Pick<EnginePick,
  | 'd' | 'h' | 'a' | 'k' | 'plain' | 'tier' | 'pc' | 'fair' | 'est_price'
  | 'lr' | 'lift' | 'hr' | 'hn' | 'ar' | 'an' | 'te' | 'dev_team'
  | 'strength' | 'min_price' | 'summary'
> & {
  focus?: Pick<EngineFocusPick, 'type_n' | 'type_diff' | 'league_n' | 'league_diff'>;
  form: Pick<EngineForm, 'sides' | 'ratio' | 'available' | 'under25_streak' | 'pass' | 'reason'>;
  checks: { stand_out?: { pass: boolean } };
};

export type EngineTicketLeg = {
  d: string;
  h: string;
  a: string;
  k: string | null;
  m: string;
  plain: string;
  tier: string;
  pc: number;
  fair: number;
  est_price: number;
};

export type EngineTicket = {
  type: string;
  status: 'available' | 'unavailable';
  legs_count?: number;
  legs?: EngineTicketLeg[];
  combined_chance?: number;
  combined_fair?: number;
  est_odds?: number;
  min_price?: number | null;
  stake?: number;
  reason?: string;
};

export type EngineSkip = {
  d: string;
  h: string;
  a: string;
  m: string;
  family: string;
  tier: string;
  pc: number;
  strength: number;
  reason: string;
};

export type EngineSelection = {
  candidates: number;
  passing: number;
  skipped_ht: number;
  skipped_invalid_pc: number;
  skipped_guard?: number;
  guarded_families?: string[];
  rejections: Record<string, number>;
  skip_counts: Record<string, number>;
  skips: EngineSkip[];
  tier_counts: Record<string, number>;
  ht_divisions: string[];
};

export type EngineBankBefore = {
  bankroll: number;
  peak: number;
  unresolved: number;
  available?: number;
  drawdown: number;
  stake_fraction: number;
  stake_pool: number;
  singles_budget?: number;
  tickets_budget?: number;
};

export type EngineFamily = {
  n: number;
  dates: number;
  residual: number;
  shrunk: number;
  guard: boolean;
};

export type EngineGuard = {
  guarded_families: string[];
  families: Record<string, EngineFamily>;
};

export type EngineSingle = {
  d: string;
  h: string;
  a: string;
  k: string | null;
  m: string;
  plain: string;
  tier: string;
  pc: number;
  fair: number;
  est_price: number;
  edge: number;
  kelly_fraction: number | null;
  stake: number;
};

export type EngineDecision = {
  engine: string;
  date: string;
  label: string;
  round_label: string;
  learning: {
    version: string;
    cutoff: string;
    rows: number;
    active?: boolean;
    guard?: EngineGuard;
  };
  bank_before: EngineBankBefore;
  selection: EngineSelection;
  focus?: EngineFocus;
  picks: EnginePick[];
  singles?: EngineSingle[];
  singles_staked?: number;
  tickets: EngineTicket[];
  tickets_staked?: number;
  stakes: Record<string, number>;
  staked: number;
  provenance?: Record<string, unknown>;
};

export type EnginePickResult = {
  d: string;
  h: string;
  a: string;
  m: string;
  st: string;
  ht: string | null;
  ft: string | null;
};

export type EngineTicketOutcome = {
  status: string;
  stake: number;
  return: number | null;
  profit: number | null;
  leg_statuses: string[];
};

export type EngineSingleOutcome = {
  d: string;
  h: string;
  a: string;
  m: string;
  stake: number;
  status: string;
  return: number | null;
  profit: number | null;
  leg_statuses: string[];
};

export type EngineLedgerRound = {
  date: string;
  label: string;
  state: string;
  fixtures: number;
  settled_fixtures: number;
  terminal: boolean;
  drawdown_before: number;
  drawdown_after: number;
  stake_fraction: number;
  stake_pool: number;
  ticket_stakes: Record<string, number>;
  singles_staked?: number;
  tickets_staked?: number;
  singles_returned?: number;
  tickets_returned?: number;
  singles?: EngineSingleOutcome[];
  staked: number;
  returned: number | null;
  net: number | null;
  exposure: number;
  bankroll_before: number;
  bankroll_after: number;
  peak_after: number;
  unresolved_before: number;
  unresolved_after: number;
  tickets: Record<string, EngineTicketOutcome>;
  picks: {
    landed: number;
    lost: number;
    void: number;
    pending: number;
    expected: number;
    singles_return: number;
  };
  pick_results: EnginePickResult[];
};

export type EngineLedger = {
  engine: string;
  start_date: string;
  initial_bankroll: number;
  bank: EngineBank;
  bank_series: { date: string; label: string; bankroll: number; peak: number; unresolved: number; drawdown: number }[];
  rounds: EngineLedgerRound[];
};

export type LearningCohort = { n: number; dates: number; residual: number; adj: number };

export type EngineAuditGroup = {
  n: number;
  mean_pc: number;
  settled: number;
  landed_rate: number | null;
  residual: number | null;
};

export type EngineCheckAudit = {
  version: string;
  rounds: { date: string; groups: Record<string, EngineAuditGroup> }[];
  cumulative: Record<string, EngineAuditGroup>;
};

export type EngineLearning = {
  engine?: string;
  next_target: string;
  version: string;
  cutoff: string;
  pool: string[];
  cohorts: Record<string, LearningCohort>;
  families?: Record<string, EngineFamily>;
  guarded_families?: string[];
  check_audit?: EngineCheckAudit;
  rows: number;
};

export type EngineMarket = {
  id: string;
  code: string;
  family: string;
  group: string;
  plain: string;
  needs_ht: boolean;
};

export type EngineLeague = {
  code: string;
  name: string;
  country: string;
  tier: number;
};

export type RoundRow = {
  d: string;
  k: string | null;
  h: string;
  a: string;
  m: string;
  pc?: number | null;
  p?: number | null;
  lr?: number | null;
  st?: string | null;
  ht?: string | null;
  ft?: string | null;
};

export type EngineRoundBundle = {
  date: string;
  roundLabel: string;
  decisionLabel: string;
  decision: EngineDecision;
  ledger: EngineLedgerRound | null;
};

export function readEngineIndex(): EngineIndex | null {
  return has('engine/index.json') ? readJson<EngineIndex>('engine/index.json') : null;
}

export function readEngineRound(date: string): EngineDecision | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const relative = `engine/rounds/${date}.json`;
  return has(relative) ? readJson<EngineDecision>(relative) : null;
}

export function readEngineLedger(): EngineLedger | null {
  return has('engine/ledger.json') ? readJson<EngineLedger>('engine/ledger.json') : null;
}

export function readEngineLearning(): EngineLearning | null {
  return has('engine/learning.json') ? readJson<EngineLearning>('engine/learning.json') : null;
}

export function readMarkets(): EngineMarket[] {
  if (!has('markets.json')) return [];
  return readJson<{ markets: EngineMarket[] }>('markets.json').markets ?? [];
}

export function readLeagues(): EngineLeague[] {
  if (!has('leagues.json')) return [];
  return readJson<{ leagues: EngineLeague[] }>('leagues.json').leagues ?? [];
}

export function leagueLabel(code: string, leagues: EngineLeague[] = readLeagues()): string {
  const league = leagues.find((item) => item.code === code);
  return league ? `${league.country} · ${league.name}` : code;
}

export function readFocusRanked(decision: EngineDecision): FocusRankedRow[] {
  const ranked = decision.focus?.ranked;
  if (!ranked) return [];
  return ranked.rows.map((values) => {
    const row: Record<string, string | number> = {};
    ranked.fields.forEach((field, index) => { row[field] = values[index]; });
    return row as FocusRankedRow;
  });
}

export function readRoundRows(date: string): RoundRow[] | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const relative = `rounds/${date}.json`;
  if (!has(relative)) return null;
  const raw = readJson<{
    date: string;
    fields: string[];
    fixture_list: { d: string; k: string | null; h: string; a: string }[];
    rows: unknown[][];
  }>(relative);
  return raw.rows.map((values) => {
    const fixture = raw.fixture_list[values[0] as number];
    const row: Record<string, unknown> = { d: fixture.d, k: fixture.k, h: fixture.h, a: fixture.a };
    raw.fields.forEach((name, index) => {
      if (index < values.length) row[name] = values[index];
    });
    if (row.pc === undefined) row.pc = row.p;
    return row as RoundRow;
  });
}

export function readEngineBundles(): {
  index: EngineIndex | null;
  ledger: EngineLedger | null;
  learning: EngineLearning | null;
  rounds: EngineRoundBundle[];
} {
  const index = readEngineIndex();
  const ledger = readEngineLedger();
  const learning = readEngineLearning();
  if (!index) return { index: null, ledger, learning, rounds: [] };
  const ledgerByDate = new Map((ledger?.rounds ?? []).map((round) => [round.date, round]));
  const rounds = index.rounds
    .filter((round) => round.decision)
    .map((round) => {
      const decision = readEngineRound(round.date);
      if (!decision) return null;
      return {
        date: round.date,
        roundLabel: decision.round_label || round.date,
        decisionLabel: decision.label,
        decision,
        ledger: ledgerByDate.get(round.date) ?? null,
      };
    })
    .filter((round): round is EngineRoundBundle => round !== null)
    .sort((a, b) => a.date.localeCompare(b.date));
  return { index, ledger, learning, rounds };
}

export function defaultRoundDate(index: EngineIndex | null, rounds: EngineRoundBundle[]): string | null {
  if (!index) return null;
  const ordered = [...index.rounds].filter((round) => round.decision).sort((a, b) => a.date.localeCompare(b.date));
  const unsettled = ordered.find((round) => round.state !== 'settled');
  return (unsettled ?? ordered.at(-1))?.date ?? rounds.at(-1)?.date ?? null;
}

export function pickResult(
  ledger: EngineLedgerRound | null,
  pick: Pick<EnginePick, 'd' | 'h' | 'a' | 'm'>,
): EnginePickResult | null {
  return (ledger?.pick_results ?? []).find(
    (result) =>
      result.d === pick.d && result.h === pick.h && result.a === pick.a && result.m === pick.m,
  ) ?? null;
}

export function resultLabel(status: string | null | undefined): string {
  if (status === 'landed') return 'Landed';
  if (status === 'lost') return 'Lost';
  if (status === 'void') return 'Void';
  if (status === 'pending') return 'Pending';
  return 'No result';
}
