import type { Sculpt, Vec3 } from '../forest/sculpt.ts';
import { mulberry32 } from '../noise.ts';
import type { Books } from './books.ts';
import { ARCHIVE_ISLET_DEFS, ARCHIVE_LANDMARKS, BRIDGE_WIDTH } from './layout.ts';
import type { LandmarkSpot } from './layout.ts';
import { HUES, PAINT } from './paint.ts';
import { bridgeDistance, clearHeight, onRim, rimPoints } from './places.ts';

export interface Glow {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly r: number;
  readonly hex: number;
  readonly strength: number;
  /** Lights the floor below it. */
  readonly floor?: boolean;
}

/** What a hall is furnished with, gathered into a handful of meshes. */
export interface Furniture {
  readonly sculpts: readonly Sculpt[];
  /** What stands outside the hall: it casts no shadow, or the floor would lie half in the dark. */
  readonly walls: readonly Sculpt[];
  readonly books: readonly Books[];
  readonly glows: Glow[];
}

export const CORALS = [0xe0685e, 0xe89a90, 0xe8b85e, 0xd45a78, 0xf0a070] as const;
const ROW = 1.15;

/** Frame of a prop: `side` to its right, `front` towards where it faces. */
export function frame(x: number, z: number, facing: number): (side: number, y: number, front: number) => Vec3 {
  const c = Math.cos(facing);
  const s = Math.sin(facing);
  return (side, y, front) => [x + c * front + s * side, y, z + s * front - c * side];
}
export const at = (s: LandmarkSpot, side: number, y: number, front: number): Vec3 =>
  frame(s.x, s.z, s.angle)(side, y, front);

/** A lamp under a round glass globe or a green shade. */
export function lamp(
  f: Furniture,
  islet: number,
  x: number,
  y: number,
  z: number,
  h: number,
  green: boolean,
  floor = false
): void {
  const sc = f.sculpts[islet]!;
  sc.lathe(
    [x, y, z],
    [
      [0.17, 0],
      [0.16, 0.05],
      [0.05, 0.1],
      [0.035, h - 0.14],
      [0.06, h - 0.1],
    ],
    [HUES.brass],
    { surface: PAINT.brass, segs: 8 }
  );
  if (green) {
    sc.lathe(
      [x, y + h - 0.2, z],
      [
        [0.36, 0],
        [0.33, 0.1],
        [0.2, 0.25],
        [0.07, 0.3],
        [0.001, 0.31],
      ],
      [0x2f9a72, 0x3fae80, 0x58c494],
      { segs: 12, glow: 0.45 }
    );
    sc.lathe(
      [x, y + h - 0.2, z],
      [
        [0.001, 0.02],
        [0.33, 0],
      ],
      [0xffe2a0],
      { segs: 12, glow: 0.9 }
    );
  } else {
    sc.blob([x, y + h + 0.08, z], [0.2, 0.21, 0.2], 0xffe0a4, { segs: 10, rings: 6, lump: 0, glow: 0.85 });
  }
  f.glows.push({
    x,
    y: y + h,
    z,
    r: green ? 1.25 : 1.5,
    hex: green ? 0xffe6a0 : 0xffcf80,
    strength: green ? 0.42 : 0.5,
    floor,
  });
}

export function coral(
  sc: Sculpt,
  x: number,
  y: number,
  z: number,
  size: number,
  hex: number,
  rnd: () => number,
  moss = 0
): void {
  const kind = Math.floor(rnd() * 4);
  const turn = rnd() * 6.28;
  const o = { surface: PAINT.coral, moss };
  if (kind === 0) {
    // antler coral
    for (let k = 0; k < 5; k++) {
      const a = turn + k * 1.26;
      const lean = (0.3 + 0.3 * rnd()) * size;
      const h = (0.7 + 0.4 * rnd()) * size;
      const mid: Vec3 = [x + Math.cos(a) * lean * 0.5, y + h * 0.5, z + Math.sin(a) * lean * 0.5];
      const tip: Vec3 = [x + Math.cos(a) * lean * 1.25, y + h, z + Math.sin(a) * lean * 1.25];
      sc.tube([[x, y - 0.05, z], mid, tip], [0.12 * size, 0.09 * size, 0.05 * size], hex, {
        ...o,
        sides: 5,
        cap: true,
      });
      const b = a + 0.9;
      sc.tube(
        [mid, [mid[0] + Math.cos(b) * 0.24 * size, y + h * 0.92, mid[2] + Math.sin(b) * 0.24 * size]],
        [0.08 * size, 0.045 * size],
        hex,
        { ...o, sides: 5, cap: true }
      );
    }
  } else if (kind === 1) {
    // brain coral
    sc.blob([x, y + 0.18 * size, z], [0.52 * size, 0.42 * size, 0.5 * size], hex, {
      ...o,
      segs: 10,
      rings: 5,
      lump: 0.1,
      seed: turn,
      flat: 0.25,
    });
    sc.blob([x + 0.5 * size, y + 0.08 * size, z + 0.2 * size], [0.28 * size, 0.24 * size, 0.28 * size], hex, {
      ...o,
      segs: 8,
      rings: 4,
      seed: turn,
      flat: 0.25,
    });
  } else if (kind === 2) {
    // organ pipes
    for (let k = 0; k < 6; k++) {
      const a = turn + k * 2.4;
      const r = 0.12 * size * Math.sqrt(k) * 1.5;
      const h = (0.4 + 0.5 * rnd()) * size;
      sc.lathe(
        [x + Math.cos(a) * r, y - 0.04, z + Math.sin(a) * r],
        [
          [0.09 * size, 0],
          [0.1 * size, h * 0.7],
          [0.14 * size, h],
          [0.09 * size, h * 0.96],
          [0.05 * size, h * 0.7],
        ],
        [hex, hex, 0xf6d8c0, hex, 0x7a4a50],
        { ...o, segs: 7 }
      );
    }
  } else {
    // a fan
    const c = Math.cos(turn);
    const n = Math.sin(turn);
    for (let k = -3; k <= 3; k++) {
      const a = k * 0.3;
      const h = size * (1.05 - 0.06 * k * k * 0.6);
      const p = (t: number): Vec3 => [
        x + c * Math.sin(a) * h * t,
        y + Math.cos(a) * h * t,
        z + n * Math.sin(a) * h * t,
      ];
      sc.tube([p(0), p(0.55), p(1)], [0.07 * size, 0.055 * size, 0.035 * size], hex, { ...o, sides: 4, cap: true });
      if (k < 3) {
        const b = (k + 1) * 0.3;
        const q: Vec3 = [x + c * Math.sin(b) * h * 0.62, y + Math.cos(b) * h * 0.62, z + n * Math.sin(b) * h * 0.62];
        sc.tube([p(0.5), q], [0.035 * size, 0.035 * size], hex, { ...o, sides: 4 });
      }
    }
  }
}

/** Where a landmark needs the wall for itself. */
function keptFree(islet: number, x: number, z: number): boolean {
  const l = ARCHIVE_LANDMARKS;
  if (islet === 0) return Math.hypot(x - l.stair.x - 0.8, z - l.stair.z + 3) < 4.6;
  if (islet === 3) return Math.hypot(x - l.orrery.x, z - l.orrery.z + 2) < 7.6;
  if (islet === 4) return Math.abs(x - l.throne.x) < 10.6 && z < l.throne.z + 4;
  return false;
}

/** One bay of a bookcase, `w` wide and `rows` boards high, looking along `facing`. */
function bookcase(
  f: Furniture,
  islet: number,
  x: number,
  z: number,
  facing: number,
  w: number,
  rows: number,
  tideMark: boolean,
  rnd: () => number
): void {
  const sc = f.walls[islet]!;
  const books = f.books[islet]!;
  const p = frame(x, z, facing);
  const yaw = facing - Math.PI / 2;
  const deep = 0.9;
  const foot = 0.42;
  const top = foot + rows * ROW;
  const wood = { surface: PAINT.wood };
  sc.box(p(0, top / 2, -deep / 2), [w, top, 0.1], yaw, 0x4a3438, wood);
  // seen from the neighbouring halls
  sc.box(p(0, top / 2, -deep / 2 - 0.08), [w + 0.02, top, 0.08], yaw, 0x7fa39c, { surface: PAINT.marble, moss: 0.2 });
  sc.box(p(0, foot / 2, 0.06), [w + 0.1, foot, deep + 0.16], yaw, tideMark ? HUES.tealDeep : HUES.marble, {
    surface: PAINT.marble,
    moss: 0.25,
  });
  if (tideMark) {
    sc.box(p(0, foot + 0.02, 0.09), [w + 0.12, 0.05, deep + 0.18], yaw, 0xdfeee2, {});
  }
  for (const s of [-1, 1])
    sc.box(p((s * (w - 0.12)) / 2, foot + (top - foot) / 2, 0), [0.13, top - foot, deep], yaw, HUES.wood, wood);
  for (let r = 1; r <= rows; r++) sc.box(p(0, foot + r * ROW, 0), [w - 0.1, 0.09, deep], yaw, HUES.wood, wood);
  sc.box(p(0, top + 0.12, 0.04), [w + 0.16, 0.2, deep + 0.2], yaw, HUES.marble, { surface: PAINT.marble, moss: 0.3 });
  sc.box(p(0, top - 0.02, deep / 2 + 0.05), [w + 0.02, 0.07, 0.06], yaw, HUES.brass, { surface: PAINT.brass });
  if (rows > 2) {
    const y = foot + 2 * ROW + 0.02;
    sc.tube([p(-w / 2, y, deep / 2 + 0.13), p(w / 2, y, deep / 2 + 0.13)], [0.04, 0.04], HUES.brass, {
      surface: PAINT.brass,
      sides: 5,
    });
  }
  for (let r = 0; r < rows; r++) {
    const y = foot + r * ROW + 0.05;
    let s = -w / 2 + 0.12;
    while (s < w / 2 - 0.3) {
      const roll = rnd();
      if (roll < 0.07) {
        s += 0.3 + rnd() * 0.4;
        continue;
      }
      if (roll < 0.13 && s < w / 2 - 1.1) {
        // a few lie flat
        const n = 2 + Math.floor(rnd() * 3);
        let h = 0;
        for (let k = 0; k < n; k++) {
          const thick = 0.15 + rnd() * 0.08;
          const a = p(s, y + h + thick / 2, 0.36);
          books.add({
            x: a[0],
            y: a[1],
            z: a[2],
            facing,
            thick,
            tall: 0.8,
            deep: 0.6,
            lean: Math.PI / 2,
            hex: books.hex(),
          });
          h += thick;
        }
        s += 0.88;
        continue;
      }
      const thick = 0.17 + rnd() * 0.18;
      const a = p(s + thick / 2, y, 0.3 + rnd() * 0.1);
      const leaning = rnd() < 0.07 ? 0.16 : 0;
      books.add({
        x: a[0],
        y: a[1],
        z: a[2],
        facing,
        thick,
        tall: 0.7 + rnd() * 0.27,
        deep: 0.62,
        lean: leaning,
        hex: books.hex(),
      });
      s += thick + (leaning ? 0.14 : 0.012);
    }
  }
}

function column(sc: Sculpt, x: number, z: number, h: number): void {
  sc.lathe(
    [x, 0, z],
    [
      [0.52, 0],
      [0.52, 0.3],
      [0.4, 0.42],
      [0.36, 0.6],
      [0.31, h - 0.5],
    ],
    [HUES.marble],
    { surface: PAINT.marble, segs: 12, lobes: 0.03, lobeCount: 10 }
  );
  sc.lathe(
    [x, h - 0.5, z],
    [
      [0.33, 0],
      [0.38, 0.08],
      [0.33, 0.16],
    ],
    [HUES.brass],
    { surface: PAINT.brass, segs: 12 }
  );
  sc.lathe(
    [x, h - 0.34, z],
    [
      [0.34, 0],
      [0.52, 0.24],
      [0.54, 0.34],
      [0.001, 0.35],
    ],
    [HUES.marble],
    { surface: PAINT.marble, segs: 12 }
  );
}

/** Bookcases storeys high behind and beside a hall, stepping down towards the front so that nothing hides the floor. */
function addWalls(f: Furniture, islet: number, quality: 'high' | 'low'): void {
  const sc = f.walls[islet]!;
  const books = f.books[islet]!;
  const rnd = mulberry32(810 + islet * 77);
  const def = ARCHIVE_ISLET_DEFS[islet]!;
  const w = 3;
  // the wall behind the curb is a little longer than the hall's edge, so neighbours nearly touch
  const pts = rimPoints(islet, w + 0.14, 2.1);
  pts.forEach((q, k) => {
    if (bridgeDistance(q.x, q.z) < BRIDGE_WIDTH / 2 + w / 2 + 0.5 || keptFree(islet, q.x, q.z)) return;
    const room = clearHeight(q.x, q.z, w / 2 + 0.25) - 0.7;
    let rows = Math.min(6, Math.floor(room / ROW));
    if (rows < 1) return;
    const facing = q.out + Math.PI;
    const p = frame(q.x, q.z, facing);
    const open = k % 6 === 2 && rows > 3;
    if (!open) {
      if (rows > 2 && rnd() < 0.35) rows--;
      const back = islet === 2 && k % 2 ? 0.55 : 0;
      const c = p(0, 0, -back);
      bookcase(f, islet, c[0], c[2], facing, w, rows, islet === 2, rnd);
      const top = 0.42 + rows * ROW + 0.22;
      if (rows < 5) {
        const pick = rnd();
        const h = p(-0.6 + rnd() * 1.2, top, 0);
        if (pick < 0.4)
          coral(sc, h[0], top, h[2], Math.min(0.9, room - rows * ROW + 0.5), CORALS[Math.floor(rnd() * 5)]!, rnd);
        else if (pick < 0.75) books.pile(h[0], top, h[2], facing, 2 + Math.floor(rnd() * 2));
      }
      if (rows >= 4 && k % 4 === 1) {
        // a ladder that runs along the brass rail
        const lean = 0.9;
        const high = 0.42 + 3.4 * ROW;
        for (const s of [-0.34, 0.34])
          sc.tube([p(s + 0.4, 0.22, lean), p(s + 0.4, high, 0.56)], [0.05, 0.05], HUES.brass, {
            surface: PAINT.brass,
            sides: 5,
          });
        for (let r = 1; r < 9; r++) {
          const t = r / 9;
          sc.box(
            p(0.4, 0.22 + (high - 0.22) * t, lean + (0.56 - lean) * t),
            [0.66, 0.06, 0.1],
            facing - Math.PI / 2,
            HUES.wood,
            { surface: PAINT.wood }
          );
        }
      }
    } else {
      // an arch of brass and glass: here one looks out into the sea
      const h = 4.4;
      for (const s of [-1.15, 1.15]) {
        const c = p(s, 0, 0);
        column(sc, c[0], c[2], h);
      }
      const arc: Vec3[] = Array.from({ length: 11 }, (_, i) => {
        const a = (i / 10) * Math.PI;
        return p(-Math.cos(a) * 1.15, h + Math.sin(a) * 1.3, 0);
      });
      sc.tube(
        arc,
        arc.map(() => 0.11),
        HUES.brass,
        { surface: PAINT.brass, sides: 6 }
      );
      sc.tube([p(-1.15, 2.6, 0), p(1.15, 2.6, 0)], [0.05, 0.05], HUES.brass, { surface: PAINT.brass, sides: 5 });
      sc.tube([p(0, 0.2, 0), p(0, h + 1.3, 0)], [0.05, 0.05], HUES.brass, { surface: PAINT.brass, sides: 5 });
    }
    // ribs of the dome that holds the air
    if (k % 2 === 0) {
      const o = p(w / 2 + 0.07, 0, -1.1);
      const high = Math.min(15, clearHeight(o[0], o[2], 0.3) - 0.4);
      if (high > 6) {
        const path: Vec3[] = [];
        const n = 6;
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          path.push(p(w / 2 + 0.07, -1.5 + (high + 1.5) * t, -1.1 + high * high * t * t * 0.011));
        }
        sc.tube(
          path,
          path.map(() => 0.13),
          HUES.brass,
          { surface: PAINT.brass, sides: 6, cap: true }
        );
      }
    }
  });

  // ---- on the curb: lamps, book towers, coral ----
  const step = quality === 'high' ? 2.1 : 2.9;
  rimPoints(islet, step, 0.82).forEach((q, k) => {
    if (bridgeDistance(q.x, q.z) < BRIDGE_WIDTH / 2 + 0.9) return;
    if (islet === 0 && Math.hypot(q.x - ARCHIVE_LANDMARKS.stair.x, q.z - ARCHIVE_LANDMARKS.stair.z) < 3.6) return;
    if (islet === 4 && Math.abs(q.x - ARCHIVE_LANDMARKS.throne.x) < 6.6 && q.z < def.z) return;
    const room = clearHeight(q.x, q.z, 0.4) - 0.22;
    const pick = rnd();
    if (k % 4 === 0) {
      if (room > 0.75) lamp(f, islet, q.x, 0.22, q.z, Math.min(islet === 1 ? 1.15 : 1.5, room), islet === 1, true);
    } else if (pick < 0.42) {
      const n = Math.min(7, Math.floor((room - 0.1) / 0.24));
      if (n > 0) books.pile(q.x, 0.22, q.z, q.out + Math.PI + (rnd() - 0.5), 1 + Math.floor(rnd() * n), 0.95);
    } else if (pick < 0.86) {
      const size = Math.min(1.15, room * 0.85) * (0.7 + 0.3 * rnd());
      if (size > 0.3) {
        coral(sc, q.x, 0.2, q.z, size, CORALS[Math.floor(rnd() * 5)]!, rnd);
        if (rnd() < 0.6 && size > 0.45) {
          const o = onRim(islet, Math.atan2(q.z - def.z, q.x - def.x) + 0.6 / def.radius, 1);
          coral(sc, o.x, 0.2, o.z, size * 0.6, CORALS[Math.floor(rnd() * 5)]!, rnd);
        }
      }
    }
  });
  // coral that climbs the drum below the hall
  rimPoints(islet, quality === 'high' ? 1.9 : 3.4, 1.15).forEach((q) => {
    if (bridgeDistance(q.x, q.z) < BRIDGE_WIDTH / 2 + 0.4 || rnd() < 0.25) return;
    const y = rnd() < 0.5 ? -0.75 : -7.7;
    coral(sc, q.x, y - 0.2, q.z, y > -1 ? 0.55 + rnd() * 0.3 : 1.1 + rnd() * 0.9, CORALS[Math.floor(rnd() * 5)]!, rnd);
  });
}

export function addFurniture(f: Furniture, quality: 'high' | 'low'): void {
  for (let i = 0; i < ARCHIVE_ISLET_DEFS.length; i++) addWalls(f, i, quality);
}
