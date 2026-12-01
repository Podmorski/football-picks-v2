'use client';

import { useEffect, useMemo, useState } from 'react';

import MatchStats from '@/components/MatchStats';
import MarketsTable from '@/components/v3/MarketsTable';
import { V3Metric, pct, signedPct } from '@/components/v3/RecommendationCard';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { selectGroupRows, selectMarketRows, type OddsCandidate } from '@/lib/dailyBest';
import { actualOdds, loadV3Markets, loadV3Prices, loadV3Round, startedFixtures, v3Snapshot, type V3RoundData } from '@/lib/v3/data';
import { buildOutcomeIndex, displayResultFor, type DisplayResult } from '@/lib/v3/results';
import { useRoundNav } from '@/components/dashboard/roundNav';
import { qualifies, marketEmptyMessage, priceStateMessage, rowHistoryReason } from '@/lib/v3/markets';
import { useRoundParam, useV3Param } from '@/lib/v3/useParam';
import type { V3LeagueOption, V3RoundOption } from '@/lib/v3/rounds';
import type { MarketMeta, RankRow, V3PricesFile, V3PriceSnapshot } from '@/lib/types';

type LoadState<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T };
type ExplorerRow = OddsCandidate & RankRow & { pc: number; odds: number | null };
const CONTROL = 'min-h-11 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground';
const GROUPS = ['Result & double chance', 'HT/FT', 'Goals', 'BTTS', 'Half-time', 'Team goals', 'Combos', 'Correct score'];
const HISTORICAL_NOTE = 'Historical evidence; not calibrated chances. Model probability remains the calibrated estimate.';

function InspectionCard({
  date,
  row,
  meta,
  leagueName,
  started,
  htMissing,
  result,
}: {
  date: string;
  row: ExplorerRow;
  meta?: MarketMeta;
  leagueName: string;
  started: boolean;
  htMissing: boolean;
  result: DisplayResult | null;
}) {
  const fair = 1 / Math.max(row.pc, 0.0001);
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="gap-2 px-4 pb-0 pt-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs text-muted-foreground">{leagueName}{row.k ? ` · ${row.k}` : ''}</p>
            <h2 className="text-lg font-semibold">{row.h} v {row.a}</h2>
          </div>
          {result ? (
            <div className="flex flex-col items-end gap-0.5">
              <Badge variant={result.variant}>{result.label}</Badge>
              {result.score ? <span className="tabular text-xs text-muted-foreground">{result.score}</span> : null}
            </div>
          ) : null}
        </div>
        <div>
          <p className="font-medium">{meta?.plain ?? row.m}</p>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 p-4 pt-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          <V3Metric label="Chance" value={pct(row.pc)} />
          <V3Metric label="Fair odds" value={fair.toFixed(2)} />
          <V3Metric label="Actual odds" value={row.odds?.toFixed(2) ?? 'Unavailable'} />
          <V3Metric label="Break-even" value={row.odds ? pct(1 / row.odds) : 'Unavailable'} />
          <V3Metric label="Model return" value={row.odds ? signedPct(row.pc * row.odds - 1) : 'Unavailable'} />
        </div>
        {started ? <p className="rounded-lg border border-border bg-muted/25 px-3 py-2 text-xs text-muted-foreground">Fixture started before the frozen price pass; the row remains inspectable without an inferred price.</p> : null}
        {htMissing ? <p className="rounded-lg border border-border bg-muted/25 px-3 py-2 text-xs text-muted-foreground">HT data missing for this division; HT-dependent history is unavailable, not a zero chance.</p> : null}
        <p className="text-sm text-muted-foreground">{rowHistoryReason(row)}</p>
        <details className="rounded-lg border border-border px-3 py-1">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">Evidence and match history</summary>
          <div className="space-y-3 pb-3 pt-1">
            <p className="text-xs text-muted-foreground">{HISTORICAL_NOTE}</p>
            <MatchStats date={date} div={row.d} home={row.h} away={row.a} />
          </div>
        </details>
      </CardContent>
    </Card>
  );
}

export default function V3Markets({
  defaultDate,
  todayDate,
  leagueOptions,
  roundOptions,
}: {
  defaultDate: string;
  defaultKind: string;
  todayDate: string;
  leagueOptions: V3LeagueOption[];
  roundOptions: V3RoundOption[];
}) {
  const [league, setLeague] = useV3Param('league', 'all');
  const [group, setGroup] = useV3Param('group', 'Result & double chance');
  const [market, setMarket] = useV3Param('market', 'all');
  const round = useRoundParam('round', roundOptions.map((item) => item.date), defaultDate, true);
  const activeDate = round.value;
  const activeLabel = roundOptions.find((item) => item.date === activeDate)?.label ?? activeDate;
  useRoundNav({
    surface: 'markets',
    rounds: roundOptions.map((item) => ({ date: item.date, label: item.label })),
    value: activeDate,
    onChange: round.setValue,
  });
  const [roundState, setRoundState] = useState<LoadState<V3RoundData>>({ status: 'loading' });
  const [marketState, setMarketState] = useState<LoadState<Record<string, MarketMeta>>>({ status: 'loading' });
  const [priceState, setPriceState] = useState<LoadState<V3PricesFile | null>>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    loadV3Markets()
      .then((data) => { if (!cancelled) setMarketState({ status: 'ready', data }); })
      .catch((error: Error) => { if (!cancelled) setMarketState({ status: 'error', message: error.message }); });
    loadV3Prices()
      .then((data) => { if (!cancelled) setPriceState({ status: 'ready', data }); })
      .catch((error: Error) => { if (!cancelled) setPriceState({ status: 'error', message: error.message }); });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    let cancelled = false;
    if (!activeDate) {
      setRoundState({ status: 'ready', data: { rows: [], fixtures: 0 } });
      return () => { cancelled = true; };
    }
    setRoundState({ status: 'loading' });
    loadV3Round(activeDate)
      .then((data) => { if (!cancelled) setRoundState({ status: 'ready', data }); })
      .catch((error: Error) => { if (!cancelled) setRoundState({ status: 'error', message: error.message }); });
    return () => { cancelled = true; };
  }, [activeDate]);

  const markets = marketState.status === 'ready' ? marketState.data : {};
  const prices = priceState.status === 'ready' ? priceState.data : null;
  const snapshot: V3PriceSnapshot | null = v3Snapshot(prices, activeDate);
  const started = startedFixtures(snapshot);
  const rawRows = roundState.status === 'ready' ? roundState.data.rows : [];
  const leagueRows = useMemo(() => rawRows.filter((row) => league === 'all' || row.d === league), [rawRows, league]);
  const leagueNames = useMemo(() => new Map(leagueOptions.map((item) => [item.code, item.name])), [leagueOptions]);
  const ftOnly = useMemo(() => new Set(leagueOptions.filter((item) => item.ftOnly).map((item) => item.code)), [leagueOptions]);
  const outcomeIndex = useMemo(() => buildOutcomeIndex(rawRows), [rawRows]);
  const isPastRound = Boolean(activeDate && activeDate < todayDate);
  const leagueCounts = useMemo(() => {
    const counts = new Map<string, Set<string>>();
    for (const row of rawRows) {
      if (!counts.has(row.d)) counts.set(row.d, new Set());
      counts.get(row.d)?.add(`${row.d}|${row.h}|${row.a}`);
    }
    return counts;
  }, [rawRows]);
  const marketCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of leagueRows) counts.set(row.m, (counts.get(row.m) ?? 0) + 1);
    return counts;
  }, [leagueRows]);
  const groupCounts = useMemo(() => {
    const counts = new Map<string, Set<string>>();
    for (const row of leagueRows) {
      const name = markets[row.m]?.group;
      if (!name) continue;
      if (!counts.has(name)) counts.set(name, new Set());
      counts.get(name)?.add(`${row.d}|${row.h}|${row.a}`);
    }
    return counts;
  }, [leagueRows, markets]);

  const selectedRows = useMemo(() => {
    const candidates: ExplorerRow[] = leagueRows.map((row) => ({
      ...row,
      pc: row.pc ?? row.p,
      odds: actualOdds(snapshot, row),
    }));
    return market !== 'all'
      ? candidates.filter((row) => row.m === market)
      : group === 'all'
        ? candidates
        : candidates.filter((row) => markets[row.m]?.group === group);
  }, [leagueRows, snapshot, market, group, markets]);
  const baseRows = useMemo(() => {
    const qualified = selectedRows.filter(qualifies);
    return market !== 'all' ? selectMarketRows(qualified) : selectGroupRows(qualified);
  }, [selectedRows, market]);
  const activeMeta = market !== 'all' ? markets[market] : undefined;
  const selectedLeague = leagueOptions.find((item) => item.code === league);
  const htMissing = Boolean(
    selectedLeague?.ftOnly && (activeMeta?.needs_ht || (market === 'all' && group === 'Half-time')),
  );
  const failed = roundState.status === 'error' || marketState.status === 'error';
  const emptyMessage = marketEmptyMessage({
    failed,
    fixtures: roundState.status === 'ready' ? roundState.data.fixtures : -1,
    rawCount: selectedRows.length,
    baseCount: baseRows.length,
    htMissing,
  });
  const priceMessage = priceState.status === 'loading'
    ? null
    : priceStateMessage(priceState.status, priceState.status === 'ready' && priceState.data === null, snapshot !== null);
  const exactOptions = Object.values(markets)
    .filter((item) => group === 'all' || item.group === group)
    .sort((a, b) => a.group.localeCompare(b.group) || a.plain.localeCompare(b.plain) || a.id.localeCompare(b.id));


  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Unrestricted production-market inspection</p>
        <h1 className="text-2xl font-semibold tracking-tight">Markets</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Production markets above 58% model probability. Exact markets include unpriced qualifying fixtures;
          advanced markets remain available.
        </p>
      </header>

      <Card className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3 lg:items-end">
        <label className="grid gap-1 text-xs font-medium text-muted-foreground">League
          <select aria-label="League" className={CONTROL} value={league} onChange={(event) => setLeague(event.target.value)}>
            <option value="all">All leagues</option>
            {leagueOptions.map((item) => <option key={item.code} value={item.code}>{item.name} ({leagueCounts.get(item.code)?.size ?? 0})</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-medium text-muted-foreground">Group
          <select aria-label="Market group" className={CONTROL} value={group} onChange={(event) => { setGroup(event.target.value); setMarket('all'); }}>
            <option value="all">All groups</option>
            {GROUPS.map((item) => <option key={item} value={item}>{item} ({groupCounts.get(item)?.size ?? 0})</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-medium text-muted-foreground">Exact market
          <select aria-label="Exact market" className={CONTROL} value={market} onChange={(event) => setMarket(event.target.value)}>
            <option value="all">All markets in group</option>
            {exactOptions.map((item) => <option key={item.id} value={item.id}>{item.plain} ({marketCounts.get(item.id) ?? 0})</option>)}
          </select>
        </label>
      </Card>

      {round.unavailable ? (
        <p className="rounded-lg border border-border bg-muted/25 px-3 py-2 text-sm text-muted-foreground">
          That round is not available on Markets. Showing {activeLabel || 'the default round'} instead.
        </p>
      ) : null}
      {priceMessage ? <p className="rounded-lg border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">{priceMessage}</p> : null}
      {failed ? (
        <p role="alert" className="text-xs text-muted-foreground">
          {roundState.status === 'error' ? `Round: ${roundState.message}. ` : ''}
          {marketState.status === 'error' ? `Catalogue: ${marketState.message}.` : ''}
        </p>
      ) : null}

      {roundState.status === 'loading' || marketState.status === 'loading' ? (
        <p role="status" className="rounded-2xl border border-dashed px-4 py-8 text-sm text-muted-foreground">Loading unrestricted market rows.</p>
      ) : emptyMessage ? (
        <div className="rounded-2xl border border-dashed px-4 py-8 text-sm text-muted-foreground">
          <p>{emptyMessage}</p>
        </div>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">{baseRows.length} match{baseRows.length === 1 ? '' : 'es'} above 58%</p>
          <div className="hidden lg:block">
            <MarketsTable
              date={activeDate}
              rows={baseRows}
              markets={markets}
              leagueNames={leagueNames}
              outcomeIndex={outcomeIndex}
              isPastRound={isPastRound}
              started={started}
              ftOnly={ftOnly}
            />
          </div>
          <div className="space-y-3 lg:hidden">
            {baseRows.map((row) => (
              <InspectionCard
                key={`${row.d}|${row.h}|${row.a}|${row.m}`}
                date={activeDate}
                row={row}
                meta={markets[row.m]}
                leagueName={leagueNames.get(row.d) ?? row.d}
                started={started.has(`${row.d}|${row.h}|${row.a}`)}
                htMissing={Boolean(leagueOptions.find((item) => item.code === row.d)?.ftOnly && markets[row.m]?.needs_ht)}
                result={displayResultFor(row, outcomeIndex, isPastRound)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
