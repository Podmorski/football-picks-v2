import PerformanceChart from '@/components/performance-chart';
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
        <CardContent><p className="text-sm text-muted-foreground">No engine ledger has been written yet.</p></CardContent>
      </Card>
    );
  }

  const byDate = new Map(rounds.map((round) => [round.date, round]));
  const net = ledger.bank.bankroll - ledger.initial_bankroll;
  const roi = ledger.initial_bankroll > 0 ? net / ledger.initial_bankroll : null;
  const latest = [...ledger.rounds].sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  const chartPoints = ledger.bank_series.map((point) => ({ label: point.date.slice(5), value: point.bankroll }));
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
        <MetricCard label="Bankroll" value={money(ledger.bank.bankroll)} />
        <MetricCard label="Net" value={units(net)} />
        <MetricCard label="ROI" value={roi === null ? '—' : `${(roi * 100).toFixed(1)}%`} />
        <MetricCard label="Current drawdown" value={pct(ledger.bank.drawdown)} />
      </div>

      {latest ? (
        <p className="text-sm text-muted-foreground">
          Current stake: {(latest.stake_fraction * 100).toFixed(3)}% of available bankroll; drawdown {pct(ledger.bank.drawdown)}.
        </p>
      ) : null}

      <PerformanceChart points={chartPoints} ariaLabel="Engine bankroll by round" valueLabel="Bankroll" />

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
                      <TableCell className="tabular text-right align-top">{money(outcome.stake)}</TableCell>
                      <TableCell className="tabular text-right align-top">{money(outcome.return)}</TableCell>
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
                  <TableCell className="tabular text-right">{round.picks.expected.toFixed(3)}</TableCell>
                  <TableCell className="tabular text-right">{round.picks.landed}</TableCell>
                  <TableCell className="tabular text-right">{round.picks.lost}</TableCell>
                  <TableCell className="tabular text-right">{round.picks.void}</TableCell>
                  <TableCell className="tabular text-right">{round.picks.pending}</TableCell>
                  <TableCell className="tabular text-right">{round.picks.singles_return.toFixed(3)}</TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell className="font-medium">Total</TableCell>
                <TableCell className="tabular text-right">{totals.expected.toFixed(3)}</TableCell>
                <TableCell className="tabular text-right">{totals.landed}</TableCell>
                <TableCell className="tabular text-right">{totals.lost}</TableCell>
                <TableCell className="tabular text-right">{totals.void}</TableCell>
                <TableCell className="tabular text-right">{totals.pending}</TableCell>
                <TableCell className="tabular text-right">{totals.singles.toFixed(3)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
