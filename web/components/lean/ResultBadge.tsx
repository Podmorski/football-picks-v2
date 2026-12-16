import { Check, Clock3, Minus, X } from 'lucide-react';

import { cn } from '@/lib/utils';

export function ResultIcon({ status, className }: { status?: string | null; className?: string }) {
  const shared = 'h-3.5 w-3.5 shrink-0';
  if (status === 'landed') return <Check className={cn(shared, 'text-success', className)} aria-hidden />;
  if (status === 'lost') return <X className={cn(shared, 'text-destructive', className)} aria-hidden />;
  if (status === 'pending') return <Clock3 className={cn(shared, 'text-muted-foreground', className)} aria-hidden />;
  return <Minus className={cn(shared, 'text-muted-foreground', className)} aria-hidden />;
}

export function ResultBadge({ status }: { status?: string | null }) {
  const label = status === 'landed' ? 'Landed' : status === 'lost' ? 'Lost' : status === 'pending' ? 'Pending' : status === 'void' ? 'Void' : 'No result';
  return (
    <span className={cn(
      'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium',
      status === 'landed' ? 'bg-success/15 text-success' : status === 'lost' ? 'bg-destructive/15 text-destructive' : 'bg-muted text-muted-foreground',
    )}>
      <ResultIcon status={status} />{label}
    </span>
  );
}

export function ScoreLine({ ht, ft }: { ht?: string | null; ft?: string | null }) {
  if (!ht && !ft) return null;
  return (
    <span className="block text-xs tabular-nums text-muted-foreground">
      {ht ? `HT ${ht}` : 'HT —'}{ft ? ` · FT ${ft}` : ' · FT —'}
    </span>
  );
}
