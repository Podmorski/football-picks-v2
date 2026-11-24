'use client';

import MatchStats from '@/components/MatchStats';
import type { V3Candidate } from '@/lib/types';

export default function EvidenceDetails({ date, candidate }: { date: string; candidate: V3Candidate }) {
  return (
    <div className="space-y-3 text-xs">
      <p className="text-muted-foreground">{candidate.evidence.note}</p>
      {candidate.parts.length > 1 ? (
        <div>
          <h4 className="font-medium text-foreground">Combination parts</h4>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">
            {candidate.parts.map((part) => <li key={part}>{part}</li>)}
          </ul>
        </div>
      ) : null}
      {candidate.evidence.summary.length > 0 ? (
        <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
          {candidate.evidence.summary.map((line) => <li key={line}>{line}</li>)}
        </ul>
      ) : null}
      {candidate.evidence.unavailable.length > 0 ? (
        <div>
          <h4 className="font-medium text-foreground">Unavailable evidence</h4>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-muted-foreground">
            {candidate.evidence.unavailable.map((line) => <li key={line}>{line}</li>)}
          </ul>
        </div>
      ) : null}
      <MatchStats date={date} div={candidate.d} home={candidate.h} away={candidate.a} />
    </div>
  );
}
