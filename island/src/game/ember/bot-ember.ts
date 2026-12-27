import type { BossState, HeroState, InputFrame } from '../entities.ts';
import type { Game } from '../sim.ts';
import { PLAYABLES, TUNING } from '../tuning.ts';
import type { AbilityId } from '../tuning.ts';
import { angleDiff, clamp, dist, yawFromDir } from '../util.ts';
import { distToSegment } from '../../world/noise.ts';
import type { EmberRule } from './rule.ts';
import type { PoolView } from './shared.ts';
import { getEmberRule } from './shared.ts';
import { TITAN_TUNING } from './tuning-enemies.ts';
import { RULE_TUNING } from './tuning-rule.ts';
import { tideCallPool } from '../second/bot-tide.ts';
import { titanStateOf } from './titan.ts';
import type { EmberThreatOut } from './bot-kits.ts';

export interface EmberBotMemory {
  reactionTime: number;
  emberSeen: Map<number, number>;
  strafeDir: number;
  swapHoldT?: number;
  rng?: () => number;
}

export type EmberPlanKind = 'none' | 'start' | 'titan' | 'harden' | 'burst';

export interface EmberPlanState {
  active: boolean;
  kind: EmberPlanKind;
  poolIndex: number;
  moveX: number;
  moveZ: number;
  castSlot: 0 | 1 | 2;
  swapHero: number;
  standX: number;
  standZ: number;
}

export const emberPlan: EmberPlanState = {
  active: false,
  kind: 'none',
  poolIndex: -1,
  moveX: 0,
  moveZ: 0,
  castSlot: 0,
  swapHero: -1,
  standX: 0,
  standZ: 0,
};

let scratchGame: Game | null = null;
let poolCastWaitT = 0;
let waitPoolIndex = -1;
let waitPoolKind: EmberPlanKind = 'none';
let botSwapHold = 0;
let chooseSlot: 0 | 1 | 2 = 0;
let swapChoice = -1;

const NO_POOLS: readonly PoolView[] = [];
const EMPTY_BOT: EmberBotMemory = { reactionTime: 0, emberSeen: new Map(), strafeDir: 1 };

function poolList(game: Game): readonly PoolView[] {
  const rule = getEmberRule(game) as Partial<EmberRule> | null;
  return rule?.pools ?? NO_POOLS;
}

function poolIndexFor(game: Game, x: number, z: number, islet: number, state?: string): number {
  const pools = poolList(game);
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < pools.length; i++) {
    const p = pools[i]!;
    if (state !== undefined && p.state !== state) continue;
    if (p.islet !== islet) continue;
    const d = dist(x, z, p.x, p.z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function glassDuration(game: Game): number {
  const g = RULE_TUNING.glass;
  return game.boons.has('slowGlass') ? g.duration * g.slowGlassMul : g.duration;
}

function glassOldEnough(game: Game, p: PoolView): boolean {
  const dur = glassDuration(game);
  const age = (1 - clamp(p.left, 0, 1)) * dur;
  return age >= RULE_TUNING.glass.minBurstAge - 1e-3;
}

function castWaitFor(id: AbilityId): number {
  if (id === 'blazeRing' || id === 'cometDive' || id === 'cloverLeap' || id === 'bigHop') return 0.46;
  if (id === 'tideRush') return 0.25;
  return 0.12;
}

function isPoolCastable(id: AbilityId, purpose: EmberPlanKind): boolean {
  if (id === 'burrow' || id === 'starGuard' || id === 'cinderCloak') {
    return false;
  }
  if (purpose === 'harden' && id === 'featherBlink') return false;
  return true;
}

function readyPoolSlot(hero: HeroState, purpose: EmberPlanKind): 0 | 1 | 2 {
  if (hero.down) return 0;
  const def = PLAYABLES[hero.id];
  const eOk = hero.cooldowns.e <= 0 && isPoolCastable(def.eId, purpose);
  const qOk = hero.cooldowns.q <= 0 && isPoolCastable(def.qId, purpose);
  if (purpose === 'harden') {
    if (eOk) return 2;
    if (qOk) return 1;
    return 0;
  }
  if (eOk) return 2;
  if (qOk) return 1;
  return 0;
}

function otherHeroForPool(game: Game, activeIndex: number, purpose: EmberPlanKind, wantWater: boolean): number {
  let anyOther = -1;
  let anyOtherSpeed = -1;
  let anyWater = -1;
  for (let i = 0; i < game.heroes.length; i++) {
    if (i === activeIndex) continue;
    const h = game.heroes[i]!;
    if (h.down || h.cooldowns.swap > 0) continue;
    if (readyPoolSlot(h, purpose) === 0) continue;
    if (h.element === 'water' && anyWater < 0) anyWater = i;
    if (h.speed > anyOtherSpeed) {
      anyOtherSpeed = h.speed;
      anyOther = i;
    }
  }
  if (wantWater) return anyWater >= 0 ? anyWater : anyOther;
  return anyOther;
}

function reacted(bot: EmberBotMemory, game: Game, key: number): boolean {
  let seen = bot.emberSeen.get(key);
  if (seen === undefined) {
    seen = game.time;
    bot.emberSeen.set(key, seen);
    if (bot.emberSeen.size > 300) bot.emberSeen.clear();
  }
  return game.time - seen >= bot.reactionTime;
}

function heroBusy(hero: HeroState): boolean {
  return hero.dodgeActive || hero.leapDur > 0 || hero.dashT > 0 || hero.castKind !== null;
}

function canStartCast(hero: HeroState): boolean {
  if (hero.down || heroBusy(hero)) return false;
  if (hero.attacking && hero.attackPhase !== 'recovery') return false;
  return true;
}

/** Fills `out` with a Titan telegraph, attack, or ring wave that threatens the hero. */
/** A player busy fighting misses some drinks. */
const NOTICE_DRINK = 0.65;

function noticesDrink(mem: EmberBotMemory, seq: number): boolean {
  const key = 5_000_000_000 + seq;
  let v = mem.emberSeen.get(key);
  if (v === undefined) {
    v = (mem.rng?.() ?? 0) < NOTICE_DRINK ? 1 : 0;
    mem.emberSeen.set(key, v);
  }
  return v === 1;
}

export function emberTitanThreat(game: Game, b: BossState, hero: HeroState, out: EmberThreatOut): boolean {
  out.time = Infinity;
  out.dirX = 0;
  out.dirZ = 1;
  out.sub = 0;
  if (b.state === 'purified' || b.state === 'dead') return false;
  const st = titanStateOf(b);
  if (!st) return false;
  const hx = hero.x;
  const hz = hero.z;
  const hRadius = hero.radius * 0.5;
  if (b.state === 'telegraph') {
    const left = Math.max(0, b.attackDur - b.attackT);
    if (b.attackKind === 'slam') {
      const S = TITAN_TUNING.slam;
      const reach = st.slamRadius + hRadius + 0.15;
      const dAx = hx - st.fistAX;
      const dAz = hz - st.fistAZ;
      const dA = Math.hypot(dAx, dAz);
      const dBx = hx - st.fistBX;
      const dBz = hz - st.fistBZ;
      const dB = Math.hypot(dBx, dBz);
      if (dA <= reach || dB <= reach) {
        const ux = dA <= reach ? dAx : dBx;
        const uz = dA <= reach ? dAz : dBz;
        const l = Math.hypot(ux, uz);
        out.time = left;
        out.dirX = l > 1e-4 ? ux / l : Math.sin(b.yaw);
        out.dirZ = l > 1e-4 ? uz / l : Math.cos(b.yaw);
        out.sub = 1;
        return true;
      }
      const dx = hx - b.x;
      const dz = hz - b.z;
      const d = Math.hypot(dx, dz);
      const sizeMul = st.slamRadius / S.radius;
      const ringStart = S.ringStart * sizeMul;
      const ringWidth = st.ringWidth;
      const ringMax = st.ringMax;
      const bandInner = Math.max(0, ringStart - ringWidth * 0.5 - hRadius);
      const bandOuter = ringMax + ringWidth * 0.5 + hRadius;
      if (d >= bandInner && d <= bandOuter) {
        const travel = Math.max(0, (d - ringWidth * 0.5 - ringStart) / S.ringSpeed);
        const inward = d - bandInner <= bandOuter - d;
        const l = d || 1;
        out.time = left + travel;
        out.dirX = (inward ? -dx : dx) / l;
        out.dirZ = (inward ? -dz : dz) / l;
        out.sub = 2;
        return true;
      }
      return false;
    }
    if (b.attackKind === 'bellows') {
      const dx = hx - b.x;
      const dz = hz - b.z;
      const d = Math.hypot(dx, dz);
      const half = st.bellowsAngle * 0.5;
      let inside = false;
      if (d <= hRadius) inside = true;
      else if (d <= st.bellowsLength + hRadius) {
        const ang = Math.abs(angleDiff(yawFromDir(dx, dz), b.attackDir));
        const margin = Math.asin(Math.min(1, hRadius / Math.max(0.001, d)));
        inside = ang <= half + margin;
      }
      if (!inside) return false;
      const bearing = yawFromDir(dx, dz);
      const delta = angleDiff(bearing, b.attackDir);
      const side = delta >= 0 ? 1 : -1;
      const ux = Math.cos(bearing) * side;
      const uz = -Math.sin(bearing) * side;
      const awayX = d > 1e-4 ? dx / d : Math.sin(b.attackDir);
      const awayZ = d > 1e-4 ? dz / d : Math.cos(b.attackDir);
      const mx = ux * 0.75 + awayX * 0.5;
      const mz = uz * 0.75 + awayZ * 0.5;
      const l = Math.hypot(mx, mz) || 1;
      out.time = left;
      out.dirX = mx / l;
      out.dirZ = mz / l;
      out.sub = 3;
      return true;
    }
    if (b.attackKind === 'coals') {
      const cfg = TITAN_TUNING.coals;
      const reach = st.coalRadius + hRadius + 0.15;
      for (let i = 0; i < cfg.count; i++) {
        const cx = st.coalX[i]!;
        const cz = st.coalZ[i]!;
        const dx = hx - cx;
        const dz = hz - cz;
        const d = Math.hypot(dx, dz);
        if (d > reach) continue;
        out.time = left;
        out.dirX = d > 1e-4 ? dx / d : 1;
        out.dirZ = d > 1e-4 ? dz / d : 0;
        out.sub = 4 + i;
        return true;
      }
    }
    return false;
  }
  if (b.state === 'phase' && !b.phaseShockDone) {
    const dx = hx - b.x;
    const dz = hz - b.z;
    const d = Math.hypot(dx, dz);
    if (d <= TITAN_TUNING.transitionShockRadius + hRadius + 0.15) {
      const l = d || 1;
      out.time = Math.max(0, b.attackDur - b.attackT);
      out.dirX = d > 1e-4 ? dx / l : 1;
      out.dirZ = d > 1e-4 ? dz / l : 0;
      out.sub = 7;
      return true;
    }
    return false;
  }
  if (st.ringActive) {
    const dx = hx - b.x;
    const dz = hz - b.z;
    const d = Math.hypot(dx, dz);
    const band = st.ringWidth * 0.5 + hRadius + 0.1;
    if (d >= st.ringR - band && d <= st.ringMax + st.ringWidth * 0.5 + hRadius && d > 1e-4) {
      const tHit = Math.max(0, (d - band - st.ringR) / st.ringSpeed);
      const outward = d > (st.ringMax * 0.5 + st.ringR) * 0.5;
      out.time = tHit;
      out.dirX = (outward ? dx : -dx) / d;
      out.dirZ = (outward ? dz : -dz) / d;
      out.sub = 8;
      return true;
    }
  }
  void game;
  return false;
}

function pointInLava(game: Game, x: number, z: number, margin: number): boolean {
  const pools = poolList(game);
  for (let i = 0; i < pools.length; i++) {
    const p = pools[i]!;
    if (p.state !== 'lava') continue;
    if (dist(x, z, p.x, p.z) <= p.r + margin) return true;
  }
  return pointInSurge(game, x, z, margin, true);
}

function pointInSurge(game: Game, x: number, z: number, margin: number, includeWarn: boolean): boolean {
  const rule = getEmberRule(game) as Partial<EmberRule> | null;
  const surges = rule?.surges;
  if (!surges) return false;
  for (let i = 0; i < surges.length; i++) {
    const s = surges[i]!;
    if (s.state === 'idle') continue;
    if (s.state === 'warn' && !includeWarn) continue;
    const seg = distToSegment(x, z, s.ax, s.az, s.bx, s.bz);
    if (seg.dist <= s.w * 0.5 + margin) return true;
  }
  return false;
}

function pathHazard(
  game: Game,
  hero: HeroState,
  x: number,
  z: number,
  dirX: number,
  dirZ: number,
  maxAhead: number
): boolean {
  const margin = hero.radius + 0.12;
  for (let k = 1; k <= 5; k++) {
    const s = k * 0.28;
    if (s > maxAhead + 0.02) break;
    if (pointInLava(game, x + dirX * s, z + dirZ * s, margin)) return true;
  }
  return false;
}

/** True if a dodge from the hero's spot in this direction would land in lava or a surge channel. */
function dodgeLandsDangerous(game: Game, hero: HeroState, dx: number, dz: number): boolean {
  const dodgeDist = TUNING.dodge.distance;
  const margin = hero.radius * 0.5;
  for (let k = 1; k <= 4; k++) {
    const t = k / 4;
    const px = hero.x + dx * (dodgeDist + 0.25) * t;
    const pz = hero.z + dz * (dodgeDist + 0.25) * t;
    if (pointInLava(game, px, pz, margin)) return true;
  }
  return false;
}

let safeDodgeX = 0;
let safeDodgeZ = 0;

export function emberSafeDodge(game: Game, hero: HeroState, dirX: number, dirZ: number): boolean {
  const angles = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35, 1.9, -1.9, 2.6, -2.6, Math.PI];
  for (let i = 0; i < angles.length; i++) {
    const a = angles[i]!;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const dx = dirX * c - dirZ * s;
    const dz = dirX * s + dirZ * c;
    const l = Math.hypot(dx, dz) || 1;
    const nx = dx / l;
    const nz = dz / l;
    if (!dodgeLandsDangerous(game, hero, nx, nz)) {
      safeDodgeX = nx;
      safeDodgeZ = nz;
      return true;
    }
  }
  safeDodgeX = dirX;
  safeDodgeZ = dirZ;
  return false;
}

export function emberSafeDodgeX(): number {
  return safeDodgeX;
}

export function emberSafeDodgeZ(): number {
  return safeDodgeZ;
}

let outMoveX = 0;
let outMoveZ = 0;

export function emberSteeredMoveX(): number {
  return outMoveX;
}

export function emberSteeredMoveZ(): number {
  return outMoveZ;
}

/** Urgent exit vector out of a warning or flowing surge channel, if standing in one. */
function surgeExit(game: Game, hero: HeroState, bot: EmberBotMemory): boolean {
  const rule = getEmberRule(game) as Partial<EmberRule> | null;
  const surges = rule?.surges;
  if (!surges) return false;
  const margin = hero.radius + 0.25;
  for (let i = 0; i < surges.length; i++) {
    const s = surges[i]!;
    if (s.state === 'idle') continue;
    const seg = distToSegment(hero.x, hero.z, s.ax, s.az, s.bx, s.bz);
    if (seg.dist > s.w * 0.5 + margin) continue;
    const vx = s.bx - s.ax;
    const vz = s.bz - s.az;
    const vl = Math.hypot(vx, vz) || 1;
    const px = -vz / vl;
    const pz = vx / vl;
    let cx: number;
    let cz: number;
    if (seg.dist > 0.05) {
      const qx = s.ax + vx * seg.t;
      const qz = s.az + vz * seg.t;
      cx = hero.x - qx;
      cz = hero.z - qz;
      const cl = Math.hypot(cx, cz) || 1;
      cx /= cl;
      cz /= cl;
    } else {
      const side = bot.strafeDir >= 0 ? 1 : -1;
      cx = px * side;
      cz = pz * side;
    }
    outMoveX = cx;
    outMoveZ = cz;
    return true;
  }
  return false;
}

/**
 * Steers a desired movement so the bot walks around lava and keeps out of surge channels.
 * Writes the result through emberSteeredMoveX/Z.
 */
export function emberSteerMovement(
  game: Game,
  hero: HeroState,
  bot: EmberBotMemory,
  mx: number,
  mz: number,
  maxAhead: number
): void {
  const ahead = maxAhead > 0 ? maxAhead : 1.4;
  const len = Math.hypot(mx, mz);
  if (len < 1e-4) {
    outMoveX = 0;
    outMoveZ = 0;
    return;
  }
  const nx = mx / len;
  const nz = mz / len;
  if (surgeExit(game, hero, bot)) return;
  const pools = poolList(game);
  for (let i = 0; i < pools.length; i++) {
    const p = pools[i]!;
    if (p.state !== 'lava') continue;
    const dx = hero.x - p.x;
    const dz = hero.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < p.r + hero.radius + 0.05) {
      const l = d || 1;
      outMoveX = d > 1e-4 ? dx / l : nx;
      outMoveZ = d > 1e-4 ? dz / l : nz;
      return;
    }
  }
  if (!pathHazard(game, hero, hero.x, hero.z, nx, nz, ahead)) {
    outMoveX = nx;
    outMoveZ = nz;
    return;
  }
  const tryRotate = (angle: number): boolean => {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const tx = nx * c - nz * s;
    const tz = nx * s + nz * c;
    if (!pathHazard(game, hero, hero.x, hero.z, tx, tz, ahead)) {
      outMoveX = tx;
      outMoveZ = tz;
      return true;
    }
    return false;
  };
  const order = [0.55, -0.55, 1.05, -1.05, 1.55, -1.55, 2.05, -2.05, 2.6, -2.6];
  for (let i = 0; i < order.length; i++) {
    if (tryRotate(order[i]!)) return;
  }
  // Beside a pool the desired line is blocked: slide around the rim on a consistent side.
  for (let i = 0; i < pools.length; i++) {
    const p = pools[i]!;
    if (p.state !== 'lava') continue;
    const rx = hero.x - p.x;
    const rz = hero.z - p.z;
    const rd = Math.hypot(rx, rz);
    if (rd > p.r + 3.0 || rd < 1e-4) continue;
    const ux = rx / rd;
    const uz = rz / rd;
    const side = -uz * nx + ux * nz >= 0 ? 1 : -1;
    const tx = -uz * side;
    const tz = ux * side;
    const blendX = tx * 0.93 + nx * 0.22;
    const blendZ = tz * 0.93 + nz * 0.22;
    const bl = Math.hypot(blendX, blendZ) || 1;
    const bx = blendX / bl;
    const bz = blendZ / bl;
    if (!pathHazard(game, hero, hero.x, hero.z, bx, bz, ahead)) {
      outMoveX = bx;
      outMoveZ = bz;
      return;
    }
    if (!pathHazard(game, hero, hero.x, hero.z, tx, tz, ahead)) {
      outMoveX = tx;
      outMoveZ = tz;
      return;
    }
  }
  outMoveX = nx;
  outMoveZ = nz;
}

export function emberCurioAllowed(game: Game, kind: string): boolean {
  const hero = game.activeHero();
  if (kind === 'brazier') {
    return !hero.down && hero.hp > RULE_TUNING.curio.brazierHpCost + 15;
  }
  if (kind === 'spring') {
    return game.heroes.some((h) => !h.down && h.hp < h.maxHp - 1);
  }
  return kind === 'nest' || game.heroes.every((h) => !h.down && h.hp > 60);
}

/** True when the hero or its target is close enough to a pool that a reaction could touch it. */
export function emberNearPool(game: Game, hero: HeroState, target: { x: number; z: number } | null): boolean {
  const pools = poolList(game);
  const range = RULE_TUNING.pool.reactionRange + 2;
  for (let i = 0; i < pools.length; i++) {
    const p = pools[i]!;
    if (p.islet !== game.islet || p.state === 'empty') continue;
    if (dist(hero.x, hero.z, p.x, p.z) <= p.r + range) return true;
    if (target && dist(target.x, target.z, p.x, p.z) <= p.r + range) return true;
  }
  return false;
}

export function emberTeamHasWater(game: Game): boolean {
  for (let i = 0; i < game.heroes.length; i++) {
    if (game.heroes[i]!.element === 'water') return true;
  }
  return false;
}

/** Teams without a water familiar save their pool-castable abilities for the Titan's next drink. */
export function emberHoldForDrink(game: Game): boolean {
  const boss = game.boss;
  if (!boss || boss.state === 'purified' || boss.state === 'dead') return false;
  if (emberTeamHasWater(game)) return false;
  const st = titanStateOf(boss);
  if (!st || st.mode === 'drinkWalk' || st.mode === 'drink') return false;
  return st.drinkTimer <= 4;
}

/** True when every hero on the team shares one element, so swaps can never trigger a reaction. */
export function emberMonoElement(game: Game): boolean {
  const first = game.heroes[0]?.element;
  if (!first) return true;
  for (let i = 1; i < game.heroes.length; i++) {
    if (game.heroes[i]!.element !== first) return false;
  }
  return true;
}

/** Regular combat abilities are held back near pools; pool plays are cast through the plan instead. */
export function emberBlocksRegularAbility(
  game: Game,
  hero: HeroState,
  target: { x: number; z: number } | null
): boolean {
  const pools = poolList(game);
  for (let i = 0; i < pools.length; i++) {
    const p = pools[i]!;
    if (p.islet !== game.islet || p.state === 'empty') continue;
    if (dist(hero.x, hero.z, p.x, p.z) <= p.r + 4.6) return true;
    if (target && dist(target.x, target.z, p.x, p.z) <= p.r + 2.2) return true;
  }
  return false;
}

function resetPlan(): void {
  emberPlan.active = false;
  emberPlan.kind = 'none';
  emberPlan.poolIndex = -1;
  emberPlan.moveX = 0;
  emberPlan.moveZ = 0;
  emberPlan.castSlot = 0;
  emberPlan.swapHero = -1;
}

function standPoint(pool: PoolView, hx: number, hz: number): void {
  const dx = hx - pool.x;
  const dz = hz - pool.z;
  const d = Math.hypot(dx, dz);
  const r = pool.r + 0.78;
  if (d > 1e-4) {
    emberPlan.standX = pool.x + (dx / d) * r;
    emberPlan.standZ = pool.z + (dz / d) * r;
  } else {
    emberPlan.standX = pool.x + r;
    emberPlan.standZ = pool.z;
  }
}

function nearEnemiesAt(game: Game, pool: PoolView, radius: number, includeBoss: boolean): number {
  let count = 0;
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i]!;
    if (e.state === 'dead' || e.state === 'purified' || e.state === 'spawn' || e.graceT > 0) continue;
    if (e.isBoss && !includeBoss) continue;
    if (dist(e.x, e.z, pool.x, pool.z) <= radius + e.radius * 0.5) count++;
  }
  return count;
}

function assignPoolTask(
  game: Game,
  hero: HeroState,
  poolIndex: number,
  kind: EmberPlanKind,
  purpose: EmberPlanKind,
  canCastCombat: boolean
): boolean {
  const pools = poolList(game);
  const p = pools[poolIndex];
  if (!p) return false;
  emberPlan.active = true;
  emberPlan.kind = kind;
  emberPlan.poolIndex = poolIndex;
  standPoint(p, hero.x, hero.z);
  const dStand = Math.hypot(emberPlan.standX - hero.x, emberPlan.standZ - hero.z);
  if (dStand > 0.03) {
    emberPlan.moveX = (emberPlan.standX - hero.x) / dStand;
    emberPlan.moveZ = (emberPlan.standZ - hero.z) / dStand;
  }
  const dPool = dist(hero.x, hero.z, p.x, p.z);
  const inRange = purpose === 'start' ? dPool <= p.r + RULE_TUNING.start.gateRange - 0.4 : dPool <= p.r + 0.9;
  const slot = readyPoolSlot(hero, purpose);
  if (inRange && slot !== 0 && canCastCombat && canStartCast(hero)) {
    chooseSlot = slot;
    const pid = PLAYABLES[hero.id];
    poolCastWaitT = castWaitFor(slot === 1 ? pid.qId : pid.eId);
    waitPoolIndex = poolIndex;
    waitPoolKind = kind;
    return true;
  }
  if (slot === 0 && canStartCast(hero)) {
    const activeIndex = hero.index;
    if (kind !== 'start' && p.state === 'lava' && hero.element !== 'water' && (botSwapHold ?? 0) <= 0) {
      const water = otherHeroForPool(game, activeIndex, purpose, true);
      const wh = water >= 0 ? game.heroes[water] : null;
      if (wh && wh.element === 'water' && !PLAYABLES[wh.id].melee) {
        swapChoice = water;
        return true;
      }
    }
    if (kind !== 'titan') {
      const wantWater = purpose === 'harden' && p.state === 'lava' && p.cool < 1 - 1e-4 && hero.element !== 'water';
      swapChoice = otherHeroForPool(game, activeIndex, purpose, wantWater);
    } else {
      let hasWater = false;
      for (let i = 0; i < game.heroes.length; i++) {
        if (game.heroes[i]!.element === 'water') {
          hasWater = true;
          break;
        }
      }
      if (!hasWater) swapChoice = otherHeroForPool(game, activeIndex, purpose, false);
    }
  }
  return true;
}

function pickArenaPool(
  game: Game,
  hero: HeroState,
  bot: EmberBotMemory,
  titanPool: number,
  canCastCombat: boolean
): void {
  const pools = poolList(game);
  const burstRadius = game.boons.has('bigBang') ? RULE_TUNING.glass.bigBangRadius : RULE_TUNING.glass.burstRadius;
  const islet = game.islet;
  let bestBurst = -1;
  let bestBurstCount = 1;
  let bestHarden = -1;
  let bestHardenScore = -1;
  for (let i = 0; i < pools.length; i++) {
    const p = pools[i]!;
    if (p.islet !== islet) continue;
    const dHero = dist(hero.x, hero.z, p.x, p.z);
    if (p.state === 'glass') {
      if (i === titanPool) continue;
      if (!glassOldEnough(game, p)) continue;
      if (dHero > 13) continue;
      const nonBoss = nearEnemiesAt(game, p, burstRadius, false);
      const bossNear = nearEnemiesAt(game, p, burstRadius, true) - nonBoss;
      const total = nonBoss + bossNear;
      if (total < 2) continue;
      if (total > bestBurstCount) {
        bestBurstCount = total;
        bestBurst = i;
      }
    } else if (p.state === 'lava') {
      if (i === titanPool) continue;
      const near = nearEnemiesAt(game, p, p.r + 2.1, false);
      if (near < 3) continue;
      if (dHero > p.r + 2.8) continue;
      const score = near * 10 - dHero + p.cool * 4;
      if (score > bestHardenScore) {
        bestHardenScore = score;
        bestHarden = i;
      }
    }
  }
  if (bestBurst >= 0) {
    const key = 1_000_000_000 + bestBurst * 4096 + pools[bestBurst]!.seq;
    if (reacted(bot, game, key)) {
      assignPoolTask(game, hero, bestBurst, 'burst', 'burst', canCastCombat);
    }
    return;
  }
  if (bestHarden >= 0) {
    const p = pools[bestHarden]!;
    const coolStep = Math.round(p.cool * 3);
    const key = 2_000_000_000 + bestHarden * 4096 + p.seq * 16 + coolStep;
    if (reacted(bot, game, key)) {
      if (assignPoolTask(game, hero, bestHarden, 'harden', 'harden', canCastCombat)) return;
    }
  }
}

/**
 * Chooses what the bot should do this frame in Ember Hollow: open the start gate, harden the pool the
 * Titan walks to, and use abilities near pools when enemies cluster on or beside them.
 */
export function emberUpdatePlan(
  game: Game,
  hero: HeroState,
  bot: EmberBotMemory,
  _frame: InputFrame,
  dt: number,
  canCastCombat: boolean
): void {
  resetPlan();
  chooseSlot = 0;
  swapChoice = -1;
  const mem: EmberBotMemory = bot ?? EMPTY_BOT;
  botSwapHold = mem.swapHoldT ?? 0;
  if (scratchGame !== game) {
    scratchGame = game;
    poolCastWaitT = 0;
    waitPoolIndex = -1;
    waitPoolKind = 'none';
  }
  if (poolCastWaitT > 0) poolCastWaitT = Math.max(0, poolCastWaitT - dt);
  const rule = getEmberRule(game) as Partial<EmberRule> | null;
  const pools = rule?.pools ?? NO_POOLS;
  if (pools.length === 0) return;

  if (poolCastWaitT > 1e-4 && waitPoolIndex >= 0) {
    const wp = pools[waitPoolIndex];
    if (wp) {
      const purpose: EmberPlanKind =
        waitPoolKind === 'titan' ? 'harden' : waitPoolKind === 'start' ? 'start' : waitPoolKind;
      assignPoolTask(game, hero, waitPoolIndex, waitPoolKind, purpose, false);
      emberPlan.castSlot = 0;
      emberPlan.swapHero = -1;
      return;
    }
  }

  if (game.islet === 0 && rule?.startGateOpen && !rule.startGateOpen(game)) {
    const startIdx = poolIndexFor(game, 0, 0, 0, 'lava');
    if (startIdx >= 0) {
      assignPoolTask(game, hero, startIdx, 'start', 'start', canCastCombat);
      if (chooseSlot !== 0) emberPlan.castSlot = chooseSlot;
      if (swapChoice >= 0) emberPlan.swapHero = swapChoice;
    }
    return;
  }

  let titanPool = -1;
  let titanMode = false;
  const boss = game.boss;
  if (boss && boss.state !== 'purified' && boss.state !== 'dead') {
    const st = titanStateOf(boss);
    if (st && (st.mode === 'drinkWalk' || st.mode === 'drink')) {
      titanMode = true;
      titanPool = st.drinkPoolIndex;
      const p = pools[titanPool];
      if (p && p.state === 'lava' && noticesDrink(mem, boss.attackSeq)) {
        const key = 3_000_000_000 + boss.attackSeq * 4 + (st.mode === 'drink' ? 1 : 0);
        if (!reacted(mem, game, key)) {
          emberPlan.active = true;
          emberPlan.kind = 'titan';
          emberPlan.poolIndex = titanPool;
          emberPlan.standX = p.x;
          emberPlan.standZ = p.z;
          return;
        }
        assignPoolTask(game, hero, titanPool, 'titan', 'harden', canCastCombat);
        if (chooseSlot !== 0) emberPlan.castSlot = chooseSlot;
        if (swapChoice >= 0) emberPlan.swapHero = swapChoice;
        return;
      }
    }
  }

  const callPool = tideCallPool(game, hero);
  if (
    callPool >= 0 &&
    boss &&
    noticesDrink(mem, boss.attackSeq) &&
    reacted(mem, game, 4_000_000_000 + boss.attackSeq)
  ) {
    assignPoolTask(game, hero, callPool, 'titan', 'harden', canCastCombat);
    if (chooseSlot !== 0) emberPlan.castSlot = chooseSlot;
    if (swapChoice >= 0) emberPlan.swapHero = swapChoice;
    return;
  }

  pickArenaPool(game, hero, mem, titanMode ? titanPool : -1, canCastCombat);
  if (!emberPlan.active) return;
  if (emberPlan.kind !== 'harden' && emberPlan.kind !== 'burst') return;
  if (chooseSlot === 0 && swapChoice < 0 && poolCastWaitT <= 1e-4) {
    const p = pools[emberPlan.poolIndex];
    if (p && readyPoolSlot(hero, emberPlan.kind) === 0) {
      resetPlan();
      return;
    }
  }
  if (chooseSlot !== 0) emberPlan.castSlot = chooseSlot;
  if (swapChoice >= 0) emberPlan.swapHero = swapChoice;
}

/** Sets up aim/cursor input for a pool cast in explicit-aim mode so the ability lands on the pool. */
export function emberPrepareCast(
  game: Game,
  hero: HeroState,
  frame: InputFrame,
  poolIndex: number,
  slot: 0 | 1 | 2
): void {
  const p = poolList(game)[poolIndex];
  if (!p) return;
  let dx = p.x - hero.x;
  let dz = p.z - hero.z;
  const d = Math.hypot(dx, dz) || 1;
  dx /= d;
  dz /= d;
  const def = PLAYABLES[hero.id];
  const id = slot === 1 ? def.qId : def.eId;
  frame.autoAim = false;
  let ax = dx;
  let az = dz;
  if (id === 'cinderDash' || id === 'honeyCharge' || id === 'tuskRush' || id === 'shellSpin' || id === 'swoop') {
    // Dash along the pool rim so the ability touches the lava without carrying the hero into it.
    const side = hero.index % 2 === 0 ? 1 : -1;
    ax = -dz * side;
    az = dx * side;
  }
  frame.aimX = ax;
  frame.aimZ = az;
  let cx = p.x;
  let cz = p.z;
  if (id === 'cometDive' || id === 'cloverLeap' || id === 'bigHop') {
    // Land just short of the rim so a cooling cast never jumps into the lava.
    const heroToRim = Math.max(0.35, d - (p.r + 0.35));
    cx = hero.x + dx * heroToRim;
    cz = hero.z + dz * heroToRim;
  }
  frame.cursorX = cx;
  frame.cursorZ = cz;
}
