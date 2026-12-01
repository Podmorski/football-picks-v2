'use client';

import { Fragment, useState } from 'react';

import EvidenceDetails from '@/components/v3/Evidence';
import { pct, signedPct } from '@/components/v3/RecommendationCard';
import { Badge } from '@/components/ui/badge';
import { displayResultFor, type OutcomeRow } from '@/lib/v3/results';
import type { V3Candidate } from '@/lib/types';

function identity(candidate: V3Candidate): string {
  return `${candidate.d}|${candidate.h}|${candidate.a}|${candidate.m}`;
}

export default function DailyTable({
  date, rows, leagueNames, outcomeIndex, isPastRound, provenance,
}: {
  date: string;
  rows: V3Candidate[];
  leagueNames: Map<string, string>;
  outcomeIndex: Map<string, OutcomeRow>;
  isPastRound: boolean;
  provenance: string | null;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card">
      <table className="w-full min-w-[52rem] text-sm">
        <thead>
          <tr className="border-b border-border bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
            <th className="px-3 py-2 text-left font-medium">Match</th>
            <th className="px-3 py-2 text-left font-medium">Play</th>
            <th className="px-3 py-2 text-right font-medium">Chance</th>
            <th className="px-3 py-2 text-right font-medium">Odds</th>
            <th className="px-3 py-2 text-right font-medium">Model return</th>
            <th className="px-3 py-2 text-left font-medium">Result</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((candidate) => {
            const key = identity(candidate);
            const isOpen = expanded === key;
            const result = displayResultFor(candidate, outcomeIndex, isPastRound);
            return (
              <Fragment key={key}>
                <tr className="border-b border-border/70 last:border-0">
                  <td className="px-3 py-2.5">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setExpanded(isOpen ? null : key)}
                      className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="block text-xs text-muted-foreground">{leagueNames.get(candidate.d) ?? candidate.d}{candidate.k ? ` · ${candidate.k}` : ''}</span>
                      <span className="font-medium text-foreground">{candidate.h} v {candidate.a}</span>
                    </button>
                  </td>
                  <td className="px-3 py-2.5">{candidate.plain}</td>
                  <td className="tabular px-3 py-2.5 text-right">{pct(candidate.pc)}</td>
                  <td className="tabular px-3 py-2.5 text-right">{candidate.odds.toFixed(2)}</td>
                  <td className="tabular px-3 py-2.5 text-right">{signedPct(candidate.model_ev)}</td>
                  <td className="px-3 py-2.5">
                    {result ? (
                      <div className="flex flex-col gap-0.5">
                        <Badge variant={result.variant}>{result.label}</Badge>
                        {result.score ? <span className="tabular text-xs text-muted-foreground">{result.score}</span> : null}
                      </div>
                    ) : <span className="text-xs text-muted-foreground">–</span>}
                  </td>
                </tr>
                {isOpen ? (
                  <tr className="border-b border-border/70 bg-muted/20">
                    <td colSpan={6} className="px-4 py-3">
                      <div className="space-y-3">
                        <dl className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                          <div><dt className="inline">Fair odds </dt><dd className="tabular inline text-foreground">{candidate.fair.toFixed(2)}</dd></div>
                          <div><dt className="inline">Break-even </dt><dd className="tabular inline text-foreground">{pct(candidate.break_even)}</dd></div>
                        </dl>
                        {provenance ? <p className="text-xs text-muted-foreground">{provenance}</p> : null}
                        <EvidenceDetails date={date} candidate={candidate} />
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
