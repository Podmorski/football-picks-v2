'use client';

import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';

export type BankPoint = { date: string; label: string; bankroll: number; net: number | null };

function BankTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: BankPoint }> }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-lg border border-border bg-card p-2 text-xs shadow-sm">
      <p className="font-medium">{point.date}</p>
      <p className="tabular-nums text-muted-foreground">Bankroll {point.bankroll.toFixed(2)}</p>
      {point.net !== null ? (
        <p className={point.net >= 0 ? 'tabular-nums text-success' : 'tabular-nums text-destructive'}>
          Net {point.net > 0 ? '+' : ''}{point.net.toFixed(2)}
        </p>
      ) : null}
    </div>
  );
}

export default function BankChart({ points, start }: { points: BankPoint[]; start: number | null }) {
  if (points.length < 2) return null;

  return (
    <figure className="rounded-2xl border border-border bg-card p-4" role="img" aria-label="Engine bankroll by round">
      <div className="h-60 w-full text-muted-foreground">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id="bankFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.35} />
                <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 11, fill: 'currentColor' }}
              tickLine={false}
              axisLine={false}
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
            {start !== null ? <ReferenceLine
              y={start}
              stroke="var(--muted-foreground)"
              strokeDasharray="4 4"
              label={{ value: start.toFixed(2), position: 'insideTopLeft', fill: 'var(--muted-foreground)', fontSize: 11 }}
            /> : null}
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

export type RoundNetPoint = { date: string; label: string; net: number };

function RoundNetTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: RoundNetPoint }> }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-lg border border-border bg-card p-2 text-xs shadow-sm">
      <p className="font-medium">{point.date}</p>
      <p className={point.net >= 0 ? 'tabular-nums text-success' : 'tabular-nums text-destructive'}>
        Net {point.net > 0 ? '+' : ''}{point.net.toFixed(2)}
      </p>
    </div>
  );
}

export function RoundNetChart({ points }: { points: RoundNetPoint[] }) {
  return (
    <figure className="rounded-2xl border border-border bg-card p-4" role="img" aria-label="Net per round">
      <figcaption className="mb-3 text-base font-semibold">Net per round</figcaption>
      <div className="h-60 w-full text-muted-foreground">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'currentColor' }} tickLine={false} axisLine={false} minTickGap={16} />
            <YAxis tick={{ fontSize: 11, fill: 'currentColor' }} tickLine={false} axisLine={false} width={48} />
            <Tooltip content={<RoundNetTooltip />} cursor={{ fill: 'var(--muted)' }} />
            <ReferenceLine y={0} stroke="var(--muted-foreground)" />
            <Bar dataKey="net" isAnimationActive={false}>
              {points.map((point) => <Cell key={point.date} fill={point.net >= 0 ? 'var(--chart-3)' : 'var(--destructive)'} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

export function TicketOutcomeChart({ counts }: { counts: { landed: number; lost: number; void: number; pending: number } }) {
  const outcomes = [
    { name: 'Landed', value: counts.landed, color: 'var(--chart-1)' },
    { name: 'Lost', value: counts.lost, color: 'var(--chart-2)' },
    { name: 'Void', value: counts.void, color: 'var(--chart-5)' },
    { name: 'Pending', value: counts.pending, color: 'var(--chart-4)' },
  ];
  const total = outcomes.reduce((sum, outcome) => sum + outcome.value, 0);

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:justify-center">
      <div className="relative h-48 w-48 shrink-0" role="img" aria-label={String(total) + ' total tickets'}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={outcomes} dataKey="value" innerRadius="70%" outerRadius="90%" stroke="none" isAnimationActive={false}>
              {outcomes.map((outcome) => <Cell key={outcome.name} fill={outcome.color} />)}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-3xl font-bold tabular-nums">{total}</span>
          <span className="text-xs text-muted-foreground">Total tickets</span>
        </div>
      </div>
      <ul className="grid w-full grid-cols-2 gap-x-6 gap-y-2 text-sm sm:w-auto sm:grid-cols-1">
        {outcomes.map((outcome) => (
          <li key={outcome.name} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: outcome.color }} aria-hidden />
            <span className="text-muted-foreground">{outcome.name}</span>
            <span className="ml-auto font-semibold tabular-nums">{outcome.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
