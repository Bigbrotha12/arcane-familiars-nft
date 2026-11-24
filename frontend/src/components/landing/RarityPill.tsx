import { Rarity } from '@arcane-familiars/game-logic';

const RARITY_STYLES: Record<Rarity, string> = {
  [Rarity.Common]: 'bg-surface-alt text-text-muted',
  [Rarity.Uncommon]: 'bg-teal/15 text-teal',
  [Rarity.Rare]: 'bg-accent/15 text-accent',
  [Rarity.Legendary]: 'bg-pink/15 text-pink',
};

interface RarityPillProps {
  rarity: Rarity;
  className?: string;
}

function RarityPill({ rarity, className = '' }: RarityPillProps): JSX.Element {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 font-body text-[11px] font-medium leading-tight ${RARITY_STYLES[rarity]} ${className}`}
    >
      {Rarity[rarity]}
    </span>
  );
}

export default RarityPill;
