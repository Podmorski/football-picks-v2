import type {
  ForwardValidationFile,
  ForwardValidationSeries,
  PrivateProposalsFile,
  ProposedTicket,
  ProposalRound,
  RankRow,
} from '@/lib/types';
import { buildOutcomeIndex, displayResultFor, displayTicketResult, type DisplayResult, type OutcomeRow } from './results.ts';

export type LedgerKey = 'flat' | 'adaptive';

export type LedgerSummary = {
  bankroll: number;
  available: number;
  staked: number;
  returned: number;
  net: number;
  roi: number | null;
  pendingExposure: number;
  currentDrawdown: number;
  maximumDrawdown: number;
  peak: number;
  terminalRounds: number;
};

export type TicketLedgerRow = {
  roundDate: string;
  type: ProposedTicket['type'];
  label: string;
  result: DisplayResult | null;
  stake: number;
  returned: number | null;
  net: number | null;
};

export type TicketCounts = {
  landed: number;
  lost: number;
  void: number;
  pending: number;
  settled: number;
  winRate: number | null;
};

export type LegCounts = {
  landed: number;
  lost: number;
  void: number;
  pending: number;
  settled: number;
  winRate: number | null;
};

export function ledgerSummary(validation: ForwardValidationFile, ledger: LedgerKey): LedgerSummary {
  const series: ForwardValidationSeries = ledger === 'flat' ? validation.primary.flat : validation.primary.mel;
  const exposure = Number(series.unresolved_exposure ?? 0);
  return {
    bankroll: series.bankroll,
    available: Math.max(0, series.bankroll - exposure),
    staked: series.staked,
    returned: series.returned,
    net: series.net,
    roi: series.roi,
    pendingExposure: exposure,
    currentDrawdown: series.peak > 0 ? (series.peak - series.bankroll) / series.peak : 0,
    maximumDrawdown: series.maximum_drawdown,
    peak: series.peak,
    terminalRounds: series.terminal_rounds,
  };
}

export function outcomeIndexes(
  documents: { date: string; rows: RankRow[] }[],
): Map<string, Map<string, OutcomeRow>> {
  return new Map(documents.map((document) => [document.date, buildOutcomeIndex(document.rows)]));
}

export function ticketStake(ticket: ProposedTicket, ledger: LedgerKey): number {
  if (ledger === 'flat') return Number(ticket.policies?.flat?.stake ?? ticket.flat_stake ?? 0);
  return Number(ticket.policies?.mel?.stake ?? ticket.mel?.stake ?? 0);
}

/** A funded ticket has an actual positive stake in the selected ledger. */
export function isFundedStake(stake: number): boolean {
  return Number.isFinite(stake) && stake > 1e-9;
}

export function fundedTicketRows(rows: TicketLedgerRow[]): TicketLedgerRow[] {
  return rows.filter((row) => isFundedStake(row.stake));
}

export function ticketReturn(
  ticket: ProposedTicket,
  index: Map<string, OutcomeRow> | undefined,
  isPastRound: boolean,
  stake: number,
): { result: DisplayResult | null; returned: number | null; net: number | null } {
  const result = displayTicketResult(ticket.legs, index ?? new Map(), isPastRound);
  if (!result || result.status === 'pending') {
    return { result, returned: null, net: null };
  }
  if (result.status === 'lost') return { result, returned: 0, net: -stake };
  if (result.status === 'void') return { result, returned: stake, net: 0 };
  let odds = 1;
  for (const leg of ticket.legs) {
    const legResult = displayResultFor(leg, index ?? new Map(), true);
    if (legResult?.status === 'landed') odds *= leg.odds;
  }
  const returned = stake * odds;
  return { result, returned, net: returned - stake };
}

export function ticketRows(
  proposals: PrivateProposalsFile,
  indexes: Map<string, Map<string, OutcomeRow>>,
  ledger: LedgerKey,
  todayDate: string,
): TicketLedgerRow[] {
  const rows: TicketLedgerRow[] = [];
  for (const round of [...proposals.rounds].sort((a, b) => a.round_date.localeCompare(b.round_date))) {
    const isPast = round.round_date < todayDate;
    for (const ticket of round.proposals) {
      if (ticket.status !== 'available') continue;
      const stake = ticketStake(ticket, ledger);
      const outcome = ticketReturn(ticket, indexes.get(round.round_date), isPast, stake);
      rows.push({
        roundDate: round.round_date,
        type: ticket.type,
        label: ticket.label,
        result: outcome.result,
        stake,
        returned: outcome.returned,
        net: outcome.net,
      });
    }
  }
  return rows;
}

export function ticketCounts(rows: TicketLedgerRow[]): TicketCounts {
  const counts = { landed: 0, lost: 0, void: 0, pending: 0 };
  for (const row of rows) {
    const status = row.result?.status ?? 'pending';
    counts[status] += 1;
  }
  const settled = counts.landed + counts.lost;
  return { ...counts, settled, winRate: settled > 0 ? counts.landed / settled : null };
}

export function legCounts(
  proposals: PrivateProposalsFile,
  indexes: Map<string, Map<string, OutcomeRow>>,
  todayDate: string,
): LegCounts {
  const counts = { landed: 0, lost: 0, void: 0, pending: 0 };
  for (const round of proposals.rounds) {
    if (!(round.round_date < todayDate)) continue;
    const roundCounts = legCountsForRound(round, indexes.get(round.round_date), true);
    counts.landed += roundCounts.landed;
    counts.lost += roundCounts.lost;
    counts.void += roundCounts.void;
    counts.pending += roundCounts.pending;
  }
  const settled = counts.landed + counts.lost;
  return { ...counts, settled, winRate: settled > 0 ? counts.landed / settled : null };
}

/** Unique-leg outcomes for one proposal round, using the same settlement rules. */
export function legCountsForRound(
  round: ProposalRound,
  index: Map<string, OutcomeRow> | undefined,
  isPastRound: boolean,
): LegCounts {
  const seen = new Map<string, string>();
  for (const ticket of round.proposals) {
    if (ticket.status !== 'available') continue;
    for (const leg of ticket.legs) {
      const result = displayResultFor(leg, index ?? new Map(), isPastRound);
      seen.set(`${leg.d}|${leg.h}|${leg.a}|${leg.m}`, result?.status ?? 'pending');
    }
  }
  return legCountsFromStatuses(seen);
}

/** Unique-leg outcomes for the funded tickets of one round only. */
export function fundedLegCountsForRound(
  round: ProposalRound,
  index: Map<string, OutcomeRow> | undefined,
  isPastRound: boolean,
  ledger: LedgerKey,
): LegCounts {
  const seen = new Map<string, string>();
  for (const ticket of round.proposals) {
    if (ticket.status !== 'available') continue;
    if (!isFundedStake(ticketStake(ticket, ledger))) continue;
    for (const leg of ticket.legs) {
      const result = displayResultFor(leg, index ?? new Map(), isPastRound);
      seen.set(`${leg.d}|${leg.h}|${leg.a}|${leg.m}`, result?.status ?? 'pending');
    }
  }
  return legCountsFromStatuses(seen);
}

function legCountsFromStatuses(seen: Map<string, string>): LegCounts {
  const counts = { landed: 0, lost: 0, void: 0, pending: 0 };
  for (const status of seen.values()) counts[status as keyof typeof counts] += 1;
  const settled = counts.landed + counts.lost;
  return { ...counts, settled, winRate: settled > 0 ? counts.landed / settled : null };
}
