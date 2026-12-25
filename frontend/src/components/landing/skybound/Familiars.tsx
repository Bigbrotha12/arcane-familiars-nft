import { Link } from 'react-router-dom';
import { ELEMENT_STYLES, STARTERS, WILD_FAMILIARS, type SkyboundFamiliar } from './skyboundData';

function ElementTag({ element }: { element: SkyboundFamiliar['element'] }) {
  const style = ELEMENT_STYLES[element];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-body text-xs font-semibold text-text-primary"
      style={{ backgroundColor: style.pale }}
    >
      <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: style.color }} />
      {style.label}
    </span>
  );
}

function AbilityList({ familiar }: { familiar: SkyboundFamiliar }) {
  return (
    <dl className="mt-md space-y-3">
      {familiar.abilities.map((ability) => (
        <div key={ability.name} className="flex items-start gap-2.5">
          <dt className="mt-0.5 flex shrink-0 items-center gap-1.5">
            <kbd className="inline-flex h-6 w-6 items-center justify-center rounded-sm border border-border bg-surface-alt font-mono text-[0.7rem] font-semibold text-text-primary shadow-[0_2px_0_#E8E4F0]">
              {ability.key}
            </kbd>
            <span className="sr-only">{ability.name}</span>
          </dt>
          <dd className="font-body text-sm leading-relaxed text-text-secondary">
            <span className="font-semibold text-text-primary">{ability.name}.</span> {ability.description}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function StarterCard({ familiar }: { familiar: SkyboundFamiliar }) {
  const style = ELEMENT_STYLES[familiar.element];
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-lg border border-border bg-surface-card shadow-card transition-[transform,box-shadow] duration-200 ease-out hover:-translate-y-1 hover:shadow-card-hover">
      <div
        className="relative flex aspect-[4/3] items-center justify-center overflow-hidden"
        style={{ background: `radial-gradient(circle at 50% 42%, ${style.pale} 0%, ${style.pale} 48%, #FFFFFF 100%)` }}
      >
        <img
          src={familiar.portrait}
          alt={familiar.name}
          width={256}
          height={256}
          loading="lazy"
          decoding="async"
          className="h-[82%] w-auto object-contain drop-shadow-[0_10px_16px_rgba(30,27,75,0.14)]"
        />
      </div>
      <div className="flex flex-1 flex-col p-lg">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-display text-[1.5rem] font-semibold leading-tight text-text-primary">{familiar.name}</h3>
          <ElementTag element={familiar.element} />
        </div>
        <p className="mt-xs font-body text-sm font-medium text-text-secondary">{familiar.role}</p>
        <p className="mt-sm font-body text-sm leading-relaxed text-text-primary">{familiar.attack}</p>
        <AbilityList familiar={familiar} />
      </div>
    </article>
  );
}

function WildRow({ familiar }: { familiar: SkyboundFamiliar }) {
  const style = ELEMENT_STYLES[familiar.element];
  return (
    <article className="grid items-center gap-md rounded-lg border border-border bg-surface-card p-md shadow-card transition-[transform,box-shadow] duration-200 ease-out hover:-translate-y-1 hover:shadow-card-hover sm:grid-cols-[140px_1fr] sm:gap-lg sm:p-lg">
      <div
        className="mx-auto flex h-[140px] w-[140px] items-center justify-center rounded-lg"
        style={{ backgroundColor: style.pale }}
      >
        <img
          src={familiar.portrait}
          alt={familiar.name}
          width={256}
          height={256}
          loading="lazy"
          decoding="async"
          className="h-[116px] w-[116px] object-contain drop-shadow-[0_6px_10px_rgba(30,27,75,0.14)]"
        />
      </div>
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-display text-[1.35rem] font-semibold leading-tight text-text-primary">{familiar.name}</h3>
          <ElementTag element={familiar.element} />
          <span className="font-body text-sm font-medium text-text-secondary">{familiar.role}</span>
        </div>
        <p className="mt-xs font-body text-sm leading-relaxed text-text-primary">{familiar.attack}</p>
        <div className="mt-sm grid gap-x-lg sm:grid-cols-2">
          {familiar.abilities.map((ability) => (
            <div key={ability.name} className="flex items-start gap-2.5">
              <kbd className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border border-border bg-surface-alt font-mono text-[0.7rem] font-semibold text-text-primary shadow-[0_2px_0_#E8E4F0]">
                {ability.key}
              </kbd>
              <p className="font-body text-sm leading-relaxed text-text-secondary">
                <span className="font-semibold text-text-primary">{ability.name}.</span> {ability.description}
              </p>
            </div>
          ))}
        </div>
      </div>
    </article>
  );
}

function Familiars(): JSX.Element {
  return (
    <section id="familiars" className="bg-surface-primary py-3xl">
      <div className="mx-auto max-w-content px-md sm:px-lg">
        <h2 className="font-display text-[2rem] font-semibold leading-tight text-text-primary">
          Start with three. Tame three more.
        </h2>
        <p className="mt-sm max-w-[60ch] font-body text-base leading-relaxed text-text-secondary">
          Cinder Kit, Comet Pup and Ripple Drake are yours from the start. Weaken a wild familiar until it wavers, hold
          F beside it, and it fights at your side.
        </p>

        <h3 className="mt-xl font-display text-[1.35rem] font-semibold leading-tight text-text-primary">
          Your starters
        </h3>
        <div className="mt-md grid gap-md md:grid-cols-3">
          {STARTERS.map((familiar) => (
            <StarterCard key={familiar.id} familiar={familiar} />
          ))}
        </div>

        <div className="mt-2xl rounded-lg bg-surface-secondary p-md sm:p-lg">
          <h3 className="font-display text-[1.35rem] font-semibold leading-tight text-text-primary">Tame to unlock</h3>
          <p className="mt-xs max-w-[60ch] font-body text-sm leading-relaxed text-text-secondary">
            Three wild familiars live on the blighted islets. The new friend at your side when you complete a stage
            comes home with you, and you can pick it for your team.
          </p>
          <div className="mt-md grid gap-md">
            {WILD_FAMILIARS.map((familiar) => (
              <WildRow key={familiar.id} familiar={familiar} />
            ))}
          </div>
        </div>

        <p className="mt-lg max-w-[60ch] font-body text-base leading-relaxed text-text-secondary">
          More of them live further along the way. The{' '}
          <Link
            to="/codex"
            className="rounded-sm font-semibold text-accent-hover underline underline-offset-4 hover:text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
          >
            codex
          </Link>{' '}
          has a page for each, with its stats, abilities and combos.
        </p>
      </div>
    </section>
  );
}

export default Familiars;
