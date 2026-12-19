import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import ChanceBar from '@/components/lean/ChanceBar';
import EmptyState from '@/components/lean/EmptyState';
import QuerySelect from '@/components/lean/QuerySelect';
import { ResultBadge, ScoreLine } from '@/components/lean/ResultBadge';
import { defaultRoundDate, leagueLabel, readEngineBundles, readFocusRanked, readLeagues, readMarkets, readRoundResults } from '@/lib/engine';

const MAX_VISIBLE = 20;
const GRID = 'md:grid-cols-[minmax(13rem,1.3fr)_minmax(16rem,1.5fr)_10rem_7rem_8rem_8rem_10rem]';

function pct(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : (value * 100).toFixed(1) + '%';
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
        <CardHeader><CardTitle className="text-lg font-bold">Markets</CardTitle></CardHeader>
        <CardContent>
          <EmptyState title="No frozen round yet" description="The engine has not frozen a round decision yet, so there are no production markets to inspect." />
        </CardContent>
      </Card>
    );
  }

  const markets = readMarkets();
  const leagues = readLeagues();
  const marketById = new Map(markets.map((market) => [market.id, market]));
  const roundRows = readRoundResults(selected.date) ?? [];
  const roundByKey = new Map(roundRows.map((row) => [[row.d, row.h, row.a, row.m].join('|'), row]));
  const rows = readFocusRanked(selected.decision).map((row) => ({
    ...row,
    result: roundByKey.get([row.d, row.h, row.a, row.m].join('|')),
  }));
  const typeById = new Map((selected.decision.focus?.types ?? []).map((type) => [type.m, type]));
  const league = typeof params.league === 'string' ? params.league : 'all';
  const group = typeof params.group === 'string' ? params.group : 'all';
  const market = typeof params.market === 'string' ? params.market : 'all';

  const codesInRound = new Set(rows.map((row) => row.d));
  const leagueOptions = [
    { value: 'all', label: 'All leagues' },
    ...leagues.map((league) => ({
      value: league.code,
      label: leagueLabel(league.code, leagues) + (codesInRound.has(league.code) ? '' : ' — no matches'),
      disabled: !codesInRound.has(league.code),
    })),
  ];
  const groupOptions = [
    { value: 'all', label: 'All bet groups' },
    ...[...new Set(markets.map((item) => item.group))].sort().map((name) => ({ value: name, label: name })),
  ];
  const marketOptions = [
    { value: 'all', label: 'All markets' },
    ...markets.filter((item) => group === 'all' || item.group === group)
      .map((item) => ({ value: item.id, label: item.plain })),
  ];
  const filtered = rows.filter((row) => {
    const meta = marketById.get(row.m);
    if (league !== 'all' && row.d !== league) return false;
    if (group !== 'all' && meta?.group !== group) return false;
    if (market !== 'all' && row.m !== market) return false;
    return true;
  });
  const seenFixtures = new Set<string>();
  const uniqueFixtures = filtered.filter((row) => {
    const fixture = [row.d, row.h, row.a].join('|');
    if (seenFixtures.has(fixture)) return false;
    seenFixtures.add(fixture);
    return true;
  });
  const visible = uniqueFixtures.slice(0, MAX_VISIBLE);
  const roundOptions = rounds.map((round) => ({
    value: round.date,
    label: round.roundLabel + (round.decisionLabel === 'replayed' ? ' · Replayed' : ''),
  }));

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-lg font-bold tracking-tight">Markets</h2>
        <p className="text-sm text-muted-foreground">{selected.roundLabel}</p>
      </div>

      <Card className="gap-3 py-4">
        <CardContent className="grid gap-3 px-4 sm:grid-cols-2 xl:grid-cols-4">
          <QuerySelect param="round" value={selected.date} options={roundOptions} label="Round" />
          <QuerySelect param="league" value={league} options={leagueOptions} label="League" />
          <QuerySelect param="group" value={group} options={groupOptions} label="Bet group" resetParams={['market']} />
          <QuerySelect param="market" value={market} options={marketOptions} label="Exact market" />
        </CardContent>
      </Card>

      <Card className="gap-3 py-4">
        <CardContent className="space-y-3 px-2">
          {!selected.decision.focus ? (
            <EmptyState title="No ranked list" description="The ranked list starts with the 19 Dec round. Pick a newer round." />
          ) : filtered.length === 0 ? (
            <EmptyState title="No qualifying bets" description="No bet in this selection passed the checks." />
          ) : (
            <>
              <p className="px-2 tabular-nums text-sm text-muted-foreground">Best {visible.length} of {filtered.length} qualifying</p>
              <div className={'hidden items-center gap-3 border-b px-2 py-2 text-xs font-medium text-muted-foreground md:grid ' + GRID}>
                <span>Match</span>
                <span>Market</span>
                <span>Chance</span>
                <span className="text-right">Take at</span>
                <span className="text-right">Type record</span>
                <span className="text-right">League usual</span>
                <span>Result</span>
              </div>
              <div className="space-y-2 md:space-y-0">
                {visible.map((row) => {
                  const meta = marketById.get(row.m);
                  const type = typeById.get(row.m);
                  return (
                    <div
                      key={[row.d, row.h, row.a, row.m].join('|')}
                      className={'grid gap-1.5 rounded-xl border bg-card p-3 text-sm md:items-center md:gap-3 md:rounded-none md:border-0 md:border-b md:bg-transparent md:px-2 md:py-2.5 ' + GRID}
                    >
                      <div className="min-w-0">
                        <p className="font-medium leading-tight">{row.h} v {row.a}</p>
                        <p className="text-xs tabular-nums text-muted-foreground">{leagueLabel(row.d, leagues)} · {row.result?.k ?? '—'}</p>
                      </div>
                      <div className="min-w-0 text-sm">{meta?.plain ?? type?.plain ?? row.m}</div>
                      <div>
                        <span className="mb-0.5 block text-xs text-muted-foreground md:hidden">Chance</span>
                        <ChanceBar value={row.p} />
                      </div>
                      <div className="md:text-right">
                        <span className="mr-1 text-xs text-muted-foreground md:hidden">Take at</span>
                        <span className="tabular-nums">{row.p > 0 ? (1 / row.p).toFixed(2) : '—'}</span>
                      </div>
                      <div className="md:text-right">
                        <span className="mr-1 text-xs text-muted-foreground md:hidden">Type record</span>
                        <span className="tabular-nums">{type ? (type.diff >= 0 ? '+' : '') + (type.diff * 100).toFixed(1) + ' pp' : '—'}</span>
                      </div>
                      <div className="md:text-right">
                        <span className="mr-1 text-xs text-muted-foreground md:hidden">League usual</span>
                        <span className="tabular-nums">{pct(row.result?.lr)}</span>
                      </div>
                      <div>
                        <ResultBadge status={row.result?.st} />
                        <ScoreLine ht={row.result?.ht} ft={row.result?.ft} />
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
