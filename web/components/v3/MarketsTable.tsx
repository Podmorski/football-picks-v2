'use client';

import { Fragment, useState } from 'react';

import MatchStats from '@/components/MatchStats';
import { pct, signedPct } from '@/components/v3/RecommendationCard';
import { Badge } from '@/components/ui/badge';
import { rowHistoryReason } from '@/lib/v3/markets';
import { displayResultFor, type OutcomeRow } from '@/lib/v3/results';
import type { MarketMeta, RankRow } from '@/lib/types';

export type InspectionRow = RankRow & { pc: number; odds: number | null };

const HISTORICAL_NOTE = 'Historical evidence; not calibrated chances. Model probability remains the calibrated estimate.';

function keyOf(row: InspectionRow): string {
  return `${row.d}|${row.h}|${row.a}|${row.m}`;
}

export default function MarketsTable({
  date, rows, markets, leagueNames, outcomeIndex, isPastRound, started, ftOnly,
}: {
  date: string;
  rows: InspectionRow[];
  markets: Record<string, MarketMeta>;
  leagueNames: Map<string, string>;
  outcomeIndex: Map<string, OutcomeRow>;
  isPastRound: boolean;
  started: Set<string>;
  ftOnly: Set<string>;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card">
      <table className="w-full min-w-[54rem] text-sm">
        <thead>
          <tr className="border-b border-border bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
            <th className="px-3 py-2 text-left font-medium">Match</th>
            <th className="px-3 py-2 text-left font-medium">Play</th>
            <th className="px-3 py-2 text-right font-medium">Chance</th>
            <th className="px-3 py-2 text-right font-medium">Fair</th>
            <th className="px-3 py-2 text-right font-medium">Actual</th>
            <th className="px-3 py-2 text-left font-medium">Result</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key = keyOf(row);
            const isOpen = expanded === key;
            const result = displayResultFor(row, outcomeIndex, isPastRound);
            const fair = 1 / Math.max(row.pc, 0.0001);
            const htMissing = ftOnly.has(row.d) && Boolean(markets[row.m]?.needs_ht);
            return (
              <Fragment key={key}>
                <tr className="border-b border-border/70 last:border-0">
                  <td className="px-3 py-2.5">
                    <button type="button" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? null : key)} className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <span className="block text-xs text-muted-foreground">{leagueNames.get(row.d) ?? row.d}{row.k ? ` · ${row.k}` : ''}</span>
                      <span className="font-medium text-foreground">{row.h} v {row.a}</span>
                    </button>
                  </td>
                  <td className="px-3 py-2.5">{markets[row.m]?.plain ?? 'Selected market'}</td>
                  <td className="tabular px-3 py-2.5 text-right">{pct(row.pc)}</td>
                  <td className="tabular px-3 py-2.5 text-right">{fair.toFixed(2)}</td>
                  <td className="tabular px-3 py-2.5 text-right">{row.odds?.toFixed(2) ?? 'Unavailable'}</td>
                  <td className="px-3 py-2.5">
                    {result ? (
                      <div className="flex flex-col gap-0.5"><Badge variant={result.variant}>{result.label}</Badge>{result.score ? <span className="tabular text-xs text-muted-foreground">{result.score}</span> : null}</div>
                    ) : <span className="text-xs text-muted-foreground">–</span>}
                  </td>
                </tr>
                {isOpen ? (
                  <tr className="border-b border-border/70 bg-muted/20">
                    <td colSpan={6} className="px-4 py-3">
                      <div className="space-y-3">
                        <p className="text-sm text-muted-foreground">{rowHistoryReason(row)}</p>
                        {row.odds ? <p className="text-xs text-muted-foreground">Break-even {pct(1 / row.odds)} · Model return {signedPct(row.pc * row.odds - 1)}</p> : null}
                        {started.has(`${row.d}|${row.h}|${row.a}`) ? <p className="text-xs text-muted-foreground">Fixture started before the frozen price pass.</p> : null}
                        {htMissing ? <p className="text-xs text-muted-foreground">HT data missing for this division.</p> : null}
                        <p className="text-xs text-muted-foreground">{HISTORICAL_NOTE}</p>
                        <MatchStats date={date} div={row.d} home={row.h} away={row.a} />
                      </div>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
