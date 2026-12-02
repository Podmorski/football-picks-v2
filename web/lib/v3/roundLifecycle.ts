// Pure round lifecycle classification. Evidence comes from the round index,
// data health and the presence of frozen recommendation/proposal data.
import { formatRoundLabel, nextScheduledRoundDate } from './schedule.ts';

export type RoundIndexEvidence = {
  date: string;
  label?: string;
  kind: string;
  fixtures?: number;
  picks: number;
  settled: boolean;
  settled_count?: number;
  rows?: number;
};

export type RoundHealthEvidence = {
  date: string;
  fixtures: number;
  pending_fixtures: number;
  settled_fixtures: number;
  next_retry: string;
};

export type RoundEvidence = {
  date: string;
  today: string;
  index?: RoundIndexEvidence | null;
  health?: RoundHealthEvidence | null;
  hasProposal?: boolean;
  hasPreview?: boolean;
  hasDaily?: boolean;
};

export type RoundStateKey =
  | 'example'
  | 'partial'
  | 'completed'
  | 'settling'
  | 'active'
  | 'frozen'
  | 'awaiting-snapshot'
  | 'awaiting-publication'
  | 'awaiting-fixtures';

export type RoundState = { key: RoundStateKey; label: string };

export type NextRoundStatus = {
  date: string;
  label: string;
  state: RoundState;
  action: string;
  published: boolean;
};

function publishingAction(date: string): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  const weekday = Number.isNaN(parsed.getTime()) ? -1 : parsed.getUTCDay();
  if (weekday === 2) return 'Tuesday publishing runs 10:00, 14:00 and 16:00 UTC.';
  if (weekday === 0 || weekday === 6) return 'Weekend publishing runs Friday 15:00, 18:00 and 21:00 UTC, with Saturday/Sunday retries.';
  return 'Publishing follows the Tuesday/Saturday/Sunday schedule.';
}

export function classifyRound(evidence: RoundEvidence): RoundState {
  const { date, today, index, health } = evidence;
  const hasSnapshot = Boolean(evidence.hasProposal || evidence.hasPreview || evidence.hasDaily);

  if (index?.kind === 'example') return { key: 'example', label: 'Example/retrospective' };
  if (health && health.pending_fixtures > 0) return { key: 'partial', label: 'Partially settled/source pending' };
  if (index?.settled && date <= today) return { key: 'completed', label: 'Completed' };
  if (date < today) {
    if (index && !index.settled) return { key: 'settling', label: 'Settling' };
    return { key: 'completed', label: 'Completed' };
  }
  if (date === today) {
    if (index && index.picks > 0) {
      return hasSnapshot
        ? { key: 'frozen', label: 'Active — recommendations/proposals frozen' }
        : { key: 'active', label: 'Active' };
    }
    if (index && (index.fixtures ?? 0) > 0) return { key: 'awaiting-publication', label: 'Fixtures found, awaiting publication' };
    return { key: 'awaiting-fixtures', label: 'Awaiting fixtures' };
  }
  if (index && index.picks > 0) {
    return hasSnapshot
      ? { key: 'frozen', label: 'Upcoming — recommendations/proposals frozen' }
      : { key: 'awaiting-snapshot', label: 'Upcoming — published, awaiting usable price snapshot' };
  }
  if (index && (index.fixtures ?? 0) > 0) return { key: 'awaiting-publication', label: 'Fixtures found, awaiting publication' };
  return { key: 'awaiting-fixtures', label: 'Awaiting fixtures' };
}

export function nextRoundStatus(today: string, evidence: RoundEvidence[]): NextRoundStatus {
  const date = nextScheduledRoundDate(today);
  const match = evidence.find((item) => item.date === date) ?? { date, today };
  const state = classifyRound(match);
  const index = match.index;
  const action = match.health?.next_retry
    ? `Next retry ${match.health.next_retry}.`
    : index && index.picks > 0
      ? 'Published round; the next update follows the scheduled publishing runs.'
      : publishingAction(date);
  return {
    date,
    label: index?.label || formatRoundLabel(date),
    state,
    action,
    published: Boolean(index),
  };
}
