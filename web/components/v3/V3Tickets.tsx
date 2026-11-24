'use client';

import { useEffect, useState } from 'react';

import EvidenceDetails from '@/components/v3/Evidence';
import { V3Metric, pct, signedPct } from '@/components/v3/RecommendationCard';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { loadV3Previews, loadV3Round, type V3RoundData } from '@/lib/v3/data';
import { useV3Param } from '@/lib/v3/useParam';
import type { V3RoundOption } from '@/lib/v3/rounds';
import type { V3PreviewPrivateFile, V3TicketPreview } from '@/lib/types';

type LoadState<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T };
const ORDER = ['best2', 'around3', 'around5'];

function Relaxations({ ticket }: { ticket: V3TicketPreview }) {
  const construction = ticket.construction;
  const lines = [
    construction.band_message ? `Combined odds: ${construction.band_message}.` : '',
    construction.individual_floor_relaxed ? construction.individual_floor_message : '',
    construction.overlap_relaxed ? construction.overlap_message : '',
    construction.expanded_market_attempted ? construction.expanded_market_message : '',
    construction.exact === false ? `Bounded DP disclosure: ${construction.note ?? 'exact:false; no global optimality claim'}` : '',
  ].filter(Boolean);
  return lines.length > 0 ? (
    <div className="rounded-lg border border-border bg-muted/20 px-3 py-2">
      <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Construction and fallbacks</h3>
      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
        {lines.map((line) => <li key={line}>{line}</li>)}
      </ul>
    </div>
  ) : null;
}

function TicketCard({ date, ticket }: { date: string; ticket: V3TicketPreview }) {
  if (ticket.status === 'unavailable') {
    return (
      <Card className="border-dashed">
        <CardHeader><h2 className="text-lg font-semibold">{ticket.label}</h2></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-muted-foreground">{ticket.reason}</p>
          <Relaxations ticket={ticket} />
          <p className="font-medium">Allocation unbet.</p>
        </CardContent>
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader className="gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{ticket.label}</h2>
          <Badge variant="secondary">{ticket.legs.length} leg{ticket.legs.length === 1 ? '' : 's'}</Badge>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <V3Metric label="Legs" value={String(ticket.legs.length)} />
          <V3Metric label="Combined pc" value={pct(ticket.combined_probability)} />
          <V3Metric label="Combined actual" value={ticket.combined_odds?.toFixed(2) ?? '–'} />
          <V3Metric label="Model EV" value={signedPct(ticket.model_ev)} />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <Relaxations ticket={ticket} />
        <ol className="space-y-3">
          {ticket.legs.map((leg, index) => (
            <li key={`${leg.d}|${leg.h}|${leg.a}|${leg.m}`} className="rounded-xl border border-border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs text-muted-foreground">Leg {index + 1} · {leg.d} · {leg.category}</p>
                  <h3 className="font-medium">{leg.h} v {leg.a}</h3>
                </div>
                <p className="tabular text-xs text-muted-foreground">pc {pct(leg.pc)} · fair {leg.fair.toFixed(2)} · actual {leg.odds.toFixed(2)}</p>
              </div>
              <p className="mt-1 text-sm font-medium">{leg.plain}</p>
              {leg.parts.length > 1 ? <p className="mt-1 text-xs text-muted-foreground">{leg.parts.join(' + ')}</p> : null}
              <p className="mt-2 text-xs text-muted-foreground">{leg.reason}</p>
              <details className="mt-2 rounded-lg border border-border px-3 py-1">
                <summary className="flex min-h-11 cursor-pointer items-center text-xs font-medium">Concise evidence and full match history</summary>
                <div className="pb-3 pt-1"><EvidenceDetails date={date} candidate={leg} /></div>
              </details>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

export default function V3Tickets({ defaultDate, roundOptions }: { defaultDate: string; roundOptions: V3RoundOption[] }) {
  const [roundParam, setRound] = useV3Param('round', defaultDate);
  const activeDate = /^\d{4}-\d{2}-\d{2}$/.test(roundParam) ? roundParam : defaultDate;
  const [previewState, setPreviewState] = useState<LoadState<V3PreviewPrivateFile | null>>({ status: 'loading' });
  const [roundState, setRoundState] = useState<LoadState<V3RoundData>>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    loadV3Previews()
      .then((data) => { if (!cancelled) setPreviewState({ status: 'ready', data }); })
      .catch((error: Error) => { if (!cancelled) setPreviewState({ status: 'error', message: error.message }); });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    let cancelled = false;
    if (!activeDate) {
      setRoundState({ status: 'ready', data: { rows: [], fixtures: 0 } });
      return () => { cancelled = true; };
    }
    setRoundState({ status: 'loading' });
    loadV3Round(activeDate)
      .then((data) => { if (!cancelled) setRoundState({ status: 'ready', data }); })
      .catch((error: Error) => { if (!cancelled) setRoundState({ status: 'error', message: error.message }); });
    return () => { cancelled = true; };
  }, [activeDate]);

  const preview = previewState.status === 'ready'
    ? previewState.data?.rounds.find((round) => round.round_date === activeDate) ?? null
    : null;
  const tickets = [...(preview?.tickets ?? [])].sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
  let content: React.ReactNode;
  if (previewState.status === 'loading') content = <p role="status" className="rounded-2xl border border-dashed px-4 py-8 text-sm text-muted-foreground">Loading ticket previews.</p>;
  else if (previewState.status === 'error') content = <p role="alert" className="rounded-2xl border border-dashed px-4 py-8 text-sm text-muted-foreground">Preview data fetch failure: {previewState.message}</p>;
  else if (previewState.data === null) content = <p className="rounded-2xl border border-dashed px-4 py-8 text-sm text-muted-foreground">Unpriced build: private V3 ticket previews are not embedded. No prices or filler legs are inferred.</p>;
  else if (roundState.status === 'ready' && roundState.data.fixtures === 0) content = <p className="rounded-2xl border border-dashed px-4 py-8 text-sm text-muted-foreground">No fixtures are available for this round.</p>;
  else if (!preview) content = <p className="rounded-2xl border border-dashed px-4 py-8 text-sm text-muted-foreground">No frozen price snapshot or V3 preview exists for this round.</p>;
  else content = <div className="space-y-4">{tickets.map((ticket) => <TicketCard key={ticket.type} date={activeDate} ticket={ticket} />)}</div>;

  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">V3 preview — not a frozen forward proposal or performance record.</p>
        <h1 className="text-2xl font-semibold tracking-tight">Ticket previews</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          High-probability, Around 3.00 and 5–10 constructions from the Tier-A/B pool. Expanded markets are used only
          for a ticket with no valid core construction, and every relaxation is disclosed. No retrospective profit or
          MEL stake is shown.
        </p>
      </header>
      <label className="grid max-w-sm gap-1 text-xs font-medium text-muted-foreground">
        Round
        <select aria-label="Round" className="min-h-11 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground" value={activeDate} onChange={(event) => setRound(event.target.value)}>
          {!activeDate ? <option value="">No rounds available</option> : null}
          {roundOptions.map((round) => <option key={round.date} value={round.date}>{round.label}</option>)}
        </select>
      </label>
      {roundState.status === 'error' ? <p role="alert" className="text-xs text-muted-foreground">Round data fetch failure: {roundState.message}. Frozen previews remain shown when available.</p> : null}
      {preview ? <p className="text-xs text-muted-foreground">Snapshot frozen {preview.snapshot_identity.fetched_at ?? 'time unavailable'} · {preview.policy_version}</p> : null}
      {content}
    </div>
  );
}
