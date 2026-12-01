import { readIndex, readRoundIndex } from '@/lib/data';

export type V3LeagueOption = { code: string; name: string; country: string; ftOnly: boolean };
export type V3RoundOption = { date: string; label: string; kind: string; fixtures: number; settled: boolean };
export type V3PageProps = {
  defaultDate: string;
  defaultKind: string;
  todayDate: string;
  leagueOptions: V3LeagueOption[];
  roundOptions: V3RoundOption[];
};

function nextRoundDate(now: Date): Date {
  const cursor = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  for (let step = 0; step < 8; step += 1) {
    if ([0, 2, 6].includes(cursor.getUTCDay())) return cursor;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return cursor;
}

export function v3PageProps(): V3PageProps {
  const index = readRoundIndex();
  const leagueOptions = readIndex().divisions.map((division) => ({
    code: division.code,
    name: division.name,
    country: division.country,
    ftOnly: Boolean(division.ft_only),
  }));
  const seen = new Set<string>();
  const rounds = index.rounds
    .filter((round) => round.picks > 0)
    .filter((round) => {
      if (seen.has(round.date)) return false;
      seen.add(round.date);
      return true;
    })
    .map((round) => ({
      date: round.date,
      label: round.label,
      kind: round.kind,
      fixtures: Number(round.fixtures ?? 0),
      settled: Boolean(round.settled),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const next = nextRoundDate(new Date()).toISOString().slice(0, 10);
  const real = rounds.filter((round) => round.kind === 'round');
  const chosen = real.find((round) => round.date >= next) ?? real.at(-1) ?? rounds.at(-1) ?? null;
  return {
    defaultDate: chosen?.date ?? '',
    defaultKind: chosen?.kind ?? 'round',
    todayDate: new Date().toISOString().slice(0, 10),
    leagueOptions,
    roundOptions: rounds,
  };
}
