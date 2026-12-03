import Link from 'next/link';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import ChanceBar from '@/components/lean/ChanceBar';
import EmptyState from '@/components/lean/EmptyState';
import QuerySelect from '@/components/lean/QuerySelect';
import { ResultBadge, ScoreLine } from '@/components/lean/ResultBadge';
import { defaultRoundDate, leagueLabel, readEngineBundles, readLeagues, readMarkets, readRoundRows } from '@/lib/engine';

const LIMITS = [100, 250, 500] as const;
const GRID = 'md:grid-cols-[minmax(13rem,1.3fr)_minmax(16rem,1.5fr)_10rem_7rem_8rem_10rem]';

function pct(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : `${(value * 100).toFixed(1)}%`;
}

function odds(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : value.toFixed(2);
}

function parseLimit(raw: string | undefined): number {
  const parsed = Number(raw);
  return LIMITS.includes(parsed as (typeof LIMITS)[number]) ? parsed : 100;
}

function nextLimitAfter(limit: number): number | null {
  return LIMITS.find((value) => value > limit) ?? null;
}

function limitHref(
  params: Record<string, string | string[] | undefined>,
  limit: number,
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key !== 'limit' && typeof value === 'string' && value) query.set(key, value);
  }
  query.set('limit', String(limit));
  return `/markets?${query.toString()}`;
}

export default async function MarketsPage({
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
        <CardHeader><CardTitle>Markets</CardTitle></CardHeader>
        <CardContent>
          <EmptyState title="No frozen round yet" description="The engine has not frozen a round decision yet, so there are no production markets to inspect." />
        </CardContent>
      </Card>
    );
  }

  const markets = readMarkets();
  const leagues = readLeagues();
  const leagueByCode = new Map(leagues.map((league) => [league.code, league]));
  const marketById = new Map(markets.map((market) => [market.id, market]));
  const rows = readRoundRows(selected.date) ?? [];
  const league = typeof params.league === 'string' ? params.league : 'all';
  const group = typeof params.group === 'string' ? params.group : 'all';
  const market = typeof params.market === 'string' ? params.market : 'all';
  const min = typeof params.min === 'string' && ['any', '1.25', '1.50', '2.00'].includes(params.min)
    ? params.min
    : '1.25';
  const limit = parseLimit(typeof params.limit === 'string' ? params.limit : undefined);

  const codesInRound = new Set(rows.map((row) => row.d));
  const leagueOptions = [
    { value: 'all', label: 'All leagues' },
    ...leagues.filter((league) => !league.stats_only).map((league) => ({
      value: league.code,
      label: `${leagueLabel(league.code, leagues)}${codesInRound.has(league.code) ? '' : ' — no matches'}`,
      disabled: !codesInRound.has(league.code),
    })),
    ...leagues.filter((league) => league.stats_only).map((league) => ({
      value: league.code,
      label: `${leagueLabel(league.code, leagues)}${codesInRound.has(league.code) ? '' : ' — no matches'}`,
      disabled: !codesInRound.has(league.code),
      group: 'Statistics only (no odds anchor)',
    })),
  ];
  const groupOptions = [
    { value: 'all', label: 'All bet groups' },
    ...[...new Set(markets.map((item) => item.group))].sort().map((name) => ({ value: name, label: name })),
  ];
  const marketOptions = [
    { value: 'all', label: 'All markets' },
    ...markets
      .filter((item) => group === 'all' || item.group === group)
      .map((item) => ({ value: item.id, label: item.plain })),
  ];

  const minimum = min === 'any' ? null : Number(min);
  const filtered = rows
    .filter((row) => {
      const meta = marketById.get(row.m);
      if (!meta || row.pc === null || row.pc === undefined || row.pc <= 0) return false;
      if (league !== 'all' && row.d !== league) return false;
      if (group !== 'all' && meta.group !== group) return false;
      if (market !== 'all' && row.m !== market) return false;
      if (minimum !== null && 1 / row.pc < minimum) return false;
      return true;
    })
    .sort((a, b) => (b.pc ?? 0) - (a.pc ?? 0) || a.d.localeCompare(b.d) || a.h.localeCompare(b.h) || a.m.localeCompare(b.m));

  const visible = filtered.slice(0, limit);
  const nextLimit = nextLimitAfter(limit);
  const showMoreHref = nextLimit ? limitHref(params, nextLimit) : null;
  const roundOptions = rounds.map((round) => ({
    value: round.date,
    label: `${round.roundLabel}${round.decisionLabel === 'replayed' ? ' · Replayed' : ''}`,
  }));

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold tracking-tight">Markets</h2>
        <p className="text-sm text-muted-foreground">{selected.roundLabel} · {filtered.length} markets match the filters</p>
      </div>

      <Card className="gap-3 py-4">
        <CardContent className="grid gap-3 px-4 sm:grid-cols-2 xl:grid-cols-5">
          <QuerySelect param="round" value={selected.date} options={roundOptions} label="Round" />
          <QuerySelect param="league" value={league} options={leagueOptions} label="League" />
          <QuerySelect param="group" value={group} options={groupOptions} label="Bet group" resetParams={['market']} />
          <QuerySelect param="market" value={market} options={marketOptions} label="Exact market" />
          <QuerySelect
            param="min"
            value={min}
            options={[
              { value: 'any', label: 'Any fair odds' },
              { value: '1.25', label: '1.25 fair odds' },
              { value: '1.50', label: '1.50 fair odds' },
              { value: '2.00', label: '2.00 fair odds' },
            ]}
            label="Min fair odds"
          />
        </CardContent>
      </Card>

      <Card className="gap-3 py-4">
        <CardContent className="space-y-3 px-2">
          {filtered.length === 0 ? (
            <EmptyState title="No markets match" description="Loosen the league, bet group, exact market or minimum fair-odds filter." />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 px-2">
                <p className="tabular-nums text-sm text-muted-foreground">Showing {visible.length} of {filtered.length}</p>
                {showMoreHref ? (
                  <Link
                    href={showMoreHref}
                    className="inline-flex min-h-11 items-center rounded-md border border-border px-3 text-sm font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9"
                  >
                    Show more ({nextLimit})
                  </Link>
                ) : null}
              </div>

              <div className={`hidden items-center gap-3 border-b px-2 py-2 text-xs font-medium text-muted-foreground md:grid ${GRID}`}>
                <span>Match</span>
                <span>Market</span>
                <span>Chance</span>
                <span className="text-right">Fair odds</span>
                <span className="text-right">League usual</span>
                <span>Result</span>
              </div>

              <div className="space-y-2 md:space-y-0">
                {visible.map((row) => {
                  const meta = marketById.get(row.m);
                  return (
                    <div
                      key={`${row.d}|${row.h}|${row.a}|${row.m}`}
                      className={`grid gap-1.5 rounded-lg border bg-card p-3 text-sm md:items-center md:gap-3 md:rounded-none md:border-0 md:border-b md:bg-transparent md:px-2 md:py-2.5 ${GRID}`}
                    >
                      <div className="min-w-0">
                        <p className="font-medium leading-tight">{row.h} v {row.a}</p>
                        <p className="text-xs tabular-nums text-muted-foreground">{leagueLabel(row.d, leagues)} · {row.k ?? '—'}</p>
                        {leagueByCode.get(row.d)?.stats_only ? (
                          <Badge variant="outline" className="mt-1">stats only</Badge>
                        ) : null}
                      </div>
                      <div className="min-w-0 text-sm">{meta?.plain ?? row.m}</div>
                      <div>
                        <span className="mb-0.5 block text-xs text-muted-foreground md:hidden">Chance</span>
                        <ChanceBar value={row.pc ?? 0} />
                      </div>
                      <div className="md:text-right">
                        <span className="mr-1 text-xs text-muted-foreground md:hidden">Fair</span>
                        <span className="tabular-nums">{odds(row.pc ? 1 / row.pc : null)}</span>
                      </div>
                      <div className="md:text-right">
                        <span className="mr-1 text-xs text-muted-foreground md:hidden">League usual</span>
                        <span className="tabular-nums">{pct(row.lr)}</span>
                      </div>
                      <div>
                        <ResultBadge status={row.st} />
                        <ScoreLine ht={row.ht} ft={row.ft} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
