import { useEffect, useRef } from 'react';
import { NavLink } from 'react-router-dom';
import { codex, familiarPath, type FamiliarPage } from './codex';
import { inkOf } from './bits';
import { useMarks } from './hooks';

const HOMES = [
  { name: 'Home', slug: null as string | null, familiars: codex.familiars.filter((f) => f.home === null) },
  ...codex.places.map((p) => ({
    name: p.short,
    slug: p.slug as string | null,
    familiars: codex.familiars.filter((f) => f.home === p.id),
  })),
];

function Befriended(): JSX.Element | null {
  const marks = useMarks();
  if (!marks) return null;
  return (
    <p className="cx-count">
      {codex.starters.length + marks.tamed.size} of {codex.familiars.length} befriended
    </p>
  );
}

function Face({ page }: { page: FamiliarPage }): JSX.Element {
  const tamed = useMarks()?.tamed.has(page.id);
  return (
    <NavLink to={familiarPath(page)} className="cx-face" style={inkOf(page.element)} title={page.name}>
      <img src={page.portrait} alt={page.name} width={56} height={56} />
      {tamed && (
        <span className="cx-face-mark">
          <span className="cx-unseen">, befriended</span>
        </span>
      )}
    </NavLink>
  );
}

/** Wide screens: everything in the book, always beside it. */
export function ContentsColumn(): JSX.Element {
  return (
    <nav className="cx-contents" aria-label="Codex contents">
      <p className="cx-contents-title">Codex</p>
      <Befriended />
      {HOMES.map((home) => (
        <section key={home.name}>
          <h2>{home.name}</h2>
          <div className="cx-faces">
            {home.familiars.map((f) => (
              <Face key={f.id} page={f} />
            ))}
          </div>
        </section>
      ))}
      <ul className="cx-chapters">
        <li>
          <NavLink to="/codex/combos">Combos</NavLink>
        </li>
        <li>
          <NavLink to="/codex/powers">Power-ups</NavLink>
        </li>
        <li>
          <span>Places</span>
          <ul>
            {codex.places.map((p) => (
              <li key={p.id}>
                <NavLink to={`/codex/places/${p.slug}`}>{p.name}</NavLink>
              </li>
            ))}
          </ul>
        </li>
      </ul>
    </nav>
  );
}

function Strip({
  label,
  current,
  children,
}: {
  label: string;
  current: string;
  children: React.ReactNode;
}): JSX.Element {
  const strip = useRef<HTMLElement>(null);
  useEffect(() => {
    const bar = strip.current;
    const here = bar?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!bar || !here) return;
    const left = here.offsetLeft - (bar.clientWidth - here.offsetWidth) / 2;
    const quiet = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    bar.scrollTo({ left, behavior: quiet ? 'auto' : 'smooth' });
  }, [current]);
  return (
    <nav ref={strip} className="cx-strip" aria-label={label}>
      {children}
    </nav>
  );
}

/** Narrow screens: the chapters, and a strip of what is in this one that stays in reach. */
export function ContentsStrip({ chapter, path }: { chapter: string; path: string }): JSX.Element {
  return (
    <>
      <nav className="cx-tabs" aria-label="Codex chapters">
        {[
          ['familiars', 'Familiars'],
          ['combos', 'Combos'],
          ['powers', 'Power-ups'],
          ['places', 'Places'],
        ].map(([id, name]) => (
          <NavLink key={id} to={`/codex/${id}`}>
            {name}
          </NavLink>
        ))}
      </nav>
      {chapter === 'familiars' && (
        <Strip label="Familiars" current={path}>
          {HOMES.map((home) => (
            <div key={home.name} className="cx-strip-home">
              <span>{home.name}</span>
              {home.familiars.map((f) => (
                <Face key={f.id} page={f} />
              ))}
            </div>
          ))}
        </Strip>
      )}
      {chapter === 'places' && (
        <Strip label="Places" current={path}>
          {codex.places.map((p) => (
            <NavLink key={p.id} className="cx-strip-place" to={`/codex/places/${p.slug}`}>
              {p.name}
            </NavLink>
          ))}
        </Strip>
      )}
      <div className="cx-strip-count">
        <Befriended />
      </div>
    </>
  );
}
