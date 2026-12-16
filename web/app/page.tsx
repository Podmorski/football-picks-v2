import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import BetSlip from '@/components/lean/BetSlip';
import EmptyState from '@/components/lean/EmptyState';
import KickoffCountdown from '@/components/lean/KickoffCountdown';
import MobilePickCard from '@/components/lean/MobilePickCard';
import PickRow from '@/components/lean/PickRow';
import QuerySelect from '@/components/lean/QuerySelect';
import StateBadge from '@/components/lean/StateBadge';
import { defaultRoundDate, leagueLabel, pickResult, readEngineBundles, readLeagues } from '@/lib/engine';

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
        <CardHeader><CardTitle>Today</CardTitle></CardHeader>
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
              <KickoffCountdown date={selected.date} time={earliestKickoff} />
            </div>
          </div>
          <QuerySelect param="round" value={selected.date} options={options} label="Round" />
        </CardContent>
      </Card>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">Tickets</h3>
          <span className="text-xs text-muted-foreground">Play these</span>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {decision.tickets.map((ticket) => (
            <BetSlip key={ticket.type} ticket={ticket} outcome={ledger?.tickets[ticket.type]} />
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">{decision.focus ? 'Focus 20 — best bets' : 'Picks'}</h3>
          <span className="text-xs text-muted-foreground">
            {decision.focus
              ? decision.picks.length + ' of ' + decision.focus.ranked.rows.length + ' qualifying · fair odds 1.80–2.90 · bet only at the take-at price or better'
              : 'Bet only at the take-at price or better'}
          </span>
        </div>

        {decision.focus ? (
          <Card className="gap-3 py-4">
            <CardHeader className="px-4"><CardTitle className="text-sm">Bet types in form</CardTitle></CardHeader>
            <CardContent className="grid gap-2 px-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
              {decision.focus.types.slice(0, 8).map((type) => (
                <div key={type.m}>
                  <span className="font-medium">{type.plain}</span>
                  <span className="text-muted-foreground"> · {type.diff >= 0 ? '+' : ''}{(type.diff * 100).toFixed(1)} pp vs model · n={type.n}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        ) : null}

        <Card className="hidden gap-3 py-4 md:block">
          <CardContent className="px-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Match</TableHead>
                  <TableHead>Bet</TableHead>
                  <TableHead className="text-right">Take at</TableHead>
                  <TableHead>Result</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {decision.picks.map((pick) => (
                  <PickRow
                    key={`${pick.d}|${pick.h}|${pick.a}|${pick.m}`}
                    pick={pick}
                    date={selected.date}
                    leagueText={leagueLabel(pick.d, leagues)}
                    result={pickResult(ledger, pick)}
                  />
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <div className="space-y-5 md:hidden">
          {decision.picks.map((pick) => (
            <MobilePickCard
              key={`${pick.d}|${pick.h}|${pick.a}|${pick.m}`}
              pick={pick}
              date={selected.date}
              leagueText={leagueLabel(pick.d, leagues)}
              result={pickResult(ledger, pick)}
            />
          ))}
        </div>
      </section>
    </div>
  );
}
