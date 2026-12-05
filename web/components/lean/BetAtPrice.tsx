const TOOLTIP = 'Break-even price. Take the bet only if the bookmaker pays at least this.';

export default function BetAtPrice({ price }: { price?: number | null }) {
  if (price === null || price === undefined) return null;
  return (
    <span className="text-xs tabular-nums text-muted-foreground" title={TOOLTIP}>
      Bet at ≥ {price.toFixed(2)}
    </span>
  );
}
