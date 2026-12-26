import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { amount, codex, familiarPath, type FamiliarPage, type StatId, type Unit } from './codex';
import { inkOf } from './bits';

const STATS: { id: StatId; label: string; unit: Unit; hint: string }[] = [
  { id: 'attack', label: 'Attack', unit: 'damage', hint: 'damage a second, hit after hit' },
  { id: 'defense', label: 'Defense', unit: '%', hint: 'less damage from every hit' },
  { id: 'speed', label: 'Speed', unit: 'm/s', hint: '' },
  { id: 'arcane', label: 'Arcane', unit: '%', hint: 'strength of the combos it sets off' },
  { id: 'health', label: 'Health', unit: 'health', hint: '' },
  { id: 'reach', label: 'Reach', unit: 'm', hint: 'of the attack' },
];

interface Tick {
  value: number;
  who: FamiliarPage[];
}

function ticksFor(stat: StatId, unit: Unit): Tick[] {
  const ticks = new Map<string, Tick>();
  for (const f of codex.familiars) {
    const key = amount(f.stats[stat], unit);
    const tick = ticks.get(key) ?? { value: f.stats[stat], who: [] };
    tick.who.push(f);
    ticks.set(key, tick);
  }
  return [...ticks.values()].sort((a, b) => a.value - b.value);
}

function StatLine({ page, stat }: { page: FamiliarPage; stat: (typeof STATS)[number] }): JSX.Element {
  const ticks = ticksFor(stat.id, stat.unit);
  const low = ticks[0]!.value;
  const high = ticks[ticks.length - 1]!.value;
  const pad = (high - low) * 0.05;
  const place = (value: number): number => ((value - low + pad) / (high - low + pad * 2)) * 100;
  const own = ticks.findIndex((t) => t.who.includes(page));
  const [open, setOpen] = useState<number | null>(null);
  const [stop, setStop] = useState(own);
  const line = useRef<HTMLDivElement>(null);
  const touched = useRef(false);
  const go = useNavigate();
  const rank = 1 + codex.familiars.filter((f) => f.stats[stat.id] > ticks[own]!.value + 1e-9).length;
  const shown = open === null ? null : ticks[open]!;

  const hint = stat.id === 'speed' ? `on foot, a dodge back in ${amount(page.dodgeBack, 's')}` : stat.hint;

  const nearest = (clientX: number): number => {
    const box = line.current!.getBoundingClientRect();
    const at = ((clientX - box.left) / box.width) * 100;
    return ticks.reduce(
      (best, t, i) => (Math.abs(place(t.value) - at) < Math.abs(place(ticks[best]!.value) - at) ? i : best),
      0
    );
  };
  const visit = (index: number): void => {
    const other = ticks[index]!.who.find((f) => f !== page);
    if (other) go(familiarPath(other));
  };
  const point = (event: PointerEvent): void => {
    touched.current = event.pointerType !== 'mouse';
    setOpen(nearest(event.clientX));
  };
  const step = (event: KeyboardEvent): void => {
    const by = { ArrowLeft: -1, ArrowRight: 1, Home: -ticks.length, End: ticks.length }[event.key];
    if (!by) return;
    event.preventDefault();
    event.stopPropagation();
    const to = Math.max(0, Math.min(ticks.length - 1, stop + by));
    setStop(to);
    line.current?.querySelectorAll('a')[to]?.focus();
  };

  return (
    <div className="cx-stat" onPointerLeave={(e) => e.pointerType === 'mouse' && setOpen(null)}>
      <div className="cx-stat-head">
        <h3>
          {stat.label} {hint && <small>{hint}</small>}
        </h3>
        <p>
          <b>{amount(ticks[own]!.value, stat.unit)}</b>
          <span className="cx-unseen">
            , number {rank} of {codex.familiars.length}
          </span>
        </p>
      </div>
      <div
        ref={line}
        className="cx-stat-line"
        role="group"
        aria-label={`${stat.label} of all ${codex.familiars.length} familiars, lowest to highest`}
        onPointerMove={(e) => e.pointerType === 'mouse' && point(e)}
        onPointerDown={point}
        onClickCapture={(e) => {
          // Before the links see it: a click means the nearest tick, a tap only asks who it is.
          // Pressing Enter on a link also clicks, without a position.
          if (e.detail === 0) return;
          e.preventDefault();
          if (!touched.current) visit(nearest(e.clientX));
        }}
        onKeyDown={step}
        onBlur={(e) => !e.currentTarget.parentElement?.contains(e.relatedTarget) && setOpen(null)}
      >
        {ticks.map((t, i) => (
          <Link
            key={t.who[0]!.id}
            to={familiarPath(t.who.find((f) => f !== page) ?? page)}
            className="cx-stat-tick"
            data-own={i === own || undefined}
            data-open={i === open || undefined}
            tabIndex={i === stop ? 0 : -1}
            style={{ left: `${place(t.value)}%`, ...inkOf(i === own ? page.element : t.who[0]!.element) }}
            aria-label={`${t.who.map((f) => f.name).join(', ')}: ${amount(t.value, stat.unit)}`}
            onFocus={(e) => {
              setStop(i);
              if (e.currentTarget.matches(':focus-visible')) setOpen(i);
            }}
          />
        ))}
      </div>
      <div className="cx-stat-foot">
        {shown ? (
          <p
            className="cx-stat-who"
            style={{ left: `${place(shown.value)}%`, '--at': place(shown.value) / 100 } as never}
          >
            {shown.who.map((f) => (
              <Link key={f.id} to={familiarPath(f)} tabIndex={-1}>
                {f.name}
              </Link>
            ))}
            <span>{amount(shown.value, stat.unit)}</span>
          </p>
        ) : (
          <>
            <span style={{ left: `${place(low)}%` }}>{amount(low)}</span>
            <span style={{ left: `${place(high)}%` }}>{amount(high)}</span>
          </>
        )}
      </div>
    </div>
  );
}

function StatLines({ page }: { page: FamiliarPage }): JSX.Element {
  return (
    <div className="cx-stats">
      {STATS.map((stat) => (
        <StatLine key={`${stat.id}-${page.id}`} page={page} stat={stat} />
      ))}
    </div>
  );
}

export default StatLines;
