import type { Vec3 } from './sdf.ts';

/** Paper of a facet: written page, plain page, coral, ribbon red, or the dark of a shadowed fold. */
export type Paper = 'page' | 'plain' | 'coral' | 'crown' | 'beak' | 'lids';

export interface Facet {
  /** Corners, anticlockwise seen from the painted side. */
  pts: Vec3[];
  bones: string[];
  paper: Paper;
  /** Drawing cell; both wings share one. */
  cell: number;
  uv: [number, number][];
}

export interface FoldMesh {
  positions: number[];
  normals: number[];
  /** Directions for the ink line around the shape; facets of a sheet have none of their own. */
  hull: number[];
  uvs: number[];
  colors: number[];
  bones: string[];
  indices: number[];
  facets: Facet[];
}

export const FOLD_GRID = 8;
export const FOLD_BONES: { name: string; parent: string | null; rest: Vec3 }[] = [
  { name: 'root', parent: null, rest: [0, 0, 0] },
  { name: 'hips', parent: 'root', rest: [0, 0.62, -0.08] },
  { name: 'spine', parent: 'hips', rest: [0, 0.64, 0] },
  { name: 'chest', parent: 'spine', rest: [0, 0.68, 0.06] },
  { name: 'neck', parent: 'chest', rest: [0, 0.72, 0.26] },
  { name: 'head', parent: 'neck', rest: [0, 1.17, 0.4] },
  { name: 'jaw', parent: 'head', rest: [0, 1.16, 0.6] },
  { name: 'wingL1', parent: 'chest', rest: [0.07, 0.86, 0] },
  { name: 'wingL2', parent: 'wingL1', rest: [0.52, 1.0, 0] },
  { name: 'wingL3', parent: 'wingL2', rest: [0.92, 1.05, 0] },
  { name: 'wingR1', parent: 'chest', rest: [-0.07, 0.86, 0] },
  { name: 'wingR2', parent: 'wingR1', rest: [-0.52, 1.0, 0] },
  { name: 'wingR3', parent: 'wingR2', rest: [-0.92, 1.05, 0] },
  { name: 'tail1', parent: 'hips', rest: [0, 0.68, -0.24] },
  { name: 'tail2', parent: 'tail1', rest: [0, 0.95, -0.62] },
  { name: 'ribbon1', parent: 'tail2', rest: [0, 1.1, -0.82] },
  { name: 'ribbon2', parent: 'ribbon1', rest: [0, 0.92, -1.02] },
  { name: 'ribbon3', parent: 'ribbon2', rest: [0, 0.7, -1.14] },
  { name: 'boat', parent: 'root', rest: [0, 0.02, 0] },
  { name: 'sheet', parent: 'root', rest: [0, 0.02, 0] },
];

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

function facetNormal(pts: Vec3[]): Vec3 {
  let n: Vec3 = [0, 0, 0];
  for (let i = 1; i + 1 < pts.length; i++) {
    const c = cross(sub(pts[i], pts[0]), sub(pts[i + 1], pts[0]));
    n = [n[0] + c[0], n[1] + c[1], n[2] + c[2]];
  }
  return unit(n);
}

/** The other side of a facet. It keeps its first corner, so both sides split along the same diagonal. */
const turned = <T>(list: readonly T[]): T[] => [list[0], ...list.slice(1).reverse()];

/** Everything Foldwing can be folded into: the crane, a small boat and the open sheet. */
export function buildFoldwing(): FoldMesh {
  const facets: Facet[] = [];
  const groups: { from: number; to: number; sheet: Vec3 | null }[] = [];
  let cells = 0;
  type Corner = readonly [Vec3, string];

  const add = (corners: readonly Corner[], paper: Paper, cell: number, mirror: boolean): void => {
    const pts = corners.map((c) => c[0]);
    const n = facetNormal(pts);
    // Lines of writing run along the longest edge.
    let axis: Vec3 = [1, 0, 0];
    let best = 0;
    for (let i = 0; i < pts.length; i++) {
      const e = sub(pts[(i + 1) % pts.length], pts[i]);
      const l = Math.hypot(e[0], e[1], e[2]);
      if (l > best) {
        best = l;
        axis = unit(e);
      }
    }
    const up = cross(n, axis);
    const flat = pts.map((p) => [dot(p, axis), dot(p, up)] as [number, number]);
    const lo = [Math.min(...flat.map((f) => f[0])), Math.min(...flat.map((f) => f[1]))];
    const hi = [Math.max(...flat.map((f) => f[0])), Math.max(...flat.map((f) => f[1]))];
    const size = Math.max(hi[0] - lo[0], hi[1] - lo[1]);
    const cx = cell % FOLD_GRID;
    const cy = Math.floor(cell / FOLD_GRID);
    let uv = flat.map(
      ([x, y]) =>
        [
          (cx + 0.06 + (0.88 * (x - lo[0])) / size) / FOLD_GRID,
          (cy + 0.06 + (0.88 * (y - lo[1])) / size) / FOLD_GRID,
        ] as [number, number]
    );
    let out = pts;
    let bones = corners.map((c) => c[1]);
    if (mirror) {
      out = turned(pts.map((p) => [-p[0], p[1], p[2]] as Vec3));
      uv = turned(uv);
      bones = turned(bones.map((b) => b.replace(/L(\d)$/, 'R$1')));
    }
    facets.push({ pts: out, bones, paper, cell, uv });
  };
  const both = (corners: readonly Corner[], paper: Paper): void => {
    const c = cells++;
    add(corners, paper, c, false);
    add(corners, paper, c, true);
  };
  const one = (corners: readonly Corner[], paper: Paper): void => add(corners, paper, cells++, false);
  const group = (sheet: Vec3 | null, draw: () => void): void => {
    const from = facets.length;
    draw();
    groups.push({ from, to: facets.length, sheet });
  };

  // Body: a long folded diamond with a ridge.
  const B: Corner = [[0, 0.93, 0.0], 'chest'];
  const K: Corner = [[0, 0.47, 0.02], 'spine'];
  const S: Corner = [[0.19, 0.72, 0.02], 'spine'];
  const F: Corner = [[0, 0.7, 0.36], 'chest'];
  const R: Corner = [[0, 0.68, -0.36], 'hips'];
  group(null, () => {
    both([F, S, B], 'plain');
    both([S, R, B], 'plain');
    both([K, S, F], 'page');
    both([R, S, K], 'page');

    // Neck: four long folds that narrow towards the head.
    const nb: Corner = [[0, 0.88, 0.14], 'chest'];
    const nf: Corner = [[0, 0.62, 0.34], 'chest'];
    const ns: Corner = [[0.1, 0.73, 0.27], 'chest'];
    const hb: Corner = [[0, 1.25, 0.32], 'head'];
    const hf: Corner = [[0, 1.13, 0.5], 'head'];
    const hs: Corner = [[0.075, 1.18, 0.42], 'head'];
    both([hb, hs, ns, nb], 'page');
    both([hs, hf, nf, ns], 'plain');

    // Head: a cut gem with a coral crown and a long beak.
    const top: Corner = [[0, 1.5, 0.44], 'head'];
    const back: Corner = [[0, 1.27, 0.24], 'head'];
    const side: Corner = [[0.175, 1.29, 0.48], 'head'];
    const chin: Corner = [[0, 1.09, 0.5], 'head'];
    const bt: Corner = [[0, 1.36, 0.66], 'head'];
    const bs: Corner = [[0.075, 1.24, 0.69], 'head'];
    const bb: Corner = [[0, 1.15, 0.66], 'head'];
    const tip: Corner = [[0, 1.13, 1.1], 'head'];
    both([back, top, side], 'crown');
    both([top, bt, bs, side], 'plain');
    both([back, side, chin], 'plain');
    both([chin, side, bs, bb], 'plain');
    both([bt, tip, bs], 'beak');
    both([bb, bs, tip], 'beak');

    // Tail: a tall narrow fold, coral below.
    const tt: Corner = [[0, 0.84, -0.18], 'hips'];
    const tb: Corner = [[0, 0.56, -0.26], 'hips'];
    const ts: Corner = [[0.11, 0.7, -0.24], 'hips'];
    const mt: Corner = [[0, 1.05, -0.6], 'tail1'];
    const mb: Corner = [[0, 0.8, -0.66], 'tail1'];
    const ms: Corner = [[0.1, 0.93, -0.62], 'tail1'];
    const te: Corner = [[0, 1.3, -1.0], 'tail2'];
    both([tt, mt, ms, ts].reverse(), 'page');
    both([ts, ms, mb, tb].reverse(), 'coral');
    both([mt, te, ms].reverse(), 'page');
    both([ms, te, mb].reverse(), 'coral');
  });

  // Wings: one sheet each, folded twice across and once along, coral underneath.
  const wing = (corners: Corner[]): void => {
    both(corners, 'page');
    both(turned(corners), 'coral');
  };
  group([0, 0.95, 0], () => {
    const a0: Corner = [[0.05, 0.86, 0.26], 'chest'];
    const a1: Corner = [[0.05, 0.9, -0.02], 'chest'];
    const a2: Corner = [[0.05, 0.84, -0.3], 'chest'];
    const b0: Corner = [[0.5, 0.98, 0.42], 'wingL1'];
    const b1: Corner = [[0.54, 1.08, 0.02], 'wingL1'];
    const b2: Corner = [[0.5, 0.96, -0.42], 'wingL1'];
    const c0: Corner = [[0.94, 1.02, 0.36], 'wingL2'];
    const c1: Corner = [[0.92, 1.12, -0.04], 'wingL2'];
    const c2: Corner = [[0.8, 1.0, -0.46], 'wingL2'];
    const t0: Corner = [[1.36, 1.1, 0.04], 'wingL3'];
    const t1: Corner = [[1.12, 1.04, -0.36], 'wingL3'];
    wing([a0, b0, b1, a1]);
    wing([a1, b1, b2, a2]);
    wing([b0, c0, c1, b1]);
    wing([b1, c1, c2, b2]);
    wing([c0, t0, c1]);
    wing([c1, t0, t1, c2]);
  });

  // The boat: a pointed hull with a sail that is part of the same fold.
  group(null, () => {
    const at = (x: number, y: number, z: number): Corner => [[x, y, z], 'boat'];
    const bow = at(0, 0.44, 0.74);
    const stern = at(0, 0.44, -0.74);
    const keelF = at(0, 0.0, 0.34);
    const keelB = at(0, 0.0, -0.34);
    const mid = at(0.3, 0.3, 0);
    const midLow = at(0.17, 0.0, 0);
    const deckF = at(0, 0.24, 0.3);
    const deckB = at(0, 0.24, -0.3);
    both([keelF, midLow, mid, bow], 'lids');
    both([midLow, keelB, stern, mid], 'page');
    one([keelF, [[-0.17, 0, 0], 'boat'], keelB, midLow], 'plain');
    both([bow, mid, deckF], 'plain');
    both([mid, stern, deckB], 'plain');
    both([deckF, mid, deckB], 'coral');
    const peak = at(0, 0.74, 0);
    both([at(0.05, 0.22, 0.34), at(0.05, 0.22, -0.34), peak], 'page');
  });

  // The open sheet, still showing how it was folded.
  group([0, 0, 0], () => {
    const n = 3;
    const h = 0.62;
    const p = (i: number, j: number): Corner => {
      const bump = (i + j) % 2 === 0 ? 0.075 : 0.02;
      const curl = Math.max(Math.abs(i - 1.5), Math.abs(j - 1.5)) > 1.4 && (i + j) % 3 === 0 ? 0.07 : 0;
      return [[(i / n - 0.5) * 2 * h, bump + curl, (0.5 - j / n) * 2 * h * 1.15], 'sheet'];
    };
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const q = [p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)];
        const [t0, t1] =
          (i + j) % 2
            ? [
                [q[0], q[1], q[2]],
                [q[0], q[2], q[3]],
              ]
            : [
                [q[0], q[1], q[3]],
                [q[1], q[2], q[3]],
              ];
        const cell = cells++;
        // Both halves of a square share its cell, so the writing runs across the crease.
        for (const t of [t0, t1]) {
          add(t, 'page', cell, false);
          add(turned(t), 'coral', cell, false);
        }
      }
    }
  });

  const out: FoldMesh = { positions: [], normals: [], hull: [], uvs: [], colors: [], bones: [], indices: [], facets };
  const tint: Record<Paper, Vec3> = {
    page: [0.94, 0.86, 0.68],
    plain: [0.96, 0.9, 0.74],
    coral: [0.86, 0.2, 0.15],
    crown: [0.86, 0.16, 0.13],
    beak: [0.2, 0.16, 0.24],
    lids: [0.96, 0.9, 0.74],
  };
  for (const g of groups) {
    const sums = new Map<string, Vec3>();
    const key = (p: Vec3): string => p.map((v) => v.toFixed(3)).join();
    for (let f = g.from; f < g.to; f++) {
      const n = facetNormal(facets[f].pts);
      for (const p of facets[f].pts) {
        const s = sums.get(key(p)) ?? [0, 0, 0];
        sums.set(key(p), [s[0] + n[0], s[1] + n[1], s[2] + n[2]]);
      }
    }
    for (let f = g.from; f < g.to; f++) {
      const facet = facets[f];
      const n = facetNormal(facet.pts);
      const first = out.positions.length / 3;
      facet.pts.forEach((p, i) => {
        let h = sums.get(key(p))!;
        if (g.sheet) h = sub(p, g.sheet);
        out.positions.push(p[0], p[1], p[2]);
        out.normals.push(n[0], n[1], n[2]);
        const hu = unit(h);
        out.hull.push(hu[0], hu[1], hu[2]);
        out.uvs.push(facet.uv[i][0], facet.uv[i][1]);
        out.colors.push(...tint[facet.paper]);
        out.bones.push(facet.bones[i]);
      });
      for (let i = 1; i + 1 < facet.pts.length; i++) out.indices.push(first, first + i, first + i + 1);
    }
  }
  return out;
}
