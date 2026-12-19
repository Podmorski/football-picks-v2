'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

import { TableCell, TableRow } from '@/components/ui/table';
import BetAtPrice from '@/components/lean/BetAtPrice';
import PickDetail from '@/components/lean/PickDetail';
import { ResultBadge, ScoreLine } from '@/components/lean/ResultBadge';
import type { DisplayPick, EnginePickResult } from '@/lib/engine';

export default function PickRow({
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
  const match = `${pick.h} v ${pick.a}`;
  const betAt = pick.min_price ?? (pick.pc ? 1 / pick.pc : null);
  return (
    <>
      <TableRow className="hover:bg-muted/50">
        <TableCell className="py-3 align-top">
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
              <span className="font-semibold">{match}</span>
              <span className="block text-xs tabular-nums text-muted-foreground">{leagueText} · {pick.k ?? '—'}</span>
            </span>
          </div>
        </TableCell>
        <TableCell className="max-w-[22rem] whitespace-normal py-3 align-top">{pick.plain}</TableCell>
        <TableCell className="py-3 text-right align-top"><BetAtPrice price={betAt} /></TableCell>
        <TableCell className="py-3 align-top">
          <ResultBadge status={result?.st} />
          <ScoreLine ht={result?.ht} ft={result?.ft} />
        </TableCell>
      </TableRow>
      {open ? (
        <TableRow>
          <TableCell colSpan={4} className="p-2">
            <PickDetail pick={pick} date={date} />
          </TableCell>
        </TableRow>
      ) : null}
    </>
  );
}
