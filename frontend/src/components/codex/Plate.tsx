import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { KNOWN_HEIGHT, amount, familiar, type BossId, type FamiliarPage, type PlayableId } from './codex';
import { GROUND, metresAcross } from './plateFrame';
import type { Beat, SpecimenStage } from './stage3d';
import { useMedia } from './hooks';

const TURN_STEP = Math.PI / 6;
/** The game's attack motions hit at two fifths of their length. */
const IMPACT = 0.4;

export interface Motion {
  label: string;
  beats: Beat[];
}

export interface Specimen {
  id: PlayableId | BossId;
  name: string;
  height: number;
  portrait: string;
  /** How high it reaches, when antlers or a crown rise far above its height. */
  reach?: number;
}

export function familiarMotions(f: FamiliarPage): Motion[] {
  const names = ['attack1', 'attack2', 'attack3'] as const;
  return [
    {
      label: 'Attack',
      beats: f.attack.steps.map((s, i) => ({
        name: names[Math.min(i, 2)]!,
        seconds: Math.max(s.windup / IMPACT, s.windup + s.strike + s.recovery),
      })),
    },
    ...f.abilities.map((a) => ({ label: a.name, beats: [a.anim] })),
    { label: 'Walk', beats: [{ name: 'walk', seconds: 3.2 }] },
    { label: 'Nap', beats: [{ name: 'sleep', seconds: 5 }] },
  ];
}

/** Asked first, so that a browser without it does not download the 3D code for nothing. */
function hasWebGL(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return gl !== null;
}

function Ruler({ height, across }: { height: number; across: number }): JSX.Element {
  const up = (metres: number): string => `${(GROUND + metres / across) * 100}%`;
  const top = Math.floor(Math.max(height, KNOWN_HEIGHT) * 10 * 1.08) / 10;
  const marks = Array.from({ length: Math.round(top * 10) + 1 }, (_, i) => i / 10);
  const compared = Math.abs(height - KNOWN_HEIGHT) > 0.005;
  return (
    <div className="cx-ruler" aria-hidden="true">
      <div className="cx-ruler-edge" style={{ bottom: up(0), height: `${(top / across) * 100}%` }} />
      {marks.map((m) => (
        <span
          key={m}
          className="cx-ruler-tick"
          data-size={Number.isInteger(m) ? 'metre' : m * 10 === 5 || m * 10 === 15 ? 'half' : undefined}
          style={{ bottom: up(m) }}
        >
          {Number.isInteger(m) && m > 0 && (m < height - 0.12 || m > height + 0.22) ? `${m} m` : null}
        </span>
      ))}
      {compared && (
        <div className="cx-ruler-known" style={{ bottom: up(KNOWN_HEIGHT) }}>
          <span>{familiar('cinderKit').name}</span>
        </div>
      )}
      <div className="cx-ruler-height" style={{ bottom: up(height) }}>
        <span>{amount(height, 'm')}</span>
      </div>
    </div>
  );
}

interface PlateProps {
  page: Specimen;
  motions: readonly Motion[];
  /** For guardians: whether to show it still under the spell. */
  held?: boolean;
  /** Buttons that belong with the motions. */
  extra?: ReactNode;
  children?: ReactNode;
}

function Plate({ page, motions, held = false, extra, children }: PlateProps): JSX.Element {
  const room = page.reach ?? page.height;
  const across = metresAcross(room);
  const still = useMedia('(prefers-reduced-motion: reduce)');
  const box = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<SpecimenStage | null>(null);
  const drag = useRef<number | null>(null);
  const [seen, setSeen] = useState(false);
  const [ready, setReady] = useState<{ stage: SpecimenStage } | null>(null);
  const [failed, setFailed] = useState(false);
  const [live, setLive] = useState<string | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let near = false;
    const update = (): void => stage.current?.setActive(near && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      near = entry!.isIntersecting;
      if (near) setSeen(true);
      update();
    });
    observer.observe(el);
    document.addEventListener('visibilitychange', update);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', update);
    };
  }, [ready]);

  useEffect(() => {
    if (!seen) return;
    let gone = false;
    let made: SpecimenStage | null = null;
    const giveUp = (): void => {
      if (gone) return;
      setFailed(true);
      setLive(null);
    };
    (hasWebGL() ? import('./stage3d') : Promise.reject(new Error('No WebGL')))
      .then(({ createStage }) => {
        if (gone || !host.current) return;
        made = createStage(host.current, still, giveUp);
        stage.current = made;
        setFailed(false);
        setReady({ stage: made });
      })
      .catch(giveUp);
    return () => {
      gone = true;
      made?.dispose();
      stage.current = null;
      setReady(null);
      setLive(null);
    };
  }, [seen, still]);

  useEffect(() => {
    if (!ready) return;
    let gone = false;
    ready.stage.show(page.id, room).then(
      () => !gone && setLive(page.id),
      () => !gone && setLive(null)
    );
    return () => {
      gone = true;
    };
  }, [ready, page.id, room]);

  useEffect(() => ready?.stage.setHeld(held), [ready, held]);

  const alive = live === page.id && !failed;

  const move = (event: PointerEvent): void => {
    if (drag.current === null) return;
    stage.current?.turn((event.clientX - drag.current) * 0.011);
    drag.current = event.clientX;
  };

  return (
    <figure className="cx-plate">
      <div ref={box} className="cx-plate-view" data-live={alive || undefined}>
        <img
          className="cx-plate-portrait"
          src={page.portrait}
          alt={`Portrait of ${page.name}`}
          width={256}
          height={256}
          style={{
            height: `${((page.height * 1.12) / across) * 100}%`,
            bottom: `${GROUND * 100 - 4}%`,
          }}
        />
        <div
          ref={host}
          className="cx-plate-stage"
          onPointerDown={(e) => {
            drag.current = e.clientX;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={move}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
        />
        <Ruler height={page.height} across={across} />
        {children}
      </div>
      <figcaption>
        {alive ? 'Drag to turn it.' : ''} {page.name} is {amount(page.height, 'm')} tall
        {page.id === 'cinderKit' ? '. The other plates use Cinder Kit as their measure.' : '.'}
      </figcaption>
      {alive && (
        <div className="cx-motions" role="group" aria-label={`Watch ${page.name} move`}>
          <button
            type="button"
            className="cx-round"
            aria-label={`Turn ${page.name} left`}
            onClick={() => stage.current?.turn(-TURN_STEP)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 9c2.5-3.6 11.5-3.6 14 1 1.6 3.5-2 6.5-7 6.5M5 3.5V9h5.5" />
            </svg>
          </button>
          <button
            type="button"
            className="cx-round"
            aria-label={`Turn ${page.name} right`}
            onClick={() => stage.current?.turn(TURN_STEP)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M19 9c-2.5-3.6-11.5-3.6-14 1-1.6 3.5 2 6.5 7 6.5M19 3.5V9h-5.5" />
            </svg>
          </button>
          {!still &&
            motions.map((m) => (
              <button key={m.label} type="button" className="cx-chip" onClick={() => stage.current?.perform(m.beats)}>
                {m.label}
              </button>
            ))}
          {extra}
        </div>
      )}
    </figure>
  );
}

export default Plate;
