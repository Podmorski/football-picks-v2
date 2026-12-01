'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';

import MetricCard from '@/components/dashboard/MetricCard';
import { useRoundNav } from '@/components/dashboard/roundNav';
import PerformanceChart from '@/components/performance-chart';
import { pct, signedPct } from '@/components/v3/RecommendationCard';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { loadV3ForwardValidation, loadV3Proposals, loadV3Round } from '@/lib/v3/data';
import {
  ledgerSummary, legCounts, legCountsForRound, outcomeIndexes, ticketCounts, ticketRows,
  type LedgerKey, type LedgerSummary, type LegCounts, type TicketCounts,
} from '@/lib/v3/forward';
import { melRisk, RISK_REFERENCE, roundPhase } from '@/lib/v3/schedule';
import { useRoundParam } from '@/lib/v3/useParam';
import type { V3RoundOption } from '@/lib/v3/rounds';
import type {
  BestBetsRecordFile, DailyBestRecordFile, DataHealthFile, ForwardValidationFile, PreregistrationFile,
  PrivateProposalsFile, ProposalRecordFile, ProposalRound, ProposalRoundRecord, RankRow, TypeBacktestFile,
} from '@/lib/types';

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; proposals: PrivateProposalsFile | null; validation: ForwardValidationFile | null; rounds: { date: string; rows: RankRow[] }[] };

type HistoryRow = {
  date: string;
  label: string;
  phase: string;
  record: ProposalRoundRecord;
  staked: number;
  returned: number;
  net: number;
  roi: number | null;
  bankrollAfter: number | null;
  exposure: number;
  drawdownAfter: number | null;
  tickets: TicketCounts | null;
  legs: LegCounts | null;
};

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
  daily, proposalRecord, health, preregistration, legacy, typeBacktest, todayDate, roundOptions,
}: {
  daily: DailyBestRecordFile | null;
  proposalRecord: ProposalRecordFile | null;
  health: DataHealthFile | null;
  preregistration: PreregistrationFile | null;
  legacy: BestBetsRecordFile | null;
  typeBacktest: TypeBacktestFile | null;
  todayDate: string;
  roundOptions: V3RoundOption[];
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

  const roundOptionsByDate = useMemo(() => new Map(roundOptions.map((round) => [round.date, round])), [roundOptions]);
  const ledgerDates = useMemo(() => {
    if (proposalRecord) return proposalRecord.rounds.map((round) => round.round_date).sort((a, b) => a.localeCompare(b));
    if (state.status === 'ready' && state.proposals) return state.proposals.rounds.map((round) => round.round_date).sort((a, b) => a.localeCompare(b));
    return [];
  }, [proposalRecord, state]);
  const ready = Boolean(proposalRecord) || state.status === 'ready';
  const round = useRoundParam('round', ledgerDates, ledgerDates.at(-1) ?? '', ready);
  const navRounds = useMemo(
    () => ledgerDates.map((date) => {
      const option = roundOptionsByDate.get(date);
      return {
        date,
        label: option?.label ?? date,
        kind: option?.kind ?? 'round',
        settled: option?.settled ?? date < todayDate,
        fixtures: option?.fixtures,
      };
    }),
    [ledgerDates, roundOptionsByDate, todayDate],
  );
  useRoundNav(ready ? {
    surface: 'performance',
    rounds: navRounds,
    schedule: roundOptions,
    value: round.value,
    onChange: round.setValue,
    todayDate,
  } : null);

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
  const legs = useMemo(
    () => state.status === 'ready' && state.proposals ? legCounts(state.proposals, indexes, todayDate) : null,
    [state, indexes, todayDate],
  );
  const hasProposals = state.status === 'ready' && Boolean(state.proposals);

  const adaptive = useMemo<LedgerSummary | null>(() => {
    if (state.status === 'ready' && state.validation) return ledgerSummary(state.validation, LEDGER);
    if (proposalRecord) {
      const mel = proposalRecord.mel;
      const exposure = Number(mel.unresolved_exposure ?? 0);
      return {
        bankroll: mel.bankroll,
        available: Math.max(0, mel.bankroll - exposure),
        staked: mel.staked,
        returned: mel.returned,
        net: mel.net,
        roi: mel.roi,
        pendingExposure: exposure,
        currentDrawdown: mel.current_drawdown,
        maximumDrawdown: mel.maximum_drawdown,
        peak: mel.peak,
        terminalRounds: proposalRecord.rounds.filter((record) => record.terminal).length,
      };
    }
    return null;
  }, [state, proposalRecord]);

  const recordTicketCounts = useMemo<TicketCounts | null>(() => {
    if (!proposalRecord) return null;
    let landed = 0;
    let lost = 0;
    let voided = 0;
    let pending = 0;
    let settled = 0;
    for (const type of Object.values(proposalRecord.types)) {
      landed += type.landed;
      lost += type.lost;
      voided += type.void;
      pending += type.pending;
      settled += type.settled;
    }
    return { landed, lost, void: voided, pending, settled, winRate: settled > 0 ? landed / settled : null };
  }, [proposalRecord]);

  const ticketStats = hasProposals ? counts : recordTicketCounts;
  const legStats = hasProposals ? legs : null;
  const risk = melRisk(adaptive?.currentDrawdown ?? 0);

  const history = useMemo<HistoryRow[]>(() => {
    if (!proposalRecord) return [];
    const series = [...proposalRecord.mel.series].sort((a, b) => a.round_date.localeCompare(b.round_date));
    let peak = proposalRecord.mel.initial_bankroll || 1000;
    const points = new Map<string, { bankroll: number; exposure: number; drawdown: number }>();
    for (const point of series) {
      peak = Math.max(peak, point.bankroll);
      points.set(point.round_date, {
        bankroll: point.bankroll,
        exposure: Number(point.unresolved_exposure ?? 0),
        drawdown: peak > 0 ? (peak - point.bankroll) / peak : 0,
      });
    }
    const proposalRounds = state.status === 'ready' && state.proposals
      ? new Map(state.proposals.rounds.map((item) => [item.round_date, item]))
      : null;
    return proposalRecord.rounds.map((record) => {
      const point = points.get(record.round_date);
      const option = roundOptionsByDate.get(record.round_date);
      const proposalRound = proposalRounds?.get(record.round_date);
      const roundRows = rows.filter((row) => row.roundDate === record.round_date);
      return {
        date: record.round_date,
        label: option?.label ?? record.round_date,
        phase: roundPhase(record.round_date, todayDate, option?.settled ?? record.terminal),
        record,
        staked: record.mel_staked,
        returned: record.mel_returned,
        net: record.mel_net,
        roi: record.mel_staked > 0 ? record.mel_net / record.mel_staked : null,
        bankrollAfter: point?.bankroll ?? null,
        exposure: point?.exposure ?? 0,
        drawdownAfter: point?.drawdown ?? null,
        tickets: proposalRound ? ticketCounts(roundRows) : null,
        legs: proposalRound ? legCountsForRound(proposalRound, indexes.get(record.round_date), record.round_date < todayDate) : null,
      };
    });
  }, [proposalRecord, state, rows, indexes, roundOptionsByDate, todayDate]);

  const selectedProposalRound = state.status === 'ready' && state.proposals
    ? state.proposals.rounds.find((item) => item.round_date === round.value) ?? null
    : null;

  const settledPicks = daily?.cumulative.settled ?? 0;
  const expectedRate = daily && settledPicks > 0 ? daily.cumulative.expected_landed_settled / settledPicks : null;
  const landedRate = daily && settledPicks > 0 ? daily.cumulative.landed / settledPicks : null;
  const picksSeries = useMemo(() => {
    if (!daily) return [];
    let total = 0;
    return daily.rounds.map((item) => {
      total += item.net;
      return { label: item.round_date.slice(5), value: total };
    });
  }, [daily]);
  const ticketSeries = proposalRecord?.mel.series.map((point) => ({ label: point.round_date.slice(5), value: point.bankroll })) ?? [];

  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Performance</h1>
        <p className="text-sm text-muted-foreground">Forward records only. Adaptive is the primary ledger; Flat is kept in research and technical details.</p>
      </header>

      {state.status === 'error' ? <p role="alert" className="text-sm text-muted-foreground">Forward ticket data could not be loaded: {state.message}</p> : null}

      {round.unavailable ? (
        <p className="rounded-lg border border-border bg-muted/25 px-3 py-2 text-sm text-muted-foreground">
          That round is not in the Adaptive ledger. Showing {history.find((row) => row.date === round.value)?.label ?? 'the latest ledger round'} instead.
        </p>
      ) : null}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="Current bankroll" value={adaptive ? adaptive.bankroll.toFixed(2) : 'Unavailable'} />
        <MetricCard label="Available" value={adaptive ? adaptive.available.toFixed(2) : 'Unavailable'} hint="After unresolved exposure" />
        <MetricCard label="Net units" value={adaptive ? units(adaptive.net) : 'Unavailable'} />
        <MetricCard
          label="ROI"
          value={adaptive ? (adaptive.terminalRounds === 0 ? 'No settled rounds yet' : signedPct(adaptive.roi)) : 'Unavailable'}
          hint={adaptive ? `${adaptive.terminalRounds} settled rounds · staked ${adaptive.staked.toFixed(2)}` : undefined}
        />
      </section>

      <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>Pending exposure <strong className="tabular text-foreground">{adaptive ? adaptive.pendingExposure.toFixed(2) : 'unavailable'}</strong></span>
        <span>Current drawdown <strong className="text-foreground">{adaptive ? pct(adaptive.currentDrawdown) : 'unavailable'}</strong></span>
        <span>Maximum drawdown <strong className="text-foreground">{adaptive ? pct(adaptive.maximumDrawdown) : 'unavailable'}</strong></span>
        <span>Winning tickets <strong className="text-foreground">{ticketStats ? `${ticketStats.landed}/${ticketStats.settled}` : 'unavailable'}</strong></span>
        <span>Winning legs <strong className="text-foreground">{legStats ? `${legStats.landed}/${legStats.settled}` : 'unavailable'}</strong></span>
        <span>Win rate <strong className="text-foreground">{ticketStats && ticketStats.winRate !== null ? pct(ticketStats.winRate) : '–'}</strong></span>
        <span>Settled rounds <strong className="tabular text-foreground">{adaptive ? adaptive.terminalRounds : 'unavailable'}</strong></span>
        <span>Total staked <strong className="tabular text-foreground">{adaptive ? adaptive.staked.toFixed(2) : 'unavailable'}</strong></span>
      </p>

      <section className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-2">
          <Badge variant="secondary">MEL-v1</Badge>
          <p className="text-sm">{adaptive ? risk.statement : 'Risk state is unavailable without a forward ledger.'}</p>
        </div>
        <p className="text-xs text-muted-foreground sm:max-w-xs">{RISK_REFERENCE}</p>
      </section>

      {ticketSeries.length >= 2 ? (
        <PerformanceChart points={ticketSeries} ariaLabel="Adaptive forward ticket bankroll" valueLabel="Bankroll" />
      ) : picksSeries.length >= 2 ? (
        <PerformanceChart points={picksSeries} ariaLabel="Daily-best forward cumulative net units" valueLabel="Net units" />
      ) : (
        <p className="rounded-xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">No forward series has at least two points yet.</p>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold">Adaptive round history</h2>
          <p className="text-xs text-muted-foreground">{history.length} Adaptive round{history.length === 1 ? '' : 's'} in the forward ledger.</p>
        </div>
        {history.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">No Adaptive forward rounds are available yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border">
            <Table className="min-w-[64rem]">
              <TableHeader>
                <TableRow>
                  {['Round', 'State', 'Tickets', 'Legs', 'Staked', 'Returned', 'Net', 'ROI', 'Bankroll after', 'Exposure', 'Drawdown'].map((label) => (
                    <TableHead key={label}>{label}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...history].reverse().map((row) => {
                  const selected = row.date === round.value;
                  return (
                    <FragmentRow key={row.date} row={row} selected={selected} proposals={selectedProposalRound} />
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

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
                    {['Round', 'Selected', 'Landed', 'Lost', 'Void', 'Pending', 'Staked', 'Net', 'ROI'].map((label) => <th key={label} className="px-3 py-2 text-left font-medium">{label}</th>)}
                  </tr></thead>
                  <tbody>{daily.rounds.map((item) => (
                    <tr key={item.round_date} className="border-t">
                      <td className="px-3 py-2">{item.round_date}</td><td className="tabular px-3 py-2">{item.selected}</td>
                      <td className="tabular px-3 py-2">{item.landed}</td><td className="tabular px-3 py-2">{item.lost}</td>
                      <td className="tabular px-3 py-2">{item.void}</td><td className="tabular px-3 py-2">{item.pending}</td>
                      <td className="tabular px-3 py-2">{item.staked.toFixed(2)}</td>
                      <td className="tabular px-3 py-2">{units(item.net)}</td><td className="tabular px-3 py-2">{signedPct(item.roi)}</td>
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
          {state.status === 'ready' && state.validation ? (
            <p>
              Flat ledger (research only): staked {state.validation.primary.flat.staked.toFixed(2)}; returned {state.validation.primary.flat.returned.toFixed(2)};
              net {units(state.validation.primary.flat.net)}; ROI {signedPct(state.validation.primary.flat.roi)} over {state.validation.primary.flat.terminal_rounds} settled rounds;
              maximum drawdown {pct(state.validation.primary.flat.maximum_drawdown)}.
            </p>
          ) : null}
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

function FragmentRow({ row, selected, proposals }: { row: HistoryRow; selected: boolean; proposals: ProposalRound | null }) {
  const ticketCell = row.tickets
    ? `${row.tickets.landed}/${row.tickets.settled}${row.tickets.pending ? ` · ${row.tickets.pending}p` : ''}${row.tickets.void ? ` · ${row.tickets.void}v` : ''}`
    : `${row.record.settled}/${row.record.available}${row.record.pending ? ` · ${row.record.pending}p` : ''}${row.record.void ? ` · ${row.record.void}v` : ''}`;
  const legCell = row.legs ? `${row.legs.landed}/${row.legs.settled}` : '–';
  return (
    <>
      <TableRow className={selected ? 'bg-muted/40' : undefined}>
        <TableCell className="font-medium">{row.label}<span className="block text-xs text-muted-foreground">{row.date}</span></TableCell>
        <TableCell><Badge variant="secondary">{row.phase}</Badge></TableCell>
        <TableCell className="tabular">{ticketCell}</TableCell>
        <TableCell className="tabular">{legCell}</TableCell>
        <TableCell className="tabular">{row.staked.toFixed(2)}</TableCell>
        <TableCell className="tabular">{row.returned.toFixed(2)}</TableCell>
        <TableCell className="tabular">{units(row.net)}</TableCell>
        <TableCell className="tabular">{row.roi === null ? '–' : signedPct(row.roi)}</TableCell>
        <TableCell className="tabular">{row.bankrollAfter === null ? '–' : row.bankrollAfter.toFixed(2)}</TableCell>
        <TableCell className="tabular">{row.exposure.toFixed(2)}</TableCell>
        <TableCell className="tabular">{row.drawdownAfter === null ? '–' : pct(row.drawdownAfter)}</TableCell>
      </TableRow>
      {selected ? (
        <TableRow>
          <TableCell colSpan={11} className="bg-muted/30 whitespace-normal">
            <div className="space-y-2 py-1">
              <p className="text-xs text-muted-foreground">Selected round detail. Ticket identities and outcomes for this round only.</p>
              {proposals ? (
                <ul className="divide-y divide-border">
                  {proposals.proposals.map((ticket) => (
                    <li key={ticket.type} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
                      <span className="font-medium">{ticket.label}</span>
                      <span className="text-xs text-muted-foreground">{ticket.status === 'available' ? `${ticket.legs.length} leg${ticket.legs.length === 1 ? '' : 's'}` : ticket.status}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">Round detail is unavailable in this build; the aggregate history is still shown.</p>
              )}
            </div>
          </TableCell>
        </TableRow>
      ) : null}
    </>
  );
}
