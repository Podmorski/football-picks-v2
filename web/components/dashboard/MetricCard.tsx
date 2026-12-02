import { Card, CardDescription, CardHeader } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export default function MetricCard({
  label,
  value,
  hint,
  delta,
  className,
}: {
  label: string;
  value: string;
  hint?: string;
  delta?: { value: number; suffix?: string };
  className?: string;
}) {
  const tone = delta
    ? delta.value > 0
      ? 'text-success'
      : delta.value < 0
        ? 'text-destructive'
        : 'text-muted-foreground'
    : '';
  return (
    <Card className={cn('gap-1 py-4 shadow-xs', className)}>
      <CardHeader className="gap-1 px-4">
        <CardDescription>{label}</CardDescription>
        <div className="tabular-nums text-2xl font-semibold tracking-tight">{value}</div>
        {delta ? (
          <p className={cn('tabular-nums text-xs', tone)}>
            {delta.value > 0 ? '+' : ''}{delta.value.toFixed(2)}{delta.suffix ?? ''} vs previous
          </p>
        ) : null}
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </CardHeader>
    </Card>
  );
}
