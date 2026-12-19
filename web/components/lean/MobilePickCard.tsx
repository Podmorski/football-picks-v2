'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

import { Card, CardContent } from '@/components/ui/card';
import BetAtPrice from '@/components/lean/BetAtPrice';
import PickDetail from '@/components/lean/PickDetail';
import { ResultBadge, ScoreLine } from '@/components/lean/ResultBadge';
import type { DisplayPick, EnginePickResult } from '@/lib/engine';

export default function MobilePickCard({
  pick,
  date,
  leagueText,
  result,
}: {
  pick: DisplayPick;
  date: string;
  leagueText: string;
  result: Pick<EnginePickResult, 'st' | 'ht' | 'ft'> | null;
}) {
  const [open, setOpen] = useState(false);
  const betAt = pick.min_price ?? (pick.pc ? 1 / pick.pc : null);
  return (
    <Card className="gap-3 rounded-2xl border bg-card py-3">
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
              <p className="font-semibold leading-tight">{pick.h} v {pick.a}</p>
              <p className="text-xs tabular-nums text-muted-foreground">{leagueText} · {pick.k ?? '—'}</p>
            </div>
          </div>
          <div className="text-right">
            <ResultBadge status={result?.st} />
            <ScoreLine ht={result?.ht} ft={result?.ft} />
          </div>
        </div>
        <p className="text-sm">{pick.plain}</p>
        <div className="flex items-center justify-between gap-2 border-t pt-2 text-xs">
          <span className="text-muted-foreground">Take at</span>
          <BetAtPrice price={betAt} />
        </div>
        {open ? <PickDetail pick={pick} date={date} /> : null}
      </CardContent>
    </Card>
  );
}
