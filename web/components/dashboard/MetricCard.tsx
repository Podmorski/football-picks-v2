'use client';

import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { Area, AreaChart, ResponsiveContainer, YAxis } from 'recharts';

import { Card, CardDescription, CardHeader } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export default function MetricCard({
  label,
  value,
  hint,
  delta,
  spark,
  className,
}: {
  label: string;
  value: string;
  hint?: string;
  delta?: { value: number; suffix?: string };
  spark?: number[];
  className?: string;
}) {
  const tone = delta
    ? delta.value > 0
      ? 'text-success'
      : delta.value < 0
        ? 'text-destructive'
        : 'text-muted-foreground'
    : '';
  const sparkColor = spark && spark.length > 0 && spark[spark.length - 1] < spark[0]
    ? 'var(--destructive)'
    : 'var(--success)';
  return (
    <Card className={cn('gap-1 py-4 shadow-xs', className)}>
      <CardHeader className="gap-1 px-4">
        <CardDescription>{label}</CardDescription>
        <div className="tabular-nums text-3xl font-bold tracking-tight">{value}</div>
        {delta ? (
          <p className={cn('flex items-center gap-1 tabular-nums text-xs', tone)}>
            {delta.value > 0 ? <ArrowUpRight className="h-4 w-4" aria-hidden /> : delta.value < 0 ? <ArrowDownRight className="h-4 w-4" aria-hidden /> : null}
            {delta.value > 0 ? '+' : ''}{delta.value.toFixed(2)}{delta.suffix ?? ''} vs previous
          </p>
        ) : null}
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </CardHeader>
      {spark && spark.length > 0 ? (
        <div className="mt-auto h-12 w-full px-4" aria-hidden>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={spark.map((value) => ({ value }))}>
              <YAxis hide domain={['auto', 'auto']} />
              <Area type="monotone" dataKey="value" stroke={sparkColor} fill={sparkColor} fillOpacity={0.15} dot={false} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : null}
    </Card>
  );
}
