import { Vector3 } from 'three';
import type { PlayableId, WorldView } from '../core/contracts.ts';
import { HERO_ORDER } from './tuning.ts';
import { clamp, mulberry32, wrapAngle, type Rng } from './util.ts';

export type TitleRole = 'nap' | 'play' | 'wander';
export type TitleAnimName = 'sleep' | 'sit' | 'leap' | 'happy' | null;

export interface TitleArea {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export interface TitleView {
  /** Open grass in front of the crystal rock where the familiars live. */
  readonly area: TitleArea;
  /** Camera offset that puts that grass in the part of the screen the menu leaves free. */
  readonly camX: number;
  readonly camZ: number;
}

const WIDE_VIEW: TitleView = { area: { x0: 2.6, x1: 7.6, z0: 0.6, z1: 4.4 }, camX: 4.2, camZ: 0.3 };
const PHONE_VIEW: TitleView = { area: { x0: 1.9, x1: 7.6, z0: 0.8, z1: 4.1 }, camX: 4.6, camZ: -1.9 };
const SMALL_PHONE_VIEW: TitleView = { area: { x0: 3.3, x1: 7.6, z0: 0.8, z1: 4 }, camX: 6, camZ: -1.9 };

export function selectTitleView(width: number, height: number): TitleView {
  if (height > 480) return WIDE_VIEW;
  return width >= 760 ? PHONE_VIEW : SMALL_PHONE_VIEW;
}

export function selectTitleArea(width: number, height: number): TitleArea {
  return selectTitleView(width, height).area;
}

export type TitleWorld = Pick<WorldView, 'islets' | 'isWalkable' | 'resolveMove' | 'heightAt'>;

const Phase = {
  ToNap: 0,
  NapSettle: 1,
  Napping: 2,
  Waking: 3,
  PlayChase: 4,
  PlayCrouch: 5,
  PlayPounce: 6,
  PlayHop: 7,
  WanderTo: 8,
  WanderLook: 9,
  WanderSit: 10,
  WanderCamera: 11,
  WanderVisitGo: 12,
  WanderVisitHop: 13,
  ReducedSit: 14,
} as const;

export interface TitleFamiliarState {
  readonly id: PlayableId;
  role: TitleRole;
  x: number;
  z: number;
  yaw: number;
  speed01: number;
  turnRate: number;
  anim: TitleAnimName;
  animSeq: number;
  lookYaw: number;
  lookPitch: number;
  lookWeight: number;
  sleepAmount: number;
  phase: number;
  phaseT: number;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  visitIdx: number;
  wanderStep: number;
}

export interface TitleButterflyState {
  x: number;
  y: number;
  z: number;
  visible: boolean;
  landed: boolean;
}

const EDGE_MARGIN = 1;
const BODY_RADIUS = 0.48;
const MIN_SEP = 1.7;
const IDLE_SEP = 2.25;
const VISIT_SEP = 1.78;
const WALK_SPEED = 1.35;
const TROT_SPEED = 1.9;
const POUNCE_SPEED = 2.5;
const MAX_LOCO = 2.7;
const TURN_RATE = 2.3;
const AVOID_DIST = 2.8;
// The camera looks down at an angle, so a gap in depth looks smaller than the same gap sideways.
const DEPTH_WEIGHT = 0.7;
const ROLE_MIN = 15;
const ROLE_MAX = 25;

export interface TitleSceneOptions {
  seed?: number;
  area?: TitleArea;
  reducedMotion?: boolean;
  /** The three who live there; the starters unless a team came to visit. */
  cast?: readonly PlayableId[];
}

export class TitleScene {
  readonly familiars: TitleFamiliarState[] = [];
  readonly butterfly: TitleButterflyState = { x: 0, y: 0, z: 0, visible: true, landed: false };
  time = 0;
  area: TitleArea;
  reducedMotion: boolean;

  private readonly world: TitleWorld;
  private readonly seed: number;
  private rng: Rng;
  private readonly from = new Vector3();
  private readonly to = new Vector3();
  private roleTimer = 0;
  private rotateNext = 0;
  private lastSleeper = 0;

  // butterfly internals
  private bfPhase = 0;
  private bfMode = 0; // 0 loop, 1 landing, 2 landed, 3 takeoff
  private bfModeT = 0;
  private bfFromX = 0;
  private bfFromY = 0;
  private bfFromZ = 0;
  private bfLandCd = 4;
  private bfLandDur = 4;
  private bfEvadeT = 0;
  private bfLoopX = 0;
  private bfLoopY = 0;
  private bfLoopZ = 0;

  constructor(world: TitleWorld, opts: TitleSceneOptions = {}) {
    this.world = world;
    this.seed = (opts.seed ?? 1337) >>> 0;
    this.area = opts.area ?? selectTitleArea(1280, 720);
    this.reducedMotion = !!opts.reducedMotion;
    this.rng = mulberry32(this.seed);
    for (let i = 0; i < 3; i++) {
      this.familiars.push({
        id: (opts.cast ?? HERO_ORDER)[i]!,
        role: 'wander',
        x: 0,
        z: 0,
        yaw: 0,
        speed01: 0,
        turnRate: 0,
        anim: null,
        animSeq: 0,
        lookYaw: 0,
        lookPitch: 0,
        lookWeight: 0,
        sleepAmount: 0,
        phase: Phase.WanderTo,
        phaseT: 0,
        targetX: 0,
        targetZ: 0,
        targetYaw: 0,
        visitIdx: 0,
        wanderStep: 0,
      });
    }
    this.reset(this.area);
  }

  private spotX = 0;
  private spotZ = 0;

  reset(area?: TitleArea): void {
    if (area) this.area = area;
    this.rng = mulberry32(this.seed);
    this.time = 0;
    this.roleTimer = ROLE_MIN + this.rng() * (ROLE_MAX - ROLE_MIN);
    this.rotateNext = 1;
    this.bfPhase = this.rng() * Math.PI * 2;
    this.bfMode = 0;
    this.bfModeT = 0;
    this.bfLandCd = 4 + this.rng() * 3;
    this.bfEvadeT = 0;
    this.butterfly.visible = true;
    this.butterfly.landed = false;
    const f0 = this.familiars[0]!;
    const f1 = this.familiars[1]!;
    const f2 = this.familiars[2]!;
    for (const f of this.familiars) {
      f.x = NaN;
      f.z = NaN;
      f.targetX = NaN;
      f.targetZ = NaN;
      f.yaw = 0;
      f.speed01 = 0;
      f.turnRate = 0;
      f.lookYaw = 0;
      f.lookPitch = 0;
      f.lookWeight = 0;
      f.sleepAmount = 0;
      f.phaseT = 0;
      f.visitIdx = 0;
      f.wanderStep = 0;
      f.anim = null;
      f.animSeq++;
    }
    const roles: TitleRole[] = this.reducedMotion ? ['nap', 'wander', 'wander'] : ['nap', 'play', 'wander'];
    const shift = this.reducedMotion ? 0 : this.seed % 3;
    for (let i = 0; i < 3; i++) this.familiars[i]!.role = roles[(i + shift) % 3]!;
    let sleeper = f0;
    for (const f of this.familiars) {
      if (f.role === 'nap') {
        sleeper = f;
        break;
      }
    }
    this.lastSleeper = this.familiars.indexOf(sleeper);
    // sleeper front and centre, already curled up
    this.pickSpot(true, 0, this.lastSleeper);
    sleeper.x = this.spotX;
    sleeper.z = this.spotZ;
    sleeper.yaw = 0.1;
    sleeper.phase = Phase.Napping;
    sleeper.anim = 'sleep';
    sleeper.sleepAmount = 1;
    for (const f of this.familiars) {
      if (f === sleeper) continue;
      this.pickSpot(false, IDLE_SEP, this.familiars.indexOf(f));
      f.x = this.spotX;
      f.z = this.spotZ;
      f.yaw = Math.atan2((this.area.x0 + this.area.x1) * 0.5 - f.x, (this.area.z0 + this.area.z1) * 0.5 - f.z);
      if (this.reducedMotion) {
        f.role = 'wander';
        f.phase = Phase.ReducedSit;
        f.anim = 'sit';
        f.lookWeight = 1;
        f.targetX = NaN;
        f.targetZ = NaN;
      } else if (f.role === 'play') {
        f.phase = Phase.PlayChase;
        f.phaseT = 0;
      } else {
        f.phase = Phase.WanderTo;
        f.phaseT = 0;
        f.wanderStep = Math.floor(this.rng() * 4);
        this.assignWanderDestination(f, this.familiars.indexOf(f));
      }
    }
    this.updateButterfly(0, f0, f1, f2);
  }

  setReducedMotion(on: boolean): void {
    if (this.reducedMotion === on) return;
    this.reducedMotion = on;
    this.reset();
  }

  setViewport(width: number, height: number): void {
    const next = selectTitleArea(width, height);
    const a = this.area;
    if (next.x0 === a.x0 && next.x1 === a.x1 && next.z0 === a.z0 && next.z1 === a.z1) return;
    this.area = next;
    for (let i = 0; i < 3; i++) {
      const f = this.familiars[i]!;
      const outside = !this.inZone(f.x, f.z, 0);
      const targetOut = !Number.isFinite(f.targetX) || !this.inZone(f.targetX, f.targetZ, 0);
      if (f.role === 'nap') {
        if (outside || f.phase === Phase.ToNap) {
          f.phase = Phase.ToNap;
          f.phaseT = 0;
          this.setAnim(f, null);
          f.lookWeight = 0;
          if (this.pickSpot(true, IDLE_SEP, i)) {
            f.targetX = this.spotX;
            f.targetZ = this.spotZ;
          } else {
            const zn = this.area;
            f.targetX = clamp(f.x, zn.x0, zn.x1);
            f.targetZ = (zn.z0 + zn.z1) * 0.5;
          }
        }
      } else if (f.role === 'play') {
        f.targetX = NaN;
        f.targetZ = NaN;
        if (outside) {
          f.phase = Phase.PlayChase;
          f.phaseT = 0;
          this.setAnim(f, null);
        }
      } else if (outside || targetOut) {
        f.phase = Phase.WanderTo;
        f.phaseT = 0;
        this.setAnim(f, null);
        f.lookWeight = 0;
        this.assignWanderDestination(f, i);
      }
    }
  }

  private inZone(x: number, z: number, pad: number): boolean {
    const a = this.area;
    return x >= a.x0 - pad && x <= a.x1 + pad && z >= a.z0 - pad && z <= a.z1 + pad;
  }

  private setAnim(f: TitleFamiliarState, anim: TitleAnimName): void {
    if (f.anim === anim) return;
    f.anim = anim;
    f.animSeq++;
  }

  private pickSpot(frontHalf: boolean, minSep: number, ignoreIdx: number): boolean {
    const zn = this.area;
    const area = this.area;
    const islet = this.world.islets[0] ?? { x: 0, z: 0, radius: 12 };
    const maxR = islet.radius - EDGE_MARGIN - 0.2;
    const pad = 0.06;
    const w = zn.x1 - zn.x0 - pad * 2;
    const h = zn.z1 - zn.z0 - pad * 2;
    const frontMid = Math.max(zn.z0, area.z0 + (area.z1 - area.z0) * 0.5 + 0.02);
    const frontTop = zn.z1 - pad;
    let bestScore = -Infinity;
    let bestX = (zn.x0 + zn.x1) * 0.5;
    let bestZ = (zn.z0 + zn.z1) * 0.5;
    let found = false;
    for (let attempt = 0; attempt < 180; attempt++) {
      const x = zn.x0 + pad + this.rng() * w;
      let pz: number;
      if (frontHalf) {
        pz = frontMid + this.rng() * Math.max(0.01, frontTop - frontMid);
      } else {
        pz = zn.z0 + pad + this.rng() * h;
      }
      if (Math.hypot(x - islet.x, pz - islet.z) > maxR) continue;
      if (!this.world.isWalkable(x, pz)) continue;
      this.from.set(x, 0, pz);
      this.to.set(x, 0, pz);
      this.world.resolveMove(this.from, this.to, BODY_RADIUS);
      if (Math.hypot(this.to.x - x, this.to.z - pz) > 0.03) continue;
      let score = Infinity;
      for (let j = 0; j < 3; j++) {
        if (j === ignoreIdx) continue;
        const o = this.familiars[j]!;
        if (Number.isFinite(o.x)) score = Math.min(score, Math.hypot(x - o.x, (pz - o.z) * DEPTH_WEIGHT));
        if (Number.isFinite(o.targetX))
          score = Math.min(score, Math.hypot(x - o.targetX, (pz - o.targetZ) * DEPTH_WEIGHT));
      }
      if (!found || score > bestScore) {
        found = true;
        bestScore = score;
        bestX = x;
        bestZ = pz;
      }
      if (minSep <= 0) break;
    }
    this.spotX = bestX;
    this.spotZ = bestZ;
    return found && bestScore >= minSep;
  }

  private assignWanderDestination(f: TitleFamiliarState, idx: number): void {
    this.pickSpot(false, IDLE_SEP, idx);
    f.targetX = this.spotX;
    f.targetZ = this.spotZ;
  }

  private perchX = 0;
  private perchY = 0;
  private perchZ = 0;

  private computePerch(s: TitleFamiliarState): void {
    const fx = Math.sin(s.yaw);
    const fz = Math.cos(s.yaw);
    this.perchX = s.x - fx * 0.25;
    this.perchZ = s.z - fz * 0.25;
    this.perchY = this.world.heightAt(this.perchX, this.perchZ) + 0.95;
  }

  private loopPoint(): void {
    const a = this.area;
    const cx = (a.x0 + a.x1) * 0.5;
    const cz = (a.z0 + a.z1) * 0.5;
    const rx = (a.x1 - a.x0) * 0.36;
    const rz = (a.z1 - a.z0) * 0.34;
    const p = this.bfPhase;
    let x = cx + Math.sin(p) * rx + Math.sin(p * 2.3 + 1.1) * Math.min(0.32, rx * 0.2);
    let z = cz + Math.cos(p * 0.83) * rz + Math.cos(p * 1.7 + 0.4) * Math.min(0.28, rz * 0.2);
    x = clamp(x, a.x0 + 0.25, a.x1 - 0.25);
    z = clamp(z, a.z0 + 0.25, a.z1 - 0.25);
    const isl = this.world.islets[0];
    if (isl) {
      const dx = x - isl.x;
      const dz = z - isl.z;
      const d = Math.hypot(dx, dz);
      const maxR = isl.radius - EDGE_MARGIN - 0.2;
      if (d > maxR) {
        x = isl.x + (dx / d) * maxR;
        z = isl.z + (dz / d) * maxR;
      }
    }
    this.bfLoopX = x;
    this.bfLoopZ = z;
    this.bfLoopY = this.world.heightAt(x, z) + 1.5 + Math.sin(p * 1.9 + 0.5) * 0.32;
  }

  private updateButterfly(dt: number, f0: TitleFamiliarState, f1: TitleFamiliarState, f2: TitleFamiliarState): void {
    const speed = this.reducedMotion ? 0.45 : 0.7;
    const boost = this.bfEvadeT > 0 ? 1 + 2.6 * this.bfEvadeT : 1;
    this.bfPhase += dt * speed * boost;
    this.loopPoint();
    let sleeper: TitleFamiliarState | null = null;
    let best = 0.4;
    for (let i = 0; i < 3; i++) {
      const f = i === 0 ? f0 : i === 1 ? f1 : f2;
      if (f.sleepAmount > best) {
        best = f.sleepAmount;
        sleeper = f;
      }
    }
    if (sleeper) this.computePerch(sleeper);
    const b = this.butterfly;
    if (this.bfMode === 0) {
      this.bfLandCd -= dt;
      if (this.bfLandCd <= 0 && sleeper) {
        this.bfMode = 1;
        this.bfModeT = 0;
        this.bfFromX = this.bfLoopX;
        this.bfFromY = this.bfLoopY;
        this.bfFromZ = this.bfLoopZ;
      }
      b.x = this.bfLoopX;
      b.y = this.bfLoopY;
      b.z = this.bfLoopZ;
      b.landed = false;
    } else if (this.bfMode === 1) {
      if (!sleeper) {
        this.bfMode = 3;
        this.bfModeT = 0;
        this.bfFromX = b.x;
        this.bfFromY = b.y;
        this.bfFromZ = b.z;
        b.landed = false;
        return;
      }
      this.bfModeT += dt / 1.15;
      const t = Math.min(1, this.bfModeT);
      const e = t * t * (3 - 2 * t);
      b.x = this.bfFromX + (this.perchX - this.bfFromX) * e;
      b.y = this.bfFromY + (this.perchY - this.bfFromY) * e + Math.sin(t * Math.PI) * 0.28;
      b.z = this.bfFromZ + (this.perchZ - this.bfFromZ) * e;
      b.landed = false;
      if (t >= 1) {
        this.bfMode = 2;
        this.bfModeT = 0;
        this.bfLandDur = 3.2 + this.rng() * 2.4;
        b.landed = true;
      }
    } else if (this.bfMode === 2) {
      this.bfModeT += dt;
      b.x = this.perchX;
      b.y = this.perchY;
      b.z = this.perchZ;
      b.landed = true;
      if (!sleeper || this.bfModeT >= this.bfLandDur) {
        this.bfMode = 3;
        this.bfModeT = 0;
        this.bfFromX = b.x;
        this.bfFromY = b.y;
        this.bfFromZ = b.z;
        b.landed = false;
      }
    } else {
      this.bfModeT += dt / 0.9;
      const t = Math.min(1, this.bfModeT);
      const e = t * t * (3 - 2 * t);
      b.x = this.bfFromX + (this.bfLoopX - this.bfFromX) * e;
      b.y = this.bfFromY + (this.bfLoopY - this.bfFromY) * e + Math.sin(t * Math.PI) * 0.45;
      b.z = this.bfFromZ + (this.bfLoopZ - this.bfFromZ) * e;
      b.landed = false;
      if (t >= 1) {
        this.bfMode = 0;
        this.bfModeT = 0;
        this.bfLandCd = 8 + this.rng() * 7;
      }
    }
    b.visible = true;
  }

  private clampEdge(f: TitleFamiliarState): void {
    const isl = this.world.islets[0];
    if (!isl) return;
    const maxR = isl.radius - EDGE_MARGIN;
    const dx = f.x - isl.x;
    const dz = f.z - isl.z;
    const d = Math.hypot(dx, dz);
    if (d > maxR && d > 1e-5) {
      f.x = isl.x + (dx / d) * maxR;
      f.z = isl.z + (dz / d) * maxR;
    }
  }

  private clampInsideZone(f: TitleFamiliarState): void {
    const a = this.area;
    const cx = clamp(f.x, a.x0 + 0.04, a.x1 - 0.04);
    const cz = clamp(f.z, a.z0 + 0.04, a.z1 - 0.04);
    if (cx === f.x && cz === f.z) return;
    this.from.set(f.x, 0, f.z);
    this.to.set(cx, 0, cz);
    this.world.resolveMove(this.from, this.to, BODY_RADIUS);
    f.x = this.to.x;
    f.z = this.to.z;
    this.clampEdge(f);
  }

  private walk(f: TitleFamiliarState, tx: number, tz: number, speed: number, dt: number, arrive: number): boolean {
    if (Math.hypot(tx - f.x, tz - f.z) <= arrive) {
      f.speed01 = 0;
      f.turnRate = 0;
      return true;
    }
    let aimX = tx - f.x;
    let aimZ = tz - f.z;
    const dist = Math.hypot(aimX, aimZ);
    for (let j = 0; j < 3; j++) {
      const o = this.familiars[j]!;
      if (o === f) continue;
      const ox = o.x - f.x;
      const oz = o.z - f.z;
      const od = Math.hypot(ox, oz);
      const ahead = (ox * aimX + oz * aimZ) / dist;
      if (od > AVOID_DIST || ahead <= 0 || ahead > dist) continue;
      // Step around on the side that is already closer to the way there.
      const side = ox * aimZ - oz * aimX > 0 ? -1 : 1;
      const k = (1.3 * dist * (AVOID_DIST - od)) / (AVOID_DIST - MIN_SEP) / od;
      aimX += oz * side * k;
      aimZ -= ox * side * k;
    }
    const wantYaw = Math.atan2(aimX, aimZ);
    const diff = wrapAngle(wantYaw - f.yaw);
    const maxTurn = TURN_RATE * dt;
    const delta = Math.abs(diff) <= maxTurn ? diff : Math.sign(diff) * maxTurn;
    f.yaw = wrapAngle(f.yaw + delta);
    f.turnRate = delta / Math.max(dt, 1e-4);
    const align = Math.cos(wrapAngle(wantYaw - f.yaw));
    const moveSpeed = align > 0.25 ? speed * Math.min(1, align) : 0;
    if (moveSpeed <= 0) {
      f.speed01 = 0;
      return false;
    }
    const oldX = f.x;
    const oldZ = f.z;
    const wasInside = this.inZone(oldX, oldZ, 0.02);
    const step = Math.min(dist, moveSpeed * dt);
    this.from.set(oldX, 0, oldZ);
    this.to.set(oldX + Math.sin(f.yaw) * step, 0, oldZ + Math.cos(f.yaw) * step);
    this.world.resolveMove(this.from, this.to, BODY_RADIUS);
    f.x = this.to.x;
    f.z = this.to.z;
    this.clampEdge(f);
    if (wasInside) this.clampInsideZone(f);
    const actual = Math.hypot(f.x - oldX, f.z - oldZ);
    f.speed01 = clamp(actual / Math.max(dt, 1e-4) / MAX_LOCO, 0, 1);
    return Math.hypot(tx - f.x, tz - f.z) <= arrive;
  }

  private turnToward(f: TitleFamiliarState, desiredYaw: number, dt: number): number {
    const diff = wrapAngle(desiredYaw - f.yaw);
    const maxTurn = TURN_RATE * dt;
    const delta = Math.abs(diff) <= maxTurn ? diff : Math.sign(diff) * maxTurn;
    f.yaw = wrapAngle(f.yaw + delta);
    f.turnRate = delta / Math.max(dt, 1e-4);
    return Math.abs(wrapAngle(desiredYaw - f.yaw));
  }

  private lookZero(f: TitleFamiliarState): void {
    f.lookYaw = 0;
    f.lookPitch = 0;
    f.lookWeight = 0;
  }

  private lookAt(f: TitleFamiliarState, tx: number, ty: number, tz: number, weight: number): void {
    const dx = tx - f.x;
    const dz = tz - f.z;
    const desired = Math.atan2(dx, dz);
    f.lookYaw = clamp(wrapAngle(desired - f.yaw), -0.85, 0.85);
    const eyeY = this.world.heightAt(f.x, f.z) + 0.85;
    f.lookPitch = clamp(Math.atan2(ty - eyeY, Math.max(0.35, Math.hypot(dx, dz))), -0.45, 0.45);
    f.lookWeight = weight;
  }

  private startRolePhase(f: TitleFamiliarState, idx: number): void {
    f.phaseT = 0;
    f.speed01 = 0;
    f.turnRate = 0;
    f.lookWeight = 0;
    f.targetX = NaN;
    f.targetZ = NaN;
    this.setAnim(f, null);
    if (f.role === 'nap') {
      f.phase = Phase.ToNap;
      if (this.pickSpot(true, IDLE_SEP, idx)) {
        f.targetX = this.spotX;
        f.targetZ = this.spotZ;
      } else {
        f.targetX = clamp(f.x, this.area.x0 + 0.05, this.area.x1 - 0.05);
        f.targetZ = (this.area.z0 + this.area.z1) * 0.5;
      }
    } else if (f.role === 'play') {
      f.phase = Phase.PlayChase;
      f.phaseT = 0;
    } else {
      f.phase = Phase.WanderTo;
      this.assignWanderDestination(f, idx);
    }
  }

  private rotateRoles(): void {
    let sleeperIdx = this.lastSleeper;
    for (let i = 0; i < 3; i++) if (this.familiars[i]!.role === 'nap') sleeperIdx = i;
    let next = this.rotateNext % 3;
    this.rotateNext = (this.rotateNext + 1) % 3;
    if (next === sleeperIdx) next = (next + 1) % 3;
    const sleeper = this.familiars[sleeperIdx]!;
    const chosen = this.familiars[next]!;
    const oldRole = chosen.role;
    if (oldRole === 'nap') return;
    sleeper.role = oldRole;
    chosen.role = 'nap';
    sleeper.phase = Phase.Waking;
    sleeper.phaseT = 0;
    sleeper.speed01 = 0;
    sleeper.turnRate = 0;
    this.setAnim(sleeper, null);
    chosen.phaseT = 0;
    chosen.speed01 = 0;
    chosen.turnRate = 0;
    this.lookZero(chosen);
    this.setAnim(chosen, null);
    chosen.phase = Phase.ToNap;
    if (this.pickSpot(true, IDLE_SEP, next)) {
      chosen.targetX = this.spotX;
      chosen.targetZ = this.spotZ;
    } else {
      chosen.targetX = clamp(chosen.x, this.area.x0 + 0.05, this.area.x1 - 0.05);
      chosen.targetZ = (this.area.z0 + this.area.z1) * 0.5;
    }
    this.lastSleeper = next;
  }

  update(dt: number): void {
    dt = Math.min(Math.max(dt, 0), 0.05);
    if (dt <= 0) return;
    this.time += dt;
    if (!this.reducedMotion) {
      this.roleTimer -= dt;
      if (this.roleTimer <= 0) {
        this.roleTimer = ROLE_MIN + this.rng() * (ROLE_MAX - ROLE_MIN);
        this.rotateRoles();
      }
    }
    if (this.bfEvadeT > 0) this.bfEvadeT = Math.max(0, this.bfEvadeT - dt);
    const f0 = this.familiars[0]!;
    const f1 = this.familiars[1]!;
    const f2 = this.familiars[2]!;
    this.updateButterfly(dt, f0, f1, f2);
    for (let i = 0; i < 3; i++) this.updateFamiliar(this.familiars[i]!, i, dt);
    this.separate();
  }

  private resting(f: TitleFamiliarState): boolean {
    const p = f.phase;
    return (
      p === Phase.Napping ||
      p === Phase.NapSettle ||
      p === Phase.Waking ||
      p === Phase.WanderLook ||
      p === Phase.WanderSit ||
      p === Phase.WanderCamera ||
      p === Phase.ReducedSit
    );
  }

  /** True when somebody already rests too close to settle here. */
  private crowded(f: TitleFamiliarState): boolean {
    for (let j = 0; j < 3; j++) {
      const o = this.familiars[j]!;
      if (o !== f && this.resting(o) && Math.hypot(o.x - f.x, o.z - f.z) < IDLE_SEP) return true;
    }
    return false;
  }

  private separate(): void {
    for (let pass = 0; pass < 28; pass++) {
      let any = false;
      for (let i = 0; i < 3; i++) {
        const a = this.familiars[i]!;
        for (let j = i + 1; j < 3; j++) {
          const b = this.familiars[j]!;
          const sep = MIN_SEP + 0.005;
          let dx = b.x - a.x;
          let dz = b.z - a.z;
          let d = Math.hypot(dx, dz);
          if (d >= sep) continue;
          any = true;
          if (d < 1e-4) {
            dx = 1;
            dz = 0;
            d = 1;
          }
          const nx = dx / d;
          const nz = dz / d;
          const restA = this.resting(a);
          const restB = this.resting(b);
          const push = (sep + 0.005 - d) * (restA !== restB ? 1 : 0.5);
          for (let k = 0; k < 2; k++) {
            if (restA !== restB && (k === 0 ? restA : restB)) continue;
            const f = k === 0 ? a : b;
            const sign = k === 0 ? -1 : 1;
            const ox = f.x;
            const oz = f.z;
            const wasInside = this.inZone(ox, oz, 0.02);
            this.from.set(ox, 0, oz);
            this.to.set(ox + nx * push * sign, 0, oz + nz * push * sign);
            this.world.resolveMove(this.from, this.to, BODY_RADIUS);
            f.x = this.to.x;
            f.z = this.to.z;
            this.clampEdge(f);
            if (wasInside) this.clampInsideZone(f);
          }
        }
      }
      if (!any) break;
    }
  }

  private startEvade(): void {
    this.bfEvadeT = 1.0;
    if (this.bfMode === 1 || this.bfMode === 2) {
      this.bfMode = 3;
      this.bfModeT = 0;
      this.bfFromX = this.butterfly.x;
      this.bfFromY = this.butterfly.y;
      this.bfFromZ = this.butterfly.z;
      this.butterfly.landed = false;
      this.bfLandCd = 8 + this.rng() * 7;
    }
  }

  private updateFamiliar(f: TitleFamiliarState, idx: number, dt: number): void {
    f.speed01 = 0;
    f.turnRate = 0;
    this.lookZero(f);
    const p = f.phase;
    if (p <= Phase.Waking) this.updateNap(f, idx, dt);
    else if (p <= Phase.PlayHop) this.updatePlay(f, idx, dt);
    else this.updateWander(f, idx, dt);
  }

  private updateNap(f: TitleFamiliarState, idx: number, dt: number): void {
    const p = f.phase;
    f.phaseT += dt;
    if (p === Phase.ToNap) {
      f.sleepAmount = Math.max(0, f.sleepAmount - dt / 1.1);
      if (this.walk(f, f.targetX, f.targetZ, WALK_SPEED, dt, 0.14) || f.phaseT > 16) {
        if (this.crowded(f)) {
          this.pickSpot(true, IDLE_SEP, idx);
          f.targetX = this.spotX;
          f.targetZ = this.spotZ;
          f.phaseT = 0;
          return;
        }
        f.phase = Phase.NapSettle;
        f.phaseT = 0;
        f.targetYaw = 0.1;
      }
    } else if (p === Phase.NapSettle) {
      let otherSleeping = false;
      for (let j = 0; j < 3; j++) {
        const o = this.familiars[j]!;
        if (o !== f && o.sleepAmount > 0.05) otherSleeping = true;
      }
      const left = this.turnToward(f, f.targetYaw, dt);
      if (left < 0.06 && !otherSleeping && f.phaseT > 0.35) {
        f.phase = Phase.Napping;
        f.phaseT = 0;
        f.turnRate = 0;
        this.setAnim(f, 'sleep');
      }
    } else if (p === Phase.Napping) {
      f.sleepAmount = Math.min(1, f.sleepAmount + dt / 0.9);
      if (!this.reducedMotion && f.role !== 'nap') {
        f.phase = Phase.Waking;
        f.phaseT = 0;
        this.setAnim(f, null);
      }
    } else {
      f.sleepAmount = Math.max(0, f.sleepAmount - dt / 1.0);
      if (f.sleepAmount <= 0) {
        f.sleepAmount = 0;
        if (this.reducedMotion) {
          f.phase = Phase.ReducedSit;
          f.phaseT = 0;
          this.setAnim(f, 'sit');
          f.lookWeight = 1;
        } else {
          this.startRolePhase(f, idx);
        }
      }
    }
  }

  private updatePlay(f: TitleFamiliarState, idx: number, dt: number): void {
    void idx;
    const b = this.butterfly;
    const p = f.phase;
    f.phaseT += dt;
    if (p === Phase.PlayChase) {
      this.lookAt(f, b.x, b.y, b.z, 0.55);
      if (this.walk(f, b.x, b.z, TROT_SPEED, dt, 1.55) || f.phaseT > 15) {
        f.phase = Phase.PlayCrouch;
        f.phaseT = 0;
        f.speed01 = 0;
        f.turnRate = 0;
        this.startEvade();
      }
    } else if (p === Phase.PlayCrouch) {
      this.lookAt(f, b.x, b.y, b.z, 1);
      const want = Math.atan2(b.x - f.x, b.z - f.z);
      this.turnToward(f, want, dt);
      if (f.phaseT >= 0.55 && this.bfMode === 0) {
        f.phase = Phase.PlayPounce;
        f.phaseT = 0;
        f.targetX = b.x;
        f.targetZ = b.z;
        this.setAnim(f, 'leap');
        this.startEvade();
      }
    } else if (p === Phase.PlayPounce) {
      this.lookAt(f, b.x, b.y, b.z, 0.4);
      this.walk(f, f.targetX, f.targetZ, POUNCE_SPEED, dt, 0.08);
      if (f.phaseT >= 0.55) {
        f.phase = Phase.PlayHop;
        f.phaseT = 0;
        f.speed01 = 0;
        f.turnRate = 0;
        this.lookZero(f);
        this.setAnim(f, 'happy');
      }
    } else {
      if (f.phaseT >= 0.55) {
        f.phase = Phase.PlayChase;
        f.phaseT = 0;
        this.setAnim(f, null);
      }
    }
  }

  private nextWanderStep(f: TitleFamiliarState): void {
    f.wanderStep = (f.wanderStep + 1) % 4;
  }

  private updateWander(f: TitleFamiliarState, idx: number, dt: number): void {
    const p = f.phase;
    f.phaseT += dt;
    if (p === Phase.ReducedSit) {
      if (f.anim !== 'sit') this.setAnim(f, 'sit');
      f.lookYaw = Math.sin(this.time * 0.35 + idx * 1.7) * 0.5;
      f.lookPitch = Math.sin(this.time * 0.23 + idx * 0.9) * 0.12;
      f.lookWeight = 1;
      return;
    }
    const b = this.butterfly;
    if (p === Phase.WanderTo) {
      if (!Number.isFinite(f.targetX)) this.assignWanderDestination(f, idx);
      if (this.walk(f, f.targetX, f.targetZ, WALK_SPEED, dt, 0.14) || f.phaseT > 18) {
        f.phaseT = 0;
        f.speed01 = 0;
        f.turnRate = 0;
        if (this.reducedMotion) {
          f.phase = Phase.ReducedSit;
          this.setAnim(f, 'sit');
          f.lookWeight = 1;
          return;
        }
        const step = f.wanderStep % 4;
        if (step !== 3 && this.crowded(f)) {
          this.assignWanderDestination(f, idx);
          return;
        }
        if (step === 0) {
          f.phase = Phase.WanderLook;
          if (this.rng() < 0.45) {
            f.targetX = NaN;
            f.targetZ = NaN;
          } else {
            const a = this.area;
            f.targetX = a.x0 + 0.2 + this.rng() * (a.x1 - a.x0 - 0.4);
            f.targetZ = a.z0 + 0.2 + this.rng() * (a.z1 - a.z0 - 0.4);
          }
        } else if (step === 1) {
          f.phase = Phase.WanderSit;
          this.setAnim(f, 'sit');
        } else if (step === 2) {
          f.phase = Phase.WanderCamera;
          f.targetYaw = 0;
        } else {
          f.phase = Phase.WanderVisitGo;
          let v = (f.visitIdx + 1) % 3;
          if (v === idx) v = (v + 1) % 3;
          f.visitIdx = v;
        }
      }
    } else if (p === Phase.WanderLook) {
      if (Number.isNaN(f.targetX)) {
        this.lookAt(f, b.x, b.y, b.z, 1);
      } else {
        const gy = this.world.heightAt(f.targetX, f.targetZ) + 0.25;
        this.lookAt(f, f.targetX, gy, f.targetZ, 0.85);
      }
      if (f.phaseT >= 2.2) {
        f.phaseT = 0;
        this.nextWanderStep(f);
        f.phase = Phase.WanderTo;
        this.assignWanderDestination(f, idx);
      }
    } else if (p === Phase.WanderSit) {
      if (f.anim !== 'sit') this.setAnim(f, 'sit');
      f.lookYaw = Math.sin(this.time * 0.42 + idx * 1.9) * 0.55;
      f.lookPitch = Math.sin(this.time * 0.27 + idx * 0.9) * 0.12;
      f.lookWeight = 1;
      if (f.phaseT >= 4.0) {
        f.phaseT = 0;
        this.setAnim(f, null);
        this.nextWanderStep(f);
        f.phase = Phase.WanderTo;
        this.assignWanderDestination(f, idx);
      }
    } else if (p === Phase.WanderCamera) {
      const left = this.turnToward(f, f.targetYaw, dt);
      if (left < 0.05) f.turnRate = 0;
      if (f.phaseT >= 2.4) {
        f.phaseT = 0;
        f.turnRate = 0;
        this.nextWanderStep(f);
        f.phase = Phase.WanderTo;
        this.assignWanderDestination(f, idx);
      }
    } else if (p === Phase.WanderVisitGo) {
      const o = this.familiars[f.visitIdx]!;
      this.lookAt(f, o.x, this.world.heightAt(o.x, o.z) + 0.7, o.z, 0.5);
      if (this.walk(f, o.x, o.z, WALK_SPEED, dt, VISIT_SEP) || f.phaseT > 14) {
        f.phase = Phase.WanderVisitHop;
        f.phaseT = 0;
        f.speed01 = 0;
        f.turnRate = 0;
        this.setAnim(f, 'happy');
      }
    } else {
      const o = this.familiars[f.visitIdx]!;
      const want = Math.atan2(o.x - f.x, o.z - f.z);
      this.turnToward(f, want, dt);
      this.lookZero(f);
      if (f.phaseT >= 0.6) {
        f.phaseT = 0;
        f.turnRate = 0;
        this.setAnim(f, null);
        this.nextWanderStep(f);
        f.phase = Phase.WanderTo;
        this.assignWanderDestination(f, idx);
      }
    }
  }
}
