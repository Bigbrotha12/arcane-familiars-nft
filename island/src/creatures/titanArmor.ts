// Procedural Ember Titan armour: crisp curved shoulder slabs, segmented back
// plates, rivets and the moss clump. Merged into the body mesh before outline
// and shadow generation so the baked body stays light.

import * as THREE from 'three';
import type { CreatureAsset } from './format.ts';
import type { Vec3 } from './sdf.ts';
import {
  slabFacePoint,
  slabFaceHalfZ,
  slabToWorld,
  TITAN_BASE_BEVEL,
  TITAN_FACE_BEVEL,
  titanBackSpec,
  titanShoulderSpec,
} from './titanShape.ts';
import type { TitanShellSpec } from './titanShape.ts';

const BASALT = 0x2f3341;
const BASALT_DARK = 0x1d2029;
const BASALT_LIGHT = 0x3c4154;
const STEEL = 0x8793a8;
const STEEL_LIGHT = 0xa6b1c4;
const STEEL_DARK = 0x4d5465;
const IRON_LIGHT = 0x6c7385;
const MOSS = 0x4a8438;
const MOSS_DARK = 0x356b2c;
const MOSS_LIGHT = 0x77ab50;
const MOSS_DEEP = 0x2f5a28;
const PETAL = 0xfff2d6;
const PETAL_WARM = 0xffd9b0;
const FLOWER_CORE = 0xffc233;

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearTriple(hex: number): [number, number, number] {
  return [
    srgbToLinear(((hex >> 16) & 255) / 255),
    srgbToLinear(((hex >> 8) & 255) / 255),
    srgbToLinear((hex & 255) / 255),
  ];
}

function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
function mul(a: Vec3, k: number): Vec3 {
  return [a[0] * k, a[1] * k, a[2] * k];
}

interface Collector {
  pos: number[];
  nrm: number[];
  col: number[];
  jnt: number[];
  wgt: number[];
  idx: number[];
}

function addGeometry(
  out: Collector,
  geom: THREE.BufferGeometry,
  matrix: THREE.Matrix4,
  colorHex: number,
  boneIdx: number
): void {
  const g = geom.index ? geom.toNonIndexed() : geom;
  if (!g.attributes.normal) g.computeVertexNormals();
  const p = g.attributes.position as THREE.BufferAttribute;
  const n = g.attributes.normal as THREE.BufferAttribute;
  const col = linearTriple(colorHex);
  const nm = new THREE.Matrix3().getNormalMatrix(matrix);
  const base = out.pos.length / 3;
  const v = new THREE.Vector3();
  const nv = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(matrix);
    nv.fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
    out.pos.push(v.x, v.y, v.z);
    out.nrm.push(nv.x, nv.y, nv.z);
    out.col.push(col[0], col[1], col[2]);
    out.jnt.push(boneIdx, 0, 0, 0);
    out.wgt.push(1, 0, 0, 0);
    out.idx.push(base + i);
  }
  if (g !== geom) g.dispose();
}

function archSag(spec: TitanShellSpec, z: number): number {
  return spec.archR - Math.sqrt(Math.max(0, spec.archR * spec.archR - z * z));
}

function roundedOutline(
  halfW: number,
  halfH: number,
  cornerR: number,
  chips: Vec3[],
  bevelSize: number
): [number, number][] {
  const hw = Math.max(0.02, halfW - bevelSize);
  const hh = Math.max(0.02, halfH - bevelSize);
  const cr = Math.max(0.012, Math.min(cornerR - bevelSize, hw * 0.9, hh * 0.9));
  const edge = hh - cr;
  const pts: [number, number][] = [];
  const push = (x: number, y: number) => {
    const last = pts[pts.length - 1];
    if (last && Math.hypot(last[0] - x, last[1] - y) < 1e-5) return;
    pts.push([x, y]);
  };
  // Right edge in shape coords (v = -localZ), running from -edge to +edge.
  const shapeChips = chips
    .map(([cx, cz, r]) => ({ cx, cy: -cz, r: r + bevelSize }))
    .filter((c) => {
      const dx = hw - c.cx;
      return Math.abs(dx) < c.r - 1e-4 && c.cx - c.r < hw - 1e-4;
    })
    .sort((a, b) => a.cy - b.cy);
  let cursor = -edge;
  for (const c of shapeChips) {
    const dx = hw - c.cx;
    const dz = Math.sqrt(Math.max(0, c.r * c.r - dx * dx));
    const y1 = Math.max(-edge, c.cy - dz);
    const y2 = Math.min(edge, c.cy + dz);
    if (y2 <= cursor) continue;
    if (y1 > cursor + 1e-4) {
      push(hw, cursor);
      push(hw, y1);
    }
    const steps = 12;
    for (let i = 0; i <= steps; i++) {
      const y = y1 + ((y2 - y1) * i) / steps;
      const inside = c.r * c.r - (y - c.cy) * (y - c.cy);
      const x = c.cx - Math.sqrt(Math.max(0, inside));
      push(Math.min(hw, x), y);
    }
    cursor = y2;
  }
  push(hw, edge);
  const arc = (cx: number, cy: number, a0: number, a1: number) => {
    const steps = 8;
    for (let i = 0; i <= steps; i++) {
      const a = a0 + ((a1 - a0) * i) / steps;
      push(cx + Math.cos(a) * cr, cy + Math.sin(a) * cr);
    }
  };
  arc(hw - cr, hh - cr, 0, Math.PI / 2);
  push(-hw + cr, hh);
  arc(-hw + cr, hh - cr, Math.PI / 2, Math.PI);
  push(-hw, -hh + cr);
  arc(-hw + cr, -hh + cr, Math.PI, (3 * Math.PI) / 2);
  push(hw - cr, -hh);
  arc(hw - cr, -hh + cr, (3 * Math.PI) / 2, Math.PI * 2);
  return pts;
}

function subdivideTriangle(a: number[], b: number[], c: number[], depth: number, out: number[][]): void {
  if (depth <= 0) {
    out.push(a, b, c);
    return;
  }
  const ab = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5];
  const bc = [(b[0] + c[0]) * 0.5, (b[1] + c[1]) * 0.5, (b[2] + c[2]) * 0.5];
  const ca = [(c[0] + a[0]) * 0.5, (c[1] + a[1]) * 0.5, (c[2] + a[2]) * 0.5];
  subdivideTriangle(a, ab, ca, depth - 1, out);
  subdivideTriangle(ab, b, bc, depth - 1, out);
  subdivideTriangle(ca, bc, c, depth - 1, out);
  subdivideTriangle(ab, bc, ca, depth - 1, out);
}

function buildSlabGeometry(
  spec: TitanShellSpec,
  finalHalfX: number,
  finalHalfZ: number,
  halfT: number,
  centerY: number,
  bevelT: number,
  bevelSize: number,
  cornerR: number,
  color: number,
  topSubdiv: number
): THREE.BufferGeometry {
  const outline = roundedOutline(finalHalfX, finalHalfZ, cornerR, spec.chips, bevelSize);
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  const depth = Math.max(0.01, 2 * halfT - 2 * bevelT);
  const ex = new THREE.ExtrudeGeometry(shape, {
    depth,
    steps: 1,
    bevelEnabled: true,
    bevelThickness: bevelT,
    bevelSize,
    bevelSegments: 1,
    curveSegments: 1,
  });
  const src = ex.attributes.position as THREE.BufferAttribute;
  const maxZ = depth + bevelT;
  const pts: number[][] = [];
  for (let t = 0; t < src.count; t += 3) {
    const p0 = [src.getX(t), src.getY(t), src.getZ(t)];
    const p1 = [src.getX(t + 1), src.getY(t + 1), src.getZ(t + 1)];
    const p2 = [src.getX(t + 2), src.getY(t + 2), src.getZ(t + 2)];
    if (p0[2] > maxZ - 1e-4 && p1[2] > maxZ - 1e-4 && p2[2] > maxZ - 1e-4) {
      subdivideTriangle(p0, p1, p2, topSubdiv, pts);
    } else {
      pts.push(p0, p1, p2);
    }
  }
  ex.dispose();
  const pos: number[] = [];
  for (const p of pts) {
    const lx = p[0];
    const lz = -p[1];
    const ly = centerY + (p[2] - depth * 0.5) - archSag(spec, lz);
    const w = slabToWorld(spec, lx, ly, lz);
    pos.push(w[0], w[1], w[2]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const col = linearTriple(color);
  const cols = new Float32Array((pos.length / 3) * 3);
  for (let i = 0; i < pos.length / 3; i++) {
    cols[i * 3] = col[0];
    cols[i * 3 + 1] = col[1];
    cols[i * 3 + 2] = col[2];
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

function makeMatrix(pos: Vec3, quat: THREE.Quaternion, scale: Vec3): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(pos[0], pos[1], pos[2]),
    quat,
    new THREE.Vector3(scale[0], scale[1], scale[2])
  );
}

function addSlabPiece(
  out: Collector,
  spec: TitanShellSpec,
  finalHalfX: number,
  finalHalfZ: number,
  halfT: number,
  centerY: number,
  bevelT: number,
  bevelSize: number,
  cornerR: number,
  color: number,
  boneIdx: number,
  topSubdiv: number
): void {
  const geo = buildSlabGeometry(
    spec,
    finalHalfX,
    finalHalfZ,
    halfT,
    centerY,
    bevelT,
    bevelSize,
    cornerR,
    color,
    topSubdiv
  );
  addGeometry(out, geo, new THREE.Matrix4(), color, boneIdx);
  geo.dispose();
}

function addRivet(out: Collector, spec: TitanShellSpec, lx: number, lz: number, boneIdx: number, scale = 1): void {
  const fp = slabFacePoint(spec, lx, lz);
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(fp.normal[0], fp.normal[1], fp.normal[2])
  );
  const ring = new THREE.CylinderGeometry(0.077 * scale, 0.086 * scale, 0.028 * scale, 10, 1);
  addGeometry(out, ring, makeMatrix(add(fp.pos, mul(fp.normal, 0.012 * scale)), q, [1, 1, 1]), STEEL_DARK, boneIdx);
  ring.dispose();
  const dome = new THREE.CylinderGeometry(0.04 * scale, 0.056 * scale, 0.05 * scale, 10, 1);
  addGeometry(out, dome, makeMatrix(add(fp.pos, mul(fp.normal, 0.032 * scale)), q, [1, 1, 1]), STEEL_LIGHT, boneIdx);
  dome.dispose();
}

function addMossAndFlowers(out: Collector, spec: TitanShellSpec, boneIdx: number): void {
  const sphere = new THREE.SphereGeometry(1, 10, 7);
  const stemGeo = new THREE.CylinderGeometry(0.018, 0.025, 1, 6, 1);
  const baseLx = -0.17;
  const baseLz = 0.16;
  const lumps: [number, number, number, number, number, number][] = [
    [-0.02, 0.01, 0.11, 0.062, 0.095, MOSS],
    [-0.105, 0.055, 0.078, 0.048, 0.068, MOSS_LIGHT],
    [0.045, -0.065, 0.085, 0.05, 0.076, MOSS_DARK],
    [-0.03, 0.105, 0.066, 0.04, 0.06, MOSS],
    [0.07, 0.05, 0.056, 0.036, 0.055, MOSS_LIGHT],
    [-0.065, -0.075, 0.06, 0.038, 0.058, MOSS_DEEP],
    [0.09, -0.015, 0.05, 0.032, 0.048, MOSS_DARK],
  ];
  for (const [dx, dz, rx, ry, rz, color] of lumps) {
    const fp = slabFacePoint(spec, baseLx + dx, baseLz + dz);
    const center = add(fp.pos, mul(fp.normal, ry * 0.55));
    const q = new THREE.Quaternion(spec.quat[0], spec.quat[1], spec.quat[2], spec.quat[3]);
    addGeometry(out, sphere, makeMatrix(center, q, [rx, ry, rz]), color, boneIdx);
  }
  const flower = (dx: number, dz: number, height: number, petal: number, spin: number) => {
    const fp = slabFacePoint(spec, baseLx + dx, baseLz + dz);
    const n = new THREE.Vector3(fp.normal[0], fp.normal[1], fp.normal[2]).normalize();
    const centreV = new THREE.Vector3(
      fp.pos[0] + n.x * (0.16 + height),
      fp.pos[1] + n.y * (0.16 + height),
      fp.pos[2] + n.z * (0.16 + height)
    );
    const stemBase = new THREE.Vector3(fp.pos[0] + n.x * 0.05, fp.pos[1] + n.y * 0.05, fp.pos[2] + n.z * 0.05);
    const dir = centreV.clone().sub(stemBase);
    const len = dir.length();
    const qStem = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    const stemM = new THREE.Matrix4().compose(
      stemBase.clone().addScaledVector(dir, 0.5),
      qStem,
      new THREE.Vector3(1, len, 1)
    );
    addGeometry(out, stemGeo, stemM, MOSS_DARK, boneIdx);
    const ex = new THREE.Vector3(spec.ex[0], spec.ex[1], spec.ex[2]);
    ex.addScaledVector(n, -ex.dot(n));
    ex.normalize();
    const ez = new THREE.Vector3().crossVectors(n, ex).normalize();
    for (let k = 0; k < 5; k++) {
      const a = spin + (k / 5) * Math.PI * 2;
      const radial = ex.clone().multiplyScalar(Math.cos(a)).addScaledVector(ez, Math.sin(a)).normalize();
      const zAxis = new THREE.Vector3().crossVectors(radial, n).normalize();
      const basis = new THREE.Matrix4().makeBasis(radial, n, zAxis);
      const qp = new THREE.Quaternion().setFromRotationMatrix(basis);
      const pc = centreV.clone().addScaledVector(radial, 0.058);
      addGeometry(out, sphere, makeMatrix([pc.x, pc.y, pc.z], qp, [0.056, 0.024, 0.043]), petal, boneIdx);
    }
    const core = new THREE.CylinderGeometry(0.033, 0.033, 0.032, 10, 1);
    const qUp = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    const cc = centreV.clone().addScaledVector(n, 0.012);
    addGeometry(out, core, makeMatrix([cc.x, cc.y, cc.z], qUp, [1, 1, 1]), FLOWER_CORE, boneIdx);
    core.dispose();
  };
  flower(-0.035, 0.035, 0.02, PETAL, 0.25);
  flower(0.075, -0.035, 0.0, PETAL_WARM, 1.15);
  sphere.dispose();
  stemGeo.dispose();
}

function addRidge(out: Collector, spec: TitanShellSpec, boneInfo: number): void {
  const halfLen = spec.halfX - 0.07;
  const halfW = spec.ridgeHalfW;
  const halfT = 0.048;
  const bevelT = 0.025;
  const bevelSize = 0.025;
  const outline = roundedOutline(halfLen, halfW, 0.055, [], bevelSize);
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  const depth = Math.max(0.01, 2 * halfT - 2 * bevelT);
  const ex = new THREE.ExtrudeGeometry(shape, {
    depth,
    steps: 1,
    bevelEnabled: true,
    bevelThickness: bevelT,
    bevelSize,
    bevelSegments: 1,
    curveSegments: 1,
  });
  const p = ex.attributes.position as THREE.BufferAttribute;
  const pos: number[] = [];
  const centerY = spec.faceLift + spec.faceHalfT + spec.ridgeRaise - halfT;
  for (let i = 0; i < p.count; i++) {
    const lx = p.getX(i);
    const lz = -p.getY(i);
    const ly = centerY + (p.getZ(i) - depth * 0.5) - archSag(spec, lz);
    const w = slabToWorld(spec, lx, ly, lz);
    pos.push(w[0], w[1], w[2]);
  }
  ex.dispose();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  addGeometry(out, geo, new THREE.Matrix4(), IRON_LIGHT, boneInfo);
  geo.dispose();
}

export function buildTitanArmorGeometry(base: THREE.BufferGeometry, asset: CreatureAsset): THREE.BufferGeometry {
  const boneIdx = (name: string): number => {
    const i = asset.bones.findIndex((b) => b.name === name);
    if (i < 0) throw new Error(`Titan armor bone missing: ${name}`);
    return i;
  };
  const out: Collector = { pos: [], nrm: [], col: [], jnt: [], wgt: [], idx: [] };

  // Shoulders: three overlapping curved slabs per side.
  for (const side of [1, -1] as const) {
    const bone = boneIdx(side > 0 ? 'pauldronL' : 'pauldronR');
    const faces = [BASALT, BASALT_DARK, BASALT_LIGHT];
    for (let i = 0; i < 3; i++) {
      const spec = titanShoulderSpec(side, i);
      addSlabPiece(out, spec, spec.halfX, spec.halfZ, spec.baseHalfT, 0, 0.042, TITAN_BASE_BEVEL, 0.14, STEEL, bone, 1);
      addSlabPiece(
        out,
        spec,
        spec.halfX - spec.rim,
        spec.halfZ - spec.rim,
        spec.faceHalfT,
        spec.faceLift,
        0.024,
        TITAN_FACE_BEVEL,
        0.075,
        faces[i],
        bone,
        2
      );
      for (const lz of [-0.27, 0.27]) {
        addRivet(out, spec, 0.15, lz, bone, i === 0 ? 0.86 : 0.8);
      }
    }
  }

  // Back: three arched segments, raised spine ridge and rivets.
  const backBone = boneIdx('backPlate');
  const backFaces = [BASALT_LIGHT, BASALT, BASALT_DARK];
  for (let i = 0; i < 3; i++) {
    const spec = titanBackSpec(i);
    addSlabPiece(
      out,
      spec,
      spec.halfX,
      spec.halfZ,
      spec.baseHalfT,
      0,
      0.042,
      TITAN_BASE_BEVEL,
      0.1,
      STEEL,
      backBone,
      1
    );
    addSlabPiece(
      out,
      spec,
      spec.halfX - spec.rim,
      spec.halfZ - spec.rim,
      spec.faceHalfT,
      spec.faceLift,
      0.024,
      TITAN_FACE_BEVEL,
      0.055,
      backFaces[i],
      backBone,
      2
    );
    addRidge(out, spec, backBone);
    const rz = Math.min(0.3, slabFaceHalfZ(spec) * 0.62);
    for (const lz of [-rz, rz]) {
      addRivet(out, spec, -spec.halfX * 0.36, lz, backBone, 0.74);
    }
  }

  // Moss clump with two tiny flowers on the upper edge of the left pauldron.
  addMossAndFlowers(out, titanShoulderSpec(1, 0), boneIdx('pauldronL'));

  // Merge armour into the baked body geometry, keeping the indexed layout.
  const basePos = base.attributes.position as THREE.BufferAttribute;
  const baseNrm = base.attributes.normal as THREE.BufferAttribute;
  const baseCol = base.attributes.color as THREE.BufferAttribute;
  const baseJnt = base.attributes.skinIndex as THREE.BufferAttribute;
  const baseWgt = base.attributes.skinWeight as THREE.BufferAttribute;
  const baseIdx = base.index!;
  const bv = basePos.count;
  const av = out.pos.length / 3;
  const total = bv + av;
  const pos = new Float32Array(total * 3);
  const nrm = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const jnt = new Uint16Array(total * 4);
  const wgt = new Float32Array(total * 4);
  for (let i = 0; i < bv; i++) {
    pos[i * 3] = basePos.getX(i);
    pos[i * 3 + 1] = basePos.getY(i);
    pos[i * 3 + 2] = basePos.getZ(i);
    nrm[i * 3] = baseNrm.getX(i);
    nrm[i * 3 + 1] = baseNrm.getY(i);
    nrm[i * 3 + 2] = baseNrm.getZ(i);
    col[i * 3] = baseCol.getX(i);
    col[i * 3 + 1] = baseCol.getY(i);
    col[i * 3 + 2] = baseCol.getZ(i);
    for (let k = 0; k < 4; k++) {
      jnt[i * 4 + k] = baseJnt.getComponent(i, k);
      wgt[i * 4 + k] = baseWgt.getComponent(i, k);
    }
  }
  for (let i = 0; i < av; i++) {
    const o = bv + i;
    pos[o * 3] = out.pos[i * 3];
    pos[o * 3 + 1] = out.pos[i * 3 + 1];
    pos[o * 3 + 2] = out.pos[i * 3 + 2];
    nrm[o * 3] = out.nrm[i * 3];
    nrm[o * 3 + 1] = out.nrm[i * 3 + 1];
    nrm[o * 3 + 2] = out.nrm[i * 3 + 2];
    col[o * 3] = out.col[i * 3];
    col[o * 3 + 1] = out.col[i * 3 + 1];
    col[o * 3 + 2] = out.col[i * 3 + 2];
    for (let k = 0; k < 4; k++) {
      jnt[o * 4 + k] = out.jnt[i * 4 + k];
      wgt[o * 4 + k] = out.wgt[i * 4 + k];
    }
  }
  const bTri = baseIdx.count;
  const totalIdx = bTri + out.idx.length;
  const indices = total < 65536 ? new Uint16Array(totalIdx) : new Uint32Array(totalIdx);
  for (let i = 0; i < bTri; i++) indices[i] = baseIdx.getX(i);
  for (let i = 0; i < out.idx.length; i++) indices[bTri + i] = out.idx[i] + bv;
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
  merged.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(jnt, 4));
  merged.setAttribute('skinWeight', new THREE.BufferAttribute(wgt, 4));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}
