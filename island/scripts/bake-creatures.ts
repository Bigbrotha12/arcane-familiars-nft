import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CreatureId } from '../src/core/contracts.ts';
import type { Anchor, CreatureAsset } from '../src/creatures/format.ts';
import { Sculpt } from '../src/creatures/sdf.ts';
import type { Vec3 } from '../src/creatures/sdf.ts';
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
];

function bakeCreature(id: CreatureId): void {
  const t0 = performance.now();
  const def = SCULPTS[id]();
  const profile = PROFILES[id];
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

  const posArr: number[] = [];
  const nrmArr: number[] = [];
  const colArr: number[] = [];
  const jntArr: number[] = [];
  const wgtArr: number[] = [];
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
  const MAX_TRIS = id === 'meadowGuardian' || id === 'caveWarden' ? 20000 : 16000;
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
  for (let pass = 0; pass < 2; pass++) {
    const nTri = triList.length / 3;
    const marked = new Uint8Array(nTri);
    let markedCount = 0;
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
    if (markedCount === 0) break;
    const savePos = posArr.length,
      saveNrm = nrmArr.length,
      saveCol = colArr.length,
      saveJnt = jntArr.length,
      saveWgt = wgtArr.length;
    const edgeMarked = new Set<number>();
    for (let t = 0; t < nTri; t++) {
      if (!marked[t]) continue;
      const a = triList[t * 3],
        b2 = triList[t * 3 + 1],
        c = triList[t * 3 + 2];
      edgeMarked.add(edgeKey(a, b2));
      edgeMarked.add(edgeKey(b2, c));
      edgeMarked.add(edgeKey(c, a));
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
    if (next.length / 3 > MAX_TRIS) {
      posArr.length = savePos;
      nrmArr.length = saveNrm;
      colArr.length = saveCol;
      jntArr.length = saveJnt;
      wgtArr.length = saveWgt;
      break;
    }
    triList = next;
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

  // Pack binary
  const ib = asset.indexType === 'u16' ? 2 : 4;
  const buf = new ArrayBuffer(vCount * 36 + indexCount * ib);
  let off = 0;
  new Float32Array(buf, off, vCount * 3).set(positions);
  off += vCount * 12;
  new Float32Array(buf, off, vCount * 3).set(normals);
  off += vCount * 12;
  new Uint8Array(buf, off, vCount * 4).set(colors);
  off += vCount * 4;
  new Uint8Array(buf, off, vCount * 4).set(joints);
  off += vCount * 4;
  new Uint8Array(buf, off, vCount * 4).set(weights);
  off += vCount * 4;
  if (asset.indexType === 'u16') new Uint16Array(buf, off, indexCount).set(indices as Uint16Array);
  else new Uint32Array(buf, off, indexCount).set(indices as Uint32Array);

  fs.writeFileSync(path.join(outDir, `${id}.json`), JSON.stringify(asset));
  fs.writeFileSync(path.join(outDir, `${id}.bin`), Buffer.from(buf));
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
