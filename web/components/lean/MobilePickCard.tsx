'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

import { Card, CardContent } from '@/components/ui/card';
import BetAtPrice from '@/components/lean/BetAtPrice';
import ChanceBar from '@/components/lean/ChanceBar';
import PickDetail from '@/components/lean/PickDetail';
import { ResultBadge, ScoreLine } from '@/components/lean/ResultBadge';
import TierChip from '@/components/lean/TierChip';
import type { EnginePick, EnginePickResult } from '@/lib/engine';

const TIER_BAR: Record<string, string> = {
  Solid: 'bg-success',
  Value: 'bg-blue-500',
  Upside: 'bg-amber-500',
};

function odds(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : value.toFixed(2);
}

function num(value: number | null | undefined, digits = 2): string {
  return value === null || value === undefined ? '—' : value.toFixed(digits);
}

export default function MobilePickCard({
  pick,
  date,
  leagueText,
  stake,
  result,
}: {
  pick: EnginePick;
  date: string;
  leagueText: string;
  stake: number | undefined;
  result: EnginePickResult | null;
}) {
  const [open, setOpen] = useState(false);
  const betAt = pick.min_price ?? (pick.pc ? 1 / pick.pc : null);
  return (
    <Card className="gap-3 py-3">
      <CardContent className="space-y-3 px-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-1">
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={open}
              aria-label={open ? 'Collapse pick details' : 'Expand pick details'}
              className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            >
              {open ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}
            </button>
            <div>
              <p className="font-medium leading-tight">{pick.h} v {pick.a}</p>
              <p className="text-xs tabular-nums text-muted-foreground">{leagueText} · {pick.k ?? '—'}</p>
            </div>
          </div>
          <div className="text-right">
            <ResultBadge status={result?.st} />
            <ScoreLine ht={result?.ht} ft={result?.ft} />
          </div>
        </div>
        <p className="text-sm">{pick.plain}</p>
        <div className="flex items-center justify-between gap-2">
          <ChanceBar value={pick.pc} indicatorClassName={TIER_BAR[pick.tier]} />
          <TierChip tier={pick.tier} />
        </div>
        <dl className="grid grid-cols-3 gap-2 border-t pt-2 text-xs">
          <div><dt className="text-muted-foreground">Fair odds</dt><dd className="tabular-nums font-medium">{odds(pick.fair)}</dd></div>
          <div className="text-right"><dt className="text-muted-foreground">Est. price</dt><dd className="tabular-nums font-medium">{odds(pick.est_price)}</dd></div>
          <div><dt className="text-muted-foreground">Single stake</dt><dd className="tabular-nums font-medium">{num(stake)}</dd></div>
        </dl>
        <BetAtPrice price={betAt} />
        {open ? <PickDetail pick={pick} date={date} /> : null}
      </CardContent>
    </Card>
  );
}
