import * as THREE from 'three';
import { createMaskAtlas, createMothAtlas, createPlantAtlas, MOTH_CELLS, PLANT_CELLS } from './forestArt.ts';
import { createCardMaterial, createHaloMaterial, createMistMaterial, createMoonMaterial } from './forestMaterial.ts';
import {
  CAT_TAIL,
  MASK_SIZE,
  MASK_Y,
  maskDepth,
  MOON_CENTER,
  MOON_RADIUS,
  smoothLine,
  WOLF_TAIL,
} from './forestShape.ts';
import type { CreatureAsset } from './format.ts';
import type { ExtraDef } from './resources.ts';
import type { Vec3 } from './sdf.ts';

export type Cell = readonly [number, number, number, number];
/** Bones and their shares; the shares are normalised when written. */
export type Skin = readonly (readonly [string, number])[];

const V = (p: Vec3): THREE.Vector3 => new THREE.Vector3(p[0], p[1], p[2]);

function randomFrom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface CardOpts {
  bend?: number;
  /** Pulls the shading towards this direction, so a coat of leaves is lit as one body. */
  soft?: THREE.Vector3;
  softness?: number;
  glow?: number;
  grow?: boolean;
  /** Darkens the foot of the card. */
  foot?: number;
}

export class CardBuilder {
  private readonly bones = new Map<string, number>();
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly uv: number[] = [];
  private readonly col: number[] = [];
  private readonly base: number[] = [];
  private readonly glow: number[] = [];
  private readonly grow: number[] = [];
  private readonly joints: number[] = [];
  private readonly weights: number[] = [];
  private readonly index: number[] = [];

  constructor(asset: CreatureAsset) {
    asset.bones.forEach((b, i) => this.bones.set(b.name, i));
  }

  vertex(
    p: THREE.Vector3,
    n: THREE.Vector3,
    u: number,
    v: number,
    color: THREE.Color,
    skin: Skin,
    base: THREE.Vector3 = p,
    glow = 0,
    grow = 0
  ): number {
    const id = this.pos.length / 3;
    this.pos.push(p.x, p.y, p.z);
    this.nrm.push(n.x, n.y, n.z);
    this.uv.push(u, v);
    this.col.push(color.r, color.g, color.b);
    this.base.push(base.x, base.y, base.z);
    this.glow.push(glow);
    this.grow.push(grow);
    let sum = 0;
    for (const [, w] of skin) sum += w;
    for (let k = 0; k < 4; k++) {
      const s = skin[k];
      const bone = s ? this.bones.get(s[0]) : 0;
      if (bone === undefined) throw new Error(`No bone ${s[0]}`);
      this.joints.push(bone);
      this.weights.push(s ? s[1] / sum : 0);
    }
    return id;
  }

  tri(a: number, b: number, c: number): void {
    this.index.push(a, b, c);
  }

  /** A leaf or petal: grows from `foot` along `dir`, faces `out`, folds along its middle and bends back. */
  leaf(
    foot: THREE.Vector3,
    dir: THREE.Vector3,
    out: THREE.Vector3,
    length: number,
    width: number,
    cell: Cell,
    color: THREE.Color,
    skin: Skin,
    o: CardOpts = {}
  ): void {
    const d = dir.clone().normalize();
    const n = out.clone().addScaledVector(d, -out.dot(d)).normalize();
    const x = new THREE.Vector3().crossVectors(d, n);
    const rows = 2;
    const ids: number[] = [];
    const bend = o.bend ?? 0.15;
    const c = new THREE.Color();
    for (let r = 0; r <= rows; r++) {
      const t = r / rows;
      for (let k = -1; k <= 1; k++) {
        const p = foot
          .clone()
          .addScaledVector(d, length * t)
          .addScaledVector(n, -bend * length * t * t + (k === 0 ? 0.09 : -0.02) * width)
          .addScaledVector(x, k * width * 0.5);
        const vn = n
          .clone()
          .addScaledVector(x, k * 0.35)
          .addScaledVector(d, bend * t);
        if (o.soft) vn.normalize().lerp(o.soft, o.softness ?? 0.6);
        vn.normalize();
        c.copy(color).multiplyScalar(1 - (o.foot ?? 0) * (1 - t));
        const u = cell[0] + (cell[2] - cell[0]) * (0.5 + k * 0.42);
        const v = cell[1] + (cell[3] - cell[1]) * (0.02 + 0.96 * t);
        ids.push(this.vertex(p, vn, u, v, c, skin, foot, o.glow ?? 0, o.grow ? 1 : 0));
      }
    }
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < 2; k++) {
        const a = ids[r * 3 + k];
        const b = ids[r * 3 + k + 1];
        const e = ids[(r + 1) * 3 + k];
        const f = ids[(r + 1) * 3 + k + 1];
        this.tri(a, b, f);
        this.tri(a, f, e);
      }
    }
  }

  /** A flat flower with a raised rim, facing `out`. */
  flower(
    at: THREE.Vector3,
    out: THREE.Vector3,
    size: number,
    cell: Cell,
    skin: Skin,
    glow: number,
    grow: boolean
  ): void {
    const n = out.clone().normalize();
    const x = new THREE.Vector3(0, 1, 0).cross(n);
    if (x.lengthSq() < 1e-4) x.set(1, 0, 0);
    x.normalize();
    const y = new THREE.Vector3().crossVectors(n, x);
    const white = new THREE.Color(1, 1, 1);
    const mid = this.vertex(
      at.clone().addScaledVector(n, 0.02),
      n,
      (cell[0] + cell[2]) / 2,
      (cell[1] + cell[3]) / 2,
      white,
      skin,
      at,
      glow,
      grow ? 1 : 0
    );
    const ring: number[] = [];
    const du = (cell[2] - cell[0]) / 2;
    const dv = (cell[3] - cell[1]) / 2;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const cu = Math.cos(a);
      const cv = Math.sin(a);
      const reach = 0.96;
      const p = at
        .clone()
        .addScaledVector(x, cu * size)
        .addScaledVector(y, cv * size)
        .addScaledVector(n, 0.02 + size * 0.28);
      ring.push(
        this.vertex(
          p,
          n,
          (cell[0] + cell[2]) / 2 + cu * du * reach,
          (cell[1] + cell[3]) / 2 + cv * dv * reach,
          white,
          skin,
          at,
          glow,
          grow ? 1 : 0
        )
      );
    }
    for (let i = 0; i < 8; i++) this.tri(mid, ring[i], ring[(i + 1) % 8]);
  }

  /** Solid tube; `skinAt` names the bones for each point. A negative u means no texture. */
  tube(points: THREE.Vector3[], radius: (t: number) => number, color: THREE.Color, skinAt: (i: number) => Skin): void {
    const sides = 6;
    const rings: number[][] = [];
    const tangent = new THREE.Vector3();
    const up = new THREE.Vector3(0.31, 0.93, 0.2).normalize();
    for (let i = 0; i < points.length; i++) {
      tangent
        .copy(points[Math.min(i + 1, points.length - 1)])
        .sub(points[Math.max(i - 1, 0)])
        .normalize();
      const a = new THREE.Vector3().crossVectors(tangent, up).normalize();
      const b = new THREE.Vector3().crossVectors(tangent, a);
      const r = radius(i / (points.length - 1));
      const ring: number[] = [];
      for (let k = 0; k < sides; k++) {
        const t = (k / sides) * Math.PI * 2;
        const n = a.clone().multiplyScalar(Math.cos(t)).addScaledVector(b, Math.sin(t));
        ring.push(this.vertex(points[i].clone().addScaledVector(n, r), n, -1, 0, color, skinAt(i)));
      }
      rings.push(ring);
    }
    for (let i = 0; i + 1 < rings.length; i++) {
      for (let k = 0; k < sides; k++) {
        const m = (k + 1) % sides;
        this.tri(rings[i][k], rings[i + 1][k], rings[i + 1][m]);
        this.tri(rings[i][k], rings[i + 1][m], rings[i][m]);
      }
    }
  }

  thorn(at: THREE.Vector3, dir: THREE.Vector3, length: number, color: THREE.Color, skin: Skin): void {
    const d = dir.clone().normalize();
    this.tube(
      [at, at.clone().addScaledVector(d, length)],
      (t) => length * 0.32 * (1 - t) + 0.002,
      color,
      () => skin
    );
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aColor', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aBase', new THREE.Float32BufferAttribute(this.base, 3));
    g.setAttribute('aGlow', new THREE.Float32BufferAttribute(this.glow, 1));
    g.setAttribute('aGrow', new THREE.Float32BufferAttribute(this.grow, 1));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.joints, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.weights, 4));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

// ---------------------------------------------------------------------------
// Lunadust: wings and antennae
// ---------------------------------------------------------------------------

interface WingPlan {
  cell: Cell;
  /** Root in the 512 cell, in drawing pixels. */
  root: [number, number];
  at: Vec3;
  scale: number;
  sweep: number;
  tilt: number;
  bones: string[];
  joints: number[];
}

const UPPER: WingPlan = {
  cell: MOTH_CELLS.upper,
  root: [22, 372],
  at: [0.1, 0.68, -0.18],
  scale: 0.00232,
  sweep: 0.2,
  tilt: 0.34,
  bones: ['wing1', 'wing2', 'wing3'],
  joints: [0, 0.36, 0.7],
};

const LOWER: WingPlan = {
  cell: MOTH_CELLS.lower,
  root: [24, 92],
  at: [0.09, 0.6, -0.21],
  scale: 0.00182,
  sweep: 0.26,
  tilt: 0.2,
  bones: ['low1', 'low2'],
  joints: [0, 0.45],
};

function buildWing(b: CardBuilder, w: WingPlan, side: number): void {
  const nx = 10;
  const ny = 6;
  const letter = side > 0 ? 'L' : 'R';
  const names = w.bones.map((n) => n.replace(/(\d)/, `${letter}$1`));
  const white = new THREE.Color(1, 1, 1);
  const grid: number[] = [];
  const at = (px: number, py: number): THREE.Vector3 => {
    const x = (px - w.root[0]) * w.scale;
    const y = (w.root[1] - py) * w.scale;
    const camber = 0.07 * Math.sin(Math.PI * Math.min(1, Math.max(0, x / 1.1)));
    return new THREE.Vector3(side * (w.at[0] + x), w.at[1] + y, w.at[2] - w.sweep * x - w.tilt * y + camber);
  };
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const px = (i / nx) * 512;
      const py = (j / ny) * 512;
      const p = at(px, py);
      const n = at(px + 8, py)
        .sub(p)
        .cross(at(px, py - 8).sub(p))
        .multiplyScalar(side)
        .normalize();
      const t = (px - w.root[0]) / 468;
      const skin: [string, number][] = names.map((name, k) => {
        const from = w.joints[k];
        const to = w.joints[k + 1] ?? 9;
        const inn = THREE.MathUtils.smoothstep(t, from - 0.14, from + 0.14);
        const out = THREE.MathUtils.smoothstep(t, to - 0.14, to + 0.14);
        return [name, (k === 0 ? 1 : inn) * (1 - out) + 1e-4];
      });
      const u = w.cell[0] + (w.cell[2] - w.cell[0]) * (i / nx);
      const v = w.cell[3] - (w.cell[3] - w.cell[1]) * (j / ny);
      grid.push(b.vertex(p, n, u, v, white, skin));
    }
  }
  const row = nx + 1;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = grid[j * row + i];
      const c = grid[(j + 1) * row + i];
      b.tri(a, c, c + 1);
      b.tri(a, c + 1, a + 1);
    }
  }
}

function mothExtras(asset: CreatureAsset): ExtraDef[] {
  const b = new CardBuilder(asset);
  const white = new THREE.Color(1, 1, 1);
  for (const side of [1, -1]) {
    buildWing(b, LOWER, side);
    buildWing(b, UPPER, side);
    const letter = side > 0 ? 'L' : 'R';
    const cell = MOTH_CELLS.plume;
    const steps = 6;
    const half = 0.115;
    let last: number[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      // The stem rises, then nods outwards.
      const c = new THREE.Vector3(
        side * (0.12 + 0.3 * t + 0.1 * t * t),
        1.08 + 0.62 * t - 0.16 * t * t,
        0.1 - 0.06 * t
      );
      const d = new THREE.Vector3(side * (0.3 + 0.2 * t), 0.62 - 0.32 * t, -0.06).normalize();
      const n = new THREE.Vector3(side * 0.12, 0.28, 0.95);
      n.addScaledVector(d, -n.dot(d)).normalize();
      const x = new THREE.Vector3().crossVectors(n, d);
      const skin: Skin = [
        [`ear${letter}1`, 1 - THREE.MathUtils.smoothstep(t, 0.2, 0.7) + 1e-4],
        [`ear${letter}2`, THREE.MathUtils.smoothstep(t, 0.2, 0.7) + 1e-4],
      ];
      const ring: number[] = [];
      for (const k of [-1, 0, 1]) {
        const p = c
          .clone()
          .addScaledVector(x, k * half * 1.05)
          .addScaledVector(n, k === 0 ? 0.03 : 0);
        ring.push(
          b.vertex(
            p,
            n,
            cell[0] + (cell[2] - cell[0]) * t,
            (cell[1] + cell[3]) / 2 + k * 0.5 * (cell[3] - cell[1]) * 0.5,
            white,
            skin,
            p,
            0.25
          )
        );
      }
      if (last.length) {
        for (let k = 0; k < 2; k++) {
          b.tri(last[k], last[k + 1], ring[k + 1]);
          b.tri(last[k], ring[k + 1], ring[k]);
        }
      }
      last = ring;
    }
  }
  return [{ kind: 'skinned', role: 'static', geo: b.build(), mat: createCardMaterial({ map: createMothAtlas() }) }];
}

// ---------------------------------------------------------------------------
// Briarfang: briar collar, vines and blossoms
// ---------------------------------------------------------------------------

const VINE = new THREE.Color(0x3f8a34);
const VINE_DARK = new THREE.Color(0x2c6a30);
const LEAF_GREENS = [0x6cc24a, 0x4da63e, 0x8ed45a].map((h) => new THREE.Color(h));
const THORN = new THREE.Color(0xd9a566);

interface Coil {
  from: THREE.Vector3;
  to: THREE.Vector3;
  r0: number;
  r1: number;
  bones: [string, string];
}

/** A vine wound round a chain of limb segments, with leaves and thorns along it. */
function wind(
  b: CardBuilder,
  coils: Coil[],
  turns: number,
  start: number,
  thick: number,
  leafSize: number,
  flip: number
): void {
  const pts: THREE.Vector3[] = [];
  const outs: THREE.Vector3[] = [];
  const skins: Skin[] = [];
  const per = Math.max(6, Math.round((turns * 9) / coils.length));
  for (let c = 0; c < coils.length; c++) {
    const { from, to, r0, r1, bones } = coils[c];
    const axis = to.clone().sub(from).normalize();
    const x = new THREE.Vector3(0, 0, 1);
    if (Math.abs(axis.z) > 0.8) x.set(0, 1, 0);
    x.addScaledVector(axis, -x.dot(axis)).normalize();
    const y = new THREE.Vector3().crossVectors(axis, x);
    for (let i = c === 0 ? 0 : 1; i <= per; i++) {
      const t = i / per;
      const a = start + flip * ((c + t) / coils.length) * turns * Math.PI * 2;
      const out = x.clone().multiplyScalar(Math.cos(a)).addScaledVector(y, Math.sin(a));
      const r = r0 + (r1 - r0) * t;
      pts.push(from.clone().lerp(to, t).addScaledVector(out, r));
      outs.push(out);
      skins.push([
        [bones[0], 1 - t + 0.001],
        [bones[1], t + 0.001],
      ]);
    }
  }
  b.tube(
    pts,
    (t) => thick * (0.75 + 0.5 * Math.sin(Math.PI * t)),
    VINE,
    (i) => skins[i]
  );
  for (let i = 2; i < pts.length - 1; i += 2) {
    const along = pts[i + 1]
      .clone()
      .sub(pts[i - 1])
      .normalize();
    if (i % 4 === 0) {
      b.leaf(
        pts[i],
        outs[i]
          .clone()
          .multiplyScalar(0.75)
          .addScaledVector(along, 0.6)
          .add(new THREE.Vector3(0, 0.25, 0)),
        outs[i]
          .clone()
          .multiplyScalar(0.5)
          .add(new THREE.Vector3(0, 0.8, 0.2)),
        leafSize,
        leafSize * 0.66,
        PLANT_CELLS.leaf,
        LEAF_GREENS[(i / 2) % 3],
        skins[i],
        { bend: 0.25 }
      );
    } else b.thorn(pts[i], outs[i].clone().addScaledVector(along, 0.3), thick * 3.1, THORN, skins[i]);
  }
}

function wolfExtras(asset: CreatureAsset): ExtraDef[] {
  const b = new CardBuilder(asset);
  const rest = new Map(asset.bones.map((x) => [x.name, V(x.rest)]));
  const at = (name: string): THREE.Vector3 => rest.get(name)!;

  // Collar: two briars twisted into a ring that lies on the chest fur.
  const centre = new THREE.Vector3(0, 0.86, 0.27);
  const e1 = new THREE.Vector3(1, 0, 0);
  const e2 = new THREE.Vector3(0, -0.5, 0.86).normalize();
  const nrm = new THREE.Vector3().crossVectors(e2, e1).normalize();
  const ring = (a: number, grow: number): THREE.Vector3 =>
    centre
      .clone()
      .addScaledVector(e1, Math.sin(a) * (0.285 + grow))
      .addScaledVector(e2, Math.cos(a) * (0.275 + grow));
  const skin: Skin = [
    ['chest', 0.55],
    ['neck', 0.45],
  ];
  for (const strand of [0, 1]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const w = a * 5 + strand * Math.PI;
      pts.push(ring(a, 0.026 * Math.cos(w)).addScaledVector(nrm, 0.03 * Math.sin(w)));
    }
    b.tube(
      pts,
      () => 0.026,
      strand ? VINE_DARK : VINE,
      () => skin
    );
  }
  const rnd = randomFrom(71);
  for (let i = 0; i < 26; i++) {
    const a = ((i + rnd() * 0.4) / 26) * Math.PI * 2;
    const p = ring(a, 0.02);
    const out = p.clone().sub(centre).normalize();
    const lift = i % 2 === 0 ? 0.55 : -0.55;
    b.leaf(
      p,
      out.clone().addScaledVector(nrm, lift + (rnd() - 0.5) * 0.3),
      out.clone().multiplyScalar(0.5).addScaledVector(nrm, 0.9),
      0.17 + rnd() * 0.05,
      0.115,
      PLANT_CELLS.leaf,
      LEAF_GREENS[i % 3],
      skin,
      { bend: 0.3 }
    );
    if (i % 3 === 1) b.thorn(p, out.clone().addScaledVector(nrm, 0.4), 0.085, THORN, skin);
  }
  for (const a of [-0.62, 0.02, 0.66, 1.7, -1.75, 2.7, -2.75]) {
    const p = ring(a, 0.05);
    const out = p.clone().sub(centre).normalize().addScaledVector(nrm, 0.45);
    b.flower(
      p.addScaledVector(nrm, 0.03),
      out,
      Math.abs(a) < 1 ? 0.085 : 0.075,
      PLANT_CELLS.blossom,
      skin,
      0.35,
      false
    );
  }

  for (const s of ['L', 'R']) {
    const sg = s === 'L' ? 1 : -1;
    const fore: [string, string] = [`fore${s}Lower`, `fore${s}Lower`];
    wind(
      b,
      [
        {
          from: at(`fore${s}Upper`)
            .clone()
            .add(new THREE.Vector3(0, -0.14, 0.01)),
          to: at(`fore${s}Lower`),
          r0: 0.1,
          r1: 0.088,
          bones: [`fore${s}Upper`, `fore${s}Lower`],
        },
        { from: at(`fore${s}Lower`), to: at(`fore${s}Paw`), r0: 0.088, r1: 0.082, bones: fore },
      ],
      2.1,
      sg * 0.6,
      0.0165,
      0.11,
      sg
    );
    wind(
      b,
      [
        {
          from: at(`hind${s}Lower`),
          to: at(`hind${s}Paw`)
            .clone()
            .add(new THREE.Vector3(0, 0.02, 0)),
          r0: 0.1,
          r1: 0.08,
          bones: [`hind${s}Lower`, `hind${s}Lower`],
        },
      ],
      1.5,
      sg * 1.8,
      0.0165,
      0.11,
      sg
    );
    b.flower(
      at(`fore${s}Lower`)
        .clone()
        .add(new THREE.Vector3(sg * 0.08, 0.05, 0.07)),
      new THREE.Vector3(sg * 0.6, 0.2, 0.8),
      0.06,
      PLANT_CELLS.blossom,
      [[`fore${s}Lower`, 1]],
      0.35,
      false
    );
  }

  const tail: Coil[] = [];
  const spine = smoothLine(
    WOLF_TAIL.map((t) => t.p),
    3
  );
  const fur = (i: number): number => {
    const a = Math.min(WOLF_TAIL.length - 2, Math.floor(i / 3));
    return WOLF_TAIL[a].r + (WOLF_TAIL[a + 1].r - WOLF_TAIL[a].r) * (i / 3 - a) + 0.02;
  };
  for (let i = 3; i + 1 < spine.length; i++) {
    const bone = `tail${Math.floor(i / 3) + 1}`;
    tail.push({ from: V(spine[i]), to: V(spine[i + 1]), r0: fur(i), r1: fur(i + 1), bones: [bone, bone] });
  }
  wind(b, tail, 2.9, 0.4, 0.021, 0.15, 1);
  for (const [i, dx, dy, dz] of [
    [2, 0.6, 0.5, -0.6],
    [3, -0.7, 0.2, 0.7],
    [4, 0.5, 0.6, 0.4],
  ] as const) {
    const out = new THREE.Vector3(dx, dy, dz).normalize();
    const p = V(WOLF_TAIL[i].p).addScaledVector(out, WOLF_TAIL[i].r + 0.035);
    b.flower(p, out, 0.08, PLANT_CELLS.blossom, [[`tail${i + 1}`, 1]], 0.35, false);
  }
  // Sprigs that stand up out of the moss.
  for (const [x, y, z, r] of [
    [0.1, 1.0, 0.1, 0.5],
    [-0.12, 0.99, 0.03, -0.6],
    [0.03, 0.95, -0.14, 0.2],
  ] as const) {
    for (const k of [-1, 1]) {
      b.leaf(
        new THREE.Vector3(x, y - 0.02, z),
        new THREE.Vector3(k * 0.7 + r * 0.3, 0.8, -0.2),
        new THREE.Vector3(-k * 0.4, 0.8, 0.4),
        0.13,
        0.085,
        PLANT_CELLS.leaf,
        LEAF_GREENS[2],
        [
          ['chest', 0.6],
          ['spine', 0.4],
        ],
        { bend: 0.35 }
      );
    }
  }
  return [{ kind: 'skinned', role: 'static', geo: b.build(), mat: createCardMaterial({ map: createPlantAtlas() }) }];
}

// ---------------------------------------------------------------------------
// The Moonthief: leaf mantle, mane, moonflowers, moon and mist
// ---------------------------------------------------------------------------

const COPPER = [0xe08038, 0xd0602c, 0xb8402e, 0xa22c38, 0xe89a48].map((h) => new THREE.Color(h));
const WINE = [0x7c1c32, 0x94263a, 0x641630].map((h) => new THREE.Color(h));

function buildMask(asset: CreatureAsset): THREE.BufferGeometry {
  const b = new CardBuilder(asset);
  const nx = 24;
  const ny = 30;
  const white = new THREE.Color(1, 1, 1);
  const at = (u: number, v: number): THREE.Vector3 => {
    const x = (u - 0.5) * MASK_SIZE;
    const y = MASK_Y + (v - 0.5) * MASK_SIZE;
    return new THREE.Vector3(x, y, maskDepth(x, y));
  };
  const ids: number[] = [];
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const u = 0.12 + (0.76 * i) / nx;
      const v = j / ny;
      const p = at(u, v);
      const n = at(u + 0.012, v)
        .sub(at(u - 0.012, v))
        .cross(at(u, v + 0.012).sub(at(u, v - 0.012)))
        .normalize();
      ids.push(b.vertex(p, n, u, v, white, [['head', 1]]));
    }
  }
  const w = nx + 1;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * w + i;
      b.tri(ids[a], ids[a + 1], ids[a + w + 1]);
      b.tri(ids[a], ids[a + w + 1], ids[a + w]);
    }
  }
  return b.build();
}

function lordExtras(asset: CreatureAsset): ExtraDef[] {
  const b = new CardBuilder(asset);
  const rnd = randomFrom(4711);
  const neck = new THREE.Vector3(0, 2.45, -0.12);
  const mantleSkin = (a: number, low: number): Skin => {
    const x = Math.sin(a);
    const z = Math.cos(a);
    const side = Math.abs(x) * low;
    return [
      ['chest', 1.05 - low * 0.75],
      [x > 0 ? 'mantleL' : 'mantleR', side + 0.001],
      [z > 0 ? 'mantleF' : 'mantleB', Math.abs(z) * low + 0.001],
    ];
  };

  // Shingled from the lowest, longest row up to the collar.
  const rows = [
    { n: 27, rx: 1.36, rz: 0.9, y: 2.06, len: 0.66, out: 0.5, up: -0.95, low: 1, wine: 0.22 },
    { n: 26, rx: 1.26, rz: 0.84, y: 2.3, len: 0.64, out: 0.85, up: -0.62, low: 0.85, wine: 0.2 },
    { n: 23, rx: 1.06, rz: 0.72, y: 2.52, len: 0.6, out: 1, up: -0.32, low: 0.6, wine: 0.35 },
    { n: 19, rx: 0.8, rz: 0.58, y: 2.68, len: 0.54, out: 1, up: -0.08, low: 0.35, wine: 0.6 },
    { n: 15, rx: 0.54, rz: 0.42, y: 2.78, len: 0.46, out: 0.9, up: 0.25, low: 0.1, wine: 0.95 },
    { n: 12, rx: 0.34, rz: 0.34, y: 2.84, len: 0.46, out: 0.9, up: 0.2, low: 0.05, wine: 0.8 },
    { n: 7, rx: 0.12, rz: 0.2, y: 2.87, len: 0.4, out: 0.8, up: 0.3, low: 0, wine: 0.6 },
  ];
  rows.forEach((row, ri) => {
    for (let i = 0; i < row.n; i++) {
      const a = ((i + (ri % 2) * 0.5 + (rnd() - 0.5) * 0.35) / row.n) * Math.PI * 2;
      const ux = Math.sin(a);
      const uz = Math.cos(a);
      const front = Math.max(0, uz) ** 3;
      if (ri > 3 && front > 0.2) continue;
      const foot = new THREE.Vector3(
        ux * row.rx,
        row.y + (rnd() - 0.5) * 0.06 - front * (ri < 2 ? 0.14 : 0.5),
        neck.z + uz * row.rz + front * 0.12
      );
      const dir = new THREE.Vector3(ux * row.out, row.up + (rnd() - 0.5) * 0.24, uz * row.out);
      const out = new THREE.Vector3(ux * 0.55, 0.9, uz * 0.55);
      const palette = rnd() < row.wine ? WINE : COPPER;
      const tint = palette[Math.floor(rnd() * palette.length)];
      b.leaf(
        foot,
        dir,
        out,
        row.len * (0.88 + rnd() * 0.28),
        row.len * (0.6 + rnd() * 0.12),
        rnd() < 0.45 ? PLANT_CELLS.lobed : PLANT_CELLS.leaf,
        tint,
        mantleSkin(a, row.low),
        { bend: 0.22, soft: out.clone().normalize(), softness: 0.55, foot: 0.62 }
      );
    }
  });

  // Mane: three wreaths standing out behind the mask, wine inside and copper at the tips.
  const face = new THREE.Vector3(0, 2.8, 0.42);
  const wreaths = [
    { n: 21, rx: 0.5, ry: 0.66, z: -0.2, len: 0.8, back: -0.6, wine: 0.15 },
    { n: 19, rx: 0.45, ry: 0.62, z: -0.05, len: 0.6, back: -0.3, wine: 0.5 },
    { n: 17, rx: 0.4, ry: 0.56, z: 0.08, len: 0.36, back: 0.05, wine: 1 },
  ];
  wreaths.forEach((w, wi) => {
    for (let i = 0; i < w.n; i++) {
      const a = ((i + (wi % 2) * 0.5) / w.n) * Math.PI * 2 + (rnd() - 0.5) * 0.12;
      const ux = Math.sin(a);
      const uy = Math.cos(a);
      const crown = Math.max(0, uy) ** 2;
      const palette = rnd() < w.wine ? WINE : COPPER;
      // Clear of the chin below and of the horns and the moon above.
      if (wi > 0 && (uy < -0.4 || uy > 0.55)) continue;
      const foot = new THREE.Vector3(ux * w.rx, face.y + uy * w.ry, face.z + w.z - 0.18 * crown);
      const out = new THREE.Vector3(ux * 0.35, uy * 0.35 + 0.25, 1);
      b.leaf(
        foot,
        new THREE.Vector3(ux, uy * 0.9 - 0.12, w.back + (rnd() - 0.5) * 0.2),
        out,
        w.len * (0.86 + rnd() * 0.3) * (1 - 0.35 * crown) * (1 + 0.3 * Math.max(0, -uy)),
        w.len * 0.56,
        rnd() < 0.3 ? PLANT_CELLS.lobed : PLANT_CELLS.leaf,
        palette[Math.floor(rnd() * palette.length)],
        [
          ['head', 0.8],
          ['neck', 0.2],
        ],
        { bend: 0.12, soft: out.clone().normalize(), softness: 0.35, foot: 0.6 }
      );
    }
  });

  // Tufts at the elbows and wrists.
  const rest = new Map(asset.bones.map((x) => [x.name, V(x.rest)]));
  for (const s of ['L', 'R']) {
    const sg = s === 'L' ? 1 : -1;
    for (const [bone, r, len, n] of [
      [`fore${s}Lower`, 0.17, 0.36, 9],
      [`fore${s}Paw`, 0.14, 0.26, 7],
    ] as const) {
      const c = rest.get(bone)!;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const o = new THREE.Vector3(Math.sin(a), 0.25, Math.cos(a) * 0.9);
        b.leaf(
          c.clone().addScaledVector(o, r),
          o.clone().add(new THREE.Vector3(sg * 0.15, 0.55, -0.2)),
          o.clone().add(new THREE.Vector3(0, 0.6, 0)),
          len * (0.85 + rnd() * 0.3),
          len * 0.6,
          PLANT_CELLS.leaf,
          COPPER[i % COPPER.length],
          [[bone, 1]],
          { bend: 0.3, foot: 0.5 }
        );
      }
    }
  }

  // Moonflowers sleep folded in the mane and mantle until he is freed.
  const flowerSkin: Skin = [
    ['head', 0.8],
    ['neck', 0.2],
  ];
  for (const [a, r, size] of [
    [0.95, 0.8, 0.2],
    [-0.9, 0.84, 0.21],
    [1.6, 0.76, 0.17],
    [-1.62, 0.74, 0.18],
    [2.25, 0.84, 0.2],
    [-2.3, 0.82, 0.18],
    [2.95, 0.9, 0.16],
  ] as const) {
    b.flower(
      new THREE.Vector3(Math.sin(a) * r * 0.9, face.y + Math.cos(a) * r, face.z + 0.12),
      new THREE.Vector3(Math.sin(a) * 0.45, 0.5, 1),
      size,
      PLANT_CELLS.moonflower,
      flowerSkin,
      0.75,
      true
    );
  }
  for (const [a, k, size] of [
    [1.1, 1, 0.24],
    [-1.05, 1, 0.23],
    [1.75, 0.86, 0.2],
    [-1.8, 0.9, 0.21],
    [2.5, 0.92, 0.23],
    [-2.55, 0.84, 0.22],
    [3.1, 0.7, 0.24],
    [0.62, 0.95, 0.19],
    [-0.6, 0.98, 0.2],
  ] as const) {
    const ux = Math.sin(a);
    const uz = Math.cos(a);
    b.flower(
      new THREE.Vector3(ux * 1.42 * k, 2.36 + (1 - k) * 0.9, neck.z + uz * 1.04 * k),
      new THREE.Vector3(ux * 0.7, 0.9, uz * 0.7),
      size,
      PLANT_CELLS.moonflower,
      mantleSkin(a, 0.75),
      0.75,
      true
    );
  }

  const moon = new THREE.SphereGeometry(MOON_RADIUS, 32, 20);
  const halo = new THREE.PlaneGeometry(2, 2);
  const mist = new THREE.CylinderGeometry(0.72, 1.5, 1.5, 28, 6, true);
  mist.translate(0, 0.72, -0.05);
  return [
    {
      kind: 'skinned',
      role: 'static',
      geo: b.build(),
      mat: createCardMaterial({ map: createPlantAtlas(), wither: true }),
    },
    {
      kind: 'skinned',
      role: 'static',
      geo: buildMask(asset),
      mat: createCardMaterial({ map: createMaskAtlas(), mask: true }),
    },
    { kind: 'boneMesh', role: 'moon', bone: 'head', bindPos: MOON_CENTER, geo: moon, mat: createMoonMaterial() },
    {
      kind: 'boneMesh',
      role: 'moonHalo',
      bone: 'head',
      bindPos: MOON_CENTER,
      geo: halo,
      mat: createHaloMaterial(0xbcd2ff, 0.55, true),
      baseScale: 1.45,
    },
    { kind: 'boneMesh', role: 'mist', bone: 'root', bindPos: [0, 0, 0], geo: mist, mat: createMistMaterial() },
  ];
}

function catExtras(): ExtraDef[] {
  const tip = CAT_TAIL[CAT_TAIL.length - 1];
  return [
    {
      kind: 'boneMesh',
      role: 'glow',
      bone: 'tail5',
      bindPos: tip,
      geo: new THREE.PlaneGeometry(2, 2),
      mat: createHaloMaterial(0xff7a30, 0.6, false),
      baseScale: 0.36,
    },
  ];
}

/** Leaves, wings, the moon: everything on the forest creatures that is not sculpted. */
export function buildForestExtras(asset: CreatureAsset): ExtraDef[] {
  switch (asset.id) {
    case 'duskpaw':
      return catExtras();
    case 'lunadust':
      return mothExtras(asset);
    case 'briarfang':
      return wolfExtras(asset);
    case 'moonthief':
      return lordExtras(asset);
    default:
      return [];
  }
}
