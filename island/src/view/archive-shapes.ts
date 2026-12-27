import * as THREE from 'three';
import { ColorWriter, TAU, hash01 } from './common.ts';

/** Painted low-poly things of the Sunken Archive, in metres unless a comment says otherwise. */

type V3 = [number, number, number];

const BRASS = new THREE.Color(0xd09a45);
const BRASS_DARK = new THREE.Color(0x7d5426);
const PAPER = new THREE.Color(0xefe2c2);
const PAPER_SHADE = new THREE.Color(0xc9b48a);
const CLAY = new THREE.Color(0xb0623c);
const CLAY_DARK = new THREE.Color(0x7a3c26);
const WOOD = new THREE.Color(0x6e4433);
const TEAL = new THREE.Color(0x2f6a72);
const INK = new THREE.Color(0x16203c);
const RED = new THREE.Color(0xb52a35);

function quad(
  w: ColorWriter,
  a: V3,
  b: V3,
  c: V3,
  d: V3,
  col: THREE.Color,
  shade: number,
  glow: number,
  ref: V3
): void {
  w.tri(a, b, c, col, shade, glow, ref);
  w.tri(a, c, d, col, shade, glow, ref);
}

/** A box whose top is `taper` times as wide as its foot, turned by `yaw` and tipped back by `tip`. */
function box(
  w: ColorWriter,
  c: V3,
  size: V3,
  col: THREE.Color,
  o: { taper?: number; yaw?: number; tip?: number; roll?: number; glow?: number; shade?: number } = {}
): void {
  const { taper = 1, yaw = 0, tip = 0, roll = 0, glow = 0, shade = 1 } = o;
  const e = new THREE.Euler(tip, yaw, roll, 'YXZ');
  const v = new THREE.Vector3();
  const at = (x: number, y: number, z: number): V3 => {
    const t = y > 0 ? taper : 1;
    v.set((x * size[0] * t) / 2, (y * size[1]) / 2, (z * size[2] * t) / 2).applyEuler(e);
    return [c[0] + v.x, c[1] + v.y, c[2] + v.z];
  };
  const faces: [V3, V3, V3, V3][] = [
    [at(-1, -1, 1), at(1, -1, 1), at(1, 1, 1), at(-1, 1, 1)],
    [at(-1, -1, -1), at(1, -1, -1), at(1, 1, -1), at(-1, 1, -1)],
    [at(1, -1, -1), at(1, -1, 1), at(1, 1, 1), at(1, 1, -1)],
    [at(-1, -1, -1), at(-1, -1, 1), at(-1, 1, 1), at(-1, 1, -1)],
    [at(-1, 1, -1), at(1, 1, -1), at(1, 1, 1), at(-1, 1, 1)],
    [at(-1, -1, -1), at(1, -1, -1), at(1, -1, 1), at(-1, -1, 1)],
  ];
  for (const f of faces) quad(w, f[0], f[1], f[2], f[3], col, shade, glow, c);
}

/** Turned on a lathe around the upright axis through `c`; `pts` are radius and height. */
function lathe(
  w: ColorWriter,
  c: V3,
  pts: readonly (readonly [number, number])[],
  col: THREE.Color,
  sides = 10,
  glow = 0,
  flute = 0
): void {
  const at = (k: number, p: readonly [number, number]): V3 => {
    const a = (k / sides) * TAU;
    const r = p[0] * (1 + (k % 2 ? -flute : flute));
    return [c[0] + Math.sin(a) * r, c[1] + p[1], c[2] + Math.cos(a) * r];
  };
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i]!;
    const q = pts[i + 1]!;
    // Turned inwards the surface looks at the axis from below; its middle lies under it.
    const ref: V3 = [c[0], c[1] + (p[1] + q[1]) / 2 - (q[0] < p[0] ? 0.05 : -0.05), c[2]];
    for (let k = 0; k < sides; k++) {
      quad(w, at(k, p), at(k + 1, p), at(k + 1, q), at(k, q), col, 0.94 + 0.12 * hash01(k, i), glow, ref);
    }
  }
}

function tube(w: ColorWriter, pts: readonly V3[], r: number, col: THREE.Color, sides = 6, glow = 0): void {
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  const d = new THREE.Vector3();
  const up = new THREE.Vector3(0.21, 0.94, 0.27).normalize();
  const rings = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(pts.length - 1, i + 1)]!;
    d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    u.crossVectors(d, up).normalize();
    v.crossVectors(d, u);
    return Array.from({ length: sides }, (_, k): V3 => {
      const an = (k / sides) * TAU;
      const c = Math.cos(an) * r;
      const s = Math.sin(an) * r;
      return [p[0] + u.x * c + v.x * s, p[1] + u.y * c + v.y * s, p[2] + u.z * c + v.z * s];
    });
  });
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const ref: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    for (let k = 0; k < sides; k++) {
      const n = (k + 1) % sides;
      quad(w, rings[i]![k]!, rings[i]![n]!, rings[i + 1]![n]!, rings[i + 1]![k]!, col, 1, glow, ref);
    }
  }
}

/** Shell-shaped reading desk; the pages lie at `LECTERN_TOP` and are added by the view. */
export const LECTERN_TOP = 1.32;
export const LECTERN_TIP = -0.92;

export function lecternGeometry(): THREE.BufferGeometry {
  const w = new ColorWriter();
  lathe(
    w,
    [0, 0, 0],
    [
      [0.52, 0],
      [0.52, 0.08],
      [0.4, 0.14],
      [0.36, 0.22],
      [0.13, 0.32],
      [0.1, 0.6],
      [0.17, 0.68],
      [0.1, 0.76],
      [0.12, 1.02],
    ],
    BRASS,
    12
  );
  // A scallop shell that leans back: ribs from the hinge below to the scalloped rim.
  const c = Math.cos(LECTERN_TIP);
  const s = Math.sin(LECTERN_TIP);
  const at = (x: number, y: number, z: number): V3 => [x, LECTERN_TOP + y * c - z * s, y * s + z * c];
  const ribs = 10;
  const rim = (k: number, half: boolean): V3 => {
    const a = -1.75 + (3.5 * (k + (half ? 0.5 : 0))) / ribs;
    const r = half ? 0.86 : 0.78;
    return at(Math.sin(a) * r * 1.02, -0.32 + Math.cos(a) * r * 0.92, half ? 0.0 : 0.05);
  };
  const hinge = at(0, -0.48, -0.2);
  const back = at(0, 0.05, -0.5);
  const front = at(0, 0.0, -0.05);
  for (let k = 0; k < ribs; k++) {
    const a = rim(k, false);
    const m = rim(k, true);
    const b = rim(k + 1, false);
    w.tri(hinge, a, m, BRASS, 1.12, 0.12, back);
    w.tri(hinge, m, b, BRASS, 0.86, 0.12, back);
    w.tri(at(0, -0.1, -0.3), a, m, BRASS_DARK, 1, 0, front);
    w.tri(at(0, -0.1, -0.3), m, b, BRASS_DARK, 1.2, 0, front);
  }
  box(w, at(0, -0.52, 0.02), [0.96, 0.07, 0.12], BRASS, { tip: LECTERN_TIP, shade: 1.15 });
  // Two small eagle wings that hold the desk.
  for (const side of [-1, 1]) {
    for (let f = 0; f < 3; f++) {
      const y = 0.98 + f * 0.1;
      const len = 0.62 - f * 0.12;
      w.tri(
        [side * 0.08, y, 0.02],
        [side * 0.08, y + 0.13, -0.05],
        [side * len, y + 0.24 + f * 0.04, -0.12],
        BRASS,
        1.05 - f * 0.1,
        0,
        [0, y, -0.5]
      );
    }
  }
  return w.geometry();
}

/** One leaf of the brass door: hinge at x = 0, both faces alike. */
export function doorLeafGeometry(width: number, height: number): THREE.BufferGeometry {
  const w = new ColorWriter();
  box(w, [width / 2, height / 2, 0], [width - 0.04, height, 0.16], BRASS_DARK, { shade: 1.05 });
  for (const f of [-1, 1]) {
    const z = f * 0.1;
    for (const x of [0.13, width - 0.15]) box(w, [x, height / 2, z], [0.2, height, 0.08], BRASS);
    for (const y of [0.13, height * 0.42, height - 0.13]) box(w, [width / 2, y, z], [width - 0.1, 0.2, 0.08], BRASS);
    // A shell in the lower panel, an open book in the upper one.
    const cy = height * 0.12;
    for (let k = 0; k < 7; k++) {
      const a = -1.1 + (2.2 * k) / 6;
      box(w, [width / 2 + Math.sin(a) * 0.42, cy + 0.12 + Math.cos(a) * 0.5, z], [0.13, 0.62, 0.05], BRASS, {
        roll: -a,
        shade: k % 2 ? 0.92 : 1.12,
      });
    }
    for (const side of [-1, 1]) {
      box(w, [width / 2 + side * 0.36, height * 0.7, z], [0.66, 0.66, 0.05], TEAL, { roll: side * 0.12, shade: 1.3 });
      for (let k = 0; k < 4; k++) {
        box(w, [width / 2 + side * 0.36, height * 0.7 - 0.2 + k * 0.13, z + f * 0.03], [0.44, 0.035, 0.03], BRASS, {
          roll: side * 0.12,
          glow: 0.6,
        });
      }
    }
    lathe(
      w,
      [width - 0.32, height * 0.42 - 0.02, z + f * 0.08],
      [
        [0.09, -0.09],
        [0.11, 0],
        [0.09, 0.09],
      ],
      BRASS,
      8
    );
  }
  return w.geometry();
}

/** Posts and a beam with three round sockets for letters on the side of -z. */
export const SOCKET_Y = 3.52;
export const SOCKET_GAP = 1.15;

export function doorFrameGeometry(width: number, height: number): THREE.BufferGeometry {
  const w = new ColorWriter();
  const marble = new THREE.Color(0xc9c0aa);
  for (const side of [-1, 1]) {
    const x = side * (width / 2 + 0.22);
    box(w, [x, 0.14, 0], [0.74, 0.28, 0.74], marble);
    box(w, [x, height / 2 + 0.2, 0], [0.42, height - 0.1, 0.42], TEAL, { shade: 1.35 });
    for (const y of [0.42, height * 0.5, height + 0.02]) box(w, [x, y, 0], [0.52, 0.12, 0.52], BRASS);
    lathe(
      w,
      [x, height + 0.62, 0],
      [
        [0.02, -0.3],
        [0.24, -0.24],
        [0.3, 0.02],
        [0.2, 0.24],
        [0, 0.34],
      ],
      BRASS,
      10
    );
  }
  box(w, [0, height + 0.18, 0], [width + 0.9, 0.22, 0.44], BRASS);
  const n = 12;
  for (let k = 0; k < n; k++) {
    const a = -1 + (2 * k) / n;
    const b = -1 + (2 * (k + 1)) / n;
    const h = (t: number): number => height + 0.3 + 0.86 * Math.sqrt(Math.max(0, 1 - t * t * 0.92));
    const x0 = (a * (width + 0.5)) / 2;
    const x1 = (b * (width + 0.5)) / 2;
    for (const z of [-0.13, 0.13]) {
      quad(w, [x0, height + 0.25, z], [x1, height + 0.25, z], [x1, h(b), z], [x0, h(a), z], TEAL, 1.1, 0, [
        x0,
        height,
        0,
      ]);
    }
    tube(
      w,
      [
        [x0, h(a), 0],
        [x1, h(b), 0],
      ],
      0.13,
      BRASS
    );
  }
  for (const k of [-1, 0, 1]) {
    const c = new THREE.Vector3(k * SOCKET_GAP, SOCKET_Y + 0.2, -0.17);
    const ring: V3[] = [];
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * TAU;
      ring.push([c.x + Math.cos(a) * 0.4, c.y + Math.sin(a) * 0.4, c.z]);
    }
    tube(w, ring, 0.055, BRASS);
    for (let i = 0; i < 14; i++) w.tri([c.x, c.y, c.z], ring[i]!, ring[i + 1]!, INK, 1, 0, [c.x, c.y, 0]);
  }
  return w.geometry();
}

function withFlap(geo: THREE.BufferGeometry, weigh: (x: number, y: number, z: number) => number): THREE.BufferGeometry {
  const pos = geo.getAttribute('position');
  const flap = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) flap[i] = weigh(pos.getX(i), pos.getY(i), pos.getZ(i));
  geo.setAttribute('aFlap', new THREE.Float32BufferAttribute(flap, 1));
  return geo;
}

/** Origami crane that flies along +z, about one unit from wing to wing. */
export function craneGeometry(): THREE.BufferGeometry {
  const w = new ColorWriter();
  const under: V3 = [0, -1, 0];
  const nose: V3 = [0, 0.02, 0.3];
  const tail: V3 = [0, 0.02, -0.3];
  const ridge: V3 = [0, 0.16, 0];
  const keel: V3 = [0, -0.12, 0];
  for (const s of [-1, 1]) {
    w.tri(nose, ridge, keel, PAPER_SHADE, 1, 0, [-s, 0, 0]);
    w.tri(tail, ridge, keel, PAPER_SHADE, 0.9, 0, [-s, 0, 0]);
    // Neck with a folded head, and the tail.
    w.tri([0, 0.0, 0.22], [s * 0.035, 0.05, 0.12], [0, 0.42, 0.46], PAPER, 1.02, 0.1, [-s, 0, 0]);
    w.tri([0, 0.42, 0.46], [s * 0.02, 0.36, 0.42], [0, 0.3, 0.6], RED, 1, 0, [-s, 0, 0]);
    w.tri([0, 0.0, -0.22], [s * 0.035, 0.05, -0.12], [0, 0.4, -0.56], PAPER, 0.92, 0.1, [-s, 0, 0]);
    w.tri([s * 0.02, 0.12, 0.17], [s * 0.02, 0.12, -0.17], [s * 0.34, 0.14, -0.06], PAPER, 1.08, 0.15, under);
    w.tri([s * 0.02, 0.12, 0.17], [s * 0.34, 0.14, -0.06], [s * 0.62, 0.1, 0.06], PAPER, 0.96, 0.15, under);
  }
  return withFlap(w.geometry(), (x) => Math.min(1, Math.abs(x) * 2.2));
}

/** Foldwing's blade: a long folded strip of paper, bent like a boomerang, one unit across. */
export function bladeGeometry(): THREE.BufferGeometry {
  const w = new ColorWriter();
  const under: V3 = [0, -1, 0];
  for (const s of [-1, 1]) {
    const root: V3 = [0, 0.05, 0.14];
    const inner: V3 = [0, 0.02, -0.1];
    const mid: V3 = [s * 0.3, 0.06, -0.02];
    const midIn: V3 = [s * 0.26, 0.02, -0.17];
    const tip: V3 = [s * 0.56, 0.02, -0.34];
    quad(w, root, mid, midIn, inner, PAPER, s > 0 ? 1.08 : 0.94, 0.1, under);
    w.tri(mid, tip, midIn, PAPER, s > 0 ? 0.96 : 1.1, 0.1, under);
    w.tri([0, 0.055, 0.17], [s * 0.31, 0.065, 0.0], root, INK, 1, 0, under);
    w.tri([s * 0.31, 0.065, 0.0], [s * 0.58, 0.02, -0.35], mid, INK, 1, 0, under);
  }
  return w.geometry();
}

/** A clay slab one unit wide with a raised rim and a sign in the middle; its top lies at y = 0. */
export function slabGeometry(): THREE.BufferGeometry {
  const w = new ColorWriter();
  box(w, [0, -0.16, 0], [0.94, 0.3, 0.94], CLAY, { taper: 0.95 });
  for (const s of [-1, 1]) {
    box(w, [s * 0.42, -0.02, 0], [0.09, 0.05, 0.9], CLAY_DARK, { glow: 0.5 });
    box(w, [0, -0.02, s * 0.42], [0.9, 0.05, 0.09], CLAY_DARK, { glow: 0.5 });
  }
  box(w, [0, -0.01, 0], [0.09, 0.03, 0.46], CLAY_DARK, { glow: 1 });
  box(w, [0.1, -0.01, 0.1], [0.28, 0.03, 0.08], CLAY_DARK, { glow: 1, yaw: 0.5 });
  box(w, [-0.09, -0.01, -0.08], [0.26, 0.03, 0.08], CLAY_DARK, { glow: 1, yaw: 0.5 });
  return w.geometry();
}

/**
 * A dull clay tile one unit wide, let into the floor: its lip at y = 0, the bed a little lower. One side of the bevel
 * lies in the shade and one in the light, which is what makes it look deep from above.
 */
export function tileGeometry(): THREE.BufferGeometry {
  const w = new ColorWriter();
  const clay = new THREE.Color(0x66493d);
  const carved = new THREE.Color(0x3a2823);
  const under: V3 = [0, -9, 0];
  const deep = -0.02;
  /** The strip between two squares on one side, `k` quarter turns from the far one. */
  const strip = (k: number, out: number, y0: number, inn: number, y1: number, shade: number): void => {
    const c = Math.round(Math.cos((k * Math.PI) / 2));
    const s = Math.round(Math.sin((k * Math.PI) / 2));
    const at = (x: number, z: number, y: number): V3 => [x * c - z * s, y, x * s + z * c];
    quad(w, at(-out, -out, y0), at(out, -out, y0), at(inn, -inn, y1), at(-inn, -inn, y1), clay, shade, 0, under);
  };
  for (let k = 0; k < 4; k++) {
    strip(k, 0.48, 0, 0.44, 0, 1.25);
    strip(k, 0.44, 0, 0.34, deep, k === 0 || k === 3 ? 0.42 : 1.5);
  }
  quad(w, [-0.34, deep, -0.34], [0.34, deep, -0.34], [0.34, deep, 0.34], [-0.34, deep, 0.34], clay, 0.85, 0, under);
  const y = deep + 0.004;
  for (const [x0, z0, x1, z1] of [
    [0, -0.2, 0, 0.2],
    [0, -0.2, 0.14, -0.06],
    [0, 0.2, -0.14, 0.06],
  ] as const) {
    const l = Math.hypot(x1 - x0, z1 - z0) / 0.028;
    const nx = -(z1 - z0) / l;
    const nz = (x1 - x0) / l;
    quad(
      w,
      [x0 + nx, y, z0 + nz],
      [x1 + nx, y, z1 + nz],
      [x1 - nx, y, z1 - nz],
      [x0 - nx, y, z0 - nz],
      carved,
      1,
      0,
      under
    );
  }
  return w.geometry();
}

/** A feather that writes with its tip at the origin and leans away along +y. */
export function quillGeometry(): THREE.BufferGeometry {
  const w = new ColorWriter();
  tube(
    w,
    [
      [0, 0, 0],
      [0, 0.35, 0],
      [0.03, 0.8, 0],
      [0.12, 1.3, 0],
    ],
    0.022,
    PAPER,
    5
  );
  const n = 6;
  const mid = (t: number): V3 => [0.1 * t * t, 0.35 + 0.98 * t, 0];
  const blue = new THREE.Color(0x3f6fae);
  for (let k = 0; k < n; k++) {
    const a = mid(k / n);
    const b = mid((k + 1) / n);
    for (const s of [-1, 1]) {
      const wide = (t: number): number => 0.17 * Math.sin(Math.min(1, t * 0.86 + 0.14) * Math.PI);
      const oa: V3 = [a[0] + s * wide(k / n), a[1] + 0.1, 0];
      const ob: V3 = [b[0] + s * wide((k + 1) / n), b[1] + 0.1, 0];
      quad(w, a, b, ob, oa, blue, 1.2 - 0.12 * k + (s > 0 ? 0.1 : 0), 0.35, [a[0], a[1], -1]);
    }
  }
  return w.geometry();
}

/** The red pen: a long bent plume over a golden nib. It writes with its tip at the origin and leans away along +y. */
export function redPenGeometry(): THREE.BufferGeometry {
  const w = new ColorWriter();
  const spine = (t: number): V3 => [0.34 * t * t - 0.05 * t, 0.2 + 1.24 * t, 0.1 * Math.sin(t * 2.4)];
  const shaft = Array.from({ length: 9 }, (_, i) => spine(i / 8));
  lathe(
    w,
    [0, 0, 0],
    [
      [0.002, 0],
      [0.028, 0.1],
      [0.034, 0.16],
      [0.022, 0.22],
    ],
    BRASS,
    7,
    0.35
  );
  tube(w, shaft, 0.017, PAPER, 5);
  const deep = new THREE.Color(0x7d0a22);
  const bright = new THREE.Color(0xe0263a);
  const col = new THREE.Color();
  const n = 20;
  const wide = (t: number): number => 0.03 + 0.21 * Math.sin(Math.min(1, t * 0.82 + 0.13) * Math.PI) ** 0.75;
  /** A point of the vane, `out` from 0 at the shaft to 1 at its edge, which trails behind and sweeps up. */
  const vane = (t: number, s: number, out: number, cut: number): V3 => {
    const c = spine(t);
    const x = s * wide(t) * out * (s > 0 ? 1 : 0.8);
    return [c[0] + x, c[1] + 0.17 * out * (1 - 0.5 * t) - cut, c[2] - 0.12 * out * out];
  };
  for (let k = 0; k < n; k++) {
    const t0 = 0.14 + (0.86 * k) / n;
    const t1 = 0.14 + (0.86 * (k + 1)) / n;
    for (const s of [-1, 1]) {
      // The vane has split in three places, as on every feather that is used a lot.
      const split = (s > 0 ? k === 6 || k === 13 : k === 10) ? 0.06 : 0;
      const c = spine(t0);
      const ref: V3 = [c[0], c[1], c[2] - 1];
      const light = 0.45 + 0.55 * t0 + (hash01(k, s) - 0.5) * 0.07;
      col.lerpColors(deep, bright, light * 0.4);
      quad(w, spine(t0), spine(t1), vane(t1, s, 0.5, split * 0.4), vane(t0, s, 0.5, 0), col, 1, 0.1, ref);
      col.lerpColors(deep, bright, light);
      quad(
        w,
        vane(t0, s, 0.5, 0),
        vane(t1, s, 0.5, split * 0.4),
        vane(t1, s, 1, split),
        vane(t0, s, 1, 0),
        col,
        s > 0 ? 1.08 : 0.9,
        0.2,
        ref
      );
    }
  }
  return w.geometry();
}

/** Fat overdue book on a chain, with a wax seal and a red ribbon. */
export function overdueBookGeometry(): THREE.BufferGeometry {
  const w = new ColorWriter();
  const cover = new THREE.Color(0x5b3b73);
  box(w, [0, 0.2, 0], [1.5, 0.4, 1.2], new THREE.Color(0xa39c8c), { taper: 0.9 });
  const y = 0.72;
  box(w, [0, y, 0], [1.1, 0.42, 1.36], PAPER_SHADE);
  for (let k = 0; k < 4; k++) box(w, [0.02, y - 0.15 + k * 0.1, 0], [1.13, 0.02, 1.38], PAPER, { shade: 0.8 });
  for (const s of [-1, 1]) box(w, [0, y + s * 0.25, 0], [1.26, 0.1, 1.5], cover);
  box(w, [-0.62, y, 0], [0.12, 0.58, 1.5], cover, { shade: 1.2 });
  for (const s of [-1, 1]) for (const t of [-1, 1]) box(w, [s * 0.5, y + 0.3, t * 0.62], [0.24, 0.05, 0.24], BRASS);
  // The ribbon goes all the way round and hangs down in front.
  const top = y + 0.33;
  box(w, [0.1, top, 0], [0.2, 0.04, 1.54], RED);
  box(w, [0.1, y, 0.77], [0.2, 0.62, 0.04], RED);
  box(w, [0.02, 0.3, 0.8], [0.18, 0.5, 0.03], RED, { roll: 0.2, shade: 0.9 });
  box(w, [0.24, 0.28, 0.81], [0.18, 0.46, 0.03], RED, { roll: -0.22, shade: 1.1 });
  lathe(
    w,
    [0.1, top + 0.03, 0.05],
    [
      [0.25, 0],
      [0.24, 0.05],
      [0.17, 0.06],
      [0.15, 0.04],
      [0, 0.05],
    ],
    RED,
    11,
    0.5,
    0.05
  );
  // Links from the book down to the plinth.
  for (const s of [-1, 1]) {
    for (let k = 0; k < 6; k++) {
      const t = k / 5;
      box(
        w,
        [s * (0.62 + 0.16 * Math.sin(t * Math.PI)), y + 0.3 - t * 0.78, -0.3 + 0.05 * k],
        k % 2 ? [0.06, 0.19, 0.12] : [0.12, 0.19, 0.06],
        BRASS_DARK,
        { shade: 1.5, roll: s * (0.5 - t) }
      );
    }
    box(w, [s * 0.1 + 0.02, top + 0.05, -0.42], [0.5, 0.05, 0.08], BRASS_DARK, { shade: 1.5, yaw: s * 0.7 });
  }
  return w.geometry();
}

/** Armchair, lamp, blanket and a small table with a cup of cocoa. It looks along +z. */
export const NOOK_CUP: Readonly<V3> = [1.06, 0.86, 0.35];
export const NOOK_LAMP: Readonly<V3> = [-1.05, 2.05, -0.25];

export function readingNookGeometry(): THREE.BufferGeometry {
  const w = new ColorWriter();
  const seat = new THREE.Color(0x3d7f82);
  const blanket = new THREE.Color(0xd77f4a);
  const stripe = new THREE.Color(0xf0dcae);
  // The rug under it all.
  lathe(
    w,
    [0, 0, 0],
    [
      [1.75, 0.0],
      [1.72, 0.035],
      [1.5, 0.04],
    ],
    new THREE.Color(0x9c3f43),
    22
  );
  lathe(
    w,
    [0, 0, 0],
    [
      [1.5, 0.04],
      [0, 0.045],
    ],
    new THREE.Color(0xc06a4c),
    22
  );
  for (const x of [-0.5, 0.5]) for (const z of [-0.4, 0.42]) box(w, [x, 0.12, z], [0.12, 0.2, 0.12], WOOD);
  box(w, [0, 0.36, 0.04], [1.26, 0.32, 1.08], seat);
  box(w, [0, 0.58, 0.1], [0.92, 0.18, 0.94], seat, { shade: 1.25, taper: 0.93 });
  box(w, [0, 1.0, -0.44], [1.16, 1.0, 0.26], seat, { tip: -0.16, taper: 0.86, shade: 1.1 });
  box(w, [0, 1.02, -0.29], [0.86, 0.8, 0.12], seat, { tip: -0.16, taper: 0.86, shade: 1.3 });
  for (const s of [-1, 1]) {
    box(w, [s * 0.6, 0.68, 0.06], [0.24, 0.42, 1.0], seat, { shade: 1.02 });
    tube(
      w,
      [
        [s * 0.6, 0.9, -0.42],
        [s * 0.6, 0.93, 0.1],
        [s * 0.6, 0.9, 0.56],
      ],
      0.15,
      seat,
      8
    );
    box(w, [s * 0.56, 1.24, -0.3], [0.18, 0.56, 0.3], seat, { tip: -0.16, shade: 1.15 });
  }
  // The blanket hangs over one arm and the seat.
  for (let k = 0; k < 5; k++) {
    const col = k % 2 ? stripe : blanket;
    box(w, [0.56, 1.09, -0.08 + k * 0.13], [0.42, 0.04, 0.13], col, { roll: -0.08, glow: 0.05 });
    box(w, [0.77, 0.82, -0.08 + k * 0.13], [0.04, 0.54, 0.13], col, { roll: 0.05 });
    box(w, [0.22, 0.76, -0.08 + k * 0.13], [0.42, 0.045, 0.13], col, { roll: 0.35 });
  }
  lathe(
    w,
    [1.06, 0, 0.35],
    [
      [0.28, 0.02],
      [0.24, 0.06],
      [0.05, 0.12],
      [0.045, 0.66],
      [0.38, 0.7],
      [0.38, 0.75],
      [0, 0.752],
    ],
    WOOD,
    12
  );
  lathe(
    w,
    [1.06, 0.75, 0.35],
    [
      [0.19, 0.0],
      [0.2, 0.025],
      [0.08, 0.03],
    ],
    PAPER,
    12
  );
  lathe(
    w,
    [1.06, 0.78, 0.35],
    [
      [0.08, 0.0],
      [0.12, 0.06],
      [0.125, 0.17],
      [0.105, 0.17],
    ],
    PAPER,
    12
  );
  lathe(
    w,
    [1.06, 0.78, 0.35],
    [
      [0.11, 0.15],
      [0, 0.155],
    ],
    new THREE.Color(0x6b3a22),
    10
  );
  tube(
    w,
    [
      [1.17, 0.92, 0.35],
      [1.25, 0.9, 0.35],
      [1.25, 0.84, 0.35],
      [1.17, 0.82, 0.35],
    ],
    0.018,
    PAPER,
    5
  );
  for (const p of [
    [0.05, 0.03],
    [-0.05, -0.01],
  ] as const) {
    box(w, [1.06 + p[0], 0.95, 0.35 + p[1]], [0.05, 0.04, 0.05], new THREE.Color(0xf4e9dc), { yaw: p[0] * 9 });
  }
  const lx = NOOK_LAMP[0];
  const lz = NOOK_LAMP[2];
  lathe(
    w,
    [lx, 0, lz],
    [
      [0.28, 0.02],
      [0.26, 0.08],
      [0.05, 0.14],
      [0.035, 1.9],
    ],
    BRASS,
    10
  );
  lathe(
    w,
    [lx, 1.78, lz],
    [
      [0.44, 0.0],
      [0.26, 0.46],
      [0.24, 0.46],
    ],
    new THREE.Color(0xffd48a),
    14,
    1
  );
  lathe(
    w,
    [lx, 1.78, lz],
    [
      [0.45, -0.02],
      [0.45, 0.03],
    ],
    BRASS,
    14
  );
  return w.geometry();
}
