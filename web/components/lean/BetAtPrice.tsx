const TOOLTIP = 'Break-even price. Take the bet only if the bookmaker pays at least this.';

export default function BetAtPrice({ minPrice }: { minPrice?: number | null }) {
  if (minPrice === null || minPrice === undefined) return null;
  return (
    <span className="text-xs tabular-nums text-muted-foreground" title={TOOLTIP}>
      Bet at ≥ {minPrice.toFixed(2)}
    </span>
  );
}
