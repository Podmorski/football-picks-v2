import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import MatchStats from '@/components/MatchStats';
import QuerySelect from '@/components/lean/QuerySelect';
import { ResultBadge, ScoreLine } from '@/components/lean/ResultBadge';
import { defaultRoundDate, pickResult, readEngineBundles, type EnginePick } from '@/lib/engine';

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
          <dt className="text-muted-foreground">Chance</dt><dd className="tabular">{pct(pick.pc)}</dd>
          <dt className="text-muted-foreground">Fair odds</dt><dd className="tabular">{odds(pick.fair)}</dd>
          <dt className="text-muted-foreground">Est. price</dt><dd className="tabular">{odds(pick.est_price)}</dd>
          <dt className="text-muted-foreground">Tier</dt><dd>{pick.tier}</dd>
          <dt className="text-muted-foreground">Strength</dt><dd className="tabular">{num(pick.strength, 4)}</dd>
          <dt className="text-muted-foreground">League usual</dt><dd className="tabular">{pct(pick.lr)}</dd>
          <dt className="text-muted-foreground">Lift</dt><dd className="tabular">{num(pick.lift)}x</dd>
          <dt className="text-muted-foreground">Stand-out</dt><dd>{checks.stand_out?.pass ? 'Pass' : 'Fail'}</dd>
          <dt className="text-muted-foreground">Home record</dt><dd className="tabular">{pct(pick.hr)} · n={pick.hn ?? '—'}</dd>
          <dt className="text-muted-foreground">Away record</dt><dd className="tabular">{pct(pick.ar)} · n={pick.an ?? '—'}</dd>
          <dt className="text-muted-foreground">Team estimate</dt><dd className="tabular">{pct(pick.te)} (dev {num(pick.dev_team, 3)})</dd>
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
          <p key={side.side} className="tabular text-muted-foreground">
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

export default async function DailyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { index, rounds } = readEngineBundles();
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
        <CardContent><p className="text-sm text-muted-foreground">No engine round has been frozen yet.</p></CardContent>
      </Card>
    );
  }

  const { decision, ledger } = selected;
  const options = rounds.map((round) => ({
    value: round.date,
    label: `${round.roundLabel}${round.decisionLabel === 'replayed' ? ' · Replayed' : ''}`,
  }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold">{decision.round_label}</h2>
            {decision.label === 'replayed' ? <Badge variant="warning">Replayed</Badge> : null}
          </div>
          <p className="text-sm text-muted-foreground">
            {decision.picks.length} picks · {selected.ledger?.state ?? 'unknown'} · {decision.selection.candidates} candidates checked
          </p>
        </div>
        <QuerySelect param="round" value={selected.date} options={options} label="Round" />
      </div>

      <Card className="gap-3 py-4">
        <CardHeader className="px-4"><CardTitle className="text-base">Picks</CardTitle></CardHeader>
        <CardContent className="px-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Match</TableHead>
                <TableHead>Play</TableHead>
                <TableHead className="text-right">Chance</TableHead>
                <TableHead className="text-right">Fair</TableHead>
                <TableHead className="text-right">Est.</TableHead>
                <TableHead>Tier</TableHead>
                <TableHead>Result</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {decision.picks.map((pick) => {
                const result = pickResult(ledger, pick);
                const match = `${pick.h} v ${pick.a}`;
                return [
                  <TableRow key={`${pick.d}|${match}|${pick.m}`}>
                    <TableCell className="align-top">
                      <span className="font-medium">{match}</span>
                      <span className="block text-xs text-muted-foreground">{pick.d} · {pick.k ?? '—'}</span>
                    </TableCell>
                    <TableCell className="max-w-[22rem] whitespace-normal align-top">{pick.plain}</TableCell>
                    <TableCell className="tabular text-right align-top">{pct(pick.pc)}</TableCell>
                    <TableCell className="tabular text-right align-top">{odds(pick.fair)}</TableCell>
                    <TableCell className="tabular text-right align-top">{odds(pick.est_price)}</TableCell>
                    <TableCell className="align-top"><Badge variant="outline">{pick.tier}</Badge></TableCell>
                    <TableCell className="align-top">
                      <ResultBadge status={result?.st} />
                      <ScoreLine ht={result?.ht} ft={result?.ft} />
                    </TableCell>
                  </TableRow>,
                  <TableRow key={`${pick.d}|${match}|${pick.m}|why`}>
                    <TableCell colSpan={7} className="p-0">
                      <details className="px-2 py-2">
                        <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Why this pick</summary>
                        <DetailRow pick={pick} date={selected.date} />
                      </details>
                    </TableCell>
                  </TableRow>,
                ];
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <section className="space-y-2">
        <h3 className="text-base font-semibold">Tickets</h3>
        <div className="grid gap-3 lg:grid-cols-3">
          {decision.tickets.map((ticket) => {
            const outcome = ledger?.tickets[ticket.type];
            return (
              <Card key={ticket.type} className="gap-3 py-4">
                <CardHeader className="px-4">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-base">{ticket.type}</CardTitle>
                    <ResultBadge status={outcome?.status ?? ticket.status} />
                  </div>
                </CardHeader>
                <CardContent className="space-y-2 px-4 text-sm">
                  {ticket.status === 'available' ? (
                    <>
                      <ul className="space-y-1 text-xs text-muted-foreground">
                        {(ticket.legs ?? []).map((leg) => (
                          <li key={`${leg.d}|${leg.m}`}>{leg.h} v {leg.a} — {leg.plain}</li>
                        ))}
                      </ul>
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                        <dt className="text-muted-foreground">Combined chance</dt><dd className="tabular">{pct(ticket.combined_chance)}</dd>
                        <dt className="text-muted-foreground">Est. odds</dt><dd className="tabular">{odds(ticket.est_odds)}</dd>
                        <dt className="text-muted-foreground">Stake</dt><dd className="tabular">{num(ticket.stake)}</dd>
                        <dt className="text-muted-foreground">Return</dt><dd className="tabular">{num(outcome?.return)}</dd>
                      </dl>
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground">{ticket.reason}</p>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>
    </div>
  );
}
