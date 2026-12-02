import { Check, Clock3, Minus, X } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export function ResultIcon({ status, className }: { status?: string | null; className?: string }) {
  const shared = cn('h-3.5 w-3.5 shrink-0', className);
  if (status === 'landed') return <Check className={shared} aria-hidden />;
  if (status === 'lost') return <X className={shared} aria-hidden />;
  if (status === 'pending') return <Clock3 className={cn(shared, 'text-warning')} aria-hidden />;
  return <Minus className={shared} aria-hidden />;
}

export function ResultBadge({ status }: { status?: string | null }) {
  if (status === 'landed') return <Badge variant="success"><ResultIcon status={status} />Landed</Badge>;
  if (status === 'lost') return <Badge variant="destructive"><ResultIcon status={status} />Lost</Badge>;
  if (status === 'pending') return <Badge variant="secondary"><ResultIcon status={status} />Pending</Badge>;
  if (status === 'void') return <Badge variant="secondary"><ResultIcon status={status} />Void</Badge>;
  return <Badge variant="outline"><ResultIcon status={status} />No result</Badge>;
}

export function ScoreLine({ ht, ft }: { ht?: string | null; ft?: string | null }) {
  if (!ht && !ft) return null;
  return (
    <span className="block text-xs tabular-nums text-muted-foreground">
      {ht ? `HT ${ht}` : 'HT —'}{ft ? ` · FT ${ft}` : ' · FT —'}
    </span>
  );
}
