import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import EvidenceDetails from '@/components/v3/Evidence';
import type { V3Candidate } from '@/lib/types';

export function pct(value: number | null | undefined): string {
  return value === null || value === undefined ? '–' : `${(value * 100).toFixed(1)}%`;
}

export function signedPct(value: number | null | undefined): string {
  return value === null || value === undefined ? '–' : `${value > 0 ? '+' : ''}${(value * 100).toFixed(1)}%`;
}

export function V3Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-muted/25 px-2.5 py-2">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="tabular mt-0.5 text-sm font-semibold">{value}</div>
    </div>
  );
}

export function CandidateMetrics({ candidate }: { candidate: V3Candidate }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
      <V3Metric label="Model pc" value={pct(candidate.pc)} />
      <V3Metric label="Fair odds" value={candidate.fair.toFixed(2)} />
      <V3Metric label="Actual odds" value={candidate.odds.toFixed(2)} />
      <V3Metric label="Break-even" value={pct(candidate.break_even)} />
      <V3Metric label="Model EV" value={signedPct(candidate.model_ev)} />
    </div>
  );
}

export default function RecommendationCard({
  date,
  candidate,
  leagueName,
}: {
  date: string;
  candidate: V3Candidate;
  leagueName: string;
}) {
  return (
    <Card className="min-w-0">
      <CardHeader className="gap-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">{leagueName} · {candidate.d}{candidate.k ? ` · ${candidate.k}` : ''}</p>
            <h2 className="mt-0.5 text-lg font-semibold tracking-tight">{candidate.h} <span className="text-muted-foreground">v</span> {candidate.a}</h2>
          </div>
          <Badge variant="secondary">{candidate.category}</Badge>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Play</p>
          <p className="mt-0.5 font-medium text-foreground">{candidate.plain}</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">{candidate.m}</p>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <CandidateMetrics candidate={candidate} />
        {candidate.parts.length > 1 ? (
          <p className="text-xs text-muted-foreground">{candidate.parts.join(' + ')}</p>
        ) : null}
        <div>
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Deterministic reason</h3>
          <p className="mt-1 text-sm text-muted-foreground">{candidate.reason}</p>
        </div>
        <details className="rounded-lg border border-border px-3 py-1">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">Full evidence and match history</summary>
          <div className="pb-3 pt-1">
            <EvidenceDetails date={date} candidate={candidate} />
          </div>
        </details>
      </CardContent>
    </Card>
  );
}
