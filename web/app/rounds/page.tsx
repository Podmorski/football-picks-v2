import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import EmptyState from '@/components/lean/EmptyState';
import LearningChart, { type LearningPoint } from '@/components/lean/LearningChart';
import RoundsChart from '@/components/lean/RoundsChart';
import { ResultBadge } from '@/components/lean/ResultBadge';
import StateBadge from '@/components/lean/StateBadge';
import { leagueLabel, readEngineBundles, readLeagues, STATS_FROM } from '@/lib/engine';
import { cn } from '@/lib/utils';

function units(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}`;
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
  const included = rounds.filter((round) => round.date >= STATS_FROM);
  const newestFirst = [...included].sort((a, b) => b.date.localeCompare(a.date));
  const ledgerRounds = included.filter((round) => round.ledger !== null);
  const terminalRounds = ledgerRounds.filter((round) => round.ledger!.terminal);
  const landed = ledgerRounds.reduce((sum, round) => sum + round.ledger!.picks.landed, 0);
  const lost = ledgerRounds.reduce((sum, round) => sum + round.ledger!.picks.lost, 0);
  const expected = terminalRounds.reduce((sum, round) => sum + round.ledger!.picks.expected, 0);
  const expectedCount = terminalRounds.reduce((sum, round) => {
    const picks = round.ledger!.picks;
    return sum + picks.landed + picks.lost + picks.void;
  }, 0);
  const netRounds = ledgerRounds.filter((round) => round.ledger!.net !== null);
  const totalNet = netRounds.reduce((sum, round) => sum + round.ledger!.net!, 0);
  const bestRound = [...netRounds].sort((a, b) => b.ledger!.net! - a.ledger!.net!)[0];
  const chartPoints = [...ledgerRounds].sort((a, b) => a.date.localeCompare(b.date)).map((round) => ({
    label: round.date.slice(5), landed: round.ledger!.picks.landed,
    expected: round.ledger!.picks.expected, lost: round.ledger!.picks.lost,
  }));
  const betTypes = new Map<string, { settled: number; landed: number; pc: number }>();
  for (const round of ledgerRounds) {
    const picks = new Map(round.decision.picks.map((pick) => [[pick.d, pick.h, pick.a, pick.m].join('|'), pick]));
    for (const result of round.ledger!.pick_results) {
      if (result.st !== 'landed' && result.st !== 'lost') continue;
      const pick = picks.get([result.d, result.h, result.a, result.m].join('|'));
      if (!pick) continue;
      const group = betTypes.get(pick.plain) ?? { settled: 0, landed: 0, pc: 0 };
      group.settled += 1;
      group.landed += result.st === 'landed' ? 1 : 0;
      group.pc += pick.pc;
      betTypes.set(pick.plain, group);
    }
  }
  const typeRows = [...betTypes].map(([plain, group]) => ({
    plain, ...group, hit: group.landed / group.settled, model: group.pc / group.settled,
    diff: (group.landed - group.pc) / group.settled,
  })).sort((a, b) => b.settled - a.settled || b.diff - a.diff);
  const focus = newestFirst.find((round) => round.decision.focus)?.decision.focus;
  const focusTypes = focus?.types.slice(0, 8) ?? [];
  const maxDiff = Math.max(0, ...focusTypes.map((type) => type.diff));
  const cohorts = Object.entries(learning?.cohorts ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const learningInactive = cohorts.length > 0 && cohorts.every(([, cohort]) => cohort.adj === 0);
  const learningActive = newestFirst[0]?.decision.learning.active ?? (cohorts.length > 0 && !learningInactive);
  const learningPoints = tierResiduals(learning);
  const families = Object.entries(learning?.families ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const auditRows = AUDIT_ORDER
    .map((group) => [group, learning?.check_audit?.cumulative?.[group]] as const)
    .filter(([, values]) => Boolean(values));

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-lg font-bold tracking-tight">History</h2>
        <p className="text-sm text-muted-foreground">Since 29 Nov 2026 — earlier rounds used an older model.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="gap-2 p-4"><p className="text-sm text-muted-foreground">Rounds</p><p className="text-2xl font-bold tabular-nums">{terminalRounds.length} / {included.length}</p><p className="text-xs text-muted-foreground">settled / total</p></Card>
        <Card className="gap-2 p-4"><p className="text-sm text-muted-foreground">Pick hit rate</p><p className="text-2xl font-bold tabular-nums">{pct(landed + lost > 0 ? landed / (landed + lost) : null)}</p><p className="text-xs text-muted-foreground">model expected {pct(expectedCount > 0 ? expected / expectedCount : null)} · fully settled rounds</p></Card>
        <Card className="gap-2 p-4"><p className="text-sm text-muted-foreground">Total net</p><p className={cn('text-2xl font-bold tabular-nums', !netRounds.length ? 'text-muted-foreground' : totalNet >= 0 ? 'text-success' : 'text-destructive')}>{units(netRounds.length ? totalNet : null)}</p></Card>
        <Card className="gap-2 p-4"><p className="text-sm text-muted-foreground">Best round</p><p className="text-lg font-bold">{bestRound?.roundLabel ?? '—'}</p><p className={cn('text-sm font-semibold tabular-nums', !bestRound ? 'text-muted-foreground' : bestRound.ledger!.net! >= 0 ? 'text-success' : 'text-destructive')}>{units(bestRound?.ledger?.net)}</p></Card>
      </div>

      <Card className="gap-3 py-4">
        <CardHeader className="px-4"><CardTitle className="text-lg font-bold">Landed vs expected</CardTitle></CardHeader>
        <CardContent className="px-4">{chartPoints.length ? <RoundsChart points={chartPoints} /> : <p className="text-sm text-muted-foreground">No ledger rounds yet.</p>}</CardContent>
      </Card>

      <Card className="gap-3 py-4">
        <CardHeader className="px-4"><CardTitle className="text-lg font-bold">What's working — our bet types</CardTitle><p className="text-xs text-muted-foreground">Small samples — a watch list, not a signal yet.</p></CardHeader>
        <CardContent className="px-4">
          {typeRows.length ? <Table>
            <TableHeader><TableRow><TableHead>Bet type</TableHead><TableHead className="text-right">Settled</TableHead><TableHead className="text-right">Landed</TableHead><TableHead className="text-right">Hit %</TableHead><TableHead className="text-right">Model %</TableHead><TableHead className="text-right">Diff pp</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>{typeRows.map((row) => <TableRow key={row.plain}>
              <TableCell>{row.plain}</TableCell><TableCell className="text-right tabular-nums">{row.settled}</TableCell><TableCell className="text-right tabular-nums">{row.landed}</TableCell><TableCell className="text-right tabular-nums">{pct(row.hit)}</TableCell><TableCell className="text-right tabular-nums">{pct(row.model)}</TableCell><TableCell className={cn('text-right tabular-nums', row.diff >= 0 ? 'text-success' : 'text-destructive')}>{row.diff > 0 ? '+' : ''}{(row.diff * 100).toFixed(1)}</TableCell><TableCell>{row.settled < 10 ? <Badge variant="secondary">too early</Badge> : '—'}</TableCell>
            </TableRow>)}</TableBody>
          </Table> : <p className="text-sm text-muted-foreground">No settled pick results yet.</p>}
        </CardContent>
      </Card>

      <Card className="gap-3 py-4">
        <CardHeader className="px-4"><CardTitle className="text-lg font-bold">Bet types in form (engine)</CardTitle></CardHeader>
        <CardContent className="space-y-4 px-4">
          {!focus ? <p className="text-sm text-muted-foreground">Starts with the 19 Dec round.</p> : focusTypes.length === 0 ? <p className="text-sm text-muted-foreground">No bet types in form yet.</p> : focusTypes.map((type) => <div key={type.m} className="space-y-1.5">
            <div className="flex flex-wrap justify-between gap-2 text-sm"><span className="font-medium">{type.plain}</span><span className="text-xs tabular-nums text-muted-foreground">{type.diff >= 0 ? '+' : ''}{(type.diff * 100).toFixed(1)} pp vs model · n={type.n}</span></div>
            <Progress value={maxDiff > 0 ? Math.max(4, Math.min(100, type.diff / maxDiff * 100)) : 4} className="h-2 bg-muted" indicatorClassName="bg-lime" />
          </div>)}
        </CardContent>
      </Card>

      <Card className="gap-3 py-4">
        <CardHeader className="px-4"><CardTitle className="text-lg font-bold">Rounds</CardTitle></CardHeader>
        <CardContent className="divide-y divide-border px-4">
          {newestFirst.length === 0 ? <EmptyState title="No rounds yet" description="The engine has not frozen a round decision yet." /> : newestFirst.map((round) => {
            const ledger = round.ledger;
            const picks = ledger?.picks;
            const pickCount = picks ? picks.landed + picks.lost + picks.void + picks.pending : 0;
            const net = ledger?.net ?? null;
            return <details key={round.date}>
              <summary className="flex min-h-14 cursor-pointer flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm focus-visible:ring-2 focus-visible:ring-ring">
                <span className="font-semibold">{round.roundLabel}</span><span className="text-xs text-muted-foreground">{round.date}</span><StateBadge state={ledger?.state ?? 'frozen'} />
                <span className="flex items-center gap-2 text-xs tabular-nums"><span>{picks ? picks.landed + '/' + pickCount : '—'} landed</span><span className="h-1.5 w-12 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-lime" style={{ width: (pickCount ? picks!.landed / pickCount * 100 : 0) + '%' }} /></span></span>
                <span className={cn('font-semibold tabular-nums', net === null ? 'text-muted-foreground' : net >= 0 ? 'text-success' : 'text-destructive')}>{units(net)}</span>
                <span className="flex flex-wrap gap-1">{Object.entries(ledger?.tickets ?? {}).map(([type, outcome]) => <span key={type} className="inline-flex items-center gap-1 text-xs"><span>{type}</span><ResultBadge status={outcome.status} /></span>)}</span>
              </summary>
              <div className="space-y-3 border-t px-3 py-3 text-xs">
                <p className="text-muted-foreground">{round.decisionLabel}</p>
                <p className="tabular-nums text-muted-foreground">{picks ? picks.lost + ' lost · ' + picks.void + ' void · ' + picks.pending + ' pending · staked ' + ledger!.staked.toFixed(2) : 'No ledger row'}</p>
                <p className="tabular-nums text-muted-foreground">{ledger ? ledger.settled_fixtures + '/' + ledger.fixtures + ' fixtures settled · bankroll ' + ledger.bankroll_before.toFixed(2) + ' → ' + ledger.bankroll_after.toFixed(2) : 'No ledger row.'}</p>
                <div><p className="font-medium">Pick results</p><ul className="mt-1 space-y-1 [&>li]:flex [&>li]:flex-wrap [&>li]:items-center [&>li]:gap-2 [&>li>span:nth-child(2)]:text-muted-foreground [&>li>span:nth-child(3)]:text-muted-foreground [&>li>span:nth-child(5)]:tabular-nums [&>li>span:nth-child(5)]:text-muted-foreground">
                  {(ledger?.pick_results ?? []).map((result) => <li key={[result.d, result.h, result.a, result.m].join('|')}><span>{result.h} v {result.a}</span><span>{leagueLabel(result.d, leagues)}</span><span>{result.m}</span><ResultBadge status={result.st} />{result.ht || result.ft ? <span>HT {result.ht ?? '—'} · FT {result.ft ?? '—'}</span> : null}</li>)}
                </ul></div>
                <div><p className="font-medium">Tickets</p><ul className="mt-1 space-y-1">
                  {Object.entries(ledger?.tickets ?? {}).map(([type, outcome]) => <li key={type} className="flex flex-wrap items-center gap-2"><span>{type}</span><ResultBadge status={outcome.status} /><span className="tabular-nums text-muted-foreground">stake {outcome.stake.toFixed(2)} · return {outcome.return === null ? '—' : outcome.return.toFixed(2)}</span></li>)}
                </ul></div>
              </div>
            </details>;
          })}
        </CardContent>
      </Card>

      <Card className="gap-3 py-4">
        <details>
          <summary className="cursor-pointer px-4 focus-visible:ring-2 focus-visible:ring-ring">
            <span className="text-lg font-bold">Model diagnostics</span>
            <span className="ml-3 text-xs text-muted-foreground">Learning {learningActive ? 'active' : 'inactive'} · {learning?.guarded_families?.length ?? 0} bet types blocked</span>
          </summary>
        <CardHeader className="px-4 pt-4">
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
        </details>
      </Card>
    </div>
  );
}
