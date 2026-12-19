import { BadgeCheck, Layers, ListChecks, Wallet } from 'lucide-react';

import BankChart, { RoundNetChart, TicketOutcomeChart } from '@/components/lean/BankChart';
import EmptyState from '@/components/lean/EmptyState';
import MetricCard from '@/components/dashboard/MetricCard';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ResultBadge } from '@/components/lean/ResultBadge';
import { readEngineBundles, STATS_FROM } from '@/lib/engine';

const STEPS = [
  {
    icon: ListChecks,
    title: 'Focus 20',
    line: 'Best bet types by record from your 116 markets, fair odds 1.80–6.90, one per match.',
  },
  {
    icon: Layers,
    title: 'Double · Treble · 5-fold',
    line: 'Built from the top 2, 3 and 5 picks by learned chance (legs are shared).',
  },
  {
    icon: Wallet,
    title: '1% of the bank',
    line: '50% Double, 30% Treble, 20% 5-fold; shrinks to 0.5% as drawdown reaches 25%.',
  },
  {
    icon: BadgeCheck,
    title: 'Take the price',
    line: 'Bet only at the take-at price or better, otherwise skip.',
  },
];

function money(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : value.toFixed(2);
}

function signed(value: number): string {
  return (value > 0 ? '+' : '') + value.toFixed(2);
}

function pct(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : `${(value * 100).toFixed(1)}%`;
}

export default function TicketsPage() {
  const { ledger, rounds } = readEngineBundles();
  if (!ledger) {
    return (
      <Card>
        <CardHeader><CardTitle>Bank</CardTitle></CardHeader>
        <CardContent>
          <EmptyState title="No ledger yet" description="The engine writes the bank ledger after the first frozen decision is settled." />
        </CardContent>
      </Card>
    );
  }

  const byDate = new Map(rounds.map((round) => [round.date, round]));
  const orderedRounds = ledger.rounds.filter((round) => round.date >= STATS_FROM).sort((a, b) => a.date.localeCompare(b.date));
  const startBank = orderedRounds[0]?.bankroll_before ?? null;
  const previous = orderedRounds.at(-2);
  const profit = startBank === null ? null : ledger.bank.bankroll - startBank;
  const roi = profit !== null && startBank !== null && startBank > 0 ? profit / startBank : null;
  const previousBankroll = previous?.bankroll_after ?? startBank;
  const drawdown = ledger.bank.drawdown;
  const nextStake = 0.01 - 0.005 * Math.min(drawdown, 0.25) / 0.25;
  const ledgerByDate = new Map(orderedRounds.map((round) => [round.date, round]));
  const chartPoints = ledger.bank_series.filter((point) => point.date >= STATS_FROM).map((point) => ({
    date: point.date,
    label: point.date.slice(5),
    bankroll: point.bankroll,
    net: ledgerByDate.get(point.date)?.net ?? null,
  }));
  const netPoints = orderedRounds.flatMap((round) => round.net === null ? [] : [{ date: round.date, label: round.date.slice(5), net: round.net }]);

  const ticketCounts = { landed: 0, lost: 0, void: 0, pending: 0 };
  type TicketRecord = { placed: number; won: number; lost: number; void: number; staked: number; returned: number };
  const emptyRecord = (): TicketRecord => ({ placed: 0, won: 0, lost: 0, void: 0, staked: 0, returned: 0 });
  const records = new Map<string, TicketRecord>();
  const total = emptyRecord();
  for (const round of orderedRounds) {
    for (const [type, outcome] of Object.entries(round.tickets)) {
      if (outcome.status === 'landed' || outcome.status === 'lost' || outcome.status === 'void' || outcome.status === 'pending') {
        ticketCounts[outcome.status] += 1;
      }
      const record = records.get(type) ?? emptyRecord();
      records.set(type, record);
      for (const row of [record, total]) {
        if (outcome.status === 'void') row.void += 1;
        else row.placed += 1;
        if (outcome.status === 'landed') row.won += 1;
        if (outcome.status === 'lost') row.lost += 1;
        row.staked += outcome.stake;
        row.returned += outcome.return ?? 0;
      }
    }
  }
  const recordRows = [...records.entries()].sort(([a], [b]) => {
    const rank = (type: string) => type === 'Double' ? 0 : type === 'Treble' ? 1 : type === '5-fold' ? 2 : 3;
    return rank(a) - rank(b) || a.localeCompare(b);
  });
  const settledTickets = ticketCounts.landed + ticketCounts.lost;
  const netRounds = orderedRounds.filter((round) => round.net !== null);
  const best = netRounds.reduce<(typeof netRounds)[number] | null>((value, round) => value === null || round.net! > value.net! ? round : value, null);
  const worst = netRounds.reduce<(typeof netRounds)[number] | null>((value, round) => value === null || round.net! < value.net! ? round : value, null);
  const latestTerminal = orderedRounds.filter((round) => round.terminal).reverse();
  const streakSign = Math.sign(latestTerminal[0]?.net ?? 0);
  let streak = 0;
  if (streakSign !== 0) {
    for (const round of latestTerminal) {
      if (round.net === null || Math.sign(round.net) !== streakSign) break;
      streak += 1;
    }
  }

  const recordCells = (record: TicketRecord) => {
    const net = record.returned - record.staked;
    return <>
      <TableCell className="text-right tabular-nums">{record.placed}</TableCell>
      <TableCell className="text-right tabular-nums">{record.won}</TableCell>
      <TableCell className="text-right tabular-nums">{record.lost}</TableCell>
      <TableCell className="text-right tabular-nums">{record.void}</TableCell>
      <TableCell className="text-right tabular-nums">{money(record.staked)}</TableCell>
      <TableCell className="text-right tabular-nums">{money(record.returned)}</TableCell>
      <TableCell className={"text-right tabular-nums " + (net > 0 ? "text-success" : net < 0 ? "text-destructive" : "")}>{signed(net)}</TableCell>
      <TableCell className="text-right tabular-nums">{pct(record.staked > 0 ? net / record.staked : null)}</TableCell>
    </>;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h1 className="text-lg font-bold">Bank</h1>
        <p className="text-xs text-muted-foreground">Since 29 Nov 2026 — earlier rounds used an older model.</p>
      </div>

      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Bankroll" value={money(ledger.bank.bankroll)}
          delta={previousBankroll === null ? undefined : { value: ledger.bank.bankroll - previousBankroll }}
          spark={chartPoints.map((point) => point.bankroll)} />
        <MetricCard label="Profit" value={profit === null ? '—' : signed(profit)} hint={'ROI ' + pct(roi)}
          spark={startBank === null ? [] : chartPoints.map((point) => point.bankroll - startBank)} />
        <MetricCard label="Ticket hit rate" value={pct(settledTickets ? ticketCounts.landed / settledTickets : null)}
          hint={ticketCounts.landed + ' won · ' + ticketCounts.lost + ' lost · ' + ticketCounts.void + ' void'} />
        <MetricCard label="Drawdown" value={pct(drawdown)} hint={'Next stake ' + (nextStake * 100).toFixed(1) + '% of bank'} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <BankChart points={chartPoints} start={startBank} />
        <RoundNetChart points={netPoints} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card className="gap-3 py-4">
          <CardHeader className="px-4"><CardTitle className="text-base">Record by ticket type</CardTitle></CardHeader>
          <CardContent className="px-2">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Ticket</TableHead><TableHead className="text-right">Placed</TableHead>
                <TableHead className="text-right">Won</TableHead><TableHead className="text-right">Lost</TableHead>
                <TableHead className="text-right">Void</TableHead><TableHead className="text-right">Staked</TableHead>
                <TableHead className="text-right">Returned</TableHead><TableHead className="text-right">Net</TableHead>
                <TableHead className="text-right">ROI</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {recordRows.map(([type, record]) => <TableRow key={type}><TableCell>{type}</TableCell>{recordCells(record)}</TableRow>)}
              </TableBody>
              <tfoot><TableRow className="font-semibold"><TableCell>All tickets</TableCell>{recordCells(total)}</TableRow></tfoot>
            </Table>
          </CardContent>
        </Card>
        <Card className="gap-3 py-4">
          <CardHeader className="px-4"><CardTitle className="text-base">Ticket outcomes</CardTitle></CardHeader>
          <CardContent className="px-4"><TicketOutcomeChart counts={ticketCounts} /></CardContent>
        </Card>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: 'Best round', value: best && best.net !== null ? best.date + ' · ' + signed(best.net) : '—' },
          { label: 'Worst round', value: worst && worst.net !== null ? worst.date + ' · ' + signed(worst.net) : '—' },
          { label: 'Current streak', value: streak ? (streakSign > 0 ? 'W' : 'L') + streak : '—' },
        ].map((stat) => <Card key={stat.label} className="gap-1 px-4 py-3">
          <p className="text-xs text-muted-foreground">{stat.label}</p>
          <p className="text-sm font-semibold tabular-nums">{stat.value}</p>
        </Card>)}
      </div>

      <Card className="gap-3 py-4">
        <CardHeader className="px-4"><CardTitle className="text-base">How it works</CardTitle></CardHeader>
        <CardContent className="px-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step) => {
              const Icon = step.icon;
              return <div key={step.title} className="flex items-start gap-2 text-xs">
                <Icon className="h-4 w-4 shrink-0 text-lime" aria-hidden />
                <p><span className="font-semibold">{step.title}</span> <span className="text-muted-foreground">{step.line}</span></p>
              </div>;
            })}
          </div>
        </CardContent>
      </Card>

      <Card className="gap-3 py-4">
        <CardHeader className="px-4"><CardTitle className="text-base">Ticket history</CardTitle></CardHeader>
        <CardContent className="px-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Round</TableHead>
                <TableHead>Ticket</TableHead>
                <TableHead>Legs</TableHead>
                <TableHead className="text-right">Take at</TableHead>
                <TableHead className="text-right">Stake</TableHead>
                <TableHead className="text-right">Return</TableHead>
                <TableHead>Result</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...orderedRounds].reverse().flatMap((round) => {
                const decision = byDate.get(round.date)?.decision;
                return Object.entries(round.tickets).map(([type, outcome]) => {
                  const ticket = decision?.tickets.find((item) => item.type === type);
                  const legs = (ticket?.legs ?? []).map((leg) => `${leg.h} v ${leg.a} — ${leg.plain}`).join(' · ');
                  const takeAt = ticket?.min_price === null || ticket?.min_price === undefined ? '—' : ticket.min_price.toFixed(2);
                  return (
                    <TableRow key={`${round.date}|${type}`}>
                      <TableCell className="align-top">{round.date}</TableCell>
                      <TableCell className="align-top">{type}</TableCell>
                      <TableCell className="max-w-[28rem] whitespace-normal align-top text-xs text-muted-foreground">{legs || '—'}</TableCell>
                      <TableCell className="tabular-nums text-right align-top">{takeAt}</TableCell>
                      <TableCell className="tabular-nums text-right align-top">{money(outcome.stake)}</TableCell>
                      <TableCell className="tabular-nums text-right align-top">{money(outcome.return)}</TableCell>
                      <TableCell className="align-top"><ResultBadge status={outcome.status} /></TableCell>
                    </TableRow>
                  );
                });
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
