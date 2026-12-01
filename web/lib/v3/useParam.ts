'use client';

import { useEffect, useMemo, useState } from 'react';

export function useV3Param(key: string, initial: string): [string, (next: string) => void] {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    const found = new URLSearchParams(window.location.search).get(key);
    if (found !== null) setValue(found);
  }, [key]);
  function update(next: string) {
    setValue(next);
    const params = new URLSearchParams(window.location.search);
    if (next) params.set(key, next);
    else params.delete(key);
    const query = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  }
  return [value, update];
}

export type RoundParamState = {
  value: string;
  requested: string | null;
  unavailable: boolean;
  setValue: (date: string) => void;
};

function readRoundParam(key: string): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(key);
}

/**
 * Round selection backed by ?round=YYYY-MM-DD. Available rounds are surface
 * specific; a requested date that is not available is reported as unavailable
 * and the surface falls back to its own default. Nothing is invented.
 */
export function useRoundParam(
  key: string,
  available: string[],
  fallback: string,
  ready: boolean,
): RoundParamState {
  const [requested, setRequested] = useState<string | null>(null);
  useEffect(() => {
    const sync = () => setRequested(readRoundParam(key));
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [key]);

  // Once the surface knows its rounds, make the default explicit in the URL so
  // the same round survives tab navigation. A requested-but-invalid date is kept
  // in place so the unavailable state stays visible instead of being rewritten.
  useEffect(() => {
    if (!ready || requested || !fallback) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get(key) !== fallback) {
      params.set(key, fallback);
      const query = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
    }
    setRequested(fallback);
  }, [ready, requested, fallback, key]);

  const availableKey = available.join('|');
  const value = useMemo(() => {
    if (!ready) return fallback;
    if (requested && available.includes(requested)) return requested;
    return fallback;
    // availableKey captures the identities; available is a fresh array each render.
  }, [ready, requested, availableKey, fallback]);

  const unavailable = ready && Boolean(requested) && !available.includes(requested as string);

  function setValue(date: string) {
    setRequested(date || null);
    const params = new URLSearchParams(window.location.search);
    if (date) params.set(key, date);
    else params.delete(key);
    const query = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  }

  return { value, requested, unavailable, setValue };
}
