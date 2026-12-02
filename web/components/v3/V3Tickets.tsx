'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';

import MetricCard from '@/components/dashboard/MetricCard';
import { pct } from '@/components/v3/RecommendationCard';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { loadV3ForwardValidation, loadV3Markets, loadV3Proposals, loadV3Round } from '@/lib/v3/data';
import { useRoundNav } from '@/components/dashboard/roundNav';
import { roundPhase } from '@/lib/v3/schedule';
import { useRoundParam } from '@/lib/v3/useParam';
import {
  ledgerSummary, legCounts, outcomeIndexes, ticketCounts, ticketReturn, ticketRows, ticketStake,
  type LedgerKey,
} from '@/lib/v3/forward';
import { displayResultFor, type OutcomeRow } from '@/lib/v3/results';
import type { ForwardValidationFile, MarketMeta, PrivateProposalsFile, ProposedTicket, RankRow } from '@/lib/types';

const LEDGER: LedgerKey = 'adaptive';

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; proposals: PrivateProposalsFile | null; validation: ForwardValidationFile | null; markets: Record<string, MarketMeta>; rounds: { date: string; rows: RankRow[] }[] };

function ActiveTicketsTable({
  tickets, date, todayDate, activeIndex, ledger, markets,
}: {
  tickets: ProposedTicket[];
  date: string;
  todayDate: string;
  activeIndex: Map<string, OutcomeRow>;
  ledger: LedgerKey;
  markets: Record<string, MarketMeta>;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const isPastRound = date < todayDate;
  return (
    <div className="rounded-xl border border-border bg-card">
      <Table className="min-w-[58rem]">
        <TableHeader>
          <TableRow>
            {['Ticket', 'Legs', 'Combined chance', 'Combined odds', 'Stake / allocation', 'Result', ''].map((label) => (
              <TableHead key={label}>{label}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {tickets.map((ticket) => {
            const key = ticket.type;
            const isOpen = expanded === key;
            if (ticket.status !== 'available') {
              return (
                <TableRow key={key}>
                  <TableCell className="font-medium">{ticket.label}</TableCell>
                  <TableCell>–</TableCell><TableCell>–</TableCell><TableCell>–</TableCell>
                  <TableCell className="text-muted-foreground">Unbet</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{ticket.reason || 'Unavailable'}</TableCell>
                  <TableCell />
                </TableRow>
              );
            }
            const stake = ticketStake(ticket, ledger);
            const outcome = ticketReturn(ticket, activeIndex, isPastRound, stake);
            return (
              <Fragment key={key}>
                <TableRow>
                  <TableCell className="font-medium">{ticket.label}</TableCell>
                  <TableCell>{ticket.legs.length}</TableCell>
                  <TableCell className="tabular">{pct(ticket.combined_probability)}</TableCell>
                  <TableCell className="tabular">{ticket.combined_odds?.toFixed(2) ?? '–'}</TableCell>
                  <TableCell className="tabular">{ledger === 'flat' ? 'Flat' : 'Adaptive'} {stake.toFixed(2)}</TableCell>
                  <TableCell>{outcome.result ? <Badge variant={outcome.result.variant}>{outcome.result.label}</Badge> : <span className="text-xs text-muted-foreground">–</span>}</TableCell>
                  <TableCell>
                    <button type="button" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? null : key)} className="text-xs font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                      Details
                    </button>
                  </TableCell>
                </TableRow>
                {isOpen ? (
                  <TableRow>
                    <TableCell colSpan={7} className="bg-muted/30 whitespace-normal">
                      <div className="space-y-3 py-1">
                        <ol className="divide-y divide-border">
                          {ticket.legs.map((leg) => {
                            const legResult = displayResultFor(leg, activeIndex, isPastRound);
                            return (
                              <li key={`${leg.d}|${leg.h}|${leg.a}|${leg.m}`} className="flex items-start justify-between gap-3 py-2">
                                <div className="min-w-0">
                                  <p className="text-sm font-medium">{markets[leg.m]?.plain ?? 'Selected market'}</p>
                                  <p className="text-xs text-muted-foreground">{leg.h} v {leg.a} · Chance {pct(leg.pc)} · Odds {leg.odds.toFixed(2)}</p>
                                </div>
                                {legResult ? <Badge variant={legResult.variant}>{legResult.label}</Badge> : null}
                              </li>
                            );
                          })}
                        </ol>
                        <div className="text-xs text-muted-foreground">
                          {ticket.construction?.band_message ? <p>Combined odds: {ticket.construction.band_message}.</p> : null}
                          {ticket.construction?.individual_floor_relaxed ? <p>{ticket.construction.individual_floor_message}</p> : null}
                          {ticket.construction?.overlap_relaxed ? <p>{ticket.construction.overlap_message}</p> : null}
                        </div>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : null}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

export default function V3Tickets({ todayDate, roundOptions }: { todayDate: string; roundOptions: { date: string; label: string; kind: string; fixtures: number; settled: boolean }[] }) {
  const [state, setState] = useState<LoadState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadV3Proposals(), loadV3ForwardValidation(), loadV3Markets()])
      .then(async ([proposals, validation, markets]) => {
        const rounds = proposals
          ? await Promise.all(proposals.rounds.map(async (round) => {
              const data = await loadV3Round(round.round_date).catch(() => ({ rows: [], fixtures: 0 }));
              return { date: round.round_date, rows: data.rows };
            }))
          : [];
        if (!cancelled) setState({ status: 'ready', proposals, validation, markets, rounds });
      })
      .catch((error: Error) => { if (!cancelled) setState({ status: 'error', message: error.message }); });
    return () => { cancelled = true; };
  }, []);

  const roundOptionsByDate = useMemo(() => new Map(roundOptions.map((round) => [round.date, round])), [roundOptions]);
  const roundDates = useMemo(
    () => state.status === 'ready' && state.proposals
      ? state.proposals.rounds.map((round) => round.round_date).sort((a, b) => a.localeCompare(b))
      : [],
    [state],
  );
  const round = useRoundParam('round', roundDates, roundDates.at(-1) ?? '', state.status === 'ready');
  const activeRound = useMemo(() => {
    if (state.status !== 'ready' || !state.proposals) return null;
    return state.proposals.rounds.find((item) => item.round_date === round.value) ?? null;
  }, [state, round.value]);
  const navRounds = useMemo(
    () => roundDates.map((date) => ({
      date,
      label: roundOptionsByDate.get(date)?.label ?? date,
    })),
    [roundDates, roundOptionsByDate],
  );
  useRoundNav(state.status === 'ready' ? {
    surface: 'tickets',
    rounds: navRounds,
    value: round.value,
    onChange: round.setValue,
  } : null);
  const indexes = useMemo(
    () => state.status === 'ready' ? outcomeIndexes(state.rounds) : new Map(),
    [state],
  );
  const rows = useMemo(
    () => state.status === 'ready' && state.proposals
      ? ticketRows(state.proposals, indexes, LEDGER, todayDate)
      : [],
    [state, indexes, todayDate],
  );
  const tickets = useMemo(() => ticketCounts(rows), [rows]);
  const legs = useMemo(
    () => state.status === 'ready' && state.proposals
      ? legCounts(state.proposals, indexes, todayDate)
      : { landed: 0, lost: 0, void: 0, pending: 0, settled: 0, winRate: null },
    [state, indexes, todayDate],
  );
  const summary = state.status === 'ready' && state.validation
    ? ledgerSummary(state.validation, LEDGER)
    : null;
  const activeLabel = activeRound
    ? roundOptionsByDate.get(activeRound.round_date)?.label ?? activeRound.round_date
    : '';
  const activeLatest = Boolean(activeRound && activeRound.round_date === roundDates.at(-1));
  const activePhase = activeRound
    ? roundPhase(activeRound.round_date, todayDate, roundOptionsByDate.get(activeRound.round_date)?.settled ?? activeRound.round_date < todayDate)
    : null;
  const activeIndex = activeRound ? indexes.get(activeRound.round_date) ?? new Map() : new Map();
  const activeIsPast = Boolean(activeRound && activeRound.round_date < todayDate);
  const activePendingExposure = activeRound
    ? activeRound.proposals
        .filter((ticket) => ticket.status === 'available')
        .reduce((total, ticket) => {
          const stake = ticketStake(ticket, LEDGER);
          const outcome = ticketReturn(ticket, activeIndex, activeIsPast, stake);
          return activeIsPast && (outcome.result === null || outcome.result.status === 'pending') ? total + stake : total;
        }, 0)
    : 0;

  if (state.status === 'loading') return <p role="status" className="text-sm text-muted-foreground">Loading tracked tickets.</p>;
  if (state.status === 'error') return <p role="alert" className="text-sm text-muted-foreground">Tracked ticket data could not be loaded: {state.message}</p>;
  if (!state.proposals) return <p className="rounded-2xl border border-dashed px-4 py-8 text-sm text-muted-foreground">Tracked forward tickets are unavailable in this build.</p>;
  if (!activeRound) return <p className="rounded-2xl border border-dashed px-4 py-8 text-sm text-muted-foreground">No tracked forward proposal rounds are available.</p>;

  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Tickets{activeLabel ? ` — ${activeLabel}` : ''}</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">Tracked forward proposals and their ledger. Suggested combinations on <Link href="/v3" className="underline underline-offset-4">Daily</Link> are separate previews and have no bankroll attached.</p>
      </header>

      {round.unavailable ? (
        <p className="rounded-lg border border-border bg-muted/25 px-3 py-2 text-sm text-muted-foreground">
          That round is not in the tracked proposal set. Showing {activeLabel || 'the latest tracked round'} instead.
        </p>
      ) : null}

      {summary ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Forward bank summary <span className="text-sm font-normal text-muted-foreground">· current overall Adaptive ledger</span></h2>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard label="Current bankroll" value={summary.bankroll.toFixed(2)} />
            <MetricCard label="Available" value={summary.available.toFixed(2)} />
            <MetricCard label="Net units" value={summary.net.toFixed(2)} />
            <MetricCard label="ROI" value={summary.terminalRounds === 0 ? 'No settled rounds yet' : pct(summary.roi)} />
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground sm:grid-cols-3 lg:grid-cols-6">
            <span>Staked <strong className="tabular text-foreground">{summary.staked.toFixed(2)}</strong></span>
            <span>Returned <strong className="tabular text-foreground">{summary.returned.toFixed(2)}</strong></span>
            <span>Winning tickets <strong className="text-foreground">{tickets.landed}/{tickets.settled}</strong>{tickets.winRate === null ? '' : ` · ${pct(tickets.winRate)}`}</span>
            <span>Winning legs <strong className="text-foreground">{legs.landed}/{legs.settled}</strong>{legs.winRate === null ? '' : ` · ${pct(legs.winRate)}`}</span>
            <span>Exposure <strong className="tabular text-foreground">{summary.pendingExposure.toFixed(2)}</strong></span>
            <span>Drawdown <strong className="text-foreground">{pct(summary.currentDrawdown)} / {pct(summary.maximumDrawdown)}</strong></span>
          </div>
          {tickets.settled === 0 ? <p className="text-xs text-muted-foreground">No settled rounds yet. ROI and win percentages are not reported.</p> : null}
        </section>
      ) : (
        <p className="rounded-2xl border border-dashed px-4 py-4 text-sm text-muted-foreground">No matching forward bank ledger is available for these tracked tickets.</p>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">Tickets — {activeLabel}</h2>
            <p className="max-w-2xl text-sm text-muted-foreground">
              {activeLatest
                ? 'Latest tracked round. The bank summary above is the current overall ledger.'
                : 'Viewing a past tracked round. The bank summary above is the current overall ledger, not this round.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activePhase ? <Badge variant="secondary">{activePhase}</Badge> : null}
            {activePendingExposure > 0 ? (
              <span className="text-xs text-muted-foreground">Pending exposure <strong className="tabular text-foreground">{activePendingExposure.toFixed(2)}</strong></span>
            ) : null}
          </div>
        </div>
        <ActiveTicketsTable tickets={activeRound.proposals} date={activeRound.round_date} todayDate={todayDate} activeIndex={activeIndex} ledger={LEDGER} markets={state.markets} />
      </section>

      <details className="rounded-xl border border-border px-4 py-2 text-sm">
        <summary className="cursor-pointer font-medium">Research and technical details</summary>
        <div className="mt-3 space-y-2 text-xs text-muted-foreground">
          <p>The primary Tickets view uses Adaptive allocations only.</p>
          {state.validation ? (
            <p>
              Flat ledger (research only): staked {state.validation.primary.flat.staked.toFixed(2)}; returned {state.validation.primary.flat.returned.toFixed(2)};
              net {state.validation.primary.flat.net.toFixed(2)}; ROI {pct(state.validation.primary.flat.roi)} over {state.validation.primary.flat.terminal_rounds} settled rounds.
            </p>
          ) : null}
        </div>
      </details>
    </div>
  );
}
