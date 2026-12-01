export type OutcomeRow = {
  d: string;
  h: string;
  a: string;
  m: string;
  st?: string;
  ht?: string | null;
  ft?: string | null;
};

export type DisplayResult = {
  status: 'landed' | 'lost' | 'pending' | 'void';
  label: string;
  variant: 'success' | 'destructive' | 'secondary';
  score: string | null;
  sourcePending: boolean;
};

export function outcomeKey(row: { d: string; h: string; a: string; m: string }): string {
  return `${row.d}|${row.h}|${row.a}|${row.m}`;
}

export function buildOutcomeIndex(rows: OutcomeRow[]): Map<string, OutcomeRow> {
  const index = new Map<string, OutcomeRow>();
  for (const row of rows) index.set(outcomeKey(row), row);
  return index;
}

export function hasAvailableResults(rows: OutcomeRow[]): boolean {
  return rows.some((row) => {
    const status = row.st ?? 'pending';
    return Boolean(row.ht || row.ft) || status === 'landed' || status === 'lost' || status === 'void';
  });
}

export function displayResultFor(
  candidate: { d: string; h: string; a: string; m: string },
  index: Map<string, OutcomeRow>,
  isPastRound: boolean,
): DisplayResult | null {
  if (!isPastRound) return null;
  const row = index.get(outcomeKey(candidate));
  if (!row) return null;
  const raw = row.st === 'landed' || row.st === 'lost' || row.st === 'void' ? row.st : 'pending';
  const sourcePending = raw === 'pending' && !row.ht && !row.ft;
  const labels = {
    landed: 'Landed',
    lost: 'Lost',
    pending: sourcePending ? 'SOURCE PENDING' : 'Pending',
    void: 'Void',
  } as const;
  const variants = {
    landed: 'success',
    lost: 'destructive',
    pending: 'secondary',
    void: 'secondary',
  } as const;
  const scoreParts = [];
  if (row.ht) scoreParts.push(`HT ${row.ht}`);
  if (row.ft) scoreParts.push(`FT ${row.ft}`);
  return {
    status: raw,
    label: labels[raw],
    variant: variants[raw],
    score: scoreParts.length > 0 ? scoreParts.join(' · ') : null,
    sourcePending,
  };
}
