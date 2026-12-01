'use client';

import { useEffect, useMemo, useState } from 'react';

import MetricCard from '@/components/dashboard/MetricCard';
import DailyTable from '@/components/v3/DailyTable';
import RecommendationCard from '@/components/v3/RecommendationCard';
import SuggestedCombinations from '@/components/v3/SuggestedCombinations';
import { DEFAULT_BAND, parseBand, selectDaily, visibleDailyRows } from '@/lib/dailyBest';
import { chooseDailyRound } from '@/lib/v3/dailyRound';
import { loadV3Previews, loadV3Round, type V3RoundData } from '@/lib/v3/data';
import { useRoundNav } from '@/components/dashboard/roundNav';
import { nextScheduledInfo, SCHEDULE_FACTS } from '@/lib/v3/schedule';
import { useRoundParam } from '@/lib/v3/useParam';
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
  const previewRounds = useMemo(
    () => (previewState.status === 'ready' ? previewState.data?.rounds ?? [] : [])
      .filter((round) => (round.daily.rows?.length ?? 0) > 0)
      .sort((a, b) => a.round_date.localeCompare(b.round_date)),
    [previewState],
  );
  const roundOptionsByDate = useMemo(() => new Map(roundOptions.map((round) => [round.date, round])), [roundOptions]);
  const navRounds = useMemo(
    () => previewRounds.map((round) => ({
      date: round.round_date,
      label: roundOptionsByDate.get(round.round_date)?.label ?? round.label ?? round.round_date,
    })),
    [previewRounds, roundOptionsByDate],
  );
  const round = useRoundParam(
    'round',
    previewRounds.map((item) => item.round_date),
    preview?.round_date ?? '',
    previewState.status === 'ready',
  );
  const activeDate = round.value;
  const selectedPreview = previewRounds.find((item) => item.round_date === activeDate) ?? null;
  useRoundNav(previewState.status === 'ready' ? {
    surface: 'daily',
    rounds: navRounds,
    value: activeDate,
    onChange: round.setValue,
  } : null);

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
    () => selectDaily(selectedPreview?.daily.candidates ?? [], parseBand(DEFAULT_BAND)),
    [selectedPreview],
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
  const activeLabel = roundOptionsByDate.get(activeDate)?.label ?? selectedPreview?.label ?? activeDate;
  const nextRound = nextScheduledInfo(todayDate, roundOptions);

  let content: React.ReactNode;
  if (previewState.status === 'loading') {
    content = <p role="status" className="rounded-2xl border border-dashed border-border px-4 py-8 text-sm text-muted-foreground">Loading recommendations.</p>;
  } else if (previewState.status === 'error') {
    content = <p role="alert" className="rounded-2xl border border-dashed border-border px-4 py-8 text-sm text-muted-foreground">Preview data fetch failure: {previewState.message}</p>;
  } else if (previewState.data === null) {
    content = <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-sm text-muted-foreground">Unpriced build: the private preview is not embedded. No actual price is inferred.</p>;
  } else if (roundState.status === 'ready' && roundState.data.fixtures === 0) {
    content = <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-sm text-muted-foreground">No fixtures are available for this round.</p>;
  } else if (!selectedPreview) {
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
            provenance={selectedPreview ? `Snapshot frozen ${selectedPreview.snapshot_identity.fetched_at ?? 'time unavailable'} · round ${selectedPreview.snapshot_identity.round_date ?? activeDate}` : null}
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
              provenance={selectedPreview ? `Snapshot frozen ${selectedPreview.snapshot_identity.fetched_at ?? 'time unavailable'} · round ${selectedPreview.snapshot_identity.round_date ?? activeDate}` : null}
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
        <details className="max-w-3xl text-xs text-muted-foreground">
          <summary className="inline-flex min-h-8 cursor-pointer items-center font-medium underline decoration-border underline-offset-4">When picks update</summary>
          <div className="mt-1 space-y-2 pb-1">
            <p><span className="font-medium text-foreground">{nextRound.label}</span> — {nextRound.state}</p>
            <ul className="list-disc space-y-1 pl-4">
              {SCHEDULE_FACTS.map((fact) => <li key={fact}>{fact}</li>)}
            </ul>
          </div>
        </details>
      </header>

      {rows.length > 0 ? (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:max-w-xl">
          <MetricCard label="Matches available" value={String(selection.rows.length)} />
          <MetricCard label="Picks shown" value={String(rows.length)} />
        </section>
      ) : null}

      {round.unavailable && previewState.status === 'ready' && previewState.data !== null ? (
        <p className="rounded-lg border border-border bg-muted/25 px-3 py-2 text-sm text-muted-foreground">
          That round is not available on Daily. Showing {activeLabel || 'the default round'} instead.
        </p>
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
      {selectedPreview ? (
        <SuggestedCombinations
          tickets={selectedPreview.tickets}
          outcomeIndex={outcomeIndex}
          isPastRound={isPastRound}
        />
      ) : null}
    </div>
  );
}
