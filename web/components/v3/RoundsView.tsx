import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ticketReturn, ticketStake, type TicketCounts } from '@/lib/v3/forward';
import { displayResultFor, type OutcomeRow } from '@/lib/v3/results';
import type { NextRoundStatus, RoundStateKey } from '@/lib/v3/roundLifecycle';
import type {
  DailyBestRoundRecord, DataHealthRound, MarketMeta, ProposalRound, ProposalRoundRecord, ReconstructionRound,
} from '@/lib/types';

export type RoundFixtureView = {
  key: string;
  d: string;
  k: string;
  h: string;
  a: string;
  ht: string | null;
  ft: string | null;
  settled: boolean;
  sourcePending: boolean;
};

export type RoundView = {
  date: string;
  label: string;
  weekday: string;
  kind: string;
  stateKey: RoundStateKey;
  stateLabel: string;
  fixturesTotal: number;
  fixturesSettled: number;
  daily: DailyBestRoundRecord | null;
  proposalRecord: ProposalRoundRecord | null;
  proposalCounts: TicketCounts | null;
  reconstruction: ReconstructionRound | null;
  privateRound: ProposalRound | null;
  health: DataHealthRound | null;
  fixtures: RoundFixtureView[];
  outcomes: Map<string, OutcomeRow>;
};

function pct(value: number | null | undefined): string {
  return value === null || value === undefined ? '–' : `${(value * 100).toFixed(1)}%`;
}

function units(value: number | null | undefined): string {
  return value === null || value === undefined ? '–' : `${value > 0 ? '+' : ''}${value.toFixed(2)}`;
}

function stateVariant(key: RoundStateKey): 'secondary' | 'outline' | 'warning' {
  if (key === 'completed') return 'secondary';
  if (key === 'example') return 'outline';
  if (key === 'active' || key === 'frozen') return 'outline';
  return 'warning';
}

function reconstructionCounts(round: ReconstructionRound): { landed: number; lost: number; settled: number; pending: number; void: number; unavailable: number; notReconstructed: number } {
  const counts = { landed: 0, lost: 0, pending: 0, void: 0, unavailable: 0, notReconstructed: 0 };
  for (const proposal of round.proposals) {
    if (proposal.status === 'unavailable') { counts.unavailable += 1; continue; }
    if (proposal.settlement.status === 'not_reconstructed') { counts.notReconstructed += 1; continue; }
    if (proposal.settlement.status === 'landed') counts.landed += 1;
    else if (proposal.settlement.status === 'lost') counts.lost += 1;
    else if (proposal.settlement.status === 'void') counts.void += 1;
    else counts.pending += 1;
  }
  return { ...counts, settled: counts.landed + counts.lost + counts.void };
}

function datasetLabel(round: RoundView): string {
  if (round.kind === 'example') return 'Retrospective example';
  if (round.reconstruction) return `Published-pick reconstruction${round.reconstruction.pre_match_publication ? ' · pre-match published' : ''} · model-fair`;
  if (round.proposalRecord || round.privateRound) return `Forward frozen proposals${round.daily ? ' · Daily-best frozen picks' : ''}`;
  return 'Published round';
}

function proposalCell(round: RoundView): string {
  if (round.proposalRecord && round.proposalRecord.available === 0) return 'No proposal';
  if (round.proposalCounts) {
    return `${round.proposalCounts.landed}/${round.proposalCounts.settled} landed${round.proposalCounts.pending ? ` · ${round.proposalCounts.pending}p` : ''}${round.proposalCounts.void ? ` · ${round.proposalCounts.void}v` : ''}`;
  }
  if (round.reconstruction) {
    const counts = reconstructionCounts(round.reconstruction);
    if (counts.notReconstructed > 0 && counts.settled === 0) return 'Not reconstructed';
    return `${counts.landed}/${counts.settled} reconstructed${counts.unavailable ? ` · ${counts.unavailable} unavailable` : ''}`;
  }
  if (round.proposalRecord) return `${round.proposalRecord.settled}/${round.proposalRecord.available} settled`;
  return '—';
}

function FixtureTable({ fixtures }: { fixtures: RoundFixtureView[] }) {
  return (
    <div className="max-h-96 overflow-auto rounded-lg border border-border">
      <Table className="min-w-[34rem]">
        <TableHeader>
          <TableRow>{['Match', 'League / kickoff', 'HT', 'FT', 'State'].map((label) => <TableHead key={label}>{label}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {fixtures.map((fixture) => (
            <TableRow key={fixture.key}>
              <TableCell className="font-medium">{fixture.h} v {fixture.a}</TableCell>
              <TableCell className="text-xs text-muted-foreground">{fixture.d} · {fixture.k || '—'}</TableCell>
              <TableCell className="tabular">{fixture.ht ?? '—'}</TableCell>
              <TableCell className="tabular">{fixture.ft ?? '—'}</TableCell>
              <TableCell className="text-xs">{fixture.sourcePending ? <Badge variant="warning">SOURCE PENDING</Badge> : fixture.settled ? 'Result' : 'Pending'}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function DailyPicks({ daily, markets }: { daily: DailyBestRoundRecord; markets: Record<string, MarketMeta> }) {
  return (
    <div className="max-h-80 overflow-auto rounded-lg border border-border">
      <Table className="min-w-[34rem]">
        <TableHeader><TableRow>{['Match', 'Play', 'Chance', 'Result'].map((label) => <TableHead key={label}>{label}</TableHead>)}</TableRow></TableHeader>
        <TableBody>
          {daily.rows.map((row, index) => (
            <TableRow key={`${row.d}|${row.h}|${row.a}|${row.m}|${index}`}>
              <TableCell className="font-medium">{row.h} v {row.a}</TableCell>
              <TableCell className="text-xs">{markets[row.m]?.plain ?? row.m}</TableCell>
              <TableCell className="tabular">{pct(row.pc)}</TableCell>
              <TableCell className="text-xs">{row.st === 'pending' ? (daily.source_pending ? 'SOURCE PENDING' : 'Pending') : row.st}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function ReconstructionDetails({ reconstruction }: { reconstruction: ReconstructionRound }) {
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">{reconstruction.disclaimer}</p>
      {reconstruction.kind === 'example' && reconstruction.example_disclaimer ? <p className="text-xs text-muted-foreground">{reconstruction.example_disclaimer}</p> : null}
      <p className="text-xs text-muted-foreground">{reconstruction.pricing_note}</p>
      {reconstruction.proposals.map((proposal) => (
        <div key={proposal.type} className="rounded-lg border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-medium">{proposal.label}</p>
            <Badge variant={proposal.settlement.status === 'landed' ? 'success' : proposal.settlement.status === 'lost' ? 'destructive' : 'secondary'}>
              {proposal.settlement.status.replace('_', ' ')}
            </Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {proposal.status === 'unavailable' ? proposal.reason : `Combined chance ${pct(proposal.combined_probability)} · model-fair ${proposal.combined_fair_odds?.toFixed(2) ?? '–'}`}
          </p>
          {proposal.legs.length > 0 ? (
            <ul className="mt-2 divide-y divide-border text-xs">
              {proposal.legs.map((leg, index) => (
                <li key={`${leg.d}|${leg.h}|${leg.a}|${leg.m}`} className="flex flex-wrap items-center justify-between gap-2 py-1">
                  <span>{leg.h} v {leg.a} · {leg.label}</span>
                  <span className="text-muted-foreground">Chance {pct(leg.pc)} · Fair {leg.fair.toFixed(2)} · {proposal.settlement.leg_statuses[index] ?? '—'}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function ForwardProposalDetails({ round, markets, today }: { round: RoundView; markets: Record<string, MarketMeta>; today: string }) {
  const tickets = round.privateRound?.proposals ?? [];
  const isPast = round.date < today;
  return (
    <div className="space-y-3">
      {tickets.map((ticket) => {
        const stake = ticketStake(ticket, 'adaptive');
        const outcome = ticket.status === 'available' ? ticketReturn(ticket, round.outcomes, isPast, stake) : null;
        return (
          <div key={ticket.type} className="rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">{ticket.label}</p>
              <div className="flex items-center gap-2">
                {outcome?.result ? <Badge variant={outcome.result.variant}>{outcome.result.label}</Badge> : <Badge variant="secondary">{ticket.status === 'available' ? 'Upcoming' : 'Unavailable'}</Badge>}
                <span className="tabular text-xs text-muted-foreground">Adaptive {stake.toFixed(2)}</span>
              </div>
            </div>
            {ticket.status !== 'available' ? <p className="mt-1 text-xs text-muted-foreground">{ticket.reason || 'No valid construction is available.'}</p> : null}
            {ticket.status === 'available' ? (
              <>
                <p className="mt-1 text-xs text-muted-foreground">
                  Combined chance {pct(ticket.combined_probability)} · odds {ticket.combined_odds?.toFixed(2) ?? '–'}
                  {ticket.mel?.message ? ` · ${ticket.mel.message}` : ''}
                </p>
                <ul className="mt-2 divide-y divide-border text-xs">
                  {ticket.legs.map((leg) => {
                    const legResult = displayResultFor(leg, round.outcomes, isPast);
                    return (
                      <li key={`${leg.d}|${leg.h}|${leg.a}|${leg.m}`} className="flex flex-wrap items-center justify-between gap-2 py-1">
                        <span>{leg.h} v {leg.a} · {markets[leg.m]?.plain ?? leg.m}</span>
                        <span className="text-muted-foreground">Chance {pct(leg.pc)} · Odds {leg.odds.toFixed(2)} · {legResult?.label ?? 'Pending'}</span>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : null}
          </div>
        );
      })}
      {round.proposalRecord ? (
        <p className="text-xs text-muted-foreground">
          Adaptive ledger: staked {round.proposalRecord.mel_staked.toFixed(2)} · returned {round.proposalRecord.mel_returned.toFixed(2)} · net {units(round.proposalRecord.mel_net)}.
        </p>
      ) : null}
    </div>
  );
}

function RoundDetails({ round, markets, today }: { round: RoundView; markets: Record<string, MarketMeta>; today: string }) {
  const dailyPending = round.daily?.pending ?? 0;
  return (
    <details id={`round-${round.date}`} className="rounded-xl border border-border bg-card">
      <summary className="cursor-pointer px-4 py-3 font-medium">
        Round details — {round.label} · <span className="font-normal text-muted-foreground">{round.stateLabel}</span>
      </summary>
      <div className="space-y-4 border-t border-border px-4 py-4 text-sm">
        <p className="text-xs text-muted-foreground">{datasetLabel(round)}</p>
        {round.health && round.health.pending_fixtures > 0 ? (
          <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs">
            <p className="font-medium">{round.health.pending_fixtures} fixture{round.health.pending_fixtures === 1 ? '' : 's'} awaiting source results · {round.health.rows.pending} rows pending</p>
            <p className="mt-1 text-muted-foreground">
              Not counted as losses. Source pending sample: {round.health.pending_reasons.source_pending_sample.join(', ') || 'not listed'}.
              Unmatched {round.health.pending_reasons.unmatched_fixtures}; ambiguous {round.health.pending_reasons.ambiguous_fixtures}. Next retry {round.health.next_retry}.
            </p>
          </div>
        ) : null}
        {round.daily ? (
          <div className="space-y-2">
            <h4 className="text-sm font-semibold">Daily-best frozen picks · {round.daily.landed}/{round.daily.selected} landed{dailyPending ? ` · ${dailyPending} pending` : ''}</h4>
            <DailyPicks daily={round.daily} markets={markets} />
          </div>
        ) : null}
        {round.reconstruction ? (
          <div className="space-y-2">
            <h4 className="text-sm font-semibold">Published-pick reconstruction</h4>
            <ReconstructionDetails reconstruction={round.reconstruction} />
          </div>
        ) : null}
        {round.privateRound ? (
          <div className="space-y-2">
            <h4 className="text-sm font-semibold">Forward proposals</h4>
            <ForwardProposalDetails round={round} markets={markets} today={today} />
          </div>
        ) : round.proposalRecord ? (
          <p className="text-xs text-muted-foreground">
            Forward ticket detail is unavailable in this unpriced build. Aggregate ledger: {round.proposalRecord.available} available, {round.proposalRecord.settled} settled, {round.proposalRecord.void} void, {round.proposalRecord.pending} pending.
          </p>
        ) : null}
        {round.fixtures.length > 0 ? (
          <div className="space-y-2">
            <h4 className="text-sm font-semibold">Fixtures and HT/FT scores</h4>
            <FixtureTable fixtures={round.fixtures} />
            <p className="text-xs text-muted-foreground">HT — means the half-time score is unavailable, not 0-0.</p>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Round fixture data is unavailable.</p>
        )}
      </div>
    </details>
  );
}

export default function RoundsView({ next, rounds, markets, today }: { next: NextRoundStatus; rounds: RoundView[]; markets: Record<string, MarketMeta>; today: string }) {
  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Rounds</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Every indexed round, newest first. States use the round index, data health and the presence of frozen recommendation/proposal data.
        </p>
      </header>

      <section className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Next round</p>
            <h2 className="text-lg font-semibold">{next.label} · {next.date}</h2>
          </div>
          <Badge variant={stateVariant(next.state.key)}>{next.state.label}</Badge>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">{next.action}</p>
        {!next.published ? <p className="mt-1 text-xs text-muted-foreground">No fixtures are published for this round yet.</p> : null}
        <p className="mt-2 text-xs text-muted-foreground">Picks appear after fixtures and a usable frozen snapshot are available.</p>
      </section>

      <div className="overflow-x-auto rounded-xl border border-border">
        <Table className="min-w-[64rem]">
          <TableHeader>
            <TableRow>
              {['Round', 'State', 'Fixtures with results', 'Daily picks', 'Proposals / tickets', 'Staked', 'Net', 'Details'].map((label) => (
                <TableHead key={label}>{label}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rounds.map((round) => (
              <TableRow key={round.date}>
                <TableCell className="font-medium">{round.label}<span className="block text-xs text-muted-foreground">{round.date}</span></TableCell>
                <TableCell><Badge variant={stateVariant(round.stateKey)}>{round.stateLabel}</Badge></TableCell>
                <TableCell className="tabular">{round.fixturesSettled}/{round.fixturesTotal}</TableCell>
                <TableCell className="tabular">{round.daily ? `${round.daily.landed}/${round.daily.selected} landed` : '—'}</TableCell>
                <TableCell className="tabular">{proposalCell(round)}</TableCell>
                <TableCell className="tabular">{round.proposalRecord ? round.proposalRecord.mel_staked.toFixed(2) : '—'}</TableCell>
                <TableCell className="tabular">{round.proposalRecord ? units(round.proposalRecord.mel_net) : '—'}</TableCell>
                <TableCell><a className="text-xs font-medium text-primary underline-offset-4 hover:underline" href={`#round-${round.date}`}>View</a></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Round details</h2>
        {rounds.map((round) => <RoundDetails key={round.date} round={round} markets={markets} today={today} />)}
      </section>
    </div>
  );
}
