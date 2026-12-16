import { Asterisk, BadgeCheck, Layers, ListChecks, Wallet } from 'lucide-react';

import BankChart, { TicketOutcomeChart } from '@/components/lean/BankChart';
import EmptyState from '@/components/lean/EmptyState';
import MetricCard from '@/components/dashboard/MetricCard';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ResultBadge } from '@/components/lean/ResultBadge';
import { readEngineBundles } from '@/lib/engine';

const STEPS = [
  {
    icon: ListChecks,
    title: 'Focus 20',
    line: 'Best bet types by record, fair odds 1.80–2.90, one per match.',
  },
  {
    icon: Layers,
    title: 'Double + Treble',
    line: 'Focus picks form the Double ≈ 3.00–4.50 and Treble ≈ 5.00–12.00, with no shared legs.',
  },
  {
    icon: Wallet,
    title: '3% of the bank',
    line: '60% Double, 40% Treble; shrinks to 1% as drawdown reaches 25%.',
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

function pct(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : `${(value * 100).toFixed(1)}%`;
}

export default function TicketsPage() {
  const { ledger, rounds } = readEngineBundles();
  if (!ledger) {
    return (
      <Card>
        <CardHeader><CardTitle>Tickets</CardTitle></CardHeader>
        <CardContent>
          <EmptyState title="No ledger yet" description="The engine writes the bank ledger after the first frozen decision is settled." />
        </CardContent>
      </Card>
    );
  }

  const byDate = new Map(rounds.map((round) => [round.date, round]));
  const orderedRounds = [...ledger.rounds].sort((a, b) => a.date.localeCompare(b.date));
  const previous = orderedRounds.at(-2);
  const net = ledger.bank.bankroll - ledger.initial_bankroll;
  const roi = ledger.initial_bankroll > 0 ? net / ledger.initial_bankroll : null;
  const previousBankroll = previous?.bankroll_after ?? ledger.initial_bankroll;
  const drawdown = ledger.bank.drawdown;
  const nextStake = 0.03 - 0.02 * Math.min(drawdown, 0.25) / 0.25;
  const ledgerByDate = new Map(ledger.rounds.map((round) => [round.date, round]));
  const chartPoints = ledger.bank_series.map((point) => ({
    date: point.date,
    label: point.date.slice(5),
    bankroll: point.bankroll,
    net: ledgerByDate.get(point.date)?.net ?? 0,
  }));

  const ticketCounts = { landed: 0, lost: 0, void: 0, pending: 0 };
  for (const round of ledger.rounds) {
    for (const outcome of Object.values(round.tickets)) {
      if (outcome.status === 'landed' || outcome.status === 'lost' || outcome.status === 'void' || outcome.status === 'pending') {
        ticketCounts[outcome.status] += 1;
      }
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-6 sm:grid-cols-3">
        <MetricCard
          label="Bankroll"
          value={money(ledger.bank.bankroll)}
          delta={{ value: ledger.bank.bankroll - previousBankroll }}
          spark={ledger.bank_series.map((point) => point.bankroll)}
        />
        <MetricCard
          spark={ledger.bank_series.map((point) => point.bankroll - ledger.initial_bankroll)}
          label="Profit"
          value={`${net > 0 ? '+' : ''}${net.toFixed(2)}`}
          hint={`ROI ${pct(roi)}`}
        />
        <MetricCard
          label="Drawdown"
          value={pct(drawdown)}
          hint={`Next stake ${(nextStake * 100).toFixed(1)}% of bank`}
        />
      </div>

      <Card className="relative overflow-hidden border-0 bg-forest py-6 text-white dark:bg-[#0D2A1C]">
        <Asterisk aria-hidden className="pointer-events-none absolute -bottom-12 -right-12 h-64 w-64 text-lime/10" strokeWidth={1} />
        <CardHeader className="relative px-6"><CardTitle className="text-base">How it works</CardTitle></CardHeader>
        <CardContent className="relative px-6">
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step) => {
              const Icon = step.icon;
              return (
                <div key={step.title} className="flex items-start gap-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-lime/10 text-lime">
                    <Icon className="h-4 w-4" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold leading-tight">{step.title}</p>
                    <p className="text-xs text-white/70">{step.line}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <BankChart points={chartPoints} />
        <Card className="gap-3 py-4">
          <CardHeader className="px-4"><CardTitle className="text-base">Ticket outcomes</CardTitle></CardHeader>
          <CardContent className="px-4"><TicketOutcomeChart counts={ticketCounts} /></CardContent>
        </Card>
      </div>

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
              {[...ledger.rounds].sort((a, b) => b.date.localeCompare(a.date)).flatMap((round) => {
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
