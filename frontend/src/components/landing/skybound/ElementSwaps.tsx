import { useState } from 'react';
import swapFight from '@/assets/landing/skybound/swap-fight.webp';
import { ELEMENT_STYLES, SWAP_ELEMENTS, reactionBetween, type SkyboundElement } from './skyboundData';

function ElementPicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: SkyboundElement;
  onChange: (element: SkyboundElement) => void;
}): JSX.Element {
  return (
    <div>
      <p className="font-body text-sm font-semibold text-text-primary">{label}</p>
      <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={label}>
        {SWAP_ELEMENTS.map((element) => {
          const style = ELEMENT_STYLES[element];
          const selected = element === value;
          return (
            <button
              key={element}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(element)}
              className={`inline-flex items-center gap-1.5 rounded-full border-2 px-3.5 py-1.5 font-body text-sm font-semibold text-text-primary transition-all duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface-secondary ${
                selected ? 'border-accent shadow-card' : 'border-transparent hover:-translate-y-[1px] hover:shadow-card'
              }`}
              style={{ backgroundColor: selected ? style.pale : '#FFFFFF' }}
            >
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: style.color }} />
              {style.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ElementSwaps(): JSX.Element {
  const [first, setFirst] = useState<SkyboundElement>('fire');
  const [second, setSecond] = useState<SkyboundElement>('water');
  const reaction = reactionBetween(first, second);

  return (
    <section id="swaps" className="bg-surface-secondary py-3xl">
      <div className="mx-auto max-w-content px-md sm:px-lg">
        <div className="grid items-center gap-2xl lg:grid-cols-12 lg:gap-xl">
          <div className="lg:col-span-6">
            <h2 className="font-display text-[2rem] font-semibold leading-tight text-text-primary">
              Swap to set it off.
            </h2>
            <p className="mt-sm max-w-[54ch] font-body text-base leading-relaxed text-text-secondary">
              A hit leaves an element on the enemy. Swap to a different familiar and its element sets it off. Pick two
              elements to see what happens.
            </p>

            <div className="mt-lg space-y-4 rounded-lg border border-border bg-surface-card p-md shadow-card sm:p-lg">
              <ElementPicker label="First element" value={first} onChange={setFirst} />
              <ElementPicker label="Second element" value={second} onChange={setSecond} />

              <div
                aria-live="polite"
                className="rounded-md border border-border bg-surface-alt px-4 py-3"
                style={
                  reaction
                    ? { borderColor: ELEMENT_STYLES[first].color, backgroundColor: ELEMENT_STYLES[first].pale }
                    : undefined
                }
              >
                {reaction ? (
                  <>
                    <p className="font-display text-[1.35rem] font-semibold leading-tight text-text-primary">
                      {reaction.name}
                    </p>
                    <p className="mt-1 font-body text-base leading-relaxed text-text-primary">{reaction.description}</p>
                    <p className="mt-1 font-body text-xs font-medium text-text-primary">{reaction.rule}</p>
                  </>
                ) : (
                  <>
                    <p className="font-display text-[1.35rem] font-semibold leading-tight text-text-primary">
                      Same element
                    </p>
                    <p className="mt-1 font-body text-base leading-relaxed text-text-primary">
                      Nothing combines with itself. Pick two different elements.
                    </p>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <img
              src={swapFight}
              alt="A Gale combo pulling a group of wild familiars together"
              width={1280}
              height={720}
              loading="lazy"
              decoding="async"
              className="w-full rounded-lg border border-border shadow-card-hover"
            />
            <p className="mt-sm font-body text-sm text-text-secondary">A Gale combo, mid-fight.</p>
          </div>
        </div>
      </div>
    </section>
  );
}

export default ElementSwaps;
