import { decodeRankRows } from '@/lib/dailyBest';
import type { ForwardValidationFile, MarketMeta, PrivateProposalsFile, ProposalRecordFile, RankFile, RankRow, V3PreviewPrivateFile, V3PricesFile, V3PriceSnapshot } from '@/lib/types';

export type V3RoundData = { rows: RankRow[]; fixtures: number };

async function responseJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} failed with HTTP ${response.status}`);
  return await response.json() as T;
}

export async function loadV3Round(date: string): Promise<V3RoundData> {
  let missing = false;
  for (const name of [`${date}.full.json`, `${date}.json`]) {
    const response = await fetch(`/data/rounds/${name}`);
    if (response.status === 404) {
      missing = true;
      continue;
    }
    if (!response.ok) throw new Error(`round request failed: ${response.status}`);
    const payload = await response.json() as RankFile & Record<string, unknown>;
    const rows = decodeRankRows(payload as unknown as Record<string, unknown>);
    const fixtureList = (payload as unknown as { fixture_list?: unknown[] }).fixture_list;
    return {
      rows,
      fixtures: Number(payload.fixtures ?? fixtureList?.length ?? new Set(rows.map((row) => `${row.d}|${row.h}|${row.a}`)).size),
    };
  }
  throw new Error(missing ? 'round data not found' : 'round data unavailable');
}

export async function loadV3Markets(): Promise<Record<string, MarketMeta>> {
  const payload = await responseJson<{ markets: MarketMeta[] }>('/data/markets.json');
  const markets: Record<string, MarketMeta> = {};
  for (const market of payload.markets ?? []) markets[market.id] = market;
  return markets;
}

// A 404 is the normal public/unpriced build state. Other failures stay errors.
export async function loadV3Prices(): Promise<V3PricesFile | null> {
  const response = await fetch('/data/mozzart-prices.json');
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`price request failed: ${response.status}`);
  return await response.json() as V3PricesFile;
}

export async function loadV3Proposals(): Promise<PrivateProposalsFile | null> {
  const response = await fetch('/data/proposed-tickets-private.json');
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`forward proposal request failed: ${response.status}`);
  return await response.json() as PrivateProposalsFile;
}

export async function loadV3ProposalRecord(): Promise<ProposalRecordFile | null> {
  const response = await fetch('/data/proposed-tickets-record.json');
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`proposal record request failed: ${response.status}`);
  return await response.json() as ProposalRecordFile;
}

export async function loadV3ForwardValidation(): Promise<ForwardValidationFile | null> {
  const response = await fetch('/data/forward-validation.json');
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`forward validation request failed: ${response.status}`);
  return await response.json() as ForwardValidationFile;
}

export async function loadV3Previews(): Promise<V3PreviewPrivateFile | null> {
  const response = await fetch('/data/v3-preview-private.json');
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`V3 preview request failed: ${response.status}`);
  return await response.json() as V3PreviewPrivateFile;
}

export function v3Snapshot(prices: V3PricesFile | null, date: string): V3PriceSnapshot | null {
  return prices?.rounds.find((round) => round.round_date === date) ?? null;
}

export function actualOdds(snapshot: V3PriceSnapshot | null, row: { d: string; h: string; a: string; m: string }): number | null {
  const fixture = snapshot?.fixtures.find((item) => item.div === row.d && item.home === row.h && item.away === row.a);
  const value = fixture?.prices?.[row.m];
  return typeof value === 'number' && Number.isFinite(value) && value > 1 ? value : null;
}

export function startedFixtures(snapshot: V3PriceSnapshot | null): Set<string> {
  return new Set((snapshot?.started_not_priced ?? []).map((row) => `${row.div}|${row.home}|${row.away}`));
}
