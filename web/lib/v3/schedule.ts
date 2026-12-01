// Pure round-schedule and MEL-v1 risk helpers. No server or React imports so the
// same module runs in the browser and under Node type-stripping tests.

export type ScheduleRound = {
  date: string;
  label: string;
  kind?: string;
  settled: boolean;
  fixtures?: number;
};

export type RoundPhase = 'Completed' | 'Past' | 'Current' | 'Upcoming';

export type NextScheduled = {
  date: string;
  label: string;
  state: string;
  published: boolean;
};

export type MelRiskLevel = 'standard' | 'reduced' | 'minimum';

export type MelRisk = {
  level: MelRiskLevel;
  label: string;
  drawdown: number;
  fraction: number;
  statement: string;
};

// MEL-v1 constants, mirrored from pipeline/bankroll.py. Kept together so the
// displayed risk state can never drift from the allocation formula by accident.
export const MEL_BASE_FRACTION = 0.0025;
export const MEL_SLOPE = 0.0175;
export const MEL_DRAWDOWN_SCALE = 0.2;

const ROUND_DAYS = new Set([0, 2, 6]); // Sunday, Tuesday, Saturday (UTC)
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

export function formatRoundLabel(date: string): string {
  const parsed = parseDate(date);
  if (Number.isNaN(parsed.getTime())) return date;
  return `${WEEKDAYS[parsed.getUTCDay()]} ${parsed.getUTCDate()} ${MONTHS[parsed.getUTCMonth()]}`;
}

export function nextScheduledRoundDate(today: string): string {
  const cursor = parseDate(today);
  if (Number.isNaN(cursor.getTime())) return '';
  for (let step = 0; step < 8; step += 1) {
    if (ROUND_DAYS.has(cursor.getUTCDay())) return cursor.toISOString().slice(0, 10);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return cursor.toISOString().slice(0, 10);
}

export function roundPhase(date: string, today: string, settled: boolean): RoundPhase {
  if (!date || date > today) return 'Upcoming';
  if (date === today) return 'Current';
  return settled ? 'Completed' : 'Past';
}

export function nextScheduledInfo(today: string, published: ScheduleRound[]): NextScheduled {
  const date = nextScheduledRoundDate(today);
  const match = published.find((round) => round.date === date);
  const label = match?.label || formatRoundLabel(date);
  if (!match) {
    return {
      date,
      label,
      state: 'Awaiting fixtures — no published round yet',
      published: false,
    };
  }
  if (date === today) {
    return {
      date,
      label,
      state: 'Today — picks appear after fixtures and a usable frozen snapshot',
      published: true,
    };
  }
  if (match.settled) return { date, label, state: 'Completed', published: true };
  return {
    date,
    label,
    state: 'Scheduled — picks appear after fixtures and a usable frozen snapshot',
    published: true,
  };
}

function formatPercent(value: number): string {
  const percent = value * 100;
  if (!Number.isFinite(percent)) return '–';
  const fixed = percent.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
  return `${fixed}%`;
}

export function melRisk(drawdown: number): MelRisk {
  const clamped = Number.isFinite(drawdown) ? Math.max(0, drawdown) : 0;
  const multiplier = Math.max(0, 1 - clamped / MEL_DRAWDOWN_SCALE);
  const fraction = MEL_BASE_FRACTION + MEL_SLOPE * multiplier;
  const level: MelRiskLevel = clamped >= MEL_DRAWDOWN_SCALE ? 'minimum' : clamped >= 0.1 ? 'reduced' : 'standard';
  const label = level === 'minimum' ? 'Minimum risk' : level === 'reduced' ? 'Reduced risk' : 'Standard risk';
  return {
    level,
    label,
    drawdown: clamped,
    fraction,
    statement: `${label} — ${formatPercent(clamped)} drawdown; next-round exposure is capped at ${formatPercent(fraction)} of available bankroll.`,
  };
}

export const RISK_REFERENCE =
  'MEL-v1 reference: 2.00% of available bankroll at 0% drawdown, 1.125% at 10%, 0.25% at 20%+.';

// The funded-bankroll chart is withheld until the record is long enough to read
// and the bankroll has actually moved. These are presentation thresholds only.
export const FUNDED_ROUND_CHART_MIN = 5;
export const MEANINGFUL_BANKROLL_CHANGE = 1.0;

export function shouldShowFundedChart(fundedRounds: number, bankroll: number, initialBankroll: number): boolean {
  return fundedRounds >= FUNDED_ROUND_CHART_MIN
    && Math.abs(bankroll - initialBankroll) >= MEANINGFUL_BANKROLL_CHANGE;
}

export const SCHEDULE_FACTS: readonly string[] = [
  'Rounds are Tuesday, Saturday and Sunday.',
  'Tuesday publishing: 10:00, 14:00 and 16:00 UTC; prices 13:00–17:30 UTC.',
  'Weekend publishing: Friday 15:00, 18:00 and 21:00 UTC when fixtures exist, with weekend retries; prices Saturday/Sunday 05:00–09:30 UTC.',
  'Picks appear after fixtures and a usable frozen snapshot are available.',
];
