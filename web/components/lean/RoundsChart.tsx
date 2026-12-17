'use client';

import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type RoundPoint = { label: string; landed: number; expected: number; lost: number };

function RoundsTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: RoundPoint }> }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return <div className="rounded-lg border border-border bg-card p-2 text-xs shadow-sm">
    <p className="font-medium">{point.label}</p>
    <p className="tabular-nums text-muted-foreground">Landed {point.landed}</p>
    <p className="tabular-nums text-muted-foreground">Expected {point.expected.toFixed(2)}</p>
    <p className="tabular-nums text-muted-foreground">Lost {point.lost}</p>
  </div>;
}

export default function RoundsChart({ points }: { points: RoundPoint[] }) {
  return <div className="h-60 w-full text-muted-foreground" role="img" aria-label="Landed versus expected picks by round">
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'currentColor' }} tickLine={false} axisLine={false} minTickGap={16} />
        <YAxis tick={{ fontSize: 11, fill: 'currentColor' }} tickLine={false} axisLine={false} width={40} />
        <Tooltip content={<RoundsTooltip />} cursor={{ fill: 'var(--muted)', opacity: 0.35 }} />
        <Bar dataKey="landed" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
        <Line type="monotone" dataKey="expected" stroke="var(--chart-2)" strokeWidth={2} dot={{ r: 3, fill: 'var(--chart-2)' }} />
      </ComposedChart>
    </ResponsiveContainer>
  </div>;
}
