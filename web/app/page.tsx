import { Asterisk } from 'lucide-react';
import Link from 'next/link';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import BetSlip from '@/components/lean/BetSlip';
import EmptyState from '@/components/lean/EmptyState';
import KickoffCountdown from '@/components/lean/KickoffCountdown';
import MobilePickCard from '@/components/lean/MobilePickCard';
import PickRow from '@/components/lean/PickRow';
import QuerySelect from '@/components/lean/QuerySelect';
import { ResultBadge } from '@/components/lean/ResultBadge';
import RoundRing from '@/components/lean/RoundRing';
import StateBadge from '@/components/lean/StateBadge';
import { defaultRoundDate, leagueLabel, pickResult, readEngineBundles, readLeagues } from '@/lib/engine';
import type { DisplayPick, EnginePick } from '@/lib/engine';

function displayPick(pick: EnginePick): DisplayPick {
  const { d, h, a, k, plain, tier, pc, fair, est_price, lr, lift, hr, hn, ar, an,
    te, dev_team, strength, min_price, summary } = pick;
  const { ratio, available, under25_streak, pass, reason } = pick.form;
  const sides = pick.form.sides.map(({ side, n6, n12, value6, value12, ratio }) =>
    ({ side, n6, n12, value6, value12, ratio }));
  const focus = pick.focus ? {
    type_n: pick.focus.type_n,
    type_diff: pick.focus.type_diff,
    league_n: pick.focus.league_n,
    league_diff: pick.focus.league_diff,
  } : undefined;
  const standOut = pick.checks.stand_out;
  return {
    d, h, a, k, plain, tier, pc, fair, est_price, lr, lift, hr, hn, ar, an,
    te, dev_team, strength, min_price, summary, focus,
    form: { sides, ratio, available, under25_streak, pass, reason },
    checks: { stand_out: standOut && { pass: standOut.pass } },
  };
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
        <CardHeader><CardTitle>Today</CardTitle></CardHeader>
        <CardContent>
          <EmptyState title="No frozen round yet" description="The engine has not frozen a round decision yet. Check back after the next scheduled run." />
        </CardContent>
      </Card>
    );
  }

  const { decision, ledger } = selected;
  const fairOdds = decision.focus
    ? decision.focus.fair_min.toFixed(2) + '–' + decision.focus.fair_max.toFixed(2)
    : '1.80–2.90';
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

  const counts = { landed: 0, lost: 0, void: 0, pending: 0 };
  let expected = 0;
  let settledExpected = 0;
  const groups = new Map<string | null, typeof decision.picks>();
  for (const pick of decision.picks) {
    const status = pickResult(ledger, pick)?.st;
    const outcome = status === 'landed' || status === 'lost' || status === 'void' ? status : 'pending';
    counts[outcome] += 1;
    expected += pick.pc;
    if (outcome === 'landed' || outcome === 'lost') settledExpected += pick.pc;
    const group = groups.get(pick.k) ?? [];
    group.push(pick);
    groups.set(pick.k, group);
  }
  const kickoffGroups = [...groups.entries()].sort(([a], [b]) =>
    a === null ? (b === null ? 0 : 1) : b === null ? -1 : a.localeCompare(b),
  ).map(([kickoff, picks]) => [kickoff, picks.map((pick) => {
    const result = pickResult(ledger, pick);
    return {
      key: [pick.d, pick.h, pick.a, pick.m].join('|'),
      pick: displayPick(pick),
      leagueText: leagueLabel(pick.d, leagues),
      result: result && { st: result.st, ht: result.ht, ft: result.ft },
    };
  })] as const);
  const settled = counts.landed + counts.lost;
  const allSettled = decision.picks.length > 0 && counts.pending === 0;
  const bankroll = ledger ? (ledger.terminal ? ledger.bankroll_after : ledger.bankroll_before) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">Focus 20 — best bets, fair odds {fairOdds}</p>
        <QuerySelect param="round" value={selected.date} options={options} label="Round" />
      </div>
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
        <Card className="relative overflow-hidden bg-forest text-white dark:bg-[#0D2A1C]">
          <CardContent className="relative z-10 space-y-3 p-5 pb-20">
            <span className="inline-flex rounded-full bg-lime px-3 py-1 text-xs font-semibold text-forest">
              {decision.focus ? 'Focus 20' : 'Picks'}
            </span>
            <h2 className="text-xl font-bold">{decision.round_label}</h2>
            <div className="flex flex-wrap items-center gap-2">
              <StateBadge state={state} />
              {decision.label === 'replayed' ? <Badge variant="warning">Replayed</Badge> : null}
            </div>
            <div className="text-white/80">
              <KickoffCountdown date={selected.date} time={earliestKickoff} />
            </div>
          </CardContent>
          <Asterisk className="pointer-events-none absolute -bottom-6 -right-6 h-20 w-20 text-lime opacity-90" aria-hidden />
        </Card>
        <Card>
          <CardContent className="flex h-full items-center justify-between gap-2 p-5">
            <div className="min-w-0 space-y-2">
              <p className="text-sm text-muted-foreground">Picks</p>
              <p className="text-2xl font-bold tabular-nums">
                {allSettled ? counts.landed + ' / ' + decision.picks.length + ' landed'
                  : settled ? counts.landed + ' / ' + settled + ' landed' : decision.picks.length + ' picks'}
              </p>
              {allSettled ? (
                <p className={counts.landed >= expected ? 'text-xs text-success' : 'text-xs text-warning'}>
                  expected {expected.toFixed(1)}{counts.void > 0 ? ' · ' + counts.void + ' void' : ''}
                </p>
              ) : settled ? (
                <p className="text-xs text-muted-foreground">{counts.pending} pending · expected ~{settledExpected.toFixed(1)} so far</p>
              ) : (
                <p className="text-xs text-muted-foreground">expect ~{expected.toFixed(1)} to land</p>
              )}
            </div>
            <RoundRing {...counts} />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-3 p-5">
            <p className="text-sm text-muted-foreground">Tickets</p>
            {decision.tickets.map((ticket) => {
              const outcome = ledger?.tickets[ticket.type];
              const status = outcome?.status ?? (ticket.status === 'available' ? 'pending' : 'not placed');
              return (
                <div key={ticket.type} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-medium">{ticket.type}</span>
                  <div className="flex items-center gap-2">
                    {status === 'not placed' ? <Badge variant="outline">Not placed</Badge> : <ResultBadge status={status} />}
                    {status === 'landed' ? <span className="tabular-nums text-success">{outcome?.return?.toFixed(2) ?? '—'}</span> : null}
                    {status === 'lost' && outcome ? <span className="tabular-nums text-destructive">−{outcome.stake.toFixed(2)}</span> : null}
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-2 p-5">
            <p className="text-sm text-muted-foreground">Bank</p>
            <p className="text-3xl font-bold tabular-nums">{bankroll?.toFixed(2) ?? '—'}</p>
            <p className={ledger?.net == null ? 'text-xs text-muted-foreground' : ledger.net >= 0 ? 'text-xs text-success' : 'text-xs text-destructive'}>
              Round net {ledger?.net == null ? '—' : (ledger.net > 0 ? '+' : '') + ledger.net.toFixed(2)}
            </p>
            <Link href="/tickets" className="text-xs font-semibold underline underline-offset-4">Bank page →</Link>
          </CardContent>
        </Card>
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold">Tickets</h3>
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
          <h3 className="text-lg font-bold">{decision.focus ? 'Focus 20 — best bets' : 'Picks'}</h3>
          <span className="text-xs text-muted-foreground">
            {decision.focus
              ? decision.picks.length + ' of ' + decision.focus.ranked.rows.length + ' qualifying · fair odds ' + fairOdds + ' · bet only at the take-at price or better'
              : 'Bet only at the take-at price or better'}
          </span>
        </div>

        {kickoffGroups.map(([kickoff, picks]) => (
          <section key={kickoff ?? 'tbc'} className="space-y-2">
            <h4 className="text-sm font-semibold">
              {kickoff ?? 'Time TBC'} <span className="text-muted-foreground">· {picks.length} {picks.length === 1 ? 'bet' : 'bets'}</span>
            </h4>
            <Card className="gap-3 py-4">
              <CardContent className="hidden px-2 md:block">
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
                    {picks.map(({ key, pick, leagueText, result }) => (
                      <PickRow
                        key={key}
                        pick={pick}
                        date={selected.date}
                        leagueText={leagueText}
                        result={result}
                      />
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
              <CardContent className="space-y-5 px-4 md:hidden">
                {picks.map(({ key, pick, leagueText, result }) => (
                  <MobilePickCard
                    key={key}
                    pick={pick}
                    date={selected.date}
                    leagueText={leagueText}
                    result={result}
                  />
                ))}
              </CardContent>
            </Card>
          </section>
        ))}
      </section>
    </div>
  );
}
