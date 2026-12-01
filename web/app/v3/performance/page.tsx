import { Card } from '@/components/ui/card';
import {
  readBestBetsRecord,
  readDailyBestRecord,
  readDataHealth,
  readForwardProposals,
  readForwardValidation,
  readModel,
  readPreregistration,
  readRecord,
  readTypeBacktest,
} from '@/lib/data';
import type {
  DailyBestRecordFile,
  DataHealthFile,
  ForwardProposalsFile,
  ForwardValidationFile,
  PreregistrationFile,
} from '@/lib/types';

function pct(value: number | null | undefined): string {
  return value === null || value === undefined ? '–' : `${(value * 100).toFixed(1)}%`;
}
function signed(value: number | null | undefined): string {
  return value === null || value === undefined ? '–' : `${value > 0 ? '+' : ''}${(value * 100).toFixed(1)}%`;
}
function units(value: number | null | undefined): string {
  return value === null || value === undefined ? '–' : `${value > 0 ? '+' : ''}${value.toFixed(2)}`;
}
function interval(values: [number | null, number | null] | undefined): string {
  return !values || values[0] === null || values[1] === null ? 'Unavailable' : `${signed(values[0])} to ${signed(values[1])}`;
}
function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-border bg-muted/25 px-3 py-2">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="tabular mt-0.5 text-sm font-semibold">{value}</div>
    </div>
  );
}
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="space-y-3 border-t border-border pt-7"><h2 className="text-xl font-semibold tracking-tight">{title}</h2>{children}</section>;
}

function DailyRecord({ record }: { record: DailyBestRecordFile | null }) {
  if (!record) return <p className="text-sm text-muted-foreground">Daily-best public record unavailable in this build.</p>;
  const total = record.cumulative;
  return (
    <>
      <p className="max-w-3xl text-sm text-muted-foreground">
        Existing {record.rule_version} only. Frozen All-leagues actual-odds {record.band.low.toFixed(2)}–{record.band.high.toFixed(2)},
        one unit per pick. This is actual-price paper accounting, not fair-odds accounting or an executable-return claim.
        Preview selections are excluded.
      </p>
      <p className="text-xs text-muted-foreground">
        Marker {record.activation_marker} · activation {record.activation?.activated_round ?? 'not operational'} · frozen rounds {record.rounds.length}.
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        <Metric label="Selected" value={total.selected} /><Metric label="Landed" value={total.landed} />
        <Metric label="Lost" value={total.lost} /><Metric label="Void" value={total.void} />
        <Metric label="Pending" value={total.pending} /><Metric label="Expected landed" value={total.expected_landed_settled.toFixed(2)} />
        <Metric label="Actual-price ROI" value={signed(total.roi)} /><Metric label="Pending exposure" value={units(total.pending_exposure)} />
      </div>
      <p className="text-xs text-muted-foreground">
        Reconciliation: selected {total.selected} = landed {total.landed} + lost {total.lost} + void {total.void} + pending {total.pending}.
        Net {units(total.net)} units from {units(total.staked)} staked and {units(total.returned)} returned.
      </p>
      <div className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
        <p>Odds aggregate gate: {total.odds_aggregate_state}.</p>
        <p>Date-cluster interval gate: {total.interval_state}; 95% interval {interval(total.return_ci)}.</p>
      </div>
      {record.rounds.length === 0 ? (
        <p className="rounded-2xl border border-dashed px-4 py-6 text-sm text-muted-foreground">No activated frozen Daily-best rounds are available. Preview selections do not fill this record.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border">
          <table className="w-full min-w-[70rem] text-sm">
            <thead><tr className="bg-muted/60 text-xs text-muted-foreground">
              {['Round', 'Snapshot identity', 'State', 'Selected', 'Landed', 'Lost', 'Void', 'Pending', 'Expected', 'ROI'].map((label) => <th key={label} className="px-3 py-2 text-left font-medium">{label}</th>)}
            </tr></thead>
            <tbody>{record.rounds.map((round) => (
              <tr key={round.round_date} className="border-t">
                <td className="px-3 py-2">{round.round_date}</td>
                <td className="px-3 py-2 text-xs text-muted-foreground">{round.snapshot_identity?.fetched_at ?? 'Snapshot identity unavailable'}</td>
                <td className="px-3 py-2">{round.state}</td><td className="tabular px-3 py-2">{round.selected}</td>
                <td className="tabular px-3 py-2">{round.landed}</td><td className="tabular px-3 py-2">{round.lost}</td>
                <td className="tabular px-3 py-2">{round.void}</td><td className="tabular px-3 py-2">{round.pending}</td>
                <td className="tabular px-3 py-2">{round.expected_landed_settled.toFixed(2)}</td><td className="tabular px-3 py-2">{signed(round.roi)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {([['Market group', total.by_group], ['Odds/fallback band', total.band_split]] as const).map(([title, groups]) => (
          <div key={title} className="overflow-x-auto rounded-2xl border border-border">
            <table className="w-full text-xs">
              <caption className="px-3 py-2 text-left font-medium">{title}: n and outcomes</caption>
              <thead><tr className="bg-muted/60 text-muted-foreground">{['Segment', 'n', 'Settled', 'Landed', 'Lost', 'Void', 'Pending'].map((label) => <th key={label} className="px-2 py-1.5 text-left font-medium">{label}</th>)}</tr></thead>
              <tbody>{Object.entries(groups).map(([name, stats]) => (
                <tr key={name} className="border-t"><td className="px-2 py-1.5">{name}</td><td className="tabular px-2 py-1.5">{stats.selected}</td><td className="tabular px-2 py-1.5">{stats.settled}</td><td className="tabular px-2 py-1.5">{stats.landed}</td><td className="tabular px-2 py-1.5">{stats.lost}</td><td className="tabular px-2 py-1.5">{stats.void}</td><td className="tabular px-2 py-1.5">{stats.pending}</td></tr>
              ))}</tbody>
            </table>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Expected-versus-landed by group/band and additional actual-odds-band breakdowns are not published in this aggregate; they are unavailable here rather than inferred.
      </p>
    </>
  );
}

function ForwardRecord({ forward, validation, preregistration }: {
  forward: ForwardProposalsFile | null;
  validation: ForwardValidationFile | null;
  preregistration: PreregistrationFile | null;
}) {
  if (!forward || !validation) return <p className="text-sm text-muted-foreground">Forward-ticket public record or validation is unavailable in this build.</p>;
  return (
    <>
      <p className="max-w-3xl text-sm text-muted-foreground">
        Existing frozen {forward.construction_version} / {forward.policy_version} evaluation {forward.evaluation_id ?? 'identity unavailable'}.
        Actual pre-match prices only. Ticket previews are not proposals and are excluded from this ledger.
      </p>
      <p className="text-xs text-muted-foreground">
        Activation {forward.activation_date} · state: {forward.state} · eligible round {forward.eligible_round ?? 'unavailable'} ·
        pre-registration {preregistration ? `${preregistration.construction_version}/${preregistration.policy_version}, schema ${preregistration.proposal_schema_version}` : 'unavailable'}.
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        <Metric label="Tickets" value={forward.counts.tickets} /><Metric label="Available" value={forward.counts.available} />
        <Metric label="Flat actual ROI" value={signed(forward.results.flat.roi)} /><Metric label="MEL actual ROI" value={signed(forward.results.mel.roi)} />
        <Metric label="Validation rounds" value={validation.counts.rounds} /><Metric label="Terminal rounds" value={validation.counts.terminal_rounds} />
        <Metric label="Void frequency" value={pct(validation.counts.void_frequency)} /><Metric label="Pending frequency" value={pct(validation.counts.pending_frequency)} />
      </div>
      <p className="text-xs text-muted-foreground">Validation state: {validation.state}. {forward.results.note} Per-proposal snapshot identities are not published in this aggregate.</p>
      <div className="overflow-x-auto rounded-2xl border border-border">
        <table className="w-full min-w-[58rem] text-xs">
          <thead><tr className="bg-muted/60 text-muted-foreground">{['Policy', 'Terminal rounds', 'Actual ROI', 'ROI 95% CI', 'Mean log growth 95% CI', 'Max drawdown', 'Pending exposure'].map((label) => <th key={label} className="px-3 py-2 text-left font-medium">{label}</th>)}</tr></thead>
          <tbody>{(['flat', 'mel'] as const).map((key) => {
            const series = validation.primary[key];
            return <tr key={key} className="border-t"><td className="px-3 py-2 uppercase">{key}</td><td className="tabular px-3 py-2">{series.terminal_rounds}</td><td className="tabular px-3 py-2">{signed(series.roi)}</td><td className="tabular px-3 py-2">{interval(series.bootstrap.roi_ci)}</td><td className="tabular px-3 py-2">{interval(series.bootstrap.log_growth_ci)}</td><td className="tabular px-3 py-2">{pct(series.maximum_drawdown)}</td><td className="tabular px-3 py-2">{units(series.unresolved_exposure)}</td></tr>;
          })}</tbody>
        </table>
      </div>
      <div className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
        <p>Sample gate: N* {validation.power.n_star ?? 'unavailable'} — {validation.power.reason ?? 'no published reason'}.</p>
        <p>Bootstrap: {validation.bootstrap.unit}, {validation.bootstrap.resamples} resamples, seed {validation.bootstrap.seed}.</p>
        <p>Evidence: {validation.evidence.rule}; positive={String(validation.evidence.positive)}, inconclusive={String(validation.evidence.inconclusive)}.</p>
        <p>Safety: max drawdown {pct(validation.safety.maximum_drawdown)}; review={String(validation.safety.drawdown_review)}; stop adaptive={String(validation.safety.stop_adaptive)}.</p>
      </div>
      <p className="text-xs text-muted-foreground">Fair-odds ROI is not substituted into this actual-price record. Exploratory policy returns remain descriptive and are not preview results.</p>
    </>
  );
}

function DataHealth({ health }: { health: DataHealthFile | null }) {
  if (!health) return <p className="text-sm text-muted-foreground">Data-health public record unavailable.</p>;
  if (health.unsettled_rounds.length === 0) return <p className="text-sm text-muted-foreground">No unsettled indexed rounds or data-health failures are listed in the public record.</p>;
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">Latest football-data result date: {health.latest_football_data_result_date ?? 'unavailable'}.</p>
      {health.unsettled_rounds.map((round) => (
        <Card key={round.date} className="p-4 text-xs">
          <h3 className="text-sm font-semibold">{round.label} · {round.date}</h3>
          <p className="mt-1 text-muted-foreground">Fixtures settled {round.settled_fixtures}/{round.fixtures}; pending fixtures {round.pending_fixtures}. Rows settled {round.rows.settled}/{round.rows.total}; pending {round.rows.pending}.</p>
          <p className="mt-1 text-muted-foreground">Sources: football-data {round.sources.football_data_rows} rows, API-Football {round.sources.api_football_rows}, unknown {round.sources.unknown_rows}. Next retry: {round.next_retry}.</p>
          <p className="mt-1 text-muted-foreground">Source-pending fixtures {round.pending_reasons.source_pending_fixtures}; unmatched {round.pending_reasons.unmatched_fixtures}; ambiguous {round.pending_reasons.ambiguous_fixtures}. {round.fallback.reason ?? 'No fallback reason published.'}</p>
        </Card>
      ))}
    </div>
  );
}

export default function V3PerformancePage() {
  const daily = readDailyBestRecord();
  const forward = readForwardProposals();
  const validation = readForwardValidation();
  const preregistration = readPreregistration();
  const record = readRecord();
  const model = readModel();
  const health = readDataHealth();
  const legacy = readBestBetsRecord();
  const typeBacktest = readTypeBacktest();
  const calibration = record?.calibration.overall.bins.filter((bin) => bin.n > 0) ?? [];

  return (
    <div className="space-y-7">
      <header className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Existing public records · no separate preview cohort</p>
        <h1 className="text-2xl font-semibold tracking-tight">Performance and calibration</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          V3 Daily and ticket previews are explicitly excluded from every record below. Nothing on this page measures
          or implies preview performance. Actual-price paper ROI and fair-odds research accounting are separated.
        </p>
      </header>
      <Section title="Current Daily-best forward actual-price record"><DailyRecord record={daily} /></Section>
      <Section title="Current forward-ticket record and validation"><ForwardRecord forward={forward} validation={validation} preregistration={preregistration} /></Section>
      <Section title="Calibration and reliability — existing walk-forward model record">
        <p className="text-sm text-muted-foreground">Held-out seasons {model?.backtest.seasons[0] ?? 'unavailable'}–{model?.backtest.seasons.at(-1) ?? ''}; {model?.backtest.fixtures.toLocaleString('en-GB') ?? 'unavailable'} fixtures. These bins calibrate the shared model; they are not preview outcomes.</p>
        {calibration.length === 0 ? <p className="text-sm text-muted-foreground">Calibration bins unavailable.</p> : (
          <div className="overflow-x-auto rounded-2xl border border-border">
            <table className="w-full text-sm">
              <thead><tr className="bg-muted/60 text-xs text-muted-foreground">{['Probability bin', 'Shown', 'Landed', 'Difference', 'n'].map((label) => <th key={label} className="px-3 py-2 text-left font-medium">{label}</th>)}</tr></thead>
              <tbody>{calibration.map((bin) => <tr key={bin.bin} className="border-t"><td className="px-3 py-1.5">{bin.bin}%</td><td className="tabular px-3 py-1.5">{pct(bin.shown)}</td><td className="tabular px-3 py-1.5">{pct(bin.landed)}</td><td className="tabular px-3 py-1.5">{bin.landed === null ? '–' : signed(bin.landed - bin.shown)}</td><td className="tabular px-3 py-1.5">{bin.n.toLocaleString('en-GB')}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </Section>
      <Section title="Data health and unavailable rounds"><DataHealth health={health} /></Section>
      <Section title="Legacy research and retrospective-example disclaimers">
        <p className="text-sm text-muted-foreground">These cohorts are retained for research only. They do not measure Daily-best-v1, frozen forward tickets or any preview selection.</p>
        {legacy ? (
          <Card className="p-4 text-sm">
            <h3 className="font-semibold">Legacy inclusive {pct(legacy.min_pc)} / fair-{legacy.min_fair?.toFixed(2) ?? '1.20'} cohort</h3>
            <p className="mt-1 text-muted-foreground">Passing {legacy.cumulative.passing}; landed {legacy.cumulative.landed}; lost {legacy.cumulative.lost}; void {legacy.cumulative.void}; pending {legacy.cumulative.pending}. This is a frozen historical selection, not current performance.</p>
            {legacy.rounds.some((round) => round.kind === 'example') ? <p className="mt-2 text-xs text-muted-foreground">Retrospective example rounds were generated after their fixtures and have no pre-match publication; they are not forward performance.</p> : null}
          </Card>
        ) : <p className="text-sm text-muted-foreground">Legacy Best-bets cohort unavailable.</p>}
        {typeBacktest ? (
          <div className="overflow-x-auto rounded-2xl border border-border">
            <table className="w-full min-w-[50rem] text-xs">
              <caption className="px-3 py-2 text-left text-muted-foreground">Legacy STRICT_checks TYPE_RULE · expected/predicted versus landed by group · fair-odds accounting, not actual-price ROI</caption>
              <thead><tr className="bg-muted/60 text-muted-foreground">{['Group', 'n', 'Predicted', 'Landed', 'Fair return', '95% date-cluster CI'].map((label) => <th key={label} className="px-3 py-2 text-left font-medium">{label}</th>)}</tr></thead>
              <tbody>{typeBacktest.groups.map((group) => <tr key={group.group} className="border-t"><td className="px-3 py-2">{group.group}</td><td className="tabular px-3 py-2">{group.picks}</td><td className="tabular px-3 py-2">{pct(group.predicted)}</td><td className="tabular px-3 py-2">{pct(group.landed)}</td><td className="tabular px-3 py-2">{signed(group.return)}</td><td className="tabular px-3 py-2">{interval(group.return_ci)}</td></tr>)}</tbody>
            </table>
          </div>
        ) : <p className="text-sm text-muted-foreground">Legacy TYPE_RULE research table unavailable.</p>}
        <p className="text-xs text-muted-foreground">Fair-odds returns are model-price accounting, never realised bookmaker returns. Retrospective reconstructions and example rounds are not frozen pre-match recommendations.</p>
      </Section>
    </div>
  );
}
