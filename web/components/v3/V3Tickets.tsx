'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';

import { V3Metric, pct, signedPct } from '@/components/v3/RecommendationCard';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { loadV3ForwardValidation, loadV3Markets, loadV3Proposals, loadV3Round } from '@/lib/v3/data';
import {
  ledgerSummary, legCounts, outcomeIndexes, ticketCounts, ticketReturn, ticketRows, ticketStake,
  type LedgerKey,
} from '@/lib/v3/forward';
import { displayResultFor, type OutcomeRow } from '@/lib/v3/results';
import type { ForwardValidationFile, MarketMeta, PrivateProposalsFile, ProposedTicket, RankRow } from '@/lib/types';

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; proposals: PrivateProposalsFile | null; validation: ForwardValidationFile | null; markets: Record<string, MarketMeta>; rounds: { date: string; rows: RankRow[] }[] };

function StatusBadge({ result }: { result: ReturnType<typeof ticketReturn>['result'] }) {
  return result ? <Badge variant={result.variant}>{result.label}</Badge> : null;
}

function TrackedTicket({
  ticket, date, todayDate, activeIndex, ledger, markets,
}: {
  ticket: ProposedTicket;
  date: string;
  todayDate: string;
  activeIndex: Map<string, OutcomeRow>;
  ledger: LedgerKey;
  markets: Record<string, MarketMeta>;
}) {
  const isPastRound = date < todayDate;
  if (ticket.status !== 'available') {
    return (
      <Card className="border-dashed">
        <CardHeader><h3 className="text-lg font-semibold">{ticket.label}</h3></CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p>{ticket.reason || 'No valid construction is available.'}</p>
          <p>Allocation unbet.</p>
        </CardContent>
      </Card>
    );
  }
  const stake = ticketStake(ticket, ledger);
  const outcome = ticketReturn(ticket, activeIndex, isPastRound, stake);
  return (
    <Card>
      <CardHeader className="gap-2">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-lg font-semibold">{ticket.label}</h3>
          <StatusBadge result={outcome.result} />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <V3Metric label="Legs" value={String(ticket.legs.length)} />
          <V3Metric label="Combined chance" value={pct(ticket.combined_probability)} />
          <V3Metric label="Combined odds" value={ticket.combined_odds?.toFixed(2) ?? '–'} />
          <V3Metric label={ledger === 'flat' ? 'Flat stake' : 'Adaptive stake'} value={stake.toFixed(2)} />
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <details className="rounded-lg border border-border px-3 py-1">
          <summary className="flex min-h-10 cursor-pointer items-center text-sm font-medium">View {ticket.legs.length} leg{ticket.legs.length === 1 ? '' : 's'}</summary>
          <ol className="space-y-2 pb-3 pt-1">
            {ticket.legs.map((leg) => {
              const legResult = displayResultFor(leg, activeIndex, isPastRound);
              return (
                <li key={`${leg.d}|${leg.h}|${leg.a}|${leg.m}`} className="flex items-start justify-between gap-2 border-b border-border/60 pb-2 last:border-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{markets[leg.m]?.plain ?? 'Selected market'}</p>
                    <p className="text-xs text-muted-foreground">{leg.h} v {leg.a}</p>
                    <p className="tabular mt-1 text-xs text-muted-foreground">Chance {pct(leg.pc)} · Odds {leg.odds.toFixed(2)}</p>
                  </div>
                  {legResult ? <Badge variant={legResult.variant}>{legResult.label}</Badge> : null}
                </li>
              );
            })}
          </ol>
        </details>
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer font-medium underline decoration-border underline-offset-4">Technical details</summary>
          <div className="mt-1 space-y-1">
            {ticket.construction?.band_message ? <p>Combined odds: {ticket.construction.band_message}.</p> : null}
            {ticket.construction?.individual_floor_relaxed ? <p>{ticket.construction.individual_floor_message}</p> : null}
            {ticket.construction?.overlap_relaxed ? <p>{ticket.construction.overlap_message}</p> : null}
            {ticket.model_ev !== undefined && ticket.model_ev !== null ? <p>Model return {signedPct(ticket.model_ev)}.</p> : null}
          </div>
        </details>
      </CardContent>
    </Card>
  );
}

export default function V3Tickets({ todayDate, roundOptions }: { todayDate: string; roundOptions: { date: string; label: string }[] }) {
  const [ledger, setLedger] = useState<LedgerKey>('adaptive');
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

  const activeRound = useMemo(() => {
    if (state.status !== 'ready' || !state.proposals) return null;
    return [...state.proposals.rounds].sort((a, b) => b.round_date.localeCompare(a.round_date))[0] ?? null;
  }, [state]);
  const indexes = useMemo(
    () => state.status === 'ready' ? outcomeIndexes(state.rounds) : new Map(),
    [state],
  );
  const rows = useMemo(
    () => state.status === 'ready' && state.proposals
      ? ticketRows(state.proposals, indexes, ledger, todayDate)
      : [],
    [state, indexes, ledger, todayDate],
  );
  const tickets = useMemo(() => ticketCounts(rows), [rows]);
  const legs = useMemo(
    () => state.status === 'ready' && state.proposals
      ? legCounts(state.proposals, indexes, todayDate)
      : { landed: 0, lost: 0, void: 0, pending: 0, settled: 0, winRate: null },
    [state, indexes, todayDate],
  );
  const summary = state.status === 'ready' && state.validation
    ? ledgerSummary(state.validation, ledger)
    : null;
  const activeLabel = activeRound
    ? roundOptions.find((round) => round.date === activeRound.round_date)?.label ?? activeRound.round_date
    : '';

  if (state.status === 'loading') return <p role="status" className="text-sm text-muted-foreground">Loading tracked tickets.</p>;
  if (state.status === 'error') return <p role="alert" className="text-sm text-muted-foreground">Tracked ticket data could not be loaded: {state.message}</p>;
  if (!state.proposals) return <p className="rounded-2xl border border-dashed px-4 py-8 text-sm text-muted-foreground">Tracked forward tickets are unavailable in this build.</p>;
  if (!activeRound) return <p className="rounded-2xl border border-dashed px-4 py-8 text-sm text-muted-foreground">No tracked forward proposal rounds are available.</p>;

  const activeIndex = indexes.get(activeRound.round_date) ?? new Map();
  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Tickets{activeLabel ? ` — ${activeLabel}` : ''}</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">Tracked forward proposals and their ledger. Suggested combinations on <Link href="/v3" className="underline underline-offset-4">Daily</Link> are separate previews and have no bankroll attached.</p>
      </header>

      {summary ? (
        <section className="space-y-3 rounded-xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Forward bank summary</h2>
            <Tabs value={ledger} onValueChange={(value) => setLedger(value as LedgerKey)}>
              <TabsList aria-label="Ledger">
                <TabsTrigger value="flat">Flat</TabsTrigger>
                <TabsTrigger value="adaptive">Adaptive</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-lg border border-border bg-muted/25 p-3"><p className="text-xs text-muted-foreground">Current bankroll</p><p className="tabular mt-1 text-2xl font-semibold">{summary.bankroll.toFixed(2)}</p></div>
            <div className="rounded-lg border border-border bg-muted/25 p-3"><p className="text-xs text-muted-foreground">Available</p><p className="tabular mt-1 text-2xl font-semibold">{summary.available.toFixed(2)}</p></div>
            <div className="rounded-lg border border-border bg-muted/25 p-3"><p className="text-xs text-muted-foreground">Net units</p><p className="tabular mt-1 text-2xl font-semibold">{summary.net.toFixed(2)}</p></div>
            <div className="rounded-lg border border-border bg-muted/25 p-3"><p className="text-xs text-muted-foreground">ROI</p><p className="mt-1 text-lg font-semibold">{summary.terminalRounds === 0 ? 'No settled rounds yet' : pct(summary.roi)}</p></div>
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
        <h2 className="text-xl font-semibold tracking-tight">Active tracked tickets</h2>
        <div className="space-y-3">
          {activeRound.proposals.map((ticket) => (
            <TrackedTicket key={ticket.type} ticket={ticket} date={activeRound.round_date} todayDate={todayDate} activeIndex={activeIndex} ledger={ledger} markets={state.markets} />
          ))}
        </div>
      </section>
    </div>
  );
}
