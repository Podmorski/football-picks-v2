import { Card, CardDescription, CardHeader } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export default function MetricCard({ label, value, hint, className }: { label: string; value: string; hint?: string; className?: string }) {
  return (
    <Card className={cn('gap-1 py-4 shadow-xs', className)}>
      <CardHeader className="gap-1 px-4">
        <CardDescription>{label}</CardDescription>
        <div className="tabular text-2xl font-semibold tracking-tight">{value}</div>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </CardHeader>
    </Card>
  );
}
