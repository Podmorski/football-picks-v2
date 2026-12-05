import { Fragment } from 'react';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import MatchStats from '@/components/MatchStats';
import BetSlip from '@/components/lean/BetSlip';
import BetAtPrice from '@/components/lean/BetAtPrice';
import ChanceBar from '@/components/lean/ChanceBar';
import EmptyState from '@/components/lean/EmptyState';
import KickoffCountdown from '@/components/lean/KickoffCountdown';
import QuerySelect from '@/components/lean/QuerySelect';
import { ResultBadge, ScoreLine } from '@/components/lean/ResultBadge';
import StateBadge from '@/components/lean/StateBadge';
import TierChip from '@/components/lean/TierChip';
import { defaultRoundDate, leagueLabel, pickResult, readEngineBundles, readLeagues, type EnginePick } from '@/lib/engine';

const TIER_ORDER = ['Solid', 'Value', 'Upside'];
const TIER_BAR: Record<string, string> = {
  Solid: 'bg-success',
  Value: 'bg-blue-500',
  Upside: 'bg-amber-500',
};

function pct(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : `${(value * 100).toFixed(1)}%`;
}

function odds(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : value.toFixed(2);
}

function num(value: number | null | undefined, digits = 2): string {
  return value === null || value === undefined ? '—' : value.toFixed(digits);
}

function DetailRow({ pick, date }: { pick: EnginePick; date: string }) {
  const checks = pick.checks as Record<string, Record<string, unknown>>;
  const form = pick.form;
  return (
    <div className="grid gap-4 pt-3 lg:grid-cols-2">
      <div className="space-y-3 text-xs">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
          <dt className="text-muted-foreground">Chance</dt><dd className="tabular-nums">{pct(pick.pc)}</dd>
          <dt className="text-muted-foreground">Fair odds</dt><dd className="tabular-nums">{odds(pick.fair)}</dd>
          <dt className="text-muted-foreground">Est. price</dt><dd className="tabular-nums">{odds(pick.est_price)}</dd>
          <dt className="text-muted-foreground">Bet at</dt><dd><BetAtPrice minPrice={pick.min_price} /></dd>
          <dt className="text-muted-foreground">Tier</dt><dd>{pick.tier}</dd>
          <dt className="text-muted-foreground">Strength</dt><dd className="tabular-nums">{num(pick.strength, 4)}</dd>
          <dt className="text-muted-foreground">League usual</dt><dd className="tabular-nums">{pct(pick.lr)}</dd>
          <dt className="text-muted-foreground">Lift</dt><dd className="tabular-nums">{num(pick.lift)}x</dd>
          <dt className="text-muted-foreground">Stand-out</dt><dd>{checks.stand_out?.pass ? 'Pass' : 'Fail'}</dd>
          <dt className="text-muted-foreground">Home record</dt><dd className="tabular-nums">{pct(pick.hr)} · n={pick.hn ?? '—'}</dd>
          <dt className="text-muted-foreground">Away record</dt><dd className="tabular-nums">{pct(pick.ar)} · n={pick.an ?? '—'}</dd>
          <dt className="text-muted-foreground">Team estimate</dt><dd className="tabular-nums">{pct(pick.te)} (dev {num(pick.dev_team, 3)})</dd>
        </dl>
        <p className="text-muted-foreground">{pick.summary}</p>
      </div>
      <div className="space-y-2 rounded-lg border bg-muted/20 p-3 text-xs">
        <p className="font-medium text-foreground">Form</p>
        <p className="text-muted-foreground">
          {form.available ? `Last-6 / last-12 ratio ${num(form.ratio)}x` : 'Form unavailable — neutral'}
          {form.under25_streak !== null ? ` · under-2.5 streak ${form.under25_streak}` : ''}
          {` · ${form.pass ? 'pass' : 'fail'}`}
        </p>
        {form.sides.map((side) => (
          <p key={side.side} className="tabular-nums text-muted-foreground">
            {side.side}: n6={side.n6}, n12={side.n12}, {num(side.value6)} / {num(side.value12)}, ratio {num(side.ratio)}x
          </p>
        ))}
        <p className="text-muted-foreground">{form.reason}</p>
      </div>
      <div className="lg:col-span-2">
        <MatchStats date={date} div={pick.d} home={pick.h} away={pick.a} />
      </div>
    </div>
  );
}

function WhyDisclosure({ pick, date }: { pick: EnginePick; date: string }) {
  return (
    <details className="group rounded-lg border bg-muted/10">
      <summary className="flex min-h-11 cursor-pointer items-center rounded-lg px-3 text-xs font-medium text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring">
        Why this pick
      </summary>
      <div className="border-t px-3 pb-3">
        <DetailRow pick={pick} date={date} />
      </div>
    </details>
  );
}

export default async function DailyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { index, rounds } = readEngineBundles();
  const leagues = readLeagues();
  const fallback = defaultRoundDate(index, rounds);
  const requested = typeof params.round === 'string' ? params.round : null;
  const selected = rounds.find((round) => round.date === requested)
    ?? rounds.find((round) => round.date === fallback)
    ?? rounds.at(-1)
    ?? null;

  if (!selected) {
    return (
      <Card>
        <CardHeader><CardTitle>Daily</CardTitle></CardHeader>
        <CardContent>
          <EmptyState title="No frozen round yet" description="The engine has not frozen a round decision yet. Check back after the next scheduled run." />
        </CardContent>
      </Card>
    );
  }

  const { decision, ledger } = selected;
  const indexRound = index?.rounds.find((round) => round.date === selected.date);
  const state = indexRound?.state ?? ledger?.state ?? 'frozen';
  const kickoffs = decision.picks
    .map((pick) => pick.k)
    .filter((kickoff): kickoff is string => Boolean(kickoff))
    .sort();
  const earliestKickoff = kickoffs[0] ?? null;
  const expectedLandings = decision.picks.reduce((sum, pick) => sum + pick.pc, 0);
  const groups = TIER_ORDER
    .map((tier) => ({ tier, picks: decision.picks.filter((pick) => pick.tier === tier) }))
    .filter((group) => group.picks.length > 0)
    .sort((a, b) =>
      Math.max(...b.picks.map((pick) => pick.strength))
      - Math.max(...a.picks.map((pick) => pick.strength)),
    );
  const singlesByKey = new Map(
    (decision.singles ?? []).map((single) => [
      `${single.d}|${single.h}|${single.a}|${single.m}`,
      single,
    ]),
  );
  const options = rounds.map((round) => ({
    value: round.date,
    label: `${round.roundLabel}${round.decisionLabel === 'replayed' ? ' · Replayed' : ''}`,
  }));

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <CardContent className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold tracking-tight">{decision.round_label}</h2>
              <StateBadge state={state} />
              {decision.label === 'replayed' ? <Badge variant="warning">Replayed</Badge> : null}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-muted-foreground">
              <span><span className="tabular-nums font-medium text-foreground">{decision.picks.length}</span> picks</span>
              <span>Expected landings <span className="tabular-nums font-medium text-foreground">{expectedLandings.toFixed(2)}</span></span>
              <span className="tabular-nums">{decision.selection.candidates} candidates checked</span>
              <KickoffCountdown date={selected.date} time={earliestKickoff} />
            </div>
          </div>
          <QuerySelect param="round" value={selected.date} options={options} label="Round" />
        </CardContent>
      </Card>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">Picks</h3>
          <span className="text-xs text-muted-foreground">Grouped by tier</span>
        </div>

        <Card className="hidden gap-3 py-4 md:block">
          <CardContent className="px-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Match</TableHead>
                  <TableHead>Play</TableHead>
                  <TableHead>Chance</TableHead>
                  <TableHead className="text-right">Fair</TableHead>
                  <TableHead className="text-right">Est.</TableHead>
                  <TableHead className="text-right">Bet at</TableHead>
                  <TableHead className="text-right">Single</TableHead>
                  <TableHead>Tier</TableHead>
                  <TableHead>Result</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {groups.map((group) => (
                  <Fragment key={group.tier}>
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableCell colSpan={9} className="py-2">
                        <div className="flex items-center justify-between gap-2">
                          <TierChip tier={group.tier} />
                          <span className="text-xs text-muted-foreground">{group.picks.length} picks</span>
                        </div>
                      </TableCell>
                    </TableRow>
                    {group.picks.map((pick) => {
                      const result = pickResult(ledger, pick);
                      const match = `${pick.h} v ${pick.a}`;
                      return (
                        <Fragment key={`${pick.d}|${match}|${pick.m}`}>
                          <TableRow>
                            <TableCell className="align-top">
                              <span className="font-medium">{match}</span>
                              <span className="block text-xs tabular-nums text-muted-foreground">{leagueLabel(pick.d, leagues)} · {pick.k ?? '—'}</span>
                            </TableCell>
                            <TableCell className="max-w-[22rem] whitespace-normal align-top">{pick.plain}</TableCell>
                            <TableCell className="align-top"><ChanceBar value={pick.pc} indicatorClassName={TIER_BAR[pick.tier]} /></TableCell>
                            <TableCell className="tabular-nums text-right align-top">{odds(pick.fair)}</TableCell>
                            <TableCell className="tabular-nums text-right align-top">{odds(pick.est_price)}</TableCell>
                            <TableCell className="text-right align-top"><BetAtPrice minPrice={pick.min_price} /></TableCell>
                            <TableCell className="tabular-nums text-right align-top">{num(singlesByKey.get(`${pick.d}|${pick.h}|${pick.a}|${pick.m}`)?.stake)}</TableCell>
                            <TableCell className="align-top"><TierChip tier={pick.tier} /></TableCell>
                            <TableCell className="align-top">
                              <ResultBadge status={result?.st} />
                              <ScoreLine ht={result?.ht} ft={result?.ft} />
                            </TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell colSpan={9} className="p-2">
                              <WhyDisclosure pick={pick} date={selected.date} />
                            </TableCell>
                          </TableRow>
                        </Fragment>
                      );
                    })}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <div className="space-y-5 md:hidden">
          {groups.map((group) => (
            <section key={group.tier} className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <TierChip tier={group.tier} />
                <span className="text-xs text-muted-foreground">{group.picks.length} picks</span>
              </div>
              {group.picks.map((pick) => {
                const result = pickResult(ledger, pick);
                return (
                  <Card key={`${pick.d}|${pick.m}`} className="gap-3 py-3">
                    <CardContent className="space-y-3 px-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-medium leading-tight">{pick.h} v {pick.a}</p>
                          <p className="text-xs tabular-nums text-muted-foreground">{leagueLabel(pick.d, leagues)} · {pick.k ?? '—'}</p>
                        </div>
                        <div className="text-right">
                          <ResultBadge status={result?.st} />
                          <ScoreLine ht={result?.ht} ft={result?.ft} />
                        </div>
                      </div>
                      <p className="text-sm">{pick.plain}</p>
                      <div className="flex items-center justify-between gap-2">
                        <ChanceBar value={pick.pc} indicatorClassName={TIER_BAR[pick.tier]} />
                        <TierChip tier={pick.tier} />
                      </div>
                      <dl className="grid grid-cols-3 gap-2 border-t pt-2 text-xs">
                        <div><dt className="text-muted-foreground">Fair odds</dt><dd className="tabular-nums font-medium">{odds(pick.fair)}</dd></div>
                        <div className="text-right"><dt className="text-muted-foreground">Est. price</dt><dd className="tabular-nums font-medium">{odds(pick.est_price)}</dd></div>
                        <div><dt className="text-muted-foreground">Single stake</dt><dd className="tabular-nums font-medium">{num(singlesByKey.get(`${pick.d}|${pick.h}|${pick.a}|${pick.m}`)?.stake)}</dd></div>
                      </dl>
                      <BetAtPrice minPrice={pick.min_price} />
                      <WhyDisclosure pick={pick} date={selected.date} />
                    </CardContent>
                  </Card>
                );
              })}
            </section>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">Tickets</h3>
          <span className="text-xs text-muted-foreground">Bet slips</span>
        </div>
        <div className="grid gap-3 lg:grid-cols-3">
          {decision.tickets.map((ticket) => (
            <BetSlip key={ticket.type} ticket={ticket} outcome={ledger?.tickets[ticket.type]} />
          ))}
        </div>
      </section>
    </div>
  );
}
