import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { displayResultFor, displayTicketResult, type OutcomeRow } from '@/lib/v3/results';
import type { V3TicketPreview } from '@/lib/types';

const ORDER = ['best2', 'around3', 'around5'] as const;
const LABELS: Record<string, string> = {
  best2: 'High-probability',
  around3: '2.50–4.00 combo',
  around5: '4.00+ multi-bet',
};

function fallbackLines(ticket: V3TicketPreview): string[] {
  const construction = ticket.construction;
  const lines = [
    construction.band === 'outside' ? 'Achieved odds are outside the preferred 2.50–4.00 range.' : '',
    construction.individual_floor_relaxed ? construction.individual_floor_message : '',
    construction.overlap_relaxed ? construction.overlap_message : '',
    construction.expanded_market_attempted ? construction.expanded_market_message : '',
    construction.exact === false ? 'Search used the documented bounded approximation.' : '',
  ];
  return lines.filter(Boolean);
}

function percentage(value: number | null): string {
  return value === null ? '–' : `${(value * 100).toFixed(1)}%`;
}

export default function SuggestedCombinations({
  tickets,
  outcomeIndex,
  isPastRound,
}: {
  tickets: V3TicketPreview[];
  outcomeIndex: Map<string, OutcomeRow>;
  isPastRound: boolean;
}) {
  const ordered = [...tickets].sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
  if (ordered.length === 0) return null;
  return (
    <section className="space-y-3 border-t border-border pt-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Suggested combinations</h2>
        <p className="mt-1 text-sm text-muted-foreground">Preview suggestions only. No bankroll or tracked forward ledger is attached.</p>
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        {ordered.map((ticket) => {
          const ticketResult = displayTicketResult(ticket.legs, outcomeIndex, isPastRound);
          const fallbacks = fallbackLines(ticket);
          return (
            <Card key={ticket.type} className="min-w-0 gap-3 py-4">
              <CardHeader className="gap-2 px-4">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold">{LABELS[ticket.type] ?? ticket.label}</h3>
                  {ticketResult ? <Badge variant={ticketResult.variant}>{ticketResult.label}</Badge> : null}
                </div>
                {ticket.status === 'available' ? (
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>{ticket.legs.length} leg{ticket.legs.length === 1 ? '' : 's'}</span>
                    <span>Combined chance <strong className="tabular text-foreground">{percentage(ticket.combined_probability)}</strong></span>
                    <span>Actual odds <strong className="tabular text-foreground">{ticket.combined_odds?.toFixed(2) ?? '–'}</strong></span>
                  </div>
                ) : null}
              </CardHeader>
              <CardContent className="space-y-3 px-4">
                {ticket.status === 'unavailable' ? (
                  <p className="text-sm text-muted-foreground">{ticket.reason}</p>
                ) : (
                  <ol className="space-y-2">
                    {ticket.legs.map((leg) => {
                      const legResult = displayResultFor(leg, outcomeIndex, isPastRound);
                      return (
                        <li key={`${leg.d}|${leg.h}|${leg.a}|${leg.m}`} className="border-b border-border/60 pb-2 last:border-0 last:pb-0">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-medium">{leg.plain}</p>
                              <p className="text-xs text-muted-foreground">{leg.h} v {leg.a}</p>
                            </div>
                            {legResult ? <Badge variant={legResult.variant}>{legResult.label}</Badge> : null}
                          </div>
                          <p className="tabular mt-1 text-xs text-muted-foreground">Chance {percentage(leg.pc)} · Odds {leg.odds.toFixed(2)}</p>
                        </li>
                      );
                    })}
                  </ol>
                )}
                {fallbacks.length > 0 ? (
                  <details className="text-xs text-muted-foreground">
                    <summary className="cursor-pointer font-medium underline decoration-border underline-offset-4">Technical details</summary>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {fallbacks.map((line) => <li key={line}>{line}</li>)}
                    </ul>
                  </details>
                ) : null}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
