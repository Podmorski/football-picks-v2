'use client';

import {
  Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';

export type BankPoint = { date: string; label: string; bankroll: number; net: number };

function BankTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: BankPoint }> }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-lg border border-border bg-card p-2 text-xs shadow-sm">
      <p className="font-medium">{point.date}</p>
      <p className="tabular-nums text-muted-foreground">Bankroll {point.bankroll.toFixed(2)}</p>
      <p className={point.net >= 0 ? 'tabular-nums text-success' : 'tabular-nums text-destructive'}>
        Net {point.net > 0 ? '+' : ''}{point.net.toFixed(2)}
      </p>
    </div>
  );
}

export default function BankChart({ points }: { points: BankPoint[] }) {
  if (points.length < 2) return null;

  return (
    <figure className="rounded-2xl border border-border bg-card p-4" role="img" aria-label="Engine bankroll by round">
      <div className="h-60 w-full text-muted-foreground">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id="bankFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.35} />
                <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="currentColor" strokeOpacity={0.12} strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 11, fill: 'currentColor' }}
              tickLine={false}
              axisLine={{ strokeOpacity: 0.2 }}
              minTickGap={16}
            />
            <YAxis
              domain={['auto', 'auto']}
              tick={{ fontSize: 11, fill: 'currentColor' }}
              tickLine={false}
              axisLine={false}
              width={56}
              tickFormatter={(value: number) => value.toFixed(0)}
            />
            <Tooltip content={<BankTooltip />} cursor={{ stroke: 'var(--border)' }} />
            <ReferenceLine
              y={1000}
              stroke="var(--muted-foreground)"
              strokeDasharray="4 4"
              label={{ value: '1,000', position: 'insideTopLeft', fill: 'var(--muted-foreground)', fontSize: 11 }}
            />
            <Area
              type="monotone"
              dataKey="bankroll"
              stroke="var(--chart-2)"
              strokeWidth={2}
              fill="url(#bankFill)"
              dot={{ r: 2, fill: 'var(--chart-2)' }}
              activeDot={{ r: 3 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
