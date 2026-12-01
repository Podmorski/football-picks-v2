'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';

import PerformanceChart from '@/components/performance-chart';
import { V3Metric, pct, signedPct } from '@/components/v3/RecommendationCard';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { loadV3ForwardValidation, loadV3Proposals, loadV3Round } from '@/lib/v3/data';
import { ledgerSummary, outcomeIndexes, ticketCounts, ticketRows, type LedgerKey } from '@/lib/v3/forward';
import type {
  BestBetsRecordFile, DailyBestRecordFile, DataHealthFile, ForwardValidationFile, PreregistrationFile,
  PrivateProposalsFile, ProposalRecordFile, RankRow, TypeBacktestFile,
} from '@/lib/types';

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; proposals: PrivateProposalsFile | null; validation: ForwardValidationFile | null; rounds: { date: string; rows: RankRow[] }[] };

const LEDGER: LedgerKey = 'adaptive';

function units(value: number | null | undefined): string {
  return value === null || value === undefined ? '–' : `${value > 0 ? '+' : ''}${value.toFixed(2)}`;
}

function DataHealth({ health }: { health: DataHealthFile | null }) {
  if (!health || health.unsettled_rounds.length === 0) return <p className="text-sm text-muted-foreground">Data is up to date.</p>;
  return (
    <div className="space-y-2">
      {health.unsettled_rounds.map((round) => (
        <Card key={round.date} className="border-warning/40 bg-warning/10 p-3 text-sm">
          <p className="font-medium">{round.label}: {round.pending_fixtures} fixtures / {round.rows.pending} rows pending</p>
          <p className="text-xs text-muted-foreground">
            Source pending {round.pending_reasons.source_pending_fixtures}; unmatched {round.pending_reasons.unmatched_fixtures}; ambiguous {round.pending_reasons.ambiguous_fixtures}. Next retry {round.next_retry}.
          </p>
        </Card>
      ))}
    </div>
  );
}

export default function PerformanceOverview({
  daily, proposalRecord, health, preregistration, legacy, typeBacktest, todayDate,
}: {
  daily: DailyBestRecordFile | null;
  proposalRecord: ProposalRecordFile | null;
  health: DataHealthFile | null;
  preregistration: PreregistrationFile | null;
  legacy: BestBetsRecordFile | null;
  typeBacktest: TypeBacktestFile | null;
  todayDate: string;
}) {
  const [tab, setTab] = useState<'picks' | 'tickets'>('picks');
  const [state, setState] = useState<LoadState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadV3Proposals(), loadV3ForwardValidation()])
      .then(async ([proposals, validation]) => {
        const rounds = proposals
          ? await Promise.all(proposals.rounds.map(async (round) => {
              const data = await loadV3Round(round.round_date).catch(() => ({ rows: [], fixtures: 0 }));
              return { date: round.round_date, rows: data.rows };
            }))
          : [];
        if (!cancelled) setState({ status: 'ready', proposals, validation, rounds });
      })
      .catch((error: Error) => { if (!cancelled) setState({ status: 'error', message: error.message }); });
    return () => { cancelled = true; };
  }, []);

  const indexes = useMemo(
    () => state.status === 'ready' ? outcomeIndexes(state.rounds) : new Map(),
    [state],
  );
  const rows = useMemo(
    () => state.status === 'ready' && state.proposals
      ? ticketRows(state.proposals, indexes, LEDGER, todayDate).sort((a, b) => b.roundDate.localeCompare(a.roundDate))
      : [],
    [state, indexes, todayDate],
  );
  const counts = useMemo(() => ticketCounts(rows), [rows]);
  const summary = state.status === 'ready' && state.validation ? ledgerSummary(state.validation, LEDGER) : null;
  const settledPicks = daily?.cumulative.settled ?? 0;
  const expectedRate = daily && settledPicks > 0 ? daily.cumulative.expected_landed_settled / settledPicks : null;
  const landedRate = daily && settledPicks > 0 ? daily.cumulative.landed / settledPicks : null;
  const picksSeries = useMemo(() => {
    if (!daily) return [];
    let total = 0;
    return daily.rounds.map((round) => {
      total += round.net;
      return { label: round.round_date.slice(5), value: total };
    });
  }, [daily]);
  const ticketSeries = proposalRecord?.mel.series.map((point) => ({ label: point.round_date.slice(5), value: point.bankroll })) ?? [];

  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Performance</h1>
        <p className="text-sm text-muted-foreground">Forward records only. Retrospective and research material is kept separate below.</p>
      </header>

      {state.status === 'error' ? <p role="alert" className="text-sm text-muted-foreground">Forward ticket data could not be loaded: {state.message}</p> : null}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Current bankroll</p><p className="tabular mt-1 text-2xl font-semibold">{summary ? summary.bankroll.toFixed(2) : 'Unavailable'}</p></div>
        <div className="rounded-xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Net units</p><p className="tabular mt-1 text-2xl font-semibold">{summary ? units(summary.net) : 'Unavailable'}</p></div>
        <div className="rounded-xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">ROI</p><p className="mt-1 text-lg font-semibold">{summary ? (summary.terminalRounds === 0 ? 'No settled rounds yet' : signedPct(summary.roi)) : 'Unavailable'}</p></div>
        <div className="rounded-xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Win rate</p><p className="mt-1 text-lg font-semibold">{counts.settled > 0 ? `${counts.landed}/${counts.settled} · ${pct(counts.winRate)}` : 'No settled tickets yet'}</p></div>
      </section>
      <p className="text-sm text-muted-foreground">
        Settled rounds / picks: {daily ? `${daily.cumulative.settled_rounds} / ${settledPicks}` : 'unavailable'} · Pending exposure: {summary ? summary.pendingExposure.toFixed(2) : 'unavailable'}.
      </p>
      <p className="text-xs text-muted-foreground">Bankroll, net, ROI and exposure are the Adaptive forward-ticket ledger. Win rate is settled forward tickets. Settled rounds/picks are the separate Daily-best forward record.</p>

      {ticketSeries.length >= 2 ? (
        <PerformanceChart points={ticketSeries} ariaLabel="Forward ticket bankroll" valueLabel="Bankroll" />
      ) : picksSeries.length >= 2 ? (
        <PerformanceChart points={picksSeries} ariaLabel="Daily-best forward cumulative net units" valueLabel="Net units" />
      ) : (
        <p className="rounded-xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">No forward series has at least two points yet.</p>
      )}

      <section>
        <h2 className="text-sm font-semibold">Data health</h2>
        <DataHealth health={health} />
      </section>

      <Tabs value={tab} onValueChange={(value) => setTab(value as 'picks' | 'tickets')}>
        <TabsList aria-label="Performance views">
          <TabsTrigger value="picks">Picks</TabsTrigger>
          <TabsTrigger value="tickets">Tickets</TabsTrigger>
        </TabsList>

      <TabsContent value="picks">
        <section className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {daily && settledPicks > 0
              ? `Expected ${(expectedRate! * 100).toFixed(1)}% to land; ${(landedRate! * 100).toFixed(1)}% landed over ${settledPicks} settled picks.`
              : 'No settled forward picks yet.'}
          </p>
          {daily && daily.rounds.length > 0 ? (
            <div className="overflow-x-auto rounded-2xl border border-border">
              <table className="w-full min-w-[48rem] text-sm">
                <thead><tr className="bg-muted/60 text-xs text-muted-foreground">
                  {['Round', 'Selected', 'Landed', 'Lost', 'Void', 'Pending', 'Net', 'ROI'].map((label) => <th key={label} className="px-3 py-2 text-left font-medium">{label}</th>)}
                </tr></thead>
                <tbody>{daily.rounds.map((round) => (
                  <tr key={round.round_date} className="border-t">
                    <td className="px-3 py-2">{round.round_date}</td><td className="tabular px-3 py-2">{round.selected}</td>
                    <td className="tabular px-3 py-2">{round.landed}</td><td className="tabular px-3 py-2">{round.lost}</td>
                    <td className="tabular px-3 py-2">{round.void}</td><td className="tabular px-3 py-2">{round.pending}</td>
                    <td className="tabular px-3 py-2">{units(round.net)}</td><td className="tabular px-3 py-2">{signedPct(round.roi)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <p className="text-sm text-muted-foreground">No settled forward picks yet.</p>}
        </section>
      </TabsContent>

      <TabsContent value="tickets">
        <section className="space-y-3">
          {rows.length > 0 ? (
            <div className="overflow-x-auto rounded-2xl border border-border">
              <table className="w-full min-w-[46rem] text-sm">
                <thead><tr className="bg-muted/60 text-xs text-muted-foreground">
                  {['Round', 'Ticket type', 'Result', 'Stake', 'Return', 'Net'].map((label) => <th key={label} className="px-3 py-2 text-left font-medium">{label}</th>)}
                </tr></thead>
                <tbody>{rows.map((row) => (
                  <tr key={`${row.roundDate}|${row.type}`} className="border-t">
                    <td className="px-3 py-2">{row.roundDate}</td><td className="px-3 py-2">{row.label}</td>
                    <td className="px-3 py-2">{row.result?.label ?? 'Pending'}</td><td className="tabular px-3 py-2">{row.stake.toFixed(2)}</td>
                    <td className="tabular px-3 py-2">{row.returned === null ? '–' : row.returned.toFixed(2)}</td>
                    <td className="tabular px-3 py-2">{units(row.net)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <p className="text-sm text-muted-foreground">Tracked forward tickets are unavailable in this build.</p>}
        </section>
      </TabsContent>
      </Tabs>

      <details className="rounded-xl border border-border px-4 py-2 text-sm">
        <summary className="cursor-pointer font-medium">Research and technical details</summary>
        <div className="mt-3 space-y-3 text-xs text-muted-foreground">
          <p>Retrospective reconstructions and replay information remain separate from the forward records above and are not used for forward ROI.</p>
          {legacy ? <p>Legacy 58% cohort: passing {legacy.cumulative.passing}; landed {legacy.cumulative.landed}; lost {legacy.cumulative.lost}; void {legacy.cumulative.void}; pending {legacy.cumulative.pending}. Research only.</p> : null}
          {typeBacktest ? (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[38rem] text-xs">
                <thead><tr className="bg-muted/60">{['Group', 'n', 'Predicted', 'Landed', 'Fair return'].map((label) => <th key={label} className="px-2 py-1 text-left font-medium">{label}</th>)}</tr></thead>
                <tbody>{typeBacktest.groups.map((group) => <tr key={group.group} className="border-t"><td className="px-2 py-1">{group.group}</td><td className="tabular px-2 py-1">{group.picks}</td><td className="tabular px-2 py-1">{pct(group.predicted)}</td><td className="tabular px-2 py-1">{pct(group.landed)}</td><td className="tabular px-2 py-1">{signedPct(group.return)}</td></tr>)}</tbody>
              </table>
            </div>
          ) : null}
          {proposalRecord ? <p>Forward ticket ledger: {proposalRecord.evaluation_id ?? 'evaluation unavailable'}; {proposalRecord.construction_version ?? 'construction unavailable'}; {proposalRecord.policy_version}.</p> : null}
          {preregistration ? <p>Pre-registration: {preregistration.construction_version} / {preregistration.policy_version}.</p> : null}
          <p>Full legacy research, calibration and reconstruction notes remain on the <Link href="/report" className="underline underline-offset-4">Report</Link> page.</p>
        </div>
      </details>
    </div>
  );
}
