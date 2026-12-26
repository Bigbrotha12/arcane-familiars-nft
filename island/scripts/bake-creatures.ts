import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CreatureId } from '../src/core/contracts.ts';
import type { Anchor, CreatureAsset, DecodedMesh } from '../src/creatures/format.ts';
import { Sculpt } from '../src/creatures/sdf.ts';
import type { SculptDef, Vec3 } from '../src/creatures/sdf.ts';
import { PROFILES } from '../src/creatures/profiles.ts';
import { SCULPTS } from '../src/creatures/sculpts.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, '../public/creatures');
fs.mkdirSync(outDir, { recursive: true });

const ALL: CreatureId[] = [
  'cinderKit',
  'cometPup',
  'rippleDrake',
  'fernhop',
  'zephyrPip',
  'honeyguard',
  'meadowGuardian',
  'driftshell',
  'geodig',
  'pingwing',
  'caveWarden',
  'foxfire',
  'basaltusk',
  'kettletoad',
  'emberTitan',
  'glinthare',
  'hushowl',
  'mammoss',
  'frostQueen',
  'duskpaw',
  'lunadust',
  'briarfang',
  'moonthief',
  'quillcoil',
  'glyphstone',
  'foldwing',
  'reader',
];

interface CollapseItem {
  cost: number;
  u: number;
  v: number;
  vu: number;
  vv: number;
  x: number;
  y: number;
  z: number;
}

class CollapseHeap {
  private items: CollapseItem[] = [];
  get size(): number {
    return this.items.length;
  }
  push(item: CollapseItem): void {
    const a = this.items;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].cost <= a[i].cost) break;
      const tmp = a[p];
      a[p] = a[i];
      a[i] = tmp;
      i = p;
    }
  }
  pop(): CollapseItem | null {
    const a = this.items;
    if (a.length === 0) return null;
    const top = a[0];
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].cost < a[m].cost) m = l;
        if (r < a.length && a[r].cost < a[m].cost) m = r;
        if (m === i) break;
        const tmp = a[m];
        a[m] = a[i];
        a[i] = tmp;
        i = m;
      }
    }
    return top;
  }
}

function decimateMesh(
  posIn: number[],
  nrmIn: number[],
  colIn: number[],
  jntIn: number[],
  wgtIn: number[],
  trisIn: number[],
  sculpt: Sculpt,
  target: number,
  even: boolean
): { pos: number[]; nrm: number[]; col: number[]; jnt: number[]; wgt: number[]; tris: number[] } {
  const n = posIn.length / 3;
  const px = new Float64Array(n);
  const py = new Float64Array(n);
  const pz = new Float64Array(n);
  const col = new Float64Array(n * 3);
  const jnt = new Uint8Array(n * 4);
  const wgt = new Uint8Array(n * 4);
  const hidden = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    px[i] = posIn[i * 3];
    py[i] = posIn[i * 3 + 1];
    pz[i] = posIn[i * 3 + 2];
    col[i * 3] = colIn[i * 3];
    col[i * 3 + 1] = colIn[i * 3 + 1];
    col[i * 3 + 2] = colIn[i * 3 + 2];
    for (let k = 0; k < 4; k++) {
      jnt[i * 4 + k] = jntIn[i * 4 + k];
      wgt[i * 4 + k] = wgtIn[i * 4 + k];
    }
    const d = sculpt.distance(
      px[i] + nrmIn[i * 3] * 0.11,
      py[i] + nrmIn[i * 3 + 1] * 0.11,
      pz[i] + nrmIn[i * 3 + 2] * 0.11
    );
    hidden[i] = d < 0.058 ? 1 : 0;
  }

  const tri = new Int32Array(trisIn);
  const triAlive = new Uint8Array(tri.length / 3).fill(1);
  const vertTris: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  for (let t = 0; t < tri.length / 3; t++) {
    vertTris[tri[t * 3]].add(t);
    vertTris[tri[t * 3 + 1]].add(t);
    vertTris[tri[t * 3 + 2]].add(t);
  }

  const Q = new Float64Array(n * 10);
  const addPlane = (v: number, a: number, b: number, c: number, d: number, w: number) => {
    const o = v * 10;
    Q[o] += w * a * a;
    Q[o + 1] += w * a * b;
    Q[o + 2] += w * a * c;
    Q[o + 3] += w * a * d;
    Q[o + 4] += w * b * b;
    Q[o + 5] += w * b * c;
    Q[o + 6] += w * b * d;
    Q[o + 7] += w * c * c;
    Q[o + 8] += w * c * d;
    Q[o + 9] += w * d * d;
  };
  for (let t = 0; t < tri.length / 3; t++) {
    const ia = tri[t * 3],
      ib = tri[t * 3 + 1],
      ic = tri[t * 3 + 2];
    const ax = px[ia],
      ay = py[ia],
      az = pz[ia];
    const ux = px[ib] - ax,
      uy = py[ib] - ay,
      uz = pz[ib] - az;
    const vx = px[ic] - ax,
      vy = py[ic] - ay,
      vz = pz[ic] - az;
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const area = 0.5 * Math.hypot(nx, ny, nz);
    if (area < 1e-12) {
      triAlive[t] = 0;
      continue;
    }
    const a = nx / (area * 2),
      b = ny / (area * 2),
      c = nz / (area * 2);
    const d = -(a * ax + b * ay + c * az);
    addPlane(ia, a, b, c, d, area);
    addPlane(ib, a, b, c, d, area);
    addPlane(ic, a, b, c, d, area);
  }

  const quadError = (q: Float64Array, o: number, x: number, y: number, z: number): number => {
    const q0 = q[o],
      q1 = q[o + 1],
      q2 = q[o + 2],
      q3 = q[o + 3],
      q4 = q[o + 4],
      q5 = q[o + 5],
      q6 = q[o + 6],
      q7 = q[o + 7],
      q8 = q[o + 8],
      q9 = q[o + 9];
    return (
      q0 * x * x + q4 * y * y + q7 * z * z + 2 * (q1 * x * y + q2 * x * z + q5 * y * z + q3 * x + q6 * y + q8 * z) + q9
    );
  };

  const comb = new Float64Array(10);
  const nrm = Float64Array.from(nrmIn);
  const evenEdge = (u: number, v: number): CollapseItem => {
    const len2 = (px[u] - px[v]) ** 2 + (py[u] - py[v]) ** 2 + (pz[u] - pz[v]) ** 2;
    let cdiff = 0;
    for (let k = 0; k < 3; k++) cdiff = Math.max(cdiff, Math.abs(col[u * 3 + k] - col[v * 3 + k]));
    const facing = nrm[u * 3] * nrm[v * 3] + nrm[u * 3 + 1] * nrm[v * 3 + 1] + nrm[u * 3 + 2] * nrm[v * 3 + 2];
    const bend = Math.min(1, Math.max(0, 1 - facing));
    const cost = len2 * (1 + 7 * Math.min(0.5, cdiff) + 9 * bend);
    const x = (px[u] + px[v]) * 0.5,
      y = (py[u] + py[v]) * 0.5,
      z = (pz[u] + pz[v]) * 0.5;
    return { cost, u, v, vu: ver[u], vv: ver[v], x, y, z };
  };

  const evaluateEdge = (u: number, v: number): CollapseItem => {
    if (even) return evenEdge(u, v);
    const ou = u * 10,
      ov = v * 10;
    for (let k = 0; k < 10; k++) comb[k] = Q[ou + k] + Q[ov + k];
    const q0 = comb[0],
      q1 = comb[1],
      q2 = comb[2],
      q3 = comb[3],
      q4 = comb[4],
      q5 = comb[5],
      q6 = comb[6],
      q7 = comb[7],
      q8 = comb[8];
    const det = q0 * (q4 * q7 - q5 * q5) - q1 * (q1 * q7 - q5 * q2) + q2 * (q1 * q5 - q4 * q2);
    const mx = (px[u] + px[v]) * 0.5,
      my = (py[u] + py[v]) * 0.5,
      mz = (pz[u] + pz[v]) * 0.5;
    const edgeLen = Math.hypot(px[u] - px[v], py[u] - py[v], pz[u] - pz[v]);
    let bx = mx,
      by = my,
      bz = mz;
    let bestErr = quadError(comb, 0, mx, my, mz);
    const test = (x: number, y: number, z: number) => {
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
      if (Math.hypot(x - mx, y - my, z - mz) > edgeLen * 2.2) return;
      const e = quadError(comb, 0, x, y, z);
      if (e < bestErr) {
        bestErr = e;
        bx = x;
        by = y;
        bz = z;
      }
    };
    if (Math.abs(det) > 1e-12) {
      const x = (-q3 * (q4 * q7 - q5 * q5) - q1 * (-q6 * q7 + q5 * q8) + q2 * (-q6 * q5 + q4 * q8)) / det;
      const y = (q0 * (-q6 * q7 + q5 * q8) + q3 * (q1 * q7 - q5 * q2) + q2 * (-q1 * q8 + q6 * q2)) / det;
      const z = (q0 * (-q4 * q8 + q5 * q6) - q1 * (-q1 * q8 + q2 * q6) - q3 * (q1 * q5 - q4 * q2)) / det;
      if (Math.hypot(x - mx, y - my, z - mz) <= edgeLen * 0.55) test(x, y, z);
    }
    test(mx, my, mz);
    test(px[u], py[u], pz[u]);
    test(px[v], py[v], pz[v]);
    let cdiff = 0;
    for (let k = 0; k < 3; k++) cdiff = Math.max(cdiff, Math.abs(col[u * 3 + k] - col[v * 3 + k]));
    let wdiff = 0;
    for (let k = 0; k < 4; k++) {
      const wu = wgt[u * 4 + k] / 255,
        wv = wgt[v * 4 + k] / 255;
      if (jnt[u * 4 + k] !== jnt[v * 4 + k]) wdiff = Math.max(wdiff, Math.max(wu, wv));
      else wdiff = Math.max(wdiff, Math.abs(wu - wv));
    }
    const penalty = cdiff * cdiff * 0.4 + wdiff * wdiff * 0.2;
    const factor = hidden[u] && hidden[v] ? 0.08 : hidden[u] || hidden[v] ? 0.35 : 1;
    const cost = (Math.max(0, bestErr) + penalty + edgeLen * 1e-7) * factor;
    return { cost, u, v, vu: ver[u], vv: ver[v], x: bx, y: by, z: bz };
  };

  const ver = new Int32Array(n);
  const heap = new CollapseHeap();
  const seen = new Set<number>();
  for (let t = 0; t < tri.length / 3; t++) {
    if (!triAlive[t]) continue;
    for (let e = 0; e < 3; e++) {
      const a = tri[t * 3 + e],
        b = tri[t * 3 + ((e + 1) % 3)];
      const lo = Math.min(a, b),
        hi = Math.max(a, b);
      const key = lo * n + hi;
      if (seen.has(key)) continue;
      seen.add(key);
      heap.push(evaluateEdge(lo, hi));
    }
  }
  const vertAlive = new Uint8Array(n).fill(1);
  let aliveCount = n;
  let iterations = 0;
  const maxIterations = Math.max(200000, n * 6);
  while (aliveCount > target && heap.size > 0 && iterations < maxIterations) {
    iterations++;
    const it = heap.pop()!;
    const u = it.u,
      v = it.v;
    if (!vertAlive[u] || !vertAlive[v] || ver[u] !== it.vu || ver[v] !== it.vv) continue;
    const triNormal = (a: number, b: number, c: number, upx: number, upy: number, upz: number) => {
      const ax = a === u ? upx : px[a],
        ay = a === u ? upy : py[a],
        az = a === u ? upz : pz[a];
      const bx = b === u ? upx : px[b],
        by = b === u ? upy : py[b],
        bz = b === u ? upz : pz[b];
      const cx = c === u ? upx : px[c],
        cy = c === u ? upy : py[c],
        cz = c === u ? upz : pz[c];
      const ux = bx - ax,
        uy = by - ay,
        uz = bz - az;
      const vx = cx - ax,
        vy = cy - ay,
        vz = cz - az;
      return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    };
    let flip = false;
    for (let side = 0; side < 2 && !flip; side++) {
      const src = side === 0 ? u : v;
      for (const t of vertTris[src]) {
        if (!triAlive[t]) continue;
        const i0 = tri[t * 3],
          i1 = tri[t * 3 + 1],
          i2 = tri[t * 3 + 2];
        const n0 = i0 === v ? u : i0,
          n1 = i1 === v ? u : i1,
          n2 = i2 === v ? u : i2;
        if (n0 === n1 || n1 === n2 || n2 === n0) continue;
        const o = triNormal(i0, i1, i2, px[u], py[u], pz[u]);
        const n = triNormal(n0, n1, n2, it.x, it.y, it.z);
        const ol = Math.hypot(o[0], o[1], o[2]);
        const nl = Math.hypot(n[0], n[1], n[2]);
        if (nl < 1e-12) {
          flip = true;
          break;
        }
        if (ol > 1e-12 && o[0] * n[0] + o[1] * n[1] + o[2] * n[2] < ol * nl * 0.12) {
          flip = true;
          break;
        }
      }
    }
    if (flip) continue;
    const oldUx = px[u],
      oldUy = py[u],
      oldUz = pz[u];
    const oldVx = px[v],
      oldVy = py[v],
      oldVz = pz[v];
    if (Math.hypot(it.x - oldVx, it.y - oldVy, it.z - oldVz) < Math.hypot(it.x - oldUx, it.y - oldUy, it.z - oldUz)) {
      col[u * 3] = col[v * 3];
      col[u * 3 + 1] = col[v * 3 + 1];
      col[u * 3 + 2] = col[v * 3 + 2];
      for (let k = 0; k < 4; k++) {
        jnt[u * 4 + k] = jnt[v * 4 + k];
        wgt[u * 4 + k] = wgt[v * 4 + k];
      }
    }
    px[u] = it.x;
    py[u] = it.y;
    pz[u] = it.z;
    if (even) {
      const nx = nrm[u * 3] + nrm[v * 3],
        ny = nrm[u * 3 + 1] + nrm[v * 3 + 1],
        nz = nrm[u * 3 + 2] + nrm[v * 3 + 2];
      const l = Math.hypot(nx, ny, nz) || 1;
      nrm[u * 3] = nx / l;
      nrm[u * 3 + 1] = ny / l;
      nrm[u * 3 + 2] = nz / l;
    }
    for (let k = 0; k < 10; k++) Q[u * 10 + k] += Q[v * 10 + k];
    hidden[u] = hidden[u] && hidden[v] ? 1 : 0;
    const list = vertTris[v];
    for (const t of list) {
      if (!triAlive[t]) continue;
      const i0 = tri[t * 3],
        i1 = tri[t * 3 + 1],
        i2 = tri[t * 3 + 2];
      if (i0 !== v && i1 !== v && i2 !== v) continue;
      const n0 = i0 === v ? u : i0,
        n1 = i1 === v ? u : i1,
        n2 = i2 === v ? u : i2;
      if (n0 === n1 || n1 === n2 || n2 === n0) {
        triAlive[t] = 0;
        vertTris[i0].delete(t);
        vertTris[i1].delete(t);
        vertTris[i2].delete(t);
        continue;
      }
      tri[t * 3] = n0;
      tri[t * 3 + 1] = n1;
      tri[t * 3 + 2] = n2;
      vertTris[u].add(t);
      vertTris[n0].add(t);
      vertTris[n1].add(t);
      vertTris[n2].add(t);
    }
    vertTris[v].clear();
    vertAlive[v] = 0;
    ver[u]++;
    ver[v]++;
    aliveCount--;
    const neighbours = new Set<number>();
    for (const t of vertTris[u]) {
      if (!triAlive[t]) continue;
      const i0 = tri[t * 3],
        i1 = tri[t * 3 + 1],
        i2 = tri[t * 3 + 2];
      if (i0 !== u) neighbours.add(i0);
      if (i1 !== u) neighbours.add(i1);
      if (i2 !== u) neighbours.add(i2);
    }
    for (const w of neighbours) {
      if (!vertAlive[w] || w === u) continue;
      heap.push(evaluateEdge(Math.min(u, w), Math.max(u, w)));
    }
  }

  const remap = new Int32Array(n).fill(-1);
  let outV = 0;
  for (let t = 0; t < tri.length / 3; t++) {
    if (!triAlive[t]) continue;
    for (let k = 0; k < 3; k++) {
      const v = tri[t * 3 + k];
      if (remap[v] < 0) remap[v] = outV++;
    }
  }
  const outPos = new Array<number>(outV * 3);
  const outNrm = new Array<number>(outV * 3).fill(0);
  const outCol = new Array<number>(outV * 3);
  const outJnt = new Array<number>(outV * 4);
  const outWgt = new Array<number>(outV * 4);
  for (let v = 0; v < n; v++) {
    const ni = remap[v];
    if (ni < 0) continue;
    outPos[ni * 3] = px[v];
    outPos[ni * 3 + 1] = py[v];
    outPos[ni * 3 + 2] = pz[v];
    outCol[ni * 3] = col[v * 3];
    outCol[ni * 3 + 1] = col[v * 3 + 1];
    outCol[ni * 3 + 2] = col[v * 3 + 2];
    for (let k = 0; k < 4; k++) {
      outJnt[ni * 4 + k] = jnt[v * 4 + k];
      outWgt[ni * 4 + k] = wgt[v * 4 + k];
    }
  }
  const outTris: number[] = [];
  for (let t = 0; t < tri.length / 3; t++) {
    if (!triAlive[t]) continue;
    const a = remap[tri[t * 3]],
      b = remap[tri[t * 3 + 1]],
      c = remap[tri[t * 3 + 2]];
    const ax = outPos[a * 3],
      ay = outPos[a * 3 + 1],
      az = outPos[a * 3 + 2];
    const bx = outPos[b * 3],
      by = outPos[b * 3 + 1],
      bz = outPos[b * 3 + 2];
    const cx = outPos[c * 3],
      cy = outPos[c * 3 + 1],
      cz = outPos[c * 3 + 2];
    const ux = bx - ax,
      uy = by - ay,
      uz = bz - az;
    const vx = cx - ax,
      vy = cy - ay,
      vz = cz - az;
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    if (Math.hypot(nx, ny, nz) < 1e-12) continue;
    outTris.push(a, b, c);
    outNrm[a * 3] += nx;
    outNrm[a * 3 + 1] += ny;
    outNrm[a * 3 + 2] += nz;
    outNrm[b * 3] += nx;
    outNrm[b * 3 + 1] += ny;
    outNrm[b * 3 + 2] += nz;
    outNrm[c * 3] += nx;
    outNrm[c * 3 + 1] += ny;
    outNrm[c * 3 + 2] += nz;
  }
  for (let i = 0; i < outV; i++) {
    const nx = outNrm[i * 3],
      ny = outNrm[i * 3 + 1],
      nz = outNrm[i * 3 + 2];
    const l = Math.hypot(nx, ny, nz);
    if (l > 1e-9) {
      outNrm[i * 3] = nx / l;
      outNrm[i * 3 + 1] = ny / l;
      outNrm[i * 3 + 2] = nz / l;
    }
  }
  return { pos: outPos, nrm: outNrm, col: outCol, jnt: outJnt, wgt: outWgt, tris: outTris };
}

/** Slides the vertices into even spacing along the surface and gives them exact normals. */
function settleMesh(pos: number[], nrm: number[], tris: number[], sculpt: Sculpt, reach: number): void {
  const n = pos.length / 3;
  const sum = new Float64Array(n * 3);
  const count = new Float64Array(n);
  const g: Vec3 = [0, 0, 0];
  for (let pass = 0; pass < 6; pass++) {
    sum.fill(0);
    count.fill(0);
    for (let t = 0; t < tris.length; t += 3) {
      for (let e = 0; e < 3; e++) {
        const a = tris[t + e];
        const b = tris[t + ((e + 1) % 3)];
        for (let k = 0; k < 3; k++) sum[a * 3 + k] += pos[b * 3 + k];
        count[a]++;
      }
    }
    for (let v = 0; v < n; v++) {
      if (count[v] < 3) continue;
      const x = pos[v * 3],
        y = pos[v * 3 + 1],
        z = pos[v * 3 + 2];
      let dx = sum[v * 3] / count[v] - x,
        dy = sum[v * 3 + 1] / count[v] - y,
        dz = sum[v * 3 + 2] / count[v] - z;
      sculpt.gradient(x, y, z, 0.004, g);
      const along = dx * g[0] + dy * g[1] + dz * g[2];
      dx = (dx - g[0] * along) * 0.45;
      dy = (dy - g[1] * along) * 0.45;
      dz = (dz - g[2] * along) * 0.45;
      let nx = x + dx,
        ny = y + dy,
        nz = z + dz;
      for (let s = 0; s < 2; s++) {
        const d = Math.min(reach, Math.max(-reach, sculpt.distance(nx, ny, nz)));
        sculpt.gradient(nx, ny, nz, 0.004, g);
        nx -= g[0] * d * 0.8;
        ny -= g[1] * d * 0.8;
        nz -= g[2] * d * 0.8;
      }
      pos[v * 3] = nx;
      pos[v * 3 + 1] = ny;
      pos[v * 3 + 2] = nz;
    }
  }
  const face = new Float64Array(n * 3);
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [tris[t] * 3, tris[t + 1] * 3, tris[t + 2] * 3];
    const ux = pos[b] - pos[a],
      uy = pos[b + 1] - pos[a + 1],
      uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a],
      vy = pos[c + 1] - pos[a + 1],
      vz = pos[c + 2] - pos[a + 2];
    const f = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(f[0], f[1], f[2]) || 1;
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) face[i + k] += f[k] / l;
  }
  for (let v = 0; v < n; v++) {
    const l = Math.hypot(face[v * 3], face[v * 3 + 1], face[v * 3 + 2]) || 1;
    sculpt.gradient(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], 0.006, g);
    const facing = (face[v * 3] * g[0] + face[v * 3 + 1] * g[1] + face[v * 3 + 2] * g[2]) / l;
    const keep = facing > 0.4 ? 0.7 : 0;
    const m = [0, 1, 2].map((k) => (face[v * 3 + k] / l) * (1 - keep) + g[k] * keep);
    const ml = Math.hypot(m[0], m[1], m[2]) || 1;
    for (let k = 0; k < 3; k++) nrm[v * 3 + k] = m[k] / ml;
  }
}

function writeAsset(asset: CreatureAsset, m: DecodedMesh): void {
  // Pack binary
  const ib = asset.indexType === 'u16' ? 2 : 4;
  const buf = new ArrayBuffer(asset.vertexCount * 36 + asset.indexCount * ib);
  let off = 0;
  new Float32Array(buf, off, asset.vertexCount * 3).set(m.positions);
  off += asset.vertexCount * 12;
  new Float32Array(buf, off, asset.vertexCount * 3).set(m.normals);
  off += asset.vertexCount * 12;
  new Uint8Array(buf, off, asset.vertexCount * 4).set(m.colors);
  off += asset.vertexCount * 4;
  new Uint8Array(buf, off, asset.vertexCount * 4).set(m.joints);
  off += asset.vertexCount * 4;
  new Uint8Array(buf, off, asset.vertexCount * 4).set(m.weights);
  off += asset.vertexCount * 4;
  if (asset.indexType === 'u16') new Uint16Array(buf, off, asset.indexCount).set(m.indices as Uint16Array);
  else new Uint32Array(buf, off, asset.indexCount).set(m.indices as Uint32Array);

  fs.writeFileSync(path.join(outDir, `${asset.id}.json`), JSON.stringify(asset));
  fs.writeFileSync(path.join(outDir, `${asset.id}.bin`), Buffer.from(buf));
}

/** Writes a creature made of ready flat facets, one colour and one bone per corner. */
function bakeFolded(id: CreatureId, def: SculptDef, folded: NonNullable<SculptDef['folded']>): void {
  const profile = PROFILES[id];
  const { mesh, eye, eyeNormal, mouth } = folded;
  const count = mesh.bones.length;
  const colors = new Uint8Array(count * 4);
  const joints = new Uint8Array(count * 4);
  const weights = new Uint8Array(count * 4);
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < count; v++) {
    const bone = def.bones.findIndex((b) => b.name === mesh.bones[v]);
    if (bone < 0) throw new Error(`${id}: no bone ${mesh.bones[v]}`);
    for (let k = 0; k < 3; k++) {
      colors[v * 4 + k] = Math.round(mesh.colors[v * 3 + k] * 255);
      min[k] = Math.min(min[k], mesh.positions[v * 3 + k]);
      max[k] = Math.max(max[k], mesh.positions[v * 3 + k]);
    }
    colors[v * 4 + 3] = 255;
    joints[v * 4] = bone;
    weights[v * 4] = 255;
  }
  const front = (pos: Vec3): Anchor => ({ pos, normal: [0, 0, 1] });
  writeAsset(
    {
      id,
      height: profile.height,
      radius: profile.radius,
      vertexCount: count,
      indexCount: mesh.indices.length,
      indexType: 'u16',
      triangleCount: mesh.indices.length / 3,
      bones: def.bones.map((b) => ({
        name: b.name,
        parent: b.parent === null ? -1 : def.bones.findIndex((p) => p.name === b.parent),
        rest: b.rest,
      })),
      bounds: { min, max },
      anchors: {
        eyes: [
          { pos: eye, normal: eyeNormal },
          { pos: [-eye[0], eye[1], eye[2]], normal: [-eyeNormal[0], eyeNormal[1], eyeNormal[2]] },
        ],
        nose: front(mouth),
        mouth: [front(mouth)],
        brows: [front(mouth), front(mouth)],
      },
      muzzle: profile.muzzle,
    },
    {
      positions: new Float32Array(mesh.positions),
      normals: new Float32Array(mesh.normals),
      colors,
      joints,
      weights,
      indices: new Uint16Array(mesh.indices),
    }
  );
  console.log(`${id}: ${count} verts, ${mesh.indices.length / 3} tris`);
}

function bakeCreature(id: CreatureId): void {
  const t0 = performance.now();
  const def = SCULPTS[id]();
  const profile = PROFILES[id];
  if (def.folded) {
    bakeFolded(id, def, def.folded);
    return;
  }
  const sculpt = new Sculpt(def);
  const cell = def.bakeCell;
  const padB = 2.2 * cell;
  const x0 = sculpt.bmin[0] - padB;
  const y0 = sculpt.bmin[1] - padB;
  const z0 = sculpt.bmin[2] - padB;
  const nx = Math.ceil((sculpt.bmax[0] + padB - x0) / cell) + 1;
  const ny = Math.ceil((sculpt.bmax[1] + padB - y0) / cell) + 1;
  const nz = Math.ceil((sculpt.bmax[2] + padB - z0) / cell) + 1;
  const total = nx * ny * nz;
  const g = new Float32Array(total).fill(1e9);

  // Splat each part's signed distance into its padded AABB with smooth union.
  for (const part of sculpt.parts) {
    const pad = (part.k > 0 ? part.k : 0) + cell * 2.2 + 0.002;
    const i0 = Math.max(0, Math.floor((part.wmin[0] - pad - x0) / cell));
    const i1 = Math.min(nx - 1, Math.ceil((part.wmax[0] + pad - x0) / cell));
    const j0 = Math.max(0, Math.floor((part.wmin[1] - pad - y0) / cell));
    const j1 = Math.min(ny - 1, Math.ceil((part.wmax[1] + pad - y0) / cell));
    const k0 = Math.max(0, Math.floor((part.wmin[2] - pad - z0) / cell));
    const k1 = Math.min(nz - 1, Math.ceil((part.wmax[2] + pad - z0) / cell));
    const kk = part.k;
    for (let i = i0; i <= i1; i++) {
      const x = x0 + i * cell;
      for (let j = j0; j <= j1; j++) {
        const y = y0 + j * cell;
        const base = (i * ny + j) * nz;
        for (let k = k0; k <= k1; k++) {
          const z = z0 + k * cell;
          const di = sculpt.partDist(part, x, y, z);
          const idx = base + k;
          const old = g[idx];
          if (kk > 0) {
            const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (old - di)) / kk));
            g[idx] = old * (1 - h) + di * h - kk * h * (1 - h);
          } else if (di < old) {
            g[idx] = di;
          }
        }
      }
    }
  }

  // Surface nets
  const nxc = nx - 1,
    nyc = ny - 1,
    nzc = nz - 1;
  const cellVert = new Int32Array(nxc * nyc * nzc).fill(-1);
  const verts: number[] = [];
  const gAt = (i: number, j: number, k: number) => g[(i * ny + j) * nz + k];

  const cornerOffsets: [number, number, number][] = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [1, 1, 0],
    [0, 0, 1],
    [1, 0, 1],
    [0, 1, 1],
    [1, 1, 1],
  ];
  const edgePairs: [number, number][] = [
    [0, 1],
    [2, 3],
    [4, 5],
    [6, 7],
    [0, 2],
    [1, 3],
    [4, 6],
    [5, 7],
    [0, 4],
    [1, 5],
    [2, 6],
    [3, 7],
  ];
  const cv = new Float32Array(8);
  let vertexCount = 0;
  for (let i = 0; i < nxc; i++) {
    for (let j = 0; j < nyc; j++) {
      for (let k = 0; k < nzc; k++) {
        let neg = 0,
          pos = 0;
        for (let c = 0; c < 8; c++) {
          const o = cornerOffsets[c];
          const v = gAt(i + o[0], j + o[1], k + o[2]);
          cv[c] = v;
          if (v < 0) neg++;
          else pos++;
        }
        if (neg === 0 || pos === 0) continue;
        let sx = 0,
          sy = 0,
          sz = 0,
          cnt = 0;
        for (let e = 0; e < 12; e++) {
          const a = edgePairs[e][0],
            b2 = edgePairs[e][1];
          const va = cv[a],
            vb = cv[b2];
          if (va < 0 === vb < 0) continue;
          const t = va / (va - vb);
          const oa = cornerOffsets[a],
            ob = cornerOffsets[b2];
          sx += oa[0] + (ob[0] - oa[0]) * t;
          sy += oa[1] + (ob[1] - oa[1]) * t;
          sz += oa[2] + (ob[2] - oa[2]) * t;
          cnt++;
        }
        if (cnt === 0) continue;
        const vx = x0 + (i + sx / cnt) * cell;
        const vy = y0 + (j + sy / cnt) * cell;
        const vz = z0 + (k + sz / cnt) * cell;
        cellVert[(i * nyc + j) * nzc + k] = vertexCount++;
        verts.push(vx, vy, vz);
      }
    }
  }

  const cellId = (i: number, j: number, k: number) => cellVert[(i * nyc + j) * nzc + k];
  const tris: number[] = [];
  const addQuad = (a: number, b2: number, c: number, d: number) => {
    if (a < 0 || b2 < 0 || c < 0 || d < 0) return;
    tris.push(a, b2, c, a, c, d);
  };
  for (let i = 0; i < nx - 1; i++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let k = 1; k < nz - 1; k++) {
        const v0 = gAt(i, j, k),
          v1 = gAt(i + 1, j, k);
        if (v0 < 0 !== v1 < 0) {
          addQuad(cellId(i, j - 1, k - 1), cellId(i, j, k - 1), cellId(i, j, k), cellId(i, j - 1, k));
        }
      }
    }
  }
  for (let i = 1; i < nx - 1; i++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let k = 1; k < nz - 1; k++) {
        const v0 = gAt(i, j, k),
          v1 = gAt(i, j + 1, k);
        if (v0 < 0 !== v1 < 0) {
          addQuad(cellId(i - 1, j, k - 1), cellId(i, j, k - 1), cellId(i, j, k), cellId(i - 1, j, k));
        }
      }
    }
  }
  for (let i = 1; i < nx - 1; i++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let k = 0; k < nz - 1; k++) {
        const v0 = gAt(i, j, k),
          v1 = gAt(i, j, k + 1);
        if (v0 < 0 !== v1 < 0) {
          addQuad(cellId(i - 1, j - 1, k), cellId(i, j - 1, k), cellId(i, j, k), cellId(i - 1, j, k));
        }
      }
    }
  }

  let posArr: number[] = [];
  let nrmArr: number[] = [];
  let colArr: number[] = [];
  let jntArr: number[] = [];
  let wgtArr: number[] = [];
  const gtmp: Vec3 = [0, 0, 0];
  const wj = [0, 0, 0, 0];
  const ww = [0, 0, 0, 0];

  const addVertex = (sx: number, sy: number, sz: number): number => {
    let x = sx,
      y = sy,
      z = sz;
    for (let s = 0; s < 3; s++) {
      const d = sculpt.distance(x, y, z);
      sculpt.gradient(x, y, z, 0.002, gtmp);
      x -= gtmp[0] * d;
      y -= gtmp[1] * d;
      z -= gtmp[2] * d;
    }
    const idx = posArr.length / 3;
    posArr.push(x, y, z);
    sculpt.gradient(x, y, z, 0.002, gtmp);
    nrmArr.push(gtmp[0], gtmp[1], gtmp[2]);
    const ev = sculpt.eval(x, y, z);
    colArr.push(Math.min(1, Math.max(0, ev.r)), Math.min(1, Math.max(0, ev.g)), Math.min(1, Math.max(0, ev.b)));
    sculpt.weights(x, y, z, wj, ww);
    let sum = 0;
    const q = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      q[i] = Math.floor(ww[i] * 255 + 1e-6);
      sum += q[i];
    }
    q[0] += 255 - sum;
    for (let i = 0; i < 4; i++) {
      wgtArr.push(q[i]);
      jntArr.push(wj[i]);
    }
    return idx;
  };

  for (let v = 0; v < vertexCount; v++) {
    addVertex(verts[v * 3], verts[v * 3 + 1], verts[v * 3 + 2]);
  }

  // Fix winding to match gradient (outward)
  let triList: number[] = [];
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t];
    let b2 = tris[t + 1];
    let c = tris[t + 2];
    const ax = posArr[a * 3],
      ay = posArr[a * 3 + 1],
      az = posArr[a * 3 + 2];
    const bx = posArr[b2 * 3],
      by = posArr[b2 * 3 + 1],
      bz = posArr[b2 * 3 + 2];
    const cx = posArr[c * 3],
      cy = posArr[c * 3 + 1],
      cz = posArr[c * 3 + 2];
    const ux = bx - ax,
      uy = by - ay,
      uz = bz - az;
    const vx = cx - ax,
      vy = cy - ay,
      vz = cz - az;
    const nx2 = uy * vz - uz * vy,
      ny2 = uz * vx - ux * vz,
      nz2 = ux * vy - uy * vx;
    if (nx2 === 0 && ny2 === 0 && nz2 === 0) continue;
    const mx = (ax + bx + cx) / 3,
      my = (ay + by + cy) / 3,
      mz = (az + bz + cz) / 3;
    sculpt.gradient(mx, my, mz, 0.004, gtmp);
    if (nx2 * gtmp[0] + ny2 * gtmp[1] + nz2 * gtmp[2] < 0) {
      const tmp = b2;
      b2 = c;
      c = tmp;
    }
    triList.push(a, b2, c);
  }

  // Adaptive subdivision along colour boundaries so paint patches have crisp edges.
  const MAX_TRIS = id === 'meadowGuardian' || id === 'caveWarden' || id === 'frostQueen' ? 20000 : 16000;
  const edgeMid = new Map<number, number>();
  const edgeKey = (a: number, b: number): number => (a < b ? a * 131072 + b : b * 131072 + a);
  const midVertex = (a: number, b: number): number => {
    const key = edgeKey(a, b);
    const hit = edgeMid.get(key);
    if (hit !== undefined) return hit;
    const mx = (posArr[a * 3] + posArr[b * 3]) * 0.5;
    const my = (posArr[a * 3 + 1] + posArr[b * 3 + 1]) * 0.5;
    const mz = (posArr[a * 3 + 2] + posArr[b * 3 + 2]) * 0.5;
    const idx = addVertex(mx, my, mz);
    edgeMid.set(key, idx);
    return idx;
  };
  const colDiff = (a: number, b: number): number =>
    Math.max(
      Math.abs(colArr[a * 3] - colArr[b * 3]),
      Math.abs(colArr[a * 3 + 1] - colArr[b * 3 + 1]),
      Math.abs(colArr[a * 3 + 2] - colArr[b * 3 + 2])
    );
  for (let pass = 0; pass < 2 && !def.decimateTo; pass++) {
    const nTri = triList.length / 3;
    const marked = new Uint8Array(nTri);
    let markedCount = 0;
    const edgeMarked = new Set<number>();
    if (def.decimateTo) {
      for (let t = 0; t < nTri; t++) {
        const a = triList[t * 3],
          b2 = triList[t * 3 + 1],
          c = triList[t * 3 + 2];
        if (colDiff(a, b2) > 0.12) {
          edgeMarked.add(edgeKey(a, b2));
          markedCount++;
        }
        if (colDiff(b2, c) > 0.12) {
          edgeMarked.add(edgeKey(b2, c));
          markedCount++;
        }
        if (colDiff(c, a) > 0.12) {
          edgeMarked.add(edgeKey(c, a));
          markedCount++;
        }
      }
    } else {
      for (let t = 0; t < nTri; t++) {
        const a = triList[t * 3],
          b2 = triList[t * 3 + 1],
          c = triList[t * 3 + 2];
        const d = Math.max(colDiff(a, b2), colDiff(b2, c), colDiff(c, a));
        if (d > 0.14) {
          const ax = posArr[a * 3],
            ay = posArr[a * 3 + 1],
            az = posArr[a * 3 + 2];
          const bx = posArr[b2 * 3],
            by = posArr[b2 * 3 + 1],
            bz = posArr[b2 * 3 + 2];
          const cx = posArr[c * 3],
            cy = posArr[c * 3 + 1],
            cz = posArr[c * 3 + 2];
          const area2 =
            Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) +
            Math.hypot(by * cz - bz * cy, bz * cx - bx * cz, bx * cy - by * cx) +
            Math.hypot(cy * az - cz * ay, cz * ax - cx * az, cx * ay - cy * ax);
          if (area2 > 0.00004) {
            marked[t] = 1;
            markedCount++;
          }
        }
      }
    }
    if (markedCount === 0) break;
    const savePos = posArr.length,
      saveNrm = nrmArr.length,
      saveCol = colArr.length,
      saveJnt = jntArr.length,
      saveWgt = wgtArr.length;
    if (!def.decimateTo) {
      for (let t = 0; t < nTri; t++) {
        if (!marked[t]) continue;
        const a = triList[t * 3],
          b2 = triList[t * 3 + 1],
          c = triList[t * 3 + 2];
        edgeMarked.add(edgeKey(a, b2));
        edgeMarked.add(edgeKey(b2, c));
        edgeMarked.add(edgeKey(c, a));
      }
    }
    const next: number[] = [];
    const handle = (a: number, b2: number, c: number): void => {
      const m0 = edgeMarked.has(edgeKey(a, b2));
      const m1 = edgeMarked.has(edgeKey(b2, c));
      const m2 = edgeMarked.has(edgeKey(c, a));
      if (!m0 && !m1 && !m2) {
        next.push(a, b2, c);
        return;
      }
      if (m0 && m1 && m2) {
        const ab = midVertex(a, b2),
          bc = midVertex(b2, c),
          ca = midVertex(c, a);
        next.push(a, ab, ca, b2, bc, ab, c, ca, bc, ab, bc, ca);
        return;
      }
      if (m0 && m1) {
        const ab = midVertex(a, b2),
          bc = midVertex(b2, c);
        next.push(ab, b2, bc, a, ab, bc, a, bc, c);
        return;
      }
      if (m1 && m2) {
        const bc = midVertex(b2, c),
          ca = midVertex(c, a);
        next.push(bc, c, ca, b2, bc, ca, b2, ca, a);
        return;
      }
      if (m2 && m0) {
        const ca = midVertex(c, a),
          ab = midVertex(a, b2);
        next.push(ca, a, ab, c, ca, ab, c, ab, b2);
        return;
      }
      if (m0) {
        const ab = midVertex(a, b2);
        next.push(a, ab, c, ab, b2, c);
        return;
      }
      if (m1) {
        const bc = midVertex(b2, c);
        next.push(b2, bc, a, bc, c, a);
        return;
      }
      const ca = midVertex(c, a);
      next.push(c, ca, b2, ca, a, b2);
    };
    for (let t = 0; t < nTri; t++) {
      handle(triList[t * 3], triList[t * 3 + 1], triList[t * 3 + 2]);
    }
    if (next.length / 3 > (def.decimateTo ? 240000 : MAX_TRIS)) {
      posArr.length = savePos;
      nrmArr.length = saveNrm;
      colArr.length = saveCol;
      jntArr.length = saveJnt;
      wgtArr.length = saveWgt;
      break;
    }
    triList = next;
  }

  if (def.decimateTo) {
    const dec = decimateMesh(posArr, nrmArr, colArr, jntArr, wgtArr, triList, sculpt, def.decimateTo, !!def.evenMesh);
    posArr = dec.pos;
    nrmArr = dec.nrm;
    colArr = dec.col;
    jntArr = dec.jnt;
    wgtArr = dec.wgt;
    triList = dec.tris;
    if (def.evenMesh) {
      settleMesh(posArr, nrmArr, triList, sculpt, cell);
      const settled = posArr;
      const normalsKept = nrmArr;
      posArr = [];
      nrmArr = [];
      colArr = [];
      jntArr = [];
      wgtArr = [];
      for (let v = 0; v < settled.length; v += 3) addVertex(settled[v], settled[v + 1], settled[v + 2]);
      posArr = settled;
      nrmArr = normalsKept;
    }
  }

  const vCount = posArr.length / 3;
  const positions = new Float32Array(posArr);
  const normals = new Float32Array(nrmArr);
  const colors = new Uint8Array(vCount * 4);
  const joints = new Uint8Array(vCount * 4);
  const weights = new Uint8Array(vCount * 4);
  for (let v = 0; v < vCount; v++) {
    colors[v * 4] = Math.round(colArr[v * 3] * 255);
    colors[v * 4 + 1] = Math.round(colArr[v * 3 + 1] * 255);
    colors[v * 4 + 2] = Math.round(colArr[v * 3 + 2] * 255);
    colors[v * 4 + 3] = 255;
    for (let i = 0; i < 4; i++) {
      joints[v * 4 + i] = jntArr[v * 4 + i];
      weights[v * 4 + i] = wgtArr[v * 4 + i];
    }
  }
  const indexCount = triList.length;
  const indices = vCount < 65536 ? new Uint16Array(indexCount) : new Uint32Array(indexCount);
  for (let i = 0; i < indexCount; i++) indices[i] = triList[i];

  // Anchors for face features
  const anchorAt = (x: number, y: number): Anchor => {
    const a = sculpt.frontAnchor(x, y);
    if (!a) throw new Error(`${id}: no face surface at (${x},${y})`);
    return a;
  };
  const eyeL = anchorAt(profile.eyes.x, profile.eyes.y);
  const eyeR = anchorAt(-profile.eyes.x, profile.eyes.y);
  const nose = anchorAt(profile.face.nose.x, profile.face.nose.y);
  const mouth = profile.face.mouth.points.map(([x, y]) => anchorAt(x, y));
  const browsL = profile.face.brows.points.map(([x, y]) => anchorAt(x, y));
  const browsR = profile.face.brows.points.map(([x, y]) => {
    const a = anchorAt(-x, y);
    return { pos: [-a.pos[0], a.pos[1], a.pos[2]] as Vec3, normal: [-a.normal[0], a.normal[1], a.normal[2]] as Vec3 };
  });

  const asset: CreatureAsset = {
    id,
    height: profile.height,
    radius: profile.radius,
    vertexCount: vCount,
    indexCount,
    indexType: vCount < 65536 ? 'u16' : 'u32',
    triangleCount: indexCount / 3,
    bones: def.bones.map((bn) => ({
      name: bn.name,
      parent: bn.parent === null ? -1 : def.bones.findIndex((p) => p.name === bn.parent),
      rest: bn.rest,
    })),
    bounds: {
      min: [sculpt.bmin[0], sculpt.bmin[1], sculpt.bmin[2]],
      max: [sculpt.bmax[0], sculpt.bmax[1], sculpt.bmax[2]],
    },
    anchors: { eyes: [eyeL, eyeR], nose, mouth, brows: [...browsL, ...browsR] },
    muzzle: profile.muzzle,
  };

  writeAsset(asset, { positions, normals, colors, joints, weights, indices });
  const ms = performance.now() - t0;
  const kb =
    (fs.statSync(path.join(outDir, `${id}.json`)).size + fs.statSync(path.join(outDir, `${id}.bin`)).size) / 1024;
  console.log(
    `${id}: ${vCount} verts, ${indexCount / 3} tris, ${kb.toFixed(0)} KB, grid ${nx}x${ny}x${nz}, ${ms.toFixed(0)} ms`
  );
}

const argIds = process.argv.slice(2).filter((a) => ALL.includes(a as CreatureId)) as CreatureId[];
const ids = argIds.length ? argIds : ALL;
const t0 = performance.now();
for (const id of ids) bakeCreature(id);
console.log(`baked ${ids.length} creature(s) in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
