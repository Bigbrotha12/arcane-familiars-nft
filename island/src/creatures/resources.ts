import { buildTitanArmorGeometry } from './titanArmor.ts';
import { MAMMOSS_CUSHION } from './mammossShape.ts';
import * as THREE from 'three';
import type { CreatureId } from '../core/contracts.ts';
import type { Vec3, Quat } from './sdf.ts';
import type { CreatureAsset } from './format.ts';
import type { CreatureProfile, CrystalSpec, RollBallSpec } from './profiles.ts';
import type { LoadedCreature } from './creature.ts';
import {
  createBodyMaterial,
  createFaceMaterial,
  createDrawnFlameMaterial,
  createFlameMaterial,
  createGlowMaterial,
  createPropMaterial,
  createSkinnedPropMaterial,
  createSmearMaterial,
  createCrystalArmorMaterial,
  createCrystalHaloMaterial,
  createBallShellMaterial,
  createHeatSeamMaterial,
  createHeatFlameMaterial,
  createFurnaceMaterial,
  createQueenGlowMaterial,
} from './material.ts';

import { createForestEye } from './forestArt.ts';
import { FOREST_PROFILES } from './forestProfiles.ts';
import { buildForestExtras } from './forestExtras.ts';
import { createPaperSkin } from './archiveArt.ts';
import { buildArchiveExtras } from './archiveExtras.ts';
import { ARCHIVE_PROFILES } from './archiveProfiles.ts';
import { buildFoldwing } from './foldShape.ts';
import { buildDrawnEyes, drawEyes, drawLook } from './detail.ts';
import type { DetailedModel } from './detail.ts';

export type ExtraRole =
  | 'static'
  | 'flame'
  | 'crescentCore'
  | 'crescentHalo'
  | 'stars'
  | 'honeycomb'
  | 'runes'
  | 'thorns'
  | 'vines'
  | 'blossoms'
  | 'plates'
  | 'crystals'
  | 'sonar'
  | 'crystalArmor'
  | 'crystalHalo'
  | 'rollBallShell'
  | 'rollBallCrystals'
  | 'pendants'
  | 'glowCracks'
  | 'heatSeams'
  | 'crownFlame'
  | 'furnaceFire'
  | 'furnaceDoor'
  | 'queenCrown0'
  | 'queenCrown1'
  | 'queenCrown2'
  | 'queenStump0'
  | 'queenStump1'
  | 'queenStump2'
  | 'queenScar'
  | 'queenStaff'
  | 'queenStar'
  | 'glow'
  | 'moon'
  | 'moonHalo'
  | 'mist'
  | 'bookGlow';

export interface ExtraDef {
  kind: 'boneMesh' | 'skinned';
  role: ExtraRole;
  bone?: string;
  bindPos?: Vec3;
  bindQuat?: Quat;
  scale?: number | Vec3;
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  baseScale?: number;
}

export interface SpeciesResources {
  id: CreatureId;
  refCount: number;
  bodyGeo: THREE.BufferGeometry;
  bodyMat: THREE.ShaderMaterial;
  faceGeo: THREE.BufferGeometry;
  faceMat: THREE.ShaderMaterial;
  eyeTex: THREE.CanvasTexture;
  extras: ExtraDef[];
  smearGeo: THREE.BufferGeometry;
  smearMat: THREE.ShaderMaterial;
  bodyIndexCount: number;
  smearScale: number;
  dispose(): void;
}

const cache = new Map<string, SpeciesResources>();
const cacheKey = (id: CreatureId, detailed: boolean): string => (detailed ? `${id}:detailed` : id);

export function acquireResources(id: CreatureId, loaded: LoadedCreature): SpeciesResources {
  const key = cacheKey(id, !!loaded.detail && !loaded.detail.light);
  let res = cache.get(key);
  if (res) {
    res.refCount++;
    return res;
  }
  res = loaded.detail ? buildDetailedResources(id, loaded, loaded.detail) : buildResources(id, loaded);
  cache.set(key, res);
  return res;
}

export function releaseResources(id: CreatureId, detailed = false): void {
  const key = cacheKey(id, detailed);
  const res = cache.get(key);
  if (!res) return;
  res.refCount--;
  if (res.refCount <= 0) {
    res.dispose();
    cache.delete(key);
  }
}

export function speciesResourceCount(): number {
  return cache.size;
}

function hexColor(hex: number): THREE.Color {
  return new THREE.Color(hex);
}

function linearTriple(hex: number): [number, number, number] {
  const c = hexColor(hex);
  return [c.r, c.g, c.b];
}

function normalQuat(normal: Vec3, up = new THREE.Vector3(0, 1, 0)): THREE.Quaternion {
  const z = new THREE.Vector3(normal[0], normal[1], normal[2]).normalize();
  const x = new THREE.Vector3().crossVectors(up, z);
  if (x.lengthSq() < 1e-5) x.set(1, 0, 0);
  x.normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

function boneRestMap(asset: CreatureAsset): Map<string, { idx: number; rest: Vec3 }> {
  const map = new Map<string, { idx: number; rest: Vec3 }>();
  asset.bones.forEach((b, i) => map.set(b.name, { idx: i, rest: b.rest }));
  return map;
}

// ---------------------------------------------------------------------------
// Combined skinned body + inverted-hull outline geometry
// ---------------------------------------------------------------------------

function buildCombinedGeometry(base: THREE.BufferGeometry): THREE.BufferGeometry {
  const posAttr = base.attributes.position as THREE.BufferAttribute;
  const nrmAttr = base.attributes.normal as THREE.BufferAttribute;
  const hullAttr = (base.attributes.hull as THREE.BufferAttribute | undefined) ?? nrmAttr;
  const colAttr = base.attributes.color as THREE.BufferAttribute | undefined;
  const uvAttr = base.attributes.uv as THREE.BufferAttribute | undefined;
  const jntAttr = base.attributes.skinIndex as THREE.BufferAttribute;
  const wgtAttr = base.attributes.skinWeight as THREE.BufferAttribute;
  const index = base.index!;
  const v = posAttr.count;
  const tri = index.count / 3;

  const pos = new Float32Array(v * 2 * 3);
  const nrm = new Float32Array(v * 2 * 3);
  const col = new Float32Array(v * 2 * 3);
  const jnt = new Uint16Array(v * 2 * 4);
  const wgt = new Float32Array(v * 2 * 4);
  const outline = new Float32Array(v * 2);
  for (let i = 0; i < v; i++) {
    for (let k = 0; k < 3; k++) {
      pos[i * 3 + k] = posAttr.array[i * 3 + k] as number;
      pos[(v + i) * 3 + k] = posAttr.array[i * 3 + k] as number;
      nrm[i * 3 + k] = nrmAttr.array[i * 3 + k] as number;
      nrm[(v + i) * 3 + k] = hullAttr.array[i * 3 + k] as number;
      if (colAttr) col[i * 3 + k] = col[(v + i) * 3 + k] = colAttr.array[i * 3 + k] as number;
    }
    for (let k = 0; k < 4; k++) {
      jnt[i * 4 + k] = jntAttr.array[i * 4 + k] as number;
      jnt[(v + i) * 4 + k] = jntAttr.array[i * 4 + k] as number;
      wgt[i * 4 + k] = wgtAttr.array[i * 4 + k] as number;
      wgt[(v + i) * 4 + k] = wgtAttr.array[i * 4 + k] as number;
    }
    outline[i] = 0;
    outline[v + i] = 1;
  }
  const idxArr = v * 2 < 65536 ? new Uint16Array(tri * 2 * 3) : new Uint32Array(tri * 2 * 3);
  for (let t = 0; t < tri; t++) {
    const a = index.getX(t * 3),
      b = index.getX(t * 3 + 1),
      c = index.getX(t * 3 + 2);
    idxArr[t * 3] = a;
    idxArr[t * 3 + 1] = b;
    idxArr[t * 3 + 2] = c;
    const o = (tri + t) * 3;
    idxArr[o] = a + v;
    idxArr[o + 1] = c + v;
    idxArr[o + 2] = b + v;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  if (colAttr) geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  if (uvAttr) {
    const uv = new Float32Array(v * 4);
    uv.set(uvAttr.array);
    uv.set(uvAttr.array, v * 2);
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  geo.setAttribute('aOutline', new THREE.BufferAttribute(outline, 1));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(jnt, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(wgt, 4));
  geo.setIndex(new THREE.BufferAttribute(idxArr, 1));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

// ---------------------------------------------------------------------------
// Merged face geometry: eyes (aEye=1, uv texture) + nose, mouth line, brows
// ---------------------------------------------------------------------------

interface MergeParts {
  pos: number[];
  col: number[];
  uv: number[];
  eye: number[];
  eyeC: number[];
  joints: number[];
  weights: number[];
}

function pushGeo(
  out: MergeParts,
  geo: THREE.BufferGeometry,
  matrix: THREE.Matrix4,
  color: [number, number, number],
  eye: number,
  eyeCenter: Vec3 | null,
  useUV: boolean,
  boneIdx: number
): void {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.attributes.position as THREE.BufferAttribute;
  const uvA = g.attributes.uv as THREE.BufferAttribute | undefined;
  const v = new THREE.Vector3();
  const ec = eyeCenter ?? [0, 0, 0];
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
    out.pos.push(v.x, v.y, v.z);
    out.col.push(color[0], color[1], color[2]);
    if (useUV && uvA) out.uv.push(uvA.getX(i), uvA.getY(i));
    else out.uv.push(0, 0);
    out.eye.push(eye);
    out.eyeC.push(ec[0], ec[1], ec[2]);
    out.joints.push(boneIdx, 0, 0, 0);
    out.weights.push(1, 0, 0, 0);
  }
  if (g !== geo) g.dispose();
}

function tubeGeo(points: THREE.Vector3[], radius: number, tubularSegments: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  return new THREE.TubeGeometry(curve, tubularSegments, radius, 5, false);
}

function buildFaceGeometry(asset: CreatureAsset, profile: CreatureProfile): THREE.BufferGeometry {
  const out: MergeParts = { pos: [], col: [], uv: [], eye: [], eyeC: [], joints: [], weights: [] };
  const headIdx = asset.bones.findIndex((b) => b.name === 'head');
  const jawIdx = Math.max(
    0,
    asset.bones.findIndex((b) => b.name === 'jaw')
  );

  // Eye domes (bind model space, weighted to head)
  const eyeSpec = profile.eyes;
  const unitSphere = new THREE.SphereGeometry(1, 16, 10).toNonIndexed();
  const eyePos = unitSphere.attributes.position as THREE.BufferAttribute;
  for (let e = 0; e < 2 && e < asset.anchors.eyes.length; e++) {
    const a = asset.anchors.eyes[e];
    const pos = new THREE.Vector3(a.pos[0], a.pos[1], a.pos[2]);
    const n = new THREE.Vector3(a.normal[0], a.normal[1], a.normal[2]).normalize();
    const fwd = new THREE.Vector3(0, 0, 1);
    const side = pos.x >= 0 ? 1 : -1;
    const dir = n.clone().lerp(fwd, eyeSpec.forwardBlend).normalize();
    dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), eyeSpec.yawOut * side);
    dir.normalize();
    const q = normalQuat([dir.x, dir.y, dir.z]);
    if (eyeSpec.pitch !== 0)
      q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), eyeSpec.pitch));
    const center = pos.clone().addScaledVector(dir, -eyeSpec.depth * 0.3);
    const ec: Vec3 = [center.x, center.y, center.z];
    const m = new THREE.Matrix4().compose(center, q, new THREE.Vector3(eyeSpec.rx, eyeSpec.ry, eyeSpec.depth));
    const v = new THREE.Vector3();
    for (let i = 0; i < eyePos.count; i++) {
      v.fromBufferAttribute(eyePos, i);
      const u = 0.5 + v.x * 0.5,
        w = 0.5 + v.y * 0.5;
      v.applyMatrix4(m);
      out.pos.push(v.x, v.y, v.z);
      out.col.push(1, 1, 1);
      out.uv.push(u, w);
      out.eye.push(1);
      out.eyeC.push(ec[0], ec[1], ec[2]);
      out.joints.push(headIdx, 0, 0, 0);
      out.weights.push(1, 0, 0, 0);
    }
  }
  unitSphere.dispose();

  // Nose (bind model space, weighted to head)
  if (profile.face.nose.r[0] > 0.0001) {
    const a = asset.anchors.nose;
    const nn = new THREE.Vector3(a.normal[0], a.normal[1], a.normal[2]).normalize();
    const p = new THREE.Vector3(a.pos[0], a.pos[1], a.pos[2]).addScaledVector(nn, profile.face.nose.lift);
    const g = new THREE.SphereGeometry(1, 10, 8);
    const m = new THREE.Matrix4().compose(
      p,
      normalQuat([nn.x, nn.y, nn.z]),
      new THREE.Vector3(profile.face.nose.r[0], profile.face.nose.r[1], profile.face.nose.r[2])
    );
    pushGeo(out, g, m, linearTriple(profile.face.nose.color), 0, null, false, headIdx);
    g.dispose();
  }
  // Mouth line
  if (profile.face.mouth.radius > 0.0001) {
    const pts: THREE.Vector3[] = [];
    for (const a of asset.anchors.mouth) {
      const nn = new THREE.Vector3(a.normal[0], a.normal[1], a.normal[2]).normalize();
      pts.push(new THREE.Vector3(a.pos[0], a.pos[1], a.pos[2]).addScaledVector(nn, profile.face.mouth.lift));
    }
    if (pts.length >= 2) {
      const g = tubeGeo(pts, profile.face.mouth.radius, 20);
      pushGeo(out, g, new THREE.Matrix4(), linearTriple(profile.face.mouth.color), 0, null, false, headIdx);
      g.dispose();
    }
  }
  // Brows
  // The baked brow points all lie on the left; the forest creatures get theirs mirrored back.
  const browMirror = asset.id in FOREST_PROFILES || asset.id in ARCHIVE_PROFILES ? -1 : 1;
  if (profile.face.brows.radius > 0.0001) {
    const all = asset.anchors.brows;
    const half = all.length / 2;
    for (let side = 0; side < 2; side++) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < half; i++) {
        const a = all[side * half + i];
        const mx = side === 1 ? browMirror : 1;
        const nn = new THREE.Vector3(a.normal[0] * mx, a.normal[1], a.normal[2]).normalize();
        pts.push(new THREE.Vector3(a.pos[0] * mx, a.pos[1], a.pos[2]).addScaledVector(nn, profile.face.brows.lift));
      }
      if (pts.length >= 2) {
        const g = tubeGeo(pts, profile.face.brows.radius, 10);
        pushGeo(out, g, new THREE.Matrix4(), linearTriple(profile.face.brows.color), 0, null, false, headIdx);
        g.dispose();
      }
    }
  }
  // Queen closed eyelids: a gentle resting arc with long white lashes, shown when her eyes are shut.
  if (profile.queenDress) {
    const upW = new THREE.Vector3(0, 1, 0);
    for (let e = 0; e < 2 && e < asset.anchors.eyes.length; e++) {
      const a = asset.anchors.eyes[e];
      const pos = new THREE.Vector3(a.pos[0], a.pos[1], a.pos[2]);
      const n = new THREE.Vector3(a.normal[0], a.normal[1], a.normal[2]).normalize();
      const right = new THREE.Vector3().crossVectors(upW, n).normalize();
      const up = new THREE.Vector3().crossVectors(n, right).normalize();
      const outer = a.pos[0] >= 0 ? 1 : -1;
      const hw = eyeSpec.rx * 0.96;
      const arch = eyeSpec.ry * 0.44;
      const center = pos.clone().addScaledVector(n, 0.012);
      const arcAt = (u: number): THREE.Vector3 =>
        center
          .clone()
          .addScaledVector(right, u * hw)
          .addScaledVector(up, arch * (0.5 - u * u))
          .addScaledVector(n, -0.026 * u * u);
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 8; k++) pts.push(arcAt(-1 + k / 4));
      const lid = tubeGeo(pts, 0.018, 18);
      pushGeo(out, lid, new THREE.Matrix4(), linearTriple(0x1e335f), 2, null, false, headIdx);
      lid.dispose();
      const lash = new THREE.ConeGeometry(1, 1, 5);
      lash.translate(0, 0.5, 0);
      const fracs = [0.22, 0.48, 0.72, 0.94];
      const angs = [0.3, 0.56, 0.86, 1.16];
      const lens = [0.095, 0.12, 0.138, 0.115];
      for (let j = 0; j < fracs.length; j++) {
        const u = outer * fracs[j];
        const base = arcAt(u);
        const dir = new THREE.Vector3()
          .addScaledVector(right, outer * Math.sin(angs[j]))
          .addScaledVector(up, -Math.cos(angs[j]))
          .addScaledVector(n, 0.06)
          .normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(upW, dir);
        const origin = base.clone().addScaledVector(dir, 0.004);
        const m = new THREE.Matrix4().compose(origin, q, new THREE.Vector3(0.0135, lens[j], 0.0135));
        pushGeo(out, lash, m, linearTriple(0xf9fdff), 3, null, false, headIdx);
      }
      lash.dispose();
    }
  }
  // Dark pink mouth interior, weighted to the jaw bone (hidden when closed, revealed when jaw opens)
  if (profile.mouthInterior) {
    const mi = profile.mouthInterior;
    const g = new THREE.SphereGeometry(1, 12, 8);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(mi.center[0], mi.center[1], mi.center[2]),
      new THREE.Quaternion(),
      new THREE.Vector3(mi.radii[0], mi.radii[1], mi.radii[2])
    );
    pushGeo(out, g, m, linearTriple(mi.color), 0, null, false, jawIdx);
    g.dispose();
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  geo.setAttribute('aColor', new THREE.Float32BufferAttribute(out.col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(out.uv, 2));
  geo.setAttribute('aEye', new THREE.Float32BufferAttribute(out.eye, 1));
  geo.setAttribute('aEyeC', new THREE.Float32BufferAttribute(out.eyeC, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(out.joints, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(out.weights, 4));
  geo.computeBoundingSphere();
  return geo;
}

// ---------------------------------------------------------------------------
// Extra geometry helpers
// ---------------------------------------------------------------------------

interface SkinnedPart {
  geo: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
  color?: number;
  colors?: [number, number, number][];
  bone: string;
  base?: THREE.Vector3 | null;
}

function mergeSkinned(parts: SkinnedPart[], asset: CreatureAsset): THREE.BufferGeometry {
  const bm = boneRestMap(asset);
  const pos: number[] = [];
  const col: number[] = [];
  const base: number[] = [];
  const jnt: number[] = [];
  const wgt: number[] = [];
  const v = new THREE.Vector3();
  for (const part of parts) {
    const bone = bm.get(part.bone);
    if (!bone) continue;
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    const p = g.attributes.position as THREE.BufferAttribute;
    const cAttr = g.attributes.aColor as THREE.BufferAttribute | undefined;
    const baseVec = part.base ?? null;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(part.matrix);
      pos.push(v.x, v.y, v.z);
      if (cAttr) {
        if (part.color !== undefined) {
          const t = linearTriple(part.color);
          col.push(cAttr.getX(i) * t[0], cAttr.getY(i) * t[1], cAttr.getZ(i) * t[2]);
        } else {
          col.push(cAttr.getX(i), cAttr.getY(i), cAttr.getZ(i));
        }
      } else if (part.colors && part.colors[i]) {
        col.push(part.colors[i][0], part.colors[i][1], part.colors[i][2]);
      } else {
        const c = part.color ?? 0xffffff;
        const t = linearTriple(c);
        col.push(t[0], t[1], t[2]);
      }
      if (baseVec) {
        base.push(baseVec.x, baseVec.y, baseVec.z);
      } else {
        base.push(v.x, v.y, v.z);
      }
      for (let k = 0; k < 4; k++) {
        jnt.push(k === 0 ? bone.idx : 0);
        wgt.push(k === 0 ? 1 : 0);
      }
    }
    if (g !== part.geo) g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aBase', new THREE.Float32BufferAttribute(base, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(jnt, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wgt, 4));
  geo.computeBoundingSphere();
  return geo;
}

function starShape(points: number, inner: number, outer: number): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / (points * 2)) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(a) * r,
      y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  return s;
}

function buildStarsGeometry(profile: CreatureProfile, asset: CreatureAsset): THREE.BufferGeometry {
  const parts: SkinnedPart[] = [];
  if (profile.starMarks) {
    const shape = starShape(5, 0.42, 1.0);
    for (const m of profile.starMarks) {
      const g = new THREE.ShapeGeometry(shape);
      const n = new THREE.Vector3(m.normal[0], m.normal[1], m.normal[2]).normalize();
      const p = new THREE.Vector3(
        m.pos[0] + n.x * 0.012 * (profile.height / 1.5),
        m.pos[1] + n.y * 0.012 * (profile.height / 1.5),
        m.pos[2] + n.z * 0.012 * (profile.height / 1.5)
      );
      const mtx = new THREE.Matrix4().compose(
        p,
        normalQuat([n.x, n.y, n.z]),
        new THREE.Vector3(m.size, m.size, m.size)
      );
      parts.push({ geo: g, matrix: mtx, color: 0xffcf36, bone: m.bone });
    }
  }
  if (profile.chestStar) {
    const s = profile.chestStar;
    const g = new THREE.ShapeGeometry(starShape(4, 0.34, 1.0));
    const p = new THREE.Vector3(s.anchor[0], s.anchor[1], s.anchor[2]);
    const mtx = new THREE.Matrix4().compose(p, new THREE.Quaternion(), new THREE.Vector3(s.scale, s.scale, s.scale));
    parts.push({ geo: g, matrix: mtx, color: s.color, bone: 'chest' });
  }
  return mergeSkinned(parts, asset);
}

function buildHoneycombGeometry(profile: CreatureProfile, asset: CreatureAsset): THREE.BufferGeometry {
  const parts: SkinnedPart[] = [];
  const yAxis = new THREE.Vector3(0, 1, 0);
  for (const grp of profile.honeycomb ?? []) {
    for (const cell of grp.cells) {
      const d = new THREE.Vector3(cell[0], cell[1], cell[2]);
      const ex = d.x / grp.radii[0],
        ey = d.y / grp.radii[1],
        ez = d.z / grp.radii[2];
      const t = 1 / Math.sqrt(ex * ex + ey * ey + ez * ez);
      const pos = new THREE.Vector3(grp.center[0] + d.x * t, grp.center[1] + d.y * t, grp.center[2] + d.z * t);
      const normal = new THREE.Vector3(ex, ey, ez).normalize();
      pos.addScaledVector(normal, 0.014);
      const q = new THREE.Quaternion().setFromUnitVectors(yAxis, normal);
      const g = new THREE.CylinderGeometry(1, 1, 1, 6);
      const m = new THREE.Matrix4().compose(pos, q, new THREE.Vector3(grp.cellRadius, 0.042, grp.cellRadius));
      parts.push({ geo: g, matrix: m, color: grp.color, bone: grp.bone });
    }
  }
  return mergeSkinned(parts, asset);
}

function buildBlossomsGeometry(profile: CreatureProfile, asset: CreatureAsset): THREE.BufferGeometry {
  const parts: SkinnedPart[] = [];
  const sphere = new THREE.SphereGeometry(1, 7, 5);
  for (const fl of profile.blossoms ?? []) {
    const n = new THREE.Vector3(fl.normal[0], fl.normal[1], fl.normal[2]).normalize();
    const q = normalQuat([n.x, n.y, n.z]);
    const fsize = fl.size * 1.16;
    const center = new THREE.Vector3(fl.pos[0], fl.pos[1], fl.pos[2]).addScaledVector(n, fsize * 0.12);
    const baseM = new THREE.Matrix4().compose(center, q, new THREE.Vector3(1, 1, 1));
    const add = (
      lx: number,
      ly: number,
      lz: number,
      sx: number,
      sy: number,
      sz: number,
      rz: number,
      rz2: number,
      color: number
    ) => {
      const local = new THREE.Matrix4().compose(
        new THREE.Vector3(lx, ly, lz),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, rz2)),
        new THREE.Vector3(sx, sy, sz)
      );
      const m = baseM.clone().multiply(local);
      parts.push({ geo: sphere, matrix: m, color, bone: fl.bone });
      void rz;
    };
    const s = fsize;
    // green calyx behind and two small leaves
    add(0, 0, -s * 0.04, s * 0.24, s * 0.24, s * 0.08, 0, 0, 0x5c9a38);
    add(s * 0.22, -s * 0.24, -s * 0.02, s * 0.28, s * 0.13, s * 0.06, 0, 0.7, 0x6fb043);
    add(-s * 0.24, -s * 0.2, -s * 0.02, s * 0.26, s * 0.12, s * 0.06, 0, -0.65, 0x6fb043);
    // five petals
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + 0.35;
      const pr = s * 0.34;
      add(Math.cos(a) * pr, Math.sin(a) * pr, s * 0.045, s * 0.32, s * 0.21, s * 0.09, 0, a, 0xfffaf0);
    }
    // yellow center
    add(0, 0, s * 0.1, s * 0.17, s * 0.17, s * 0.1, 0, 0, 0xfbbf24);
  }
  const geo = mergeSkinned(parts, asset);
  sphere.dispose();
  return geo;
}

function buildVinesGeometry(profile: CreatureProfile, asset: CreatureAsset): THREE.BufferGeometry {
  const parts: SkinnedPart[] = [];
  const leaf = new THREE.SphereGeometry(1, 6, 4);
  for (const vine of profile.vines ?? []) {
    const pts = vine.points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.TubeGeometry(curve, 16, vine.radius * 1.25, 5, false);
    parts.push({ geo: tube, matrix: new THREE.Matrix4(), color: 0x4f8a2c, bone: vine.bone });
    const leafTs = [0.32, 0.55, 0.76, 0.94];
    for (let i = 0; i < leafTs.length; i++) {
      const t = leafTs[i];
      const p = curve.getPoint(t);
      const side = i % 2 === 0 ? 1 : -1;
      const lp = p.clone().add(new THREE.Vector3(side * vine.radius * 2.6, -0.02, 0.02 * side));
      const m = new THREE.Matrix4().compose(
        lp,
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, side * 0.4, side * 0.7)),
        new THREE.Vector3(0.085, 0.054, 0.032)
      );
      parts.push({ geo: leaf, matrix: m, color: i % 2 === 0 ? 0x8cc44a : 0x6fa83c, bone: vine.bone });
    }
  }
  const geo = mergeSkinned(parts, asset);
  leaf.dispose();
  return geo;
}

function buildRunesGeometry(profile: CreatureProfile, asset: CreatureAsset): THREE.BufferGeometry {
  const parts: SkinnedPart[] = [];
  const beamCache = new Map<string, { pts: THREE.Vector3[] }>();
  for (const s of [1, -1]) {
    const bone = s > 0 ? 'antlerL' : 'antlerR';
    const pts = [
      new THREE.Vector3(0.2 * s, 4.42, 1.56),
      new THREE.Vector3(0.62 * s, 4.8, 1.42),
      new THREE.Vector3(1.05 * s, 5.26, 1.28),
      new THREE.Vector3(1.45 * s, 5.82, 1.13),
      new THREE.Vector3(1.82 * s, 6.4, 0.99),
      new THREE.Vector3(2.0 * s, 6.78, 0.95),
    ];
    beamCache.set(bone, { pts });
  }
  const projectOnBeam = (bone: string, pos: Vec3): { point: THREE.Vector3; tangent: THREE.Vector3; t: number } => {
    const beam = beamCache.get(bone)!;
    const p = new THREE.Vector3(pos[0], pos[1], pos[2]);
    let bestD = Infinity,
      bestPoint = p.clone(),
      bestTan = new THREE.Vector3(1, 0, 0),
      bestT = 0;
    for (let i = 0; i < beam.pts.length - 1; i++) {
      const a = beam.pts[i],
        b = beam.pts[i + 1];
      const ab = b.clone().sub(a);
      const l2 = ab.lengthSq();
      const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / l2));
      const q = a.clone().addScaledVector(ab, t);
      const d = q.distanceToSquared(p);
      if (d < bestD) {
        bestD = d;
        bestPoint = q;
        bestTan = ab.clone().normalize();
        bestT = (i + t) / (beam.pts.length - 1);
      }
    }
    return { point: bestPoint, tangent: bestTan, t: bestT };
  };
  for (const r of profile.runes ?? []) {
    const bone = r.bone ?? 'head';
    const isAntler = bone === 'antlerL' || bone === 'antlerR';
    if (isAntler) {
      const proj = projectOnBeam(bone, r.pos);
      const ringR = 0.14 - 0.055 * proj.t;
      const tubeR = 0.036;
      const ring = new THREE.TorusGeometry(ringR, tubeR, 5, 14);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), proj.tangent);
      const m = new THREE.Matrix4().compose(proj.point, q, new THREE.Vector3(1, 1, 1));
      parts.push({ geo: ring, matrix: m, color: 0x35d8ff, bone });
      const ring2 = new THREE.TorusGeometry(ringR * 0.64, tubeR * 0.75, 4, 10);
      const m2 = new THREE.Matrix4().compose(proj.point, q, new THREE.Vector3(1, 1, 1));
      parts.push({ geo: ring2, matrix: m2, color: 0x7feaff, bone });
    } else {
      const boneIdx = asset.bones.findIndex((b) => b.name === bone);
      const rest = boneIdx >= 0 ? asset.bones[boneIdx].rest : [0, 0, 0];
      const ring = new THREE.TorusGeometry(0.55 * r.size, 0.13 * r.size, 5, 12);
      const bar = new THREE.BoxGeometry(0.22 * r.size, 0.72 * r.size, 0.14 * r.size);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, r.pos[0] >= 0 ? 0.45 : -0.45, 0.25));
      const pBind = new THREE.Vector3(r.pos[0], r.pos[1], r.pos[2]);
      const mRing = new THREE.Matrix4().compose(pBind, q, new THREE.Vector3(1, 1, 1));
      const mBar = new THREE.Matrix4().compose(
        pBind.clone().add(new THREE.Vector3(0, 0, 0.02)),
        q,
        new THREE.Vector3(1, 1, 1)
      );
      parts.push({ geo: ring, matrix: mRing, color: 0x35d8ff, bone });
      parts.push({ geo: bar, matrix: mBar, color: 0x7feaff, bone });
      void rest;
    }
  }
  // rune glow running along the antler beams
  if (profile.id === 'meadowGuardian') {
    for (const s of [1, -1]) {
      const bone = s > 0 ? 'antlerL' : 'antlerR';
      const pts = [
        new THREE.Vector3(0.62 * s, 4.86, 1.48),
        new THREE.Vector3(1.05 * s, 5.34, 1.35),
        new THREE.Vector3(1.45 * s, 5.9, 1.21),
        new THREE.Vector3(1.82 * s, 6.48, 1.08),
        new THREE.Vector3(1.98 * s, 6.82, 1.04),
      ];
      const guide = new THREE.CatmullRomCurve3(pts);
      const tube = new THREE.TubeGeometry(guide, 22, 0.034, 5, false);
      parts.push({ geo: tube, matrix: new THREE.Matrix4(), color: 0x2cc8f5, bone });
    }
  }
  return mergeSkinned(parts, asset);
}

function buildThornsGeometry(profile: CreatureProfile, asset: CreatureAsset): THREE.BufferGeometry {
  const parts: SkinnedPart[] = [];
  for (const th of profile.thorns ?? []) {
    const dir = new THREE.Vector3(th.dir[0], th.dir[1], th.dir[2]).normalize();
    const q = normalQuat([dir.x, dir.y, dir.z]);
    const makeCone = (size: number, offsetAngle: number, color: number, bone: string) => {
      const g = new THREE.ConeGeometry(size * 0.22, size, 5);
      g.translate(0, size * 0.5, 0);
      const qq = q.clone();
      if (offsetAngle !== 0) {
        const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 0, 1)).normalize();
        qq.premultiply(new THREE.Quaternion().setFromAxisAngle(side, offsetAngle));
      }
      const p = new THREE.Vector3(th.pos[0], th.pos[1], th.pos[2]);
      const m = new THREE.Matrix4().compose(p, qq, new THREE.Vector3(1, 1, 1));
      parts.push({ geo: g, matrix: m, color, bone, base: p });
    };
    makeCone(th.size * 1.25, 0, 0xc44dff, th.bone);
    makeCone(th.size * 0.7, 0.55, 0x9a33e0, th.bone);
    makeCone(th.size * 0.55, -0.5, 0x9a33e0, th.bone);
  }
  return mergeSkinned(parts, asset);
}

// --- Crescent (tapered glowing arc) ---
function buildCrescentGeometry(): THREE.BufferGeometry {
  const segs = 28,
    radial = 7;
  const arc = Math.PI * 1.28;
  const a0 = -arc * 0.5;
  const pos: number[] = [];
  const col: number[] = [];
  const c = linearTriple(0xd6f4ff);
  const idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const ang = a0 + arc * t;
    const cx = Math.cos(ang),
      sy = Math.sin(ang);
    const tube = 0.085 * Math.pow(Math.sin(Math.PI * t), 0.65) + 0.002;
    for (let j = 0; j < radial; j++) {
      const phi = (j / radial) * Math.PI * 2;
      const rr = tube * Math.cos(phi);
      const zz = tube * Math.sin(phi) * 0.7;
      pos.push(cx + cx * rr, sy + sy * rr, zz);
      col.push(c[0], c[1], c[2]);
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j;
      const b = i * radial + ((j + 1) % radial);
      const c2 = (i + 1) * radial + j;
      const d = (i + 1) * radial + ((j + 1) % radial);
      idx.push(a, c2, b, b, c2, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

// --- Flame: merged layered tongues with height gradient vertex colors ---
function buildFlameGeometry(): THREE.BufferGeometry {
  const tongues: {
    x: number;
    z: number;
    h: number;
    rad: number;
    rotZ: number;
    rotX: number;
    yaw: number;
    bend: number;
    inner: boolean;
  }[] = [
    { x: 0, z: -0.04, h: 1.06, rad: 0.48, rotZ: 0, rotX: -0.16, yaw: 0, bend: -0.16, inner: false },
    { x: -0.23, z: 0.0, h: 0.84, rad: 0.36, rotZ: 0.42, rotX: -0.04, yaw: 1.2, bend: 0.26, inner: false },
    { x: 0.24, z: 0.03, h: 0.78, rad: 0.34, rotZ: -0.4, rotX: 0.02, yaw: 2.3, bend: -0.24, inner: false },
    { x: 0.0, z: 0.18, h: 0.9, rad: 0.38, rotZ: 0.05, rotX: 0.2, yaw: 0.5, bend: 0.12, inner: false },
    { x: -0.1, z: 0.12, h: 0.68, rad: 0.27, rotZ: 0.2, rotX: 0.12, yaw: 0.8, bend: -0.1, inner: true },
    { x: 0.1, z: 0.15, h: 0.58, rad: 0.24, rotZ: -0.16, rotX: 0.22, yaw: 2.0, bend: 0.1, inner: true },
    { x: -0.05, z: 0.03, h: 0.98, rad: 0.23, rotZ: -0.1, rotX: -0.22, yaw: 2.8, bend: 0.22, inner: true },
  ];
  const outerStops: [number, number][] = [
    [0, 0xff3c04],
    [0.42, 0xff6a0c],
    [0.78, 0xffa514],
    [1, 0xffdd3a],
  ];
  const innerStops: [number, number][] = [
    [0, 0xff9a1a],
    [0.5, 0xffc83a],
    [0.82, 0xffe97a],
    [1, 0xfff6c0],
  ];
  const stops = (list: [number, number][], t: number): [number, number, number] => {
    let a = list[0],
      b = list[list.length - 1];
    for (let i = 0; i < list.length - 1; i++) {
      if (t >= list[i][0] && t <= list[i + 1][0]) {
        a = list[i];
        b = list[i + 1];
        break;
      }
    }
    const f = b[0] === a[0] ? 0 : (t - a[0]) / (b[0] - a[0]);
    const ca = hexColor(a[1]),
      cb = hexColor(b[1]);
    return [ca.r + (cb.r - ca.r) * f, ca.g + (cb.g - ca.g) * f, ca.b + (cb.b - ca.b) * f];
  };
  const unitPts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.5, 0.04),
    new THREE.Vector2(0.62, 0.2),
    new THREE.Vector2(0.56, 0.42),
    new THREE.Vector2(0.4, 0.64),
    new THREE.Vector2(0.22, 0.84),
    new THREE.Vector2(0.0, 1.0),
  ];
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  let vOff = 0;
  for (const t of tongues) {
    const lathe = new THREE.LatheGeometry(unitPts, 9);
    const g = lathe.index ? lathe.toNonIndexed() : lathe;
    const p = g.attributes.position as THREE.BufferAttribute;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(t.rotX, t.yaw, t.rotZ));
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const ty = v.y;
      let px = v.x * t.rad;
      const pz = v.z * t.rad;
      const py = ty * t.h;
      px += t.bend * Math.pow(ty, 1.8);
      const out = v.clone().set(px, py, pz).applyQuaternion(q);
      pos.push(out.x + t.x, out.y, out.z + t.z);
      const c = stops(t.inner ? innerStops : outerStops, clamp01(ty));
      col.push(c[0], c[1], c[2]);
    }
    idx.push(); // keep indices implicit: nonindexed already
    vOff += p.count;
    lathe.dispose();
    if (g !== lathe) g.dispose();
  }
  void vOff;
  void idx;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  return geo;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

// --- Collar + gem merged static geometry (relative to chest bone) ---
function buildCollarGeometry(profile: CreatureProfile, asset: CreatureAsset): THREE.BufferGeometry | null {
  const cm = profile.collarMesh;
  if (!cm) return null;
  const chestIdx = asset.bones.findIndex((b) => b.name === 'chest');
  const rest = chestIdx >= 0 ? asset.bones[chestIdx].rest : [0, 0, 0];
  const pos: number[] = [];
  const col: number[] = [];
  const append = (geo: THREE.BufferGeometry, matrix: THREE.Matrix4, color: number) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    const c = linearTriple(color);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(matrix);
      pos.push(v.x, v.y, v.z);
      col.push(c[0], c[1], c[2]);
    }
    if (g !== geo) g.dispose();
  };
  const torus = new THREE.TorusGeometry(cm.radius, cm.tube, 10, 28);
  torus.rotateX(Math.PI / 2);
  const bandM = new THREE.Matrix4().makeTranslation(
    cm.center[0] - rest[0],
    cm.center[1] - rest[1],
    cm.center[2] - rest[2]
  );
  append(torus, bandM, cm.color);
  torus.dispose();
  const gem = new THREE.OctahedronGeometry(1, 0);
  const gemM = new THREE.Matrix4().compose(
    new THREE.Vector3(cm.gemPos[0] - rest[0], cm.gemPos[1] - rest[1], cm.gemPos[2] - rest[2]),
    new THREE.Quaternion(),
    new THREE.Vector3(cm.gemScale, cm.gemScale * 1.25, cm.gemScale * 0.55)
  );
  append(gem, gemM, cm.gemColor);
  gem.dispose();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  return geo;
}

// --- Claw / bite smear: three tapered curved streaks in the XY plane ---
function buildSmearGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  let vOff = 0;
  for (let k = -1; k <= 1; k++) {
    const segs = 8;
    const p0 = new THREE.Vector2(-0.16, -0.06 + k * 0.075);
    const p1 = new THREE.Vector2(0.02 + k * 0.02, 0.26 + k * 0.11);
    const p2 = new THREE.Vector2(0.38, 0.0 + k * 0.13);
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const u = 1 - t;
      const x = u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x;
      const y = u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y;
      const tx = 2 * u * (p1.x - p0.x) + 2 * t * (p2.x - p1.x);
      const ty = 2 * u * (p1.y - p0.y) + 2 * t * (p2.y - p1.y);
      const l = Math.hypot(tx, ty) || 1;
      const nx = -ty / l,
        ny = tx / l;
      const w = 0.05 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.05)), 0.55) + 0.004;
      pos.push(x + nx * w, y + ny * w, 0, x - nx * w, y - ny * w, 0);
      col.push(1, 1, 1, 1, 1, 1);
      if (i < segs) {
        const a = vOff + i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    vOff += (segs + 1) * 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

// ---------------------------------------------------------------------------
// Crystal plates, pointed crystals and sonar rings
// ---------------------------------------------------------------------------

/** Unit faceted crystal along +Y: base radius 1 at y=0, apex at y=1. aColor is a linear shade. */
function buildUnitCrystalGeo(sides: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const pushTri = (a: number[], b: number[], c: number[], shade: number) => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    col.push(shade, shade, shade, shade, shade, shade, shade, shade, shade);
  };
  const topY = 0.66;
  const topR = 0.74;
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const mid = (a0 + a1) * 0.5;
    const shade = 0.58 + 0.48 * (0.5 + 0.5 * Math.cos(mid - 0.9));
    const b0 = [Math.cos(a0), 0, Math.sin(a0)];
    const b1 = [Math.cos(a1), 0, Math.sin(a1)];
    const t0 = [Math.cos(a0) * topR, topY, Math.sin(a0) * topR];
    const t1 = [Math.cos(a1) * topR, topY, Math.sin(a1) * topR];
    const apex = [0, 1, 0];
    pushTri(b0, t1, b1, shade);
    pushTri(b0, t0, t1, shade);
    pushTri(t0, apex, t1, 1.14);
    pushTri(b0, b1, [0, -0.02, 0], 0.34);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

/** Unit faceted hex plate: faces +Y, rim radius 1, thickness 1 around y=0. */
function buildUnitPlateGeo(sides: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const pushTri = (a: number[], b: number[], c: number[], shade: number) => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    col.push(shade, shade, shade, shade, shade, shade, shade, shade, shade);
  };
  const topR = 0.76;
  const mid = [0, 0.68, 0];
  const bottom = [0, -0.6, 0];
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const am = (a0 + a1) * 0.5;
    const shade = 0.68 + 0.4 * (0.5 + 0.5 * Math.cos(am - 0.9));
    const b0 = [Math.cos(a0), -0.5, Math.sin(a0)];
    const b1 = [Math.cos(a1), -0.5, Math.sin(a1)];
    const t0 = [Math.cos(a0) * topR, 0.5, Math.sin(a0) * topR];
    const t1 = [Math.cos(a1) * topR, 0.5, Math.sin(a1) * topR];
    pushTri(b0, t1, b1, shade * 0.86);
    pushTri(b0, t0, t1, shade * 0.86);
    pushTri(t0, mid, t1, 1.12);
    pushTri(b0, b1, bottom, 0.32);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

function buildArmorGeometry(profile: CreatureProfile, asset: CreatureAsset): THREE.BufferGeometry {
  const parts: SkinnedPart[] = [];
  const unitPlates = new Map<number, THREE.BufferGeometry>();
  const unitCrystals = new Map<number, THREE.BufferGeometry>();
  const getPlate = (sides: number) => {
    let g = unitPlates.get(sides);
    if (!g) {
      g = buildUnitPlateGeo(sides);
      unitPlates.set(sides, g);
    }
    return g;
  };
  const getCrystal = (sides: number) => {
    let g = unitCrystals.get(sides);
    if (!g) {
      g = buildUnitCrystalGeo(sides);
      unitCrystals.set(sides, g);
    }
    return g;
  };
  const yAxis = new THREE.Vector3(0, 1, 0);
  for (const pl of profile.armorPlates ?? []) {
    const n = new THREE.Vector3(pl.dir[0], pl.dir[1], pl.dir[2]).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(yAxis, n);
    if (pl.twist) q.multiply(new THREE.Quaternion().setFromAxisAngle(yAxis, pl.twist));
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(pl.pos[0], pl.pos[1], pl.pos[2]),
      q,
      new THREE.Vector3(pl.radius * (pl.stretch ?? 1), pl.thickness, pl.radius)
    );
    const sides = pl.sides ?? 6;
    parts.push({ geo: getPlate(sides), matrix: m, color: pl.color, bone: pl.bone });
  }
  for (const cr of [...(profile.armorCrystals ?? []), ...(profile.crystals ?? [])]) {
    const n = new THREE.Vector3(cr.dir[0], cr.dir[1], cr.dir[2]).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(yAxis, n);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(cr.pos[0], cr.pos[1], cr.pos[2]),
      q,
      new THREE.Vector3(cr.radius, cr.length, cr.radius)
    );
    const sides = cr.sides ?? 6;
    parts.push({ geo: getCrystal(sides), matrix: m, color: cr.color, bone: cr.bone });
  }
  const geo = mergeSkinned(parts, asset);
  for (const g of unitPlates.values()) g.dispose();
  for (const g of unitCrystals.values()) g.dispose();
  return geo;
}

function buildGeometryForCrystals(crystals: CrystalSpecLike[] | undefined, asset: CreatureAsset): THREE.BufferGeometry {
  const parts: SkinnedPart[] = [];
  const units = new Map<number, THREE.BufferGeometry>();
  for (const cr of crystals ?? []) {
    const sides = cr.sides ?? 6;
    let unit = units.get(sides);
    if (!unit) {
      unit = buildUnitCrystalGeo(sides);
      units.set(sides, unit);
    }
    const n = new THREE.Vector3(cr.dir[0], cr.dir[1], cr.dir[2]).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(cr.pos[0], cr.pos[1], cr.pos[2]),
      q,
      new THREE.Vector3(cr.radius, cr.length, cr.radius)
    );
    parts.push({ geo: unit, matrix: m, color: cr.color, bone: cr.bone });
  }
  const geo = mergeSkinned(parts, asset);
  for (const g of units.values()) g.dispose();
  return geo;
}

type CrystalSpecLike = {
  bone: string;
  pos: Vec3;
  dir: Vec3;
  length: number;
  radius: number;
  color: number;
  sides?: number;
};

function buildPendantsGeometry(profile: CreatureProfile, asset: CreatureAsset): THREE.BufferGeometry {
  const parts: SkinnedPart[] = [];
  const torus = new THREE.TorusGeometry(1, 0.28, 8, 20);
  const sphere = new THREE.SphereGeometry(1, 14, 10);
  for (const p of profile.pendants ?? []) {
    const pos = new THREE.Vector3(p.pos[0], p.pos[1], p.pos[2]);
    const mRing = new THREE.Matrix4().compose(
      pos,
      new THREE.Quaternion(),
      new THREE.Vector3(p.radius, p.radius, p.radius * 0.55)
    );
    parts.push({ geo: torus, matrix: mRing, color: p.color, bone: p.bone });
    const mCore = new THREE.Matrix4().compose(
      pos.clone().add(new THREE.Vector3(0, 0, p.radius * 0.08)),
      new THREE.Quaternion(),
      new THREE.Vector3(p.radius * 0.64, p.radius * 0.64, p.radius * 0.3)
    );
    parts.push({ geo: sphere, matrix: mCore, color: p.coreColor ?? 0xffe46b, bone: p.bone });
  }
  const geo = mergeSkinned(parts, asset);
  torus.dispose();
  sphere.dispose();
  return geo;
}

function buildGlowCracksGeometry(profile: CreatureProfile, asset: CreatureAsset): THREE.BufferGeometry {
  const parts: SkinnedPart[] = [];
  for (const crack of profile.glowCracks ?? []) {
    const pts = crack.points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    if (pts.length < 2) continue;
    const curve = new THREE.CatmullRomCurve3(pts);
    const segs = Math.max(4, (pts.length - 1) * 5);
    const tube = new THREE.TubeGeometry(curve, segs, crack.radius, 4, false);
    parts.push({ geo: tube, matrix: new THREE.Matrix4(), color: crack.color, bone: crack.bone });
  }
  return mergeSkinned(parts, asset);
}

function buildHeatSeamsGeometry(profile: CreatureProfile, asset: CreatureAsset): THREE.BufferGeometry {
  const parts: SkinnedPart[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const fwd = new THREE.Vector3(0, 0, 1);
  for (const seam of profile.heatSeams ?? []) {
    if (seam.kind === 'ring') {
      const geo = new THREE.CylinderGeometry(seam.radius, seam.radius, seam.width, 28, 1, true);
      const axis = new THREE.Vector3(seam.axis[0], seam.axis[1], seam.axis[2]).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(up, axis);
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(seam.center[0], seam.center[1], seam.center[2]),
        q,
        new THREE.Vector3(1, 1, 1)
      );
      parts.push({ geo, matrix: m, color: seam.color, bone: seam.bone });
      geo.dispose();
    } else if (seam.kind === 'disc') {
      const geo = new THREE.CircleGeometry(seam.radius, 32);
      const normal = new THREE.Vector3(seam.normal[0], seam.normal[1], seam.normal[2]).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(fwd, normal);
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(seam.center[0], seam.center[1], seam.center[2]),
        q,
        new THREE.Vector3(1, 1, 1)
      );
      parts.push({ geo, matrix: m, color: seam.color, bone: seam.bone });
      geo.dispose();
    } else if (seam.points.length > 1) {
      const n = seam.points.length;
      const pts = seam.points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      const nrms = seam.normals.map((p) => new THREE.Vector3(p[0], p[1], p[2]).normalize());
      const left: THREE.Vector3[] = [];
      const right: THREE.Vector3[] = [];
      for (let i = 0; i < n; i++) {
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(n - 1, i + 1)];
        const tangent = b.clone().sub(a).normalize();
        const side = new THREE.Vector3()
          .crossVectors(nrms[i], tangent)
          .normalize()
          .multiplyScalar(seam.width * 0.5);
        left.push(pts[i].clone().sub(side));
        right.push(pts[i].clone().add(side));
      }
      const pos: number[] = [];
      const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, normal: THREE.Vector3) => {
        const ab = b.clone().sub(a);
        const ac = c.clone().sub(a);
        const cr = new THREE.Vector3().crossVectors(ab, ac);
        if (cr.dot(normal) < 0) {
          pos.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
        } else {
          pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
        }
      };
      for (let i = 0; i < n - 1; i++) {
        const nrm = nrms[i]
          .clone()
          .add(nrms[i + 1])
          .normalize();
        pushTri(left[i], right[i], right[i + 1], nrm);
        pushTri(left[i], right[i + 1], left[i + 1], nrm);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      parts.push({ geo, matrix: new THREE.Matrix4(), color: seam.color, bone: seam.bone });
      geo.dispose();
    }
  }
  return mergeSkinned(parts, asset);
}

function appendColored(
  out: { pos: number[]; col: number[] },
  geo: THREE.BufferGeometry,
  matrix: THREE.Matrix4,
  color: number
): void {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const c = linearTriple(color);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(matrix);
    out.pos.push(v.x, v.y, v.z);
    out.col.push(c[0], c[1], c[2]);
  }
  if (g !== geo) g.dispose();
}

function buildFurnaceFireGeometry(radius: number): THREE.BufferGeometry {
  return new THREE.CircleGeometry(radius * 0.86, 28);
}

function buildFurnaceDoorGeometry(radius: number): THREE.BufferGeometry {
  const out = { pos: [] as number[], col: [] as number[] };
  const cx = radius;
  const rim = new THREE.TorusGeometry(radius * 0.925, radius * 0.092, 8, 28);
  appendColored(out, rim, new THREE.Matrix4().makeTranslation(cx, 0, 0), 0x3b3f4d);
  rim.dispose();
  const lip = new THREE.TorusGeometry(radius * 0.975, radius * 0.042, 6, 28);
  appendColored(out, lip, new THREE.Matrix4().makeTranslation(cx, 0, radius * 0.02), 0x565d6e);
  lip.dispose();
  const ring = new THREE.TorusGeometry(radius * 0.71, radius * 0.038, 6, 24);
  appendColored(out, ring, new THREE.Matrix4().makeTranslation(cx, 0, radius * 0.055), 0x242530);
  ring.dispose();
  const inner = radius * 0.86;
  const vOffsets = [-0.64, -0.32, 0, 0.32, 0.64];
  for (let i = 0; i < vOffsets.length; i++) {
    const dx = vOffsets[i] * radius;
    const half = Math.sqrt(Math.max(0.01, inner * inner - dx * dx));
    const bar = new THREE.BoxGeometry(radius * 0.088, half * 2, radius * 0.078);
    appendColored(
      out,
      bar,
      new THREE.Matrix4().makeTranslation(cx + dx, 0, radius * 0.058),
      i % 2 === 0 ? 0x343643 : 0x282a35
    );
    bar.dispose();
  }
  for (const y of [-0.34, 0.34]) {
    const dy = y * radius;
    const half = Math.sqrt(Math.max(0.01, inner * inner - dy * dy));
    const bar = new THREE.BoxGeometry(half * 2, radius * 0.075, radius * 0.068);
    appendColored(out, bar, new THREE.Matrix4().makeTranslation(cx, dy, radius * 0.08), 0x2d2f3b);
    bar.dispose();
  }
  // riveted rim studs
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const rx = cx + Math.cos(a) * radius * 0.925;
    const ry = Math.sin(a) * radius * 0.925;
    const stud = new THREE.BoxGeometry(radius * 0.065, radius * 0.065, radius * 0.055);
    appendColored(
      out,
      stud,
      new THREE.Matrix4().makeTranslation(rx, ry, radius * 0.09),
      i % 2 === 0 ? 0xc77a3b : 0x8c98ab
    );
    stud.dispose();
  }
  // hinge barrels along the left edge and a ring handle
  for (const y of [-0.52, 0, 0.52]) {
    const hinge = new THREE.BoxGeometry(radius * 0.18, radius * 0.17, radius * 0.13);
    appendColored(
      out,
      hinge,
      new THREE.Matrix4().makeTranslation(radius * 0.075, y * radius, radius * 0.065),
      y === 0 ? 0x6d7688 : 0x545c6c
    );
    hinge.dispose();
  }
  const handle = new THREE.TorusGeometry(radius * 0.17, radius * 0.045, 6, 18);
  appendColored(out, handle, new THREE.Matrix4().makeTranslation(cx, 0, radius * 0.115), 0x8c98ab);
  handle.dispose();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  geo.setAttribute('aColor', new THREE.Float32BufferAttribute(out.col, 3));
  geo.computeBoundingSphere();
  return geo;
}

function buildSonarGeometry(profile: CreatureProfile, asset: CreatureAsset): THREE.BufferGeometry {
  const parts: SkinnedPart[] = [];
  for (const ring of profile.sonarRings ?? []) {
    const n = new THREE.Vector3(ring.normal[0], ring.normal[1], ring.normal[2]).normalize();
    const q = ring.rot
      ? new THREE.Quaternion(ring.rot[0], ring.rot[1], ring.rot[2], ring.rot[3])
      : normalQuat([n.x, n.y, n.z]);
    const center = new THREE.Vector3(ring.center[0], ring.center[1], ring.center[2]);
    for (const r of ring.rings) {
      const inner = Math.max(0.001, (r.r - r.w * 0.5) * 1);
      const outer = r.r + r.w * 0.5;
      const g = new THREE.RingGeometry(inner, outer, 28);
      const m = new THREE.Matrix4().compose(center, q, new THREE.Vector3(ring.rx, ring.ry, 1));
      parts.push({ geo: g, matrix: m, color: r.color, bone: ring.bone });
      g.dispose();
    }
  }
  return mergeSkinned(parts, asset);
}

// ---------------------------------------------------------------------------
// Cave Warden roll ball: overlapping shell bands and crystal rings
// ---------------------------------------------------------------------------

interface BallVert {
  p: number[];
  n: number[];
}

function buildRollBallGeometries(spec: RollBallSpec): { shell: THREE.BufferGeometry; crystals: THREE.BufferGeometry } {
  const R = spec.radius;
  const N = spec.bands;
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  const smooth = (a: number, b: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const addTri = (A: BallVert, B: BallVert, C: BallVert, color: [number, number, number]): void => {
    const ux = B.p[0] - A.p[0],
      uy = B.p[1] - A.p[1],
      uz = B.p[2] - A.p[2];
    const vx = C.p[0] - A.p[0],
      vy = C.p[1] - A.p[1],
      vz = C.p[2] - A.p[2];
    const cx = uy * vz - uz * vy,
      cy = uz * vx - ux * vz,
      cz = ux * vy - uy * vx;
    const nx = A.n[0] + B.n[0] + C.n[0],
      ny = A.n[1] + B.n[1] + C.n[1],
      nz = A.n[2] + B.n[2] + C.n[2];
    let P = [A, B, C];
    if (cx * nx + cy * ny + cz * nz < 0) P = [A, C, B];
    for (const v of P) {
      pos.push(v.p[0], v.p[1], v.p[2]);
      nrm.push(v.n[0], v.n[1], v.n[2]);
      col.push(color[0], color[1], color[2]);
    }
  };
  const dark = linearTriple(0x18212e);
  const NU = 40;
  const NV = 4;
  for (let i = 0; i < N; i++) {
    const phiC = ((i + 0.5) * Math.PI) / N;
    const half = (Math.PI / N) * 0.78;
    const phi0 = Math.max(0.03, phiC - half);
    const phi1 = Math.min(Math.PI - 0.03, phiC + half);
    const bandColor = linearTriple(spec.bandColors[i % spec.bandColors.length]);
    const grid: BallVert[][] = [];
    for (let v = 0; v <= NV; v++) {
      const t = v / NV;
      const row: BallVert[] = [];
      for (let u = 0; u < NU; u++) {
        const ang = (u / NU) * Math.PI * 2;
        const sc = Math.cos(ang * 14 + i * 0.35);
        let phi = phi0 + (phi1 - phi0) * t + 0.04 * sc * t * t * t;
        phi = Math.min(Math.PI - 0.01, Math.max(0.01, phi));
        const lift = smooth(0, 0.55, t) * 0.03 + smooth(0.7, 1, t) * 0.035 + Math.max(0, sc) * 0.022 * t * t * t;
        const r = R - 0.03 + lift;
        const sp = Math.sin(phi),
          cp = Math.cos(phi);
        row.push({
          p: [r * sp * Math.cos(ang), r * sp * Math.sin(ang), r * cp],
          n: [sp * Math.cos(ang), sp * Math.sin(ang), cp],
        });
      }
      grid.push(row);
    }
    const rimRow: BallVert[] = [];
    for (let u = 0; u < NU; u++) {
      const ang = (u / NU) * Math.PI * 2;
      const sc = Math.cos(ang * 14 + i * 0.35);
      let phi = phi1 + 0.04 * sc;
      phi = Math.min(Math.PI - 0.01, Math.max(0.01, phi));
      const r = R - 0.065;
      const sp = Math.sin(phi),
        cp = Math.cos(phi);
      rimRow.push({
        p: [r * sp * Math.cos(ang), r * sp * Math.sin(ang), r * cp],
        n: [sp * Math.cos(ang), sp * Math.sin(ang), cp],
      });
    }
    for (let v = 0; v < NV; v++) {
      for (let u = 0; u < NU; u++) {
        const u2 = (u + 1) % NU;
        addTri(grid[v][u], grid[v + 1][u], grid[v + 1][u2], bandColor);
        addTri(grid[v][u], grid[v + 1][u2], grid[v][u2], bandColor);
      }
    }
    const outerEdge: BallVert[] = [];
    for (let u = 0; u < NU; u++) {
      const ang = (u / NU) * Math.PI * 2;
      const sc = Math.cos(ang * 14 + i * 0.35);
      let phi = phi1 + 0.04 * sc;
      phi = Math.min(Math.PI - 0.01, Math.max(0.01, phi));
      const sp = Math.sin(phi),
        cp = Math.cos(phi);
      const lift = 0.03 + 0.035 + Math.max(0, sc) * 0.022;
      const r = R - 0.03 + lift;
      outerEdge.push({
        p: [r * sp * Math.cos(ang), r * sp * Math.sin(ang), r * cp],
        n: [cp * Math.cos(ang), cp * Math.sin(ang), -sp],
      });
    }
    for (let u = 0; u < NU; u++) {
      const u2 = (u + 1) % NU;
      addTri(outerEdge[u], outerEdge[u2], rimRow[u2], dark);
      addTri(outerEdge[u], rimRow[u2], rimRow[u], dark);
    }
  }
  const shell = new THREE.BufferGeometry();
  shell.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  shell.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  shell.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3));
  shell.computeBoundingSphere();

  // Crystal rings around each band
  const cpos: number[] = [];
  const ccol: number[] = [];
  const yAxis = new THREE.Vector3(0, 1, 0);
  const appendCrystal = (base: Vec3, dir: Vec3, length: number, radius: number, hex: number): void => {
    const lc = linearTriple(hex);
    const d = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(yAxis, d);
    const S = new THREE.Vector3(radius, length, radius);
    const B = new THREE.Vector3(base[0], base[1], base[2]);
    const xf = (lx: number, ly: number, lz: number): THREE.Vector3 =>
      new THREE.Vector3(lx, ly, lz).multiply(S).applyQuaternion(q).add(B);
    const topY = 0.66;
    const topR = 0.74;
    const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, shade: number): void => {
      for (const v of [a, b, c]) {
        cpos.push(v.x, v.y, v.z);
        ccol.push(lc[0] * shade, lc[1] * shade, lc[2] * shade);
      }
    };
    const sides = 6;
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const mid = (a0 + a1) * 0.5;
      const shade = 0.58 + 0.48 * (0.5 + 0.5 * Math.cos(mid - 0.9));
      const c0 = Math.cos(a0),
        s0 = Math.sin(a0),
        c1 = Math.cos(a1),
        s1 = Math.sin(a1);
      pushTri(xf(c0, 0, s0), xf(c1 * topR, topY, s1 * topR), xf(c1, 0, s1), shade);
      pushTri(xf(c0, 0, s0), xf(c0 * topR, topY, s0 * topR), xf(c1 * topR, topY, s1 * topR), shade);
      pushTri(xf(c0 * topR, topY, s0 * topR), xf(0, 1, 0), xf(c1 * topR, topY, s1 * topR), 1.14);
      pushTri(xf(c0, 0, s0), xf(c1, 0, s1), xf(0, -0.02, 0), 0.34);
    }
  };
  for (let i = 0; i < N; i++) {
    const phiC = ((i + 0.5) * Math.PI) / N;
    const sp = Math.sin(phiC),
      cp = Math.cos(phiC);
    const count = Math.max(7, Math.round(21 * sp));
    for (let j = 0; j < count; j++) {
      const u = (j / count) * Math.PI * 2 + i * 0.43;
      const dir: Vec3 = [sp * Math.cos(u), sp * Math.sin(u), cp];
      const len = Math.max(0.15, 0.16 + 0.1 * sp + 0.045 * Math.sin(i * 2.3 + j * 1.7));
      const radius = 0.05 + 0.17 * len;
      const r = R + 0.008;
      const base: Vec3 = [dir[0] * r, dir[1] * r, dir[2] * r];
      const hex = spec.crystalColors[(i * 3 + j * 2 + Math.floor(j / 3)) % spec.crystalColors.length];
      appendCrystal(base, dir, len, radius, hex);
    }
  }
  const crystals = new THREE.BufferGeometry();
  crystals.setAttribute('position', new THREE.Float32BufferAttribute(cpos, 3));
  crystals.setAttribute('aColor', new THREE.Float32BufferAttribute(ccol, 3));
  crystals.computeBoundingSphere();
  return { shell, crystals };
}

// ---------------------------------------------------------------------------

function buildMammossSnowdrops(asset: CreatureAsset): THREE.BufferGeometry {
  const parts: SkinnedPart[] = [];
  const sphere = new THREE.SphereGeometry(1, 8, 6);
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 6);
  const up = new THREE.Vector3(0, 1, 0);
  const stem = (a: Vec3, b: Vec3, r: number, color: number) => {
    const pa = new THREE.Vector3(a[0], a[1], a[2]);
    const pb = new THREE.Vector3(b[0], b[1], b[2]);
    const dir = pb.clone().sub(pa);
    const len = dir.length();
    const q = new THREE.Quaternion().setFromUnitVectors(up, dir.normalize());
    const mid = pa.clone().add(pb).multiplyScalar(0.5);
    const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(r, len, r));
    parts.push({ geo: cyl, matrix: m, color, bone: 'head' });
  };
  const flower = (c: Vec3, tilt: number) => {
    const bell = new THREE.Matrix4().compose(
      new THREE.Vector3(c[0], c[1] - 0.032, c[2]),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0)),
      new THREE.Vector3(0.05, 0.075, 0.05)
    );
    parts.push({ geo: sphere, matrix: bell, color: 0xeef6ee, bone: 'head' });
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + tilt;
      const mx = new THREE.Matrix4().compose(
        new THREE.Vector3(c[0] + Math.cos(a) * 0.05, c[1] - 0.055, c[2] + Math.sin(a) * 0.05),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45)),
        new THREE.Vector3(0.046, 0.088, 0.04)
      );
      parts.push({ geo: sphere, matrix: mx, color: 0xfbfdff, bone: 'head' });
    }
    const cap = new THREE.Matrix4().compose(
      new THREE.Vector3(c[0], c[1] + 0.012, c[2]),
      new THREE.Quaternion(),
      new THREE.Vector3(0.056, 0.04, 0.056)
    );
    parts.push({ geo: sphere, matrix: cap, color: 0xd8ecd2, bone: 'head' });
    const core = new THREE.Matrix4().compose(
      new THREE.Vector3(c[0], c[1] - 0.085, c[2]),
      new THREE.Quaternion(),
      new THREE.Vector3(0.028, 0.042, 0.028)
    );
    parts.push({ geo: sphere, matrix: core, color: 0xf0dc6a, bone: 'head' });
  };
  const leaf = (pos: Vec3, rot: [number, number, number], r: Vec3, color: number) => {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(pos[0], pos[1], pos[2]),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])),
      new THREE.Vector3(r[0], r[1], r[2])
    );
    parts.push({ geo: sphere, matrix: m, color, bone: 'head' });
  };
  const cx = MAMMOSS_CUSHION.x;
  const cz = MAMMOSS_CUSHION.z;
  const top = MAMMOSS_CUSHION.y + 0.045;
  // Taller snowdrop arching forward on the left.
  stem([cx - 0.05, top, cz + 0.0], [cx - 0.08, top + 0.19, cz + 0.01], 0.024, 0x6f9a4a);
  stem([cx - 0.08, top + 0.19, cz + 0.01], [cx - 0.14, top + 0.23, cz + 0.06], 0.021, 0x6f9a4a);
  stem([cx - 0.14, top + 0.23, cz + 0.06], [cx - 0.16, top + 0.185, cz + 0.1], 0.018, 0x6f9a4a);
  flower([cx - 0.16, top + 0.135, cz + 0.105], 0.25);
  // Shorter snowdrop on the right.
  stem([cx + 0.03, top, cz + 0.01], [cx + 0.08, top + 0.14, cz + 0.03], 0.024, 0x779f4e);
  stem([cx + 0.08, top + 0.14, cz + 0.03], [cx + 0.13, top + 0.165, cz + 0.08], 0.021, 0x779f4e);
  stem([cx + 0.13, top + 0.165, cz + 0.08], [cx + 0.15, top + 0.12, cz + 0.12], 0.018, 0x779f4e);
  flower([cx + 0.15, top + 0.07, cz + 0.125], 0.8);
  leaf([cx - 0.06, top + 0.015, cz - 0.01], [0.3, 0.35, 0.55], [0.038, 0.115, 0.02], 0x7aad4f);
  leaf([cx + 0.02, top + 0.01, cz + 0.02], [-0.2, 0.6, -0.38], [0.035, 0.105, 0.019], 0x84b657);
  const geo = mergeSkinned(parts, asset);
  sphere.dispose();
  cyl.dispose();
  return geo;
}

function appendCrystal(
  parts: SkinnedPart[],
  asset: CreatureAsset,
  bone: string,
  pos: Vec3,
  dir: Vec3,
  length: number,
  radius: number,
  color: number,
  sides = 6
): void {
  const unit = buildUnitCrystalGeo(sides);
  const n = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(pos[0], pos[1], pos[2]),
    q,
    new THREE.Vector3(radius, length, radius)
  );
  parts.push({ geo: unit, matrix: m, color, bone });
  unit.dispose();
  void asset;
}

export const QUEEN_STAFF = { x: -1.0, z: 0.5, starY: 4.15, starR: 0.45 } as const;

// Each third of the crown is one solid arc, so a broken third leaves a visible gap.
// Group 2 breaks first (front right), then 1 (front left), then 0 (back).
// Seen from the front and above, points near the brow would cover her eyes, so the arcs leave it open.
const CROWN_ARC_DEG = [180, 268, 92];

function buildQueenCrownGeometries(asset: CreatureAsset): {
  crowns: THREE.BufferGeometry[];
  lines: THREE.BufferGeometry[];
  halos: THREE.BufferGeometry[];
  stumps: THREE.BufferGeometry[];
} {
  const crowns: THREE.BufferGeometry[] = [];
  const lines: THREE.BufferGeometry[] = [];
  const halos: THREE.BufferGeometry[] = [];
  const stumps: THREE.BufferGeometry[] = [];
  const lens = [0.8, 1.02, 0.82];
  const colors = [0x9fe6ff, 0xe4faff, 0x84d8ff];
  const splay = 0.62;
  const ringR = 0.3;
  const baseY = 3.9;
  const cz = 0.05;
  for (let g = 0; g < 3; g++) {
    const crown: SkinnedPart[] = [];
    const line: SkinnedPart[] = [];
    const halo: SkinnedPart[] = [];
    const stump: SkinnedPart[] = [];
    for (let k = 0; k < 3; k++) {
      const a = ((CROWN_ARC_DEG[g] + (k - 1) * 29) * Math.PI) / 180;
      const ux = Math.sin(a);
      const uz = Math.cos(a);
      const base: Vec3 = [ux * ringR, baseY, uz * ringR + cz];
      // the front points stand upright so they never hang over her face
      const lean = splay * (uz > 0 ? 1 - 1.1 * uz : 1);
      const dir: Vec3 = [ux * lean, 1, uz * lean];
      const foot: Vec3 = [base[0], base[1] - 0.04, base[2]];
      const len = lens[k] * (1 - 0.5 * Math.max(0, uz));
      appendCrystal(crown, asset, 'head', base, dir, len, 0.14, colors[k], 6);
      appendCrystal(crown, asset, 'head', foot, [ux * 0.35, 1, uz * 0.35], 0.2, 0.17, 0xffffff, 6);
      appendCrystal(line, asset, 'head', foot, dir, len + 0.11, 0.19, 0x0a1c52, 6);
      appendCrystal(halo, asset, 'head', foot, dir, len + 0.22, 0.27, 0x16588c, 6);
      appendCrystal(stump, asset, 'head', base, dir, 0.17, 0.11, 0x8a5cf0, 5);
    }
    crowns.push(mergeSkinned(crown, asset));
    lines.push(mergeSkinned(line, asset));
    halos.push(mergeSkinned(halo, asset));
    stumps.push(mergeSkinned(stump, asset));
  }
  return { crowns, lines, halos, stumps };
}

function buildQueenScarGeometry(asset: CreatureAsset): THREE.BufferGeometry {
  const parts: SkinnedPart[] = [];
  const star = new THREE.ShapeGeometry(starShape(5, 0.42, 1));
  const n = new THREE.Vector3(0, 0.34, 0.94).normalize();
  const q = normalQuat([n.x, n.y, n.z]);
  const center = new THREE.Vector3(0, 3.88, 0.345);
  const m = new THREE.Matrix4().compose(center, q, new THREE.Vector3(0.17, 0.17, 0.17));
  parts.push({ geo: star, matrix: m, color: 0xbb90ff, bone: 'head' });
  star.dispose();
  const shard = new THREE.ConeGeometry(1, 1, 4);
  shard.translate(0, 0.5, 0);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.4;
    const dir = new THREE.Vector3(Math.cos(a) * 0.75, 0.12, 0.55).normalize();
    const qq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const pos = new THREE.Vector3(Math.cos(a) * 0.1, 3.885 + Math.sin(a) * 0.07, 0.36);
    const mm = new THREE.Matrix4().compose(pos, qq, new THREE.Vector3(0.032, 0.16, 0.032));
    parts.push({ geo: shard, matrix: mm, color: 0xa87cf4, bone: 'head' });
  }
  shard.dispose();
  return mergeSkinned(parts, asset);
}

function buildQueenStaffGeometry(asset: CreatureAsset): THREE.BufferGeometry {
  const parts: SkinnedPart[] = [];
  const sx = QUEEN_STAFF.x;
  const sz = QUEEN_STAFF.z;
  const shaft = new THREE.CylinderGeometry(0.046, 0.068, 3.1, 8);
  const mShaft = new THREE.Matrix4().makeTranslation(sx, 2.42, sz);
  parts.push({ geo: shaft, matrix: mShaft, color: 0x4f7db8, bone: 'foreRPaw' });
  shaft.dispose();
  const ring = new THREE.TorusGeometry(0.084, 0.027, 5, 12);
  ring.rotateX(Math.PI / 2);
  for (const y of [1.22, 3.12, 3.72]) {
    const mr = new THREE.Matrix4().makeTranslation(sx, y, sz);
    parts.push({ geo: ring, matrix: mr, color: 0x8fbfe8, bone: 'foreRPaw' });
  }
  ring.dispose();
  const orb = new THREE.SphereGeometry(0.085, 10, 8);
  const mo = new THREE.Matrix4().makeTranslation(sx, 0.89, sz);
  parts.push({ geo: orb, matrix: mo, color: 0x6fcaff, bone: 'foreRPaw' });
  orb.dispose();
  const cone = new THREE.ConeGeometry(1, 1, 6);
  cone.translate(0, 0.5, 0);
  const topY = 3.95;
  const prongs: [number, number][] = [
    [-0.17, 0.15],
    [0.17, 0.15],
    [0, 0.13],
  ];
  for (const [dx, dy] of prongs) {
    const a = new THREE.Vector3(sx, topY, sz);
    const b = new THREE.Vector3(sx + dx, topY + dy, sz + (dx === 0 ? 0.12 : 0.04));
    const dir = b.clone().sub(a);
    const len = dir.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    const m = new THREE.Matrix4().compose(a, q, new THREE.Vector3(0.05, len, 0.05));
    parts.push({ geo: cone, matrix: m, color: 0x9fdcff, bone: 'foreRPaw' });
  }
  cone.dispose();
  return mergeSkinned(parts, asset);
}

function buildQueenStarGeometry(asset: CreatureAsset): THREE.BufferGeometry {
  const parts: SkinnedPart[] = [];
  const shape = starShape(6, 0.42, 1.0);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: 0.15,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.035,
    bevelSegments: 1,
    curveSegments: 1,
  });
  g.translate(0, 0, -0.075);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.2, -0.14, 0.05));
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(QUEEN_STAFF.x, QUEEN_STAFF.starY, QUEEN_STAFF.z + 0.06),
    q,
    new THREE.Vector3(QUEEN_STAFF.starR, QUEEN_STAFF.starR, QUEEN_STAFF.starR)
  );
  parts.push({ geo: g, matrix: m, color: 0x74c9fb, bone: 'foreRPaw' });
  g.dispose();
  return mergeSkinned(parts, asset);
}

/** The sculpted model: painted skin, drawn eyes and flame. Everything else is part of the sculpt. */
function buildDetailedResources(id: CreatureId, loaded: LoadedCreature, detail: DetailedModel): SpeciesResources {
  const { asset, profile } = loaded;
  const bodyGeo = buildCombinedGeometry(detail.geometry);
  const bodyMat = createBodyMaterial({
    height: profile.height,
    skin: detail.skin,
    outlinePx: detail.light ? 2.5 : 6,
    paper: id === 'foldwing',
  });
  const eyeSize = detail.light ? 256 : 512;
  const faceGeo = buildDrawnEyes(detail.meta, asset);
  const { material: faceMat, texture: eyeTex } = createFaceMaterial({
    palette: profile.eyes.colors,
    glow: profile.eyes.glow,
    blightA: profile.blightEye,
    drawn: detail.meta.look ? drawLook(detail.meta.look, eyeSize) : drawEyes(profile.eyes.colors, eyeSize),
  });
  const extras: ExtraDef[] = [];
  if (detail.flame && detail.meta.flame) {
    extras.push({
      kind: 'boneMesh',
      role: 'flame',
      bone: profile.tailFlame?.bone ?? asset.bones.filter((b) => b.name.startsWith('tail')).pop()!.name,
      bindPos: detail.meta.flame.at,
      geo: detail.flame,
      mat: createDrawnFlameMaterial(),
      baseScale: 1,
    });
  }
  // the steam from the golem's chimney; its runes are part of the sculpt
  for (const def of id === 'glyphstone' ? buildArchiveExtras(asset) : []) {
    if (def.role === 'mist') extras.push(def);
    else {
      def.geo.dispose();
      def.mat.dispose();
    }
  }
  const smearGeo = buildSmearGeometry();
  const smearMat = createSmearMaterial(profile.smearColor ?? 0xfff0c0);
  return {
    id,
    refCount: 1,
    bodyGeo,
    bodyMat,
    faceGeo,
    faceMat,
    eyeTex,
    extras,
    smearGeo,
    smearMat,
    bodyIndexCount: detail.geometry.index!.count,
    smearScale: Math.min(1.55, Math.max(0.62, (profile.height / 1.5) * 0.88)),
    dispose(): void {
      for (const g of [bodyGeo, faceGeo, smearGeo]) g.dispose();
      for (const m of [bodyMat, faceMat, smearMat]) m.dispose();
      for (const e of extras) {
        e.mat.dispose();
        if (e.role === 'mist') e.geo.dispose();
      }
      eyeTex.dispose();
    },
  };
}

function buildResources(id: CreatureId, loaded: LoadedCreature): SpeciesResources {
  const asset = loaded.asset;
  const profile = loaded.profile;
  const rawGeo = id === 'emberTitan' ? buildTitanArmorGeometry(loaded.geometry, asset) : loaded.geometry;
  const paper = id === 'foldwing' ? buildFoldwing() : null;
  if (paper) {
    rawGeo.setAttribute('uv', new THREE.Float32BufferAttribute(paper.uvs, 2));
    rawGeo.setAttribute('hull', new THREE.Float32BufferAttribute(paper.hull, 3));
  }
  const paperSkin = paper && createPaperSkin(paper);
  const rawIndexCount = rawGeo.index ? rawGeo.index.count : 0;
  const bodyGeo = buildCombinedGeometry(rawGeo);
  if (rawGeo !== loaded.geometry) rawGeo.dispose();
  const bodyMat = createBodyMaterial({
    height: profile.height,
    cracks: profile.blightCracks,
    heatGlow: profile.heatGlow,
    queen: profile.queenDress,
    lord: id === 'moonthief',
    reader: id === 'reader',
    skin: paperSkin ?? undefined,
    paper: paper !== null,
  });
  const faceGeo = buildFaceGeometry(asset, profile);
  const faceRes = createFaceMaterial({
    palette: profile.eyes.colors,
    heavyLid: profile.eyes.heavyLid,
    glow: profile.eyes.glow,
    blightA: profile.blightEye,
    blightB: profile.blightEyeLight ?? (profile.blightEye ? [1.0, 0.28, 0.78] : undefined),
    heatGlow: profile.heatGlow,
    queen: profile.queenDress,
    lidColor: 0xa9d8fb,
    iris: profile.eyes.look && createForestEye(profile.eyes.colors, profile.eyes.look),
    gaze: id === 'moonthief',
  });
  const faceMat = faceRes.material;
  const eyeTex = faceRes.texture;

  const extras: ExtraDef[] = [];
  const extraGeos: THREE.BufferGeometry[] = [];
  const extraMats: THREE.Material[] = [];

  const addGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    extraGeos.push(g);
    return g;
  };
  const addMat = <T extends THREE.Material>(m: T): T => {
    extraMats.push(m);
    return m;
  };

  if (profile.id === 'frostQueen') {
    const crownGeos = buildQueenCrownGeometries(asset);
    const crownRoles: ExtraRole[] = ['queenCrown0', 'queenCrown1', 'queenCrown2'];
    const stumpRoles: ExtraRole[] = ['queenStump0', 'queenStump1', 'queenStump2'];
    for (let g = 0; g < 3; g++) {
      const geo = addGeo(crownGeos.crowns[g]);
      const mat = addMat(createQueenGlowMaterial({ emissive: 1.12, pulse: 0.08 }));
      extras.push({ kind: 'skinned', role: crownRoles[g], geo, mat });
      const lineMat = addMat(createQueenGlowMaterial({ emissive: 1, pulse: 0 }));
      lineMat.side = THREE.BackSide;
      extras.push({ kind: 'skinned', role: crownRoles[g], geo: addGeo(crownGeos.lines[g]), mat: lineMat });
      const haloMat = addMat(createQueenGlowMaterial({ emissive: 1.1, pulse: 0.3 }));
      haloMat.side = THREE.BackSide;
      haloMat.transparent = true;
      haloMat.depthWrite = false;
      haloMat.blending = THREE.AdditiveBlending;
      extras.push({ kind: 'skinned', role: crownRoles[g], geo: addGeo(crownGeos.halos[g]), mat: haloMat });
      const stumpGeo = addGeo(crownGeos.stumps[g]);
      const stumpMat = addMat(createQueenGlowMaterial({ emissive: 1.5, pulse: 0.26 }));
      extras.push({ kind: 'skinned', role: stumpRoles[g], geo: stumpGeo, mat: stumpMat });
    }
    const scarGeo = addGeo(buildQueenScarGeometry(asset));
    const scarMat = addMat(createQueenGlowMaterial({ emissive: 1.55, pulse: 0.24 }));
    extras.push({ kind: 'skinned', role: 'queenScar', geo: scarGeo, mat: scarMat });
    const staffGeo = addGeo(buildQueenStaffGeometry(asset));
    const staffMat = addMat(createSkinnedPropMaterial({ emissive: 1.02, pulse: 0.03 }));
    extras.push({ kind: 'skinned', role: 'queenStaff', geo: staffGeo, mat: staffMat });
    const starGeo = addGeo(buildQueenStarGeometry(asset));
    const starMat = addMat(createQueenGlowMaterial({ emissive: 1.22, pulse: 0.07, star: true }));
    extras.push({ kind: 'skinned', role: 'queenStar', geo: starGeo, mat: starMat });
  }
  for (const def of [...buildForestExtras(asset), ...buildArchiveExtras(asset)]) {
    addGeo(def.geo);
    addMat(def.mat);
    extras.push(def);
  }
  if (id === 'mammoss') {
    const geo = addGeo(buildMammossSnowdrops(asset));
    const mat = addMat(createSkinnedPropMaterial({ emissive: 1.04, pulse: 0.02 }));
    extras.push({ kind: 'skinned', role: 'static', geo, mat });
  }
  if (profile.tailFlame) {
    const f = profile.tailFlame;
    const geo = addGeo(buildFlameGeometry());
    const mat = addMat(createFlameMaterial());
    extras.push({
      kind: 'boneMesh',
      role: 'flame',
      bone: f.bone ?? 'tail5',
      bindPos: f.anchor,
      geo,
      mat,
      baseScale: f.scale,
    });
  }
  if (profile.crownFlame) {
    const c = profile.crownFlame;
    const geo = addGeo(buildFlameGeometry());
    const mat = addMat(createHeatFlameMaterial());
    extras.push({
      kind: 'boneMesh',
      role: 'crownFlame',
      bone: 'head',
      bindPos: c.anchor,
      geo,
      mat,
      baseScale: c.scale,
    });
  }
  if (profile.furnace) {
    const f = profile.furnace;
    const tilt = f.tilt ?? 0;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tilt);
    const bindQuat: [number, number, number, number] = [q.x, q.y, q.z, q.w];
    const nx = 0;
    const ny = -Math.sin(tilt);
    const nz = Math.cos(tilt);
    const fireGeo = addGeo(buildFurnaceFireGeometry(f.radius));
    const fireMat = addMat(createFurnaceMaterial());
    extras.push({
      kind: 'boneMesh',
      role: 'furnaceFire',
      bone: f.bone,
      bindPos: [f.center[0], f.center[1], f.center[2]],
      bindQuat,
      geo: fireGeo,
      mat: fireMat,
    });
    const doorOff = 0.085;
    const doorGeo = addGeo(buildFurnaceDoorGeometry(f.radius));
    const doorMat = addMat(createPropMaterial({ emissive: 1, pulse: 0 }));
    extras.push({
      kind: 'boneMesh',
      role: 'furnaceDoor',
      bone: f.bone,
      bindPos: [f.center[0] - f.radius + nx * doorOff, f.center[1] + ny * doorOff, f.center[2] + nz * doorOff],
      bindQuat,
      geo: doorGeo,
      mat: doorMat,
    });
  }
  if (profile.crescent) {
    const c = profile.crescent;
    const geo = addGeo(buildCrescentGeometry());
    const coreMat = addMat(createPropMaterial({ emissive: 1.2, pulse: 0.12 }));
    const haloMat = addMat(createGlowMaterial({ color: 0x7fe4ff, baseOpacity: 0.42, pulse: 0.24 }));
    const base = 0.27 * c.scale;
    extras.push({
      kind: 'boneMesh',
      role: 'crescentCore',
      bone: 'tail5',
      bindPos: c.anchor,
      bindQuat: [-0.26, 0.17, 0.13, 0.94],
      geo,
      mat: coreMat,
      baseScale: base,
    });
    extras.push({
      kind: 'boneMesh',
      role: 'crescentHalo',
      bone: 'tail5',
      bindPos: c.anchor,
      bindQuat: [-0.26, 0.17, 0.13, 0.94],
      geo,
      mat: haloMat,
      baseScale: base * 1.42,
    });
  }
  if (profile.starMarks || profile.chestStar) {
    const geo = addGeo(buildStarsGeometry(profile, asset));
    const mat = addMat(createSkinnedPropMaterial({ emissive: 1.25, pulse: 0.12 }));
    extras.push({ kind: 'skinned', role: 'stars', geo, mat });
  }
  if (profile.collarMesh) {
    const geo = buildCollarGeometry(profile, asset);
    if (geo) {
      addGeo(geo);
      const mat = addMat(createPropMaterial({ emissive: 1.05, pulse: 0.05 }));
      extras.push({ kind: 'boneMesh', role: 'static', bone: 'chest', bindPos: [0, 0, 0], geo, mat, baseScale: 1 });
    }
  }
  if (profile.honeycomb) {
    const geo = addGeo(buildHoneycombGeometry(profile, asset));
    const mat = addMat(createSkinnedPropMaterial({ emissive: 1.15, pulse: 0.06 }));
    extras.push({ kind: 'skinned', role: 'honeycomb', geo, mat });
  }
  if (profile.vines) {
    const geo = addGeo(buildVinesGeometry(profile, asset));
    const mat = addMat(createSkinnedPropMaterial({ emissive: 1.0, pulse: 0 }));
    extras.push({ kind: 'skinned', role: 'vines', geo, mat });
  }
  if (profile.blossoms) {
    const geo = addGeo(buildBlossomsGeometry(profile, asset));
    const mat = addMat(createSkinnedPropMaterial({ emissive: 1.08, pulse: 0.04 }));
    extras.push({ kind: 'skinned', role: 'blossoms', geo, mat });
  }
  if (profile.runes) {
    const geo = addGeo(buildRunesGeometry(profile, asset));
    const mat = addMat(createSkinnedPropMaterial({ emissive: 1.15, pulse: 0.28 }));
    extras.push({ kind: 'skinned', role: 'runes', geo, mat });
  }
  if (profile.thorns) {
    const geo = addGeo(buildThornsGeometry(profile, asset));
    const mat = addMat(createSkinnedPropMaterial({ emissive: 1.35, pulse: 0.2, growByBlight: true }));
    extras.push({ kind: 'skinned', role: 'thorns', geo, mat });
  }

  if (profile.armorDim && profile.armorCrystals?.length) {
    const crystalOnly: CreatureProfile = { ...profile, armorPlates: undefined };
    const geo = addGeo(buildArmorGeometry(crystalOnly, asset));
    const mat = addMat(createCrystalArmorMaterial({ skinned: true }));
    extras.push({ kind: 'skinned', role: 'crystalArmor', geo, mat });
    const haloSpecs: CrystalSpec[] = profile.armorCrystals.map((cr) => ({
      ...cr,
      radius: cr.radius * 1.22,
      length: cr.length * 1.14,
    }));
    const haloGeo = addGeo(buildArmorGeometry({ ...profile, armorPlates: undefined, armorCrystals: haloSpecs }, asset));
    const haloMat = addMat(createCrystalHaloMaterial());
    extras.push({ kind: 'skinned', role: 'crystalHalo', geo: haloGeo, mat: haloMat });
  } else if (profile.armorPlates?.length || profile.armorCrystals?.length) {
    const geo = addGeo(buildArmorGeometry(profile, asset));
    const mat = addMat(
      createSkinnedPropMaterial({
        emissive: profile.armorDim ? 1.0 : 0.98,
        pulse: profile.armorDim ? 0.08 : 0,
        plates: !!profile.armorDim,
      })
    );
    extras.push({ kind: 'skinned', role: profile.armorDim ? 'plates' : 'static', geo, mat });
  }
  if (profile.rollBall) {
    const rb = profile.rollBall;
    const { shell, crystals } = buildRollBallGeometries(rb);
    addGeo(shell);
    addGeo(crystals);
    const shellMat = addMat(createBallShellMaterial());
    const crystalMat = addMat(createCrystalArmorMaterial({ skinned: false, reveal: true }));
    extras.push({
      kind: 'boneMesh',
      role: 'rollBallShell',
      bindPos: [0, rb.centerY, 0],
      geo: shell,
      mat: shellMat,
    });
    extras.push({
      kind: 'boneMesh',
      role: 'rollBallCrystals',
      bindPos: [0, rb.centerY, 0],
      geo: crystals,
      mat: crystalMat,
    });
  }
  if (profile.crystals?.length) {
    const geo = addGeo(buildGeometryForCrystals(profile.crystals, asset));
    const mat = addMat(createSkinnedPropMaterial({ emissive: 1.0, pulse: 0.12 }));
    extras.push({ kind: 'skinned', role: 'crystals', geo, mat });
  }
  if (profile.sonarRings?.length) {
    const geo = addGeo(buildSonarGeometry(profile, asset));
    const mat = addMat(createSkinnedPropMaterial({ emissive: 1.15, pulse: 0.18 }));
    extras.push({ kind: 'skinned', role: 'sonar', geo, mat });
  }
  if (profile.pendants?.length) {
    const geo = addGeo(buildPendantsGeometry(profile, asset));
    const mat = addMat(createSkinnedPropMaterial({ emissive: 1.2, pulse: 0.12 }));
    extras.push({ kind: 'skinned', role: 'pendants', geo, mat });
  }
  if (profile.glowCracks?.length) {
    const geo = addGeo(buildGlowCracksGeometry(profile, asset));
    const mat = addMat(
      profile.heatGlow
        ? createHeatSeamMaterial({ emissive: 1.25, pulse: 0.1 })
        : createSkinnedPropMaterial({ emissive: 1.05, pulse: 0.12 })
    );
    extras.push({ kind: 'skinned', role: 'glowCracks', geo, mat });
  }
  if (profile.heatSeams?.length) {
    const geo = addGeo(buildHeatSeamsGeometry(profile, asset));
    const mat = addMat(createHeatSeamMaterial({ emissive: 1.3, pulse: 0.1 }));
    extras.push({ kind: 'skinned', role: 'heatSeams', geo, mat });
  }

  const smearGeo = buildSmearGeometry();
  const smearMat = createSmearMaterial(profile.smearColor ?? 0xfff0c0);
  const smearScale = Math.min(1.55, Math.max(0.62, (profile.height / 1.5) * 0.88));

  const allGeos: THREE.BufferGeometry[] = [bodyGeo, faceGeo, ...extraGeos, smearGeo];
  const allMats: THREE.Material[] = [bodyMat, faceMat, smearMat, ...extraMats];
  const textures: THREE.Texture[] = [eyeTex];
  if (paperSkin) textures.push(paperSkin);
  for (const m of extraMats) {
    const map = (m as THREE.ShaderMaterial).uniforms?.uMap?.value as THREE.Texture | undefined;
    if (map) textures.push(map);
  }

  return {
    id,
    refCount: 1,
    bodyGeo,
    bodyMat,
    faceGeo,
    faceMat,
    eyeTex,
    extras,
    smearGeo,
    smearMat,
    bodyIndexCount: rawIndexCount,
    smearScale,
    dispose(): void {
      for (const g of allGeos) g.dispose();
      for (const m of allMats) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}

export function boneIndexRest(asset: CreatureAsset, name: string): { idx: number; rest: Vec3 } | null {
  const idx = asset.bones.findIndex((b) => b.name === name);
  if (idx < 0) return null;
  return { idx, rest: asset.bones[idx].rest };
}
