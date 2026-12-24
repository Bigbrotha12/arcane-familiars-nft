import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ELEMENTS, codex, type ComboPage, type Element } from './codex';
import { ElementName, Facts, FamiliarLink, Gem, Tick, inkOf } from './bits';
import { useMarks } from './hooks';

const SIZE = 440;
const RADIUS = 168;

const spot = (el: Element): [number, number] => {
  const angle = (ELEMENTS.indexOf(el) / ELEMENTS.length) * Math.PI * 2 - Math.PI / 2;
  return [SIZE / 2 + Math.cos(angle) * RADIUS, SIZE / 2 + 14 + Math.sin(angle) * RADIUS];
};

const between = (a: Element, b: Element): ComboPage =>
  codex.combos.find((c) => c.elements.includes(a) && c.elements.includes(b))!;

function fromAddress(pair: string | null): ComboPage | undefined {
  const [a, b] = (pair ?? '').split('-');
  return codex.combos.find((c) => a !== b && c.elements.includes(a as Element) && c.elements.includes(b as Element));
}

function Line({
  combo,
  chosen,
  lit,
  found,
}: {
  combo: ComboPage;
  chosen: boolean;
  lit: boolean;
  found: boolean | null;
}) {
  const [a, b] = combo.elements;
  const [ax, ay] = spot(a);
  const [bx, by] = spot(b);
  const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
  return (
    <g
      className="cx-wheel-line"
      data-chosen={chosen || undefined}
      data-lit={lit || undefined}
      data-missing={found === false || undefined}
    >
      <path className="cx-wheel-ink" d={`M${ax} ${ay}L${bx} ${by}`} />
      <path className="cx-wheel-half" d={`M${ax} ${ay}L${mx} ${my}`} stroke={codex.elements[a].color} />
      <path className="cx-wheel-half" d={`M${bx} ${by}L${mx} ${my}`} stroke={codex.elements[b].color} />
    </g>
  );
}

function Combos(): JSX.Element {
  const marks = useMarks();
  const [search, setSearch] = useSearchParams();
  const [first, setFirst] = useState<Element | null>(null);
  const chosen = fromAddress(search.get('pair')) ?? codex.combos[0]!;
  const found = (c: ComboPage): boolean | null => (marks ? marks.combos.has(c.id) : null);

  const choose = (c: ComboPage): void => {
    setFirst(null);
    setSearch({ pair: c.elements.join('-') }, { replace: true, preventScrollReset: true });
  };
  const press = (el: Element): void => {
    if (first === null) setFirst(el);
    else if (first === el) setFirst(null);
    else choose(between(first, el));
  };

  return (
    <article className="cx-sheet">
      <div className="cx-opening">
        <div className="cx-leaf">
          <header className="cx-name">
            <h1 tabIndex={-1}>Combos</h1>
            <p>
              Five elements, ten lines between them. Mark an enemy with one, hit it with another, and the line lights
              up.
            </p>
          </header>
          <div className="cx-wheel">
            <svg viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
              {[...codex.combos]
                .sort((a, b) => Number(a === chosen) - Number(b === chosen))
                .map((c) => (
                  <Line
                    key={c.id}
                    combo={c}
                    chosen={c === chosen && first === null}
                    lit={first !== null && c.elements.includes(first)}
                    found={found(c)}
                  />
                ))}
              {codex.combos.map((c) => {
                const [[ax, ay], [bx, by]] = [spot(c.elements[0]), spot(c.elements[1])];
                return (
                  <path key={c.id} className="cx-wheel-touch" d={`M${ax} ${ay}L${bx} ${by}`} onClick={() => choose(c)}>
                    <title>{c.name}</title>
                  </path>
                );
              })}
            </svg>
            {ELEMENTS.map((el) => {
              const [x, y] = spot(el);
              return (
                <button
                  key={el}
                  type="button"
                  className="cx-wheel-element"
                  aria-pressed={first === null ? chosen.elements.includes(el) : first === el}
                  style={{ left: `${(x / SIZE) * 100}%`, top: `${(y / SIZE) * 100}%`, ...inkOf(el) }}
                  onClick={() => press(el)}
                >
                  <Gem element={el} />
                  {codex.elements[el].label}
                </button>
              );
            })}
          </div>
          <p className="cx-aside" aria-live="polite">
            {first === null ? 'Pick a line, or two elements.' : `${codex.elements[first].label}, and what else?`}
            {marks && first === null && ' Dashed lines are combos you have not found yet.'}
          </p>
        </div>
        <section className="cx-leaf cx-combo" aria-live="polite" key={chosen.id}>
          <h2>{chosen.name}</h2>
          <p className="cx-combo-pair">
            <ElementName element={chosen.elements[0]} /> and <ElementName element={chosen.elements[1]} />
          </p>
          {marks && (
            <p className="cx-found-mark">
              {found(chosen) ? (
                <>
                  <Tick label="" /> You have found this one.
                </>
              ) : (
                'You have not found this one yet.'
              )}
            </p>
          )}
          <p>{chosen.description}</p>
          <p>{chosen.detail}</p>
          <Facts facts={chosen.facts} />
          <h3>Who can make it</h3>
          <p>One from each side, in either order.</p>
          <div className="cx-makers">
            {chosen.elements.map((el) => (
              <ul key={el} aria-label={codex.elements[el].label}>
                {codex.familiars
                  .filter((f) => f.element === el)
                  .map((f) => (
                    <li key={f.id}>
                      <FamiliarLink page={f} />
                    </li>
                  ))}
              </ul>
            ))}
          </div>
        </section>
      </div>
      <section className="cx-all">
        <h2>All ten</h2>
        <ul>
          {codex.combos.map((c) => (
            <li key={c.id}>
              <button type="button" aria-pressed={c === chosen} onClick={() => choose(c)}>
                <Gem element={c.elements[0]} />
                <Gem element={c.elements[1]} />
                <span>{c.name}</span>
                {found(c) && <Tick label="Found" />}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </article>
  );
}

export default Combos;
