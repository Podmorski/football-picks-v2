'use client';

import {
  Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';

export type LearningPoint = { tier: string; residual: number; n: number };

function LearningTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: LearningPoint }> }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-lg border border-border bg-card p-2 text-xs shadow-sm">
      <p className="font-medium">{point.tier}</p>
      <p className="tabular-nums text-muted-foreground">Actual − predicted {(point.residual * 100).toFixed(2)} pp</p>
      <p className="tabular-nums text-muted-foreground">Cohort n {point.n}</p>
    </div>
  );
}

export default function LearningChart({ points }: { points: LearningPoint[] }) {
  if (points.length === 0) return null;

  return (
    <div className="h-44 w-full text-muted-foreground">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="currentColor" strokeOpacity={0.12} strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="tier" tick={{ fontSize: 11, fill: 'currentColor' }} tickLine={false} axisLine={false} />
          <YAxis
            tick={{ fontSize: 11, fill: 'currentColor' }}
            tickLine={false}
            axisLine={false}
            width={56}
            tickFormatter={(value: number) => `${(value * 100).toFixed(1)}pp`}
          />
          <Tooltip content={<LearningTooltip />} cursor={{ fill: 'var(--muted)', opacity: 0.35 }} />
          <ReferenceLine y={0} stroke="var(--muted-foreground)" strokeOpacity={0.5} />
          <Bar dataKey="residual" radius={[4, 4, 0, 0]}>
            {points.map((point) => (
              <Cell
                key={point.tier}
                fill={point.residual >= 0 ? 'var(--success)' : 'var(--destructive)'}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
