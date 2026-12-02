import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ResultBadge } from '@/components/lean/ResultBadge';
import { readEngineBundles } from '@/lib/engine';

function units(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}`;
}

function ticketRecord(tickets: Record<string, { status: string }>): string {
  const counts = Object.values(tickets).reduce<Record<string, number>>((acc, ticket) => {
    acc[ticket.status] = (acc[ticket.status] ?? 0) + 1;
    return acc;
  }, {});
  const parts = Object.entries(counts).map(([status, count]) => `${count} ${status}`);
  return parts.length ? parts.join(' · ') : '—';
}

export default function RoundsPage() {
  const { rounds, learning } = readEngineBundles();
  const newestFirst = [...rounds].sort((a, b) => b.date.localeCompare(a.date));
  const cohorts = Object.entries(learning?.cohorts ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const learningInactive = cohorts.length > 0 && cohorts.every(([, cohort]) => cohort.adj === 0);

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">Rounds</h2>
        <p className="text-sm text-muted-foreground">{newestFirst.length} frozen engine rounds, newest first.</p>
      </div>

      <Card className="gap-3 py-4">
        <CardContent className="px-2">
          {newestFirst.length === 0 ? (
            <p className="px-2 py-6 text-sm text-muted-foreground">No engine rounds have been frozen yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Round</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead>Picks</TableHead>
                  <TableHead>Tickets</TableHead>
                  <TableHead className="text-right">Staked</TableHead>
                  <TableHead className="text-right">Net</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {newestFirst.map((round) => {
                  const ledger = round.ledger;
                  const picks = ledger?.picks;
                  return (
                    <TableRow key={round.date} className="align-top">
                      <TableCell>
                        <span className="font-medium">{round.roundLabel}</span>
                        <span className="block text-xs text-muted-foreground">{round.date} · {round.decisionLabel}</span>
                      </TableCell>
                      <TableCell>{ledger?.state ?? 'frozen'}</TableCell>
                      <TableCell className="tabular text-xs">
                        {picks ? `${picks.landed} landed · ${picks.lost} lost · ${picks.void} void · ${picks.pending} pending` : '—'}
                        <span className="block text-muted-foreground">expected {picks ? picks.expected.toFixed(2) : '—'}</span>
                      </TableCell>
                      <TableCell className="text-xs">{ledger ? ticketRecord(ledger.tickets) : '—'}</TableCell>
                      <TableCell className="tabular text-right">{ledger ? ledger.staked.toFixed(2) : '—'}</TableCell>
                      <TableCell className="tabular text-right">{ledger ? units(ledger.net) : '—'}</TableCell>
                      <TableCell>
                        <details>
                          <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Details</summary>
                          <div className="mt-2 space-y-3 text-xs">
                            <p className="text-muted-foreground">
                              {ledger ? `${ledger.settled_fixtures}/${ledger.fixtures} fixtures settled · bankroll ${ledger.bankroll_before.toFixed(2)} → ${ledger.bankroll_after.toFixed(2)}` : 'No ledger row.'}
                            </p>
                            <div>
                              <p className="font-medium">Pick results</p>
                              <ul className="mt-1 space-y-1">
                                {(ledger?.pick_results ?? []).map((result) => (
                                  <li key={`${result.d}|${result.h}|${result.a}|${result.m}`} className="flex flex-wrap items-center gap-2">
                                    <span>{result.h} v {result.a}</span>
                                    <span className="text-muted-foreground">{result.m}</span>
                                    <ResultBadge status={result.st} />
                                    {result.ht || result.ft ? <span className="text-muted-foreground">HT {result.ht ?? '—'} · FT {result.ft ?? '—'}</span> : null}
                                  </li>
                                ))}
                              </ul>
                            </div>
                            <div>
                              <p className="font-medium">Tickets</p>
                              <ul className="mt-1 space-y-1">
                                {Object.entries(ledger?.tickets ?? {}).map(([type, outcome]) => (
                                  <li key={type} className="flex flex-wrap items-center gap-2">
                                    <span>{type}</span>
                                    <ResultBadge status={outcome.status} />
                                    <span className="text-muted-foreground">stake {outcome.stake.toFixed(2)} · return {outcome.return === null ? '—' : outcome.return.toFixed(2)}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          </div>
                        </details>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card className="gap-3 py-4">
        <CardHeader className="px-4">
          <CardTitle className="text-base">Learning</CardTitle>
          <p className="text-xs text-muted-foreground">
            {learning ? `${learning.version} · cutoff ${learning.cutoff} · ${learning.rows} observations` : 'No learning state written yet.'}
          </p>
          {learningInactive ? (
            <p className="text-xs text-warning">Inactive until 10 settled dates — every cohort adjustment is currently 0.</p>
          ) : null}
        </CardHeader>
        <CardContent className="px-2">
          {cohorts.length === 0 ? (
            <p className="px-2 py-4 text-sm text-muted-foreground">No cohorts yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cohort</TableHead>
                  <TableHead className="text-right">n</TableHead>
                  <TableHead className="text-right">Dates</TableHead>
                  <TableHead className="text-right">Residual</TableHead>
                  <TableHead className="text-right">Adj</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cohorts.map(([key, cohort]) => (
                  <TableRow key={key}>
                    <TableCell>{key.replace('|', ' / ')}</TableCell>
                    <TableCell className="tabular text-right">{cohort.n}</TableCell>
                    <TableCell className="tabular text-right">{cohort.dates}</TableCell>
                    <TableCell className="tabular text-right">{cohort.residual.toFixed(4)}</TableCell>
                    <TableCell className="tabular text-right">{cohort.adj.toFixed(4)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
