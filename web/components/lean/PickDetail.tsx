import MatchStats from '@/components/MatchStats';
import BetAtPrice from '@/components/lean/BetAtPrice';
import type { EnginePick } from '@/lib/engine';

function pct(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : `${(value * 100).toFixed(1)}%`;
}

function odds(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : value.toFixed(2);
}

function num(value: number | null | undefined, digits = 2): string {
  return value === null || value === undefined ? '—' : value.toFixed(digits);
}

export default function PickDetail({ pick, date }: { pick: EnginePick; date: string }) {
  const checks = pick.checks as Record<string, Record<string, unknown>>;
  const form = pick.form;
  const betAt = pick.min_price ?? (pick.pc ? 1 / pick.pc : null);
  return (
    <div className="grid gap-4 pt-3 lg:grid-cols-2">
      <div className="space-y-3 text-xs">
        {pick.focus ? <p className="font-medium text-foreground">Model checks (info only)</p> : null}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
          <dt className="text-muted-foreground">Chance</dt><dd className="tabular-nums">{pct(pick.pc)}</dd>
          <dt className="text-muted-foreground">Fair odds</dt><dd className="tabular-nums">{odds(pick.fair)}</dd>
          <dt className="text-muted-foreground">Est. price</dt><dd className="tabular-nums">{odds(pick.est_price)}</dd>
          <dt className="text-muted-foreground">Bet at</dt><dd><BetAtPrice price={betAt} /></dd>
          <dt className="text-muted-foreground">Tier</dt><dd>{pick.tier}</dd>
          <dt className="text-muted-foreground">Strength</dt><dd className="tabular-nums">{num(pick.strength, 4)}</dd>
          <dt className="text-muted-foreground">League usual</dt><dd className="tabular-nums">{pct(pick.lr)}</dd>
          <dt className="text-muted-foreground">Lift</dt><dd className="tabular-nums">{num(pick.lift)}x</dd>
          <dt className="text-muted-foreground">Stand-out</dt><dd>{checks.stand_out?.pass ? 'Pass' : 'Fail'}</dd>
          <dt className="text-muted-foreground">Home record</dt><dd className="tabular-nums">{pct(pick.hr)} · n={pick.hn ?? '—'}</dd>
          <dt className="text-muted-foreground">Away record</dt><dd className="tabular-nums">{pct(pick.ar)} · n={pick.an ?? '—'}</dd>
          <dt className="text-muted-foreground">Team estimate</dt><dd className="tabular-nums">{pct(pick.te)} (dev {num(pick.dev_team, 3)})</dd>
        </dl>
        {pick.focus ? (
          <div className="space-y-1 text-muted-foreground">
            <p>Bet-type record: {pick.focus.type_diff >= 0 ? '+' : ''}{(pick.focus.type_diff * 100).toFixed(1)} pp over {pick.focus.type_n}</p>
            <p>In this league: {pick.focus.league_n > 0
              ? (pick.focus.league_diff >= 0 ? '+' : '') + (pick.focus.league_diff * 100).toFixed(1) + ' pp over ' + pick.focus.league_n
              : 'no league history'}</p>
          </div>
        ) : null}
        <p className="text-muted-foreground">{pick.summary}</p>
      </div>
      <div className="space-y-2 rounded-lg border bg-muted/20 p-3 text-xs">
        <p className="font-medium text-foreground">Form</p>
        <p className="text-muted-foreground">
          {form.available ? `Last-6 / last-12 ratio ${num(form.ratio)}x` : 'Form unavailable — neutral'}
          {form.under25_streak !== null ? ` · under-2.5 streak ${form.under25_streak}` : ''}
          {` · ${form.pass ? 'pass' : 'fail'}`}
        </p>
        {form.sides.map((side) => (
          <p key={side.side} className="tabular-nums text-muted-foreground">
            {side.side}: n6={side.n6}, n12={side.n12}, {num(side.value6)} / {num(side.value12)}, ratio {num(side.ratio)}x
          </p>
        ))}
        <p className="text-muted-foreground">{form.reason}</p>
      </div>
      <div className="lg:col-span-2">
        <MatchStats date={date} div={pick.d} home={pick.h} away={pick.a} />
      </div>
    </div>
  );
}
