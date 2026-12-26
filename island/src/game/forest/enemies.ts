import { damageHero, releaseToken, sfx } from '../combat.ts';
import type { EnemyState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import {
  ENEMY_COLORS,
  beginEnemyRecovery,
  faceTarget,
  moveEnemy,
  registerWild,
  startEnemyTelegraph,
  targetPos,
} from '../enemies.ts';
import { heroLost, huntsHero } from '../senses.ts';
import type { Game } from '../sim.ts';
import type { WildBehaviour } from '../stages/types.ts';
import { FIXED_DT, TUNING } from '../tuning.ts';
import { clamp, dist, mulberry32, yawFromDir } from '../util.ts';
import type { Rng } from '../util.ts';
import { WILD_TUNING } from './tuning-enemies.ts';

/** Moon dust lying on the ground: it slows, it does not hurt. */
export interface DustPatch {
  active: boolean;
  x: number;
  z: number;
  radius: number;
  t: number;
  dur: number;
}

/** Briars lying along the line a Briarfang ran down. */
export interface BriarLine {
  active: boolean;
  x: number;
  z: number;
  dir: number;
  length: number;
  width: number;
  t: number;
  dur: number;
  ownerId: number;
}

export interface ForestHazards {
  readonly dust: readonly DustPatch[];
  readonly briars: readonly BriarLine[];
}

interface Hazards extends ForestHazards {
  dust: DustPatch[];
  briars: BriarLine[];
  /** Seconds until briars may hurt a hero again. */
  briarCd: number;
}

/** What the view needs of a Duskpaw that has sunk into its shadow; its x and z are the eyes. */
export interface DuskpawSink {
  active: boolean;
  /** Seconds since it sank. */
  t: number;
}

interface WildState {
  rng: Rng;
  sink: DuskpawSink;
  /** Direction from the hero to where it comes up. */
  behind: number;
  wantX: number;
  wantZ: number;
  /** The marked line: start, end and length. */
  lineX: number;
  lineZ: number;
  length: number;
  fromX: number;
  fromZ: number;
  pounceDamage: number;
}

const states = new WeakMap<EnemyState, WildState>();
const hazards = new WeakMap<Game, Hazards>();

function stateOf(game: Game, e: EnemyState): WildState {
  let s = states.get(e);
  if (!s) {
    s = {
      rng: mulberry32(((game.seed + e.id * 7919) ^ 0x3d0f1a7) >>> 0),
      sink: { active: false, t: 0 },
      behind: 0,
      wantX: 0,
      wantZ: 0,
      lineX: 0,
      lineZ: 0,
      length: 0,
      fromX: 0,
      fromZ: 0,
      pounceDamage: TUNING.enemies.duskpaw.pounceDamage,
    };
    states.set(e, s);
  }
  return s;
}

function hazardsOf(game: Game): Hazards {
  let h = hazards.get(game);
  if (!h) {
    h = { dust: [], briars: [], briarCd: 0 };
    hazards.set(game, h);
  }
  return h;
}

/** Dust and briars on the ground, for the view and the bot. Slots are reused: only `active` ones count. */
export function forestHazards(game: Game): ForestHazards {
  return hazardsOf(game);
}

export function duskpawSink(e: EnemyState): DuskpawSink | null {
  const s = states.get(e);
  return s && e.wild === 'duskpaw' && s.sink.active && isSunk(e) ? s.sink : null;
}

/** Lets one Duskpaw pounce for another damage than its kind. */
export function setPounceDamage(game: Game, e: EnemyState, damage: number): void {
  stateOf(game, e).pounceDamage = damage;
}

function areaMul(e: EnemyState): number {
  return e.elite ? WILD_TUNING.eliteArea : 1;
}

function speedOf(e: EnemyState): number {
  return e.speed * (e.slowT > 0 ? e.slowFactor : 1);
}

function misses(e: EnemyState, s: WildState): boolean {
  return e.missT > 0 && s.rng() < TUNING.react.steam.missChance;
}

function dropWarning(e: EnemyState): void {
  e.telegraph?.destroy();
  e.telegraph = null;
}

function rest(e: EnemyState, s: WildState, seconds: number, cooldown: number): void {
  beginEnemyRecovery(e, seconds);
  e.attackKind = null;
  e.attackCd = cooldown * (0.85 + s.rng() * 0.35);
}

/** Whether a circle touches the part of a line between `from` and `to` metres from its start. */
export function onLine(
  px: number,
  pz: number,
  r: number,
  x: number,
  z: number,
  dir: number,
  from: number,
  to: number,
  halfWidth: number
): boolean {
  const dx = px - x;
  const dz = pz - z;
  const along = dx * Math.sin(dir) + dz * Math.cos(dir);
  const side = Math.abs(dx * Math.cos(dir) - dz * Math.sin(dir));
  return side <= halfWidth + r && along >= from - r && along <= to + r;
}

/** Metres that can be run from x, z before rock or rim stops it. */
function openLength(game: Game, x: number, z: number, dir: number, max: number, radius: number): number {
  const ux = Math.sin(dir);
  const uz = Math.cos(dir);
  const hop = 0.5;
  let done = 0;
  while (done < max) {
    const step = Math.min(hop, max - done);
    game.moveEntity(x + ux * done, z + uz * done, ux * step, uz * step, radius);
    const gained = (game.moveResX - x) * ux + (game.moveResZ - z) * uz - done;
    const off = Math.abs((game.moveResX - x) * uz - (game.moveResZ - z) * ux);
    if (gained < step * 0.6 || off > 0.35) break;
    done += step;
  }
  return Math.max(1, done);
}

function markLine(game: Game, e: EnemyState, s: WildState, tx: number, tz: number, max: number): number {
  const dir = yawFromDir(tx - e.x, tz - e.z);
  s.lineX = e.x;
  s.lineZ = e.z;
  s.length = openLength(game, e.x, e.z, dir, max, e.radius * 0.6);
  return dir;
}

function startRun(e: EnemyState, s: WildState): void {
  dropWarning(e);
  s.fromX = e.x;
  s.fromZ = e.z;
  e.state = 'charge';
  e.stateT = 0;
  e.chargeDist = 0;
  e.chargeHit = false;
}

/** Runs one step down the marked line. The body starts where a blow may have pushed it and ends on the line. */
function runLine(
  game: Game,
  e: EnemyState,
  s: WildState,
  dt: number,
  speed: number,
  width: number,
  damage: number,
  source: string,
  knockback: number
): boolean {
  const before = e.chargeDist;
  e.chargeDist = Math.min(s.length, before + speed * dt);
  const p = e.chargeDist / s.length;
  const ux = Math.sin(e.attackDir);
  const uz = Math.cos(e.attackDir);
  e.x = s.fromX + (s.lineX + ux * s.length - s.fromX) * p;
  e.z = s.fromZ + (s.lineZ + uz * s.length - s.fromZ) * p;
  e.yaw = e.attackDir;
  const h = game.activeHero();
  if (
    !e.chargeHit &&
    !h.down &&
    onLine(h.x, h.z, h.radius * 0.5, s.lineX, s.lineZ, e.attackDir, before, e.chargeDist, width / 2)
  ) {
    e.chargeHit = true;
    if (!misses(e, s)) {
      damageHero(game, h, damage, source, { dirX: ux, dirZ: uz, knockback, attackerId: e.id });
    }
  }
  return e.chargeDist >= s.length;
}

function burst(
  game: Game,
  name: 'dust' | 'fireBurst' | 'moonDust' | 'briarBurst',
  x: number,
  z: number,
  r: number
): void {
  game.vfx.burst(name, game.tmpVec.set(x, game.world.heightAt(x, z) + 0.2, z), { radius: r });
}

// ---------------------------------------------------------------- Duskpaw

function isSunk(e: EnemyState): boolean {
  return e.state === 'charge' && e.attackKind === 'sink';
}

function hidden(game: Game, e: EnemyState): { readonly x: number; readonly z: number } | null {
  const lost = heroLost(game);
  return lost && lost.quiet && huntsHero(game, e) ? lost : null;
}

function spotFree(game: Game, x: number, z: number): boolean {
  return game.world.isWalkable(x, z) && game.withinArena(x, z, 0.6);
}

function standsFree(game: Game, x: number, z: number, radius: number): boolean {
  if (!spotFree(game, x, z)) return false;
  game.moveEntity(x, z, 0, 0, radius);
  return dist(game.moveResX, game.moveResZ, x, z) < 0.05;
}

/** Where it comes up: behind the target, turned aside when there is no ground. */
function findGoal(game: Game, e: EnemyState, s: WildState, tx: number, tz: number, left: number): void {
  const D = WILD_TUNING.duskpaw;
  const reach = left * TUNING.enemies.duskpaw.sinkSpeed;
  for (let k = 0; k < 9; k++) {
    const turn = Math.ceil(k / 2) * 0.45 * (k % 2 === 0 ? 1 : -1);
    const a = s.behind + turn;
    const x = tx + Math.sin(a) * D.behind;
    const z = tz + Math.cos(a) * D.behind;
    if (dist(x, z, e.x, e.z) <= reach && standsFree(game, x, z, e.radius)) {
      s.wantX = x;
      s.wantZ = z;
      return;
    }
  }
  const a = Math.atan2(e.x - tx, e.z - tz);
  s.wantX = tx + Math.sin(a) * D.behind;
  s.wantZ = tz + Math.cos(a) * D.behind;
}

function startSink(game: Game, e: EnemyState, s: WildState, tx: number, tz: number, onHero: boolean): void {
  e.state = 'charge';
  e.attackKind = 'sink';
  e.attackSeq++;
  e.attackT = 0;
  e.attackDur = TUNING.enemies.duskpaw.sinkTime;
  s.sink.active = true;
  s.sink.t = 0;
  s.behind = (onHero ? game.activeHero().yaw + Math.PI : yawFromDir(tx - e.x, tz - e.z)) + (s.rng() - 0.5) * 0.7;
  e.vx = 0;
  e.vz = 0;
  e.graceT = FIXED_DT * 2;
  setAnim(e.anim, 'windup', 0.2);
  burst(game, 'dust', e.x, e.z, 0.9);
  sfx(game, 'hide', e.x, e.z, 0.4, 1.2);
}

function comeUp(e: EnemyState, s: WildState): void {
  s.sink.active = false;
  e.graceT = 0;
  e.y = 0;
}

function lookAround(game: Game, e: EnemyState, s: WildState): void {
  comeUp(e, s);
  burst(game, 'dust', e.x, e.z, 0.9);
  rest(e, s, 0.6, TUNING.enemies.duskpaw.attackCooldown);
  releaseToken(game, e);
}

function updateSink(game: Game, e: EnemyState, s: WildState, dt: number): void {
  const T = TUNING.enemies.duskpaw;
  const D = WILD_TUNING.duskpaw;
  s.sink.t = Math.min(T.sinkTime, s.sink.t + dt);
  const t = s.sink.t;
  const left = T.sinkTime - t;
  // Renewed every step, so a stagger that ends the dive never leaves it untouchable.
  e.graceT = dt * 2;
  e.y = -e.height * clamp(t / 0.15, 0, 1) * 1.15;
  const lost = hidden(game, e);
  const tgt = targetPos(game, e);
  if (lost) {
    s.wantX = lost.x;
    s.wantZ = lost.z;
  } else {
    findGoal(game, e, s, tgt.x, tgt.z, left);
  }
  const dx = s.wantX - e.x;
  const dz = s.wantZ - e.z;
  const d = Math.hypot(dx, dz);
  const step = Math.min(d, T.sinkSpeed * dt);
  if (step > 1e-5) {
    game.moveEntity(e.x, e.z, (dx / d) * step, (dz / d) * step, lost ? 0.3 : e.radius);
    const mx = game.moveResX - e.x;
    const mz = game.moveResZ - e.z;
    // A push out of rock may be longer than the step.
    const m = Math.hypot(mx, mz);
    const k = m > step ? step / m : 1;
    e.x += mx * k;
    e.z += mz * k;
    e.yaw = yawFromDir(dx, dz);
  }
  if (t < T.sinkTime && (d > 0.35 || t < D.minSink)) return;
  if (lost) {
    lookAround(game, e, s);
    return;
  }
  const far = dist(e.x, e.z, tgt.x, tgt.z);
  if (far > T.pounceLength + 1.5) {
    lookAround(game, e, s);
    return;
  }
  comeUp(e, s);
  burst(game, 'dust', e.x, e.z, 1);
  const dir = markLine(game, e, s, tgt.x, tgt.z, T.pounceLength);
  e.yaw = dir;
  startEnemyTelegraph(
    game,
    e,
    'pounce',
    T.pounceTelegraph,
    { kind: 'line', x: e.x, z: e.z, dir, length: s.length, width: T.pounceWidth * areaMul(e) },
    dir
  );
  sfx(game, 'warn', e.x, e.z, 0.4, 1.2);
}

function updateDuskpawIdle(game: Game, e: EnemyState, dt: number): void {
  const s = stateOf(game, e);
  s.sink.active = false;
  e.y = 0;
  const tgt = targetPos(game, e);
  const dx = tgt.x - e.x;
  const dz = tgt.z - e.z;
  const d = Math.hypot(dx, dz) || 1;
  faceTarget(e, tgt.x, tgt.z, dt, 9);
  if (e.attackCd <= 0 && d <= WILD_TUNING.duskpaw.range && game.requestToken(e)) {
    startSink(game, e, s, tgt.x, tgt.z, tgt.isHero && heroLost(game) === null);
    return;
  }
  prowl(game, e, dx / d, dz / d, d, 3.6, 5.6, dt);
}

/** Walks up, backs off, or circles its target between the two distances. */
function prowl(
  game: Game,
  e: EnemyState,
  ux: number,
  uz: number,
  d: number,
  min: number,
  max: number,
  dt: number
): void {
  const step = speedOf(e) * dt;
  if (d > max) moveEnemy(game, e, ux * step, uz * step, dt);
  else if (d < min) moveEnemy(game, e, -ux * step * 0.8, -uz * step * 0.8, dt);
  else {
    const side = (e.id % 2 === 0 ? 1 : -1) * step * 0.6;
    moveEnemy(game, e, -uz * side, ux * side, dt);
  }
}

const DUSKPAW: WildBehaviour = {
  color: ENEMY_COLORS.duskpaw,
  hoverY: 0,
  updateIdle: updateDuskpawIdle,
  resolveAttack(game: Game, e: EnemyState): void {
    startRun(e, stateOf(game, e));
    setAnim(e.anim, 'leap', TUNING.enemies.duskpaw.pounceLength / WILD_TUNING.duskpaw.pounceSpeed);
    sfx(game, 'dodge', e.x, e.z, 0.45, 1.15);
  },
  updateCharge(game: Game, e: EnemyState, dt: number): void {
    const T = TUNING.enemies.duskpaw;
    const D = WILD_TUNING.duskpaw;
    const s = stateOf(game, e);
    if (e.attackKind === 'sink') {
      updateSink(game, e, s, dt);
      return;
    }
    const width = T.pounceWidth * areaMul(e);
    const done = runLine(game, e, s, dt, D.pounceSpeed, width, s.pounceDamage, 'pounce', D.knockback);
    e.y = done ? 0 : Math.sin((e.chargeDist / s.length) * Math.PI) * 0.7;
    if (!done) return;
    burst(game, 'dust', e.x, e.z, 1);
    burst(game, 'fireBurst', e.x, e.z, 0.7);
    rest(e, s, T.restTime, T.attackCooldown);
  },
};

// ---------------------------------------------------------------- Lunadust

const LUNA_HOVER = 0.35;

function updateLunadustIdle(game: Game, e: EnemyState, dt: number): void {
  const T = TUNING.enemies.lunadust;
  const tgt = targetPos(game, e);
  const dx = tgt.x - e.x;
  const dz = tgt.z - e.z;
  const d = Math.hypot(dx, dz) || 1;
  faceTarget(e, tgt.x, tgt.z, dt, 7);
  e.y = LUNA_HOVER + Math.sin(game.time * 4 + e.id) * 0.07;
  if (e.attackCd <= 0 && d <= WILD_TUNING.lunadust.range && game.requestToken(e)) {
    e.attackX = tgt.x;
    e.attackZ = tgt.z;
    startEnemyTelegraph(
      game,
      e,
      'dust',
      T.dustTelegraph,
      { kind: 'circle', x: tgt.x, z: tgt.z, radius: T.dustRadius * areaMul(e) },
      yawFromDir(dx, dz),
      T.dustTelegraph,
      'cast'
    );
    sfx(game, 'lightCast', e.x, e.z, 0.3, 1.3);
    return;
  }
  prowl(game, e, dx / d, dz / d, d, T.keepDistance - 1.2, T.keepDistance + 1.2, dt);
}

const LUNADUST: WildBehaviour = {
  color: ENEMY_COLORS.lunadust,
  hoverY: LUNA_HOVER,
  updateIdle: updateLunadustIdle,
  resolveAttack(game: Game, e: EnemyState): void {
    const T = TUNING.enemies.lunadust;
    const s = stateOf(game, e);
    const { attackX: x, attackZ: z } = e;
    const radius = T.dustRadius * areaMul(e);
    dropWarning(e);
    const patch = takeSlot(hazardsOf(game).dust, newDust);
    patch.x = x;
    patch.z = z;
    patch.radius = radius;
    patch.dur = T.dustTime;
    burst(game, 'moonDust', x, z, radius);
    sfx(game, 'lightBurst', x, z, 0.4, 1.3);
    const h = game.activeHero();
    const d = dist(h.x, h.z, x, z);
    if (!h.down && d <= radius + h.radius * 0.5 && !misses(e, s)) {
      damageHero(game, h, T.dustDamage, 'dust', {
        dirX: (h.x - x) / (d || 1),
        dirZ: (h.z - z) / (d || 1),
        knockback: WILD_TUNING.lunadust.knockback,
        attackerId: e.id,
      });
    }
    rest(e, s, T.recovery, T.attackCooldown);
  },
};

// ---------------------------------------------------------------- Briarfang

function updateBriarfangIdle(game: Game, e: EnemyState, dt: number): void {
  const T = TUNING.enemies.briarfang;
  const s = stateOf(game, e);
  const tgt = targetPos(game, e);
  const dx = tgt.x - e.x;
  const dz = tgt.z - e.z;
  const d = Math.hypot(dx, dz) || 1;
  e.y = 0;
  faceTarget(e, tgt.x, tgt.z, dt, 6);
  if (e.attackCd <= 0 && d <= WILD_TUNING.briarfang.range && game.requestToken(e)) {
    const dir = markLine(game, e, s, tgt.x, tgt.z, T.lineLength);
    startEnemyTelegraph(
      game,
      e,
      'briars',
      T.lineTelegraph,
      { kind: 'line', x: e.x, z: e.z, dir, length: s.length, width: T.lineWidth * areaMul(e) },
      dir
    );
    sfx(game, 'briar', e.x, e.z, 0.35, 1.25);
    return;
  }
  prowl(game, e, dx / d, dz / d, d, 2.6, 5, dt);
}

const BRIARFANG: WildBehaviour = {
  color: ENEMY_COLORS.briarfang,
  hoverY: 0,
  updateIdle: updateBriarfangIdle,
  resolveAttack(game: Game, e: EnemyState): void {
    const T = TUNING.enemies.briarfang;
    const s = stateOf(game, e);
    startRun(e, s);
    const hz = hazardsOf(game);
    // They prick once it has run past, or the prick would shield the hero from the bite.
    hz.briarCd = Math.max(hz.briarCd, s.length / T.dashSpeed + 0.05);
    const line = takeSlot(hz.briars, newBriars);
    line.x = s.lineX;
    line.z = s.lineZ;
    line.dir = e.attackDir;
    line.length = s.length;
    line.width = T.lineWidth * areaMul(e);
    line.dur = T.briarTime;
    line.ownerId = e.id;
    for (let at = 1; at < s.length; at += 2) {
      burst(game, 'briarBurst', s.lineX + Math.sin(line.dir) * at, s.lineZ + Math.cos(line.dir) * at, line.width / 2);
    }
    setAnim(e.anim, 'charge', 1);
    sfx(game, 'briar', e.x, e.z, 0.55, 1);
  },
  updateCharge(game: Game, e: EnemyState, dt: number): void {
    const T = TUNING.enemies.briarfang;
    const s = stateOf(game, e);
    const bitten = e.chargeHit;
    const width = T.lineWidth * areaMul(e);
    const done = runLine(game, e, s, dt, T.dashSpeed, width, T.biteDamage, 'bite', WILD_TUNING.briarfang.knockback);
    if (e.chargeHit && !bitten) {
      // The bite and the briars under it are one blow.
      hazardsOf(game).briarCd = WILD_TUNING.briarfang.briarEvery;
      setAnim(e.anim, 'attack1', 0.3);
    }
    if (done) rest(e, s, T.restTime, T.attackCooldown);
  },
};

/** The line of briars a Briarfang is growing, 0..1 of its length, or -1. */
export function briarGrowth(e: EnemyState): number {
  return e.state === 'telegraph' && e.attackKind === 'briars' ? clamp(e.attackT / e.attackDur, 0, 1) : -1;
}

/** Length of the line this enemy has marked. */
export function markedLength(e: EnemyState): number {
  return states.get(e)?.length ?? 0;
}

// ---------------------------------------------------------------- what stays on the ground

function newDust(): DustPatch {
  return { active: false, x: 0, z: 0, radius: 0, t: 0, dur: 0 };
}

function newBriars(): BriarLine {
  return { active: false, x: 0, z: 0, dir: 0, length: 0, width: 0, t: 0, dur: 0, ownerId: 0 };
}

function takeSlot<T extends { active: boolean; t: number }>(list: T[], make: () => T): T {
  let slot: T | null = null;
  for (let i = 0; i < list.length && !slot; i++) if (!list[i]!.active) slot = list[i]!;
  if (!slot) {
    slot = make();
    list.push(slot);
  }
  slot.active = true;
  slot.t = 0;
  return slot;
}

function age(list: readonly { active: boolean; t: number; dur: number }[], dt: number): void {
  for (let i = 0; i < list.length; i++) {
    const p = list[i]!;
    if (!p.active) continue;
    p.t += dt;
    if (p.t >= p.dur) p.active = false;
  }
}

/** Ages the dust and the briars and lets the briars prick. Called once per step by the forest rule. */
export function updateForestHazards(game: Game, dt: number): void {
  const hz = hazards.get(game);
  if (!hz) return;
  age(hz.dust, dt);
  age(hz.briars, dt);
  if (hz.briarCd > 0) hz.briarCd -= dt;
  const h = game.activeHero();
  // Briars that only lie there are no blow: nobody dodges them for a perfect dodge.
  if (hz.briarCd > 0 || h.down || h.dodgeActive || h.invuln > 0) return;
  for (let i = 0; i < hz.briars.length; i++) {
    const b = hz.briars[i]!;
    if (!b.active || !onLine(h.x, h.z, h.radius * 0.5, b.x, b.z, b.dir, 0, b.length, b.width / 2)) continue;
    hz.briarCd = WILD_TUNING.briarfang.briarEvery;
    damageHero(game, h, TUNING.enemies.briarfang.briarDamage, 'briars', { attackerId: b.ownerId });
    return;
  }
}

/** How fast the active hero walks where they stand: 1, or less in moon dust. Patches do not add up. */
export function forestHeroSlow(game: Game): number {
  const hz = hazards.get(game);
  if (!hz) return 1;
  const h = game.activeHero();
  for (let i = 0; i < hz.dust.length; i++) {
    const p = hz.dust[i]!;
    if (p.active && dist(h.x, h.z, p.x, p.z) <= p.radius) return 1 - TUNING.enemies.lunadust.dustSlow;
  }
  return 1;
}

export function clearForestHazards(game: Game): void {
  const hz = hazards.get(game);
  if (!hz) return;
  for (let i = 0; i < hz.dust.length; i++) hz.dust[i]!.active = false;
  for (let i = 0; i < hz.briars.length; i++) hz.briars[i]!.active = false;
  hz.briarCd = 0;
}

export function registerForestWilds(): void {
  registerWild('duskpaw', DUSKPAW);
  registerWild('lunadust', LUNADUST);
  registerWild('briarfang', BRIARFANG);
}
