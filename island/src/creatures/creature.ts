import * as THREE from 'three';
import type { AnimName, CreatureId, CreatureView } from '../core/contracts.ts';
import type { CreatureAsset } from './format.ts';
import type { CreatureProfile } from './profiles.ts';
import { Animator } from './animator.ts';
import { hasArchiveBody } from './archivePoses.ts';
import { makeRenderState } from './material.ts';
import type { CreatureRenderState } from './material.ts';
import type { DetailedModel } from './detail.ts';
import { acquireResources, releaseResources } from './resources.ts';
import type { MoonthiefOptions, ReaderOptions } from './index.ts';
import type { ExtraDef, SpeciesResources } from './resources.ts';

export interface LoadedCreature {
  asset: CreatureAsset;
  geometry: THREE.BufferGeometry;
  profile: CreatureProfile;
  /** Set for the sculpted, painted versions. */
  detail?: DetailedModel;
}

export type CreatureSource = () => LoadedCreature;

export function buildGeometry(
  asset: CreatureAsset,
  decoded: ReturnType<typeof import('./format.ts').decodeMesh>
): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const v = asset.vertexCount;
  g.setAttribute('position', new THREE.BufferAttribute(decoded.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(decoded.normals, 3));
  const cols = new Float32Array(v * 3);
  for (let i = 0; i < v; i++) {
    cols[i * 3] = decoded.colors[i * 4] / 255;
    cols[i * 3 + 1] = decoded.colors[i * 4 + 1] / 255;
    cols[i * 3 + 2] = decoded.colors[i * 4 + 2] / 255;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const joints = new Uint16Array(v * 4);
  const weights = new Float32Array(v * 4);
  for (let i = 0; i < v * 4; i++) {
    joints[i] = decoded.joints[i];
    weights[i] = decoded.weights[i] / 255;
  }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  g.setIndex(new THREE.BufferAttribute(decoded.indices, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

function ss(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

interface ExtraInstance {
  role: string;
  mesh: THREE.Mesh | THREE.SkinnedMesh;
  baseScale: number;
  baseQuat: THREE.Quaternion;
  basePos: THREE.Vector3;
  def: ExtraDef;
}

interface GroundSamples {
  pos: Float32Array;
  joints: Uint16Array;
  weights: Float32Array;
  footCount: number;
  posePos: Float32Array;
  poseJoints: Uint16Array;
  poseWeights: Float32Array;
}

const groundSamples = new WeakMap<THREE.BufferGeometry, GroundSamples>();

/** The vertices that decide where a pose touches the ground: soles first, then a spread over the body. */
function groundSamplesOf(loaded: LoadedCreature): GroundSamples {
  const { geometry } = loaded.detail ?? loaded;
  let samples = groundSamples.get(geometry);
  if (!samples) {
    samples = pickGroundSamples(loaded);
    groundSamples.set(geometry, samples);
  }
  return samples;
}

function pickGroundSamples(loaded: LoadedCreature): GroundSamples {
  const { attributes } = (loaded.detail ?? loaded).geometry;
  const posAttr = attributes.position as THREE.BufferAttribute;
  const jAttr = attributes.skinIndex as THREE.BufferAttribute;
  const wAttr = attributes.skinWeight as THREE.BufferAttribute;
  const total = posAttr.count;
  const pawBoneSet = new Set<number>();
  for (let i = 0; i < loaded.asset.bones.length; i++) {
    if (loaded.asset.bones[i].name.endsWith('Paw')) pawBoneSet.add(i);
  }
  const pawVerts = new Map<number, number[]>();
  for (let i = 0; i < total; i++) {
    let strongest = 0,
      bestW = -1;
    for (let k = 0; k < 4; k++) {
      const w = wAttr.getComponent(i, k);
      if (w > bestW) {
        bestW = w;
        strongest = k;
      }
    }
    const ji = jAttr.getComponent(i, strongest);
    if (pawBoneSet.has(ji)) {
      let arr = pawVerts.get(ji);
      if (!arr) {
        arr = [];
        pawVerts.set(ji, arr);
      }
      arr.push(i);
    }
  }
  const pick: number[] = [];
  for (const arr of pawVerts.values()) {
    const byY = arr.slice().sort((a, b) => posAttr.getY(a) - posAttr.getY(b));
    for (let i = 0; i < Math.min(byY.length, 16); i++) pick.push(byY[i]);
    const byZ = arr.slice().sort((a, b) => posAttr.getZ(a) - posAttr.getZ(b));
    for (let i = 0; i < Math.min(byZ.length, 6); i++) pick.push(byZ[i]);
    for (let i = 0; i < Math.min(byZ.length, 6); i++) pick.push(byZ[byZ.length - 1 - i]);
    const byX = arr.slice().sort((a, b) => posAttr.getX(a) - posAttr.getX(b));
    for (let i = 0; i < Math.min(byX.length, 4); i++) pick.push(byX[i]);
    for (let i = 0; i < Math.min(byX.length, 4); i++) pick.push(byX[byX.length - 1 - i]);
  }
  const footCount = pick.length;
  const strideTarget = loaded.profile.height > 2 ? 1600 : 480;
  const step = Math.max(1, Math.floor(total / strideTarget));
  for (let i = 0; i < total; i += step) pick.push(i);
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  let iMinX = 0,
    iMaxX = 0,
    iMinY = 0,
    iMaxY = 0,
    iMinZ = 0,
    iMaxZ = 0;
  for (let i = 0; i < total; i++) {
    const x = posAttr.getX(i),
      y = posAttr.getY(i),
      z = posAttr.getZ(i);
    if (x < minX) {
      minX = x;
      iMinX = i;
    }
    if (x > maxX) {
      maxX = x;
      iMaxX = i;
    }
    if (y < minY) {
      minY = y;
      iMinY = i;
    }
    if (y > maxY) {
      maxY = y;
      iMaxY = i;
    }
    if (z < minZ) {
      minZ = z;
      iMinZ = i;
    }
    if (z > maxZ) {
      maxZ = z;
      iMaxZ = i;
    }
  }
  pick.push(iMinX, iMaxX, iMinY, iMaxY, iMinZ, iMaxZ);
  const n = pick.length;
  const sp = new Float32Array(n * 3);
  const sj = new Uint16Array(n * 4);
  const sw = new Float32Array(n * 4);
  for (let s = 0; s < n; s++) {
    const i = pick[s];
    sp[s * 3] = posAttr.getX(i);
    sp[s * 3 + 1] = posAttr.getY(i);
    sp[s * 3 + 2] = posAttr.getZ(i);
    for (let k = 0; k < 4; k++) {
      sj[s * 4 + k] = jAttr.getComponent(i, k);
      sw[s * 4 + k] = wAttr.getComponent(i, k);
    }
  }
  const poseStride = Math.max(1, Math.floor(total / 2200));
  const poseCount = Math.ceil(total / poseStride);
  const psp = new Float32Array(poseCount * 3);
  const psj = new Uint16Array(poseCount * 4);
  const psw = new Float32Array(poseCount * 4);
  let pi = 0;
  for (let i = 0; i < total; i += poseStride) {
    psp[pi * 3] = posAttr.getX(i);
    psp[pi * 3 + 1] = posAttr.getY(i);
    psp[pi * 3 + 2] = posAttr.getZ(i);
    for (let k = 0; k < 4; k++) {
      psj[pi * 4 + k] = jAttr.getComponent(i, k);
      psw[pi * 4 + k] = wAttr.getComponent(i, k);
    }
    pi++;
  }
  return {
    pos: sp,
    joints: sj,
    weights: sw,
    footCount,
    posePos: psp,
    poseJoints: psj,
    poseWeights: psw,
  };
}

const viewport = { w: 1, h: 1 };
let viewportWatched = false;

function measureViewport(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  viewport.w = Math.max(1, window.innerWidth * dpr);
  viewport.h = Math.max(1, window.innerHeight * dpr);
}

function watchViewport(): void {
  if (viewportWatched) return;
  viewportWatched = true;
  measureViewport();
  window.addEventListener('resize', measureViewport);
}

export class CreatureViewImpl implements CreatureView {
  readonly id: CreatureId;
  readonly root: THREE.Group;
  readonly height: number;
  readonly radius: number;
  private readonly rigRoot: THREE.Group;
  private readonly skeleton: THREE.Skeleton;
  private readonly bones: THREE.Bone[];
  private readonly boneMap: Map<string, number>;
  private readonly animator: Animator;
  private readonly res: SpeciesResources;
  private readonly state: CreatureRenderState = makeRenderState();
  private readonly bodyMesh: THREE.SkinnedMesh;
  private readonly faceMesh: THREE.SkinnedMesh;
  private readonly extras: ExtraInstance[] = [];
  private readonly muzzleAnchor: THREE.Object3D;
  private readonly asset: CreatureAsset;
  private readonly profile: CreatureProfile;
  private moonMesh: THREE.Object3D | null = null;
  private bookMesh: THREE.Object3D | null = null;
  private readonly smearClawL: THREE.Mesh;
  private readonly smearClawR: THREE.Mesh;
  private readonly smearBite: THREE.Mesh;

  private time = 0;
  private blinkTimer = 2 + Math.random() * 3;
  private blinkPhase = -1;
  private blinkDuration = 0.15;
  private doubleBlink = false;
  private flashTime = 0;
  private flashTotal = 0;
  private blight = 0;
  private dissolve = 0;
  private queenStillness = 0.7;
  private disposed = false;
  private readonly detailed: boolean;

  constructor(id: CreatureId, loaded: LoadedCreature) {
    this.id = id;
    this.asset = loaded.asset;
    this.detailed = !!loaded.detail && !loaded.detail.light;
    this.profile = loaded.profile;
    this.height = loaded.asset.height;
    this.radius = loaded.asset.radius;
    this.root = new THREE.Group();
    this.root.name = `creature:${id}`;
    this.rigRoot = new THREE.Group();
    this.root.add(this.rigRoot);

    // Skeleton
    const bones: THREE.Bone[] = [];
    const boneMap = new Map<string, number>();
    for (let i = 0; i < this.asset.bones.length; i++) {
      const bd = this.asset.bones[i];
      const bone = new THREE.Bone();
      bone.name = bd.name;
      const parentRest = bd.parent >= 0 ? this.asset.bones[bd.parent].rest : [0, 0, 0];
      bone.position.set(bd.rest[0] - parentRest[0], bd.rest[1] - parentRest[1], bd.rest[2] - parentRest[2]);
      bones.push(bone);
      boneMap.set(bd.name, i);
    }
    for (let i = 0; i < this.asset.bones.length; i++) {
      const parent = this.asset.bones[i].parent;
      if (parent >= 0) bones[parent].add(bones[i]);
    }
    this.bones = bones;
    this.boneMap = boneMap;
    this.rigRoot.add(bones[0]);
    const inverses: THREE.Matrix4[] = [];
    for (const bd of this.asset.bones) {
      inverses.push(new THREE.Matrix4().makeTranslation(-bd.rest[0], -bd.rest[1], -bd.rest[2]));
    }
    this.skeleton = new THREE.Skeleton(bones, inverses);
    this.skeleton.boneInverses = inverses;

    this.res = acquireResources(id, loaded);

    // Combined body + outline mesh (single skinned draw)
    const body = new THREE.SkinnedMesh(this.res.bodyGeo, this.res.bodyMat);
    body.castShadow = true;
    body.receiveShadow = false;
    body.frustumCulled = false;
    body.onBeforeShadow = () => {
      // shadow pass only casts the body shell, not the outline hull duplicate
      this.res.bodyGeo.setDrawRange(0, this.res.bodyIndexCount);
    };
    body.onAfterShadow = () => {
      this.res.bodyGeo.setDrawRange(0, this.res.bodyIndexCount * 2);
    };
    body.bind(this.skeleton, new THREE.Matrix4());
    body.userData.creatureState = this.state;
    this.rigRoot.add(body);
    this.bodyMesh = body;

    this.animator = new Animator(this.profile.style, this.height, bones, boneMap);
    const ground = groundSamplesOf(loaded);
    this.animator.setGroundSamples(ground.pos, ground.joints, ground.weights, ground.footCount);
    this.animator.setPoseGroundSamples(ground.posePos, ground.poseJoints, ground.poseWeights);

    const headIdx = boneMap.get('head')!;
    const headRest = this.asset.bones[headIdx].rest;
    this.muzzleAnchor = new THREE.Object3D();
    this.muzzleAnchor.position.set(
      this.asset.muzzle[0] - headRest[0],
      this.asset.muzzle[1] - headRest[1],
      this.asset.muzzle[2] - headRest[2]
    );
    bones[headIdx].add(this.muzzleAnchor);

    // Eyes + face features + mouth interior: one skinned face mesh (head + jaw bones)
    this.faceMesh = new THREE.SkinnedMesh(this.res.faceGeo, this.res.faceMat);
    this.faceMesh.frustumCulled = false;
    this.faceMesh.castShadow = false;
    this.faceMesh.renderOrder = 1;
    this.faceMesh.bind(this.skeleton, new THREE.Matrix4());
    this.faceMesh.userData.creatureState = this.state;
    this.rigRoot.add(this.faceMesh);

    // Extras
    for (const def of this.res.extras) {
      if (def.kind === 'boneMesh') {
        const mesh = new THREE.Mesh(def.geo, def.mat as THREE.Material);
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.userData.creatureState = this.state;
        const bIdx = def.bone !== undefined ? this.boneMap.get(def.bone) : undefined;
        const basePos = new THREE.Vector3();
        if (bIdx !== undefined) {
          this.bones[bIdx].add(mesh);
          if (def.role === 'static') {
            basePos.set(def.bindPos![0], def.bindPos![1], def.bindPos![2]);
          } else {
            const rest = this.asset.bones[bIdx].rest;
            basePos.set(def.bindPos![0] - rest[0], def.bindPos![1] - rest[1], def.bindPos![2] - rest[2]);
          }
        } else {
          this.rigRoot.add(mesh);
          basePos.set(def.bindPos![0], def.bindPos![1], def.bindPos![2]);
        }
        mesh.position.copy(basePos);
        const baseQuat = new THREE.Quaternion();
        if (def.bindQuat) baseQuat.set(def.bindQuat[0], def.bindQuat[1], def.bindQuat[2], def.bindQuat[3]).normalize();
        mesh.quaternion.copy(baseQuat);
        const baseScale = typeof def.baseScale === 'number' ? def.baseScale : 1;
        mesh.scale.setScalar(baseScale);
        if (def.role === 'moon') this.moonMesh = mesh;
        if (def.role === 'bookGlow') this.bookMesh = mesh;
        this.extras.push({ role: def.role, mesh, baseScale, baseQuat, basePos, def });
      } else {
        const mesh = new THREE.SkinnedMesh(def.geo, def.mat as THREE.Material);
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.bind(this.skeleton, new THREE.Matrix4());
        mesh.userData.creatureState = this.state;
        if (def.role === 'thorns') mesh.visible = false;
        this.rigRoot.add(mesh);
        this.extras.push({
          role: def.role,
          mesh,
          baseScale: 1,
          baseQuat: new THREE.Quaternion(),
          basePos: new THREE.Vector3(),
          def,
        });
      }
    }

    // Attack smears (claw + bite), hidden unless attacking
    const mkSmear = (): THREE.Mesh => {
      const m = new THREE.Mesh(this.res.smearGeo, this.res.smearMat);
      m.frustumCulled = false;
      m.castShadow = false;
      m.renderOrder = 3;
      m.visible = false;
      m.userData.creatureState = this.state;
      return m;
    };
    this.smearClawL = mkSmear();
    this.smearClawR = mkSmear();
    this.smearBite = mkSmear();
    const foreL = this.bones[boneMap.get('foreLPaw') ?? headIdx];
    const foreR = this.bones[boneMap.get('foreRPaw') ?? headIdx];
    foreL.add(this.smearClawL);
    foreR.add(this.smearClawR);
    const smearOff = 0.07 * this.res.smearScale;
    this.smearClawL.position.set(0, -0.02, smearOff);
    this.smearClawR.position.set(0, -0.02, smearOff);
    this.smearClawL.scale.setScalar(this.res.smearScale * 0.8);
    this.smearClawR.scale.setScalar(this.res.smearScale * 0.8);
    this.smearBite.position.set(
      this.asset.muzzle[0] - headRest[0],
      this.asset.muzzle[1] - headRest[1] - 0.01,
      this.asset.muzzle[2] - headRest[2] + 0.02
    );
    this.smearBite.scale.setScalar(this.res.smearScale * 0.72);
    bones[headIdx].add(this.smearBite);

    if (this.id === 'frostQueen') {
      this.state.queenCrown = 3;
      this.state.queenEyes = 0;
      this.state.queenFreed = 0;
      this.state.queenCrown = 3;
      this.animator.setStillness(this.queenStillness);
    }
    watchViewport();
    this.updateViewport();
  }

  muzzle(out: THREE.Vector3): THREE.Vector3 {
    this.muzzleAnchor.updateWorldMatrix(true, false);
    this.muzzleAnchor.getWorldPosition(out);
    return out;
  }

  setLocomotion(speed01: number, turn: number): void {
    this.animator.setLocomotion(speed01, turn);
  }

  setLook(yaw: number, pitch: number, weight: number): void {
    this.animator.setLook(yaw, pitch, weight);
  }

  play(anim: AnimName, durationSec: number): void {
    this.animator.play(anim, durationSec);
  }

  stopAnim(): void {
    this.animator.stopAnim();
  }

  flash(color: number, seconds: number): void {
    this.flashTotal = Math.max(0.001, seconds);
    this.flashTime = this.flashTotal;
    this.state.flashColor.setHex(color);
    this.state.flash = 1;
  }

  setBlight(amount: number): void {
    this.blight = Math.min(1, Math.max(0, amount));
    this.state.blight = this.blight;
    this.animator.setBlight(this.blight);
  }

  setDissolve(amount: number): void {
    this.dissolve = Math.min(1, Math.max(0, amount));
    this.state.dissolve = this.dissolve;
    this.root.visible = this.dissolve < 0.999;
  }

  setOutline(color: number | null): void {
    this.state.outlineColor.setHex(color === null ? 0x1e1b4b : color);
  }

  setGloom(amount: number): void {
    this.state.gloom = Math.min(1, Math.max(0, amount));
  }

  setPlates(lit01: number): void {
    this.state.plates = Math.min(1, Math.max(0, lit01));
  }

  setFurnace(heat01: number, door01: number): void {
    this.state.heat = Math.min(1, Math.max(0, heat01));
    this.state.door = Math.min(1, Math.max(0, door01));
  }

  setQueen(opts: { crown?: number; eyes01?: number; stillness01?: number }): void {
    if (this.id !== 'frostQueen') return;
    if (opts.crown !== undefined) this.state.queenCrown = Math.min(3, Math.max(0, opts.crown));
    if (opts.eyes01 !== undefined) {
      const e = Math.min(1, Math.max(0, opts.eyes01));
      this.state.queenEyes = e;
      this.state.queenFreed = e;
    }
    if (opts.stillness01 !== undefined) {
      const still = Math.min(1, Math.max(0, opts.stillness01));
      this.queenStillness = still;
    }
    this.animator.setStillness(this.queenStillness);
  }

  setMoonthief(opts: MoonthiefOptions): void {
    if (this.id !== 'moonthief') return;
    const c01 = (v: number): number => Math.min(1, Math.max(0, v));
    if (opts.moon01 !== undefined) this.state.moon = c01(opts.moon01);
    if (opts.gaze01 !== undefined) this.state.gaze = c01(opts.gaze01);
    if (opts.flowers01 !== undefined) this.state.flowers = c01(opts.flowers01);
    if (opts.double01 !== undefined) this.state.double = c01(opts.double01);
    this.animator.setGaze(this.state.gaze);
  }

  /** World position of the stolen moon, which keeps its place even while it is gone. */
  moonAnchor(out: THREE.Vector3): THREE.Vector3 {
    const moon = this.moonMesh;
    if (!moon) return this.root.getWorldPosition(out);
    moon.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(moon.matrixWorld);
  }

  /** Everything lives in the shared render state, which effects may also write to directly. */
  setReader(opts: ReaderOptions): void {
    if (this.id !== 'reader') return;
    const c01 = (v: number): number => Math.min(1, Math.max(0, v));
    if (opts.eyes01 !== undefined) this.state.readerEyes = c01(opts.eyes01);
    if (opts.book01 !== undefined) this.state.readerBook = c01(opts.book01);
    if (opts.ink01 !== undefined) this.state.readerInk = c01(opts.ink01);
    if (opts.words !== undefined) this.state.readerWords = Math.min(4, Math.max(0, opts.words));
  }

  /** World position a little above the open pages. */
  bookAnchor(out: THREE.Vector3): THREE.Vector3 {
    const book = this.bookMesh;
    if (!book) return this.root.getWorldPosition(out);
    book.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(book.matrixWorld);
  }

  private updateViewport(): void {
    this.state.viewW = viewport.w;
    this.state.viewH = viewport.h;
  }

  private updateSmears(): void {
    const anim = this.animator.actionName;
    const u = this.animator.actionU;
    let clawSide = 0;
    let bite = 0;
    let claw = 0;
    let clawTwist = 0;
    const { style } = this.profile;
    const spits = style === 'drake';
    if (anim === 'attack1') {
      clawSide = 1;
      claw = ss(0.28, 0.38, u) * (1 - ss(0.46, 0.62, u));
      clawTwist = Math.min(1, Math.max(0, (u - 0.29) / 0.18));
    } else if (anim === 'attack2') {
      clawSide = -1;
      claw = ss(0.28, 0.38, u) * (1 - ss(0.46, 0.62, u));
      clawTwist = Math.min(1, Math.max(0, (u - 0.29) / 0.18));
    } else if (anim === 'attack3') {
      bite = ss(0.28, 0.37, u) * (1 - ss(0.46, 0.64, u));
    }
    if (style === 'wolf') {
      bite = Math.max(bite, claw);
      claw = 0;
    } else if (style === 'moth' || hasArchiveBody(style)) {
      bite = 0;
      claw = 0;
    } else if (style === 'lord') {
      bite = 0;
    }
    const sc = this.res.smearScale;
    this.smearClawL.visible = !spits && clawSide === -1 && claw > 0.01;
    this.smearClawR.visible = !spits && clawSide === 1 && claw > 0.01;
    this.smearBite.visible = bite > 0.01;
    if (claw > 0.01 && clawSide !== 0) {
      const m = clawSide === 1 ? this.smearClawR : this.smearClawL;
      const grow = 0.55 + 0.6 * clawTwist;
      m.scale.set(sc * 0.58 * grow * 1.25, sc * 0.58 * grow, sc * 0.58 * grow);
      m.rotation.z = -0.7 + 1.5 * clawTwist * clawSide;
      m.rotation.x = 0.35;
    }
    if (bite > 0.01) {
      const grow = 0.7 + 0.45 * ss(0.28, 0.4, u);
      this.smearBite.scale.set(sc * 0.4 * grow, sc * 0.4 * grow, sc * 0.4 * grow);
      this.smearBite.rotation.z = -0.25;
    }
    this.state.smear = Math.max(claw, bite) * 0.85;
  }

  update(dt: number): void {
    if (this.disposed) return;
    dt = Math.min(Math.max(dt, 0), 0.1);
    this.time += dt;
    this.state.time = this.time;
    if (this.id === 'frostQueen') {
      this.animator.setStillness(Math.min(this.queenStillness, 1 - this.state.queenFreed));
    }
    if (this.id === 'moonthief') this.animator.setGaze(this.state.gaze);
    if (this.id === 'reader') this.animator.setReading(this.state.readerEyes, this.state.readerBook);
    this.animator.update(dt, this.rigRoot);
    if (this.id === 'reader') this.state.readerShut = this.animator.bookShut;
    this.state.roll = this.id === 'caveWarden' ? this.animator.rollBlend : 0;
    this.state.shimmer = this.animator.crystalShimmer;
    this.state.queenShine = this.animator.queenShine;
    this.state.crossEye = this.animator.crossEye;
    this.bodyMesh.visible = this.state.roll < 0.999;
    this.bodyMesh.castShadow = this.state.roll < 0.5;
    this.faceMesh.visible = this.state.roll < 0.999;

    // blink
    if (this.blinkPhase >= 0) {
      this.blinkPhase += dt;
      if (this.blinkPhase >= this.blinkDuration) {
        this.blinkPhase = -1;
        if (this.doubleBlink) {
          this.doubleBlink = false;
          this.blinkTimer = 0.1;
        } else {
          this.blinkTimer = 2 + Math.random() * 3;
        }
      }
    } else {
      this.blinkTimer -= dt;
      if (this.blinkTimer <= 0) {
        this.blinkPhase = 0;
        this.blinkDuration = 0.15;
        this.doubleBlink = Math.random() < 0.18;
      }
    }
    let eyeClose = this.animator.eyeOpen;
    if (this.id === 'frostQueen') eyeClose *= this.state.queenEyes;
    if (this.id === 'moonthief') eyeClose *= 1 - 0.42 * this.blight * (1 - this.state.gaze * 0.6);
    if (this.blinkPhase >= 0) {
      const b = this.blinkPhase / this.blinkDuration;
      const closed = Math.sin(Math.PI * Math.min(1, b));
      eyeClose *= 1 - 0.92 * closed;
    }
    this.state.eyeOpen = Math.max(0.04, eyeClose);

    // flash decay
    if (this.flashTime > 0) {
      this.flashTime = Math.max(0, this.flashTime - dt);
      const k = this.flashTime / this.flashTotal;
      this.state.flash = k * k;
    } else if (this.state.flash !== 0) {
      this.state.flash = 0;
    }

    this.updateViewport();

    // extras
    for (let i = 0; i < this.extras.length; i++) {
      const ex = this.extras[i];
      if (ex.role === 'flame' || ex.role === 'crownFlame') {
        const pulse = 1 + 0.04 * Math.sin(this.time * (ex.role === 'flame' ? 9.5 : 11.2));
        ex.mesh.scale.setScalar(ex.baseScale * pulse);
      } else if (ex.role === 'furnaceDoor') {
        ex.mesh.quaternion.copy(ex.baseQuat);
        ex.mesh.rotateY(-this.state.door * 1.75);
      } else if (ex.role === 'crescentCore') {
        ex.mesh.quaternion.copy(ex.baseQuat);
        ex.mesh.rotateZ(0.1 * Math.sin(this.time * 2.2));
        const pulse = 1 + 0.035 * Math.sin(this.time * 3.1);
        ex.mesh.scale.setScalar(ex.baseScale * pulse);
      } else if (ex.role === 'crescentHalo') {
        ex.mesh.quaternion.copy(ex.baseQuat);
        ex.mesh.rotateZ(0.1 * Math.sin(this.time * 2.2));
        const pulse = 1 + 0.04 * Math.sin(this.time * 3.1 + 0.4);
        ex.mesh.scale.setScalar(ex.baseScale * pulse);
      } else if (ex.role === 'thorns') {
        ex.mesh.visible = this.blight > 0.06;
      } else if (ex.role === 'rollBallShell' || ex.role === 'rollBallCrystals') {
        const show = this.state.roll > 0.002;
        ex.mesh.visible = show;
        ex.mesh.castShadow = ex.role === 'rollBallShell' && this.state.roll > 0.5;
      } else if (ex.role === 'crystalArmor') {
        ex.mesh.visible = this.state.roll < 0.999;
      } else if (ex.role === 'crystalHalo') {
        ex.mesh.visible = this.state.roll < 0.999 && this.state.plates > 0.02;
      } else if (ex.role === 'queenCrown0' || ex.role === 'queenCrown1' || ex.role === 'queenCrown2') {
        const g = ex.role === 'queenCrown0' ? 0 : ex.role === 'queenCrown1' ? 1 : 2;
        const crown = this.state.queenCrown;
        ex.mesh.visible = crown >= g + 0.55;
        const mat = ex.mesh.material as THREE.ShaderMaterial;
        if (mat.uniforms?.uCrack) mat.uniforms.uCrack.value = Math.min(1, Math.max(0, 0.62 * (3 - crown)));
      } else if (ex.role === 'queenStump0' || ex.role === 'queenStump1' || ex.role === 'queenStump2') {
        const g = ex.role === 'queenStump0' ? 0 : ex.role === 'queenStump1' ? 1 : 2;
        ex.mesh.visible = this.state.queenCrown < g + 0.55;
      } else if (ex.role === 'glow') {
        ex.mesh.scale.setScalar(ex.baseScale * (1 + 0.08 * Math.sin(this.time * 2.6)));
      } else if (ex.role === 'moon') {
        const shine = this.state.moon * (1 - this.state.double);
        ex.mesh.visible = shine > 0.01;
        ex.mesh.scale.setScalar(Math.max(0.001, ex.baseScale * ss(0, 1, shine)));
        ex.mesh.position.y = ex.basePos.y + 0.035 * Math.sin(this.time * 1.3);
      } else if (ex.role === 'moonHalo') {
        const shine = this.state.moon * (1 - this.state.double);
        ex.mesh.visible = shine > 0.01;
        ex.mesh.scale.setScalar(Math.max(0.001, ex.baseScale * shine * (1 + 0.12 * this.state.gaze)));
        ex.mesh.position.y = ex.basePos.y + 0.035 * Math.sin(this.time * 1.3);
      } else if (ex.role === 'bookGlow') {
        const lit =
          (1 - this.state.readerShut) * (0.6 - 0.05 * this.state.readerWords) * (1 - 0.4 * this.state.readerInk);
        ex.mesh.visible = lit > 0.02;
        ex.mesh.scale.setScalar(Math.max(0.001, ex.baseScale * lit * (1 + 0.05 * Math.sin(this.time * 1.9))));
      } else if (ex.role === 'queenScar') {
        ex.mesh.visible = this.state.queenCrown < 0.55;
      }
    }

    this.updateSmears();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.root.parent) this.root.parent.remove(this.root);
    this.root.clear();
    this.skeleton.dispose();
    releaseResources(this.id, this.detailed);
  }
}
