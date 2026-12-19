'use client';

import { useEffect, useState } from 'react';
import { Clock3 } from 'lucide-react';

import Skeleton from '@/components/lean/Skeleton';

function londonOffsetMs(utcMs: number): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(utcMs));
  const values: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') values[part.type] = Number(part.value);
  }
  return Date.UTC(
    values.year, values.month - 1, values.day,
    values.hour, values.minute, values.second,
  ) - utcMs;
}

function londonKickoffUtc(date: string, time: string): number {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const offset = londonOffsetMs(guess);
  const target = guess - offset;
  return guess - londonOffsetMs(target);
}

export default function KickoffCountdown({ date, time }: { date: string; time: string | null }) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  if (!time) return null;
  if (now === null) return <Skeleton className="h-4 w-40" />;

  const target = londonKickoffUtc(date, time);
  const remaining = target - now;
  if (remaining <= 0) return null;

  const hours = Math.floor(remaining / 3_600_000);
  const minutes = Math.floor((remaining % 3_600_000) / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1000);

  return (
    <span className="inline-flex items-start gap-1.5 text-xs">
      <Clock3 className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="flex flex-col tabular-nums">
        <span className="whitespace-nowrap">First pick kicks off in {hours > 0 ? `${hours}h ` : ''}{minutes}m {seconds}s</span>
        <span className="whitespace-nowrap">{time} London</span>
      </span>
    </span>
  );
}
