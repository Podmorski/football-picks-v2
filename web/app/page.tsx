import { Fragment } from 'react';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import BetSlip from '@/components/lean/BetSlip';
import EmptyState from '@/components/lean/EmptyState';
import KickoffCountdown from '@/components/lean/KickoffCountdown';
import MobilePickCard from '@/components/lean/MobilePickCard';
import PickRow from '@/components/lean/PickRow';
import QuerySelect from '@/components/lean/QuerySelect';
import StateBadge from '@/components/lean/StateBadge';
import TierChip from '@/components/lean/TierChip';
import { defaultRoundDate, leagueLabel, pickResult, readEngineBundles, readLeagues } from '@/lib/engine';

const TIER_ORDER = ['Solid', 'Value', 'Upside'];
const TYPICAL_BOOK_TOOLTIP = 'Fair price minus a typical 7% margin. If the bookmaker only pays this, the bet loses value over time.';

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
  const showTierGroups = groups.length > 1;
  const flatPicks = decision.picks;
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
                  <TableHead className="text-right" title={TYPICAL_BOOK_TOOLTIP}>Typical book</TableHead>
                  <TableHead className="text-right">Bet at</TableHead>
                  <TableHead className="text-right">Single</TableHead>
                  <TableHead>Tier</TableHead>
                  <TableHead>Result</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {showTierGroups
                  ? groups.map((group) => (
                      <Fragment key={group.tier}>
                        <TableRow className="bg-muted/40 hover:bg-muted/40">
                          <TableCell colSpan={9} className="py-2">
                            <div className="flex items-center justify-between gap-2">
                              <TierChip tier={group.tier} />
                              <span className="text-xs text-muted-foreground">{group.picks.length} picks</span>
                            </div>
                          </TableCell>
                        </TableRow>
                        {group.picks.map((pick) => (
                          <PickRow
                            key={`${pick.d}|${pick.h}|${pick.a}|${pick.m}`}
                            pick={pick}
                            date={selected.date}
                            leagueText={leagueLabel(pick.d, leagues)}
                            stake={singlesByKey.get(`${pick.d}|${pick.h}|${pick.a}|${pick.m}`)?.stake}
                            result={pickResult(ledger, pick)}
                          />
                        ))}
                      </Fragment>
                    ))
                  : flatPicks.map((pick) => (
                      <PickRow
                        key={`${pick.d}|${pick.h}|${pick.a}|${pick.m}`}
                        pick={pick}
                        date={selected.date}
                        leagueText={leagueLabel(pick.d, leagues)}
                        stake={singlesByKey.get(`${pick.d}|${pick.h}|${pick.a}|${pick.m}`)?.stake}
                        result={pickResult(ledger, pick)}
                      />
                    ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <div className="space-y-5 md:hidden">
          {showTierGroups
            ? groups.map((group) => (
                <section key={group.tier} className="space-y-2">
                  <div className="flex items-center justify-between px-1">
                    <TierChip tier={group.tier} />
                    <span className="text-xs text-muted-foreground">{group.picks.length} picks</span>
                  </div>
                  {group.picks.map((pick) => (
                    <MobilePickCard
                      key={`${pick.d}|${pick.h}|${pick.a}|${pick.m}`}
                      pick={pick}
                      date={selected.date}
                      leagueText={leagueLabel(pick.d, leagues)}
                      stake={singlesByKey.get(`${pick.d}|${pick.h}|${pick.a}|${pick.m}`)?.stake}
                      result={pickResult(ledger, pick)}
                    />
                  ))}
                </section>
              ))
            : flatPicks.map((pick) => (
                <MobilePickCard
                  key={`${pick.d}|${pick.h}|${pick.a}|${pick.m}`}
                  pick={pick}
                  date={selected.date}
                  leagueText={leagueLabel(pick.d, leagues)}
                  stake={singlesByKey.get(`${pick.d}|${pick.h}|${pick.a}|${pick.m}`)?.stake}
                  result={pickResult(ledger, pick)}
                />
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
