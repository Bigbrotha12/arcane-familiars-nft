import * as THREE from 'three';
import type { AnimName } from '../core/contracts.ts';
import type { CreatureStyle } from './profiles.ts';
import { PAGE_THICKNESS } from './archiveShape.ts';
import { archiveAction, archiveBase, archiveRest, hasArchiveBody } from './archivePoses.ts';
import { forestAction, forestBase, forestGait, forestRest, hasForestBody } from './forestPoses.ts';
import { WARDEN_BALL_CENTER_Y } from './wardenShape.ts';

const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
const clamp01 = (x: number): number => clamp(x, 0, 1);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
function ss(a: number, b: number, x: number): number {
  if (a === b) return x >= b ? 1 : 0;
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
/** 0 -> 1 from a to peak, 1 -> 0 from peak to b. */
function bump(u: number, a: number, peak: number, b: number): number {
  if (u <= a || u >= b) return 0;
  if (u <= peak) return ss(a, peak, u);
  return 1 - ss(peak, b, u);
}

/** Anticipation -> strike with overshoot at 40% -> follow-through -> recover. */
function swipeCurve(u: number): number {
  if (u < 0.3) return -0.38 * ss(0, 0.3, u);
  if (u < 0.4) return lerp(-0.38, 1.16, ss(0.3, 0.4, u));
  if (u < 0.56) return lerp(1.16, 1.0, ss(0.4, 0.56, u));
  return 1.0 * (1 - ss(0.56, 1.0, u));
}

interface ActionState {
  name: AnimName;
  time: number;
  duration: number;
}

export interface AnimatorBones {
  names: string[];
  boneIndices: Map<string, number>;
}

const SLEEP_HIPS = 0.15;
/** An upright body has further to go to lie down. */
const SLEEP_HIPS_DRAKE = 0.8;
const SLEEP_TAIL_TURN = [0.9, 1.5, 2.1, 2.6, 2.9];
const QUEEN_GOWN = ['gownF', 'gownB', 'gownL', 'gownR', 'gownFL', 'gownFR', 'gownBL', 'gownBR'] as const;
const QUEEN_GOWN_X = [0, 0, 1, -1, 1, -1, 1, -1] as const;
const HAIR_SIDES = ['L', 'R'] as const;
const HAIR_SIGNS = [1, -1] as const;

export class Animator {
  private readonly style: CreatureStyle;
  readonly height: number;
  private readonly sleepHips: number;
  private readonly bones: THREE.Bone[];
  private readonly idx: Map<string, number>;
  private readonly nb: number;
  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly pz: Float32Array;
  private readonly startQ: THREE.Quaternion[];
  private readonly sx: Float32Array;
  private readonly sy: Float32Array;
  private readonly sz: Float32Array;
  private readonly startSX: Float32Array;
  private readonly startSY: Float32Array;
  private readonly startSZ: Float32Array;
  private readonly targetQ: THREE.Quaternion;
  private readonly euler: THREE.Euler;
  private blendT = 1;
  private blendDur = 0.08;
  private blending = false;
  private poseBlend = false;
  private waking = false;
  private lookYaw = 0;
  private lookPitch = 0;
  private targetLookYaw = 0;
  private targetLookPitch = 0;

  rigPos = new THREE.Vector3();
  rigEuler = new THREE.Vector3();
  rigScale = new THREE.Vector3(1, 1, 1);
  private rigQuat = new THREE.Quaternion();
  private startPos = new THREE.Vector3();
  private startScale = new THREE.Vector3(1, 1, 1);
  private startRigQuat = new THREE.Quaternion();
  private lastRigPos = new THREE.Vector3();
  private lastRigQuat = new THREE.Quaternion();
  private lastRigScale = new THREE.Vector3(1, 1, 1);

  time = 0;
  speed = 0;
  private targetSpeed = 0;
  turn = 0;
  private targetTurn = 0;
  gaitPhase = 0;
  wingPhase = 0;
  private hopPhase = 0;

  private action: ActionState | null = null;
  actionName: AnimName | null = null;
  actionU = 0;
  actionTime = 0;
  actionDuration = 0;
  blight = 0;
  /** The Moonthief's Gaze, 0..1. */
  gaze = 0;
  /** The Reader's open eyes and closed book, 0..1. */
  awake = 0;
  shut = 0;
  /** The Reader's book is the one bone that also moves. */
  private readonly bookIdx: number;
  private readonly bookRest = new THREE.Vector3();
  private readonly bookShift = new THREE.Vector3();
  private readonly bookFrom = new THREE.Vector3();
  /** How far the covers stand apart at the spine, for the thickness of the pages. */
  bookSpread = 0;
  private spreadFrom = 0;
  private spreadNow = 0;
  plantMode: 'soles' | 'mesh' | 'none' = 'soles';
  plantLift = 0;
  private soleBones: { bone: number; localY: number }[] = [];
  private quadLegH = 0.45;
  private bipedLegH = 0.9;
  private restWorld: number[][] = [];
  private samplePos: Float32Array<ArrayBufferLike> = new Float32Array(0);
  private sampleJoints: Uint16Array<ArrayBufferLike> = new Uint16Array(0);
  private sampleWeights: Float32Array<ArrayBufferLike> = new Float32Array(0);
  private sampleCount = 0;
  private sampleFootCount = 0;
  private poseSamplePos: Float32Array<ArrayBufferLike> = new Float32Array(0);
  private poseSampleJoints: Uint16Array<ArrayBufferLike> = new Uint16Array(0);
  private poseSampleWeights: Float32Array<ArrayBufferLike> = new Float32Array(0);
  private poseSampleCount = 0;
  plantPose = false;
  private readonly sleepTail: THREE.Euler[] = [];

  // springs
  tailBones: number[] = [];
  private tailX: number[] = [];
  private tailY: number[] = [];
  private tailVX: number[] = [];
  private tailVY: number[] = [];
  private tailWave: number[] = [];
  private tailWaveY: number[] = [];
  private earIdx: [number, number][] = [];
  private wingIdx: [number, number][] = [];
  private earX: number[] = [];
  private earZ: number[] = [];
  private earVX: number[] = [];
  private earVZ: number[] = [];
  private earTwitchT = [1.2, 2.7];
  private prevRigY = 0;
  private velY = 0;
  private rngState = 12345;

  /** 0..1 tuck/cross-fade saved for the Warden's roll ball and Driftshell's spin. */
  rollBlend = 0;
  /** Crystal shimmer envelope during the Warden's happy animation. */
  crystalShimmer = 0;
  /** Queen of Frostpeak star brightness during casts, 0..1. */
  queenShine = 0;
  /** Hushowl dazed crossed eyes 0..1. */
  crossEye = 0;
  private stillness = 0.7;

  // scratch
  private readonly tmpV = new THREE.Vector3();
  eyeOpen = 1;

  constructor(style: CreatureStyle, height: number, bones: THREE.Bone[], boneIndices: Map<string, number>) {
    this.style = style;
    this.sleepHips = style === 'drake' ? SLEEP_HIPS_DRAKE : SLEEP_HIPS;
    this.height = height;
    this.bones = bones;
    this.idx = boneIndices;
    this.nb = bones.length;
    this.px = new Float32Array(this.nb);
    this.py = new Float32Array(this.nb);
    this.pz = new Float32Array(this.nb);
    this.startQ = bones.map(() => new THREE.Quaternion());
    this.sx = new Float32Array(this.nb).fill(1);
    this.sy = new Float32Array(this.nb).fill(1);
    this.sz = new Float32Array(this.nb).fill(1);
    this.startSX = new Float32Array(this.nb).fill(1);
    this.startSY = new Float32Array(this.nb).fill(1);
    this.startSZ = new Float32Array(this.nb).fill(1);
    this.targetQ = new THREE.Quaternion();
    this.euler = new THREE.Euler();
    for (let i = 0; i < bones.length; i++) {
      const name = bones[i].name;
      if (/^tail\d+$/.test(name)) {
        const n = parseInt(name.slice(4), 10);
        if (this.tailBones.length < n || this.tailBones[n - 1] === undefined) {
          this.tailBones[n - 1] = i;
        }
      }
    }
    this.tailBones = this.tailBones.filter((v) => v !== undefined);
    const nt = this.tailBones.length;
    this.tailX = new Array(nt).fill(0);
    this.tailY = new Array(nt).fill(0);
    this.tailVX = new Array(nt).fill(0);
    this.tailVY = new Array(nt).fill(0);
    this.tailWave = new Array(nt).fill(0);
    this.tailWaveY = new Array(nt).fill(0);
    for (const side of ['L', 'R']) {
      const a = this.idx.get(`ear${side}1`);
      const b = this.idx.get(`ear${side}2`);
      if (a !== undefined && b !== undefined) {
        this.earIdx.push([a, b]);
        this.earX.push(0, 0);
        this.earZ.push(0, 0);
        this.earVX.push(0, 0);
        this.earVZ.push(0, 0);
      }
    }
    for (const side of ['L', 'R']) {
      const a = this.idx.get(`wing${side}1`);
      const b = this.idx.get(`wing${side}2`);
      if (a !== undefined && b !== undefined) this.wingIdx.push([a, b]);
    }
    for (const leg of ['foreL', 'foreR', 'hindL', 'hindR']) {
      if (style === 'drake' && leg.startsWith('fore')) continue;
      const pi = this.idx.get(`${leg}Paw`);
      if (pi === undefined) continue;
      let cur: THREE.Bone | null = bones[pi];
      let restWorldY = 0;
      while (cur) {
        restWorldY += cur.position.y;
        cur = cur.parent as THREE.Bone | null;
      }
      this.soleBones.push({ bone: pi, localY: -restWorldY - 0.004 });
    }
    for (let i = 0; i < bones.length; i++) {
      const chain: THREE.Bone[] = [];
      let cur: THREE.Bone | null = bones[i];
      while (cur) {
        chain.push(cur);
        cur = cur.parent as THREE.Bone | null;
      }
      let x = 0,
        y = 0,
        z = 0;
      for (let j = chain.length - 1; j >= 0; j--) {
        x += chain[j].position.x;
        y += chain[j].position.y;
        z += chain[j].position.z;
      }
      this.restWorld.push([x, y, z]);
    }
    this.solveSleepTail();
    if (style === 'crane')
      for (const name of ['boat', 'sheet']) {
        const i = this.idx.get(name);
        if (i !== undefined) bones[i].scale.setScalar(0.0005);
      }
    this.bookIdx = this.idx.get('book') ?? -1;
    if (this.bookIdx >= 0) this.bookRest.copy(bones[this.bookIdx].position);
    const foreIdx = this.idx.get('foreLUpper');
    const hindIdx = this.idx.get('hindLUpper');
    const fy = foreIdx !== undefined ? this.restWorld[foreIdx][1] : 0.45;
    const hy = hindIdx !== undefined ? this.restWorld[hindIdx][1] : 0.45;
    this.quadLegH = (fy + hy) * 0.5;
    this.bipedLegH = hindIdx !== undefined ? this.restWorld[hindIdx][1] : 0.9;
  }

  setGroundSamples(
    pos: Float32Array<ArrayBufferLike>,
    joints: Uint16Array<ArrayBufferLike>,
    weights: Float32Array<ArrayBufferLike>,
    footCount: number
  ): void {
    this.samplePos = pos;
    this.sampleJoints = joints;
    this.sampleWeights = weights;
    this.sampleCount = Math.floor(pos.length / 3);
    this.sampleFootCount = footCount;
  }

  setPoseGroundSamples(
    pos: Float32Array<ArrayBufferLike>,
    joints: Uint16Array<ArrayBufferLike>,
    weights: Float32Array<ArrayBufferLike>
  ): void {
    this.poseSamplePos = pos;
    this.poseSampleJoints = joints;
    this.poseSampleWeights = weights;
    this.poseSampleCount = Math.floor(pos.length / 3);
  }

  private rand(): number {
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  setLocomotion(speed01: number, turn: number): void {
    this.targetSpeed = clamp01(speed01);
    this.targetTurn = clamp(turn, -3, 3);
  }

  setBlight(amount: number): void {
    this.blight = clamp01(amount);
  }

  setStillness(amount: number): void {
    this.stillness = clamp01(amount);
  }

  setGaze(amount: number): void {
    this.gaze = clamp01(amount);
  }

  setReading(awake: number, shut: number): void {
    this.awake = clamp01(awake);
    this.shut = clamp01(shut);
  }

  setLook(yaw: number, pitch: number, weight: number): void {
    const w = clamp01(weight);
    this.targetLookYaw = clamp(yaw, -0.9, 0.9) * w;
    this.targetLookPitch = clamp(pitch, -0.5, 0.5) * w;
  }

  play(name: AnimName, durationSec: number): void {
    const prev = this.action ? this.action.name : null;
    this.action = { name, time: 0, duration: Math.max(0.05, durationSec) };
    this.captureBlend();
    this.waking = prev === 'sleep' && name !== 'sleep';
    if (name === 'sleep') this.blendDur = 0.9;
    else if (name === 'sit') this.blendDur = 0.55;
    else if (prev === 'sleep' || prev === 'sit') this.blendDur = 0.5;
    else if (prev === 'charge' && this.style === 'lord') this.blendDur = 0.4;
    else this.blendDur = 0.08;
    this.poseBlend = this.blendDur > 0.08;
  }

  stopAnim(): void {
    if (this.action) {
      const prev = this.action.name;
      this.action = null;
      this.captureBlend();
      this.waking = prev === 'sleep';
      this.blendDur =
        prev === 'sleep' || prev === 'sit' ? 0.5 : prev === 'charge' && this.style === 'lord' ? 0.4 : 0.08;
      this.poseBlend = this.blendDur > 0.08;
    }
  }

  get currentAnim(): AnimName | null {
    return this.action ? this.action.name : null;
  }

  private captureBlend(): void {
    for (let i = 0; i < this.nb; i++) {
      this.startQ[i].copy(this.bones[i].quaternion);
      this.startSX[i] = this.bones[i].scale.x;
      this.startSY[i] = this.bones[i].scale.y;
      this.startSZ[i] = this.bones[i].scale.z;
    }
    this.spreadFrom = this.spreadNow;
    if (this.bookIdx >= 0) this.bookFrom.copy(this.bones[this.bookIdx].position);
    this.startPos.copy(this.lastRigPos);
    this.startScale.copy(this.lastRigScale);
    // store current composed quat
    this.startRigQuat.copy(this.lastRigQuat);
    this.blendT = 0;
    this.blending = true;
  }

  rot(name: string, rx: number, ry: number, rz: number): void {
    const i = this.idx.get(name);
    if (i === undefined) return;
    this.px[i] += rx;
    this.py[i] += ry;
    this.pz[i] += rz;
  }

  rotIdx(i: number, rx: number, ry: number, rz: number): void {
    if (i < 0) return;
    this.px[i] += rx;
    this.py[i] += ry;
    this.pz[i] += rz;
  }

  /** 0 = open, 1 = covers closed, blending included. */
  get bookShut(): number {
    return this.spreadNow / PAGE_THICKNESS;
  }

  private setBoneX(name: string, x: number): void {
    const i = this.idx.get(name);
    if (i !== undefined) this.bones[i].position.x = x;
  }

  shift(x: number, y: number, z: number): void {
    this.bookShift.x += x;
    this.bookShift.y += y;
    this.bookShift.z += z;
  }

  scaleBone(name: string, s: number): void {
    const i = this.idx.get(name);
    if (i === undefined) return;
    this.sx[i] = s;
    this.sy[i] = s;
    this.sz[i] = s;
  }

  private scaleBoneXYZ(name: string, sx: number, sy: number, sz: number): void {
    const i = this.idx.get(name);
    if (i === undefined) return;
    this.sx[i] = sx;
    this.sy[i] = sy;
    this.sz[i] = sz;
  }

  private tailCurl(total: number): void {
    const fr = [0.29, 0.23, 0.19, 0.16, 0.13];
    for (let k = 0; k < this.tailBones.length; k++) {
      this.rotIdx(this.tailBones[k], total * fr[Math.min(k, fr.length - 1)], 0, 0);
    }
  }

  // ---- main update -------------------------------------------------------

  update(dt: number, rigRoot: THREE.Group): void {
    dt = Math.min(dt, 0.05);
    if (dt <= 0) return;
    this.time += dt;
    const sm = 1 - Math.exp(-dt * 9);
    this.speed += (this.targetSpeed - this.speed) * sm;
    this.turn += (this.targetTurn - this.turn) * (1 - Math.exp(-dt * 8));
    if (Math.abs(this.speed) < 0.002) this.speed = 0;
    const smLook = 1 - Math.exp(-dt * 6.5);
    this.lookYaw += (this.targetLookYaw - this.lookYaw) * smLook;
    this.lookPitch += (this.targetLookPitch - this.lookPitch) * smLook;
    if (Math.abs(this.targetLookYaw) < 1e-7 && Math.abs(this.lookYaw) < 1e-4) this.lookYaw = 0;
    if (Math.abs(this.targetLookPitch) < 1e-7 && Math.abs(this.lookPitch) < 1e-4) this.lookPitch = 0;

    if (this.action) {
      this.action.time += dt;
      const a = this.action;
      const looping = a.name === 'charge' || a.name === 'stun';
      const held = a.name === 'windup' || a.name === 'faint' || a.name === 'sleep' || a.name === 'sit';
      if (!looping && !held && a.time >= a.duration) {
        this.action = null;
        this.captureBlend();
        this.waking = false;
        this.blendDur = 0.08;
        this.poseBlend = false;
      }
    }
    this.actionName = this.action ? this.action.name : null;
    this.actionTime = this.action ? this.action.time : 0;
    this.actionDuration = this.action ? this.action.duration : 0;
    this.actionU = this.action ? clamp01(this.action.time / this.action.duration) : 0;

    const rolling =
      !!this.action && this.action.name === 'charge' && (this.style === 'warden' || this.style === 'turtle');
    const rollTarget = rolling ? 1 : 0;
    const rollStep = dt / 0.12;
    if (this.rollBlend < rollTarget) this.rollBlend = Math.min(rollTarget, this.rollBlend + rollStep);
    else if (this.rollBlend > rollTarget) this.rollBlend = Math.max(rollTarget, this.rollBlend - rollStep);
    this.crystalShimmer = 0;

    for (let i = 0; i < this.nb; i++) {
      this.px[i] = 0;
      this.py[i] = 0;
      this.pz[i] = 0;
      this.sx[i] = 1;
      this.sy[i] = 1;
      this.sz[i] = 1;
    }
    this.rigPos.set(0, 0, 0);
    this.rigEuler.set(0, 0, 0);
    this.rigScale.set(1, 1, 1);
    this.bookShift.set(0, 0, 0);
    this.bookSpread = 0;
    this.eyeOpen = 1;
    this.queenShine = 0;
    this.crossEye = 0;
    this.plantMode = 'soles';
    this.plantLift = 0;
    this.plantPose = false;

    if (this.action && this.action.name === 'sleep') {
      this.sleepPose(this.action);
    } else if (this.action && this.action.name === 'sit') {
      this.sitPose();
    } else {
      this.computeBasePose(dt);
      if (this.action) this.computeAction(this.action, dt);
    }
    this.updateSprings(dt);
    this.finalize(dt, rigRoot);

    this.prevRigY = this.rigPos.y;
  }

  private computeBasePose(dt: number): void {
    if (hasArchiveBody(this.style)) {
      archiveBase(this, this.style, dt);
      this.applyLook();
      return;
    }
    if (hasForestBody(this.style)) {
      forestBase(this, this.style, dt);
      this.applyLook();
      return;
    }
    const hScale = this.height / 1.5;
    const t = this.time;
    const sp = this.speed;
    const style = this.style;
    const turn = this.turn;
    if (style === 'float' || style === 'bat') this.plantMode = 'none';

    if (sp > 0.015) {
      if (style === 'hop' || style === 'toad') {
        this.hopPhase += dt * (2.1 + 0.9 * sp) * sp;
        this.hopPhase -= Math.floor(this.hopPhase);
      } else if (style === 'float') {
        // float has no gait cycle
      } else {
        const freq =
          style === 'stag'
            ? 1.55
            : style === 'warden'
              ? 1.24
              : style === 'titan'
                ? 1.15
                : style === 'biped' || style === 'mole'
                  ? 1.85
                  : style === 'drake'
                    ? 2.25
                    : style === 'turtle'
                      ? 2.05
                      : style === 'fox'
                        ? 2.55
                        : style === 'bulldog'
                          ? 1.95
                          : style === 'wolf'
                            ? 2.0
                            : 2.35;
        this.gaitPhase += dt * Math.PI * 2 * freq * (0.55 + 0.45 * sp);
      }
    }
    if (style === 'float') {
      this.wingPhase += dt * Math.PI * 2 * (3.2 + 6.8 * sp);
    } else if (style === 'bat') {
      this.wingPhase += dt * Math.PI * 2 * (2.5 + 5.4 * sp);
    } else if (style === 'owl') {
      this.wingPhase += dt * Math.PI * 2 * (1.45 + 1.05 * sp);
    }

    // breathing & weight shift common to all
    if (style === 'warden' || style === 'titan' || style === 'queen') {
      const breath = Math.sin(t * 1.12);
      const shift = Math.sin(t * 0.38);
      this.rigScale.y *= 1 + 0.021 * breath;
      this.rigScale.x *= 1 - 0.01 * breath + 0.004 * Math.sin(t * 1.12 - 0.5);
      this.rigScale.z *= 1 - 0.008 * breath;
      this.rigPos.x += 0.016 * shift * hScale;
      this.rot('spine', 0.007 * breath, 0, 0.018 * shift);
      this.rot('chest', 0.017 * breath, 0, 0.008 * shift);
      this.rot('neck', 0.014 * breath, 0, -0.012 * shift);
      this.rot('head', 0.018 * Math.sin(t * 0.55), 0.075 * Math.sin(t * 0.37 + 1), -0.028 * shift);
      if (style === 'titan') {
        // heavy shoulder slabs settle and shift slightly against each other
        this.rot('pauldronL', 0.022 * Math.sin(t * 0.92), 0, 0.028 * Math.sin(t * 0.61 + 0.3));
        this.rot('pauldronR', -0.022 * Math.sin(t * 0.92 + 0.25), 0, -0.028 * Math.sin(t * 0.61 + 0.8));
        this.rot('backPlate', 0.026 * Math.sin(t * 0.78 + 0.5), 0, 0.012 * Math.sin(t * 0.47));
      }
    } else {
      const breath = Math.sin(t * 1.85);
      const shift = Math.sin(t * 0.55);
      this.rigScale.y *= 1 + 0.011 * breath;
      this.rigScale.x *= 1 - 0.006 * breath;
      this.rigScale.z *= 1 - 0.006 * breath;
      this.rigPos.x += 0.012 * shift * hScale;
      this.rot('spine', 0.004 * breath, 0, 0.025 * shift);
      this.rot('chest', 0.01 * breath, 0, 0.012 * shift);
      this.rot('head', 0.015 * Math.sin(t * 0.7), 0.055 * Math.sin(t * 0.43 + 1), -0.025 * shift);
    }
    // look up toward the 50-degree overhead game camera
    this.rot('head', -0.31, 0, 0);
    this.rot('neck', -0.03, 0, 0);
    if ((style === 'stag' || style === 'warden' || style === 'titan' || style === 'queen') && this.blight > 0) {
      const bl = this.blight;
      this.rot('spine', 0.1 * bl, 0, 0);
      this.rot('chest', 0.06 * bl, 0, 0);
      // the Queen keeps her face up: it is what tells her apart from her own gown
      this.rot('neck', (style === 'queen' ? 0.03 : 0.16) * bl, 0, 0);
      this.rot('head', (style === 'queen' ? 0.02 : 0.34) * bl, 0, 0);
      this.rot('tail1', 0.26 * bl, 0, 0);
      this.rigScale.y *= 1 - 0.025 * bl;
    }
    this.rot('tail1', 0, 0, 0);

    // ears / body follow style
    switch (style) {
      case 'quad':
      case 'cat':
      case 'wolf':
      case 'stag':
      case 'warden':
      case 'turtle':
      case 'fox':
      case 'bulldog':
      case 'titan':
      case 'mammoth': {
        const cfg =
          style === 'warden'
            ? { amp: 0.42, knee: 0.42, lean: 0.045, freq: 1 }
            : style === 'stag'
              ? { amp: 0.36, knee: 0.55, lean: 0.035, freq: 1 }
              : style === 'turtle'
                ? { amp: 0.32, knee: 0.45, lean: 0.04, freq: 1 }
                : style === 'fox'
                  ? { amp: 0.7, knee: 1.0, lean: 0.045, freq: 1 }
                  : style === 'bulldog'
                    ? { amp: 0.52, knee: 0.72, lean: 0.03, freq: 1 }
                    : style === 'titan'
                      ? { amp: 0.5, knee: 0.55, lean: 0.045, freq: 1 }
                      : style === 'mammoth'
                        ? { amp: 0.48, knee: 0.68, lean: 0.04, freq: 1 }
                        : { amp: 0.62, knee: 1.0, lean: 0.06, freq: 1 };
        const A = cfg.amp * sp;
        const phi = this.gaitPhase;
        const s = Math.sin(phi);
        const c = Math.cos(phi);
        const s2 = Math.sin(phi + Math.PI);
        const c2 = Math.cos(phi + Math.PI);
        const legLen = this.quadLegH;
        for (let li = 0; li < 2; li++) {
          const side = li === 0 ? 'L' : 'R';
          const sn = li === 0 ? s : s2;
          const cs = li === 0 ? c : c2;
          const upper = -A * sn;
          const swingAmt = Math.max(0, cs);
          const lift = cfg.knee * Math.pow(swingAmt, 1.25) * sp;
          const lower = lift;
          this.rot(`fore${side}Upper`, upper, 0, 0);
          this.rot(`fore${side}Lower`, lower, 0, 0);
          this.rot(`fore${side}Paw`, -(upper + lower) * 0.55, 0, 0);
          this.rot(`hind${side}Upper`, upper, 0, 0);
          this.rot(`hind${side}Lower`, lower * 0.95, 0, 0);
          this.rot(`hind${side}Paw`, -(upper + lower) * 0.55, 0, 0);
        }
        const theta = A * s;
        this.rigPos.y += -legLen * (1 - Math.cos(theta));
        this.rigEuler.x += cfg.lean * sp;
        this.rigEuler.z += 0.03 * sp * s - clamp(turn * 0.075, -0.3, 0.3) * sp;
        this.rot('hips', 0, 0.09 * sp * s, 0);
        this.rot('spine', 0.03 * sp + 0.03 * sp * Math.sin(2 * phi), -0.04 * sp * s, 0.025 * sp * Math.sin(phi));
        this.rot('chest', 0.02 * sp * Math.sin(2 * phi + 0.4), -0.08 * sp * s, 0);
        this.rot('neck', -0.04 * sp + 0.025 * sp * Math.sin(2 * phi), 0.03 * sp * s, 0);
        this.rot('head', -0.04 * sp + 0.02 * sp * Math.sin(2 * phi), 0.06 * sp * s + clamp(turn * 0.12, -0.3, 0.3), 0);
        if (style === 'cat' || style === 'wolf') forestGait(this, style);
        if (style === 'stag' || style === 'warden') {
          this.rot('neck', 0.03 * sp * Math.sin(2 * phi + 0.8), 0, 0);
          this.rot('head', 0.04 * sp * Math.sin(2 * phi), 0, 0);
        }
        if (style === 'warden') {
          const st = Math.abs(s);
          const sink = st * st * sp;
          this.rigScale.y *= 1 - 0.045 * sink;
          this.rigScale.x *= 1 + 0.03 * sink;
          this.rigScale.z *= 1 + 0.022 * sink;
          this.rot('spine', 0.03 * sink, 0.11 * sp * s, 0.055 * sink);
          this.rot('chest', 0.028 * sink, -0.1 * sp * s, 0);
          this.rot('neck', 0.055 * sink, 0, 0);
          this.rot('head', -0.075 * sink, 0.075 * sp * s, 0.04 * sink);
          const nt = this.tailBones.length;
          for (let k = 0; k < nt; k++) {
            const frac = (k + 1) / nt;
            this.rotIdx(this.tailBones[k], 0.045 * sink * frac, 0.15 * sp * Math.sin(phi - k * 0.5) * frac, 0);
          }
        }
        if (style === 'turtle') {
          // waddling flippers sweep outward as they swing
          this.rot('spine', 0, 0, 0.06 * sp * s);
          const spread = 0.12 * sp + 0.1 * sp * Math.abs(s);
          this.rot('foreLUpper', 0, 0, spread);
          this.rot('foreRUpper', 0, 0, -spread);
          this.rot('hindLUpper', 0, 0, spread * 0.7);
          this.rot('hindRUpper', 0, 0, -spread * 0.7);
        }
        if (style === 'fox') {
          this.rot('spine', 0, 0.06 * sp * s, 0);
          this.rot('neck', 0, -0.04 * sp * s, 0);
        }
        if (style === 'bulldog') {
          // stocky side-to-side waddle with heavy shoulders
          this.rigEuler.z += 0.055 * sp * s;
          this.rot('spine', 0.02 * sp * Math.sin(2 * phi), 0.05 * sp * s, 0.06 * sp * s);
          this.rot('chest', 0, 0.07 * sp * s, 0.03 * sp * s);
          this.rot('head', 0.04 * sp * Math.sin(2 * phi), -0.05 * sp * s, 0.03 * sp * s);
        }
        if (style === 'titan') {
          // knuckle-walking swagger: shoulders roll, the great body sinks on each plant
          const st = Math.abs(s);
          const sink = st * st * sp;
          this.rigPos.x += 0.05 * sp * s * hScale;
          this.rigEuler.z += 0.04 * sp * s;
          this.rigScale.y *= 1 - 0.035 * sink;
          this.rigScale.x *= 1 + 0.022 * sink;
          this.rigScale.z *= 1 + 0.018 * sink;
          this.rot('spine', 0.03 * sink, 0.08 * sp * s, 0.05 * sp * s);
          this.rot('chest', 0.025 * sink, -0.07 * sp * s, 0);
          this.rot('neck', 0.03 * sink, 0, 0);
          this.rot('head', -0.03 * sink + 0.03 * sp * Math.sin(2 * phi), 0.05 * sp * s, 0.03 * sp * s);
          this.rot('foreLUpper', 0, 0, 0.05 * sp);
          this.rot('foreRUpper', 0, 0, -0.05 * sp);
          this.rigPos.y -= 0.09 * sink * (this.height / 4.4);
          this.rot('pauldronL', 0.035 * sink, 0, 0.03 * s * sp);
          this.rot('pauldronR', 0.035 * sink, 0, 0.03 * s * sp);
          this.rot('backPlate', 0.03 * sink, 0, 0);
        }
        if (style === 'mammoth') {
          const st = Math.abs(s);
          const sink = st * st * sp;
          this.rigPos.x += 0.028 * sp * s * (this.height / 1.5);
          this.rigEuler.z += 0.05 * sp * s;
          this.rigScale.y *= 1 - 0.03 * sink;
          this.rot('spine', 0.02 * sp * Math.sin(2 * phi), 0.05 * sp * s, 0.05 * sp * s);
          this.rot('chest', 0, 0.06 * sp * s, 0.03 * sp * s);
          this.rot('head', 0.03 * sp * Math.sin(2 * phi), -0.04 * sp * s, 0.03 * sp * s);
          const tw = Math.sin(phi - 0.6) * sp;
          this.rot('trunk1', 0.1 * sp + 0.07 * tw, 0.14 * tw, 0);
          this.rot('trunk2', 0.05 * sp + 0.1 * Math.sin(phi - 1.1) * sp, 0.12 * Math.sin(phi - 1.3) * sp, 0);
          this.rot('trunk3', 0.06 * Math.sin(phi - 1.5) * sp, 0.1 * Math.sin(phi - 1.6) * sp, 0);
          this.rot('trunk4', -0.08 * sp, 0.08 * Math.sin(phi - 1.9) * sp, 0);
          this.rot('earL1', 0.08 * sp * Math.sin(phi * 2), 0, 0.08 * sp);
          this.rot('earR1', 0.08 * sp * Math.sin(phi * 2), 0, -0.08 * sp);
        }
        if (style === 'mammoth') {
          const ts = Math.sin(t * 1.15);
          this.rot('trunk1', 0.03 * ts, 0.05 * Math.sin(t * 0.75), 0);
          this.rot('trunk2', 0.04 * Math.sin(t * 1.2 - 0.5), 0.06 * Math.sin(t * 0.75 - 0.4), 0);
          this.rot('trunk3', 0.03 * Math.sin(t * 1.2 - 1), 0.05 * Math.sin(t * 0.75 - 0.8), 0);
          this.rot('trunk4', -0.02 + 0.03 * Math.sin(t * 1.2 - 1.5), 0.04 * Math.sin(t * 0.75 - 1.2), 0);
        }
        break;
      }
      case 'hop':
      case 'toad': {
        this.computeHopBase(sp);
        if (style === 'toad') {
          const wob = Math.sin(this.hopPhase * Math.PI * 4);
          this.rigScale.x *= 1 + 0.02 * sp * wob;
          this.rigScale.z *= 1 + 0.016 * sp * wob;
        }
        break;
      }
      case 'float': {
        this.computeFloatBase(sp, turn);
        break;
      }
      case 'bat': {
        this.computeBatBase(sp, turn);
        break;
      }
      case 'biped':
      case 'drake':
      case 'mole': {
        const A = (style === 'drake' ? 0.62 : 0.5) * sp;
        const phi = this.gaitPhase;
        const s = Math.sin(phi);
        const c = Math.cos(phi);
        const bodyH = this.bipedLegH;
        for (let li = 0; li < 2; li++) {
          const side = li === 0 ? 'L' : 'R';
          const sign = li === 0 ? 1 : -1;
          const cs = li === 0 ? c : -c;
          const p = sign * s;
          const upper = -A * p;
          const lift = 0.75 * Math.pow(Math.max(0, cs), 1.25) * sp;
          this.rot(`hind${side}Upper`, upper, 0, 0);
          this.rot(`hind${side}Lower`, lift, 0, 0);
          this.rot(`hind${side}Paw`, -(upper + lift) * (style === 'mole' ? 1 : 0.5), 0, 0);
          // arms counter-swing, elbows bent
          if (style === 'drake') {
            // little arms stay up and paddle
            this.rot(`fore${side}Upper`, 0.26 * sp * p, 0, 0);
            this.rot(`fore${side}Paw`, 0.3 * sp * Math.sin(2 * phi), 0, 0);
            continue;
          }
          this.rot(`fore${side}Upper`, 0.48 * sp * p, 0, 0);
          this.rot(`fore${side}Lower`, -0.3 * sp - 0.25 * sp * p, 0, 0);
          this.rot(`fore${side}Paw`, 0.2 * sp, 0, 0);
        }
        const theta = A * s;
        this.rigPos.y += -bodyH * (1 - Math.cos(theta));
        this.rigEuler.x += 0.05 * sp;
        this.rigEuler.z += 0.095 * sp * s - clamp(turn * 0.06, -0.25, 0.25) * sp;
        this.rigPos.x += 0.035 * sp * s * hScale;
        this.rot('hips', 0, 0.1 * sp * s, 0.06 * sp * s);
        this.rot('spine', 0.03 * sp, -0.06 * sp * s, -0.03 * sp * s);
        this.rot('chest', 0.02 * sp * Math.sin(2 * phi), -0.1 * sp * s, 0);
        this.rot(
          'head',
          -0.03 * sp + 0.025 * sp * Math.sin(2 * phi),
          0.08 * sp * s + clamp(turn * 0.12, -0.3, 0.3),
          -0.03 * sp * s
        );
        // squash on footfalls
        const sq = 0.025 * sp * Math.cos(2 * phi);
        this.rigScale.y *= 1 - sq;
        this.rigScale.x *= 1 + sq * 0.7;
        this.rigScale.z *= 1 + sq * 0.7;
        break;
      }
      case 'hare': {
        this.computeHareBound(sp);
        break;
      }
      case 'owl': {
        this.computeOwlBase(sp);
        break;
      }
      case 'queen': {
        this.computeQueenBase(t, sp, turn);
        break;
      }
    }
    this.applyLook();
  }

  private computeHareBound(sp: number): void {
    const phi = this.gaitPhase;
    const s = Math.sin(phi);
    const c = Math.cos(phi);
    const A = 0.86 * sp;
    const foreUpper = -A * s;
    const foreLift = 1.0 * sp * Math.pow(Math.max(0, c), 1.2);
    const hindUpper = A * s;
    const hindLift = 1.15 * sp * Math.pow(Math.max(0, -c), 1.2);
    for (const side of ['L', 'R']) {
      this.rot(`fore${side}Upper`, foreUpper, 0, 0);
      this.rot(`fore${side}Lower`, foreLift, 0, 0);
      this.rot(`fore${side}Paw`, -(foreUpper + foreLift) * 0.55, 0, 0);
      this.rot(`hind${side}Upper`, hindUpper, 0, 0);
      this.rot(`hind${side}Lower`, hindLift, 0, 0);
      this.rot(`hind${side}Paw`, -(hindUpper + hindLift) * 0.55, 0, 0);
    }
    const arc = Math.pow(Math.max(0, Math.sin(phi + 0.9)), 1.4);
    const lift = 0.15 * sp * arc;
    this.rigPos.y += lift;
    this.plantLift = this.rigPos.y;
    const sq = 0.05 * sp * Math.max(0, -Math.sin(phi + 0.4));
    this.rigScale.y *= 1 - sq + 0.04 * sp * arc;
    this.rigScale.x *= 1 + sq * 0.6;
    this.rigScale.z *= 1 + sq * 0.6;
    this.rigEuler.x += 0.06 * sp + 0.1 * sp * Math.sin(phi * 2 + 0.4);
    this.rigEuler.z += 0.02 * sp * s;
    this.rot('spine', 0.04 * sp * Math.sin(2 * phi), 0.03 * sp * s, 0.03 * sp * s);
    this.rot('chest', 0.03 * sp * Math.sin(2 * phi + 0.4), -0.03 * sp * s, 0);
    this.rot('neck', -0.05 * sp + 0.03 * sp * Math.sin(2 * phi), 0, 0);
    this.rot('head', -0.05 * sp + 0.02 * sp * Math.sin(2 * phi), 0.04 * sp * s, 0);
    for (let k = 0; k < this.tailBones.length; k++) {
      this.rotIdx(this.tailBones[k], 0.04 * sp * Math.sin(phi + k * 0.5), 0.1 * sp * Math.sin(phi - k * 0.4), 0);
    }
  }

  private computeOwlBase(sp: number): void {
    const t = this.time;
    const hoverSm = ss(0.02, 0.3, sp);
    if (hoverSm > 0.3) this.plantMode = 'none';
    const hover = (0.2 + 0.04 * Math.sin(t * 2.2) + 0.08 * sp) * hoverSm;
    this.rigPos.y += hover;
    if (hoverSm > 0.3) this.plantLift = 0;
    this.rigEuler.x += 0.08 * sp;
    this.rigPos.x += 0.015 * Math.sin(t * 1.3) * hoverSm;
    this.rigEuler.z += 0.03 * Math.sin(t * 1.1) * hoverSm;
    const flap = Math.sin(this.wingPhase);
    const flap2 = Math.sin(this.wingPhase - 0.55);
    const spread = 0.95 * hoverSm;
    const amp = (0.2 + 0.2 * sp) * hoverSm;
    if (this.wingIdx.length === 2) {
      const lz = spread * 0.9 + amp * flap;
      const lz2 = spread * 0.35 + amp * 0.55 * flap2;
      const tuck = 0.04 * (1 - hoverSm) * Math.sin(t * 1.4);
      this.rotIdx(this.wingIdx[0][0], 0, -0.1 * hoverSm, tuck + lz);
      this.rotIdx(this.wingIdx[0][1], 0, -0.04 * hoverSm, lz2);
      this.rotIdx(this.wingIdx[1][0], 0, 0.1 * hoverSm, -tuck - lz);
      this.rotIdx(this.wingIdx[1][1], 0, 0.04 * hoverSm, -lz2);
    }
    this.rot('spine', 0.02 * Math.sin(t * 1.8), 0, 0);
    this.rot('head', 0.02 * Math.sin(t * 1.4) + 0.03 * (1 - hoverSm), 0.06 * Math.sin(t * 0.6), 0);
    for (const side of ['L', 'R']) {
      this.rot(`fore${side}Upper`, 0.22 * hoverSm, 0, 0);
      this.rot(`fore${side}Lower`, 0.35 * hoverSm, 0, 0);
      this.rot(`hind${side}Upper`, 0.25 * hoverSm, 0, 0);
      this.rot(`hind${side}Lower`, 0.35 * hoverSm, 0, 0);
    }
    const sq = 0.012 * Math.sin(this.wingPhase * 2) * hoverSm;
    this.rigScale.y *= 1 + sq;
  }

  private computeQueenBase(t: number, sp: number, turn: number): void {
    const flow = Math.pow(Math.max(0, 1 - this.stillness), 1.5);
    this.plantMode = 'none';
    const hover = 0.18 + 0.03 * Math.sin(t * 1.5) + 0.07 * sp;
    this.rigPos.y += hover;
    this.rigEuler.x += 0.08 * sp + 0.012 * Math.sin(t * 1.1);
    this.rigEuler.z += clamp(turn * 0.06, -0.22, 0.22) * sp + 0.01 * Math.sin(t * 0.85);
    const hr = 0.035 + 0.13 * flow;
    const hs = 0.05 + 0.16 * flow;
    for (let i = 0; i < 2; i++) {
      const side = HAIR_SIDES[i];
      const sg = HAIR_SIGNS[i];
      this.rot(
        `hair${side}1`,
        hr * Math.sin(t * 1.1 + sg * 0.3),
        hr * 0.7 * Math.sin(t * 0.8 + sg),
        hs * 0.55 * Math.sin(t * 1.2 + sg * 0.5) - 0.02 * sg
      );
      this.rot(
        `hair${side}2`,
        hr * 0.9 * Math.sin(t * 1.1 - 0.5 + sg * 0.3),
        hr * 0.9 * Math.sin(t * 0.8 - 0.4 + sg),
        hs * 0.7 * Math.sin(t * 1.2 - 0.5 + sg * 0.5)
      );
      this.rot(
        `hair${side}3`,
        hr * 1.1 * Math.sin(t * 1.1 - 1 + sg * 0.3),
        hr * 1.1 * Math.sin(t * 0.8 - 0.8 + sg),
        hs * 0.9 * Math.sin(t * 1.2 - 1 + sg * 0.5)
      );
    }
    this.rot('hairB1', hr * 0.8 * Math.sin(t * 1.0), 0, 0);
    this.rot('hairB2', hr * 1.2 * Math.sin(t * 1.0 - 0.5), 0, 0);
    this.rot('hairB3', hr * 1.5 * Math.sin(t * 1.0 - 1.0), 0, 0);
    const gs = 0.025 + 0.1 * flow;
    const gb = 0.07 * sp;
    for (let k = 0; k < QUEEN_GOWN.length; k++) {
      const nm = QUEEN_GOWN[k];
      const gx = QUEEN_GOWN_X[k];
      const ph = t * 1.15 + k * 0.7;
      const sway = gs * Math.sin(ph);
      const rx = nm.includes('F') ? -gb : nm.includes('B') ? gb : gx === 0 ? sway * 0.5 : 0;
      const rz = nm.includes('L') ? -gb * 0.7 : nm.includes('R') ? gb * 0.7 : gx !== 0 ? -gx * sway * 0.7 : 0;
      this.rot(nm, rx, 0, rz);
    }
    this.rot('foreRUpper', 0.025 * Math.sin(t * 1.2), 0, 0.02);
    this.rot('foreRLower', 0.035 * Math.sin(t * 1.2 + 0.5), 0, 0);
    this.rot('foreLUpper', 0.05 * Math.sin(t * 1.2 + 0.6), 0, -0.04);
    this.rot('foreLLower', 0.07 + 0.045 * Math.sin(t * 1.2 + 1.1), 0, 0);
    this.rot('spine', 0.02 * Math.sin(t * 1.1), 0, 0.015 * Math.sin(t * 0.8));
    this.rot('chest', 0.015 * Math.sin(t * 1.1), 0.02 * Math.sin(t * 0.6), 0);
    this.rot('head', 0.13 + 0.02 * Math.sin(t * 0.9), 0.05 * Math.sin(t * 0.55), 0.015 * Math.sin(t * 0.7));
  }

  private applyLook(): void {
    if (this.lookYaw === 0 && this.lookPitch === 0) return;
    this.rot('neck', -this.lookPitch * 0.35, this.lookYaw * 0.4, 0);
    this.rot('head', -this.lookPitch * 0.65, this.lookYaw * 0.6, 0);
  }

  private computeHopBase(sp: number): void {
    const hScale = this.height / 1.3;
    const p = this.hopPhase;
    const air = p > 0.14 && p < 0.9 ? Math.sin((Math.PI * (p - 0.14)) / 0.76) : 0;
    const crouch = Math.max(0, 1 - Math.abs(p - 0.06) / 0.1);
    const land = Math.max(0, 1 - Math.abs(p - 0.93) / 0.1);
    const sq = clamp(crouch * 0.9 + land * 0.85, 0, 1) * sp;
    const hopH = (0.13 + 0.13 * sp) * hScale;
    this.rigPos.y += air * hopH * sp;
    this.plantLift = this.rigPos.y;
    const sy = 1 + 0.065 * air * sp - 0.11 * sq;
    this.rigScale.y *= sy;
    this.rigScale.x *= 1 / Math.sqrt(sy);
    this.rigScale.z *= 1 / Math.sqrt(sy);
    // body pitch: nose down on descent, up on ascent
    const pitch = (p < 0.5 ? 1 : -1) * 0.12 * air * sp;
    this.rigEuler.x += 0.06 * air * sp + pitch * 0.5;
    // legs tuck in air, extend at landing
    const tuck = air * sp;
    this.rot('hindLUpper', -0.42 * tuck + 0.25 * sq, 0, 0.05 * tuck);
    this.rot('hindRUpper', -0.42 * tuck + 0.25 * sq, 0, -0.05 * tuck);
    this.rot('hindLLower', 0.95 * tuck + 0.35 * sq, 0, 0);
    this.rot('hindRLower', 0.95 * tuck + 0.35 * sq, 0, 0);
    this.rot('hindLPaw', -0.4 * tuck - 0.2 * sq, 0, 0);
    this.rot('hindRPaw', -0.4 * tuck - 0.2 * sq, 0, 0);
    this.rot('foreLUpper', -0.5 * tuck + 0.15 * sq, 0, 0);
    this.rot('foreRUpper', -0.5 * tuck + 0.15 * sq, 0, 0);
    this.rot('foreLLower', 0.85 * tuck + 0.3 * sq, 0, 0);
    this.rot('foreRLower', 0.85 * tuck + 0.3 * sq, 0, 0);
    this.rot('foreLPaw', 0.2 * tuck, 0, 0);
    this.rot('foreRPaw', 0.2 * tuck, 0, 0);
    this.rot('head', -0.08 * air * sp, 0, 0);
    this.rot('spine', 0.04 * air * sp, 0, 0);
    // leaf tail flutters
    const tw = sp * air;
    this.rot(
      'tail1',
      -0.25 * tw + 0.05 * Math.sin(this.time * 4.2),
      0.15 * tw * Math.sin(this.hopPhase * Math.PI * 2),
      0
    );
    this.rot('tail2', -0.12 * tw + 0.04 * Math.sin(this.time * 4.2 - 0.5), 0, 0);
    this.rigEuler.z += -clamp(this.turn * 0.07, -0.25, 0.25) * sp;
    this.rot('head', 0, clamp(this.turn * 0.15, -0.3, 0.3), 0);
  }

  private computeFloatBase(sp: number, turn: number): void {
    const t = this.time;
    const hover = 0.1 + 0.035 * Math.sin(t * 2.4) + 0.05 * sp;
    this.rigPos.y += hover;
    this.rigPos.x += 0.015 * Math.sin(t * 1.7) - clamp(turn, -2, 2) * 0.02;
    this.rigEuler.x += 0.14 * sp + 0.03 * Math.sin(t * 2.4);
    this.rigEuler.z += clamp(turn * 0.07, -0.3, 0.3) * sp + 0.04 * Math.sin(t * 1.3);
    const flap = Math.sin(this.wingPhase);
    const flap2 = Math.sin(this.wingPhase - 0.7);
    const amp = 0.28 + 0.32 * sp;
    if (this.earIdx.length === 2) {
      this.rotIdx(this.earIdx[0][0], -0.05 * flap, 0, -0.32 * amp * flap - 0.06);
      this.rotIdx(this.earIdx[0][1], 0.02 * flap2, 0, -0.4 * amp * flap2);
      this.rotIdx(this.earIdx[1][0], -0.05 * flap2, 0, 0.32 * amp * flap2 + 0.06);
      this.rotIdx(this.earIdx[1][1], 0.02 * flap, 0, 0.4 * amp * flap);
    }
    this.rot('spine', 0.02 * Math.sin(t * 2.4), 0, 0);
    this.rot('head', -0.04 * sp, clamp(turn * 0.12, -0.25, 0.25), 0);
    this.rot('foreLUpper', -0.22 - 0.08 * sp, 0, -0.08);
    this.rot('foreRUpper', -0.22 - 0.08 * sp, 0, 0.08);
    this.rot('foreLLower', 0.25, 0, 0);
    this.rot('foreRLower', 0.25, 0, 0);
    const dangle = Math.sin(t * 2.0 + 0.6);
    this.rot('hindLUpper', 0.14 + 0.1 * sp + 0.07 * dangle, 0, 0.06);
    this.rot('hindRUpper', 0.14 + 0.1 * sp - 0.07 * dangle, 0, -0.06);
    this.rot('hindLLower', 0.28, 0, 0);
    this.rot('hindRLower', 0.28, 0, 0);
    const sq = 0.015 * Math.sin(this.wingPhase * 2) * (0.4 + sp);
    this.rigScale.y *= 1 + sq;
  }

  private computeBatBase(sp: number, turn: number): void {
    const t = this.time;
    const hover = 0.14 + 0.035 * Math.sin(t * 2.4) + 0.06 * sp;
    this.rigPos.y += hover;
    this.rigPos.x += 0.015 * Math.sin(t * 1.7) - clamp(turn, -2, 2) * 0.02;
    this.rigEuler.x += 0.12 * sp + 0.03 * Math.sin(t * 2.4);
    this.rigEuler.z += clamp(turn * 0.07, -0.3, 0.3) * sp + 0.04 * Math.sin(t * 1.3);
    const flap = Math.sin(this.wingPhase);
    const flap2 = Math.sin(this.wingPhase - 0.65);
    const amp = 0.42 + 0.34 * sp;
    if (this.wingIdx.length === 2) {
      this.rotIdx(this.wingIdx[0][0], 0, 0, 0.14 + amp * flap);
      this.rotIdx(this.wingIdx[0][1], 0, 0, 0.1 + amp * 0.55 * flap2);
      this.rotIdx(this.wingIdx[1][0], 0, 0, -(0.14 + amp * flap));
      this.rotIdx(this.wingIdx[1][1], 0, 0, -(0.1 + amp * 0.55 * flap2));
    }
    this.rot('spine', 0.02 * Math.sin(t * 2.4), 0, 0);
    this.rot('head', -0.04 * sp, clamp(turn * 0.12, -0.25, 0.25), 0);
    this.rot('foreLUpper', -0.2 - 0.08 * sp, 0, -0.08);
    this.rot('foreRUpper', -0.2 - 0.08 * sp, 0, 0.08);
    this.rot('foreLLower', 0.25, 0, 0);
    this.rot('foreRLower', 0.25, 0, 0);
    const dangle = Math.sin(t * 2.0 + 0.6);
    this.rot('hindLUpper', 0.16 + 0.1 * sp + 0.07 * dangle, 0, 0.06);
    this.rot('hindRUpper', 0.16 + 0.1 * sp - 0.07 * dangle, 0, -0.06);
    this.rot('hindLLower', 0.28, 0, 0);
    this.rot('hindRLower', 0.28, 0, 0);
    const sq = 0.015 * Math.sin(this.wingPhase * 2) * (0.4 + sp);
    this.rigScale.y *= 1 + sq;
  }

  // ---- held title poses ------------------------------------------------

  private sleepPose(a: ActionState): void {
    const t = this.time;
    if (hasArchiveBody(this.style)) {
      archiveRest(this, this.style, 'sleep', a.time);
      return;
    }
    if (hasForestBody(this.style)) {
      forestRest(this, this.style, 'sleep', a.time);
      return;
    }
    if (this.style === 'queen') {
      this.plantMode = 'none';
      const breath = Math.sin(t * 1.1);
      this.rigPos.y += 0.1 + 0.015 * breath;
      this.rigEuler.x += 0.06;
      this.rigScale.y *= 1 + 0.015 * breath;
      this.rot('spine', 0.24, 0, 0);
      this.rot('chest', 0.2, 0, 0);
      this.rot('neck', 0.22, 0, 0);
      this.rot('head', 0.26 + 0.015 * breath, 0.08, 0.06);
      this.rot('foreLUpper', 0.1, 0, -0.25);
      this.rot('foreLLower', 0.3, 0, 0);
      this.rot('foreRUpper', 0.1, 0, 0.12);
      this.rot('foreRLower', 0.2, 0, 0);
      for (let i = 0; i < 2; i++) {
        const side = HAIR_SIDES[i];
        const sg = HAIR_SIGNS[i];
        this.rot(`hair${side}1`, 0.1, 0, sg * 0.08);
        this.rot(`hair${side}2`, 0.14, 0, sg * 0.1);
        this.rot(`hair${side}3`, 0.18, 0, sg * 0.08);
      }
      this.rot('hairB1', 0.14, 0, 0);
      this.rot('hairB2', 0.18, 0, 0);
      this.rot('hairB3', 0.22, 0, 0);
      for (let k = 0; k < QUEEN_GOWN.length; k++) {
        const nm = QUEEN_GOWN[k];
        const gx = QUEEN_GOWN_X[k];
        this.rot(nm, nm.includes('F') ? 0.1 : nm.includes('B') ? -0.1 : 0, 0, gx > 0 ? -0.08 : gx < 0 ? 0.08 : 0);
      }
      this.eyeOpen = 1 - 0.96 * ss(0, 0.5, a.time);
      return;
    }
    this.plantMode = 'mesh';
    this.plantPose = true;
    const breath = Math.sin(t * 1.45);
    this.rigScale.y *= 1 + 0.028 * breath;
    this.rigScale.x *= 1 - 0.008 * breath;
    this.rigScale.z *= 1 - 0.008 * breath;
    this.rigEuler.y -= 0.55;
    const tip = this.sleepHips - SLEEP_HIPS;
    this.rot('hips', this.sleepHips, 0, 0);
    this.rot('spine', 0.4, 0.2, 0);
    this.rot('chest', 0.35 + 0.015 * breath, 0.2, 0);
    this.rot('neck', 0.25 - tip * 0.4, 0.25, 0);
    this.rot('head', -0.85 - tip * 0.95, 0.3, 0.2);
    this.rot('jaw', 0.08, 0, 0);
    for (let li = 0; li < 2; li++) {
      const side = li === 0 ? 'L' : 'R';
      const sg = li === 0 ? 1 : -1;
      this.rot(`fore${side}Upper`, -2.15 - tip, 0, 0);
      this.rot(`fore${side}Lower`, -0.1, 0, 0);
      this.rot(`fore${side}Paw`, 1.2, 0, 0);
      this.rot(`hind${side}Upper`, -1.35 - tip, 0, sg * 0.25);
      this.rot(`hind${side}Lower`, 0, 0, 0);
      this.rot(`hind${side}Paw`, 1.2, 0, 0);
    }
    for (let k = 0; k < this.tailBones.length; k++) {
      const e = this.sleepTail[k];
      this.rotIdx(this.tailBones[k], e.x, e.y, e.z);
    }
    if (this.wingIdx.length === 2) {
      this.rotIdx(this.wingIdx[0][0], 0, 0.8, -0.5);
      this.rotIdx(this.wingIdx[0][1], 0, 0.4, -0.4);
      this.rotIdx(this.wingIdx[1][0], 0, -0.8, 0.5);
      this.rotIdx(this.wingIdx[1][1], 0, -0.4, 0.4);
    }
    this.eyeOpen = 1 - 0.96 * ss(0, 0.5, a.time);
  }

  /** Tail rotations that lay it flat around the left flank, whatever the rest shape is. */
  private solveSleepTail(): void {
    const n = this.tailBones.length;
    const parent = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.sleepHips, 0, 0));
    const from = new THREE.Vector3();
    const to = new THREE.Vector3();
    for (let k = 0; k < n; k++) {
      if (k < n - 1) {
        const p = this.restWorld[this.tailBones[k]];
        const c = this.restWorld[this.tailBones[k + 1]];
        from.set(c[0] - p[0], c[1] - p[1], c[2] - p[2]).normalize();
      }
      const around = SLEEP_TAIL_TURN[Math.min(k, SLEEP_TAIL_TURN.length - 1)];
      const curl = this.style === 'cat' && k > 0;
      to.set(Math.sin(around), k === 0 ? -0.35 : curl ? 0.06 + 0.12 * k : -0.08, -Math.cos(around)).normalize();
      const world = new THREE.Quaternion().setFromUnitVectors(from, to);
      const local = parent.clone().invert().multiply(world);
      this.sleepTail[k] = new THREE.Euler().setFromQuaternion(local, 'XYZ');
      parent.copy(world);
    }
  }

  private sitPose(): void {
    const style = this.style;
    const t = this.time;
    if (hasArchiveBody(style)) {
      archiveRest(this, style, 'sit', this.actionTime);
      this.applyLook();
      return;
    }
    if (hasForestBody(style)) {
      forestRest(this, style, 'sit', this.actionTime);
      this.applyLook();
      return;
    }
    if (style === 'queen') {
      this.plantMode = 'none';
      const breath = Math.sin(t * 1.2);
      this.rigPos.y += 0.06 + 0.015 * breath;
      this.rigEuler.x += 0.08;
      this.rigScale.y *= 1 + 0.012 * breath;
      this.rot('spine', 0.5, 0, 0);
      this.rot('chest', 0.42, 0, 0);
      this.rot('neck', 0.28, 0, 0);
      this.rot('head', 0.22 + 0.02 * breath, 0, 0);
      this.rot('foreRUpper', 0.25, 0, 0.12);
      this.rot('foreRLower', 0.2, 0, 0);
      this.rot('foreRPaw', -0.15, 0, 0);
      this.rot('foreLUpper', 0.1, 0, -0.35);
      this.rot('foreLLower', 0.3, 0, 0);
      for (let i = 0; i < 2; i++) {
        const side = HAIR_SIDES[i];
        const sg = HAIR_SIGNS[i];
        this.rot(`hair${side}1`, 0.12, 0, sg * 0.08);
        this.rot(`hair${side}2`, 0.16, 0, sg * 0.1);
        this.rot(`hair${side}3`, 0.2, 0, sg * 0.08);
      }
      this.rot('hairB1', 0.16, 0, 0);
      this.rot('hairB2', 0.22, 0, 0);
      this.rot('hairB3', 0.28, 0, 0);
      for (let k = 0; k < QUEEN_GOWN.length; k++) {
        const nm = QUEEN_GOWN[k];
        const gx = QUEEN_GOWN_X[k];
        const fl = 0.12;
        this.rot(nm, nm.includes('F') ? fl : nm.includes('B') ? -fl : 0, 0, gx > 0 ? -fl * 0.6 : gx < 0 ? fl * 0.6 : 0);
      }
      this.eyeOpen = 1;
      return;
    }
    if (style === 'owl') {
      this.plantMode = 'mesh';
      this.plantPose = true;
      const breath = Math.sin(t * 1.6);
      this.rigScale.y *= 1 + 0.01 * breath;
      this.rigScale.x *= 1 - 0.004 * breath;
      this.rot('spine', 0.02, 0, 0);
      this.rot('head', 0.06 + 0.02 * Math.sin(t * 0.9), 0.08 * Math.sin(t * 0.5), 0);
      if (this.wingIdx.length === 2) {
        this.rotIdx(this.wingIdx[0][0], 0, -0.06, -0.04);
        this.rotIdx(this.wingIdx[0][1], 0, 0, -0.02);
        this.rotIdx(this.wingIdx[1][0], 0, 0.06, 0.04);
        this.rotIdx(this.wingIdx[1][1], 0, 0, 0.02);
      }
      this.eyeOpen = 0.78;
      this.applyLook();
      return;
    }
    if (style === 'hare') {
      this.plantMode = 'mesh';
      this.plantPose = true;
      const breath = Math.sin(t * 1.8);
      const sway = Math.sin(t * 1.1);
      this.rigScale.y *= 1 + 0.009 * breath;
      this.rigScale.x *= 1 - 0.004 * breath;
      this.rigPos.x += 0.008 * sway * (this.height / 1.5);
      this.rot('spine', 0.03 + 0.006 * breath, 0, 0.015 * sway);
      this.rot('chest', 0.02 + 0.007 * breath, 0, 0);
      this.rot('neck', 0.05, 0.05 * sway, 0);
      this.rot('head', 0.06 + 0.01 * breath, 0.08 * sway, -0.02 * sway);
      for (const side of ['L', 'R']) {
        this.rot(`fore${side}Upper`, 0.18, 0, 0);
        this.rot(`fore${side}Lower`, 0.1, 0, 0);
        this.rot(`fore${side}Paw`, 0.1, 0, 0);
        this.rot(`hind${side}Upper`, -0.1, 0, 0);
      }
      this.rot('tail1', 0.05 * Math.sin(t * 1.4), 0.08 * Math.sin(t * 1.1), 0);
      this.eyeOpen = 0.96;
      this.applyLook();
      return;
    }
    if (style === 'mammoth') {
      this.plantMode = 'mesh';
      this.plantPose = true;
      const breath = Math.sin(t * 1.4);
      const sway = Math.sin(t * 1.0);
      this.rigEuler.x -= 0.4;
      this.rigPos.z += 0.25;
      this.rigScale.y *= 1 + 0.012 * breath;
      this.rigPos.x += 0.012 * sway * (this.height / 2);
      this.rot('spine', 0.12 + 0.01 * breath, 0, 0);
      this.rot('chest', 0.1 + 0.008 * breath, 0, 0);
      this.rot('neck', 0.16, 0.04 * sway, 0);
      this.rot('head', 0.12 + 0.012 * breath, 0.06 * sway, -0.02 * sway);
      for (const side of ['L', 'R']) {
        const sg = side === 'L' ? 1 : -1;
        this.rot(`fore${side}Upper`, -0.15, 0, sg * 0.06);
        this.rot(`fore${side}Lower`, 0.25, 0, 0);
        this.rot(`fore${side}Paw`, 0.15, 0, 0);
        this.rot(`hind${side}Upper`, -0.95, 0, sg * 0.16);
        this.rot(`hind${side}Lower`, 1.6, 0, 0);
        this.rot(`hind${side}Paw`, -0.5, 0, 0);
      }
      this.rot('trunk1', -0.15, 0.08 * sway, 0);
      this.rot('trunk2', -0.1, 0.06 * sway, 0);
      this.rot('trunk3', 0.25 + 0.04 * sway, 0, 0);
      this.rot('trunk4', 0.35 + 0.05 * sway, 0, 0);
      this.rot('earL1', 0.12, 0, 0.08);
      this.rot('earR1', 0.12, 0, -0.08);
      this.eyeOpen = 0.92;
      this.applyLook();
      return;
    }
    if (style === 'titan') {
      // kneels on his haunches and lowers his head to drink from the pool in front
      const breath = Math.sin(t * 1.35);
      const lap = Math.sin(t * 2.3);
      this.plantMode = 'mesh';
      this.plantPose = true;
      this.rigEuler.x += 0.14;
      this.rigPos.z -= 0.06;
      this.rigScale.y *= 0.74 + 0.012 * breath;
      this.rigScale.x *= 1.03;
      this.rigScale.z *= 1.03;
      this.rot('spine', 0.18 + 0.01 * breath, 0, 0);
      this.rot('chest', 0.14 + 0.012 * breath, 0, 0);
      this.rot('neck', 0.34 + 0.03 * lap, 0.04 * lap, 0);
      this.rot('head', 0.46 + 0.04 * lap, 0.05 * lap, 0);
      this.rot('jaw', 0.26 + 0.14 * Math.max(0, lap), 0, 0);
      for (let si = 0; si < 2; si++) {
        const s = si === 0 ? 'L' : 'R';
        const sg = si === 0 ? 1 : -1;
        this.rot(`fore${s}Upper`, -0.18, 0, sg * 0.34);
        this.rot(`fore${s}Lower`, 0.34 + 0.02 * breath, 0, 0);
        this.rot(`fore${s}Paw`, 0.12, 0, 0);
        this.rot(`hind${s}Upper`, -1.05, 0, sg * 0.18);
        this.rot(`hind${s}Lower`, 1.9, 0, 0);
        this.rot(`hind${s}Paw`, -0.56, 0, 0);
      }
      this.eyeOpen = 0.72;
      this.applyLook();
      return;
    }
    if (style === 'warden') {
      // rests back on his haunches, forelegs planted, tail curled to the side
      const breath = Math.sin(t * 1.45);
      const sway = Math.sin(t * 1.05);
      this.plantMode = 'mesh';
      this.plantPose = true;
      this.rigEuler.x -= 0.34;
      this.rigPos.z += 0.26;
      this.rigScale.y *= 1 + 0.016 * breath;
      this.rigScale.x *= 1 - 0.005 * breath;
      this.rigScale.z *= 1 - 0.005 * breath;
      this.rigPos.x += 0.012 * sway * (this.height / 1.5);
      this.rot('spine', 0.14 + 0.009 * breath, 0, 0);
      this.rot('chest', 0.1 + 0.008 * breath, 0, 0);
      this.rot('neck', 0.38, sway * 0.05, 0);
      this.rot('head', 0.16 + 0.012 * breath, sway * 0.1, -sway * 0.03);
      this.rot('jaw', 0.05 + 0.025 * breath, 0, 0);
      for (let si = 0; si < 2; si++) {
        const s = si === 0 ? 'L' : 'R';
        const sg = si === 0 ? 1 : -1;
        this.rot(`fore${s}Upper`, -0.12, 0, sg * 0.06);
        this.rot(`fore${s}Lower`, 0.1, 0, 0);
        this.rot(`fore${s}Paw`, 0.06, 0, 0);
        this.rot(`hind${s}Upper`, -0.92, 0, sg * 0.18);
        this.rot(`hind${s}Lower`, 1.55, 0, 0);
        this.rot(`hind${s}Paw`, -0.4, 0, 0);
      }
      const n = this.tailBones.length;
      for (let k = 0; k < n; k++) {
        const rx = -0.07 - 0.03 * k;
        const ry = (k === 0 ? -0.7 : k === 1 ? -0.56 : k === 2 ? -0.46 : k === 3 ? -0.36 : -0.26) + sway * 0.1;
        this.rotIdx(this.tailBones[k], rx, ry, 0.04);
      }
      this.applyLook();
      return;
    }
    if (style === 'drake') {
      // on its bottom, feet out in front, arms in its lap
      this.plantMode = 'mesh';
      this.plantPose = true;
      const breath = Math.sin(t * 1.75);
      const sway = Math.sin(t * 1.35);
      this.rigEuler.x -= 0.12;
      this.rigScale.y *= 1 + 0.01 * breath;
      this.rot('spine', 0.05 + 0.007 * breath, 0, 0.015 * sway);
      this.rot('chest', 0.05 + 0.009 * breath, 0, 0);
      this.rot('neck', 0.04, sway * 0.06, 0);
      this.rot('head', 0.02 + 0.008 * breath, sway * 0.09, -sway * 0.025);
      for (let li = 0; li < 2; li++) {
        const side = li === 0 ? 'L' : 'R';
        const sg = li === 0 ? 1 : -1;
        this.rot(`fore${side}Upper`, 0.25 + 0.04 * breath, 0, 0);
        this.rot(`hind${side}Upper`, -1.0, sg * 0.35, 0);
        this.rot(`hind${side}Lower`, 0.55, 0, 0);
        this.rot(`hind${side}Paw`, 0.35, 0, 0);
      }
      const n = this.tailBones.length;
      for (let k = 0; k < n; k++) this.rotIdx(this.tailBones[k], k === 0 ? 0.25 : 0, 0.04 * sway * (k + 1), 0);
      this.applyLook();
      return;
    }
    this.plantMode = 'mesh';
    this.plantPose = true;
    const breath = Math.sin(t * 1.75);
    const sway = Math.sin(t * 1.35);
    const tilt = style === 'stag' ? 1.06 : 1;
    this.rigEuler.x -= tilt;
    this.rigPos.z += 0.24;
    this.rigScale.y *= 1 + 0.008 * breath;
    this.rigScale.x *= 1 - 0.003 * breath;
    this.rigScale.z *= 1 - 0.003 * breath;
    this.rot('spine', 0.06 + 0.007 * breath, 0, 0);
    this.rot('chest', 0.05 + 0.009 * breath, 0, 0);
    this.rot('neck', 0.62, sway * 0.06, 0);
    this.rot('head', 0.12 + 0.008 * breath, sway * 0.09, -sway * 0.025);
    for (let li = 0; li < 2; li++) {
      const side = li === 0 ? 'L' : 'R';
      const sg = li === 0 ? 1 : -1;
      this.rot(`fore${side}Upper`, 0.55, 0, sg * 0.04);
      this.rot(`fore${side}Lower`, 0, 0, 0);
      this.rot(`fore${side}Paw`, 0.28, 0, 0);
      this.rot(`hind${side}Upper`, -0.86, 0, sg * 0.24);
      this.rot(`hind${side}Lower`, 1.74, 0, 0);
      this.rot(`hind${side}Paw`, -0.46, 0, 0);
    }
    const n = this.tailBones.length;
    for (let k = 0; k < n; k++) {
      const rx = -0.1 - 0.03 * k;
      const ry = (k === 0 ? -0.85 : k === 1 ? -0.55 : k === 2 ? -0.42 : k === 3 ? -0.3 : -0.2) + sway * 0.12;
      this.rotIdx(this.tailBones[k], rx, ry, 0.04);
    }
    if (this.wingIdx.length === 2) {
      const fold = 0.55 + 0.04 * sway;
      this.rotIdx(this.wingIdx[0][0], 0, fold, -0.35);
      this.rotIdx(this.wingIdx[0][1], 0, fold * 0.5, -0.25);
      this.rotIdx(this.wingIdx[1][0], 0, -fold, 0.35);
      this.rotIdx(this.wingIdx[1][1], 0, -fold * 0.5, 0.25);
    }
    this.applyLook();
  }

  // ---- actions -----------------------------------------------------------

  private computeAction(a: ActionState, dt: number): void {
    const name = a.name;
    if (archiveAction(this, this.style, name, clamp01(a.time / a.duration), a.time)) return;
    if (forestAction(this, this.style, name, clamp01(a.time / a.duration), a.time)) return;
    if (name === 'windup') {
      const u = clamp01(a.time / Math.max(a.duration, 0.2));
      const w = ss(0, 0.35, u);
      this.windupPose(w);
      return;
    }
    if (name === 'charge') {
      this.chargePose(a.time, dt);
      return;
    }
    if (name === 'stun') {
      this.stunPose(a.time);
      return;
    }
    const u = clamp01(a.time / a.duration);
    switch (name) {
      case 'attack1':
        this.attackPose(u, 1, false);
        break;
      case 'attack2':
        this.attackPose(u, -1, false);
        break;
      case 'attack3':
        this.attackPose(u, 1, true);
        break;
      case 'cast':
        this.castPose(u);
        break;
      case 'leap':
        this.leapPose(u);
        break;
      case 'dodge':
        this.dodgePose(u);
        break;
      case 'hurt':
        this.hurtPose(u);
        break;
      case 'happy':
        this.happyPose(u);
        break;
      case 'faint':
        this.faintPose(u);
        break;
    }
  }

  private windupPose(w: number): void {
    const t = this.time;
    if (this.style === 'owl') {
      this.plantMode = 'none';
      this.rigPos.y += 0.34 * w;
      this.rigPos.x += 0.01 * Math.sin(t * 7) * w;
      this.rigEuler.x += -0.12 * w;
      this.rigScale.y *= 1 + 0.05 * w;
      this.rigScale.x *= 1 + 0.03 * w;
      this.rigScale.z *= 1 + 0.03 * w;
      const quiver = 0.04 * Math.sin(t * 9) * w;
      const lz = 1.3 * w + quiver;
      const lz2 = 0.5 * w + quiver * 0.5;
      if (this.wingIdx.length === 2) {
        this.rotIdx(this.wingIdx[0][0], 0, -0.35 * w, lz);
        this.rotIdx(this.wingIdx[0][1], 0, -0.15 * w, lz2);
        this.rotIdx(this.wingIdx[1][0], 0, 0.35 * w, -lz);
        this.rotIdx(this.wingIdx[1][1], 0, 0.15 * w, -lz2);
      }
      this.rot('spine', -0.08 * w, 0, 0);
      this.rot('chest', -0.06 * w, 0, 0);
      this.rot('neck', -0.08 * w, 0, 0);
      this.rot('head', -0.1 * w, 0, 0);
      for (const side of ['L', 'R']) {
        this.rot(`fore${side}Upper`, 0.45 * w, 0, 0);
        this.rot(`fore${side}Lower`, 0.4 * w, 0, 0);
        this.rot(`hind${side}Upper`, 0.45 * w, 0, 0);
        this.rot(`hind${side}Lower`, 0.4 * w, 0, 0);
      }
      this.eyeOpen = 0.78;
      return;
    }
    if (this.style === 'mammoth') {
      const low = ss(0, 0.5, w);
      const roll = Math.sin(t * 5.6) * w;
      this.rigScale.y *= 1 - 0.07 * low;
      this.rigScale.x *= 1 + 0.04 * low;
      this.rigScale.z *= 1 + 0.03 * low;
      this.rigEuler.x += 0.05 * low;
      this.rot('spine', 0.08 * low, 0.12 * roll, 0);
      this.rot('chest', 0.05 * low, -0.1 * roll, 0);
      this.rot('neck', 0.14 * low, 0.16 * roll, 0);
      this.rot('head', 0.12 * low, -0.12 * roll, 0);
      this.rot('trunk1', 0.55 * low, 0.55 * roll, 0);
      this.rot('trunk2', -0.25 * low, 0.45 * roll, 0);
      this.rot('trunk3', -0.15 * low, 0.35 * roll, 0.1 * roll);
      this.rot('trunk4', 0.35 * low, 0.25 * roll, 0);
      for (const side of ['L', 'R']) {
        const sg = side === 'L' ? 1 : -1;
        this.rot(`fore${side}Upper`, -0.12 * low, 0, sg * 0.08 * low);
        this.rot(`fore${side}Lower`, 0.22 * low, 0, 0);
        this.rot(`hind${side}Upper`, -0.1 * low, 0, 0);
        this.rot(`hind${side}Lower`, 0.2 * low, 0, 0);
      }
      this.rot('earL1', 0.15 * low, 0, 0.1 * low);
      this.rot('earR1', 0.15 * low, 0, -0.1 * low);
      this.eyeOpen = 0.82;
      return;
    }
    if (this.style === 'queen') {
      const flow = Math.pow(Math.max(0, 1 - this.stillness), 1.5);
      this.plantMode = 'none';
      this.rigPos.y += 0.13 * w;
      this.rigEuler.x += -0.05 * w;
      this.rigScale.y *= 1 + 0.025 * w;
      this.rot('spine', -0.06 * w, 0, 0.02 * Math.sin(t * 4) * w);
      this.rot('chest', -0.05 * w, 0, 0);
      this.rot('neck', -0.04 * w, 0, 0);
      this.rot('head', -0.05 * w, 0.04 * Math.sin(t * 2) * w, 0);
      this.rot('foreRUpper', -0.35 * w, 0, 0.12 * w);
      this.rot('foreRLower', -0.25 * w, 0, 0);
      this.rot('foreRPaw', 0.25 * w, 0, 0);
      this.rot('foreLUpper', -0.25 * w, 0, -0.5 * w);
      this.rot('foreLLower', 0.2 * w, 0, 0);
      for (let k = 0; k < QUEEN_GOWN.length; k++) {
        const nm = QUEEN_GOWN[k];
        const gx = QUEEN_GOWN_X[k];
        const fl = (0.15 + 0.1 * flow) * w * (0.7 + 0.08 * Math.sin(t * 5 + k));
        this.rot(nm, nm.includes('F') ? -fl : nm.includes('B') ? fl : 0, 0, gx > 0 ? -fl * 0.8 : gx < 0 ? fl * 0.8 : 0);
      }
      this.queenShine = 0.2 * w;
      return;
    }
    if (this.style === 'toad') {
      // swells like a kettle coming to the boil, quivering with pent-up steam
      const puff = ss(0, 0.55, w);
      const tremble = 0.012 * Math.sin(t * 34) * puff;
      const sy = 1 + 0.24 * puff + tremble;
      const sx = 1 + 0.16 * puff + tremble * 0.6;
      this.rigScale.y *= sy;
      this.rigScale.x *= sx;
      this.rigScale.z *= sx;
      this.rigPos.z -= 0.03 * puff;
      this.rot('spine', -0.04 * puff, 0, 0.02 * Math.sin(t * 18) * puff);
      this.rot('chest', -0.03 * puff, 0, 0);
      this.rot('head', -0.1 * puff, 0, 0.03 * Math.sin(t * 20) * puff);
      this.rot('jaw', 0.12 * puff, 0, 0);
      for (const s of ['L', 'R']) {
        const sg = s === 'L' ? 1 : -1;
        this.rot(`fore${s}Upper`, 0, 0, sg * 0.14 * puff);
        this.rot(`fore${s}Lower`, 0.18 * puff, 0, 0);
        this.rot(`hind${s}Upper`, 0.1 * puff, 0, sg * 0.12 * puff);
        this.rot(`hind${s}Lower`, 0.16 * puff, 0, 0);
      }
      this.eyeOpen = 0.82;
      return;
    }
    if (this.style === 'titan') {
      // hunches over the curled fists, quivering before the slam
      const lift = ss(0, 0.5, w);
      const tremble = 0.018 * Math.sin(t * 8.5) * w;
      this.rigScale.y *= 1 - 0.06 * lift;
      this.rigScale.x *= 1 + 0.04 * lift;
      this.rigScale.z *= 1 + 0.025 * lift;
      this.rigEuler.x += 0.06 * lift;
      this.rot('spine', 0.08 * lift, 0, 0);
      this.rot('chest', 0.06 * lift, 0, 0);
      this.rot('neck', 0.1 * lift, 0, 0);
      this.rot('head', 0.08 * lift, 0.04 * Math.sin(t * 1.6) * lift, 0);
      this.rot('jaw', 0.12 * lift + 0.04 * Math.sin(t * 5) * lift, 0, 0);
      for (const side of ['L', 'R']) {
        const sg = side === 'L' ? 1 : -1;
        this.rot(`fore${side}Upper`, -0.42 * lift + tremble * sg, 0, sg * 0.12 * lift);
        this.rot(`fore${side}Lower`, 0.45 * lift, 0, 0);
        this.rot(`fore${side}Paw`, -0.12 * lift, 0, 0);
        this.rot(`hind${side}Upper`, 0.1 * lift, 0, 0);
        this.rot(`hind${side}Lower`, 0.2 * lift, 0, 0);
      }
      this.eyeOpen = 0.66;
      return;
    }
    if (this.style === 'warden') {
      // braces low while the club tail rises high behind him, quivering before the slam
      const lift = ss(0, 0.5, w);
      const tremble = 0.025 * Math.sin(t * 9.0) * w;
      this.rigScale.y *= 1 - 0.07 * lift;
      this.rigScale.x *= 1 + 0.04 * lift;
      this.rigScale.z *= 1 + 0.025 * lift;
      this.rigEuler.x += 0.08 * lift;
      this.rigPos.z += 0.07 * lift;
      this.rot('spine', 0.08 * lift, 0, 0);
      this.rot('chest', 0.06 * lift, 0, 0);
      this.rot('neck', 0.12 * lift, 0, 0);
      this.rot('head', 0.15 * lift, 0.04 * Math.sin(t * 1.6) * lift, 0);
      this.rot('jaw', 0.12 * lift + 0.04 * Math.sin(t * 5) * lift, 0, 0);
      for (const side of ['L', 'R']) {
        const sg = side === 'L' ? -1 : 1;
        this.rot(`fore${side}Upper`, -0.1 * lift, 0, sg * 0.1 * lift);
        this.rot(`fore${side}Lower`, 0.2 * lift, 0, 0);
        this.rot(`hind${side}Upper`, 0.12 * lift, 0, 0);
        this.rot(`hind${side}Lower`, 0.3 * lift, 0, 0);
      }
      this.tailCurl((1.3 + tremble) * lift);
      this.eyeOpen = 0.64;
      return;
    }
    if (this.style === 'stag') {
      const lift = ss(0, 0.55, w);
      const tremble = 0.015 * Math.sin(t * 8.5) * w;
      this.guardianRear(-(0.68 + tremble) * lift, lift);
      this.rot('spine', -0.08 * lift + 0.03 * Math.sin(t * 5), 0, 0);
      this.rot('chest', -0.06 * lift, 0, 0);
      this.rot('neck', -0.16 * lift, 0.05 * Math.sin(t * 1.4) * lift, 0);
      this.rot('head', -0.08 * lift, 0, 0);
      this.rot('jaw', 0.14 * lift + 0.05 * Math.sin(t * 4.5) * lift, 0, 0);
      this.rot('foreLUpper', 0, 0, -0.15 * lift);
      this.rot('foreRUpper', 0, 0, 0.15 * lift);
      const n = this.tailBones.length;
      for (let k = 0; k < n; k++) this.rotIdx(this.tailBones[k], 0.12 * lift, 0.06 * Math.sin(t * 3 - k) * lift, 0);
      this.eyeOpen = 0.62;
      return;
    }
    const breathe = Math.sin(t * 5.5) * 0.012;
    this.rigPos.z -= 0.1 * w;
    const sy = 1 - 0.09 * w + breathe;
    this.rigScale.y *= sy;
    this.rigScale.x *= 1 + 0.07 * w;
    this.rigScale.z *= 1 + 0.07 * w;
    this.rigEuler.x += -0.06 * w;
    this.rot('spine', 0.1 * w, 0.24 * w, 0);
    this.rot('chest', 0.08 * w, 0.28 * w, 0);
    this.rot('head', 0.16 * w, -0.26 * w, 0);
    this.rot('jaw', 0.08 * w, 0, 0);
    this.rot('hindLUpper', -0.24 * w, 0, 0);
    this.rot('hindRUpper', -0.24 * w, 0, 0);
    this.rot('hindLLower', 0.5 * w, 0, 0);
    this.rot('hindRLower', 0.5 * w, 0, 0);
    this.rot('foreLUpper', 0.16 * w, 0, 0);
    this.rot('foreRUpper', 0.16 * w, 0, 0);
    this.rot('foreLLower', 0.5 * w, 0, 0);
    this.rot('foreRLower', 0.5 * w, 0, 0);
    if (this.style === 'turtle' || this.style === 'mole') {
      for (const s of ['L', 'R']) {
        this.rot(`fore${s}Paw`, -0.66 * w, 0, 0);
        this.rot(`hind${s}Paw`, -0.26 * w, 0, 0);
      }
    }
    // tail raised & quivering with anticipation
    const n = this.tailBones.length;
    for (let k = 0; k < n; k++) {
      this.rotIdx(this.tailBones[k], -0.18 * w, Math.sin(t * 9 + k) * 0.06 * w, 0);
    }
  }

  private guardianRear(angle: number, air: number): void {
    const zp = -0.78;
    this.rigEuler.x += angle;
    const sn = Math.sin(angle),
      cs = Math.cos(angle);
    this.rigPos.y += zp * sn;
    this.rigPos.z += zp - zp * cs;
    this.rot('hindLUpper', 0.18 * air, 0, 0);
    this.rot('hindRUpper', 0.18 * air, 0, 0);
    this.rot('hindLLower', 0.32 * air, 0, 0);
    this.rot('hindRLower', 0.32 * air, 0, 0);
    this.rot('hindLPaw', -0.28 * air, 0, 0);
    this.rot('hindRPaw', -0.28 * air, 0, 0);
    this.rot('foreLUpper', -0.95 * air, 0, -0.12 * air);
    this.rot('foreRUpper', -0.95 * air, 0, 0.12 * air);
    this.rot('foreLLower', 1.35 * air, 0, 0);
    this.rot('foreRLower', 1.35 * air, 0, 0);
    this.rot('foreLPaw', 0.35 * air, 0, 0);
    this.rot('foreRPaw', 0.35 * air, 0, 0);
    this.plantMode = 'mesh';
  }

  private guardianCastPose(u: number): void {
    const releaseT = 0.45;
    const rearIn = ss(0, 0.4, u);
    const air = u < releaseT ? rearIn : rearIn * (1 - ss(releaseT, 0.56, u));
    const slam = u < releaseT ? 0 : bump(u, releaseT, 0.54, 0.85);
    const windup = u < releaseT ? 1 : 0;
    const angle = -0.72 * air + 0.16 * slam;
    this.guardianRear(angle, air);
    this.rot('foreLUpper', -0.45 * slam, 0, -0.1 * slam);
    this.rot('foreRUpper', -0.45 * slam, 0, 0.1 * slam);
    this.rot('foreLLower', 0.2 * slam, 0, 0);
    this.rot('foreRLower', 0.2 * slam, 0, 0);
    const sy = 1 + 0.09 * air - 0.12 * slam;
    this.rigScale.y *= sy;
    this.rigScale.x *= 1 - 0.04 * air + 0.08 * slam;
    this.rigScale.z *= 1 - 0.03 * air + 0.08 * slam;
    this.rot('spine', -0.14 * air + 0.2 * slam, 0, 0);
    this.rot('chest', -0.12 * air + 0.15 * slam, 0, 0);
    this.rot('neck', -0.2 * air + 0.34 * slam + 0.03 * Math.sin(this.time * 9) * windup, 0, 0);
    this.rot('head', -0.12 * air + 0.28 * slam, 0.08 * Math.sin(this.time * 6) * windup, 0);
    this.rot('jaw', 0.12 * air + 0.55 * air * windup + 0.62 * slam, 0, 0);
    const n = this.tailBones.length;
    for (let k = 0; k < n; k++) {
      this.rotIdx(this.tailBones[k], -0.16 * air + 0.15 * slam, 0, 0);
    }
  }

  private chargePose(elapsed: number, dt: number): void {
    const style = this.style;
    if (style === 'hare') {
      this.gaitPhase = elapsed * Math.PI * 2 * 2.8;
      this.computeHareBound(1);
      this.rigEuler.x += 0.08;
      this.eyeOpen = 0.85;
      return;
    }
    if (style === 'owl') {
      const t = this.time;
      this.plantMode = 'none';
      this.rigPos.y = 0.34 + 0.03 * Math.sin(t * 2);
      this.rigEuler.x += 0.32;
      this.wingPhase += dt * Math.PI * 2 * 1.8;
      const flap = Math.sin(this.wingPhase);
      const flap2 = Math.sin(this.wingPhase - 0.55);
      if (this.wingIdx.length === 2) {
        this.rotIdx(this.wingIdx[0][0], 0, -0.35 + 0.05 * flap, 0.95 + 0.2 * flap);
        this.rotIdx(this.wingIdx[0][1], 0, -0.1, 0.35 + 0.12 * flap2);
        this.rotIdx(this.wingIdx[1][0], 0, 0.35 - 0.05 * flap, -0.95 - 0.2 * flap);
        this.rotIdx(this.wingIdx[1][1], 0, 0.1, -0.35 - 0.12 * flap2);
      }
      this.rot('spine', 0.05, 0, 0);
      this.rot('head', 0.12, 0, 0);
      for (const side of ['L', 'R']) {
        this.rot(`fore${side}Upper`, 0.4, 0, 0);
        this.rot(`fore${side}Lower`, 0.3, 0, 0);
        this.rot(`hind${side}Upper`, 0.4, 0, 0);
        this.rot(`hind${side}Lower`, 0.3, 0, 0);
      }
      this.eyeOpen = 0.78;
      return;
    }
    if (style === 'mammoth') {
      const phi = elapsed * Math.PI * 2 * 2.1 + this.gaitPhase;
      const s = Math.sin(phi);
      const c = Math.cos(phi);
      const A = 0.58;
      for (let li = 0; li < 2; li++) {
        const side = li === 0 ? 'L' : 'R';
        const sn = li === 0 ? s : -s;
        const cs = li === 0 ? c : -c;
        const upper = -A * sn;
        const lift = 0.7 * Math.pow(Math.max(0, cs), 1.2);
        this.rot(`fore${side}Upper`, upper, 0, 0);
        this.rot(`fore${side}Lower`, lift, 0, 0);
        this.rot(`fore${side}Paw`, -(upper + lift) * 0.5, 0, 0);
        this.rot(`hind${side}Upper`, upper, 0, 0);
        this.rot(`hind${side}Lower`, lift, 0, 0);
        this.rot(`hind${side}Paw`, -(upper + lift) * 0.5, 0, 0);
      }
      this.rigPos.y += 0.04 * Math.abs(s) * (this.height / 1.5);
      this.plantLift = this.rigPos.y;
      const sq = 0.03 * Math.cos(2 * phi);
      this.rigScale.y *= 1 - sq;
      this.rigScale.x *= 1 + 0.025;
      this.rigScale.z *= 1 + 0.03;
      this.rigEuler.x += 0.1;
      this.rigPos.x += 0.035 * s * (this.height / 1.5);
      this.rot('spine', 0.08 + 0.03 * Math.sin(2 * phi), 0.07 * s, 0.05 * s);
      this.rot('chest', 0.06, -0.07 * s, 0);
      this.rot('neck', 0.14, 0, 0);
      this.rot('head', 0.08, 0.05 * s, 0);
      this.rot('jaw', 0.08, 0, 0);
      this.rot('trunk1', 0.25, 0.18 * s, 0);
      this.rot('trunk2', 0.16, 0.16 * Math.sin(phi - 0.6), 0);
      this.rot('trunk3', 0.1, 0.12 * Math.sin(phi - 1.0), 0);
      this.rot('trunk4', 0.05, 0.1 * Math.sin(phi - 1.4), 0);
      this.rot('earL1', 0.18, 0, 0.12);
      this.rot('earR1', 0.18, 0, -0.12);
      this.eyeOpen = 0.82;
      return;
    }
    if (style === 'queen') {
      const t = this.time;
      const flow = Math.pow(Math.max(0, 1 - this.stillness), 1.5);
      this.plantMode = 'none';
      this.rigPos.y += 0.2 + 0.03 * Math.sin(t * 2);
      this.rigEuler.x += 0.2;
      this.rigPos.z -= 0.04;
      this.rot('spine', 0.06, 0, 0);
      this.rot('chest', 0.04, 0, 0);
      this.rot('neck', -0.08, 0, 0);
      this.rot('head', -0.1, 0, 0);
      for (let i = 0; i < 2; i++) {
        const side = HAIR_SIDES[i];
        const amp = 0.12 + 0.1 * flow;
        this.rot(`hair${side}1`, 0.2 + amp * 0.3 * Math.sin(t * 3 + i), 0, 0.05);
        this.rot(`hair${side}2`, 0.35 + amp * 0.5 * Math.sin(t * 3 - 0.5 + i), 0, 0.1);
        this.rot(`hair${side}3`, 0.45 + amp * 0.6 * Math.sin(t * 3 - 1 + i), 0, 0.12);
      }
      this.rot('hairB1', 0.3, 0, 0);
      this.rot('hairB2', 0.45, 0, 0);
      this.rot('hairB3', 0.55, 0, 0);
      for (let k = 0; k < QUEEN_GOWN.length; k++) {
        const nm = QUEEN_GOWN[k];
        const gx = QUEEN_GOWN_X[k];
        const fl = 0.16 + 0.08 * flow * Math.sin(t * 3 + k * 0.6);
        this.rot(
          nm,
          nm.includes('F') ? 0.18 + fl * 0.3 : nm.includes('B') ? -0.2 - fl * 0.3 : 0,
          0,
          gx > 0 ? 0.12 : gx < 0 ? -0.12 : 0
        );
      }
      this.rot('foreRUpper', -0.2, 0, 0.05);
      this.rot('foreRLower', -0.1, 0, 0);
      this.rot('foreRPaw', 0.2, 0, 0);
      this.rot('foreLUpper', 0.1, 0, -0.25);
      this.eyeOpen = 1;
      return;
    }
    if (style === 'hop' || style === 'toad') {
      this.hopPhase += dt * 3.6;
      this.hopPhase -= Math.floor(this.hopPhase);
      this.computeHopBase(1);
      this.rigPos.y += 0.05;
      this.rot('head', 0.22, 0, 0);
      this.rigEuler.x += 0.16;
      return;
    }
    if (style === 'float') {
      this.wingPhase += dt * Math.PI * 2 * 11;
      this.rigPos.y = 0.16;
      this.rigEuler.x += 0.35;
      const flap = Math.sin(this.wingPhase);
      if (this.earIdx.length === 2) {
        this.rotIdx(this.earIdx[0][0], 0, 0, -0.25 - 0.35 * flap);
        this.rotIdx(this.earIdx[0][1], 0, 0, -0.45 * Math.sin(this.wingPhase - 0.6));
        this.rotIdx(this.earIdx[1][0], 0, 0, 0.25 + 0.35 * flap);
        this.rotIdx(this.earIdx[1][1], 0, 0, 0.45 * Math.sin(this.wingPhase - 0.6));
      }
      this.rot('foreLUpper', 0.5, 0, -0.2);
      this.rot('foreRUpper', 0.5, 0, 0.2);
      this.rot('hindLUpper', 0.5, 0, 0);
      this.rot('hindRUpper', 0.5, 0, 0);
      this.rot('head', 0.1, 0, 0);
      return;
    }
    if (style === 'bat') {
      // flat fast dive, wings swept back along the body
      const speed = Math.PI * 2 * 7.5;
      this.wingPhase += dt * speed;
      this.rigPos.y = 0.34;
      this.rigEuler.x += 1.02;
      const vip = Math.sin(this.wingPhase) * 0.05;
      if (this.wingIdx.length === 2) {
        this.rotIdx(this.wingIdx[0][0], 0, 1.05, -0.18 + vip);
        this.rotIdx(this.wingIdx[0][1], 0, 0.35, -0.12 + vip);
        this.rotIdx(this.wingIdx[1][0], 0, -1.05, 0.18 - vip);
        this.rotIdx(this.wingIdx[1][1], 0, -0.35, 0.12 - vip);
      }
      this.rot('head', 0.18, 0, 0);
      this.rot('neck', 0.12, 0, 0);
      this.rot('spine', 0.05, 0, 0);
      this.rot('foreLUpper', 0.85, 0, -0.25);
      this.rot('foreRUpper', 0.85, 0, 0.25);
      this.rot('foreLLower', 0.2, 0, 0);
      this.rot('foreRLower', 0.2, 0, 0);
      this.rot('hindLUpper', 0.75, 0, 0);
      this.rot('hindRUpper', 0.75, 0, 0);
      this.rot('hindLLower', 0.25, 0, 0);
      this.rot('hindRLower', 0.25, 0, 0);
      const n = this.tailBones.length;
      for (let k = 0; k < n; k++) this.rotIdx(this.tailBones[k], -0.25, 0, 0);
      this.eyeOpen = 0.72;
      return;
    }
    if (style === 'turtle') {
      // closed shell spins flat like a top: limbs, head and tail retract inside
      const tuck = this.rollBlend;
      const spin = elapsed * Math.PI * 2 * 3.1;
      this.plantMode = 'mesh';
      this.plantPose = true;
      this.rigEuler.y += spin;
      this.rigPos.y += 0.014 * Math.sin(elapsed * 14);
      const keep = 1 - 0.985 * tuck;
      for (let si = 0; si < 2; si++) {
        const s = si === 0 ? 'L' : 'R';
        this.scaleBone(`fore${s}Upper`, keep);
        this.scaleBone(`hind${s}Upper`, keep);
      }
      this.scaleBone('neck', keep);
      this.scaleBone('tail1', keep);
      this.rigScale.y *= 1 - 0.05 * tuck;
      this.rigScale.x *= 1 + 0.035 * tuck;
      this.rigScale.z *= 1 + 0.035 * tuck;
      this.eyeOpen = 1 - 0.96 * tuck;
      return;
    }
    if (style === 'warden') {
      // tucked roll: limbs collapse, bands close and the ball mesh takes over spinning in place
      const tuck = this.rollBlend;
      const spin = elapsed * Math.PI * 2 * 1.15;
      this.plantMode = 'none';
      this.rigEuler.x += spin;
      const pivotY = WARDEN_BALL_CENTER_Y;
      const cs = Math.cos(spin);
      const sn = Math.sin(spin);
      this.rigPos.y += pivotY * (1 - cs);
      this.rigPos.z += -pivotY * sn;
      const keep = 1 - 0.98 * tuck;
      for (let si = 0; si < 2; si++) {
        const s = si === 0 ? 'L' : 'R';
        this.scaleBone(`fore${s}Upper`, keep);
        this.scaleBone(`hind${s}Upper`, keep);
      }
      this.scaleBone('neck', keep);
      this.scaleBone('tail1', keep);
      this.scaleBone('root', Math.max(0.004, 1 - 0.996 * tuck));
      this.rot('spine', 0.28 * tuck, 0, 0);
      this.rot('chest', 0.2 * tuck, 0, 0);
      this.rot('neck', 0.5 * tuck, 0, 0);
      this.rot('head', 0.35 * tuck, 0, 0);
      for (let si = 0; si < 2; si++) {
        const s = si === 0 ? 'L' : 'R';
        this.rot(`fore${s}Upper`, -0.9 * tuck, 0, 0);
        this.rot(`fore${s}Lower`, 1.75 * tuck, 0, 0);
        this.rot(`hind${s}Upper`, 0.55 * tuck, 0, 0);
        this.rot(`hind${s}Lower`, 1.5 * tuck, 0, 0);
      }
      for (let k = 0; k < this.tailBones.length; k++) this.rotIdx(this.tailBones[k], 0.42 * tuck, 0, 0);
      this.eyeOpen = 1 - 0.96 * tuck;
      return;
    }
    if (style === 'mole') {
      // low digging scurry: crouched run with claws churning
      const freq = 4.4;
      const phi = elapsed * Math.PI * 2 * freq + this.gaitPhase;
      const s = Math.sin(phi);
      const c = Math.cos(phi);
      const A = 0.72;
      for (let li = 0; li < 2; li++) {
        const side = li === 0 ? 'L' : 'R';
        const sign = li === 0 ? 1 : -1;
        const p = sign * s;
        const cs = li === 0 ? c : -c;
        const upper = -A * p;
        const lift = 0.95 * Math.pow(Math.max(0, cs), 1.2);
        this.rot(`hind${side}Upper`, upper, 0, 0);
        this.rot(`hind${side}Lower`, lift, 0, 0);
        this.rot(`hind${side}Paw`, -(upper + lift), 0, 0);
        this.rot(`fore${side}Upper`, 0.85 + 0.55 * p, 0, -0.18 * sign);
        this.rot(`fore${side}Lower`, 0.45 - 0.35 * p, 0, 0);
        this.rot(`fore${side}Paw`, 0.25 + 0.3 * p, 0, 0);
      }
      const theta = A * s * 0.5;
      this.rigPos.y += -this.bipedLegH * (1 - Math.cos(theta));
      this.rigEuler.x += 0.4;
      this.rigEuler.z += 0.07 * s;
      this.rigScale.y *= 0.86 + 0.02 * Math.cos(2 * phi);
      this.rigScale.z *= 1.08;
      this.rigScale.x *= 1.04;
      this.rot('hips', 0, 0.1 * s, 0.05 * s);
      this.rot('spine', 0.28, -0.08 * s, 0);
      this.rot('chest', 0.18, -0.1 * s, 0);
      this.rot('neck', 0.18, 0, 0);
      this.rot('head', 0.16, 0.06 * s, 0);
      this.rot('jaw', 0.12, 0, 0);
      const n = this.tailBones.length;
      for (let k = 0; k < n; k++)
        this.rotIdx(this.tailBones[k], -0.12 - 0.05 * Math.sin(phi - k * 0.4), 0.12 * Math.sin(phi - k * 0.5), 0);
      this.eyeOpen = 0.68;
      return;
    }
    if (style === 'titan') {
      // heavy knuckle gallop, head lowered and shoulders rolling
      const freq = 2.0;
      const phi = elapsed * Math.PI * 2 * freq + this.gaitPhase;
      const s = Math.sin(phi);
      const c = Math.cos(phi);
      const A = 0.62;
      for (let li = 0; li < 2; li++) {
        const side = li === 0 ? 'L' : 'R';
        const sn = li === 0 ? s : -s;
        const cs = li === 0 ? c : -c;
        const upper = -A * sn;
        const lift = 0.8 * Math.pow(Math.max(0, cs), 1.2);
        this.rot(`fore${side}Upper`, upper - 0.12, 0, 0);
        this.rot(`fore${side}Lower`, lift + 0.18, 0, 0);
        this.rot(`fore${side}Paw`, -(upper + lift) * 0.5, 0, 0);
        this.rot(`hind${side}Upper`, upper * 0.9, 0, 0);
        this.rot(`hind${side}Lower`, lift, 0, 0);
        this.rot(`hind${side}Paw`, -(upper + lift) * 0.5, 0, 0);
      }
      const sq = 0.03 * Math.cos(2 * phi);
      this.rigScale.y *= 1 - sq;
      this.rigScale.x *= 1 + 0.025;
      this.rigScale.z *= 1 + 0.03;
      this.rigEuler.x += 0.16;
      this.rigPos.x += 0.04 * s * (this.height / 4.4);
      this.rot('spine', 0.16 + 0.03 * Math.sin(2 * phi), 0.07 * s, 0.04 * s);
      this.rot('chest', 0.12, -0.07 * s, 0);
      this.rot('neck', 0.26, 0, 0);
      this.rot('head', 0.14, 0.05 * s, 0);
      this.rot('jaw', 0.12, 0, 0);
      this.eyeOpen = 0.78;
      return;
    }
    const isBiped = style === 'biped' || style === 'drake';
    const freq = isBiped ? 3.3 : style === 'stag' ? 2.4 : style === 'fox' ? 3.6 : style === 'bulldog' ? 2.8 : 3.2;
    const phi = elapsed * Math.PI * 2 * freq + this.gaitPhase;
    const s = Math.sin(phi);
    const c = Math.cos(phi);
    const A = isBiped ? 0.62 : style === 'stag' ? 0.86 : 0.72;
    for (let li = 0; li < 2; li++) {
      const side = li === 0 ? 'L' : 'R';
      const sn = li === 0 ? s : -s;
      const cs = li === 0 ? c : -c;
      const upper = -A * sn;
      const lift = 0.85 * Math.pow(Math.max(0, cs), 1.2);
      this.rot(`fore${side}Upper`, upper, 0, 0);
      this.rot(`fore${side}Lower`, lift, 0, 0);
      this.rot(`fore${side}Paw`, -(upper + lift) * 0.5, 0, 0);
      this.rot(`hind${side}Upper`, upper * (isBiped ? 0.85 : 1), 0, 0);
      this.rot(`hind${side}Lower`, lift, 0, 0);
      this.rot(`hind${side}Paw`, -(upper + lift) * 0.5, 0, 0);
    }
    this.rigPos.y += 0.035 * Math.abs(Math.sin(phi)) * (this.height / 1.5);
    this.plantLift = this.rigPos.y;
    this.rigEuler.x += isBiped ? 0.06 : 0.02;
    const sq = 0.03 * Math.cos(2 * phi);
    this.rigScale.y *= 1 - sq;
    this.rigScale.x *= 1 + 0.025;
    this.rigScale.z *= 1 + 0.03;
    if (isBiped) {
      this.rot('spine', 0.2, 0.08 * s, 0);
      this.rot('chest', 0.16, -0.1 * s, 0);
      this.rot('head', 0.14, 0, 0);
      this.rot('foreLUpper', 0.55 + 0.2 * s, 0, -0.15);
      this.rot('foreRUpper', 0.55 - 0.2 * s, 0, 0.15);
    } else if (style === 'stag') {
      // head down, antlers lowered forward like a charging bull
      this.rigEuler.x += 0.06;
      this.rot('spine', 0.12 + 0.03 * Math.sin(2 * phi), 0.06 * s, 0);
      this.rot('chest', 0.1, -0.06 * s, 0);
      this.rot('neck', 0.46, 0, 0);
      this.rot('head', 0.4, 0, 0);
      this.rot('antlerL', 0.34, 0, 0);
      this.rot('antlerR', 0.34, 0, 0);
      this.rot('jaw', 0.12, 0, 0);
      const n = this.tailBones.length;
      for (let k = 0; k < n; k++)
        this.rotIdx(this.tailBones[k], -0.08 - 0.05 * Math.sin(phi - k * 0.4), 0.1 * Math.sin(phi - k * 0.5), 0);
      this.eyeOpen = 0.82;
    } else {
      this.rot('neck', 0.3, 0, 0);
      this.rot('head', 0.26, 0, 0);
      this.rot('spine', 0.06 + 0.03 * Math.sin(2 * phi), 0.08 * s, 0);
      this.rot('chest', 0.05, -0.08 * s, 0);
      const n = this.tailBones.length;
      for (let k = 0; k < n; k++)
        this.rotIdx(this.tailBones[k], -0.06 - 0.04 * Math.sin(phi - k * 0.4), 0.1 * Math.sin(phi - k * 0.5), 0);
    }
    if (style !== 'stag') this.eyeOpen = 0.75;
  }

  private stunPose(t: number): void {
    const hScale = this.height / 1.5;
    if (this.style === 'owl') {
      const w = clamp01(t / 0.25);
      this.plantMode = 'soles';
      const jitter = Math.sin(t * 9.5) * 0.015 * w;
      this.rigScale.x *= 1 + 0.11 * w + jitter;
      this.rigScale.z *= 1 + 0.1 * w;
      this.rigScale.y *= 1 - 0.1 * w;
      this.rigPos.x += 0.025 * Math.sin(t * 2.6) * w;
      this.rigEuler.z += 0.07 * Math.sin(t * 4.2) * w;
      this.rot('spine', 0.06 * Math.sin(t * 3.2) * w, 0.06 * Math.sin(t * 2.4) * w, 0);
      this.rot('neck', 0.1 * w, 0.1 * Math.sin(t * 3) * w, 0);
      this.rot(
        'head',
        0.12 * w + 0.12 * Math.sin(t * 4.6) * w,
        0.22 * Math.sin(t * 3.6 + 0.7) * w,
        0.2 * Math.cos(t * 4.1) * w
      );
      const ruffle = Math.sin(t * 11) * 0.06 * w;
      if (this.wingIdx.length === 2) {
        const lz = 0.3 * w + ruffle;
        const lz2 = 0.12 * w + ruffle * 0.6;
        this.rotIdx(this.wingIdx[0][0], 0, -0.12 * w, lz);
        this.rotIdx(this.wingIdx[0][1], 0, 0, lz2);
        this.rotIdx(this.wingIdx[1][0], 0, 0.12 * w, -lz);
        this.rotIdx(this.wingIdx[1][1], 0, 0, -lz2);
      }
      for (const side of ['L', 'R']) {
        const sg = side === 'L' ? 1 : -1;
        this.rot(`fore${side}Upper`, 0.08 * w, 0, sg * 0.18 * w);
        this.rot(`fore${side}Lower`, 0.2 * w, 0, 0);
        this.rot(`hind${side}Upper`, -0.1 * w, 0, sg * 0.12 * w);
        this.rot(`hind${side}Lower`, 0.2 * w, 0, 0);
      }
      this.crossEye = w;
      this.eyeOpen = 0.85;
      return;
    }
    if (this.style === 'mammoth') {
      this.rigPos.x += 0.035 * Math.sin(t * 2.6) * (this.height / 2);
      this.rigEuler.z += 0.07 * Math.sin(t * 3.3);
      this.rigEuler.x += 0.04 * Math.sin(t * 2.2);
      this.rigScale.y *= 0.96;
      this.rot('spine', 0.05 * Math.sin(t * 2.5), 0.08 * Math.sin(t * 2.0), 0.07 * Math.sin(t * 3.1));
      this.rot('chest', 0.03 * Math.sin(t * 2.5 + 0.4), 0.05 * Math.sin(t * 2.0), 0.04 * Math.sin(t * 3.1));
      this.rot('neck', 0.14 + 0.1 * Math.sin(t * 2.4), 0.2 * Math.sin(t * 2.1 + 0.5), 0.1 * Math.sin(t * 2.7));
      this.rot('head', 0.14 + 0.12 * Math.sin(t * 2.8), 0.32 * Math.sin(t * 2.3 + 0.7), 0.26 * Math.cos(t * 2.6));
      this.rot('jaw', 0.14 + 0.05 * Math.sin(t * 2.2), 0, 0);
      this.rot('trunk1', 0.3 + 0.08 * Math.sin(t * 2.6), 0.24 * Math.sin(t * 2.1), 0);
      this.rot('trunk2', 0.22 + 0.1 * Math.sin(t * 2.6 - 0.6), 0.2 * Math.sin(t * 2.1 - 0.5), 0);
      this.rot('trunk3', 0.12 + 0.1 * Math.sin(t * 2.6 - 1.1), 0.16 * Math.sin(t * 2.1 - 1), 0);
      this.rot('trunk4', 0.05 + 0.08 * Math.sin(t * 2.6 - 1.6), 0.12 * Math.sin(t * 2.1 - 1.4), 0);
      this.rot('earL1', 0.2, 0, 0.14);
      this.rot('earR1', 0.2, 0, -0.14);
      for (const side of ['L', 'R']) {
        const sg = side === 'L' ? 1 : -1;
        this.rot(`fore${side}Upper`, 0.08 * Math.sin(t * 2.6), 0, sg * 0.1);
        this.rot(`hind${side}Upper`, -0.06 * Math.sin(t * 2.6), 0, sg * 0.08);
      }
      this.eyeOpen = 0.36 + 0.08 * Math.sin(t * 3.4);
      return;
    }
    if (this.style === 'queen') {
      this.plantMode = 'none';
      const droop = Math.min(1, t / 0.35);
      this.rigPos.y += -0.06 * droop;
      this.rigEuler.x += 0.16 * droop;
      this.rigEuler.z += 0.07 * Math.sin(t * 1.5) * droop;
      this.rigScale.y *= 1 - 0.03 * droop;
      this.rot('spine', 0.14 * droop, 0, 0.04 * Math.sin(t * 1.6) * droop);
      this.rot('chest', 0.12 * droop, 0, 0);
      this.rot('neck', 0.16 * droop, 0.05 * Math.sin(t * 1.3) * droop, 0);
      this.rot(
        'head',
        0.14 * droop + 0.05 * Math.sin(t * 1.8) * droop,
        0.08 * Math.sin(t * 1.2) * droop,
        0.04 * Math.sin(t * 1.5) * droop
      );
      const hand = ss(0, 0.35, t);
      this.rot('foreLUpper', -0.25 * hand, 0, 2.35 * hand);
      this.rot('foreLLower', 0, 0, -0.95 * hand);
      this.rot('foreLPaw', 0, 0, -0.35 * hand);
      this.rot('foreRUpper', 0.12 * droop, 0, 0.1 * droop);
      this.rot('foreRLower', 0.15 * droop, 0, 0);
      for (let i = 0; i < 2; i++) {
        const side = HAIR_SIDES[i];
        const sg = HAIR_SIGNS[i];
        this.rot(`hair${side}1`, 0.1 * droop, 0, sg * 0.1 * droop);
        this.rot(`hair${side}2`, 0.14 * droop, 0, sg * 0.12 * droop);
        this.rot(`hair${side}3`, 0.18 * droop, 0, sg * 0.1 * droop);
      }
      this.rot('hairB1', 0.15 * droop, 0, 0);
      this.rot('hairB2', 0.2 * droop, 0, 0);
      this.rot('hairB3', 0.25 * droop, 0, 0);
      for (let k = 0; k < QUEEN_GOWN.length; k++) {
        const nm = QUEEN_GOWN[k];
        const gx = QUEEN_GOWN_X[k];
        const sag = 0.1 * droop;
        this.rot(
          nm,
          nm.includes('F') ? sag : nm.includes('B') ? -sag : 0,
          0,
          gx > 0 ? -sag * 0.6 : gx < 0 ? sag * 0.6 : 0
        );
      }
      this.eyeOpen = 1;
      return;
    }
    if (this.style === 'titan') {
      // sits back on his haunches, arms slack, head lolling dazedly
      this.plantMode = 'mesh';
      this.plantPose = true;
      this.rigEuler.x -= 0.48;
      this.rigPos.z -= 0.16;
      this.rigPos.x += 0.05 * Math.sin(t * 2.1) * (hScale * 0.55);
      this.rigEuler.z += 0.08 * Math.sin(t * 2.6);
      this.rigScale.y *= 0.78;
      this.rigScale.x *= 1.08;
      this.rigScale.z *= 1.05;
      this.rot('spine', 0.06 + 0.05 * Math.sin(t * 2.2), 0.08 * Math.sin(t * 1.8), 0.07 * Math.sin(t * 2.7));
      this.rot('chest', 0.05 + 0.04 * Math.sin(t * 2.2 + 0.4), 0.05 * Math.sin(t * 1.8), 0.04 * Math.sin(t * 2.7));
      this.rot('neck', 0.24 + 0.12 * Math.sin(t * 2.3), 0.22 * Math.sin(t * 2.0 + 0.5), 0.12 * Math.sin(t * 2.5));
      this.rot('head', 0.26 + 0.16 * Math.sin(t * 2.7), 0.38 * Math.sin(t * 2.2 + 0.7), 0.3 * Math.cos(t * 2.5));
      this.rot('jaw', 0.2 + 0.08 * Math.sin(t * 2.2), 0, 0);
      for (let si = 0; si < 2; si++) {
        const s = si === 0 ? 'L' : 'R';
        const sg = si === 0 ? 1 : -1;
        this.rot(`fore${s}Upper`, -0.22 + 0.09 * Math.sin(t * 2.2 + si * 1.4), 0, sg * 0.3);
        this.rot(`fore${s}Lower`, 0.55 + 0.06 * Math.sin(t * 2.2 + si), 0, 0);
        this.rot(`fore${s}Paw`, -0.2, 0, 0);
        this.rot(`hind${s}Upper`, -1.0, 0, sg * 0.22);
        this.rot(`hind${s}Lower`, 1.85, 0, 0);
        this.rot(`hind${s}Paw`, -0.6, 0, 0);
      }
      this.eyeOpen = 0.34 + 0.08 * Math.sin(t * 3.6);
      return;
    }
    if (this.style === 'warden') {
      // heavy slow wobble, the great head swaying under the brow
      this.rigPos.x += 0.055 * Math.sin(t * 2.35) * hScale;
      this.rigEuler.z += 0.09 * Math.sin(t * 3.0);
      this.rigEuler.x += 0.035 * Math.sin(t * 2.1);
      this.rigScale.y *= 0.97;
      this.rot('spine', 0.05 * Math.sin(t * 2.4), 0.08 * Math.sin(t * 1.9), 0.07 * Math.sin(t * 3.0));
      this.rot('chest', 0.03 * Math.sin(t * 2.4 + 0.4), 0.05 * Math.sin(t * 1.9), 0.04 * Math.sin(t * 3.0));
      this.rot('neck', 0.14 + 0.1 * Math.sin(t * 2.3), 0.22 * Math.sin(t * 2.05 + 0.5), 0.12 * Math.sin(t * 2.6));
      this.rot('head', 0.12 + 0.12 * Math.sin(t * 2.7), 0.36 * Math.sin(t * 2.25 + 0.7), 0.3 * Math.cos(t * 2.55));
      this.rot('jaw', 0.14 + 0.06 * Math.sin(t * 2.2), 0, 0);
      this.rot('foreLUpper', 0.07 * Math.sin(t * 2.4), 0, -0.1);
      this.rot('foreRUpper', -0.07 * Math.sin(t * 2.4), 0, 0.1);
      this.rot('hindLUpper', -0.05 * Math.sin(t * 2.4), 0, -0.08);
      this.rot('hindRUpper', 0.05 * Math.sin(t * 2.4), 0, 0.08);
      for (let k = 0; k < this.tailBones.length; k++) {
        this.rotIdx(this.tailBones[k], 0.14, 0.16 * Math.sin(t * 1.8 - k * 0.7), 0);
      }
      this.eyeOpen = 0.34 + 0.08 * Math.sin(t * 3.6);
      return;
    }
    this.rigPos.x += 0.045 * Math.sin(t * 3.4) * hScale;
    this.rigEuler.z += 0.1 * Math.sin(t * 5.2) * hScale;
    this.rigEuler.x += 0.05 * Math.sin(t * 3.1);
    this.rigScale.y *= 0.97;
    this.rot('spine', 0.06 * Math.sin(t * 3.4), 0.1 * Math.sin(t * 2.6), 0.08 * Math.sin(t * 5.2));
    this.rot('neck', 0.1 + 0.08 * Math.sin(t * 4), 0.12 * Math.sin(t * 3.3), 0);
    this.rot('head', 0.16 + 0.14 * Math.sin(t * 5.4), 0.25 * Math.sin(t * 4.1 + 0.7), 0.28 * Math.cos(t * 4.6));
    this.rot('jaw', 0.12 + 0.06 * Math.sin(t * 4), 0, 0);
    // droopy ears
    if (this.earIdx.length === 2) {
      this.rotIdx(this.earIdx[0][0], 0.35, 0, -0.45);
      this.rotIdx(this.earIdx[0][1], 0.25, 0, -0.25);
      this.rotIdx(this.earIdx[1][0], 0.35, 0, 0.45);
      this.rotIdx(this.earIdx[1][1], 0.25, 0, 0.25);
    }
    // limp tail
    const n = this.tailBones.length;
    for (let k = 0; k < n; k++) this.rotIdx(this.tailBones[k], 0.14, 0.1 * Math.sin(t * 2.2 - k * 0.6), 0);
    // wobbling legs
    this.rot('foreLUpper', 0.08 * Math.sin(t * 3.4), 0, -0.1);
    this.rot('foreRUpper', -0.08 * Math.sin(t * 3.4), 0, 0.1);
    this.rot('hindLUpper', -0.06 * Math.sin(t * 3.4), 0, -0.08);
    this.rot('hindRUpper', 0.06 * Math.sin(t * 3.4), 0, 0.08);
    this.eyeOpen = 0.38 + 0.1 * Math.sin(t * 5);
  }

  private wardenTailSlam(u: number): void {
    const lift = ss(0, 0.38, u);
    const drop = u < 0.38 ? 0 : ss(0.38, 0.46, u);
    const recover = u < 0.52 ? 0 : ss(0.55, 0.95, u);
    const curl = 1.34 * lift * (1 - drop) - 0.26 * drop * (1 - recover);
    const impact = bump(u, 0.4, 0.47, 0.68);
    const up = lift * (1 - drop);
    const slam = drop * (1 - recover);
    this.rigScale.y *= 1 - 0.08 * up + 0.03 * impact;
    this.rigScale.x *= 1 + 0.04 * up - 0.015 * impact;
    this.rigScale.z *= 1 + 0.03 * up;
    this.rigEuler.x += 0.08 * up - 0.1 * slam;
    this.rigPos.z += 0.06 * up - 0.1 * slam;
    this.rot('spine', 0.09 * up + 0.1 * impact, 0, 0);
    this.rot('chest', 0.06 * up + 0.06 * impact, 0, 0);
    this.rot('neck', 0.14 * up - 0.08 * impact, 0, 0);
    this.rot('head', 0.1 * up - 0.16 * impact, 0, 0);
    this.rot('jaw', 0.16 * up + 0.35 * impact, 0, 0);
    for (const side of ['L', 'R']) {
      const sg = side === 'L' ? -1 : 1;
      this.rot(`fore${side}Upper`, -0.1 * up, 0, sg * 0.09 * up);
      this.rot(`fore${side}Lower`, 0.2 * up + 0.22 * impact, 0, 0);
      this.rot(`hind${side}Upper`, 0.12 * up, 0, 0);
      this.rot(`hind${side}Lower`, 0.28 * up + 0.24 * impact, 0, 0);
    }
    this.tailCurl(curl);
    this.eyeOpen = 0.68 + 0.32 * impact;
  }

  private titanAttackPose(u: number, side: number, big: boolean): void {
    const sideName = side > 0 ? 'R' : 'L';
    const other = side > 0 ? 'L' : 'R';
    const raise = ss(0, 0.28, u) * (1 - ss(0.28, 0.38, u));
    const slam = ss(0.3, 0.4, u) * (1 - ss(0.46, 0.95, u));
    const sy = 1 + 0.07 * raise - 0.15 * slam;
    this.rigScale.y *= sy;
    this.rigScale.x *= (1 / Math.sqrt(sy)) * (1 + 0.06 * slam);
    this.rigScale.z *= (1 / Math.sqrt(sy)) * (1 + 0.04 * slam);
    this.rigEuler.x += -0.12 * raise + 0.26 * slam;
    this.rigPos.z += -0.06 * raise + (big ? 0.32 : 0.24) * slam;
    this.rot('spine', 0.14 * raise + 0.12 * slam, big ? 0 : 0.12 * slam * side, 0);
    this.rot('chest', 0.1 * raise + 0.08 * slam, big ? 0 : -0.1 * slam * side, 0);
    this.rot('neck', -0.12 * raise + 0.2 * slam, 0, 0);
    this.rot('head', -0.16 * raise + 0.16 * slam, 0, 0);
    this.rot('jaw', 0.14 * raise + 0.6 * slam * (big ? 1.15 : 1), 0, 0);
    if (big) {
      for (const s of ['L', 'R']) {
        const sg = s === 'L' ? 1 : -1;
        // both fists hoisted high above the crown before the double slam
        this.rot(`fore${s}Upper`, -2.35 * raise - 0.78 * slam, 0, sg * 0.26 * raise);
        this.rot(`fore${s}Lower`, 1.0 * raise + 0.14 * slam, 0, 0);
        this.rot(`fore${s}Paw`, -0.18 * raise + 0.22 * slam, 0, 0);
        this.rot(`hind${s}Upper`, 0.12 * raise + 0.14 * slam, 0, 0);
        this.rot(`hind${s}Lower`, 0.2 * raise + 0.22 * slam, 0, 0);
      }
    } else {
      this.rot(`fore${sideName}Upper`, -1.9 * raise - 0.78 * slam, 0, side * 0.22 * raise);
      this.rot(`fore${sideName}Lower`, 0.8 * raise + 0.14 * slam, 0, 0);
      this.rot(`fore${sideName}Paw`, -0.24 * raise + 0.22 * slam, 0, 0);
      this.rot(`fore${other}Upper`, -0.14 * raise + 0.12 * slam, 0, 0);
      this.rot(`fore${other}Lower`, 0.26 * raise + 0.2 * slam, 0, 0);
      this.rot('hindLUpper', 0.08 * raise + 0.12 * slam, 0, 0);
      this.rot('hindRUpper', 0.08 * raise + 0.12 * slam, 0, 0);
      this.rot('hindLLower', 0.15 * raise + 0.2 * slam, 0, 0);
      this.rot('hindRLower', 0.15 * raise + 0.2 * slam, 0, 0);
    }
    this.eyeOpen = 0.72 + 0.28 * slam;
  }

  /** The arms are too short to swipe with: rears back, then snaps its head forward and spits. */
  private drakeSpitPose(u: number, side: number, big: boolean): void {
    const k = big ? 1.35 : 1;
    const ant = ss(0, 0.28, u) * (1 - ss(0.28, 0.4, u));
    const strike = ss(0.3, 0.4, u) * (1 - ss(0.46, 0.95, u));
    this.rigPos.z += (-0.08 * ant + 0.12 * strike) * k;
    const sy = 1 + (0.05 * ant - 0.05 * strike) * k;
    this.rigScale.y *= sy;
    this.rigScale.x *= 1 / Math.sqrt(sy);
    this.rigScale.z *= 1 / Math.sqrt(sy);
    this.rigEuler.x += (-0.1 * ant + 0.14 * strike) * k;
    this.rot('spine', (-0.12 * ant + 0.14 * strike) * k, 0.1 * side * (ant - strike), 0);
    this.rot('chest', (-0.12 * ant + 0.16 * strike) * k, 0.12 * side * (ant - strike), 0);
    this.rot('neck', (-0.18 * ant + 0.16 * strike) * k, 0, 0);
    this.rot('head', (-0.1 * ant + 0.02 * strike) * k, 0, 0.1 * side * (ant - strike));
    this.rot('jaw', 0.12 * ant + 0.6 * strike, 0, 0);
    for (const s of ['L', 'R']) {
      const sg = s === 'L' ? 1 : -1;
      this.rot(`fore${s}Upper`, 0.35 * ant - 0.7 * strike, 0, sg * 0.35 * strike);
      this.rot(`fore${s}Paw`, -0.4 * strike, 0, 0);
      this.rot(`hind${s}Upper`, 0.1 * ant - 0.1 * strike, 0, 0);
      this.rot(`hind${s}Lower`, 0.15 * ant, 0, 0);
    }
    const n = this.tailBones.length;
    for (let i = 0; i < n; i++)
      this.rotIdx(this.tailBones[i], 0.1 * ant - 0.1 * strike, 0.16 * side * (strike - ant) * ((i + 1) / n), 0);
    this.eyeOpen = 1 - 0.3 * ant;
  }

  private attackPose(u: number, side: number, big: boolean): void {
    const sideName = side > 0 ? 'R' : 'L';
    const other = side > 0 ? 'L' : 'R';
    const style = this.style;
    if (style === 'titan') {
      this.titanAttackPose(u, side, big);
      return;
    }
    if (style === 'queen') {
      this.queenAttackPose(u, side, big);
      return;
    }
    if (style === 'owl') {
      this.owlAttackPose(u, side, big);
      return;
    }
    if (style === 'mammoth') {
      this.mammothAttackPose(u, side, big);
      return;
    }
    if (style === 'drake') {
      this.drakeSpitPose(u, side, big);
      return;
    }
    if (big) {
      if (style === 'warden') {
        this.wardenTailSlam(u);
        return;
      }
      // lunge / bite / slam
      const ant = ss(0, 0.28, u) * (1 - ss(0.28, 0.4, u));
      const strike = ss(0.3, 0.4, u) * (1 - ss(0.42, 0.95, u));
      const over = bump(u, 0.38, 0.44, 0.7);
      this.rigPos.z += -0.14 * ant + (0.3 + 0.06) * strike + 0.05 * over;
      const sy = 1 - 0.1 * ant + 0.14 * strike;
      this.rigScale.y *= sy;
      this.rigScale.x *= 1 / Math.sqrt(sy);
      this.rigScale.z *= 1 / Math.sqrt(sy);
      this.rigScale.z *= 1 + 0.06 * strike;
      this.rigEuler.x += -0.16 * ant + 0.28 * strike;
      this.rot('spine', -0.08 * ant + 0.12 * strike, 0, 0);
      this.rot('chest', -0.05 * ant + 0.12 * strike, 0, 0);
      this.rot('neck', 0.1 * ant - 0.14 * strike, 0, 0);
      this.rot('head', 0.12 * ant + 0.06 * strike, 0, 0);
      this.rot('jaw', 0.16 + 0.7 * (strike + 0.4 * over), 0, 0);
      this.rot(`fore${sideName}Upper`, -0.25 * ant - 0.95 * strike, 0, 0);
      this.rot(`fore${sideName}Lower`, 0.6 * ant + 0.15 * strike, 0, 0);
      this.rot(`fore${other}Upper`, -0.25 * ant - 0.8 * strike, 0, 0);
      this.rot(`fore${other}Lower`, 0.6 * ant + 0.2 * strike, 0, 0);
      this.rot('hindLUpper', 0.22 * ant - 0.12 * strike, 0, 0);
      this.rot('hindRUpper', 0.22 * ant - 0.12 * strike, 0, 0);
      this.rot('hindLLower', 0.3 * ant, 0, 0);
      this.rot('hindRLower', 0.3 * ant, 0, 0);
      if (style === 'biped' || style === 'mole') {
        this.rot(`fore${sideName}Upper`, -0.55 * ant - 0.9 * strike, 0, 0);
        this.rot(`fore${sideName}Lower`, -0.4 + 0.5 * ant, 0, 0);
        this.rot(`fore${other}Upper`, -0.3 * ant - 0.5 * strike, 0, 0);
      }
      if (style === 'float') {
        this.rigPos.y += 0.07 * strike;
        this.rot('jaw', 0.35 * strike, 0, 0);
      }
      if (style === 'bat') {
        this.rigPos.y += 0.07 * strike;
        this.rot('jaw', 0.3 * strike, 0, 0);
        if (this.wingIdx.length === 2) {
          this.rotIdx(this.wingIdx[0][0], 0, 0, 0.35 * strike);
          this.rotIdx(this.wingIdx[1][0], 0, 0, -0.35 * strike);
        }
      }
      if (style === 'stag') {
        this.rot('neck', 0.15 * ant + 0.1 * strike, 0, 0);
        this.rot('head', 0.25 * ant + 0.05 * strike, 0, 0);
      }
      return;
    }
    const sw = swipeCurve(u);
    const sPos = Math.max(0, sw);
    const sNeg = Math.max(0, -sw);
    const styleBiped = style === 'biped' || style === 'mole';
    const twist = -0.32 * sw * side; // body twist into swipe
    this.rigPos.z += 0.09 * sPos - 0.03 * sNeg;
    this.rigPos.x += -0.03 * sw * side;
    const sy = 1 - 0.06 * sNeg + 0.07 * sPos;
    this.rigScale.y *= sy;
    this.rigScale.x *= 1 / Math.sqrt(sy);
    this.rigScale.z *= 1 / Math.sqrt(sy);
    this.rigScale.z *= 1 + 0.04 * sPos;
    this.rigEuler.x += -0.08 * sNeg + 0.11 * sPos;
    this.rigEuler.z += -0.05 * sw * side;
    this.rot('hips', 0, twist * 0.25, 0);
    this.rot('spine', 0.04 * sPos, twist * 0.65, 0.05 * sw * side);
    this.rot('chest', 0.03 * sPos, twist * 0.6, 0);
    this.rot('head', 0, -twist * 0.5, 0);
    // attacking limb
    const upper = -1.32 * clamp(sw, -0.4, 1.15) - 0.3 * sNeg;
    const lower = styleBiped ? -0.55 * sNeg + 0.4 * sPos : 1.1 * sNeg + 0.18 * sPos;
    this.rot(`fore${sideName}Upper`, upper, 0, -0.25 * side * sPos);
    this.rot(`fore${sideName}Lower`, lower, 0, 0);
    this.rot(`fore${sideName}Paw`, -upper * 0.4 - lower * 0.3, 0, 0.3 * side * sPos);
    // off arm balances
    this.rot(`fore${other}Upper`, 0.15 * sNeg - 0.15 * sPos, 0, 0.12 * side * sPos);
    this.rot(`fore${other}Lower`, 0.25 * sNeg, 0, 0);
    // legs brace
    this.rot('hindLUpper', 0.12 * sNeg - 0.08 * sPos, 0, 0.06 * side * sw);
    this.rot('hindRUpper', 0.12 * sNeg - 0.08 * sPos, 0, 0.06 * side * sw);
    this.rot('hindLLower', 0.25 * sNeg + 0.05 * sPos, 0, 0);
    this.rot('hindRLower', 0.25 * sNeg + 0.05 * sPos, 0, 0);
    this.rot('jaw', 0.08 + 0.3 * sPos, 0, 0);
    // tail whips opposite the strike
    const n = this.tailBones.length;
    for (let k = 0; k < n; k++) {
      this.rotIdx(this.tailBones[k], -0.08 * sw * 0.4, -0.22 * sw * side * ((k + 1) / n), 0);
    }
    if (style === 'stag' || style === 'warden') {
      this.rot('neck', 0.1 * sw, twist * 0.3, 0);
    }
    if (style === 'float') {
      this.rigPos.y += 0.05 * sPos;
      if (this.earIdx.length === 2) {
        this.rotIdx(this.earIdx[0][0], 0, 0, -0.3 * sPos * (side > 0 ? 0.4 : 1));
        this.rotIdx(this.earIdx[1][0], 0, 0, 0.3 * sPos * (side > 0 ? 1 : 0.4));
      }
    }
  }

  private wardenCastPose(u: number): void {
    const inhale = ss(0, 0.45, u) * (u < 0.46 ? 1 : 1 - ss(0.46, 0.85, u));
    const burst = u < 0.46 ? 0 : ss(0.46, 0.54, u) * (1 - ss(0.62, 1, u));
    const shake = Math.sin(u * Math.PI * 18) * burst;
    this.rigScale.y *= 1 + 0.035 * inhale + 0.05 * burst;
    this.rigScale.x *= 1 + 0.03 * inhale - 0.02 * burst;
    this.rigScale.z *= 1 + 0.03 * inhale;
    this.rigEuler.x += -0.05 * inhale - 0.04 * burst;
    this.rigPos.z += -0.05 * inhale + 0.04 * burst;
    this.rot('spine', -0.1 * inhale - 0.08 * burst, 0, 0.02 * shake);
    this.rot('chest', -0.08 * inhale - 0.07 * burst, 0, 0);
    this.rot('neck', -0.14 * inhale - 0.12 * burst, 0, 0);
    this.rot('head', -0.12 * inhale - 0.16 * burst + 0.025 * shake, 0.04 * shake, 0);
    this.rot('jaw', 0.1 * inhale + 0.58 * burst, 0, 0);
    for (const side of ['L', 'R']) {
      const sg = side === 'L' ? -1 : 1;
      this.rot(`fore${side}Upper`, -0.08 * burst, 0, sg * 0.08 * (inhale + burst));
      this.rot(`fore${side}Lower`, 0.16 * inhale + 0.12 * burst, 0, 0);
      this.rot(`hind${side}Upper`, 0.08 * inhale + 0.05 * burst, 0, 0);
      this.rot(`hind${side}Lower`, 0.16 * inhale + 0.1 * burst, 0, 0);
    }
    this.tailCurl(0.42 * inhale + 0.35 * burst);
    this.crystalShimmer = 0.18 * inhale + 0.68 * burst;
    this.eyeOpen = 0.68 + 0.32 * burst;
  }

  private titanCastPose(u: number): void {
    const releaseT = 0.45;
    const inhale = ss(0, 0.42, u) * (u < releaseT ? 1 : 1 - ss(releaseT, 0.66, u));
    const snap = u >= releaseT ? ss(releaseT, releaseT + 0.07, u) * (1 - ss(0.6, 1, u)) : 0;
    const after = u >= releaseT ? 1 - ss(releaseT, 1, u) : 0;
    // chest works like a bellows: swells wide on the inhale, compresses on the blast
    const sx = 1 + 0.07 * inhale - 0.05 * snap;
    const sy = 1 + 0.05 * inhale - 0.02 * snap;
    const sz = 1 + 0.1 * inhale - 0.07 * snap;
    this.scaleBoneXYZ('chest', sx, sy, sz);
    this.rigScale.y *= 1 + 0.03 * inhale - 0.03 * snap;
    this.rigScale.x *= 1 + 0.03 * inhale;
    this.rigScale.z *= 1 + 0.02 * inhale;
    this.rigPos.z += -0.08 * inhale + 0.06 * snap;
    this.rigEuler.x += -0.08 * inhale + 0.06 * snap;
    this.rot('spine', -0.1 * inhale + 0.1 * snap, 0, 0.02 * Math.sin(u * Math.PI * 22) * snap);
    this.rot('chest', -0.08 * inhale + 0.08 * snap, 0, 0);
    this.rot('neck', -0.12 * inhale + 0.16 * snap, 0, 0);
    this.rot('head', -0.14 * inhale + 0.16 * snap, 0, 0);
    this.rot('jaw', 0.14 * inhale + 0.68 * (snap + 0.35 * after), 0, 0);
    for (const side of ['L', 'R']) {
      const sg = side === 'L' ? 1 : -1;
      this.rot(`fore${side}Upper`, -0.35 * inhale - 0.5 * snap, 0, sg * 0.58 * inhale - sg * 0.12 * snap);
      this.rot(`fore${side}Lower`, 0.42 * inhale + 0.25 * snap, 0, 0);
      this.rot(`fore${side}Paw`, 0.2 * inhale - 0.1 * snap, 0, 0);
      this.rot(`hind${side}Upper`, 0.12 * (inhale + snap), 0, sg * 0.08 * (inhale + snap));
      this.rot(`hind${side}Lower`, 0.22 * (inhale + snap), 0, 0);
    }
    this.eyeOpen = 0.68 + 0.32 * snap;
  }

  private castPose(u: number): void {
    if (this.style === 'titan') {
      this.titanCastPose(u);
      return;
    }
    if (this.style === 'queen') {
      this.queenCastPose(u);
      return;
    }
    if (this.style === 'owl') {
      this.owlCastPose(u);
      return;
    }
    if (this.style === 'mammoth') {
      this.mammothCastPose(u);
      return;
    }
    if (this.style === 'warden') {
      this.wardenCastPose(u);
      return;
    }
    if (this.style === 'stag') {
      this.guardianCastPose(u);
      return;
    }
    const releaseT = 0.45;
    const inhale = ss(0, 0.42, u) * (u < releaseT ? 1 : 1 - ss(releaseT, 0.62, u));
    const released = u >= releaseT ? 1 : 0;
    const snap = u >= releaseT ? ss(releaseT, releaseT + 0.05, u) * (1 - ss(0.58, 1, u)) : 0;
    const after = u >= releaseT ? 1 - ss(releaseT, 1, u) : 0;
    const style = this.style;
    // rear up / inhale (lean with torso, keep feet planted)
    this.rigPos.z -= 0.1 * inhale;
    const sy = 1 + 0.09 * inhale - 0.075 * snap;
    this.rigScale.y *= sy;
    this.rigScale.x *= 1 / Math.sqrt(sy);
    this.rigScale.z *= 1 / Math.sqrt(sy);
    this.rigEuler.x += -0.08 * inhale + 0.05 * snap;
    this.rot('spine', -0.14 * inhale + 0.1 * snap, 0, 0);
    this.rot('chest', -0.12 * inhale + 0.08 * snap, 0, 0);
    this.rot('neck', -0.2 * inhale + 0.16 * snap, 0, 0);
    this.rot('head', -0.22 * inhale + 0.15 * snap, 0, 0);
    const jawOpen = 0.22 * inhale + 0.68 * (released ? Math.max(snap, 0.4 * after * ss(0.45, 0.5, u)) : 0);
    this.rot('jaw', jawOpen, 0, 0);
    // arms/forepaws raise then thrust
    const raise = inhale * 0.8 + (released ? snap * 0.6 : 0);
    this.rot('foreLUpper', -1.15 * raise, 0, -0.2 * raise);
    this.rot('foreRUpper', -1.15 * raise, 0, 0.2 * raise);
    this.rot('foreLLower', 0.5 * inhale - 0.25 * snap, 0, 0);
    this.rot('foreRLower', 0.5 * inhale - 0.25 * snap, 0, 0);
    this.rot('hindLUpper', 0.08 * inhale + 0.06 * snap, 0, 0);
    this.rot('hindRUpper', 0.08 * inhale + 0.06 * snap, 0, 0);
    this.rot('hindLLower', 0.2 * inhale, 0, 0);
    this.rot('hindRLower', 0.2 * inhale, 0, 0);
    // tail rises during charge, whips down on release
    const n = this.tailBones.length;
    for (let k = 0; k < n; k++) {
      this.rotIdx(this.tailBones[k], -0.14 * inhale + 0.12 * snap, 0, 0);
    }
    if (style === 'float' && this.earIdx.length === 2) {
      const spread = (inhale + snap) * 0.85;
      this.rotIdx(this.earIdx[0][0], 0, 0, -spread);
      this.rotIdx(this.earIdx[0][1], 0, 0, -spread * 0.6);
      this.rotIdx(this.earIdx[1][0], 0, 0, spread);
      this.rotIdx(this.earIdx[1][1], 0, 0, spread * 0.6);
    }
    if (style === 'biped' || style === 'mole' || style === 'drake') {
      this.rot('foreLLower', -0.45 * inhale, 0, 0);
      this.rot('foreRLower', -0.45 * inhale, 0, 0);
    }
    if (style === 'bat' && this.wingIdx.length === 2) {
      const spread = (inhale + snap) * 0.8;
      this.rotIdx(this.wingIdx[0][0], 0, -0.3 * spread, 0.45 * spread);
      this.rotIdx(this.wingIdx[0][1], 0, 0, 0.35 * spread);
      this.rotIdx(this.wingIdx[1][0], 0, 0.3 * spread, -0.45 * spread);
      this.rotIdx(this.wingIdx[1][1], 0, 0, -0.35 * spread);
    }
  }

  private queenAttackPose(u: number, side: number, big: boolean): void {
    const flow = Math.pow(Math.max(0, 1 - this.stillness), 1.5);
    this.plantMode = 'none';
    if (big) {
      const spin = Math.PI * 2 * ss(0.04, 0.92, u);
      const env = Math.sin(Math.PI * clamp01(u));
      this.rigEuler.y += spin;
      this.rigPos.y += 0.12 * env;
      this.rigEuler.x += 0.04 * env;
      this.rigScale.y *= 1 + 0.04 * env;
      this.rot('spine', -0.03 * env, 0, 0);
      this.rot('head', 0.02 * env, 0.2 * env, 0);
      this.rot('foreLUpper', 0, 0, -1.0 * env);
      this.rot('foreLLower', 0, 0, -0.2 * env);
      this.rot('foreRUpper', -0.5 * env, 0, 0.55 * env);
      this.rot('foreRLower', 0, 0, 0.2 * env);
      this.rot('foreRPaw', 0.3 * env, 0, 0);
      for (let k = 0; k < QUEEN_GOWN.length; k++) {
        const nm = QUEEN_GOWN[k];
        const gx = QUEEN_GOWN_X[k];
        const fl = (0.25 + 0.15 * flow + 0.1 * Math.sin(spin * 2 + k)) * env;
        this.rot(nm, nm.includes('F') ? -fl : nm.includes('B') ? fl : 0, 0, gx > 0 ? -fl * 0.7 : gx < 0 ? fl * 0.7 : 0);
      }
      for (let i = 0; i < 2; i++) {
        const sideN = HAIR_SIDES[i];
        const sg = HAIR_SIGNS[i];
        const amp = (0.25 + 0.2 * flow) * env;
        this.rot(`hair${sideN}1`, 0, -sg * amp, -sg * amp * 0.6);
        this.rot(`hair${sideN}2`, 0, -sg * amp * 1.1, -sg * amp * 0.8);
        this.rot(`hair${sideN}3`, 0, -sg * amp * 1.2, -sg * amp * 1.0);
      }
      this.rot('hairB1', 0, 0, 0);
      this.rot('hairB2', -0.15 * env, 0, 0);
      this.rot('hairB3', -0.2 * env, 0, 0);
      this.queenShine = 0.35 * env;
      this.eyeOpen = 1;
      return;
    }
    if (side > 0) {
      const winds = bump(u, 0, 0.26, 0.36);
      const thrust = ss(0.3, 0.4, u) * (1 - ss(0.55, 0.95, u));
      this.rigPos.z += -0.05 * winds + 0.14 * thrust;
      this.rigPos.y += 0.03 * thrust;
      this.rigEuler.x += -0.03 * winds + 0.07 * thrust;
      this.rigEuler.y += 0.12 * thrust;
      this.rot('spine', 0.05 * thrust, -0.1 * thrust, 0);
      this.rot('chest', 0.04 * thrust, -0.08 * thrust, 0);
      this.rot('neck', -0.05 * thrust, 0.06 * thrust, 0);
      this.rot('head', -0.08 * thrust, 0.06 * thrust, 0);
      this.rot('foreRUpper', -0.55 * winds - 0.9 * thrust, 0, 0.2 * thrust);
      this.rot('foreRLower', -0.12 * thrust, 0, -0.1 * thrust);
      this.rot('foreRPaw', 2.3 * thrust - 0.15 * winds, 0, 0);
      this.rot('foreLUpper', -0.15 * thrust, 0, -0.55 * thrust);
      this.rot('foreLLower', 0.2 * thrust, 0, -0.15 * thrust);
      for (let k = 0; k < QUEEN_GOWN.length; k++) {
        const nm = QUEEN_GOWN[k];
        const gx = QUEEN_GOWN_X[k];
        const fl = (0.12 * flow + 0.06) * thrust;
        this.rot(nm, nm.includes('F') ? -fl : nm.includes('B') ? fl : 0, 0, gx > 0 ? fl * 0.4 : gx < 0 ? -fl * 0.4 : 0);
      }
      this.queenShine = 0.25 * thrust;
      this.eyeOpen = 1;
      return;
    }
    const sw = swipeCurve(u);
    const sPos = Math.max(0, sw);
    const sNeg = Math.max(0, -sw);
    this.rigPos.z += 0.06 * sPos - 0.03 * sNeg;
    this.rigEuler.y += 0.55 * sw;
    this.rigEuler.x += 0.04 * sPos;
    this.rot('hips', 0, 0.15 * sw, 0);
    this.rot('spine', 0.03 * sPos, 0.3 * sw, 0.03 * sw);
    this.rot('chest', 0.02 * sPos, 0.28 * sw, 0);
    this.rot('neck', 0, 0.12 * sw, 0);
    this.rot('head', 0, 0.1 * sw, 0);
    this.rot('foreRUpper', -0.9 * Math.max(0, sw) - 0.4 * sNeg, 0, 0.25 * Math.max(0, sw));
    this.rot('foreRLower', -0.1 * Math.max(0, sw), 0, 0);
    this.rot('foreRPaw', 2.25 * Math.max(0, sw), 0, 0);
    this.rot('foreLUpper', 0, 0, -0.45 * sPos);
    this.rot('foreLLower', 0.15 * sPos, 0, 0);
    for (let k = 0; k < QUEEN_GOWN.length; k++) {
      const nm = QUEEN_GOWN[k];
      const gx = QUEEN_GOWN_X[k];
      const fl = 0.15 * sPos;
      this.rot(nm, nm.includes('F') ? -fl : nm.includes('B') ? fl : 0, 0, 0.08 * sw * gx);
    }
    this.queenShine = 0.2 * sPos;
    this.eyeOpen = 1;
  }

  private owlAttackPose(u: number, side: number, big: boolean): void {
    const sw = swipeCurve(u);
    const sPos = Math.max(0, sw);
    const sNeg = Math.max(0, -sw);
    this.plantMode = 'none';
    this.rigPos.y += 0.16 + 0.06 * sPos;
    this.rigEuler.x += 0.1 * sPos - 0.06 * sNeg;
    this.rigEuler.y += 0.18 * sw * side;
    this.rot('spine', 0.04 * sPos, 0.1 * sw * side, 0.04 * sw * side);
    this.rot('chest', 0.03 * sPos, 0.12 * sw * side, 0);
    this.rot('head', -0.04 * sPos, -0.16 * sw * side, 0);
    const raise = Math.max(0, -sw) * 0.8 + 0.1;
    if (this.wingIdx.length === 2) {
      if (big) {
        const lz = 0.6 * raise + 0.9 * sPos;
        const lz2 = 0.2 * raise + 0.3 * sPos;
        this.rotIdx(this.wingIdx[0][0], 0, -0.4 * sPos + 0.2 * raise, lz);
        this.rotIdx(this.wingIdx[0][1], 0, -0.15 * sPos, lz2);
        this.rotIdx(this.wingIdx[1][0], 0, 0.4 * sPos - 0.2 * raise, -lz);
        this.rotIdx(this.wingIdx[1][1], 0, 0.15 * sPos, -lz2);
      } else {
        const l = side > 0 ? 1 : 0.15;
        const r = side > 0 ? 0.15 : 1;
        this.rotIdx(this.wingIdx[0][0], 0, -0.35 * sPos + 0.1 * raise, (0.55 * raise + 0.8 * sPos) * l + 0.1);
        this.rotIdx(this.wingIdx[0][1], 0, -0.1 * sPos, (0.15 * raise + 0.3 * sPos) * l);
        this.rotIdx(this.wingIdx[1][0], 0, 0.35 * sPos - 0.1 * raise, -((0.55 * raise + 0.8 * sPos) * r + 0.1));
        this.rotIdx(this.wingIdx[1][1], 0, 0.1 * sPos, -((0.15 * raise + 0.3 * sPos) * r));
      }
    }
    for (const sd of ['L', 'R']) {
      this.rot(`fore${sd}Upper`, 0.35, 0, 0);
      this.rot(`hind${sd}Upper`, 0.3, 0, 0);
    }
    this.rigPos.z += 0.06 * sPos;
    this.eyeOpen = 0.82;
  }

  private mammothAttackPose(u: number, side: number, big: boolean): void {
    if (big) {
      const ant = ss(0, 0.28, u) * (1 - ss(0.28, 0.4, u));
      const strike = ss(0.3, 0.4, u) * (1 - ss(0.45, 0.95, u));
      this.rigPos.z += -0.08 * ant + 0.18 * strike;
      this.rigScale.y *= 1 - 0.05 * ant + 0.05 * strike;
      this.rigEuler.x += -0.08 * ant + 0.12 * strike;
      this.rot('spine', -0.06 * ant + 0.08 * strike, 0, 0);
      this.rot('chest', -0.05 * ant + 0.07 * strike, 0, 0);
      this.rot('neck', -0.12 * ant + 0.16 * strike, 0, 0);
      this.rot('head', -0.15 * ant + 0.16 * strike, 0, 0);
      this.rot('jaw', 0.1 * ant + 0.35 * strike, 0, 0);
      this.rot('trunk1', -1.0 * ant + 0.45 * strike, 0, 0);
      this.rot('trunk2', -0.4 * ant + 0.25 * strike, 0, 0);
      this.rot('trunk3', -0.25 * ant + 0.2 * strike, 0, 0);
      this.rot('trunk4', -0.3 * ant + 0.25 * strike, 0, 0);
      for (const sd of ['L', 'R']) {
        const sg = sd === 'L' ? 1 : -1;
        this.rot(`fore${sd}Upper`, 0.1 * ant - 0.08 * strike, 0, sg * 0.06 * strike);
        this.rot(`fore${sd}Lower`, 0.15 * ant + 0.12 * strike, 0, 0);
        this.rot(`hind${sd}Upper`, 0.12 * ant - 0.05 * strike, 0, 0);
        this.rot(`hind${sd}Lower`, 0.22 * ant + 0.08 * strike, 0, 0);
      }
      this.rot('earL1', 0.15 * ant - 0.08 * strike, 0, 0.1 * strike);
      this.rot('earR1', 0.15 * ant - 0.08 * strike, 0, -0.1 * strike);
      this.eyeOpen = 0.86;
      return;
    }
    const sw = swipeCurve(u);
    const sPos = Math.max(0, sw);
    const sNeg = Math.max(0, -sw);
    const dir = side > 0 ? 1 : -1;
    this.rigPos.z += 0.05 * sPos - 0.02 * sNeg;
    this.rigPos.x += -0.03 * sw * dir;
    this.rigEuler.y += 0.18 * sw * dir;
    this.rigEuler.z += -0.03 * sw * dir;
    this.rigEuler.x += 0.04 * sPos;
    this.rigScale.y *= 1 - 0.04 * sNeg + 0.04 * sPos;
    this.rot('spine', 0.03 * sPos, 0.22 * sw * dir, 0.04 * sw * dir);
    this.rot('chest', 0.02 * sPos, 0.2 * sw * dir, 0);
    this.rot('neck', 0.02 * sw, 0.16 * sw * dir, 0);
    this.rot('head', 0, 0.14 * sw * dir, 0);
    const swing = clamp(sw, -0.4, 1.15);
    this.rot('trunk1', 0.15 * sPos, 0.55 * swing * dir, 0);
    this.rot('trunk2', 0.1 * sPos, 0.55 * swing * dir, 0.08 * swing * dir);
    this.rot('trunk3', 0.05 * sPos, 0.45 * swing * dir, 0.1 * swing * dir);
    this.rot('trunk4', 0.25 * sPos, 0.35 * swing * dir, 0.1 * swing * dir);
    for (const sd of ['L', 'R']) {
      const sg = sd === 'L' ? 1 : -1;
      this.rot(`fore${sd}Upper`, 0.06 * sNeg - 0.05 * sPos, 0, sg * 0.05 * sPos);
      this.rot(`hind${sd}Lower`, 0.15 * sNeg + 0.04 * sPos, 0, 0);
    }
    this.rot('earL1', 0.12 * sPos, 0, 0.08 * sPos);
    this.rot('earR1', 0.12 * sPos, 0, -0.08 * sPos);
    this.rot('jaw', 0.08 + 0.2 * sPos, 0, 0);
    this.eyeOpen = 0.86;
  }

  private queenCastPose(u: number): void {
    const t = this.time;
    const flow = Math.pow(Math.max(0, 1 - this.stillness), 1.5);
    this.plantMode = 'none';
    const releaseT = 0.45;
    const inhale = ss(0, 0.42, u) * (u < releaseT ? 1 : 1 - ss(releaseT, 0.7, u));
    const burst = u >= releaseT ? ss(releaseT, releaseT + 0.07, u) * (1 - ss(0.75, 1, u)) : 0;
    const shine = ss(0.06, 0.38, u) * (1 - ss(0.72, 0.98, u));
    this.queenShine = shine;
    this.rigPos.y += 0.14 * inhale + 0.08 * burst;
    this.rigEuler.x += -0.06 * inhale - 0.04 * burst;
    this.rigScale.y *= 1 + 0.03 * inhale + 0.02 * burst;
    this.rigScale.x *= 1 + 0.02 * inhale;
    this.rot('spine', -0.1 * inhale - 0.06 * burst, 0, 0.02 * Math.sin(t * 14) * burst);
    this.rot('chest', -0.08 * inhale - 0.05 * burst, 0, 0);
    this.rot('neck', -0.1 * inhale - 0.06 * burst, 0, 0);
    this.rot('head', -0.12 * inhale - 0.06 * burst, 0, 0);
    const raise = inhale + burst * 0.4;
    this.rot('foreRUpper', -2.15 * raise, 0, -0.25 * raise);
    this.rot('foreRLower', -0.25 * raise, 0, 0.1 * raise);
    this.rot('foreRPaw', 2.25 * raise, 0, 0.1 * raise);
    this.rot('foreLUpper', 0, 0, -0.75 * raise);
    this.rot('foreLLower', 0, 0, -0.25 * raise);
    for (let k = 0; k < QUEEN_GOWN.length; k++) {
      const nm = QUEEN_GOWN[k];
      const gx = QUEEN_GOWN_X[k];
      const fl = (0.18 * inhale + 0.16 * burst) * (0.8 + 0.2 * Math.sin(k * 1.3 + t * 3));
      this.rot(nm, nm.includes('F') ? -fl : nm.includes('B') ? fl : 0, 0, gx > 0 ? -fl * 0.8 : gx < 0 ? fl * 0.8 : 0);
    }
    for (let i = 0; i < 2; i++) {
      const side = HAIR_SIDES[i];
      const sg = HAIR_SIGNS[i];
      const amp = 0.12 + 0.18 * flow;
      this.rot(`hair${side}1`, 0.05 * raise, 0, -sg * (0.25 * raise + amp * Math.sin(t * 2 + i)));
      this.rot(`hair${side}2`, 0.08 * raise, 0, -sg * (0.35 * raise + amp * Math.sin(t * 2 - 0.5 + i)));
      this.rot(`hair${side}3`, 0.1 * raise, 0, -sg * (0.4 * raise + amp * Math.sin(t * 2 - 1 + i)));
    }
    this.eyeOpen = 1;
  }

  private owlCastPose(u: number): void {
    const t = this.time;
    const releaseT = 0.45;
    const inhale = ss(0, 0.4, u) * (u < releaseT ? 1 : 1 - ss(releaseT, 0.68, u));
    const push = u >= releaseT ? ss(releaseT, releaseT + 0.07, u) * (1 - ss(0.62, 1, u)) : 0;
    this.plantMode = 'none';
    this.rigPos.y += 0.2 + 0.18 * inhale + 0.06 * push;
    this.rigPos.z += -0.05 * inhale + 0.16 * push;
    this.rigEuler.x += -0.1 * inhale + 0.14 * push;
    this.rigScale.y *= 1 + 0.04 * inhale;
    this.rot('spine', -0.08 * inhale + 0.08 * push, 0, 0.02 * Math.sin(t * 16) * push);
    this.rot('chest', -0.06 * inhale + 0.06 * push, 0, 0);
    this.rot('neck', -0.08 * inhale + 0.12 * push, 0, 0);
    this.rot('head', -0.1 * inhale + 0.1 * push, 0, 0);
    const spread = inhale * 0.95 + push * 0.75;
    const flap = Math.sin(t * 14) * 0.12 * push;
    if (this.wingIdx.length === 2) {
      const lz = 1.15 * spread + 0.3 * inhale + flap;
      const lz2 = 0.45 * spread + 0.15 * inhale + flap * 0.6;
      this.rotIdx(this.wingIdx[0][0], 0, -0.15 * push, lz);
      this.rotIdx(this.wingIdx[0][1], 0, -0.06 * push, lz2);
      this.rotIdx(this.wingIdx[1][0], 0, 0.15 * push, -lz);
      this.rotIdx(this.wingIdx[1][1], 0, 0.06 * push, -lz2);
    }
    for (const side of ['L', 'R']) {
      this.rot(`fore${side}Upper`, 0.25, 0, 0);
      this.rot(`hind${side}Upper`, 0.3, 0, 0);
    }
    this.eyeOpen = 0.85 + 0.15 * push;
  }

  private mammothCastPose(u: number): void {
    const releaseT = 0.45;
    const inhale = ss(0, 0.42, u) * (u < releaseT ? 1 : 1 - ss(releaseT, 0.68, u));
    const shove = u >= releaseT ? ss(releaseT, releaseT + 0.06, u) * (1 - ss(0.6, 1, u)) : 0;
    this.rigPos.z += -0.12 * inhale + 0.28 * shove;
    this.rigPos.y += 0.02 * inhale - 0.02 * shove;
    this.rigScale.y *= 1 - 0.07 * inhale - 0.03 * shove;
    this.rigScale.x *= 1 + 0.05 * inhale + 0.04 * shove;
    this.rigScale.z *= 1 + 0.03 * inhale + 0.05 * shove;
    this.rigEuler.x += -0.12 * inhale + 0.2 * shove;
    this.rot('spine', -0.1 * inhale + 0.14 * shove, 0, 0);
    this.rot('chest', -0.08 * inhale + 0.12 * shove, 0, 0);
    this.rot('neck', -0.16 * inhale + 0.24 * shove, 0, 0);
    this.rot('head', -0.22 * inhale + 0.34 * shove, 0, 0);
    this.rot('jaw', 0.1 * inhale + 0.28 * shove, 0, 0);
    this.rot('trunk1', -0.35 * inhale - 0.2 * shove, 0.35 * inhale + 0.15 * shove, 0);
    this.rot('trunk2', -0.25 * inhale - 0.15 * shove, 0.2 * inhale, 0);
    this.rot('trunk3', 0.5 * inhale + 0.25 * shove, 0, 0);
    this.rot('trunk4', 0.4 * inhale + 0.2 * shove, 0, 0);
    for (const side of ['L', 'R']) {
      const sg = side === 'L' ? 1 : -1;
      this.rot(`fore${side}Upper`, 0.15 * inhale - 0.15 * shove, 0, sg * 0.06 * inhale);
      this.rot(`fore${side}Lower`, 0.3 * inhale + 0.1 * shove, 0, 0);
      this.rot(`hind${side}Upper`, -0.15 * inhale + 0.12 * shove, 0, 0);
      this.rot(`hind${side}Lower`, 0.25 * inhale + 0.15 * shove, 0, 0);
    }
    this.rot('earL1', 0.12 * inhale - 0.1 * shove, 0, 0.1 * shove);
    this.rot('earR1', 0.12 * inhale - 0.1 * shove, 0, -0.1 * shove);
    this.eyeOpen = 0.78 + 0.22 * shove;
  }

  private owlLeapPose(u: number): void {
    const rise = bump(u, 0, 0.22, 0.38);
    const dive = ss(0.26, 0.46, u) * (1 - ss(0.78, 0.96, u));
    const land = bump(u, 0.78, 0.86, 1);
    this.plantMode = 'none';
    this.rigPos.y += 0.22 * rise + 0.1 * dive;
    this.rigPos.z += 0.16 * dive;
    this.rigEuler.x += -0.12 * rise + 0.8 * dive - 0.05 * land;
    this.rigScale.y *= 1 + 0.03 * rise - 0.03 * dive;
    this.rigScale.z *= 1 + 0.06 * dive;
    this.rot('spine', -0.06 * rise + 0.08 * dive, 0, 0);
    this.rot('chest', -0.04 * rise + 0.06 * dive, 0, 0);
    this.rot('neck', -0.1 * rise + 0.24 * dive, 0, 0);
    this.rot('head', -0.08 * rise + 0.18 * dive, 0, 0);
    const fold = dive;
    if (this.wingIdx.length === 2) {
      const lz = 0.85 * rise * (1 - fold) - 0.12 * fold;
      const lz2 = 0.3 * rise * (1 - fold) - 0.25 * fold;
      this.rotIdx(this.wingIdx[0][0], 0, 0.15 * rise + 0.9 * fold, lz);
      this.rotIdx(this.wingIdx[0][1], 0, 0.1 * rise + 0.35 * fold, lz2);
      this.rotIdx(this.wingIdx[1][0], 0, -0.15 * rise - 0.9 * fold, -lz);
      this.rotIdx(this.wingIdx[1][1], 0, -0.1 * rise - 0.35 * fold, -lz2);
    }
    for (const side of ['L', 'R']) {
      this.rot(`fore${side}Upper`, 0.3 + 0.25 * dive, 0, 0);
      this.rot(`fore${side}Lower`, 0.35, 0, 0);
      this.rot(`hind${side}Upper`, 0.35 + 0.3 * dive, 0, 0);
      this.rot(`hind${side}Lower`, 0.35, 0, 0);
    }
    this.rot('tail1', -0.2 * dive, 0, 0);
    this.rot('tail2', -0.15 * dive, 0, 0);
    this.eyeOpen = 0.86;
  }

  private queenLeapPose(u: number): void {
    const flow = Math.pow(Math.max(0, 1 - this.stillness), 1.5);
    this.plantMode = 'none';
    const rise = Math.sin(Math.PI * clamp01((u - 0.1) / 0.8));
    const launch = bump(u, 0.2, 0.35, 0.55);
    this.rigPos.y += 0.26 * rise;
    this.rigPos.z += 0.12 * rise;
    this.rigEuler.x += -0.08 * launch + 0.12 * rise;
    this.rigScale.y *= 1 + 0.03 * rise;
    this.rot('spine', -0.08 * rise, 0, 0);
    this.rot('chest', -0.05 * rise, 0, 0);
    this.rot('head', -0.06 * rise, 0, 0);
    for (let k = 0; k < QUEEN_GOWN.length; k++) {
      const nm = QUEEN_GOWN[k];
      const gx = QUEEN_GOWN_X[k];
      const fl = (0.2 + 0.1 * flow) * rise;
      this.rot(nm, nm.includes('F') ? -fl : nm.includes('B') ? fl : 0, 0, gx > 0 ? -fl * 0.7 : gx < 0 ? fl * 0.7 : 0);
    }
    for (let i = 0; i < 2; i++) {
      const side = HAIR_SIDES[i];
      const sg = HAIR_SIGNS[i];
      const amp = (0.15 + 0.15 * flow) * rise;
      this.rot(`hair${side}1`, 0.12 * rise, 0, -sg * amp * 0.5);
      this.rot(`hair${side}2`, 0.2 * rise, 0, -sg * amp * 0.7);
      this.rot(`hair${side}3`, 0.26 * rise, 0, -sg * amp * 0.85);
    }
    this.rot('foreLUpper', 0, 0, -0.45 * rise);
    this.rot('foreRUpper', -0.2 * rise, 0, 0.1 * rise);
    this.rot('foreRPaw', 0.2 * rise, 0, 0);
    this.eyeOpen = 1;
  }

  private queenHappyPose(u: number): void {
    const flow = Math.pow(Math.max(0, 1 - this.stillness), 1.5);
    this.plantMode = 'none';
    const env = ss(0, 0.1, u) * (1 - ss(0.88, 1, u));
    const rise = Math.sin(Math.PI * clamp01(u / 0.95));
    const spin = Math.PI * 2 * ss(0.05, 0.9, u);
    this.rigEuler.y += spin;
    this.rigPos.y += 0.22 * rise;
    this.rigPos.x += 0.03 * Math.sin(u * Math.PI * 4) * env * (this.height / 4.6);
    this.rigEuler.x += -0.05 * rise;
    this.rigScale.y *= 1 + 0.03 * rise;
    this.rot('spine', -0.05 * rise, 0.06 * Math.sin(u * Math.PI * 4) * env, 0);
    this.rot('chest', -0.04 * rise, 0.05 * Math.sin(u * Math.PI * 4) * env, 0);
    this.rot(
      'head',
      -0.06 * rise + 0.04 * Math.sin(u * Math.PI * 6) * env,
      0.12 * Math.sin(u * Math.PI * 4) * env,
      0.05 * Math.sin(u * Math.PI * 6) * env
    );
    this.rot('foreLUpper', 0, 0, -0.9 * rise);
    this.rot('foreLLower', 0, 0, -0.25 * rise);
    this.rot('foreRUpper', -0.4 * rise, 0, 0.12 * rise);
    this.rot('foreRLower', -0.1 * rise, 0, 0);
    this.rot('foreRPaw', 0.35 * rise, 0, 0);
    for (let k = 0; k < QUEEN_GOWN.length; k++) {
      const nm = QUEEN_GOWN[k];
      const gx = QUEEN_GOWN_X[k];
      const fl = (0.2 + 0.1 * flow) * rise;
      this.rot(nm, nm.includes('F') ? -fl : nm.includes('B') ? fl : 0, 0, gx > 0 ? -fl * 0.7 : gx < 0 ? fl * 0.7 : 0);
    }
    for (let i = 0; i < 2; i++) {
      const side = HAIR_SIDES[i];
      const sg = HAIR_SIGNS[i];
      const amp = (0.18 + 0.16 * flow) * env;
      this.rot(`hair${side}1`, 0, -sg * amp * 0.7, -sg * amp * 0.4);
      this.rot(`hair${side}2`, 0, -sg * amp, -sg * amp * 0.6);
      this.rot(`hair${side}3`, 0, -sg * amp * 1.1, -sg * amp * 0.8);
    }
    this.queenShine = 0.45 * env;
    this.eyeOpen = 1;
  }

  private leapPose(u: number): void {
    if (this.style === 'owl') {
      this.owlLeapPose(u);
      return;
    }
    if (this.style === 'queen') {
      this.queenLeapPose(u);
      return;
    }
    const crouch = bump(u, 0, 0.24, 0.36);
    const launch = bump(u, 0.26, 0.34, 0.48);
    const air = bump(u, 0.3, 0.45, 0.78);
    const land = bump(u, 0.76, 0.84, 1.0);
    const tuck = Math.min(1, air * 1.4);
    const sy = 1 - 0.14 * crouch + 0.11 * launch - 0.06 * air - 0.12 * land;
    this.rigScale.y *= sy;
    this.rigScale.x *= 1 / Math.sqrt(sy);
    this.rigScale.z *= 1 / Math.sqrt(sy);
    if (tuck > 0.05) this.plantMode = 'none';
    this.rigEuler.x += -0.12 * crouch + 0.16 * air - 0.08 * land;
    this.rot('spine', 0.1 * crouch - 0.1 * air, 0, 0);
    this.rot('head', 0.12 * crouch - 0.16 * air, 0, 0);
    this.rot('jaw', 0.2 * air + 0.1 * launch, 0, 0);
    // legs: bent in crouch, tucked up in air, absorb on land
    const bend = 0.55 * crouch + 1.7 * tuck + 0.6 * land;
    const upSw = -0.22 * crouch - 0.95 * tuck + 0.2 * land;
    for (let si = 0; si < 2; si++) {
      const s = si === 0 ? 'L' : 'R';
      this.rot(`fore${s}Upper`, upSw - 0.3 * launch, 0, 0);
      this.rot(`fore${s}Lower`, bend, 0, 0);
      this.rot(`fore${s}Paw`, -0.4 * tuck, 0, 0);
      this.rot(`hind${s}Upper`, upSw * 0.9 - 0.35 * launch, 0, 0);
      this.rot(`hind${s}Lower`, bend * 0.95 + 0.2 * launch, 0, 0);
      this.rot(`hind${s}Paw`, -0.35 * tuck, 0, 0);
    }
    this.rot('foreLUpper', 0, 0, -0.1 * (crouch + tuck));
    this.rot('foreRUpper', 0, 0, 0.1 * (crouch + tuck));
    this.rigEuler.x += 0.12 * air - 0.08 * crouch;
    this.rigPos.z += 0.06 * air;
    const n = this.tailBones.length;
    for (let k = 0; k < n; k++) {
      this.rotIdx(this.tailBones[k], 0.1 * crouch - 0.16 * air + 0.06 * land, 0, 0);
    }
    if (this.style === 'float' && this.earIdx.length === 2) {
      const spread = 0.6 * air + 0.2 * crouch;
      this.rotIdx(this.earIdx[0][0], 0, 0, -spread);
      this.rotIdx(this.earIdx[0][1], 0, 0, -spread * 0.7);
      this.rotIdx(this.earIdx[1][0], 0, 0, spread);
      this.rotIdx(this.earIdx[1][1], 0, 0, spread * 0.7);
    }
    if (this.style === 'bat' && this.wingIdx.length === 2) {
      const spread = 0.5 * air + 0.2 * crouch;
      this.rotIdx(this.wingIdx[0][0], 0, 0, spread);
      this.rotIdx(this.wingIdx[0][1], 0, 0, spread * 0.7);
      this.rotIdx(this.wingIdx[1][0], 0, 0, -spread);
      this.rotIdx(this.wingIdx[1][1], 0, 0, -spread * 0.7);
    }
  }

  private dodgePose(u: number): void {
    const style = this.style;
    const e = ss(0, 0.12, u) * (1 - ss(0.85, 1, u));
    this.plantMode = 'mesh';
    if (style === 'float' || style === 'bat' || style === 'owl' || style === 'queen') {
      // quick backward twirl dash
      if (style === 'owl' || style === 'queen') this.plantMode = 'none';
      const sp = Math.sin(Math.PI * clamp01((u - 0.08) / 0.84));
      this.rigPos.z -= 0.25 * sp;
      this.rigEuler.y += Math.PI * 2 * ss(0.05, 0.95, u);
      this.rigEuler.x += 0.2 * sp;
      if (style === 'owl' || style === 'queen') this.rigPos.y += 0.12 * e;
      this.rigScale.y *= 1 - 0.08 * e;
      if (style === 'float' && this.earIdx.length === 2) {
        this.rotIdx(this.earIdx[0][0], 0, 0, -0.45 * e);
        this.rotIdx(this.earIdx[0][1], 0, 0, -0.35 * e);
        this.rotIdx(this.earIdx[1][0], 0, 0, 0.45 * e);
        this.rotIdx(this.earIdx[1][1], 0, 0, 0.35 * e);
      }
      if ((style === 'bat' || style === 'owl') && this.wingIdx.length === 2) {
        this.rotIdx(this.wingIdx[0][0], 0, 0.7 * e, -0.5 * e + 0.5 * e);
        this.rotIdx(this.wingIdx[0][1], 0, 0.3 * e, -0.4 * e + 0.35 * e);
        this.rotIdx(this.wingIdx[1][0], 0, -0.7 * e, 0.5 * e - 0.5 * e);
        this.rotIdx(this.wingIdx[1][1], 0, -0.3 * e, 0.4 * e - 0.35 * e);
      }
      this.rot('head', 0.15 * e, 0, 0);
      return;
    }
    if (style === 'stag' || style === 'warden' || style === 'titan' || style === 'hare' || style === 'mammoth') {
      // quick side dash
      const sp = Math.sin(Math.PI * clamp01((u - 0.06) / 0.88));
      const k = style === 'titan' ? 0.62 : style === 'mammoth' ? 0.72 : style === 'hare' ? 0.9 : 1;
      this.rigPos.x += 0.28 * sp * k;
      this.rigPos.y += 0.05 * sp * k;
      this.rigEuler.z += 0.28 * sp * k;
      this.rigEuler.x += 0.12 * sp * k;
      this.rigScale.y *= 1 - 0.05 * e;
      for (let si = 0; si < 2; si++) {
        const s = si === 0 ? 'L' : 'R';
        this.rot(`fore${s}Upper`, -0.25 * sp * k, 0, 0);
        this.rot(`hind${s}Upper`, 0.2 * sp * k, 0, 0);
      }
      this.rot('head', 0, -0.3 * sp * k, 0);
      return;
    }
    // forward tuck roll: squash into a ball and flip, hugging the ground via mesh contact clamp
    const rollU = ss(0.04, 0.96, u);
    const angle = Math.PI * 2 * rollU;
    const tuck = Math.sin(Math.PI * clamp01((u - 0.02) / 0.96));
    const sy = 1 - 0.34 * tuck;
    this.rigScale.y *= sy;
    this.rigScale.x *= 1 + 0.08 * tuck;
    this.rigScale.z *= 1 + 0.04 * tuck;
    this.rigEuler.x += angle;
    this.rigPos.y += 0.02;
    this.rot('head', 0.45 * tuck, 0, 0);
    this.rot('neck', 0.25 * tuck, 0, 0);
    this.rot('spine', 0.3 * tuck, 0, 0);
    this.rot('jaw', 0.15 * tuck, 0, 0);
    for (let si = 0; si < 2; si++) {
      const s = si === 0 ? 'L' : 'R';
      this.rot(`fore${s}Upper`, -0.65 * tuck, 0, 0);
      this.rot(`fore${s}Lower`, 1.3 * tuck, 0, 0);
      this.rot(`fore${s}Paw`, 0.4 * tuck, 0, 0);
      this.rot(`hind${s}Upper`, 0.45 * tuck, 0, 0);
      this.rot(`hind${s}Lower`, 1.35 * tuck, 0, 0);
      this.rot(`hind${s}Paw`, 0.4 * tuck, 0, 0);
    }
    const n = this.tailBones.length;
    for (let k = 0; k < n; k++) this.rotIdx(this.tailBones[k], 0.6 * tuck, 0, 0);
    this.eyeOpen = 1 - 0.5 * tuck;
  }

  private hurtPose(u: number): void {
    const hit = u < 0.12 ? ss(0, 0.1, u) : 1 - ss(0.12, 0.85, u);
    this.rigPos.z -= 0.14 * hit;
    const sy = 1 - 0.1 * hit;
    this.rigScale.y *= sy;
    this.rigScale.x *= 1 + 0.08 * hit;
    this.rigScale.z *= 1 + 0.04 * hit;
    this.rigEuler.x += -0.07 * hit;
    this.rigEuler.z += 0.05 * hit;
    this.rot('spine', -0.1 * hit, 0.1 * hit, 0.08 * hit);
    this.rot('chest', -0.08 * hit, 0, 0);
    this.rot('neck', -0.15 * hit, -0.1 * hit, 0);
    this.rot('head', -0.22 * hit, -0.12 * hit, 0.1 * hit);
    this.rot('jaw', 0.28 * hit, 0, 0);
    this.rot('foreLUpper', -0.35 * hit, 0, -0.2 * hit);
    this.rot('foreRUpper', -0.35 * hit, 0, 0.2 * hit);
    this.rot('foreLLower', 0.4 * hit, 0, 0);
    this.rot('foreRLower', 0.4 * hit, 0, 0);
    this.rot('hindLUpper', 0.1 * hit, 0, -0.1 * hit);
    this.rot('hindRUpper', 0.1 * hit, 0, 0.1 * hit);
    if (this.earIdx.length === 2) {
      this.rotIdx(this.earIdx[0][0], 0.35 * hit, 0, -0.2 * hit);
      this.rotIdx(this.earIdx[0][1], 0.3 * hit, 0, -0.15 * hit);
      this.rotIdx(this.earIdx[1][0], 0.35 * hit, 0, 0.2 * hit);
      this.rotIdx(this.earIdx[1][1], 0.3 * hit, 0, 0.15 * hit);
    }
    const n = this.tailBones.length;
    for (let k = 0; k < n; k++) this.rotIdx(this.tailBones[k], 0.12 * hit, 0.06 * hit * ((k % 2) * 2 - 1), 0);
    this.eyeOpen = 1 - 0.55 * hit;
  }

  private happyPose(u: number): void {
    const hScale = this.height / 1.5;
    if (this.style === 'queen') {
      this.queenHappyPose(u);
      return;
    }
    if (this.style === 'titan') {
      // gentle bobbing bow and happy fist pump, warm not wild
      const env = ss(0, 0.1, u) * (1 - ss(0.9, 1, u));
      const bounce = Math.abs(Math.sin(u * Math.PI * 3));
      const raise = Math.sin(Math.PI * clamp01(u / 0.92));
      this.rigPos.y += 0.06 * bounce * env;
      this.rigScale.y *= 1 + 0.03 * raise - 0.035 * bounce * env;
      this.rigPos.x += 0.02 * Math.sin(u * Math.PI * 4) * env * hScale * 0.5;
      this.rot('spine', -0.05 * raise, 0.07 * Math.sin(u * Math.PI * 4) * env, 0.04 * Math.sin(u * Math.PI * 4) * env);
      this.rot('chest', -0.04 * raise, 0.05 * Math.sin(u * Math.PI * 4) * env, 0);
      this.rot('neck', -0.06 * raise, 0.09 * Math.sin(u * Math.PI * 4) * env, 0);
      this.rot(
        'head',
        -0.08 * raise + 0.04 * Math.sin(u * Math.PI * 6) * env,
        0.12 * Math.sin(u * Math.PI * 4) * env,
        0.06 * Math.sin(u * Math.PI * 6) * env
      );
      this.rot('jaw', 0.26 * env + 0.06 * raise, 0, 0);
      for (const side of ['L', 'R']) {
        const sg = side === 'L' ? 1 : -1;
        const phase = side === 'L' ? 0 : 0.9;
        this.rot(
          `fore${side}Upper`,
          -0.5 * raise - 0.1 * Math.sin(u * Math.PI * 6 + phase) * env,
          0,
          sg * (0.14 * raise + 0.06 * env)
        );
        this.rot(`fore${side}Lower`, 0.48 * raise + 0.08 * Math.sin(u * Math.PI * 6 + phase) * env, 0, 0);
        this.rot(`fore${side}Paw`, 0.12 * raise, 0, 0);
        this.rot(`hind${side}Upper`, 0.1 * raise - 0.12 * bounce * env, 0, 0);
        this.rot(`hind${side}Lower`, 0.2 * raise + 0.24 * bounce * env, 0, 0);
      }
      this.eyeOpen = 1;
      return;
    }
    if (this.style === 'warden') {
      // lifts both front paws and lets the crystal armour shimmer
      const raise = Math.sin(Math.PI * clamp01(u / 0.92));
      const env = ss(0, 0.08, u) * (1 - ss(0.88, 1, u));
      this.crystalShimmer = env * (0.82 + 0.18 * Math.sin(u * Math.PI * 8));
      this.rigEuler.x += -0.16 * raise;
      this.rigPos.z += -0.08 * raise;
      this.rigScale.y *= 1 + 0.05 * raise;
      this.rigScale.x *= 1 - 0.02 * raise;
      this.rigPos.x += 0.02 * Math.sin(u * Math.PI * 4) * env * hScale;
      this.rot('spine', -0.1 * raise, 0.08 * Math.sin(u * Math.PI * 6) * env, 0);
      this.rot('chest', -0.08 * raise, 0.06 * Math.sin(u * Math.PI * 6) * env, 0);
      this.rot('neck', -0.1 * raise, 0.12 * Math.sin(u * Math.PI * 4) * env, 0);
      this.rot('head', -0.15 * raise, 0.15 * Math.sin(u * Math.PI * 6) * env, 0.08 * Math.sin(u * Math.PI * 4) * env);
      this.rot('jaw', 0.28 * env + 0.08 * raise, 0, 0);
      for (const side of ['L', 'R']) {
        const ph = side === 'L' ? 0 : Math.PI;
        const paddle = Math.sin(u * Math.PI * 12 + ph) * raise;
        this.rot(`fore${side}Upper`, -1.15 * raise + 0.16 * paddle, 0, side === 'L' ? -0.12 * raise : 0.12 * raise);
        this.rot(`fore${side}Lower`, 1.25 * raise + 0.22 * paddle, 0, 0);
        this.rot(`fore${side}Paw`, 0.5 * raise - 0.15 * paddle, 0, 0);
        this.rot(`hind${side}Upper`, 0.2 * raise, 0, 0);
        this.rot(`hind${side}Lower`, 0.35 * raise, 0, 0);
      }
      for (let k = 0; k < this.tailBones.length; k++) {
        this.rotIdx(this.tailBones[k], -0.08 * raise, 0.32 * Math.sin(u * Math.PI * 6 - k * 0.4) * env, 0);
      }
      this.eyeOpen = 1;
      return;
    }
    const hops = 2;
    const hp = (u * hops) % 1;
    const air = Math.sin(Math.PI * clamp01((hp - 0.05) / 0.85));
    const land = bump(hp, 0.82, 0.94, 1.0);
    const spin = Math.PI * 2 * ss(0.04, 0.92, u);
    const env = ss(0, 0.12, u) * (1 - ss(0.88, 1, u));
    this.rigPos.y += 0.18 * air * hScale;
    this.plantLift = this.rigPos.y;
    const sy = 1 + 0.06 * air - 0.07 * land - 0.03 * env;
    this.rigScale.y *= sy;
    this.rigScale.x *= 1 / Math.sqrt(sy);
    this.rigScale.z *= 1 / Math.sqrt(sy);
    this.rigEuler.x += -0.03 * env * air - 0.04 * land;
    this.rigEuler.z += 0.08 * Math.sin(Math.PI * 2 * u * 2) * env;
    // spin the whole body via yaw euler (on top of root facing)
    this.rigEuler.y += spin;
    this.rot('spine', -0.05 * env, 0.15 * Math.sin(u * Math.PI * 12) * env, 0);
    this.rot('head', -0.15 * env, 0.15 * Math.sin(u * Math.PI * 12) * env, 0);
    this.rot('jaw', 0.3 * env, 0, 0);
    const wave = Math.sin(u * Math.PI * 12);
    const raise = 0.9 * air + 0.3 * env;
    this.rot('foreLUpper', -raise, 0, -0.35 * env);
    this.rot('foreRUpper', -raise, 0, 0.35 * env);
    this.rot('foreLLower', 0.25 * env + 0.1 * wave, 0, 0);
    this.rot('foreRLower', 0.25 * env - 0.1 * wave, 0, 0);
    for (let si = 0; si < 2; si++) {
      const s = si === 0 ? 'L' : 'R';
      this.rot(`hind${s}Upper`, -0.3 * air - 0.15 * land, 0, 0);
      this.rot(`hind${s}Lower`, 0.55 * air + 0.4 * land, 0, 0);
    }
    const n = this.tailBones.length;
    for (let k = 0; k < n; k++) {
      this.rotIdx(this.tailBones[k], -0.18 * env, 0.28 * Math.sin(u * Math.PI * 12 - k * 0.5) * env, 0);
    }
    if (this.earIdx.length === 2 && this.style !== 'float') {
      this.rotIdx(this.earIdx[0][0], -0.15 * env, 0, -0.15 * env);
      this.rotIdx(this.earIdx[1][0], -0.15 * env, 0, 0.15 * env);
    }
    if (this.style === 'float' && this.earIdx.length === 2) {
      const flap = Math.sin(u * Math.PI * 14);
      this.rotIdx(this.earIdx[0][0], 0, 0, -0.5 * env + 0.3 * flap * env);
      this.rotIdx(this.earIdx[1][0], 0, 0, 0.5 * env + 0.3 * flap * env);
    }
    if ((this.style === 'bat' || this.style === 'owl') && this.wingIdx.length === 2) {
      const flap = Math.sin(u * Math.PI * 14);
      this.rotIdx(this.wingIdx[0][0], 0, 0, 0.3 * env + 0.45 * flap * env);
      this.rotIdx(this.wingIdx[0][1], 0, 0, 0.2 * flap * env);
      this.rotIdx(this.wingIdx[1][0], 0, 0, -0.3 * env - 0.45 * flap * env);
      this.rotIdx(this.wingIdx[1][1], 0, 0, -0.2 * flap * env);
    }
    this.eyeOpen = 1;
  }

  private faintPose(u: number): void {
    const stagger = bump(u, 0, 0.2, 0.38);
    const fall = ss(0.22, 0.62, u);
    const settle = bump(u, 0.58, 0.68, 0.9);
    const c = 0.4 * this.height;
    const targetY = 0.16 * this.height;
    const angle = 1.38 * fall;
    this.plantMode = 'mesh';
    this.rigEuler.x += -0.06 * stagger;
    this.rigEuler.z += angle;
    // keep the tipped-over body resting on the ground
    this.rigPos.x += c * Math.sin(angle);
    this.rigPos.y += targetY * fall - c * Math.cos(angle) * fall + 0.02 * settle;
    const sy = 1 - 0.04 * fall;
    this.rigScale.y *= sy;
    this.rot('hips', 0, 0, -0.15 * fall);
    this.rot('spine', 0.12 * stagger + 0.1 * fall, 0, 0.1 * fall);
    this.rot('neck', 0.15 * stagger + 0.2 * fall, 0.15 * fall, 0);
    this.rot('head', 0.2 * stagger + 0.25 * fall, 0.15 * fall, 0.2 * fall);
    this.rot('jaw', 0.15 * fall, 0, 0);
    if (this.earIdx.length === 2) {
      this.rotIdx(this.earIdx[0][0], 0.45 * fall, 0, -0.5 * fall);
      this.rotIdx(this.earIdx[0][1], 0.35 * fall, 0, -0.3 * fall);
      this.rotIdx(this.earIdx[1][0], 0.45 * fall, 0, 0.5 * fall);
      this.rotIdx(this.earIdx[1][1], 0.35 * fall, 0, 0.3 * fall);
    }
    for (let si = 0; si < 2; si++) {
      const s = si === 0 ? 'L' : 'R';
      this.rot(`fore${s}Upper`, -0.15 * fall, 0, (s === 'L' ? -1 : 1) * 0.3 * fall);
      this.rot(`fore${s}Lower`, 0.35 * fall, 0, 0);
      this.rot(`hind${s}Upper`, 0.2 * fall, 0, (s === 'L' ? -1 : 1) * 0.25 * fall);
      this.rot(`hind${s}Lower`, 0.4 * fall, 0, 0);
    }
    const n = this.tailBones.length;
    for (let k = 0; k < n; k++) this.rotIdx(this.tailBones[k], 0.2 * fall, 0.08 * fall, 0.05 * fall);
    this.eyeOpen = 1 - 0.95 * ss(0, 0.35, u);
  }

  // ---- springs -----------------------------------------------------------

  private updateSprings(dt: number): void {
    const hScale = this.height / 1.5;
    const t = this.time;
    const sp = this.speed;
    const style = this.style;
    const pose = this.action ? this.action.name : null;
    const sleeping = pose === 'sleep';
    const sitting = pose === 'sit';
    // vertical velocity of the rig (m/s), clamp for stability
    const rawVel = (this.rigPos.y - this.prevRigY) / Math.max(dt, 0.001);
    this.velY += (clamp(rawVel, -4, 4) - this.velY) * (1 - Math.exp(-dt * 22));
    const velY = this.velY;
    const turn = this.turn;

    // tail chain
    const nt = this.tailBones.length;
    const heavyTail = style === 'stag' || style === 'warden' || style === 'titan';
    const hopStyle = style === 'hop' || style === 'toad';
    const tailAmpX = sleeping ? 0.012 : sitting ? 0.025 : hopStyle ? 0.05 : heavyTail ? 0.05 : 0.07;
    const tailAmpY = sleeping
      ? 0.025
      : sitting
        ? 0.15
        : hopStyle
          ? 0.1
          : heavyTail
            ? 0.09
            : style === 'biped' || style === 'mole'
              ? 0.14
              : 0.16;
    const freq = sitting ? 1.05 : sleeping ? 0.7 : 1.15 + sp * 0.6;
    const tailSp = sleeping || sitting ? 1 : 0.65 + 0.7 * sp;
    for (let k = 0; k < nt; k++) {
      const frac = (k + 1) / nt;
      const wx = tailAmpX * Math.sin(t * (sleeping ? 0.8 : 1.35 + sp * 1.2) - k * 0.55) * tailSp;
      const wy = tailAmpY * Math.sin(t * freq * 1.15 - k * 0.62 + 0.5) * tailSp;
      this.tailWave[k] = wx;
      this.tailWaveY[k] = wy;
      const targetX =
        wx -
        clamp(velY * 0.5, -0.4, 0.4) * frac * 0.8 +
        clamp(this.rigEuler.x, -0.5, 0.5) * 0.25 * frac +
        (heavyTail ? this.blight * 0.2 : 0);
      const targetY = wy + clamp(turn * 0.28, -0.6, 0.6) * frac + sp * 0.12 * Math.sin(this.gaitPhase - k * 0.5) * frac;
      const stiff = (heavyTail ? (style === 'warden' ? 88 : 95) : 130) * (1 - 0.38 * frac);
      const damp = 2 * 0.32 * Math.sqrt(stiff);
      const sub = Math.max(1, Math.ceil(dt / 0.012));
      const sdt = dt / sub;
      for (let s = 0; s < sub; s++) {
        const ax = -stiff * (this.tailX[k] - targetX) - damp * this.tailVX[k];
        const ay = -stiff * (this.tailY[k] - targetY) - damp * this.tailVY[k];
        this.tailVX[k] += ax * sdt;
        this.tailVY[k] += ay * sdt;
        this.tailX[k] = clamp(this.tailX[k] + this.tailVX[k] * sdt, -1.2, 1.2);
        this.tailY[k] = clamp(this.tailY[k] + this.tailVY[k] * sdt, -1.3, 1.3);
      }
      this.rotIdx(this.tailBones[k], this.tailX[k] * hScale * 0.4, this.tailY[k] * 0.9, 0);
    }

    // ear chains
    for (let e = 0; e < this.earIdx.length; e++) {
      const side = e === 0 ? 1 : -1;
      // random idle twitch
      this.earTwitchT[e] -= dt;
      if (this.earTwitchT[e] <= 0) {
        this.earTwitchT[e] = sleeping ? 2.6 + this.rand() * 3.0 : 1.8 + this.rand() * 3.4;
        const strength = (sleeping ? 0.55 + this.rand() * 0.5 : 0.7 + this.rand() * 0.7) * (1 - 0.5 * sp);
        const dir = this.rand() > 0.5 ? 1 : -1;
        this.earVZ[e * 2] += dir * strength * 3.2;
        this.earVX[e * 2] += (this.rand() - 0.5) * strength * 1.4;
      }
      const flop =
        style === 'hop' || style === 'toad'
          ? 1.5
          : style === 'float'
            ? 0.3
            : style === 'bat'
              ? 0.85
              : style === 'bulldog'
                ? 1.35
                : style === 'hare'
                  ? 1.25
                  : style === 'owl'
                    ? 0.85
                    : style === 'mammoth'
                      ? 1.15
                      : 1.0;
      const blightDroop = heavyTail ? this.blight * 0.62 : 0;
      const baseX =
        (style === 'float' ? 0 : -0.2 * sp) -
        clamp(velY * 0.45, -0.5, 0.5) * 0.8 * flop +
        blightDroop +
        (sleeping ? 0.22 : 0);
      const baseZ =
        (style === 'float' ? 0.06 : -0.05 - 0.06 * sp) * side +
        clamp(turn * 0.12, -0.35, 0.35) * side +
        blightDroop * 0.5 * side +
        (sleeping ? 0.34 * side : 0);
      for (let b = 0; b < 2; b++) {
        const i = e * 2 + b;
        let targetX = b === 0 ? baseX : baseX * 0.6 + this.earX[i - 1] * 0.65;
        let targetZ = b === 0 ? baseZ : baseZ * 0.5 + this.earZ[i - 1] * 0.6;
        if (this.style === 'float' && this.action === null) {
          targetX = 0;
          targetZ = 0;
        }
        const stiff = b === 0 ? 150 : 85;
        const damp = 2 * 0.28 * Math.sqrt(stiff);
        const sub = Math.max(1, Math.ceil(dt / 0.012));
        const sdt = dt / sub;
        for (let s = 0; s < sub; s++) {
          const ax = -stiff * (this.earX[i] - targetX) - damp * this.earVX[i];
          const az = -stiff * (this.earZ[i] - targetZ) - damp * this.earVZ[i];
          this.earVX[i] += ax * sdt;
          this.earVZ[i] += az * sdt;
          this.earX[i] = clamp(this.earX[i] + this.earVX[i] * sdt, -1.0, 1.0);
          this.earZ[i] = clamp(this.earZ[i] + this.earVZ[i] * sdt, -1.1, 1.1);
        }
        this.rotIdx(this.earIdx[e][b], this.earX[i], 0, this.earZ[i]);
      }
    }
  }

  // ---- write to three ----------------------------------------------------

  private finalize(dt: number, rigRoot: THREE.Group): void {
    this.euler.set(this.rigEuler.x, this.rigEuler.y, this.rigEuler.z, 'XYZ');
    this.rigQuat.setFromEuler(this.euler);

    let alpha = 1;
    if (this.blending) {
      this.blendT += dt;
      alpha = ss(0, 1, clamp01(this.blendT / this.blendDur));
      if (this.blendT >= this.blendDur) {
        this.blending = false;
        this.poseBlend = false;
      }
    }
    if (this.waking) {
      if (this.blending) {
        this.eyeOpen = 0.04 + 0.96 * ss(0, 1, clamp01(this.blendT / this.blendDur));
      } else {
        this.waking = false;
      }
    }

    for (let i = 0; i < this.nb; i++) {
      this.euler.set(this.px[i], this.py[i], this.pz[i], 'XYZ');
      this.targetQ.setFromEuler(this.euler);
      const b = this.bones[i];
      if (alpha >= 1) {
        b.quaternion.copy(this.targetQ);
        b.scale.set(this.sx[i], this.sy[i], this.sz[i]);
      } else {
        b.quaternion.slerpQuaternions(this.startQ[i], this.targetQ, alpha);
        b.scale.set(
          lerp(this.startSX[i], this.sx[i], alpha),
          lerp(this.startSY[i], this.sy[i], alpha),
          lerp(this.startSZ[i], this.sz[i], alpha)
        );
      }
    }

    if (this.bookIdx >= 0) {
      const at = this.bones[this.bookIdx].position.copy(this.bookRest).add(this.bookShift);
      if (alpha < 1) at.lerpVectors(this.bookFrom, at, alpha);
      this.spreadNow = this.spreadFrom + (this.bookSpread - this.spreadFrom) * Math.min(1, alpha);
      this.setBoneX('bookL', this.spreadNow);
      this.setBoneX('leaf', this.spreadNow);
      this.setBoneX('bookR', -this.spreadNow);
    }

    if (alpha >= 1) {
      rigRoot.position.copy(this.rigPos);
      rigRoot.quaternion.copy(this.rigQuat);
      rigRoot.scale.copy(this.rigScale);
    } else {
      rigRoot.position.lerpVectors(this.startPos, this.rigPos, alpha);
      rigRoot.quaternion.slerpQuaternions(this.startRigQuat, this.rigQuat, alpha);
      rigRoot.scale.lerpVectors(this.startScale, this.rigScale, alpha);
    }

    // Ground contact: plant the paws, then refine with sampled skinned vertices.
    if (
      (this.plantMode === 'soles' || this.plantMode === 'mesh') &&
      (this.soleBones.length > 0 || this.sampleCount > 0)
    ) {
      const q = this.tmpRigQ.copy(rigRoot.quaternion);
      const p = this.tmpRigP.copy(rigRoot.position);
      const s = this.tmpRigS.copy(rigRoot.scale);
      rigRoot.position.set(0, 0, 0);
      rigRoot.quaternion.identity();
      rigRoot.scale.set(1, 1, 1);
      rigRoot.updateMatrixWorld(true);
      const soft = this.poseBlend && this.blending;
      const [qx, qy, qz, qw] = [q.x, q.y, q.z, q.w];
      const r10 = 2 * (qx * qy + qz * qw);
      const r11 = 1 - 2 * (qx * qx + qz * qz);
      const r12 = 2 * (qy * qz - qx * qw);
      if (!soft && this.plantMode === 'soles' && this.soleBones.length > 0) {
        let minY = Infinity;
        for (const sb of this.soleBones) {
          const m = this.bones[sb.bone].matrixWorld.elements;
          const lx = (m[4] * sb.localY + m[12]) * s.x;
          const ly = (m[5] * sb.localY + m[13]) * s.y;
          const lz = (m[6] * sb.localY + m[14]) * s.z;
          const wy = r10 * lx + r11 * ly + r12 * lz + p.y;
          if (wy < minY) minY = wy;
        }
        if (Number.isFinite(minY)) {
          this.rigPos.y += this.plantLift - minY;
          p.y = this.rigPos.y;
        }
      }
      const limit = soft
        ? this.sampleCount
        : this.plantMode === 'mesh'
          ? this.sampleCount
          : Math.min(this.sampleCount, this.sampleFootCount);
      const poseLimit = soft
        ? this.poseSampleCount
        : this.plantMode === 'mesh' && this.plantPose
          ? this.poseSampleCount
          : 0;
      if (limit > 0 || poseLimit > 0) {
        let minY = Infinity;
        const sp = this.samplePos,
          sj = this.sampleJoints,
          sw = this.sampleWeights;
        for (let i = 0; i < limit; i++) {
          let lx = 0,
            ly = 0,
            lz = 0;
          const o = i * 4;
          for (let k = 0; k < 4; k++) {
            const w = sw[o + k];
            if (w === 0) continue;
            const ji = sj[o + k];
            const m = this.bones[ji].matrixWorld.elements;
            const rw = this.restWorld[ji];
            const bx = sp[i * 3] - rw[0];
            const by = sp[i * 3 + 1] - rw[1];
            const bz = sp[i * 3 + 2] - rw[2];
            lx += w * (m[0] * bx + m[4] * by + m[8] * bz + m[12]);
            ly += w * (m[1] * bx + m[5] * by + m[9] * bz + m[13]);
            lz += w * (m[2] * bx + m[6] * by + m[10] * bz + m[14]);
          }
          const wy = r10 * (lx * s.x) + r11 * (ly * s.y) + r12 * (lz * s.z) + p.y;
          if (wy < minY) minY = wy;
        }
        if (poseLimit > 0) {
          const pp = this.poseSamplePos,
            pj = this.poseSampleJoints,
            pw = this.poseSampleWeights;
          for (let i = 0; i < poseLimit; i++) {
            let lx = 0,
              ly = 0,
              lz = 0;
            const o = i * 4;
            for (let k = 0; k < 4; k++) {
              const w = pw[o + k];
              if (w === 0) continue;
              const ji = pj[o + k];
              const m = this.bones[ji].matrixWorld.elements;
              const rw = this.restWorld[ji];
              const bx = pp[i * 3] - rw[0];
              const by = pp[i * 3 + 1] - rw[1];
              const bz = pp[i * 3 + 2] - rw[2];
              lx += w * (m[0] * bx + m[4] * by + m[8] * bz + m[12]);
              ly += w * (m[1] * bx + m[5] * by + m[9] * bz + m[13]);
              lz += w * (m[2] * bx + m[6] * by + m[10] * bz + m[14]);
            }
            const wy = r10 * (lx * s.x) + r11 * (ly * s.y) + r12 * (lz * s.z) + p.y;
            if (wy < minY) minY = wy;
          }
        }
        if (Number.isFinite(minY)) {
          if (soft) {
            p.y -= minY;
          } else if (this.plantMode === 'mesh') {
            this.rigPos.y -= minY - (this.plantPose ? 0.005 : 0);
            p.y = this.rigPos.y;
          } else if (minY < 0) {
            this.rigPos.y -= minY;
            p.y = this.rigPos.y;
          }
        }
      }
      if (soft) {
        rigRoot.position.copy(p);
      } else {
        rigRoot.position.copy(this.rigPos);
      }
      rigRoot.quaternion.copy(q);
      rigRoot.scale.copy(s);
    }
    this.lastRigPos.copy(rigRoot.position);
    this.lastRigQuat.copy(rigRoot.quaternion);
    this.lastRigScale.copy(rigRoot.scale);
  }

  private readonly tmpRigQ = new THREE.Quaternion();
  private readonly tmpRigP = new THREE.Vector3();
  private readonly tmpRigS = new THREE.Vector3();
}
