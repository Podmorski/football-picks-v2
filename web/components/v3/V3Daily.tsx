'use client';

import { useEffect, useMemo, useState } from 'react';

import RecommendationCard from '@/components/v3/RecommendationCard';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { BAND_OPTIONS, DEFAULT_BAND, parseBand, selectDaily, visibleDailyRows } from '@/lib/dailyBest';
import { loadV3Previews, loadV3Round, type V3RoundData } from '@/lib/v3/data';
import { buildOutcomeIndex, displayResultFor, hasAvailableResults } from '@/lib/v3/results';
import { useV3Param } from '@/lib/v3/useParam';
import type { V3LeagueOption, V3RoundOption } from '@/lib/v3/rounds';
import type { V3PreviewPrivateFile } from '@/lib/types';

type LoadState<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: T };

const CONTROL = 'min-h-11 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground';

export default function V3Daily({
  defaultDate,
  leagueOptions,
  roundOptions,
}: {
  defaultDate: string;
  defaultKind: string;
  leagueOptions: V3LeagueOption[];
  roundOptions: V3RoundOption[];
}) {
  const [roundParam, setRound] = useV3Param('round', defaultDate);
  const [league, setLeague] = useV3Param('league', 'all');
  const [band, setBand] = useV3Param('band', DEFAULT_BAND);
  const activeDate = /^\d{4}-\d{2}-\d{2}$/.test(roundParam) ? roundParam : defaultDate;
  const [previewState, setPreviewState] = useState<LoadState<V3PreviewPrivateFile | null>>({ status: 'loading' });
  const [roundState, setRoundState] = useState<LoadState<V3RoundData>>({ status: 'loading' });
  const [today, setToday] = useState('');

  useEffect(() => {
    setToday(new Date().toISOString().slice(0, 10));
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadV3Previews()
      .then((data) => { if (!cancelled) setPreviewState({ status: 'ready', data }); })
      .catch((error: Error) => { if (!cancelled) setPreviewState({ status: 'error', message: error.message }); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setRoundState({ status: 'loading' });
    if (!activeDate) {
      setRoundState({ status: 'ready', data: { rows: [], fixtures: 0 } });
      return () => { cancelled = true; };
    }
    loadV3Round(activeDate)
      .then((data) => { if (!cancelled) setRoundState({ status: 'ready', data }); })
      .catch((error: Error) => { if (!cancelled) setRoundState({ status: 'error', message: error.message }); });
    return () => { cancelled = true; };
  }, [activeDate]);

  const preview = previewState.status === 'ready'
    ? previewState.data?.rounds.find((round) => round.round_date === activeDate) ?? null
    : null;
  const leagueNames = useMemo(() => new Map(leagueOptions.map((item) => [item.code, item.name])), [leagueOptions]);
  const selection = useMemo(() => {
    const candidates = (preview?.daily.candidates ?? []).filter((row) => league === 'all' || row.d === league);
    return selectDaily(candidates, parseBand(band));
  }, [preview, league, band]);
  const rows = visibleDailyRows(selection, false);
  const isPastRound = Boolean(today && activeDate && activeDate < today);
  const outcomeIndex = useMemo(
    () => buildOutcomeIndex(roundState.status === 'ready' ? roundState.data.rows : []),
    [roundState],
  );
  const resultsAvailable = roundState.status === 'ready' && hasAvailableResults(roundState.data.rows);
  const showRoundPending = isPastRound && roundState.status === 'ready'
    && roundState.data.fixtures > 0 && !resultsAvailable;
  const rounds = roundOptions.some((round) => round.date === activeDate) || !activeDate
    ? roundOptions
    : [...roundOptions, { date: activeDate, label: activeDate, kind: 'round', fixtures: 0 }].sort((a, b) => a.date.localeCompare(b.date));
  const leagueCounts = useMemo(() => {
    const counts = new Map<string, Set<string>>();
    for (const row of preview?.daily.candidates ?? []) {
      const key = `${row.d}|${row.h}|${row.a}`;
      if (!counts.has(row.d)) counts.set(row.d, new Set());
      counts.get(row.d)?.add(key);
    }
    return counts;
  }, [preview]);

  function reset() {
    setRound(defaultDate);
    setLeague('all');
    setBand(DEFAULT_BAND);
  }

  let content: React.ReactNode;
  if (previewState.status === 'loading') {
    content = <p role="status" className="rounded-2xl border border-dashed border-border px-4 py-8 text-sm text-muted-foreground">Loading recommendations.</p>;
  } else if (previewState.status === 'error') {
    content = <p role="alert" className="rounded-2xl border border-dashed border-border px-4 py-8 text-sm text-muted-foreground">Preview data fetch failure: {previewState.message}</p>;
  } else if (previewState.data === null) {
    content = <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-sm text-muted-foreground">Unpriced build: the private preview is not embedded. No actual price is inferred.</p>;
  } else if (roundState.status === 'ready' && roundState.data.fixtures === 0) {
    content = <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-sm text-muted-foreground">No fixtures are available for this round.</p>;
  } else if (!preview) {
    content = <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-sm text-muted-foreground">No frozen price snapshot or preview exists for this round. Explore all model rows in Markets.</p>;
  } else if (rows.length === 0) {
    content = <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-sm text-muted-foreground">No unstarted Tier-A/B candidates meet the actual-price floor for this league and round. No filler is added.</p>;
  } else {
    content = (
      <>
        <p className="text-xs text-muted-foreground">{rows.length} of {selection.rows.length} matches</p>
        <div className="grid gap-4 lg:grid-cols-2">
          {rows.map((candidate) => (
            <RecommendationCard
              key={`${candidate.d}|${candidate.h}|${candidate.a}|${candidate.m}`}
              date={activeDate}
              candidate={candidate}
              leagueName={leagueNames.get(candidate.d) ?? candidate.d}
              result={displayResultFor(candidate, outcomeIndex, isPastRound)}
              provenance={preview ? `Snapshot frozen ${preview.snapshot_identity.fetched_at ?? 'time unavailable'} · round ${preview.snapshot_identity.round_date ?? activeDate}` : null}
            />
          ))}
        </div>
      </>
    );
  }

  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Daily recommendations</h1>
        <details className="max-w-3xl text-xs text-muted-foreground">
          <summary className="inline-flex min-h-8 cursor-pointer items-center font-medium underline decoration-border underline-offset-4">How recommendations work</summary>
          <p className="mt-1 pb-1">
            Core and basic-combination plays from an actual frozen pre-match snapshot. Per fixture, the highest-pc
            candidate in the selected band wins; otherwise the nearest-band candidate is used. No vetting, 58% or
            positive-EV gate is applied.
          </p>
        </details>
      </header>

      <Card className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto] lg:items-end">
        <label className="grid gap-1 text-xs font-medium text-muted-foreground">
          Round
          <select aria-label="Round" className={CONTROL} value={activeDate} onChange={(event) => setRound(event.target.value)}>
            {!activeDate ? <option value="">No rounds available</option> : null}
            {rounds.map((round) => <option key={round.date} value={round.date}>{round.label}{round.kind === 'example' ? ' · example' : ''}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-medium text-muted-foreground">
          League
          <select aria-label="League" className={CONTROL} value={league} onChange={(event) => setLeague(event.target.value)}>
            <option value="all">All leagues</option>
            {leagueOptions.map((item) => <option key={item.code} value={item.code}>{item.name} ({leagueCounts.get(item.code)?.size ?? 0})</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-medium text-muted-foreground">
          Odds range
          <select aria-label="Odds range" className={CONTROL} value={parseBand(band).token} onChange={(event) => setBand(event.target.value)}>
            {BAND_OPTIONS.map((option) => <option key={option.token} value={option.token}>{option.label}</option>)}
          </select>
        </label>
        <Button type="button" variant="outline" onClick={reset}>Reset</Button>
      </Card>

      {roundState.status === 'error' ? (
        <p role="alert" className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-muted-foreground">Round data fetch failure: {roundState.message}. The frozen preview remains shown when available.</p>
      ) : null}
      {showRoundPending ? (
        <p className="rounded-lg border border-border bg-muted/25 px-3 py-2 text-sm text-muted-foreground">
          Results are still pending from the data provider.
        </p>
      ) : null}
      {content}
    </div>
  );
}
