const TOOLTIP = 'Break-even price. Take the bet only if the bookmaker pays at least this.';

export default function BetAtPrice({ price }: { price?: number | null }) {
  if (price === null || price === undefined) return null;
  return (
    <span className="text-sm font-semibold tabular-nums text-foreground" title={TOOLTIP}>
      ≥ {price.toFixed(2)}
    </span>
  );
}
