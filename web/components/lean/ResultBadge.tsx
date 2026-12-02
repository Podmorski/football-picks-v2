import { Badge } from '@/components/ui/badge';

export function ResultBadge({ status }: { status?: string | null }) {
  if (status === 'landed') return <Badge variant="success">Landed</Badge>;
  if (status === 'lost') return <Badge variant="destructive">Lost</Badge>;
  if (status === 'pending') return <Badge variant="secondary">Pending</Badge>;
  if (status === 'void') return <Badge variant="secondary">Void</Badge>;
  return <Badge variant="outline">No result</Badge>;
}

export function ScoreLine({ ht, ft }: { ht?: string | null; ft?: string | null }) {
  if (!ht && !ft) return null;
  return (
    <span className="block text-xs text-muted-foreground">
      {ht ? `HT ${ht}` : 'HT —'}{ft ? ` · FT ${ft}` : ' · FT —'}
    </span>
  );
}
