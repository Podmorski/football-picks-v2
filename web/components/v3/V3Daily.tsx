'use client';

import { useEffect, useMemo, useState } from 'react';

import DailyTable from '@/components/v3/DailyTable';
import RecommendationCard from '@/components/v3/RecommendationCard';
import SuggestedCombinations from '@/components/v3/SuggestedCombinations';
import { DEFAULT_BAND, parseBand, selectDaily, visibleDailyRows } from '@/lib/dailyBest';
import { chooseDailyRound } from '@/lib/v3/dailyRound';
import { loadV3Previews, loadV3Round, type V3RoundData } from '@/lib/v3/data';
import { buildOutcomeIndex, displayResultFor, hasAvailableResults } from '@/lib/v3/results';
import type { V3LeagueOption, V3RoundOption } from '@/lib/v3/rounds';
import type { V3PreviewPrivateFile } from '@/lib/types';

type LoadState<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: T };

export default function V3Daily({
  todayDate,
  leagueOptions,
  roundOptions,
}: {
  todayDate: string;
  leagueOptions: V3LeagueOption[];
  roundOptions: V3RoundOption[];
}) {
  const [previewState, setPreviewState] = useState<LoadState<V3PreviewPrivateFile | null>>({ status: 'loading' });
  const [roundState, setRoundState] = useState<LoadState<V3RoundData>>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    loadV3Previews()
      .then((data) => { if (!cancelled) setPreviewState({ status: 'ready', data }); })
      .catch((error: Error) => { if (!cancelled) setPreviewState({ status: 'error', message: error.message }); });
    return () => { cancelled = true; };
  }, []);

  const preview = useMemo(
    () => previewState.status === 'ready'
      ? chooseDailyRound(previewState.data?.rounds ?? [], todayDate)
      : null,
    [previewState, todayDate],
  );
  const activeDate = preview?.round_date ?? '';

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

  const leagueNames = useMemo(() => new Map(leagueOptions.map((item) => [item.code, item.name])), [leagueOptions]);
  const selection = useMemo(
    () => selectDaily(preview?.daily.candidates ?? [], parseBand(DEFAULT_BAND)),
    [preview],
  );
  const rows = visibleDailyRows(selection, false);
  const isPastRound = Boolean(activeDate && activeDate < todayDate);
  const outcomeIndex = useMemo(
    () => buildOutcomeIndex(roundState.status === 'ready' ? roundState.data.rows : []),
    [roundState],
  );
  const resultsAvailable = roundState.status === 'ready' && hasAvailableResults(roundState.data.rows);
  const showRoundPending = isPastRound && roundState.status === 'ready'
    && roundState.data.fixtures > 0 && !resultsAvailable;
  const activeLabel = roundOptions.find((round) => round.date === activeDate)?.label ?? activeDate;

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
    content = <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-sm text-muted-foreground">No recommendations are available for a current or completed round.</p>;
  } else if (rows.length === 0) {
    content = <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-sm text-muted-foreground">No eligible recommendations meet the actual-price floor for this round. No filler is added.</p>;
  } else {
    content = (
      <>
        <div className="hidden lg:block">
          <DailyTable
            date={activeDate}
            rows={rows}
            leagueNames={leagueNames}
            outcomeIndex={outcomeIndex}
            isPastRound={isPastRound}
            provenance={preview ? `Snapshot frozen ${preview.snapshot_identity.fetched_at ?? 'time unavailable'} · round ${preview.snapshot_identity.round_date ?? activeDate}` : null}
          />
        </div>
        <div className="grid gap-4 lg:hidden">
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
        <h1 className="text-2xl font-semibold tracking-tight">Best bets</h1>
        <p className="text-sm text-muted-foreground">
          {activeLabel}{rows.length > 0 ? ` · ${rows.length} of ${selection.rows.length} matches` : ''}
        </p>
        <details className="max-w-3xl text-xs text-muted-foreground">
          <summary className="inline-flex min-h-8 cursor-pointer items-center font-medium underline decoration-border underline-offset-4">How recommendations work</summary>
          <p className="mt-1 pb-1">
            Core and basic-combination plays from an actual frozen pre-match snapshot. Per fixture, the highest-pc
            candidate in the selected band wins; otherwise the nearest-band candidate is used. No vetting, 58% or
            positive-EV gate is applied.
          </p>
        </details>
      </header>

      {rows.length > 0 ? (
        <section className="grid grid-cols-2 gap-3 sm:max-w-md">
          <div className="rounded-xl border border-border bg-card p-3">
            <p className="text-xs text-muted-foreground">Matches available</p>
            <p className="tabular mt-1 text-2xl font-semibold">{selection.rows.length}</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-3">
            <p className="text-xs text-muted-foreground">Picks shown</p>
            <p className="tabular mt-1 text-2xl font-semibold">{rows.length}</p>
          </div>
        </section>
      ) : null}

      {roundState.status === 'error' ? (
        <p role="alert" className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-muted-foreground">Round data fetch failure: {roundState.message}. The frozen preview remains shown when available.</p>
      ) : null}
      {showRoundPending ? (
        <p className="rounded-lg border border-border bg-muted/25 px-3 py-2 text-sm text-muted-foreground">
          Results are still pending from the data provider.
        </p>
      ) : null}
      {content}
      {preview ? (
        <SuggestedCombinations
          tickets={preview.tickets}
          outcomeIndex={outcomeIndex}
          isPastRound={isPastRound}
        />
      ) : null}
    </div>
  );
}
