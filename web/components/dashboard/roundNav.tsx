'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Info } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import {
  nextScheduledInfo,
  roundPhase,
  SCHEDULE_FACTS,
  type RoundPhase,
  type ScheduleRound,
} from '@/lib/v3/schedule';
import { cn } from '@/lib/utils';

export type NavRound = {
  date: string;
  label: string;
  kind: string;
  settled: boolean;
  fixtures?: number;
};

export type RoundNavConfig = {
  surface: string;
  rounds: NavRound[];
  schedule: ScheduleRound[];
  value: string;
  onChange: (date: string) => void;
  todayDate: string;
};

type RoundNavContextValue = {
  config: RoundNavConfig | null;
  setConfig: React.Dispatch<React.SetStateAction<RoundNavConfig | null>>;
};

const RoundNavContext = createContext<RoundNavContextValue | null>(null);

export function RoundNavProvider({ children }: { children: React.ReactNode }) {
  const [config, setConfig] = useState<RoundNavConfig | null>(null);
  return <RoundNavContext.Provider value={{ config, setConfig }}>{children}</RoundNavContext.Provider>;
}

/** Register the current surface's real rounds with the shared top-bar navigator. */
export function useRoundNav(config: RoundNavConfig | null) {
  const context = useContext(RoundNavContext);
  const key = config
    ? `${config.surface}|${config.value}|${config.rounds.map((round) => `${round.date}:${round.settled ? 1 : 0}`).join(',')}`
    : '';
  const setConfig = context?.setConfig;
  const surface = config?.surface ?? '';
  useEffect(() => {
    if (!setConfig) return;
    setConfig(config ? { ...config } : null);
    return () => setConfig((previous) => (previous && previous.surface === surface ? null : previous));
    // The serialized key captures the real round identities; the callback is read
    // from the latest render closure and is safe to hold for the same round list.
  }, [setConfig, key]);
}

function PhaseBadge({ phase }: { phase: RoundPhase }) {
  return (
    <Badge variant={phase === 'Current' ? 'outline' : 'secondary'} className="whitespace-nowrap">
      {phase}
    </Badge>
  );
}

function UpdateSheet({ today, schedule }: { today: string; schedule: ScheduleRound[] }) {
  const next = nextScheduledInfo(today, schedule);
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label="When picks update">
          <Info className="h-4 w-4" />
        </Button>
      </SheetTrigger>
      <SheetContent title="When picks update" description="Round publishing and price schedule (UTC)">
        <div className="space-y-3 text-sm">
          <ul className="space-y-2 text-muted-foreground">
            {SCHEDULE_FACTS.map((fact) => (
              <li key={fact} className="flex gap-2">
                <span aria-hidden className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-foreground/40" />
                <span>{fact}</span>
              </li>
            ))}
          </ul>
          <div className="rounded-lg border border-border bg-muted/30 p-3">
            <p className="text-xs font-medium text-muted-foreground">Next scheduled round</p>
            <p className="mt-1 font-medium">{next.label}</p>
            <p className="text-xs text-muted-foreground">{next.state}</p>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function RoundNavigator({ fallbackLabel }: { fallbackLabel?: string }) {
  const context = useContext(RoundNavContext);
  const config = context?.config ?? null;

  if (!config || config.rounds.length === 0) {
    if (!fallbackLabel) return null;
    return (
      <span className="hidden items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground sm:inline-flex">
        <span className="h-1.5 w-1.5 rounded-full bg-foreground/50" aria-hidden />
        {fallbackLabel}
      </span>
    );
  }

  const { rounds, value, onChange, todayDate, schedule } = config;
  const index = rounds.findIndex((round) => round.date === value);
  const current = index >= 0 ? rounds[index] : null;
  const previous = index > 0 ? rounds[index - 1] : null;
  const next = index >= 0 && index < rounds.length - 1 ? rounds[index + 1] : null;
  const phase = current ? roundPhase(current.date, todayDate, current.settled) : null;

  return (
    <div className="flex items-center gap-1 rounded-lg border border-border bg-card/70 px-1 py-0.5">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8"
        aria-label="Previous round"
        disabled={!previous}
        onClick={() => previous && onChange(previous.date)}
      >
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <label className="min-w-0">
        <span className="sr-only">Round</span>
        <select
          aria-label="Round"
          className="h-8 max-w-[10.5rem] truncate rounded-md border border-transparent bg-transparent px-1 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:max-w-none"
          value={current?.date ?? ''}
          onChange={(event) => onChange(event.target.value)}
        >
          {!current ? <option value="">Select round</option> : null}
          {rounds.map((round) => (
            <option key={round.date} value={round.date}>{round.label}</option>
          ))}
        </select>
      </label>
      {phase ? <PhaseBadge phase={phase} /> : null}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8"
        aria-label="Next round"
        disabled={!next}
        onClick={() => next && onChange(next.date)}
      >
        <ChevronRight className="h-4 w-4" />
      </Button>
      <UpdateSheet today={todayDate} schedule={schedule} />
    </div>
  );
}
