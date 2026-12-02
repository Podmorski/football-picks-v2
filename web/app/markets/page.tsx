import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import QuerySelect from '@/components/lean/QuerySelect';
import { ResultBadge, ScoreLine } from '@/components/lean/ResultBadge';
import { defaultRoundDate, readEngineBundles, readMarkets, readRoundRows } from '@/lib/engine';

function pct(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : `${(value * 100).toFixed(1)}%`;
}

function odds(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : value.toFixed(2);
}

export default async function MarketsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { index, rounds } = readEngineBundles();
  const fallback = defaultRoundDate(index, rounds);
  const requested = typeof params.round === 'string' ? params.round : null;
  const selected = rounds.find((round) => round.date === requested)
    ?? rounds.find((round) => round.date === fallback)
    ?? rounds.at(-1)
    ?? null;

  if (!selected) {
    return (
      <Card>
        <CardHeader><CardTitle>Markets</CardTitle></CardHeader>
        <CardContent><p className="text-sm text-muted-foreground">No engine round has been frozen yet.</p></CardContent>
      </Card>
    );
  }

  const markets = readMarkets();
  const marketById = new Map(markets.map((market) => [market.id, market]));
  const rows = readRoundRows(selected.date) ?? [];
  const league = typeof params.league === 'string' ? params.league : 'all';
  const group = typeof params.group === 'string' ? params.group : 'all';
  const market = typeof params.market === 'string' ? params.market : 'all';
  const min = typeof params.min === 'string' && ['any', '1.25', '1.50', '2.00'].includes(params.min)
    ? params.min
    : '1.25';

  const leagueOptions = [
    { value: 'all', label: 'All leagues' },
    ...[...new Set(rows.map((row) => row.d))].sort().map((code) => ({ value: code, label: code })),
  ];
  const groupOptions = [
    { value: 'all', label: 'All bet groups' },
    ...[...new Set(markets.map((item) => item.group))].sort().map((name) => ({ value: name, label: name })),
  ];
  const marketOptions = [
    { value: 'all', label: 'All markets' },
    ...markets
      .filter((item) => group === 'all' || item.group === group)
      .map((item) => ({ value: item.id, label: item.plain })),
  ];

  const minimum = min === 'any' ? null : Number(min);
  const filtered = rows
    .filter((row) => {
      const meta = marketById.get(row.m);
      if (!meta || row.pc === null || row.pc === undefined || row.pc <= 0) return false;
      if (league !== 'all' && row.d !== league) return false;
      if (group !== 'all' && meta.group !== group) return false;
      if (market !== 'all' && row.m !== market) return false;
      if (minimum !== null && 1 / row.pc < minimum) return false;
      return true;
    })
    .sort((a, b) => (b.pc ?? 0) - (a.pc ?? 0) || a.d.localeCompare(b.d) || a.h.localeCompare(b.h) || a.m.localeCompare(b.m));

  const roundOptions = rounds.map((round) => ({
    value: round.date,
    label: `${round.roundLabel}${round.decisionLabel === 'replayed' ? ' · Replayed' : ''}`,
  }));

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">Markets</h2>
        <p className="text-sm text-muted-foreground">{selected.roundLabel} · {filtered.length} markets shown</p>
      </div>

      <Card className="gap-3 py-4">
        <CardContent className="grid gap-3 px-4 sm:grid-cols-2 xl:grid-cols-5">
          <QuerySelect param="round" value={selected.date} options={roundOptions} label="Round" />
          <QuerySelect param="league" value={league} options={leagueOptions} label="League" />
          <QuerySelect param="group" value={group} options={groupOptions} label="Bet group" resetParams={['market']} />
          <QuerySelect param="market" value={market} options={marketOptions} label="Exact market" />
          <QuerySelect
            param="min"
            value={min}
            options={[
              { value: 'any', label: 'Any fair odds' },
              { value: '1.25', label: '1.25 fair odds' },
              { value: '1.50', label: '1.50 fair odds' },
              { value: '2.00', label: '2.00 fair odds' },
            ]}
            label="Min fair odds"
          />
        </CardContent>
      </Card>

      <Card className="gap-3 py-4">
        <CardContent className="px-2">
          {filtered.length === 0 ? (
            <p className="px-2 py-6 text-sm text-muted-foreground">No markets match these filters.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Match</TableHead>
                  <TableHead>Market</TableHead>
                  <TableHead className="text-right">Chance</TableHead>
                  <TableHead className="text-right">Fair odds</TableHead>
                  <TableHead className="text-right">League usual</TableHead>
                  <TableHead>Result</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((row) => {
                  const meta = marketById.get(row.m);
                  return (
                    <TableRow key={`${row.d}|${row.h}|${row.a}|${row.m}`}>
                      <TableCell className="align-top">
                        <span className="font-medium">{row.h} v {row.a}</span>
                        <span className="block text-xs text-muted-foreground">{row.d} · {row.k ?? '—'}</span>
                      </TableCell>
                      <TableCell className="max-w-[22rem] whitespace-normal align-top">{meta?.plain ?? row.m}</TableCell>
                      <TableCell className="tabular text-right align-top">{pct(row.pc)}</TableCell>
                      <TableCell className="tabular text-right align-top">{odds(row.pc ? 1 / row.pc : null)}</TableCell>
                      <TableCell className="tabular text-right align-top">{pct(row.lr)}</TableCell>
                      <TableCell className="align-top">
                        <ResultBadge status={row.st} />
                        <ScoreLine ht={row.ht} ft={row.ft} />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
