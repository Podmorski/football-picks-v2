'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

import { TableCell, TableRow } from '@/components/ui/table';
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

export default function PickRow({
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
  const match = `${pick.h} v ${pick.a}`;
  const betAt = pick.min_price ?? (pick.pc ? 1 / pick.pc : null);
  return (
    <>
      <TableRow>
        <TableCell className="align-top">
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
            <span className="min-w-0">
              <span className="font-medium">{match}</span>
              <span className="block text-xs tabular-nums text-muted-foreground">{leagueText} · {pick.k ?? '—'}</span>
            </span>
          </div>
        </TableCell>
        <TableCell className="max-w-[22rem] whitespace-normal align-top">{pick.plain}</TableCell>
        <TableCell className="align-top"><ChanceBar value={pick.pc} indicatorClassName={TIER_BAR[pick.tier]} /></TableCell>
        <TableCell className="tabular-nums text-right align-top">{odds(pick.fair)}</TableCell>
        <TableCell className="tabular-nums text-right align-top">{odds(pick.est_price)}</TableCell>
        <TableCell className="text-right align-top"><BetAtPrice price={betAt} /></TableCell>
        <TableCell className="tabular-nums text-right align-top">{num(stake)}</TableCell>
        <TableCell className="align-top"><TierChip tier={pick.tier} /></TableCell>
        <TableCell className="align-top">
          <ResultBadge status={result?.st} />
          <ScoreLine ht={result?.ht} ft={result?.ft} />
        </TableCell>
      </TableRow>
      {open ? (
        <TableRow>
          <TableCell colSpan={9} className="p-2">
            <PickDetail pick={pick} date={date} />
          </TableCell>
        </TableRow>
      ) : null}
    </>
  );
}
