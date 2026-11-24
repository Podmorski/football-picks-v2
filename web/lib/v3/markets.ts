import type { RankRow } from '@/lib/types';

export const MARKET_EMPTY = {
  fetch: 'Data fetch failure. The round or market catalogue could not be loaded.',
  fixtures: 'No fixtures are available for this round.',
  ht: 'HT data is missing for this division, so this HT-dependent market has no eligible rows.',
  refinement: 'No candidates remain under the explicit user refinement.',
  selection: 'No rows exist for this market selection in the round data. This is not a zero probability or a hidden vetting failure.',
} as const;

export const PRICE_EMPTY = {
  unpriced: 'Unpriced build: no frozen Mozzart prices are embedded. Fair odds and model rows remain inspectable.',
  snapshot: 'No frozen price snapshot exists for this round. Unpriced rows remain visible without actual-EV claims.',
  error: 'Price data fetch failure. Actual prices are unavailable; model rows remain inspectable.',
  started: 'Fixture started before the frozen price pass; no new price is inferred.',
} as const;

export function marketEmptyMessage({
  failed,
  fixtures,
  baseCount,
  visibleCount,
  refined,
  htMissing,
}: {
  failed: boolean;
  fixtures: number;
  baseCount: number;
  visibleCount: number;
  refined: boolean;
  htMissing: boolean;
}): string | null {
  if (failed) return MARKET_EMPTY.fetch;
  if (fixtures === 0) return MARKET_EMPTY.fixtures;
  if (htMissing && baseCount === 0) return MARKET_EMPTY.ht;
  if (visibleCount === 0 && refined && baseCount > 0) return MARKET_EMPTY.refinement;
  if (baseCount === 0) return MARKET_EMPTY.selection;
  return null;
}

export function priceStateMessage(state: 'loading' | 'ready' | 'error', unpriced: boolean, hasSnapshot: boolean): string | null {
  if (state === 'error') return PRICE_EMPTY.error;
  if (state === 'ready' && unpriced) return PRICE_EMPTY.unpriced;
  if (state === 'ready' && !hasSnapshot) return PRICE_EMPTY.snapshot;
  return null;
}

function rateText(label: string, rate: number | undefined, n: number | undefined): string | null {
  if (typeof rate !== 'number' || typeof n !== 'number' || n <= 0) return null;
  return `${label} ${(rate * 100).toFixed(1)}% (n=${n})`;
}

// Deterministic explorer text from the exact market's existing row evidence.
export function rowHistoryReason(row: RankRow): string {
  const parts = [
    rateText('League historical rate', row.lr, row.ln),
    rateText('Home-at-home historical rate', row.hr, row.hn),
    rateText('Away-at-away historical rate', row.ar, row.an),
  ].filter((part): part is string => part !== null);
  return parts.length > 0
    ? `${parts.join('; ')}.`
    : 'Historical rate evidence unavailable; the calibrated model estimate is still shown.';
}
