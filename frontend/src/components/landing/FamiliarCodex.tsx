import { useState } from 'react';
import { Affinity, FAMILIARS } from '@arcane-familiars/game-logic';
import { affinityColor } from '@/components/game/affinity';
import AffinityChip from '@/components/game/hud/AffinityChip';
import RarityPill from '@/components/landing/RarityPill';
import { portraitFor } from '@/components/landing/landingData';

const AFFINITY_ORDER = [Affinity.Light, Affinity.Dark, Affinity.Fire, Affinity.Water, Affinity.Earth, Affinity.Wind];
const PLAYABLE = Object.values(FAMILIARS).filter((familiar) => !familiar.isBoss);
const PLAYABLE_AFFINITIES = AFFINITY_ORDER.filter((affinity) =>
  PLAYABLE.some((familiar) => familiar.affinity === affinity)
);

interface FilterPillProps {
  label: string;
  color: string;
  selected: boolean;
  onClick: () => void;
}

function FilterPill({ label, color, selected, onClick }: FilterPillProps): JSX.Element {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-body text-sm font-medium transition-colors duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary ${
        selected
          ? 'text-text-primary'
          : 'border-border bg-surface-card text-text-secondary hover:bg-surface-alt hover:text-text-primary'
      }`}
      style={selected ? { backgroundColor: `${color}22`, borderColor: `${color}66` } : undefined}
    >
      <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
      {label}
    </button>
  );
}

function FamiliarCodex(): JSX.Element {
  const [activeAffinity, setActiveAffinity] = useState<Affinity | null>(null);
  const visible = activeAffinity === null ? PLAYABLE : PLAYABLE.filter((f) => f.affinity === activeAffinity);

  return (
    <section className="bg-surface-primary py-3xl">
      <div className="mx-auto max-w-content px-md sm:px-lg">
        <h2 className="font-display text-[2rem] font-semibold leading-tight text-text-primary">Meet the familiars</h2>
        <p className="mt-sm max-w-[60ch] font-body text-base leading-relaxed text-text-secondary">
          {PLAYABLE.length} companions across {PLAYABLE_AFFINITIES.length} affinities. Each area hides a few of them.
        </p>

        <div className="mt-lg flex flex-wrap items-center gap-2" role="group" aria-label="Filter by affinity">
          <FilterPill
            label="All"
            color="#7C5CFC"
            selected={activeAffinity === null}
            onClick={() => setActiveAffinity(null)}
          />
          {PLAYABLE_AFFINITIES.map((affinity) => (
            <FilterPill
              key={affinity}
              label={Affinity[affinity]}
              color={affinityColor(Affinity[affinity])}
              selected={activeAffinity === affinity}
              onClick={() => setActiveAffinity(affinity)}
            />
          ))}
        </div>

        <ul
          key={activeAffinity ?? 'all'}
          className="mt-xl grid grid-cols-2 gap-md sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5"
        >
          {visible.map((familiar, index) => {
            const color = affinityColor(Affinity[familiar.affinity]);
            return (
              <li key={familiar.id} className="landing-pop-in" style={{ animationDelay: `${index * 20}ms` }}>
                <article className="group flex h-full flex-col overflow-hidden rounded-md border border-border bg-surface-card shadow-card transition-[transform,box-shadow] duration-200 ease-out hover:-translate-y-1 hover:shadow-card-hover">
                  <div
                    className="relative aspect-square"
                    style={{
                      background: `radial-gradient(circle at 50% 45%, ${color}33 0%, transparent 70%)`,
                    }}
                  >
                    <img
                      src={portraitFor(familiar.id)}
                      alt=""
                      width={256}
                      height={256}
                      loading="lazy"
                      decoding="async"
                      className="absolute inset-0 m-auto h-[80%] w-[80%] object-contain transition-transform duration-200 ease-out group-hover:scale-[1.06]"
                    />
                  </div>
                  <div className="flex flex-1 flex-col gap-1.5 p-md">
                    <h3 className="font-display text-[1.05rem] font-semibold leading-tight text-text-primary">
                      {familiar.name}
                    </h3>
                    <div className="mt-auto flex flex-wrap items-center gap-1.5">
                      <AffinityChip affinity={Affinity[familiar.affinity]} size="sm" unscaled />
                      <RarityPill rarity={familiar.rarity} />
                    </div>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

export default FamiliarCodex;
