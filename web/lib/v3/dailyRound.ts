export type DailyRoundCandidate = {
  round_date: string;
  daily: { rows: unknown[] };
};

export function chooseDailyRound<T extends DailyRoundCandidate>(
  rounds: T[],
  todayDate: string,
): T | null {
  const withRecommendations = rounds
    .filter((round) => (round.daily.rows?.length ?? 0) > 0)
    .sort((a, b) => a.round_date.localeCompare(b.round_date));
  const upcoming = withRecommendations.find((round) => round.round_date >= todayDate);
  if (upcoming) return upcoming;
  const completed = [...withRecommendations].reverse().find((round) => round.round_date < todayDate);
  return completed ?? withRecommendations.at(-1) ?? null;
}
