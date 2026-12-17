'use client';

import { Cell, Pie, PieChart } from 'recharts';

export default function RoundRing({ landed, lost, void: voidCount, pending, size = 96 }: {
  landed: number;
  lost: number;
  void: number;
  pending: number;
  size?: number;
}) {
  const outcomes = [
    { name: 'Landed', value: landed, color: 'var(--chart-3)' },
    { name: 'Lost', value: lost, color: 'var(--destructive)' },
    { name: 'Void', value: voidCount, color: 'var(--chart-5)' },
    { name: 'Pending', value: pending, color: 'color-mix(in srgb, var(--muted) 65%, var(--muted-foreground))' },
  ];
  const total = landed + lost + voidCount + pending;

  return (
    <div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={landed + ' landed, ' + lost + ' lost, ' + voidCount + ' void, ' + pending + ' pending'}
    >
      <PieChart width={size} height={size}>
        <Pie data={outcomes} dataKey="value" innerRadius="70%" outerRadius="90%" stroke="none" isAnimationActive={false}>
          {outcomes.map((outcome) => <Cell key={outcome.name} fill={outcome.color} />)}
        </Pie>
      </PieChart>
      <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm font-semibold tabular-nums">
        {landed}/{total}
      </span>
    </div>
  );
}
