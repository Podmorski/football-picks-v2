import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import EmptyState from '@/components/lean/EmptyState';
import LearningChart, { type LearningPoint } from '@/components/lean/LearningChart';
import { ResultBadge } from '@/components/lean/ResultBadge';
import StateBadge from '@/components/lean/StateBadge';
import { leagueLabel, readEngineBundles, readLeagues } from '@/lib/engine';
import { cn } from '@/lib/utils';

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

function pct(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : `${(value * 100).toFixed(1)}%`;
}

const AUDIT_ORDER = [
  'picked',
  'passed_not_picked',
  'failed_fair_band',
  'failed_stand_out',
  'failed_team_records',
  'failed_form',
];

function tierResiduals(learning: ReturnType<typeof readEngineBundles>['learning']): LearningPoint[] {
  const totals = new Map<string, { weighted: number; n: number }>();
  for (const [key, cohort] of Object.entries(learning?.cohorts ?? {})) {
    const tier = key.split('|')[1] ?? key;
    const current = totals.get(tier) ?? { weighted: 0, n: 0 };
    current.weighted += cohort.residual * cohort.n;
    current.n += cohort.n;
    totals.set(tier, current);
  }
  return ['Solid', 'Value', 'Upside']
    .filter((tier) => totals.has(tier))
    .map((tier) => {
      const value = totals.get(tier)!;
      return { tier, residual: value.n > 0 ? value.weighted / value.n : 0, n: value.n };
    });
}

export default function RoundsPage() {
  const { rounds, learning } = readEngineBundles();
  const leagues = readLeagues();
  const newestFirst = [...rounds].sort((a, b) => b.date.localeCompare(a.date));
  const cohorts = Object.entries(learning?.cohorts ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const learningInactive = cohorts.length > 0 && cohorts.every(([, cohort]) => cohort.adj === 0);
  const learningPoints = tierResiduals(learning);
  const families = Object.entries(learning?.families ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const auditRows = AUDIT_ORDER
    .map((group) => [group, learning?.check_audit?.cumulative?.[group]] as const)
    .filter(([, values]) => Boolean(values));

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-lg font-bold tracking-tight">Rounds</h2>
        <p className="text-sm text-muted-foreground">{newestFirst.length} frozen engine rounds, newest first.</p>
      </div>

      {newestFirst.length === 0 ? (
        <Card><CardContent><EmptyState title="No rounds yet" description="The engine has not frozen a round decision yet." /></CardContent></Card>
      ) : (
        <div className="relative ml-2 space-y-3 border-l border-border pl-5">
          {newestFirst.map((round) => {
            const ledger = round.ledger;
            const picks = ledger?.picks;
            const expected = picks?.expected ?? 0;
            const landed = picks?.landed ?? 0;
            const ratio = expected > 0 ? (landed / expected) * 100 : 0;
            const net = ledger?.net ?? null;
            return (
              <div key={round.date} className="relative">
                <span className="absolute -left-[1.65rem] top-5 h-2.5 w-2.5 rounded-full border-2 border-background bg-primary" aria-hidden />
                <Card className="gap-3 py-4">
                  <CardHeader className="px-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <CardTitle className="text-lg font-bold">{round.roundLabel}</CardTitle>
                          <StateBadge state={ledger?.state ?? 'frozen'} />
                        </div>
                        <p className="text-xs text-muted-foreground">{round.date} · {round.decisionLabel}</p>
                      </div>
                      <p className={cn('tabular-nums text-lg font-semibold', net === null ? 'text-muted-foreground' : net >= 0 ? 'text-success' : 'text-destructive')}>
                        {units(net)}
                      </p>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3 px-4">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-muted-foreground">Landed vs expected</span>
                        <span className="tabular-nums">{landed} / {picks ? expected.toFixed(2) : '—'}</span>
                      </div>
                      <Progress
                        value={ratio}
                        className="h-2 rounded-full bg-muted"
                        indicatorClassName={landed >= expected ? 'bg-lime' : 'bg-warning'}
                      />
                      <p className="tabular-nums text-xs text-muted-foreground">
                        {picks ? `${picks.lost} lost · ${picks.void} void · ${picks.pending} pending` : 'No ledger row'}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
                      <span>Tickets <span className="font-medium text-foreground">{ledger ? ticketRecord(ledger.tickets) : '—'}</span></span>
                      <span>Staked <span className="tabular-nums font-medium text-foreground">{ledger ? ledger.staked.toFixed(2) : '—'}</span></span>
                    </div>
                    <details className="rounded-lg border bg-muted/10">
                      <summary className="flex min-h-11 cursor-pointer items-center rounded-lg px-3 text-xs font-medium text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring">
                        Details
                      </summary>
                      <div className="space-y-3 border-t px-3 py-3 text-xs">
                        <p className="tabular-nums text-muted-foreground">
                          {ledger ? `${ledger.settled_fixtures}/${ledger.fixtures} fixtures settled · bankroll ${ledger.bankroll_before.toFixed(2)} → ${ledger.bankroll_after.toFixed(2)}` : 'No ledger row.'}
                        </p>
                        <div>
                          <p className="font-medium">Pick results</p>
                          <ul className="mt-1 space-y-1">
                            {(ledger?.pick_results ?? []).map((result) => (
                              <li key={`${result.d}|${result.h}|${result.a}|${result.m}`} className="flex flex-wrap items-center gap-2">
                                <span>{result.h} v {result.a}</span>
                                <span className="text-muted-foreground">{leagueLabel(result.d, leagues)}</span>
                                <span className="text-muted-foreground">{result.m}</span>
                                <ResultBadge status={result.st} />
                                {result.ht || result.ft ? <span className="tabular-nums text-muted-foreground">HT {result.ht ?? '—'} · FT {result.ft ?? '—'}</span> : null}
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
                                <span className="tabular-nums text-muted-foreground">stake {outcome.stake.toFixed(2)} · return {outcome.return === null ? '—' : outcome.return.toFixed(2)}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </details>
                  </CardContent>
                </Card>
              </div>
            );
          })}
        </div>
      )}

      <Card className="gap-3 py-4">
        <CardHeader className="px-4">
          <CardTitle className="text-lg font-bold">Learning</CardTitle>
          <p className="text-xs text-muted-foreground">
            {learning ? `${learning.version} · cutoff ${learning.cutoff} · ${learning.rows} observations` : 'No learning state written yet.'}
          </p>
          {learningInactive ? (
            <p className="text-xs text-warning">Inactive until 10 settled dates — every cohort adjustment is currently 0.</p>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-5 px-4">
          {families.length > 0 ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium">Bet-type guard</p>
                <p className="text-xs text-muted-foreground">Family blocked at n ≥ 300, ≥ 10 dates and shrunk residual ≤ −0.03</p>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Family</TableHead>
                    <TableHead className="text-right">n</TableHead>
                    <TableHead className="text-right">Dates</TableHead>
                    <TableHead className="text-right">Residual</TableHead>
                    <TableHead className="text-right">Shrunk</TableHead>
                    <TableHead>Guard</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {families.map(([family, values]) => (
                    <TableRow key={family}>
                      <TableCell>{family}</TableCell>
                      <TableCell className="tabular-nums text-right">{values.n}</TableCell>
                      <TableCell className="tabular-nums text-right">{values.dates}</TableCell>
                      <TableCell className="tabular-nums text-right">{values.residual.toFixed(4)}</TableCell>
                      <TableCell className="tabular-nums text-right">{values.shrunk.toFixed(4)}</TableCell>
                      <TableCell><Badge variant={values.guard ? 'destructive' : 'secondary'}>{values.guard ? 'on' : 'off'}</Badge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}

          {auditRows.length > 0 ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium">Check audit</p>
                <p className="text-xs text-muted-foreground">All candidates re-scored with st / ht / ft stripped</p>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Group</TableHead>
                    <TableHead className="text-right">n</TableHead>
                    <TableHead className="text-right">Mean pc</TableHead>
                    <TableHead className="text-right">Settled</TableHead>
                    <TableHead className="text-right">Landed</TableHead>
                    <TableHead className="text-right">Residual</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {auditRows.map(([group, values]) => (
                    <TableRow key={group}>
                      <TableCell>{group.replaceAll('_', ' ')}</TableCell>
                      <TableCell className="tabular-nums text-right">{values!.n}</TableCell>
                      <TableCell className="tabular-nums text-right">{pct(values!.mean_pc)}</TableCell>
                      <TableCell className="tabular-nums text-right">{values!.settled}</TableCell>
                      <TableCell className="tabular-nums text-right">{pct(values!.landed_rate)}</TableCell>
                      <TableCell className="tabular-nums text-right">{values!.residual === null ? '—' : values!.residual.toFixed(4)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}

          {learningPoints.length > 0 ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium">Actual − predicted by tier</p>
                <p className="text-xs text-muted-foreground">Weighted cohort residual from learning.json</p>
              </div>
              <LearningChart points={learningPoints} />
            </div>
          ) : null}
          {cohorts.length === 0 ? (
            <EmptyState title="No cohorts yet" description="Learning cohorts appear after the first settled round observations." />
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
                    <TableCell className="tabular-nums text-right">{cohort.n}</TableCell>
                    <TableCell className="tabular-nums text-right">{cohort.dates}</TableCell>
                    <TableCell className="tabular-nums text-right">{cohort.residual.toFixed(4)}</TableCell>
                    <TableCell className="tabular-nums text-right">{cohort.adj.toFixed(4)}</TableCell>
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
