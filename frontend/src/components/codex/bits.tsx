import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { amount, codex, familiarPath, type Element, type Fact, type FamiliarPage } from './codex';

/** Puts an element's inks within reach of the stylesheet. */
export function inkOf(element: Element | null): CSSProperties {
  const ink = element ? codex.elements[element] : { color: '#7C5CFC', dark: '#5B3FD6', pale: '#EDE7FF' };
  return { '--el': ink.color, '--el-dark': ink.dark, '--el-pale': ink.pale } as CSSProperties;
}

/** Drawings from the game's own icon set, baked into the page data. */
export function Drawing({ svg, className }: { svg: string; className: string }): JSX.Element {
  return <span className={className} aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function Gem({ element }: { element: Element }): JSX.Element {
  return <Drawing className="cx-gem" svg={codex.elements[element].gem} />;
}

export function ElementName({ element }: { element: Element }): JSX.Element {
  return (
    <span className="cx-element">
      <Gem element={element} />
      {codex.elements[element].label}
    </span>
  );
}

export function Facts({ facts }: { facts: readonly Fact[] }): JSX.Element {
  return (
    <dl className="cx-facts">
      {facts.map((f) => (
        <div key={f.label}>
          <dt>{f.label}</dt>
          <dd>
            <b>{amount(f.value, f.unit)}</b>
            {f.note && <span>{f.note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function FamiliarLink({ page, children }: { page: FamiliarPage; children?: ReactNode }): JSX.Element {
  return (
    <Link className="cx-who" to={familiarPath(page)} style={inkOf(page.element)}>
      <img src={page.portrait} alt="" width={40} height={40} loading="lazy" />
      <span>{children ?? page.name}</span>
    </Link>
  );
}

export function Tick({ label }: { label: string }): JSX.Element {
  return (
    <svg className="cx-tick" viewBox="0 0 20 20" role="img" aria-label={label}>
      <path d="M3.5 11.2 8 15.5 16.8 4.5" />
    </svg>
  );
}
