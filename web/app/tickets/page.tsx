import BankChart from '@/components/lean/BankChart';
import EmptyState from '@/components/lean/EmptyState';
import MetricCard from '@/components/dashboard/MetricCard';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ResultBadge } from '@/components/lean/ResultBadge';
import { readEngineBundles } from '@/lib/engine';

function units(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}`;
}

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
  const latest = orderedRounds.at(-1);
  const previous = orderedRounds.at(-2);
  const net = ledger.bank.bankroll - ledger.initial_bankroll;
  const roi = ledger.initial_bankroll > 0 ? net / ledger.initial_bankroll : null;
  const previousBankroll = previous?.bankroll_after ?? ledger.initial_bankroll;
  const previousNet = previous ? previous.bankroll_after - ledger.initial_bankroll : 0;
  const currentDrawdown = ledger.bank.drawdown;
  const previousDrawdown = previous?.drawdown_after ?? 0;
  const ledgerByDate = new Map(ledger.rounds.map((round) => [round.date, round]));
  const chartPoints = ledger.bank_series.map((point) => ({
    date: point.date,
    label: point.date.slice(5),
    bankroll: point.bankroll,
    net: ledgerByDate.get(point.date)?.net ?? 0,
  }));
  const totals = ledger.rounds.reduce(
    (sum, round) => ({
      expected: sum.expected + round.picks.expected,
      singles: sum.singles + round.picks.singles_return,
      landed: sum.landed + round.picks.landed,
      lost: sum.lost + round.picks.lost,
      void: sum.void + round.picks.void,
      pending: sum.pending + round.picks.pending,
    }),
    { expected: 0, singles: 0, landed: 0, lost: 0, void: 0, pending: 0 },
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Bankroll"
          value={money(ledger.bank.bankroll)}
          delta={{ value: ledger.bank.bankroll - previousBankroll }}
        />
        <MetricCard label="Net" value={units(net)} delta={{ value: net - previousNet }} />
        <MetricCard
          label="ROI"
          value={roi === null ? '—' : `${(roi * 100).toFixed(1)}%`}
          delta={roi === null ? undefined : { value: (roi * 100) - (previousNet / ledger.initial_bankroll) * 100, suffix: ' pp' }}
        />
        <MetricCard
          label="Current drawdown"
          value={pct(currentDrawdown)}
          delta={{ value: (currentDrawdown - previousDrawdown) * 100, suffix: ' pp' }}
        />
      </div>

      {latest ? (
        <p className="text-sm text-muted-foreground">
          Current stake: {(latest.stake_fraction * 100).toFixed(3)}% of available bankroll; drawdown {pct(ledger.bank.drawdown)}.
        </p>
      ) : null}

      <Card className="gap-3 py-4">
        <CardHeader className="px-4">
          <CardTitle className="text-base">Singles vs tickets</CardTitle>
          <p className="text-xs text-muted-foreground">Staked and returned separately; v1 rounds have no singles.</p>
        </CardHeader>
        <CardContent className="px-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Round</TableHead>
                <TableHead className="text-right">Singles staked</TableHead>
                <TableHead className="text-right">Singles returned</TableHead>
                <TableHead className="text-right">Tickets staked</TableHead>
                <TableHead className="text-right">Tickets returned</TableHead>
                <TableHead className="text-right">Total staked</TableHead>
                <TableHead className="text-right">Total returned</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...ledger.rounds].sort((a, b) => a.date.localeCompare(b.date)).map((round) => {
                const singlesStaked = round.singles_staked ?? 0;
                const singlesReturned = round.singles_returned ?? 0;
                const ticketsStaked = round.tickets_staked ?? round.staked;
                const ticketsReturned = round.tickets_returned ?? round.returned ?? 0;
                return (
                  <TableRow key={round.date}>
                    <TableCell>{round.date}</TableCell>
                    <TableCell className="tabular-nums text-right">{money(singlesStaked)}</TableCell>
                    <TableCell className="tabular-nums text-right">{money(singlesReturned)}</TableCell>
                    <TableCell className="tabular-nums text-right">{money(ticketsStaked)}</TableCell>
                    <TableCell className="tabular-nums text-right">{money(ticketsReturned)}</TableCell>
                    <TableCell className="tabular-nums text-right">{money(round.staked)}</TableCell>
                    <TableCell className="tabular-nums text-right">{money(round.returned)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <BankChart points={chartPoints} />

      <Card className="gap-3 py-4">
        <CardHeader className="px-4"><CardTitle className="text-base">Tickets by round</CardTitle></CardHeader>
        <CardContent className="px-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Round</TableHead>
                <TableHead>Ticket</TableHead>
                <TableHead>Legs</TableHead>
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
                  return (
                    <TableRow key={`${round.date}|${type}`}>
                      <TableCell className="align-top">{round.date}</TableCell>
                      <TableCell className="align-top">{type}</TableCell>
                      <TableCell className="max-w-[28rem] whitespace-normal align-top text-xs text-muted-foreground">{legs || '—'}</TableCell>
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

      <Card className="gap-3 py-4">
        <CardHeader className="px-4">
          <CardTitle className="text-base">Singles measurement — 1 unit per pick at estimated price</CardTitle>
          <p className="text-xs text-muted-foreground">Measurement, not staked. Void picks return the 1-unit stake; pending picks are excluded.</p>
        </CardHeader>
        <CardContent className="px-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Round</TableHead>
                <TableHead className="text-right">Expected landed</TableHead>
                <TableHead className="text-right">Landed</TableHead>
                <TableHead className="text-right">Lost</TableHead>
                <TableHead className="text-right">Void</TableHead>
                <TableHead className="text-right">Pending</TableHead>
                <TableHead className="text-right">Singles return</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...ledger.rounds].sort((a, b) => a.date.localeCompare(b.date)).map((round) => (
                <TableRow key={round.date}>
                  <TableCell>{round.date}</TableCell>
                  <TableCell className="tabular-nums text-right">{round.picks.expected.toFixed(3)}</TableCell>
                  <TableCell className="tabular-nums text-right">{round.picks.landed}</TableCell>
                  <TableCell className="tabular-nums text-right">{round.picks.lost}</TableCell>
                  <TableCell className="tabular-nums text-right">{round.picks.void}</TableCell>
                  <TableCell className="tabular-nums text-right">{round.picks.pending}</TableCell>
                  <TableCell className="tabular-nums text-right">{round.picks.singles_return.toFixed(3)}</TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell className="font-medium">Total</TableCell>
                <TableCell className="tabular-nums text-right">{totals.expected.toFixed(3)}</TableCell>
                <TableCell className="tabular-nums text-right">{totals.landed}</TableCell>
                <TableCell className="tabular-nums text-right">{totals.lost}</TableCell>
                <TableCell className="tabular-nums text-right">{totals.void}</TableCell>
                <TableCell className="tabular-nums text-right">{totals.pending}</TableCell>
                <TableCell className="tabular-nums text-right">{totals.singles.toFixed(3)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
