import { useEffect, useMemo, useRef } from 'react';
import { Link, Navigate, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { PAGES, codex, familiar, familiarPath } from './codex';
import Combos from './Combos';
import { ContentsColumn, ContentsStrip } from './Contents';
import FamiliarSpread from './FamiliarSpread';
import { MarksContext, useMedia, useSavedMarks, useTitle } from './hooks';
import Places from './Places';
import Powers from './Powers';
import './codex.css';

/** The page at this address, or where to go instead. */
function pageAt(pathname: string, home: string): { page: JSX.Element } | { instead: string } {
  const [chapter, slug, extra] = pathname.split('/').filter(Boolean).slice(1);
  if (!extra) {
    if (chapter === 'familiars' && slug) {
      const page = codex.familiars.find((f) => f.slug === slug);
      return page ? { page: <FamiliarSpread page={page} /> } : { instead: familiarPath(codex.familiars[0]!) };
    }
    if (chapter === 'places') {
      const place = codex.places.find((p) => p.slug === slug);
      return place ? { page: <Places place={place} /> } : { instead: `/codex/places/${codex.places[0]!.slug}` };
    }
    if (chapter === 'combos' && !slug) return { page: <Combos /> };
    if (chapter === 'powers' && !slug) return { page: <Powers /> };
  }
  if (chapter === 'combos' || chapter === 'powers') return { instead: `/codex/${chapter}` };
  return { instead: home };
}

function Book({ path, page }: { path: string; page: JSX.Element }): JSX.Element {
  const index = PAGES.findIndex((p) => p.path === path);
  const before = PAGES[index - 1];
  const after = PAGES[index + 1];
  const wide = useMedia('(min-width: 1080px)');
  const go = useNavigate();
  const how = useNavigationType();
  const sheet = useRef<HTMLDivElement>(null);
  const shown = useRef(index);
  const turnedTo = useRef(index);
  useTitle(PAGES[index]!.title);

  useEffect(() => {
    const turn = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.target instanceof Element && event.target.closest('input, select, textarea')) return;
      const by = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
      const to = PAGES[turnedTo.current + by];
      if (!by || !to) return;
      event.preventDefault();
      turnedTo.current += by;
      go(to.path);
    };
    window.addEventListener('keydown', turn);
    return () => window.removeEventListener('keydown', turn);
  }, [go]);

  useEffect(() => {
    if (how !== 'POP') window.scrollTo(0, 0);
    // Only on arrival: later pages are handled below.
  }, []);

  useEffect(() => {
    const forward = index - shown.current;
    shown.current = index;
    turnedTo.current = index;
    const el = sheet.current;
    if (!forward || !el) return;
    if (how !== 'POP') {
      const top = el.getBoundingClientRect().top + window.scrollY - (wide ? 90 : 150);
      if (window.scrollY > top) window.scrollTo(0, Math.max(0, top));
      el.querySelector('h1')?.focus({ preventScroll: true });
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const from = Math.sign(forward) * 14;
    el.animate(
      [
        { opacity: 0.25, transform: `translateX(${from}px)` },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 190, easing: 'ease-out' }
    );
  }, [index, how, wide]);

  return (
    <div className="cx">
      <div className="cx-desk">
        {wide ? <ContentsColumn /> : <ContentsStrip chapter={path.split('/')[2]!} path={path} />}
        <div className="cx-book">
          <div ref={sheet}>{page}</div>
          <nav className="cx-turn" aria-label="Turn the page">
            {before && (
              <Link to={before.path} rel="prev">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M20 12H5m6-6.5L4.5 12l6.5 6.5" />
                </svg>
                <span>
                  <span className="cx-unseen">Previous page: </span>
                  {before.title}
                </span>
              </Link>
            )}
            {after && (
              <Link to={after.path} rel="next">
                <span>
                  <span className="cx-unseen">Next page: </span>
                  {after.title}
                </span>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 12h15m-6-6.500L19.5 12 13 18.5" />
                </svg>
              </Link>
            )}
          </nav>
        </div>
      </div>
    </div>
  );
}

function Codex(): JSX.Element {
  const { pathname } = useLocation();
  const marks = useSavedMarks();
  const home = familiarPath(familiar(marks?.team[0] ?? codex.starters[0]!));
  const path = pathname.replace(/\/+$/, '');
  const at = useMemo(() => pageAt(path, home), [path, home]);
  if ('instead' in at) return <Navigate to={at.instead} replace />;
  return (
    <MarksContext.Provider value={marks}>
      <Book path={path} page={at.page} />
    </MarksContext.Provider>
  );
}

export default Codex;
