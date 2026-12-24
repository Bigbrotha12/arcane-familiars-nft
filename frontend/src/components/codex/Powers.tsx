import { Link, useSearchParams } from 'react-router-dom';
import { ELEMENTS, codex, familiar, familiarPath, type Element, type PowerPage, type Rarity } from './codex';
import { Drawing, Gem, inkOf } from './bits';

const RARITIES = Object.keys(codex.rarities) as Rarity[];

function Power({ power }: { power: PowerPage }): JSX.Element {
  const origin = codex.places.find((p) => p.id === power.stage);
  return (
    <li style={inkOf(power.element)}>
      <Drawing className="cx-power-icon" svg={power.icon} />
      <div>
        <h3>{power.name}</h3>
        <p>{power.description}</p>
        {(power.needs.length > 0 || power.needsElements.length > 0 || origin) && (
          <p className="cx-power-note">
            {origin && (
              <>
                Only in <Link to={`/codex/places/${origin.slug}`}>{origin.name}</Link>.{' '}
              </>
            )}
            {power.needs.length > 0 && (
              <>
                Turns up when{' '}
                {power.needs.map((id, i) => (
                  <span key={id}>
                    {i > 0 && ' and '}
                    <Link to={familiarPath(familiar(id))}>{familiar(id).name}</Link>
                  </span>
                ))}{' '}
                {power.needs.length > 1 ? 'are' : 'is'} on your team.
              </>
            )}
            {power.needsElements.length > 0 &&
              `Turns up when your team has ${power.needsElements
                .map((el) => `a ${codex.elements[el].label.toLowerCase()} familiar`)
                .join(' and ')}.`}
          </p>
        )}
      </div>
      <p className="cx-power-kind">
        <span data-rarity={power.rarity}>{codex.rarities[power.rarity]}</span>
        <span>{power.element ? codex.elements[power.element].label : 'Any element'}</span>
      </p>
    </li>
  );
}

function Powers(): JSX.Element {
  const [search, setSearch] = useSearchParams();
  const rarity = RARITIES.find((r) => r === search.get('rarity')) ?? null;
  const element = ELEMENTS.find((e) => e === search.get('element')) ?? null;
  const who = codex.familiars.find((f) => f.slug === search.get('for')) ?? null;

  const filter = (key: string, value: string | null): void => {
    const next = new URLSearchParams(search);
    if (value === null || next.get(key) === value) next.delete(key);
    else next.set(key, value);
    setSearch(next, { replace: true, preventScrollReset: true });
  };

  const shown = codex.powers.filter(
    (p) =>
      (!rarity || p.rarity === rarity) &&
      (!element || p.element === element) &&
      (!who || p.helps === null || p.helps.includes(who.id))
  );
  const groups = who
    ? [
        { title: `Made for ${who.name}`, powers: shown.filter((p) => p.helps !== null) },
        { title: 'Good for anyone', powers: shown.filter((p) => p.helps === null) },
      ]
    : [{ title: null, powers: shown }];

  return (
    <article className="cx-sheet cx-single">
      <header className="cx-name">
        <h1 tabIndex={-1}>Power-ups</h1>
        <p>After each arena you choose one of three. It stays with your team until the run ends.</p>
      </header>
      <div className="cx-filters">
        <div role="group" aria-label="Rarity">
          {RARITIES.map((r) => (
            <button
              key={r}
              type="button"
              className="cx-chip"
              aria-pressed={rarity === r}
              onClick={() => filter('rarity', r)}
            >
              {codex.rarities[r]}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Element">
          {ELEMENTS.map((el: Element) => (
            <button
              key={el}
              type="button"
              className="cx-chip"
              aria-pressed={element === el}
              onClick={() => filter('element', el)}
            >
              <Gem element={el} />
              {codex.elements[el].label}
            </button>
          ))}
        </div>
        <label>
          Helps
          <select value={who?.slug ?? ''} onChange={(e) => filter('for', e.target.value || null)}>
            <option value="">any familiar</option>
            {codex.familiars.map((f) => (
              <option key={f.id} value={f.slug}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="cx-aside" aria-live="polite">
        {shown.length === codex.powers.length ? `All ${shown.length}.` : `${shown.length} of ${codex.powers.length}.`}
        {(rarity || element || who) && (
          <button
            type="button"
            className="cx-plain"
            onClick={() => setSearch({}, { replace: true, preventScrollReset: true })}
          >
            Show all
          </button>
        )}
      </p>
      {groups.map(
        (g) =>
          g.powers.length > 0 && (
            <section key={g.title ?? 'all'}>
              {g.title && <h2>{g.title}</h2>}
              <ul className="cx-powers">
                {g.powers.map((p) => (
                  <Power key={p.id} power={p} />
                ))}
              </ul>
            </section>
          )
      )}
      {shown.length === 0 && <p>Nothing fits all of that. Try leaving one out.</p>}
    </article>
  );
}

export default Powers;
