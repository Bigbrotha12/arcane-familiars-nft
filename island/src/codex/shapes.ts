import type { Diagram, Fact, Mark, Tone, Unit } from './types.ts';

export function fact(label: string, value: number, unit: Unit, note?: string): Fact {
  return note ? { label, value, unit, note } : { label, value, unit };
}

export const degrees = (radians: number): number => Math.round((radians * 180) / Math.PI);

/** A number as it reads in a sentence: at most two decimals, no trailing zeros. */
export function say(value: number): string {
  return String(Math.round(value * 100) / 100);
}

export const percent = (fraction: number): number => Math.round(fraction * 100);

const SELF: Mark = { t: 'dot', x: 0, z: 0, r: 0.45, who: 'self' };

export const foe = (x: number, z: number): Mark => ({ t: 'dot', x, z, r: 0.5, who: 'foe' });

export const measure = (x1: number, z1: number, x2: number, z2: number): Mark => ({
  t: 'measure',
  from: [x1, z1],
  to: [x2, z2],
  value: Math.hypot(x2 - x1, z2 - z1),
});

export function draw(text: string, ...marks: Mark[]): Diagram {
  return { text, marks: [...marks, SELF] };
}

export const disc = (x: number, z: number, r: number, tone: Tone): Mark => ({ t: 'disc', x, z, r, tone });

export const path = (...points: [number, number][]): Mark => ({ t: 'path', points, arrow: true });

export function lane(length: number, width: number, tone: Tone, dir = 0, endWidth = width): Mark {
  return { t: 'lane', x: 0, z: 0, dir, length, from: width, to: endWidth, tone };
}

/** An effect all around the caster. */
export function around(r: number, tone: Tone, text: string, ...more: Mark[]): Diagram {
  return draw(text, disc(0, 0, r, tone), ...more, measure(0, 0, r, 0));
}

/** An effect that lands somewhere within `range`. */
export function landsAt(range: number, r: number, tone: Tone, text: string, ...more: Mark[]): Diagram {
  return draw(
    text,
    disc(0, range, r, tone),
    path([0, 0.6], [0, range]),
    foe(-r * 0.5, range + r * 0.15),
    ...more,
    measure(-r - 0.5, 0, -r - 0.5, range),
    measure(0, range, r, range)
  );
}

/** A straight dash that hits everything within `radius` of its path. */
export function dash(length: number, radius: number, text: string, ...more: Mark[]): Diagram {
  return draw(
    text,
    { t: 'lane', x: 0, z: 0, dir: 0, length, from: radius * 2, to: radius * 2, tone: 'strike' },
    path([0, 0.6], [0, length]),
    foe(radius * 0.45, length * 0.55),
    ...more,
    measure(-radius - 0.5, 0, -radius - 0.5, length)
  );
}
