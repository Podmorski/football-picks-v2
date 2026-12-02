import RoundsView, { type RoundFixtureView, type RoundView } from '@/components/v3/RoundsView';
import {
  readDailyBestRecord, readDataHealth, readMarkets, readProposedTicketsPrivate, readProposalRecord,
  readPublishedReconstructions, readRankRoundComplete, readRoundIndex,
} from '@/lib/data';
import { ticketCounts, ticketRows } from '@/lib/v3/forward';
import { classifyRound, nextRoundStatus, type RoundEvidence } from '@/lib/v3/roundLifecycle';
import { buildOutcomeIndex } from '@/lib/v3/results';
import type { DataHealthRound, RankRow } from '@/lib/types';

function buildFixtures(rows: RankRow[], health: DataHealthRound | null): RoundFixtureView[] {
  const map = new Map<string, RoundFixtureView>();
  for (const row of rows) {
    const key = `${row.d}|${row.h}|${row.a}`;
    const settled = row.st === 'landed' || row.st === 'lost' || row.st === 'void' || Boolean(row.ht) || Boolean(row.ft);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, { key, d: row.d, k: row.k ?? '', h: row.h, a: row.a, ht: row.ht ?? null, ft: row.ft ?? null, settled, sourcePending: false });
    } else {
      if (!existing.ht && row.ht) existing.ht = row.ht;
      if (!existing.ft && row.ft) existing.ft = row.ft;
      if (settled) existing.settled = true;
    }
  }
  const pendingSamples = new Set((health?.pending_reasons.source_pending_sample ?? []).map((name) => name.toLowerCase()));
  for (const fixture of map.values()) {
    fixture.sourcePending = pendingSamples.has(`${fixture.h} v ${fixture.a}`.toLowerCase());
  }
  return [...map.values()].sort((a, b) => a.d.localeCompare(b.d) || a.k.localeCompare(b.k) || a.h.localeCompare(b.h));
}

export default function RoundsPage() {
  const today = new Date().toISOString().slice(0, 10);
  const index = readRoundIndex();
  const health = readDataHealth();
  const dailyBest = readDailyBestRecord();
  const proposalRecord = readProposalRecord();
  const reconstructions = readPublishedReconstructions();
  const privateProposals = readProposedTicketsPrivate();
  const markets = readMarkets();

  const healthByDate = new Map((health?.unsettled_rounds ?? []).map((round) => [round.date, round]));
  const dailyByDate = new Map((dailyBest?.rounds ?? []).map((round) => [round.round_date, round]));
  const proposalByDate = new Map((proposalRecord?.rounds ?? []).map((round) => [round.round_date, round]));
  const reconstructionByDate = new Map((reconstructions?.rounds ?? []).map((round) => [round.round_date, round]));
  const privateByDate = new Map((privateProposals?.rounds ?? []).map((round) => [round.round_date, round]));

  const seen = new Set<string>();
  const indexed = [...index.rounds]
    .sort((a, b) => b.date.localeCompare(a.date))
    .filter((round) => {
      if (seen.has(round.date)) return false;
      seen.add(round.date);
      return true;
    });

  const rounds: RoundView[] = indexed.map((round) => {
    const document = readRankRoundComplete(round.date);
    const rankRows = document?.rows ?? [];
    const healthRound = healthByDate.get(round.date) ?? null;
    const daily = dailyByDate.get(round.date) ?? null;
    const proposal = proposalByDate.get(round.date) ?? null;
    const reconstruction = reconstructionByDate.get(round.date) ?? null;
    const privateRound = privateByDate.get(round.date) ?? null;
    const fixtures = buildFixtures(rankRows, healthRound);
    const outcomes = buildOutcomeIndex(rankRows);
    const proposalCounts = privateRound
      ? ticketCounts(ticketRows({ rounds: [privateRound] }, new Map([[round.date, outcomes]]), 'adaptive', today))
      : null;
    const state = classifyRound({
      date: round.date,
      today,
      index: round,
      health: healthRound,
      hasProposal: Boolean(privateRound),
      hasDaily: Boolean(daily),
      hasPreview: Boolean(daily),
    });
    return {
      date: round.date,
      label: round.label,
      weekday: round.weekday,
      kind: round.kind,
      stateKey: state.key,
      stateLabel: state.label,
      fixturesTotal: fixtures.length || Number(round.fixtures ?? 0),
      fixturesSettled: fixtures.filter((fixture) => fixture.settled).length,
      daily,
      proposalRecord: proposal,
      proposalCounts,
      reconstruction,
      privateRound,
      health: healthRound,
      fixtures,
      outcomes,
    };
  });

  const evidence: RoundEvidence[] = indexed.map((round) => ({
    date: round.date,
    today,
    index: round,
    health: healthByDate.get(round.date) ?? null,
    hasProposal: privateByDate.has(round.date),
    hasDaily: dailyByDate.has(round.date),
    hasPreview: dailyByDate.has(round.date),
  }));
  const next = nextRoundStatus(today, evidence);

  return <RoundsView next={next} rounds={rounds} markets={markets} today={today} />;
}
