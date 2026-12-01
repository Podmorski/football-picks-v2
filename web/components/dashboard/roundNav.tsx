'use client';

import { createContext, useContext, useEffect, useState } from 'react';

export type NavRound = { date: string; label: string };

export type RoundNavConfig = {
  surface: string;
  rounds: NavRound[];
  value: string;
  onChange: (date: string) => void;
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

/** Register the current surface's real rounds with the shared top-bar selector. */
export function useRoundNav(config: RoundNavConfig | null) {
  const context = useContext(RoundNavContext);
  const setConfig = context?.setConfig;
  const surface = config?.surface ?? '';
  const key = config ? `${config.surface}|${config.value}|${config.rounds.map((round) => round.date).join(',')}` : '';
  useEffect(() => {
    if (!setConfig) return;
    setConfig(config ? { ...config } : null);
    return () => setConfig((previous) => (previous && previous.surface === surface ? null : previous));
    // The serialized key captures the real round identities; the callback is read
    // from the latest render closure and is safe to hold for the same round list.
  }, [setConfig, key]);
}

/** One plain round dropdown. No arrows, badges, metadata or info controls. */
export function RoundNavigator() {
  const config = useContext(RoundNavContext)?.config ?? null;
  if (!config || config.rounds.length === 0) return null;
  const known = config.rounds.some((round) => round.date === config.value);
  return (
    <div className="order-last w-full py-1 sm:order-none sm:ml-auto sm:w-auto sm:py-0">
      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className="hidden sm:inline">Round</span>
        <select
          aria-label="Round"
          className="h-8 rounded-md border border-border bg-card px-2 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          value={known ? config.value : ''}
          onChange={(event) => config.onChange(event.target.value)}
        >
          {known ? null : <option value="">Select round</option>}
          {config.rounds.map((round) => (
            <option key={round.date} value={round.date}>{round.label}</option>
          ))}
        </select>
      </label>
    </div>
  );
}
