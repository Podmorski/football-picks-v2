import { Layers, ShieldCheck, Sparkles } from 'lucide-react';

import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ResultBadge, ResultIcon } from '@/components/lean/ResultBadge';
import BetAtPrice from '@/components/lean/BetAtPrice';
import type { EngineTicket, EngineTicketOutcome } from '@/lib/engine';
import { cn } from '@/lib/utils';

const THEMES: Record<string, { border: string; icon: string; progress: string; iconNode: typeof ShieldCheck }> = {
  Sure: {
    border: 'border-t-success',
    icon: 'bg-success/15 text-success',
    progress: 'bg-success',
    iconNode: ShieldCheck,
  },
  Medium: {
    border: 'border-t-blue-500',
    icon: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
    progress: 'bg-blue-500',
    iconNode: Layers,
  },
  Lucky: {
    border: 'border-t-amber-500',
    icon: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
    progress: 'bg-amber-500',
    iconNode: Sparkles,
  },
};

function pct(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : `${(value * 100).toFixed(1)}%`;
}

function money(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : value.toFixed(2);
}

export default function BetSlip({ ticket, outcome }: { ticket: EngineTicket; outcome?: EngineTicketOutcome }) {
  const theme = THEMES[ticket.type] ?? THEMES.Medium;
  const Icon = theme.iconNode;
  const legs = ticket.legs ?? [];

  return (
    <Card className={cn('h-full gap-3 overflow-hidden border-t-4 py-4', theme.border)}>
      <CardHeader className="px-4 pb-0">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className={cn('grid h-9 w-9 place-items-center rounded-lg', theme.icon)}>
              <Icon className="h-4 w-4" aria-hidden />
            </span>
            <div>
              <CardTitle className="text-base">{ticket.type}</CardTitle>
              <p className="text-xs text-muted-foreground">
                {ticket.status === 'available' ? `${legs.length} leg${legs.length === 1 ? '' : 's'}` : 'No bet'}
              </p>
            </div>
          </div>
          {ticket.status === 'available'
            ? <ResultBadge status={outcome?.status ?? 'pending'} />
            : <Badge variant="outline">Unavailable</Badge>}
        </div>
      </CardHeader>
      <CardContent className="space-y-3 px-4">
        {ticket.status === 'available' ? (
          <>
            <ul className="space-y-2">
              {legs.map((leg, index) => {
                const status = outcome?.leg_statuses[index] ?? 'pending';
                return (
                  <li key={`${leg.d}|${leg.m}`} className="flex items-start gap-2 text-sm">
                    <span
                      className={cn(
                        'mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full',
                        status === 'landed' ? 'bg-success/15 text-success'
                          : status === 'lost' ? 'bg-destructive/15 text-destructive'
                            : status === 'pending' ? 'bg-warning/15 text-warning'
                              : 'bg-muted text-muted-foreground',
                      )}
                    >
                      <ResultIcon status={status} />
                      <span className="sr-only">{status}</span>
                    </span>
                    <span className="min-w-0">
                      <span className="block font-medium leading-tight">{leg.h} v {leg.a}</span>
                      <span className="block text-xs text-muted-foreground">{leg.plain}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Combined chance</span>
                <span className="tabular-nums font-medium">{pct(ticket.combined_chance)}</span>
              </div>
              <Progress value={(ticket.combined_chance ?? 0) * 100} indicatorClassName={theme.progress} />
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Bet at</span>
              <BetAtPrice price={ticket.min_price ?? (ticket.combined_chance ? 1 / ticket.combined_chance : null)} />
            </div>
            <dl className="grid grid-cols-3 gap-2 border-t pt-3 text-xs">
              <div><dt className="text-muted-foreground">Est. odds</dt><dd className="tabular-nums font-medium">{money(ticket.est_odds)}</dd></div>
              <div><dt className="text-muted-foreground">Stake</dt><dd className="tabular-nums font-medium">{money(ticket.stake)}</dd></div>
              <div><dt className="text-muted-foreground">Return</dt><dd className="tabular-nums font-medium">{money(outcome?.return)}</dd></div>
            </dl>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{ticket.reason ?? 'No combination fits the rules.'}</p>
        )}
      </CardContent>
    </Card>
  );
}
