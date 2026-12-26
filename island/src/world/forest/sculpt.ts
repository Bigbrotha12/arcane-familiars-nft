import * as THREE from 'three';
import { valueNoise2 } from '../noise.ts';

/** What the prop shader paints on a surface. */
export const SURFACE = {
  plain: 0,
  birch: 1,
  oak: 2,
  cut: 3,
  fungus: 4,
  snow: 5,
  stone: 6,
  moss: 7,
  leaves: 8,
} as const;
export type Surface = (typeof SURFACE)[keyof typeof SURFACE];

export type Vec3 = readonly [number, number, number];

export interface PaintOptions {
  surface?: Surface;
  /** 0..1: how readily moss settles on what faces up. */
  moss?: number;
  /** Light the surface gives off once its clearing is healed. */
  glow?: number;
}

const colorOf = new Map<number, THREE.Color>();
export function hexColor(hex: number): THREE.Color {
  let c = colorOf.get(hex);
  if (!c) {
    c = new THREE.Color(hex);
    colorOf.set(hex, c);
  }
  return c;
}

const tangent = new THREE.Vector3();
const side = new THREE.Vector3();
const up = new THREE.Vector3();
const out = new THREE.Vector3();

/** Collects painted shapes into one geometry, so that a whole clearing's wood is one draw call. */
export class Sculpt {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly col: number[] = [];
  readonly surf: number[] = [];
  readonly paint: number[] = [];
  readonly idx: number[] = [];

  get count(): number {
    return this.pos.length / 3;
  }

  vertex(p: Vec3, n: Vec3, color: THREE.Color, u: number, v: number, o: PaintOptions, shade = 1): number {
    this.pos.push(p[0], p[1], p[2]);
    this.nrm.push(n[0], n[1], n[2]);
    this.col.push(color.r * shade, color.g * shade, color.b * shade);
    this.surf.push(o.surface ?? SURFACE.plain, u, v);
    this.paint.push(o.moss ?? 0, o.glow ?? 0);
    return this.count - 1;
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, b, c, a, c, d);
  }

  /** Round limb along a path. `lobes` makes the cross-section wavy, like the buttresses of an old trunk. */
  tube(
    path: readonly Vec3[],
    radii: readonly number[],
    hex: number,
    o: PaintOptions & { sides?: number; lobes?: number; lobeCount?: number; seed?: number; cap?: boolean } = {}
  ): void {
    const sides = o.sides ?? 8;
    const color = hexColor(hex);
    const seed = o.seed ?? 0;
    const lobes = o.lobes ?? 0;
    const lobeCount = o.lobeCount ?? 5;
    const rows: number[] = [];
    let along = 0;
    up.set(0, 1, 0);
    for (let k = 0; k < path.length; k++) {
      const p = path[k]!;
      const a = path[Math.max(0, k - 1)]!;
      const b = path[Math.min(path.length - 1, k + 1)]!;
      tangent.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      if (Math.abs(tangent.dot(up)) > 0.9) up.set(0.02, 0.05, -1).normalize();
      side.crossVectors(up, tangent).normalize();
      up.crossVectors(tangent, side).normalize();
      if (k > 0) along += Math.hypot(p[0] - path[k - 1]![0], p[1] - path[k - 1]![1], p[2] - path[k - 1]![2]);
      const r = radii[k]!;
      const slope = radii[Math.min(path.length - 1, k + 1)]! - radii[Math.max(0, k - 1)]!;
      rows.push(this.count);
      for (let s = 0; s <= sides; s++) {
        const ang = (s / sides) * Math.PI * 2;
        const wave = 1 + lobes * Math.sin(ang * lobeCount + seed + Math.sin(along * 0.4 + seed) * 0.5);
        const lump =
          1 + 0.07 * (valueNoise2(Math.cos(ang) * 1.6 + seed, Math.sin(ang) * 1.6 + along * 0.6, 5) - 0.5) * 2;
        const rr = r * wave * lump;
        out.copy(side).multiplyScalar(Math.cos(ang)).addScaledVector(up, Math.sin(ang));
        const bend = lobes * lobeCount * Math.cos(ang * lobeCount + seed + Math.sin(along * 0.4 + seed) * 0.5);
        const px = p[0] + out.x * rr;
        const py = p[1] + out.y * rr;
        const pz = p[2] + out.z * rr;
        // the lobes tilt the normal around the limb, the taper tilts it along the limb
        const sx = -side.x * Math.sin(ang) + up.x * Math.cos(ang);
        const sy = -side.y * Math.sin(ang) + up.y * Math.cos(ang);
        const sz = -side.z * Math.sin(ang) + up.z * Math.cos(ang);
        out.x -= sx * bend * 0.8 + tangent.x * slope * 0.3;
        out.y -= sy * bend * 0.8 + tangent.y * slope * 0.3;
        out.z -= sz * bend * 0.8 + tangent.z * slope * 0.3;
        out.normalize();
        this.vertex([px, py, pz], [out.x, out.y, out.z], color, ang * r, along, o, 1 + Math.min(0, wave - 1) * 0.9);
      }
    }
    for (let k = 0; k < path.length - 1; k++) {
      for (let s = 0; s < sides; s++) {
        const a = rows[k]! + s;
        const b = rows[k + 1]! + s;
        this.quad(a, a + 1, b + 1, b);
      }
    }
    if (o.cap) {
      const last = path.length - 1;
      const n: Vec3 = [tangent.x, tangent.y, tangent.z];
      const c = this.vertex(path[last]!, n, color, 0, along, o);
      const base = rows[last]!;
      for (let s = 0; s < sides; s++) this.idx.push(base + s, base + s + 1, c);
    }
  }

  /** Lumpy ellipsoid, open to `flat` (0 = whole, 0.5 = upper half only). */
  blob(
    c: Vec3,
    r: Vec3,
    hex: number,
    o: PaintOptions & {
      segs?: number;
      rings?: number;
      lump?: number;
      seed?: number;
      flat?: number;
      under?: number;
    } = {}
  ): void {
    const segs = o.segs ?? 10;
    const rings = o.rings ?? 6;
    const lump = o.lump ?? 0.12;
    const seed = o.seed ?? 0;
    const color = hexColor(hex);
    const below = o.under === undefined ? color : hexColor(o.under);
    const span = Math.PI * (1 - (o.flat ?? 0));
    const base = this.count;
    const mixed = new THREE.Color();
    for (let k = 0; k <= rings; k++) {
      const th = (k / rings) * span;
      const y = Math.cos(th);
      const s = Math.sin(th);
      for (let j = 0; j <= segs; j++) {
        const a = (j / segs) * Math.PI * 2;
        const x = s * Math.cos(a);
        const z = s * Math.sin(a);
        const n = 1 + lump * 2 * (valueNoise2(x * 1.9 + y * 1.3 + seed, z * 1.9 - y * 0.8 + seed * 1.7, 9) - 0.5);
        out.set(x / r[0], y / r[1], z / r[2]).normalize();
        mixed.copy(below).lerp(color, Math.min(1, Math.max(0, y * 0.8 + 0.55)));
        this.vertex(
          [c[0] + x * r[0] * n, c[1] + y * r[1] * n, c[2] + z * r[2] * n],
          [out.x, out.y, out.z],
          mixed,
          a * r[0] * s,
          th * r[1],
          o
        );
      }
    }
    for (let k = 0; k < rings; k++) {
      for (let j = 0; j < segs; j++) {
        const a = base + k * (segs + 1) + j;
        const b = a + segs + 1;
        this.quad(a, a + 1, b + 1, b);
      }
    }
  }

  /** Flat round plate facing up, e.g. the sawn face of a stump. `u`, `v` hold the place on the plate. */
  plate(
    c: Vec3,
    r: number,
    hex: number,
    o: PaintOptions & { segs?: number; wobble?: number; seed?: number } = {}
  ): void {
    const segs = o.segs ?? 20;
    const color = hexColor(hex);
    const mid = this.vertex(c, [0, 1, 0], color, 0, 0, o);
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const rr = r * (1 + (o.wobble ?? 0) * Math.sin(a * 5 + (o.seed ?? 0)));
      const x = Math.cos(a) * rr;
      const z = Math.sin(a) * rr;
      this.vertex([c[0] + x, c[1], c[2] + z], [0, 1, 0], color, x, z, o);
      if (s > 0) this.idx.push(mid, mid + s + 1, mid + s);
    }
  }

  /** Turns a profile of [radius, height] around the vertical at `c`; the normals point to the left of its direction. */
  lathe(
    c: Vec3,
    profile: readonly (readonly [number, number])[],
    hexes: readonly number[],
    o: PaintOptions & {
      segs?: number;
      lobes?: number;
      lobeCount?: number;
      seed?: number;
      from?: number;
      to?: number;
    } = {}
  ): void {
    const segs = o.segs ?? 16;
    const from = o.from ?? 0;
    const to = o.to ?? Math.PI * 2;
    const rows = profile.length;
    const base = this.count;
    for (let s = 0; s <= segs; s++) {
      const a = from + (s / segs) * (to - from);
      const wave = 1 + (o.lobes ?? 0) * Math.sin(a * (o.lobeCount ?? 5) + (o.seed ?? 0));
      let along = 0;
      for (let k = 0; k < rows; k++) {
        const [r, y] = profile[k]!;
        const p0 = profile[Math.max(0, k - 1)]!;
        const p1 = profile[Math.min(rows - 1, k + 1)]!;
        const dr = p1[0] - p0[0];
        const dy = p1[1] - p0[1];
        const len = Math.hypot(dr, dy) || 1;
        if (k > 0) along += Math.hypot(r - p0[0], y - p0[1]);
        const rr = r * wave;
        this.vertex(
          [c[0] + Math.cos(a) * rr, c[1] + y, c[2] + Math.sin(a) * rr],
          [(Math.cos(a) * dy) / len, -dr / len, (Math.sin(a) * dy) / len],
          hexColor(hexes[Math.min(k, hexes.length - 1)]!),
          a * r,
          along,
          o
        );
      }
    }
    for (let s = 0; s < segs; s++) {
      for (let k = 0; k < rows - 1; k++) {
        const a = base + s * rows + k;
        this.quad(a, a + rows, a + rows + 1, a + 1);
      }
    }
  }

  /** Block turned by `yaw` around the vertical, `c` its middle, `s` its full size. */
  box(c: Vec3, s: Vec3, yaw: number, hex: number, o: PaintOptions = {}): void {
    const color = hexColor(hex);
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    for (const [ax, dir] of [
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [2, 1],
      [2, -1],
    ] as const) {
      const corner = [0, 1, 2, 3].map((k) => {
        const e = [0, 0, 0];
        e[ax] = dir * 0.5;
        e[(ax + 1) % 3] = k === 0 || k === 3 ? -0.5 : 0.5;
        e[(ax + 2) % 3] = k < 2 ? -0.5 : 0.5;
        const x = e[0]! * s[0];
        const z = e[2]! * s[2];
        const n = [0, 0, 0];
        n[ax] = dir;
        return this.vertex(
          [c[0] + x * cy - z * sy, c[1] + e[1]! * s[1], c[2] + x * sy + z * cy],
          [n[0]! * cy - n[2]! * sy, n[1]!, n[0]! * sy + n[2]! * cy],
          color,
          x + z,
          e[1]! * s[1],
          o
        );
      });
      this.quad(corner[0]!, corner[1]!, corner[2]!, corner[3]!);
    }
  }

  geometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.setAttribute('aSurf', new THREE.Float32BufferAttribute(this.surf, 3));
    geo.setAttribute('aPaint', new THREE.Float32BufferAttribute(this.paint, 2));
    geo.setIndex(this.idx);
    this.faceOutwards(geo);
    return geo;
  }

  /** Winds every triangle to agree with its painted normals, so that the shapes above need not care. */
  private faceOutwards(geo: THREE.BufferGeometry): void {
    const index = geo.index!;
    const { pos, nrm } = this;
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i) * 3;
      const b = index.getX(i + 1) * 3;
      const c = index.getX(i + 2) * 3;
      const e1x = pos[b]! - pos[a]!;
      const e1y = pos[b + 1]! - pos[a + 1]!;
      const e1z = pos[b + 2]! - pos[a + 2]!;
      const e2x = pos[c]! - pos[a]!;
      const e2y = pos[c + 1]! - pos[a + 1]!;
      const e2z = pos[c + 2]! - pos[a + 2]!;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      const facing =
        nx * (nrm[a]! + nrm[b]! + nrm[c]!) +
        ny * (nrm[a + 1]! + nrm[b + 1]! + nrm[c + 1]!) +
        nz * (nrm[a + 2]! + nrm[b + 2]! + nrm[c + 2]!);
      if (facing < 0) {
        const keep = index.getX(i + 1);
        index.setX(i + 1, index.getX(i + 2));
        index.setX(i + 2, keep);
      }
    }
  }
}
