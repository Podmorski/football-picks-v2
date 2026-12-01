'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';

import MetricCard from '@/components/dashboard/MetricCard';
import PerformanceChart from '@/components/performance-chart';
import { pct, signedPct } from '@/components/v3/RecommendationCard';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { loadV3ForwardValidation, loadV3Proposals, loadV3Round } from '@/lib/v3/data';
import {
  fundedLegCountsForRound, fundedTicketRows, isFundedStake, ledgerSummary, legCounts, outcomeIndexes, ticketCounts, ticketRows,
  type LedgerKey, type LedgerSummary, type LegCounts, type TicketCounts,
} from '@/lib/v3/forward';
import { melRisk, shouldShowFundedChart } from '@/lib/v3/schedule';
import type { V3RoundOption } from '@/lib/v3/rounds';
import type {
  BestBetsRecordFile, DailyBestRecordFile, DataHealthFile, ForwardValidationFile, PreregistrationFile,
  PrivateProposalsFile, ProposalRecordFile, ProposalRound, ProposalRoundRecord, RankRow, TypeBacktestFile,
} from '@/lib/types';

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; proposals: PrivateProposalsFile | null; validation: ForwardValidationFile | null; rounds: { date: string; rows: RankRow[] }[] };

type LedgerRound = {
  date: string;
  label: string;
  record: ProposalRoundRecord;
  staked: number;
  returned: number;
  net: number;
  roi: number | null;
  bankrollAfter: number | null;
  exposure: number;
  drawdownAfter: number | null;
  funded: boolean;
  awaiting: boolean;
  fundedTickets: TicketCounts | null;
  fundedLegs: LegCounts | null;
  reason: string | null;
};

const LEDGER: LedgerKey = 'adaptive';

function units(value: number | null | undefined): string {
  return value === null || value === undefined ? '–' : `${value > 0 ? '+' : ''}${value.toFixed(2)}`;
}

function money(value: number): string {
  return new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function fractionPct(value: number): string {
  const percent = value * 100;
  const fixed = percent.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
  return `${fixed}%`;
}

function unfundedReason(record: ProposalRoundRecord, round: ProposalRound | null): string {
  if (round) {
    if (record.available === 0) {
      const reason = round.proposals.find((ticket) => ticket.status !== 'available')?.reason;
      const clean = reason?.replace(/^unavailable — /, '');
      return clean ? `No funded ticket: ${clean}` : 'No funded ticket: all proposals unavailable.';
    }
    const message = round.proposals.find((ticket) => ticket.status === 'available' && ticket.mel?.message)?.mel?.message;
    if (record.mel_staked === 0 && message) return `No adaptive stake: ${message}.`;
  }
  if (record.available === 0) return 'No funded ticket: all proposals unavailable.';
  if (record.mel_staked === 0) return 'No adaptive stake allocated.';
  if (!record.terminal) return 'Funded tickets are not terminal yet.';
  return 'Not a funded round.';
}

function DataHealth({ health }: { health: DataHealthFile | null }) {
  if (!health || health.unsettled_rounds.length === 0) {
    return <p className="text-xs text-muted-foreground">Data is up to date.</p>;
  }
  const count = health.unsettled_rounds.length;
  return (
    <details className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
      <summary className="cursor-pointer font-medium">{count} round{count === 1 ? '' : 's'} {count === 1 ? 'has' : 'have'} missing results.</summary>
      <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
        {health.unsettled_rounds.map((round) => (
          <li key={round.date}>
            {round.label}: {round.pending_fixtures} fixture{round.pending_fixtures === 1 ? '' : 's'} / {round.rows.pending} rows pending · next retry {round.next_retry}
          </li>
        ))}
      </ul>
    </details>
  );
}

function FundedRow({ row }: { row: LedgerRound }) {
  const ticketCell = row.fundedTickets
    ? `${row.fundedTickets.landed}/${row.fundedTickets.settled}${row.fundedTickets.pending ? ` · ${row.fundedTickets.pending}p` : ''}`
    : '–';
  const legCell = row.fundedLegs ? `${row.fundedLegs.landed}/${row.fundedLegs.settled}` : '–';
  return (
    <TableRow>
      <TableCell>
        <details>
          <summary className="cursor-pointer font-medium">{row.label}</summary>
          <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
            <p>{row.date}</p>
            <p>Exposure {row.exposure.toFixed(2)} · Drawdown {row.drawdownAfter === null ? '–' : pct(row.drawdownAfter)}</p>
          </div>
        </details>
      </TableCell>
      <TableCell className="tabular">{ticketCell}</TableCell>
      <TableCell className="tabular">{legCell}</TableCell>
      <TableCell className="tabular">{row.staked.toFixed(2)}</TableCell>
      <TableCell className="tabular">{row.returned.toFixed(2)}</TableCell>
      <TableCell className="tabular">{units(row.net)}</TableCell>
      <TableCell className="tabular">{row.bankrollAfter === null ? '–' : row.bankrollAfter.toFixed(2)}</TableCell>
    </TableRow>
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
  const [tab, setTab] = useState<'adaptive' | 'picks'>('adaptive');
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
  const indexes = useMemo(
    () => state.status === 'ready' ? outcomeIndexes(state.rounds) : new Map(),
    [state],
  );
  const allRows = useMemo(
    () => state.status === 'ready' && state.proposals
      ? ticketRows(state.proposals, indexes, LEDGER, todayDate).sort((a, b) => b.roundDate.localeCompare(a.roundDate))
      : [],
    [state, indexes, todayDate],
  );
  const hasProposals = state.status === 'ready' && Boolean(state.proposals);
  const allTicketStats = useMemo(() => (hasProposals ? ticketCounts(allRows) : null), [hasProposals, allRows]);
  const allLegStats = useMemo(
    () => state.status === 'ready' && state.proposals ? legCounts(state.proposals, indexes, todayDate) : null,
    [state, indexes, todayDate],
  );
  const fundedRows = useMemo(() => fundedTicketRows(allRows), [allRows]);
  const fundedTicketStats = useMemo(() => (hasProposals ? ticketCounts(fundedRows) : null), [hasProposals, fundedRows]);
  const fundedLegStats = useMemo<LegCounts | null>(() => {
    if (state.status !== 'ready' || !state.proposals) return null;
    const totals = { landed: 0, lost: 0, void: 0, pending: 0 };
    for (const round of state.proposals.rounds) {
      const roundCounts = fundedLegCountsForRound(round, indexes.get(round.round_date), round.round_date < todayDate, LEDGER);
      totals.landed += roundCounts.landed;
      totals.lost += roundCounts.lost;
      totals.void += roundCounts.void;
      totals.pending += roundCounts.pending;
    }
    const settled = totals.landed + totals.lost;
    return { ...totals, settled, winRate: settled > 0 ? totals.landed / settled : null };
  }, [state, indexes, todayDate]);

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

  const history = useMemo<LedgerRound[]>(() => {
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
      const proposalRound = proposalRounds?.get(record.round_date) ?? null;
      const roundRows = allRows.filter((row) => row.roundDate === record.round_date);
      const hasStake = isFundedStake(record.mel_staked);
      const fundedRoundRows = hasStake && proposalRound ? fundedTicketRows(roundRows) : null;
      const fundedSettled = hasStake && (fundedRoundRows
        ? fundedRoundRows.length > 0 && fundedRoundRows.every((ticket) => ticket.result !== null && ticket.result.status !== 'pending')
        : record.terminal);
      return {
        date: record.round_date,
        label: option?.label ?? record.round_date,
        record,
        staked: record.mel_staked,
        returned: record.mel_returned,
        net: record.mel_net,
        roi: record.mel_staked > 0 ? record.mel_net / record.mel_staked : null,
        bankrollAfter: point?.bankroll ?? null,
        exposure: point?.exposure ?? 0,
        drawdownAfter: point?.drawdown ?? null,
        funded: fundedSettled,
        awaiting: hasStake && !fundedSettled,
        fundedTickets: fundedSettled && proposalRound ? ticketCounts(fundedRoundRows ?? []) : null,
        fundedLegs: fundedSettled && proposalRound
          ? fundedLegCountsForRound(proposalRound, indexes.get(record.round_date), record.round_date < todayDate, LEDGER)
          : null,
        reason: hasStake
          ? (fundedSettled ? null : 'Funded tickets are not terminal yet.')
          : unfundedReason(record, proposalRound),
      };
    });
  }, [proposalRecord, state, allRows, indexes, roundOptionsByDate, todayDate]);

  const fundedHistory = useMemo(
    () => history.filter((row) => row.funded).sort((a, b) => a.date.localeCompare(b.date)),
    [history],
  );
  const awaitingHistory = useMemo(
    () => history.filter((row) => row.awaiting).sort((a, b) => b.date.localeCompare(a.date)),
    [history],
  );
  const unfundedHistory = useMemo(
    () => history.filter((row) => !row.funded && !row.awaiting).sort((a, b) => b.date.localeCompare(a.date)),
    [history],
  );
  const fundedRoundCount = fundedHistory.length;
  const initialBankroll = proposalRecord?.mel.initial_bankroll
    ?? (adaptive ? adaptive.bankroll - adaptive.net : 0);
  const showFundedChart = adaptive
    ? shouldShowFundedChart(fundedRoundCount, adaptive.bankroll, initialBankroll)
    : false;
  const fundedSeries = fundedHistory.map((row) => ({ label: row.date.slice(5), value: row.bankrollAfter ?? 0 }));
  const risk = melRisk(adaptive?.currentDrawdown ?? 0);
  const riskValue = `${risk.label.replace(' risk', '')} — ${fractionPct(risk.fraction)} of available bankroll`;
  const fundedTicketValue = fundedTicketStats ? `${fundedTicketStats.landed}/${fundedTicketStats.settled}` : 'Unavailable';
  const fundedTicketHint = fundedTicketStats && fundedTicketStats.winRate !== null
    ? `${pct(fundedTicketStats.winRate)} funded ticket win rate`
    : undefined;
  const compactLine = adaptive
    ? `Started with ${money(initialBankroll)} · Staked ${money(adaptive.staked)} · Returned ${money(adaptive.returned)} · ROI ${signedPct(adaptive.roi)} on staked units · ${fundedRoundCount} funded round${fundedRoundCount === 1 ? '' : 's'}.`
    : 'No Adaptive bankroll record is available.';

  const settledPicks = daily?.cumulative.settled ?? 0;
  const expectedRate = daily && settledPicks > 0 ? daily.cumulative.expected_landed_settled / settledPicks : null;
  const landedRate = daily && settledPicks > 0 ? daily.cumulative.landed / settledPicks : null;
  const allTicketRecord = allTicketStats ?? recordTicketCounts;

  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Performance</h1>
        <p className="text-sm text-muted-foreground">Adaptive bankroll counts funded bets only. Daily picks is the separate forward picks record.</p>
      </header>

      {state.status === 'error' ? <p role="alert" className="text-sm text-muted-foreground">Forward ticket data could not be loaded: {state.message}</p> : null}

      <DataHealth health={health} />

      <Tabs value={tab} onValueChange={(value) => setTab(value as 'adaptive' | 'picks')}>
        <TabsList aria-label="Performance views">
          <TabsTrigger value="adaptive">Adaptive bankroll</TabsTrigger>
          <TabsTrigger value="picks">Daily picks</TabsTrigger>
        </TabsList>

        <TabsContent value="adaptive">
          <section className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard label="Current bankroll" value={adaptive ? adaptive.bankroll.toFixed(2) : 'Unavailable'} />
              <MetricCard label="Total profit" value={adaptive ? units(adaptive.net) : 'Unavailable'} />
              <MetricCard label="Funded ticket record" value={fundedTicketValue} hint={fundedTicketHint} />
              <MetricCard label="Current risk" value={adaptive ? riskValue : 'Unavailable'} />
            </div>

            <p className="text-sm text-muted-foreground">{compactLine}</p>

            <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
              {adaptive ? (
                <details>
                  <summary className="cursor-pointer font-medium">Bank details</summary>
                  <p className="mt-1">
                    Available {adaptive.available.toFixed(2)} · Pending exposure {adaptive.pendingExposure.toFixed(2)} ·
                    Current drawdown {pct(adaptive.currentDrawdown)} · Maximum drawdown {pct(adaptive.maximumDrawdown)} · Peak {adaptive.peak.toFixed(2)}
                  </p>
                </details>
              ) : null}
              <details>
                <summary className="cursor-pointer font-medium">How staking changes with losses</summary>
                <p className="mt-1 max-w-2xl">
                  At 0% drawdown the next round stakes 2.00% of available bankroll; at 10% drawdown 1.125%; at 20% or more 0.25%.
                  This is a fixed paper staking rule, not a guarantee.
                </p>
              </details>
            </div>

            {showFundedChart ? (
              <PerformanceChart points={fundedSeries} ariaLabel="Adaptive funded bankroll" valueLabel="Bankroll" />
            ) : (
              <p className="text-xs text-muted-foreground">
                {fundedRoundCount < 5
                  ? 'Bankroll chart appears after five funded rounds.'
                  : 'Bankroll chart is hidden because the bankroll has not changed meaningfully.'}
              </p>
            )}

            <section className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold">Funded round history</h2>
                <p className="text-xs text-muted-foreground">{fundedRoundCount} funded round{fundedRoundCount === 1 ? '' : 's'}.</p>
              </div>
              {fundedRoundCount === 0 ? (
                <p className="rounded-xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">No funded Adaptive rounds are available yet.</p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-border">
                  <Table className="min-w-[52rem]">
                    <TableHeader>
                      <TableRow>
                        {['Round', 'Funded ticket record', 'Funded leg record', 'Staked', 'Returned', 'Net', 'Bankroll after'].map((label) => (
                          <TableHead key={label}>{label}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {[...fundedHistory].reverse().map((row) => <FundedRow key={row.date} row={row} />)}
                    </TableBody>
                  </Table>
                </div>
              )}
            </section>

            {awaitingHistory.length > 0 ? (
              <p className="text-xs text-muted-foreground">
                Funded rounds awaiting settlement: {awaitingHistory.map((row) => row.label).join(', ')}.
              </p>
            ) : null}

            {unfundedHistory.length > 0 ? (
              <details className="rounded-xl border border-border px-4 py-2 text-sm">
                <summary className="cursor-pointer font-medium">Rounds without funded bets ({unfundedHistory.length})</summary>
                <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                  {unfundedHistory.map((row) => (
                    <li key={row.date}><span className="font-medium text-foreground">{row.label}</span> — {row.reason}</li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">These rounds are not counted as funded rounds.</p>
              </details>
            ) : null}
          </section>
        </TabsContent>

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
      </Tabs>

      <details className="rounded-xl border border-border px-4 py-2 text-sm">
        <summary className="cursor-pointer font-medium">Research and technical details</summary>
        <div className="mt-3 space-y-3 text-xs text-muted-foreground">
          <p>All-proposal ticket outcomes (including zero-stake proposals) are kept here for selection analysis and are not part of the funded win rates.</p>
          {allTicketRecord ? (
            <p>
              All-proposal tickets: landed {allTicketRecord.landed} / settled {allTicketRecord.settled} (win rate {pct(allTicketRecord.winRate)}).
              {' '}All-proposal legs: {allLegStats ? `${allLegStats.landed} / ${allLegStats.settled} (win rate ${pct(allLegStats.winRate)})` : 'unavailable in this build'}.
            </p>
          ) : null}
          {allRows.length > 0 ? (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[38rem] text-xs">
                <thead><tr className="bg-muted/60">{['Round', 'Ticket type', 'Result', 'Stake', 'Return', 'Net'].map((label) => <th key={label} className="px-2 py-1 text-left font-medium">{label}</th>)}</tr></thead>
                <tbody>{allRows.map((row) => (
                  <tr key={`${row.roundDate}|${row.type}`} className="border-t">
                    <td className="px-2 py-1">{row.roundDate}</td><td className="px-2 py-1">{row.label}</td>
                    <td className="px-2 py-1">{row.result?.label ?? 'Pending'}</td><td className="tabular px-2 py-1">{row.stake.toFixed(2)}</td>
                    <td className="tabular px-2 py-1">{row.returned === null ? '–' : row.returned.toFixed(2)}</td>
                    <td className="tabular px-2 py-1">{units(row.net)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <p>Per-ticket outcomes are unavailable in this build; aggregate all-proposal counts remain above.</p>}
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
