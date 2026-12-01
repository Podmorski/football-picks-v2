import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import EvidenceDetails from '@/components/v3/Evidence';
import type { DisplayResult } from '@/lib/v3/results';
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
    <div className="grid grid-cols-3 gap-2">
      <V3Metric label="Chance" value={pct(candidate.pc)} />
      <V3Metric label="Odds" value={candidate.odds.toFixed(2)} />
      <V3Metric label="Model return" value={signedPct(candidate.model_ev)} />
    </div>
  );
}

function shortEvidence(candidate: V3Candidate): string {
  const preferred = candidate.evidence.summary.find((line) => line.startsWith('Home venue'))
    ?? candidate.evidence.summary[0]
    ?? candidate.reason;
  const cut = preferred.indexOf('. ');
  const sentence = cut >= 0 ? preferred.slice(0, cut + 1) : preferred;
  return sentence.length > 220 ? `${sentence.slice(0, 217)}…` : sentence;
}

export default function RecommendationCard({
  date,
  candidate,
  leagueName,
  result,
  provenance,
}: {
  date: string;
  candidate: V3Candidate;
  leagueName: string;
  result?: DisplayResult | null;
  provenance?: string | null;
}) {
  return (
    <Card className="min-w-0 gap-0 py-0">
      <CardHeader className="gap-2 px-4 pb-0 pt-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">{leagueName}{candidate.k ? ` · ${candidate.k}` : ''}</p>
            <p className="mt-0.5 text-sm font-medium text-foreground">{candidate.h} <span className="text-muted-foreground">v</span> {candidate.a}</p>
          </div>
          {result ? (
            <div className="flex shrink-0 flex-col items-end gap-1">
              <Badge variant={result.variant}>{result.label}</Badge>
              {result.score ? <span className="tabular text-xs text-muted-foreground">{result.score}</span> : null}
            </div>
          ) : null}
        </div>
        <h2 className="text-lg font-semibold leading-tight tracking-tight">{candidate.plain}</h2>
      </CardHeader>
      <CardContent className="space-y-3 p-4 pt-3">
        <CandidateMetrics candidate={candidate} />
        <p className="text-sm text-muted-foreground">{shortEvidence(candidate)}</p>
        <details className="rounded-lg border border-border px-3 py-1">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">Why this pick</summary>
          <div className="space-y-3 pb-3 pt-1">
            <dl className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
              <div><dt className="inline">Fair odds </dt><dd className="tabular inline text-foreground">{candidate.fair.toFixed(2)}</dd></div>
              <div><dt className="inline">Break-even </dt><dd className="tabular inline text-foreground">{pct(candidate.break_even)}</dd></div>
            </dl>
            {provenance ? <p className="text-xs text-muted-foreground">{provenance}</p> : null}
            <EvidenceDetails date={date} candidate={candidate} />
          </div>
        </details>
      </CardContent>
    </Card>
  );
}
