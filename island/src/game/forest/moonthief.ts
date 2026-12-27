import type { SfxName, TelegraphShape, TelegraphView, VfxName } from '../../core/contracts.ts';
import { cancelEnemyAttack, damageHero, releaseToken, sfx, showDamageNumber } from '../combat.ts';
import type { BossState, EnemyState, HeroState } from '../entities.ts';
import { makeAnim, setAnim } from '../entities.ts';
import type { Game } from '../sim.ts';
import type { AimProp, BossDef, HitInfo } from '../stages/types.ts';
import { TUNING } from '../tuning.ts';
import { angleDiff, approachAngle, clamp, dist, mulberry32, wrapAngle, yawFromDir } from '../util.ts';
import type { Rng } from '../util.ts';
import { clearForestHazards, onLine, setPounceDamage } from './enemies.ts';
import {
  ambushArmed,
  burstAllShades,
  burstBriars,
  clearBriars,
  heroVeiled,
  onAmbush,
  openShade,
  setSearching,
  shadeAt,
} from './shared.ts';
import { SECOND_THIEF } from '../second/tuning.ts';
import { MOONTHIEF_TUNING as M } from './tuning-enemies.ts';
import { RULE_TUNING } from './tuning-rule.ts';

export interface MoonSearch {
  state: 'none' | 'lift' | 'sweep';
  /** Seconds in the current state. */
  t: number;
  /** Where the light points, as a yaw. */
  dir: number;
  /** Half the angle of the cone. */
  half: number;
  range: number;
  /** The last search ended because the light found the hero. */
  caught: boolean;
}

/** His shadow, which searches beside him in phase 3. `t` counts since it appeared or since it was popped. */
export interface MoonShadow {
  x: number;
  z: number;
  dir: number;
  alive: boolean;
  t: number;
}

export interface MoonDive {
  /** 'sink': he goes down. 'rise': two eyes at x, z show the circle he will strike. */
  state: 'none' | 'sink' | 'rise';
  t: number;
  x: number;
  z: number;
  radius: number;
}

/** Second journey: he stands in three places at once, and only one of the three carries the moon. */
export interface MoonTrick {
  state: 'none' | 'stand';
  t: number;
  /** The two that are only shadows. `gone` counts since one was struck or let go. */
  copies: { x: number; z: number; dir: number; alive: boolean; gone: number }[];
}

export interface MoonthiefBoss extends BossState {
  trick: MoonTrick;
  search: MoonSearch;
  shadow: MoonShadow;
  dive: MoonDive;
  /** 1 while the moon hangs between his horns, 0 when it is knocked out. */
  moon01: number;
}

type AttackKind = 'swipe' | 'wisps' | 'briarLine';

interface ShadowProp extends AimProp {
  x: number;
  z: number;
}

interface MoonState {
  rng: Rng;
  views: TelegraphView[];
  lastAttack: AttackKind | null;
  searchT: number;
  approachT: number;
  /** Where the lights started, and which way they turn. */
  sweepFrom: number;
  shadowFrom: number;
  sweepSign: number;
  litT: number;
  shadeCount: number;
  shadeX: number[];
  shadeZ: number[];
  /** Seconds until the shades of a search that found the hero go. */
  shadesLeft: number;
  chaseLeft: number;
  chaseT: number;
  bonusT: number;
  breakCd: number;
  diveT: number;
  summonT: number;
  summoned: number[];
  drift: number;
  /** Second journey: attacks since his last trick. */
  sinceTrick: number;
  props: ShadowProp[];
  copyProps: ShadowProp[];
  shadowProp: ShadowProp;
  unsubscribe: (() => void) | null;
}

const states = new WeakMap<BossState, MoonState>();
const NO_PROPS: readonly AimProp[] = [];

function moonthiefOf(game: Game): MoonthiefBoss | null {
  const b = game.boss;
  return b && states.has(b) ? (b as MoonthiefBoss) : null;
}

/** Timers of the fight, for the tests and the bot. */
export function moonthiefTimers(b: BossState): Pick<MoonState, 'searchT' | 'diveT' | 'summonT'> | null {
  return states.get(b) ?? null;
}

function create(game: Game, x: number, z: number): BossState {
  const h = game.activeHero();
  const yaw = yawFromDir(h.x - x, h.z - z);
  const scale = TUNING.visual.enemyScale;
  const b: MoonthiefBoss = {
    id: game.nextId++,
    wild: 'moonthief',
    name: 'Moonthief',
    hp: M.hp,
    maxHp: M.hp,
    radius: M.radius * scale,
    height: M.height * scale,
    speed: M.speed,
    armorFactor: 1,
    frontalDot: 0,
    rootImmune: true,
    carryImmune: true,
    x,
    y: 0,
    z,
    prevX: x,
    prevY: 0,
    prevZ: z,
    vx: 0,
    vz: 0,
    yaw,
    prevYaw: yaw,
    mark: null,
    markT: 0,
    burnT: 0,
    burnDps: 0,
    burnTick: 0,
    slowT: 0,
    slowFactor: 1,
    missT: 0,
    stunT: 0,
    wavering: false,
    waverUsed: true,
    waverT: 0,
    tameProgress: 0,
    graceT: M.introTime,
    state: 'spawn',
    stateT: 0,
    attackKind: null,
    attackDir: yaw,
    attackX: x,
    attackZ: z,
    attackDone: false,
    telegraph: null,
    attackT: 0,
    attackDur: 0,
    attackSeq: 0,
    tokenHeld: false,
    aiT: 0,
    heroTauntT: 0,
    attackCd: 1,
    blinkCd: 0,
    hopPhase: 0,
    hopOffset: 0,
    chargeDist: 0,
    chargeHit: false,
    chargeMax: 0,
    applyStaggerT: 0,
    elite: false,
    pounceLeft: 0,
    anim: makeAnim(),
    flashSeq: 0,
    flashColor: 0xffffff,
    hitSeq: 0,
    hitDirX: 0,
    hitDirZ: 0,
    hitStrength: 0,
    isBoss: true,
    phase: 1,
    invulnT: M.introTime,
    phaseShockDone: true,
    doubleLeft: 0,
    vineRadius: game.arenaRadius,
    vineTarget: game.arenaRadius,
    stormT: 0,
    stormSpawnT: 0,
    stormAngle: 0,
    stormHitDone: false,
    attackCount: 0,
    lastAttack: null,
    roots: [],
    stunnedFromWall: false,
    introT: 0,
    search: { state: 'none', t: 0, dir: yaw, half: M.search.half, range: M.search.range, caught: false },
    shadow: { x, z, dir: 0, alive: false, t: 0 },
    dive: { state: 'none', t: 0, x, z, radius: M.sink.radius },
    moon01: 1,
    trick: { state: 'none', t: 0, copies: [] },
  };
  const rng = mulberry32(((game.seed + b.id * 6151) ^ 0x2c9277b5) >>> 0);
  const st: MoonState = {
    rng,
    views: [],
    lastAttack: null,
    searchT: M.search.interval,
    approachT: 0,
    sweepFrom: 0,
    shadowFrom: 0,
    sweepSign: 1,
    litT: 0,
    shadeCount: 0,
    shadeX: [0, 0, 0],
    shadeZ: [0, 0, 0],
    shadesLeft: 0,
    chaseLeft: 0,
    chaseT: 0,
    bonusT: 0,
    breakCd: 0,
    diveT: M.sink.interval,
    summonT: 0,
    summoned: [],
    drift: rng() < 0.5 ? 1 : -1,
    sinceTrick: 0,
    props: [],
    copyProps: [-910002, -910003].map((id) => ({ id, x, z, radius: M.shadow.radius, hoverY: 0, reluctance: 0 })),
    shadowProp: { id: -910001, x, z, radius: M.shadow.radius, hoverY: 0, reluctance: M.shadow.reluctance },
    unsubscribe: null,
  };
  states.set(b, st);
  st.unsubscribe = onAmbush(game, (g, target, charge01) => {
    if (target === b) ambushed(g, b, st, charge01);
  });
  return b;
}

// ---------------------------------------------------------------- small helpers

function say(game: Game, b: BossState, name: SfxName, gain: number, pitch: number): void {
  sfx(game, name, b.x, b.z, gain, pitch);
}

function burstAt(game: Game, name: VfxName, x: number, z: number, up: number, radius: number, color?: number): void {
  game.vfx.burst(name, game.tmpVec.set(x, game.world.heightAt(x, z) + up, z), { radius, color });
}

function restAnim(b: BossState): void {
  b.anim.name = null;
  b.anim.seq++;
}

function mark(game: Game, b: BossState, st: MoonState, shape: TelegraphShape): void {
  const v = game.vfx.telegraph(shape, true);
  v.setProgress(0);
  st.views.push(v);
  b.telegraph ??= v;
}

function clearMarks(b: BossState, st: MoonState): void {
  for (let i = 0; i < st.views.length; i++) st.views[i]!.destroy();
  st.views.length = 0;
  b.telegraph = null;
}

function breakOff(game: Game, b: BossState, st: MoonState): void {
  clearMarks(b, st);
  cancelEnemyAttack(game, b);
}

function recover(b: BossState, seconds: number): void {
  b.state = 'recovery';
  b.stateT = seconds;
  b.attackKind = null;
}

function gapOf(b: BossState): number {
  return M.attackCooldown * (b.phase === 3 ? M.phase3GapFactor : 1);
}

/** Solid ground that holds a circle of this radius. */
function groundHolds(game: Game, x: number, z: number, radius: number): boolean {
  if (!game.world.isWalkable(x, z) || !game.withinArena(x, z, radius)) return false;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    if (!game.world.isWalkable(x + Math.sin(a) * radius, z + Math.cos(a) * radius)) return false;
  }
  game.moveEntity(x, z, 0, 0, radius);
  return dist(game.moveResX, game.moveResZ, x, z) < 0.05;
}

function strikeHero(
  game: Game,
  b: BossState,
  h: HeroState,
  damage: number,
  source: string,
  knockback: number,
  dirX: number,
  dirZ: number
): void {
  const l = Math.hypot(dirX, dirZ) || 1;
  damageHero(game, h, damage, source, { dirX: dirX / l, dirZ: dirZ / l, knockback, attackerId: b.id });
}

// ---------------------------------------------------------------- moving

const DETOURS = [0, 0.7, -0.7, 1.4, -1.4, 2.2, -2.2, Math.PI];

/** Glides one step towards mx, mz, or the nearest way round what blocks it. */
function glide(game: Game, b: BossState, st: MoonState, mx: number, mz: number, step: number): void {
  const l = Math.hypot(mx, mz);
  if (l < 1e-4) return;
  const want = Math.atan2(mx, mz);
  for (let i = 0; i < DETOURS.length; i++) {
    const a = want + DETOURS[i]! * st.drift;
    game.moveEntity(b.x, b.z, Math.sin(a) * step, Math.cos(a) * step, b.radius);
    if (dist(game.moveResX, game.moveResZ, b.x, b.z) < step * 0.5) continue;
    b.x = game.moveResX;
    b.z = game.moveResZ;
    // Keeps going round the same side instead of turning back and forth.
    if (i > 2) st.drift *= -1;
    return;
  }
}

function wander(game: Game, b: BossState, st: MoonState, dt: number): void {
  const h = game.activeHero();
  const dx = h.x - b.x;
  const dz = h.z - b.z;
  const d = Math.hypot(dx, dz) || 1;
  let mx = (-dz / d) * st.drift;
  let mz = (dx / d) * st.drift;
  let speed = b.speed * 0.6;
  if (d > M.keepMax || d < M.keepMin) {
    const way = d > M.keepMax ? 1 : -1;
    mx = (dx / d) * way + mx * 0.25;
    mz = (dz / d) * way + mz * 0.25;
    speed = b.speed;
  }
  const cx = game.arenaCenterX - b.x;
  const cz = game.arenaCenterZ - b.z;
  const c = Math.hypot(cx, cz);
  if (c > game.arenaRadius - M.rimMargin) {
    const outward = -(mx * cx + mz * cz) / c;
    const pull = Math.max(0, outward) + 0.4;
    mx += (cx / c) * pull;
    mz += (cz / c) * pull;
  }
  glide(game, b, st, mx, mz, speed * dt);
}

function face(game: Game, b: BossState, dt: number, rate: number): void {
  const h = game.activeHero();
  b.yaw = approachAngle(b.yaw, yawFromDir(h.x - b.x, h.z - b.z), rate * dt);
}

// ---------------------------------------------------------------- attacks

function chooseAttack(st: MoonState, d: number): AttackKind {
  const near = d <= M.swipe.radius;
  const roll = st.rng();
  let pick: AttackKind;
  if (near) pick = roll < 0.5 ? 'swipe' : roll < 0.75 ? 'wisps' : 'briarLine';
  else pick = roll < 0.45 ? 'wisps' : 'briarLine';
  if (pick === st.lastAttack) pick = pick === 'briarLine' ? 'wisps' : 'briarLine';
  st.lastAttack = pick;
  return pick;
}

function wispSpot(b: BossState, i: number): number {
  return b.attackDir + (i - (M.wisps.count - 1) / 2) * 0.9;
}

function startAttack(game: Game, b: BossState, st: MoonState, kind: AttackKind): void {
  const h = game.activeHero();
  const dir = yawFromDir(h.x - b.x, h.z - b.z);
  clearMarks(b, st);
  b.state = 'telegraph';
  b.attackKind = kind;
  b.attackT = 0;
  b.attackSeq++;
  b.attackCount++;
  b.attackDir = dir;
  b.yaw = dir;
  b.vx = 0;
  b.vz = 0;
  if (kind === 'swipe') {
    b.attackDur = M.swipe.telegraph;
    mark(game, b, st, { kind: 'cone', x: b.x, z: b.z, dir, radius: M.swipe.radius, angle: M.swipe.angle });
    setAnim(b.anim, 'attack1', b.attackDur);
  } else if (kind === 'briarLine') {
    const L = M.briarLine;
    b.attackDur = L.telegraph;
    mark(game, b, st, { kind: 'line', x: b.x, z: b.z, dir, length: L.length, width: L.width });
    setAnim(b.anim, 'attack2', b.attackDur);
    say(game, b, 'briar', 0.4, 0.8);
  } else {
    b.attackDur = M.wisps.telegraph;
    for (let i = 0; i < M.wisps.count; i++) {
      const a = wispSpot(b, i);
      const x = b.x + Math.sin(a) * M.wisps.ring;
      const z = b.z + Math.cos(a) * M.wisps.ring;
      mark(game, b, st, { kind: 'circle', x, z, radius: M.wisps.radius * 2 });
    }
    setAnim(b.anim, 'cast', b.attackDur);
  }
  say(game, b, 'warn', 0.6, 0.9);
}

function resolveAttack(game: Game, b: BossState, st: MoonState): void {
  const kind = b.attackKind as AttackKind;
  const dir = b.attackDir;
  const h = game.activeHero();
  const hr = h.radius * 0.5;
  const dx = h.x - b.x;
  const dz = h.z - b.z;
  clearMarks(b, st);
  if (kind === 'swipe') {
    const S = M.swipe;
    const d = Math.hypot(dx, dz);
    const slack = d > hr ? Math.asin(Math.min(1, hr / d)) : Math.PI;
    if (!h.down && d <= S.radius + hr && Math.abs(angleDiff(yawFromDir(dx, dz), dir)) <= S.angle / 2 + slack) {
      strikeHero(game, b, h, S.damage, 'swipe', S.knockback, dx, dz);
    }
    game.vfx.burst('slash', game.tmpVec.set(b.x, game.world.heightAt(b.x, b.z) + 1.2, b.z), {
      dir,
      radius: S.radius,
      color: 0xdfe6ff,
    });
    burstAt(game, 'dust', b.x + Math.sin(dir) * 3, b.z + Math.cos(dir) * 3, 0.2, 2.6);
    say(game, b, 'swing3', 0.9, 0.7);
    game.shake(0.25);
    recover(b, S.recovery);
  } else if (kind === 'briarLine') {
    const L = M.briarLine;
    if (!h.down && onLine(h.x, h.z, hr, b.x, b.z, dir, 0, L.length, L.width / 2)) {
      strikeHero(game, b, h, L.damage, 'briarLine', L.knockback, Math.sin(dir), Math.cos(dir));
    }
    for (let at = 1; at < L.length; at += 2.2) {
      burstAt(game, 'briarBurst', b.x + Math.sin(dir) * at, b.z + Math.cos(dir) * at, 0.1, L.width / 2);
    }
    say(game, b, 'briar', 0.9, 0.9);
    recover(b, L.recovery);
  } else {
    releaseWisps(game, b);
    recover(b, M.wisps.recovery);
  }
  restAnim(b);
}

const WISP = 'wisp';

function releaseWisps(game: Game, b: BossState): void {
  const W = M.wisps;
  for (let i = 0; i < W.count; i++) {
    const a = wispSpot(b, i);
    let x = b.x + Math.sin(a) * W.ring;
    let z = b.z + Math.cos(a) * W.ring;
    if (!game.world.isWalkable(x, z) || !game.withinArena(x, z, 0.2)) {
      x = b.x;
      z = b.z;
    }
    game.spawnProjectile({
      kind: 'enemyDart',
      element: 'light',
      owner: 'enemy',
      source: WISP,
      x,
      y: game.world.heightAt(x, z) + 0.9,
      z,
      dirX: Math.sin(a),
      dirZ: Math.cos(a),
      speed: W.speed,
      radius: W.radius,
      damage: W.damage,
      maxT: W.life,
      homing: 0,
      ownerId: b.id,
    });
  }
  say(game, b, 'fireCast', 0.55, 0.8);
}

/** The wisps turn after the hero and go out over open shade. */
function updateWisps(game: Game, dt: number): void {
  const h = game.activeHero();
  for (let i = 0; i < game.projectiles.length; i++) {
    const p = game.projectiles[i]!;
    if (p.source !== WISP || p.owner !== 'enemy' || p.dead) continue;
    if (shadeAt(game, p.x, p.z)) {
      p.dead = true;
      p.view?.destroy(true);
      p.view = null;
      continue;
    }
    const yaw = approachAngle(yawFromDir(p.vx, p.vz), yawFromDir(h.x - p.x, h.z - p.z), M.wisps.turn * dt);
    p.vx = Math.sin(yaw) * p.speed;
    p.vz = Math.cos(yaw) * p.speed;
  }
}

function clearWisps(game: Game): void {
  for (let i = 0; i < game.projectiles.length; i++) {
    const p = game.projectiles[i]!;
    if (p.source !== WISP || p.owner !== 'enemy') continue;
    p.dead = true;
    p.view?.destroy(true);
    p.view = null;
  }
}

// ---------------------------------------------------------------- the search

const NEAR_TURNS = [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8, 1.1, -1.1, 1.4, -1.4];
const SIDE_TURNS = [1.2, -1.2, 1, -1, 1.45, -1.45, 0.7, -0.7, 1.9, -1.9, 2.4, -2.4, Math.PI];
const SHADE_RINGS = [5, 4.2, 5.8];

function shadeFits(game: Game, st: MoonState, x: number, z: number): boolean {
  for (let i = 0; i < st.shadeCount; i++) {
    if (dist(x, z, st.shadeX[i]!, st.shadeZ[i]!) < M.search.shadeApart) return false;
  }
  return groundHolds(game, x, z, RULE_TUNING.shade.radius);
}

/** Finds places for the three shades: one the hero can reach, the others beside him, at most one behind him. */
function placeShades(game: Game, b: BossState, st: MoonState, reach: number): boolean {
  const h = game.activeHero();
  const to = yawFromDir(h.x - b.x, h.z - b.z);
  st.shadeCount = 0;
  let behind = false;
  for (let i = 0; i < NEAR_TURNS.length && st.shadeCount === 0; i++) {
    for (let r = 0; r < SHADE_RINGS.length && st.shadeCount === 0; r++) {
      const x = b.x + Math.sin(to + NEAR_TURNS[i]!) * SHADE_RINGS[r]!;
      const z = b.z + Math.cos(to + NEAR_TURNS[i]!) * SHADE_RINGS[r]!;
      if (dist(x, z, h.x, h.z) <= reach && shadeFits(game, st, x, z)) addShade(st, x, z);
    }
  }
  if (st.shadeCount === 0) return false;
  for (let i = 0; i < SIDE_TURNS.length && st.shadeCount < M.search.shades; i++) {
    const turn = SIDE_TURNS[i]! * st.sweepSign;
    const back = Math.abs(turn) > Math.PI / 2;
    if (back && behind) continue;
    for (let r = 0; r < SHADE_RINGS.length; r++) {
      const x = b.x + Math.sin(to + turn) * SHADE_RINGS[r]!;
      const z = b.z + Math.cos(to + turn) * SHADE_RINGS[r]!;
      if (!shadeFits(game, st, x, z)) continue;
      addShade(st, x, z);
      behind ||= back;
      break;
    }
  }
  return st.shadeCount === M.search.shades;
}

function addShade(st: MoonState, x: number, z: number): void {
  st.shadeX[st.shadeCount] = x;
  st.shadeZ[st.shadeCount] = z;
  st.shadeCount++;
}

/** Walks to a good place before the head goes up. */
function approachSearch(game: Game, b: MoonthiefBoss, st: MoonState, dt: number): void {
  const S = M.search;
  const h = game.activeHero();
  const d = dist(h.x, h.z, b.x, b.z);
  st.approachT += dt;
  if (st.approachT < S.approachMin) {
    face(game, b, dt, 3);
    wander(game, b, st, dt);
    return;
  }
  // A hero who keeps running away gets a longer way to the shade, but never a search without one.
  const late = st.approachT >= S.approachTime;
  if ((d <= S.startRange || late) && placeShades(game, b, st, late ? Infinity : S.shadeReach)) {
    startSearch(game, b, st);
    return;
  }
  const farOut = d > S.startRange;
  const tx = farOut ? h.x : game.arenaCenterX;
  const tz = farOut ? h.z : game.arenaCenterZ;
  face(game, b, dt, 3);
  glide(game, b, st, tx - b.x, tz - b.z, S.approachSpeed * dt);
}

function startSearch(game: Game, b: MoonthiefBoss, st: MoonState): void {
  const S = M.search;
  const h = game.activeHero();
  breakOff(game, b, st);
  clearWisps(game);
  burstAllShades(game);
  setSearching(game, true);
  for (let i = 0; i < st.shadeCount; i++) openShade(game, st.shadeX[i]!, st.shadeZ[i]!, 'search');
  st.searchT = b.phase === 3 ? S.phase3Interval : S.interval;
  st.approachT = 0;
  st.shadesLeft = 0;
  st.chaseLeft = 0;
  st.litT = 0;
  st.sweepSign = st.rng() < 0.5 ? 1 : -1;
  b.state = 'storm';
  b.attackKind = 'search';
  b.attackSeq++;
  b.yaw = yawFromDir(h.x - b.x, h.z - b.z);
  b.search.state = 'lift';
  b.search.t = 0;
  b.search.caught = false;
  b.search.dir = wrapAngle(b.yaw + Math.PI);
  if (b.phase === 3) raiseShadow(game, b);
  setAnim(b.anim, 'windup', S.liftTime);
  say(game, b, 'windSigh', 0.8, 0.75);
  say(game, b, 'gaze', 0.7, 0.8);
}

function raiseShadow(game: Game, b: MoonthiefBoss): void {
  const h = game.activeHero();
  let ox = game.arenaCenterX - b.x;
  let oz = game.arenaCenterZ - b.z;
  const l = Math.hypot(ox, oz);
  // Standing in the middle he has no other side: then it is the side away from the hero.
  if (l < 0.5) {
    ox = b.x - h.x;
    oz = b.z - h.z;
  }
  const way = Math.atan2(ox, oz);
  const far = Math.min(M.shadow.maxGap, Math.max(M.shadow.minGap, l * 2));
  const s = b.shadow;
  s.x = b.x + Math.sin(way) * far;
  s.z = b.z + Math.cos(way) * far;
  // First where the camera still shows it, then anywhere.
  for (let i = 0; i < 28; i++) {
    const k = i % 14;
    const a = way + Math.ceil(k / 2) * 0.45 * (k % 2 === 0 ? 1 : -1);
    const reach = k < 7 ? far : M.shadow.minGap;
    if (i < 14 && Math.cos(a) * reach < -M.shadow.maxBehind) continue;
    const x = b.x + Math.sin(a) * reach;
    const z = b.z + Math.cos(a) * reach;
    if (dist(x, z, h.x, h.z) < 3.5 || !groundHolds(game, x, z, M.shadow.radius)) continue;
    s.x = x;
    s.z = z;
    break;
  }
  s.alive = true;
  s.t = 0;
  s.dir = yawFromDir(s.x - h.x, s.z - h.z);
  burstAt(game, 'dust', s.x, s.z, 0.4, 2.2);
}

function inLight(h: HeroState, x: number, z: number, dir: number): boolean {
  const dx = h.x - x;
  const dz = h.z - z;
  return (
    dx * dx + dz * dz <= M.search.range * M.search.range &&
    Math.abs(angleDiff(yawFromDir(dx, dz), dir)) <= M.search.half
  );
}

function updateSearch(game: Game, b: MoonthiefBoss, st: MoonState, dt: number): void {
  const S = M.search;
  const s = b.search;
  const h = game.activeHero();
  s.t += dt;
  if (s.state === 'lift') {
    s.dir = wrapAngle(yawFromDir(h.x - b.x, h.z - b.z) - S.startAngle * st.sweepSign);
    b.yaw = approachAngle(b.yaw, s.dir, 3.5 * dt);
    if (b.shadow.alive) {
      const toHero = yawFromDir(h.x - b.shadow.x, h.z - b.shadow.z);
      b.shadow.dir = wrapAngle(toHero + S.startAngle * st.sweepSign);
    }
    if (s.t < S.liftTime) return;
    s.state = 'sweep';
    s.t = 0;
    st.sweepFrom = s.dir;
    st.shadowFrom = b.shadow.dir;
    setAnim(b.anim, 'cast', S.sweepTime);
    return;
  }
  const turned = S.turnSpeed * Math.min(s.t, S.sweepTime) * st.sweepSign;
  s.dir = wrapAngle(st.sweepFrom + turned);
  b.yaw = s.dir;
  if (b.shadow.alive) b.shadow.dir = wrapAngle(st.shadowFrom - turned);
  const lit =
    !h.down &&
    !h.dodgeActive &&
    (inLight(h, b.x, b.z, s.dir) || (b.shadow.alive && inLight(h, b.shadow.x, b.shadow.z, b.shadow.dir))) &&
    !heroVeiled(game);
  st.litT = lit ? st.litT + dt : 0;
  if (st.litT >= S.caughtAfter) {
    caught(game, b, st);
    return;
  }
  if (s.t < S.sweepTime) return;
  endSearch(game, b, st, 0);
  recover(b, S.snort);
  setAnim(b.anim, 'attack3', S.snort);
  say(game, b, 'bossRoar', 0.35, 1.5);
}

/** The lights go out; the shades sink after `keepShades` seconds. */
function endSearch(game: Game, b: MoonthiefBoss, st: MoonState, keepShades: number): void {
  b.search.state = 'none';
  b.search.t = 0;
  st.litT = 0;
  st.shadesLeft = keepShades;
  if (b.shadow.alive) {
    b.shadow.alive = false;
    b.shadow.t = 0;
  }
  st.diveT = Math.max(st.diveT, M.search.diveAfter);
  if (keepShades <= 0) setSearching(game, false);
}

function caught(game: Game, b: MoonthiefBoss, st: MoonState): void {
  const S = M.search;
  endSearch(game, b, st, S.caughtShadeExtra);
  b.search.caught = true;
  st.chaseLeft = S.caughtBursts;
  st.chaseT = 0;
  recover(b, S.caughtGap * (S.caughtBursts - 1) + S.caughtWarn);
  b.attackKind = 'caught';
  setAnim(b.anim, 'cast', b.stateT);
  say(game, b, 'bossRoar', 0.7, 1.1);
}

function updateChase(game: Game, b: BossState, st: MoonState, dt: number): void {
  const S = M.search;
  if (st.shadesLeft > 0) {
    st.shadesLeft -= dt;
    if (st.shadesLeft <= 0) setSearching(game, false);
  }
  if (st.chaseLeft <= 0) return;
  st.chaseT -= dt;
  if (st.chaseT > 1e-6) return;
  st.chaseLeft--;
  st.chaseT += S.caughtGap;
  const h = game.activeHero();
  burstBriars(game, h.x, h.z, S.caughtRadius, {
    warn: S.caughtWarn,
    heroDamage: S.caughtDamage,
    enemyDamage: 0,
    attackerId: b.id,
  });
}

function ambushed(game: Game, b: MoonthiefBoss, st: MoonState, charge01: number): void {
  if (game.mode !== 'playing' || b.state === 'purified' || b.state === 'dead') return;
  if (b.search.state !== 'none') {
    if (charge01 >= 1) moonFalls(game, b, st);
    return;
  }
  if (b.state !== 'telegraph' || st.breakCd > 0) return;
  st.breakCd = M.ambush.breakEvery;
  breakOff(game, b, st);
  recover(b, M.ambush.reel);
  setAnim(b.anim, 'hurt', M.ambush.reel);
}

function moonFalls(game: Game, b: MoonthiefBoss, st: MoonState): void {
  const F = M.moonfall;
  endSearch(game, b, st, 0);
  breakOff(game, b, st);
  st.bonusT = F.bonusTime;
  b.state = 'stunned';
  b.stunT = F.stun;
  b.stateT = 0;
  b.moon01 = 0;
  setAnim(b.anim, 'stun', F.stun);
  const top = b.height * 0.8;
  burstAt(game, 'lightBurst', b.x, b.z, top, 4.5, 0xeef2ff);
  burstAt(game, 'moonDust', b.x, b.z, 0.3, 4);
  say(game, b, 'moonFall', 1, 1);
  game.shake(0.5);
  game.stage?.punchZoom(0.16);
  const h = game.activeHero();
  const l = Math.hypot(b.x - h.x, b.z - h.z) || 1;
  game.queueImpact((b.x - h.x) / l, (b.z - h.z) / l, 1.2, 0.5, 130);
  game.tmpVec.set(b.x, game.world.heightAt(b.x, b.z) + 4.4, b.z);
  showDamageNumber(game, game.tmpVec, 'MOON FALL', 'ambush');
}

// ---------------------------------------------------------------- sinking and rising

function startDive(game: Game, b: MoonthiefBoss, st: MoonState): void {
  breakOff(game, b, st);
  st.diveT = M.sink.interval;
  b.state = 'charge';
  b.attackKind = 'dive';
  b.attackSeq++;
  b.dive.state = 'sink';
  b.dive.t = 0;
  setAnim(b.anim, 'windup', M.sink.sinkTime);
  burstAt(game, 'dust', b.x, b.z, 0.2, 3);
  say(game, b, 'hide', 0.9, 0.6);
}

function placeRise(game: Game, b: MoonthiefBoss): void {
  const h = game.activeHero();
  const D = b.dive;
  D.x = h.x;
  D.z = h.z;
  for (let k = 0; k < 15; k++) {
    const a = h.yaw + Math.PI + Math.ceil(k / 2) * 0.4 * (k % 2 === 0 ? 1 : -1);
    const x = h.x + Math.sin(a) * M.sink.behind;
    const z = h.z + Math.cos(a) * M.sink.behind;
    if (!groundHolds(game, x, z, b.radius)) continue;
    D.x = x;
    D.z = z;
    return;
  }
  game.moveEntity(h.x, h.z, 0, 0, b.radius);
  D.x = game.moveResX;
  D.z = game.moveResZ;
}

function updateDive(game: Game, b: MoonthiefBoss, st: MoonState, dt: number): void {
  const S = M.sink;
  const D = b.dive;
  if (b.trick.state === 'stand') {
    updateTrick(game, b, st, dt);
    return;
  }
  D.t += dt;
  // Renewed every step: out of the ground he can be hit at once.
  b.invulnT = dt * 2;
  b.graceT = dt * 2;
  if (D.state === 'sink') {
    b.y = -b.height * 1.1 * clamp(D.t / S.sinkTime, 0, 1);
    if (D.t < S.sinkTime) return;
    if (b.attackKind === 'falseMoons') {
      standInThree(game, b, st);
      return;
    }
    placeRise(game, b);
    D.state = 'rise';
    D.t = 0;
    b.x = D.x;
    b.z = D.z;
    b.prevX = b.x;
    b.prevZ = b.z;
    mark(game, b, st, { kind: 'circle', x: D.x, z: D.z, radius: S.radius });
    say(game, b, 'warn', 0.8, 0.8);
    return;
  }
  st.views[0]?.setProgress(clamp(D.t / S.showTime, 0, 1));
  if (D.t < S.showTime) return;
  const h = game.activeHero();
  clearMarks(b, st);
  D.state = 'none';
  D.t = 0;
  b.y = 0;
  b.graceT = 0;
  b.invulnT = 0;
  b.yaw = yawFromDir(h.x - b.x, h.z - b.z);
  if (!h.down && dist(h.x, h.z, D.x, D.z) <= S.radius + h.radius * 0.5) {
    strikeHero(game, b, h, S.damage, 'rise', S.knockback, h.x - D.x, h.z - D.z);
  }
  burstAt(game, 'earthBurst', D.x, D.z, 0.3, S.radius);
  burstAt(game, 'dust', D.x, D.z, 0.3, S.radius);
  say(game, b, 'earthSlam', 0.9, 0.8);
  game.shake(0.4);
  recover(b, S.recovery);
  setAnim(b.anim, 'attack3', S.recovery);
}

// ---------------------------------------------------------------- three moons, second journey

interface Hunt {
  /** A shadow that hunts the hero rises here. */
  raiseHunter(game: Game, x: number, z: number): void;
  /** Every shadow that hunts lets go. */
  callOff(): void;
}

/** The rule of the second journey, where shadows hunt. */
function huntOf(game: Game): Hunt | null {
  const rule = game.rule as Partial<Hunt> | null;
  return rule?.raiseHunter ? (rule as Hunt) : null;
}

function startTrick(game: Game, b: MoonthiefBoss, st: MoonState): void {
  startDive(game, b, st);
  st.sinceTrick = 0;
  b.attackKind = 'falseMoons';
  b.attackCount++;
}

/** West, north and east of the hero, so that nobody stands between them and the camera. */
function trickSpots(game: Game, b: BossState): { x: number; z: number }[] {
  const h = game.activeHero();
  const T = SECOND_THIEF.trick;
  const spots: { x: number; z: number }[] = [];
  for (const want of [Math.PI * 0.52, Math.PI, -Math.PI * 0.52]) {
    let found: { x: number; z: number } | null = null;
    for (let pull = 0; pull <= 1 && !found; pull += 0.1) {
      const cx = h.x + (game.arenaCenterX - h.x) * pull;
      const cz = h.z + (game.arenaCenterZ - h.z) * pull;
      const x = cx + Math.sin(want) * T.ring;
      const z = cz + Math.cos(want) * T.ring;
      if (dist(x, z, h.x, h.z) < T.ring * 0.75 || !groundHolds(game, x, z, b.radius)) continue;
      if (spots.every((s) => dist(s.x, s.z, x, z) > T.apart)) found = { x, z };
    }
    if (found) spots.push(found);
  }
  return spots;
}

function standInThree(game: Game, b: MoonthiefBoss, st: MoonState): void {
  const h = game.activeHero();
  const spots = trickSpots(game, b);
  const mine = spots.length > 0 ? spots.splice(Math.floor(st.rng() * spots.length), 1)[0]! : { x: b.x, z: b.z };
  b.dive.state = 'none';
  b.dive.t = 0;
  b.x = b.prevX = mine.x;
  b.z = b.prevZ = mine.z;
  b.y = 0;
  b.graceT = 0;
  b.invulnT = 0;
  b.yaw = yawFromDir(h.x - b.x, h.z - b.z);
  b.trick.state = 'stand';
  b.trick.t = 0;
  b.trick.copies = spots.map((s) => ({ ...s, dir: yawFromDir(h.x - s.x, h.z - s.z), alive: true, gone: 0 }));
  setAnim(b.anim, 'cast', SECOND_THIEF.trick.stand);
  for (const s of [mine, ...spots]) burstAt(game, 'shadeBurst', s.x, s.z, 0.6, 2.4);
  say(game, b, 'bossRoar', 0.6, 1.25);
  say(game, b, 'warn', 0.8, 0.8);
}

function updateTrick(game: Game, b: MoonthiefBoss, st: MoonState, dt: number): void {
  const T = b.trick;
  T.t += dt;
  face(game, b, dt, 3);
  const h = game.activeHero();
  for (const c of T.copies) {
    if (c.alive) c.dir = approachAngle(c.dir, yawFromDir(h.x - c.x, h.z - c.z), 3 * dt);
    else c.gone += dt;
  }
  if (T.t < SECOND_THIEF.trick.stand) return;
  st.chaseLeft = 1 + T.copies.filter((c) => c.alive).length;
  st.chaseT = 0;
  endTrick(b);
  recover(b, M.search.caughtGap * (st.chaseLeft - 1) + M.search.caughtWarn);
  b.attackKind = 'caught';
  setAnim(b.anim, 'attack1', 0.6);
  say(game, b, 'bossRoar', 0.7, 1.1);
}

function endTrick(b: MoonthiefBoss): void {
  b.trick.state = 'none';
  b.trick.t = 0;
  for (const c of b.trick.copies) c.alive = false;
}

/** One of the shadows was struck: it bursts, and what is left of it hunts. */
function strikeCopies(game: Game, b: MoonthiefBoss, x: number, z: number, radius: number): boolean {
  let struck = false;
  for (const c of b.trick.copies) {
    if (!c.alive || dist(x, z, c.x, c.z) > radius + M.shadow.radius) continue;
    c.alive = false;
    c.gone = 0;
    struck = true;
    burstAt(game, 'shadeBurst', c.x, c.z, 0.8, 2.6);
    sfx(game, 'hide', c.x, c.z, 0.7, 1.4);
    huntOf(game)?.raiseHunter(game, c.x, c.z);
  }
  return struck;
}

/** A hero struck the one with the moon: the trick is over and the moon comes loose. */
export function seeThroughTrick(game: Game, e: EnemyState): boolean {
  const b = moonthiefOf(game);
  if (!b || e !== b || b.trick.state !== 'stand' || b.state === 'purified') return false;
  const st = states.get(b)!;
  endTrick(b);
  breakOff(game, b, st);
  huntOf(game)?.callOff();
  b.state = 'stunned';
  b.stunT = SECOND_THIEF.trick.brokenStun;
  b.stateT = 0;
  b.moon01 = 0;
  setAnim(b.anim, 'stun', b.stunT);
  burstAt(game, 'lightBurst', b.x, b.z, b.height * 0.8, 4.5, 0xeef2ff);
  say(game, b, 'moonFall', 0.9, 1.1);
  game.shake(0.4);
  game.tmpVec.set(b.x, game.world.heightAt(b.x, b.z) + 4.4, b.z);
  showDamageNumber(game, game.tmpVec, 'FOUND HIM', 'ambush');
  return true;
}

// ---------------------------------------------------------------- phases and Duskpaws

function isSummoned(st: MoonState, e: EnemyState): boolean {
  return !e.isBoss && st.summoned.includes(e.id);
}

function summonDuskpaws(game: Game, b: BossState, st: MoonState): void {
  st.summoned.length = 0;
  st.summonT = M.duskpaws.again;
  for (let i = 0; i < M.duskpaws.count; i++) {
    const a = b.yaw + Math.PI + (i === 0 ? -0.7 : 0.7);
    game.moveEntity(b.x, b.z, Math.sin(a) * 6, Math.cos(a) * 6, 0.6);
    const paw = game.spawnEnemy('duskpaw', game.moveResX, game.moveResZ);
    setPounceDamage(game, paw, M.duskpaws.pounceDamage);
    st.summoned.push(paw.id);
  }
  say(game, b, 'howl', 0.5, 0.8);
}

function clearSummoned(game: Game, st: MoonState): void {
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i]!;
    if (!isSummoned(st, e)) continue;
    cancelEnemyAttack(game, e);
    e.state = 'dead';
    game.enemies.splice(i, 1);
  }
  st.summoned.length = 0;
}

function summonedLeft(game: Game, st: MoonState): boolean {
  for (let i = 0; i < game.enemies.length; i++) if (isSummoned(st, game.enemies[i]!)) return true;
  return false;
}

/** A search, a fallen moon and a dive are played to their end before the next phase begins. */
function phaseMayStart(b: MoonthiefBoss): boolean {
  return (
    b.trick.state === 'none' &&
    b.state !== 'storm' &&
    b.state !== 'stunned' &&
    b.state !== 'phase' &&
    b.dive.state === 'none'
  );
}

function startPhase(game: Game, b: MoonthiefBoss, st: MoonState, phase: 2 | 3): void {
  breakOff(game, b, st);
  st.chaseLeft = 0;
  b.phase = phase;
  b.state = 'phase';
  b.stateT = M.transitionTime;
  b.invulnT = M.transitionTime + 0.2;
  b.attackKind = 'phaseChange';
  b.attackSeq++;
  setAnim(b.anim, 'windup', 0.6);
  say(game, b, 'bossPhase', 1, 1);
  say(game, b, 'bossRoar', 0.8, 0.85);
  game.shake(0.5);
  game.slowmoT = Math.max(game.slowmoT, M.phaseSlowmo);
  b.flashSeq++;
  b.flashColor = 0xffffff;
  game.stage?.punchZoom(0.2);
  burstAt(game, 'lightBurst', b.x, b.z, 2.6, 6, 0xdfe6ff);
  burstAt(game, 'shadeBurst', b.x, b.z, 0.5, 4);
  if (phase === 2) {
    st.diveT = M.sink.interval / 2;
    summonDuskpaws(game, b, st);
  } else {
    st.searchT = Math.min(st.searchT, 3);
  }
}

function checkPhase(game: Game, b: MoonthiefBoss, st: MoonState): void {
  if (b.hp <= 0 || !phaseMayStart(b)) return;
  const ratio = b.hp / b.maxHp;
  if (b.phase === 1 && ratio <= M.phase2At) startPhase(game, b, st, 2);
  else if (b.phase === 2 && ratio <= M.phase3At) startPhase(game, b, st, 3);
}

// ---------------------------------------------------------------- every step

function tickTimers(game: Game, b: MoonthiefBoss, st: MoonState, dt: number): void {
  if (b.invulnT > 0) b.invulnT = Math.max(0, b.invulnT - dt);
  if (st.bonusT > 0) st.bonusT -= dt;
  if (st.breakCd > 0) st.breakCd -= dt;
  if (b.state !== 'stunned' && b.moon01 < 1) b.moon01 = Math.min(1, b.moon01 + dt / M.moonfall.returnTime);
  b.shadow.t += dt;
  if (b.state === 'stunned' || b.state === 'phase' || b.state === 'spawn') return;
  if (st.searchT > 0) st.searchT -= dt;
  if (b.phase < 2) return;
  // Not while he recovers: he takes a few steps before he sinks.
  if (st.diveT > 0 && (b.state !== 'recovery' || st.diveT > M.search.diveAfter)) st.diveT -= dt;
  if (summonedLeft(game, st)) return;
  if (st.summonT > 0) st.summonT -= dt;
  else summonDuskpaws(game, b, st);
}

function backToIdle(game: Game, b: BossState, cooldown: number): void {
  releaseToken(game, b);
  b.state = 'idle';
  b.attackKind = null;
  b.attackCd = cooldown;
  restAnim(b);
}

function update(game: Game, boss: BossState, dt: number): void {
  const b = boss as MoonthiefBoss;
  const st = states.get(b);
  if (!st || b.state === 'purified' || b.state === 'dead') return;
  if (b.state === 'spawn' || b.state === 'circle') {
    if (b.invulnT > 0) b.invulnT = Math.max(0, b.invulnT - dt);
    face(game, b, dt, 2.2);
    if (b.graceT <= 0) backToIdle(game, b, b.attackCd);
    return;
  }
  tickTimers(game, b, st, dt);
  updateWisps(game, dt);
  updateChase(game, b, st, dt);
  checkPhase(game, b, st);
  b.vx = 0;
  b.vz = 0;
  switch (b.state) {
    case 'phase':
      b.stateT -= dt;
      if (b.stateT <= 0) backToIdle(game, b, 0.4);
      return;
    case 'stunned':
      b.stunT -= dt;
      if (b.stunT <= 0) {
        b.stunT = 0;
        backToIdle(game, b, 0.5);
      }
      return;
    case 'storm':
      updateSearch(game, b, st, dt);
      return;
    case 'charge':
      updateDive(game, b, st, dt);
      return;
    case 'telegraph': {
      b.attackT += dt;
      const p = Math.min(1, b.attackT / b.attackDur);
      for (let i = 0; i < st.views.length; i++) st.views[i]!.setProgress(p);
      if (p >= 1) resolveAttack(game, b, st);
      return;
    }
    case 'recovery':
      b.stateT -= dt;
      if (b.stateT <= 0) backToIdle(game, b, gapOf(b));
      return;
  }
  idle(game, b, st, dt);
}

function idle(game: Game, b: MoonthiefBoss, st: MoonState, dt: number): void {
  if (st.searchT <= 0) {
    approachSearch(game, b, st, dt);
    return;
  }
  if (b.phase >= 2 && st.diveT <= 0 && st.searchT > 3) {
    startDive(game, b, st);
    return;
  }
  face(game, b, dt, 2.6);
  wander(game, b, st, dt);
  b.attackCd -= dt;
  if (b.attackCd > 0) return;
  if (!game.requestToken(b)) {
    b.attackCd = 0.12;
    return;
  }
  if (huntOf(game) && ++st.sinceTrick > SECOND_THIEF.trick.every && st.searchT > SECOND_THIEF.trick.clearOf) {
    startTrick(game, b, st);
    return;
  }
  const h = game.activeHero();
  startAttack(game, b, st, chooseAttack(st, dist(h.x, h.z, b.x, b.z)));
}

// ---------------------------------------------------------------- what the rule asks about his shadow

/** The shadow as something to aim at. The same array every call. */
export function moonthiefAimProps(game: Game, _ability = false): readonly AimProp[] {
  const b = moonthiefOf(game);
  if (!b) return NO_PROPS;
  const st = states.get(b)!;
  if (!b.shadow.alive) {
    st.props.length = 0;
    if (b.trick.state === 'stand') {
      b.trick.copies.forEach((c, i) => {
        if (!c.alive) return;
        const prop = st.copyProps[i]!;
        prop.x = c.x;
        prop.z = c.z;
        st.props.push(prop);
      });
    }
    return st.props;
  }
  st.props.length = 1;
  st.shadowProp.x = b.shadow.x;
  st.shadowProp.z = b.shadow.z;
  st.props[0] = st.shadowProp;
  return st.props;
}

/** A hero's blow covered this circle. True when it popped the shadow. */
export function moonthiefStrike(game: Game, x: number, z: number, radius: number, hit: HitInfo): boolean {
  const b = moonthiefOf(game);
  if (b && hit.heroHit && b.trick.state === 'stand') return strikeCopies(game, b, x, z, radius);
  if (!b || !b.shadow.alive || !hit.heroHit) return false;
  if (dist(x, z, b.shadow.x, b.shadow.z) > radius + M.shadow.radius) return false;
  b.shadow.alive = false;
  b.shadow.t = 0;
  burstAt(game, 'shadeBurst', b.shadow.x, b.shadow.z, 0.8, 2.6);
  sfx(game, 'hide', b.shadow.x, b.shadow.z, 0.7, 1.4);
  return true;
}

/** He lifts his head or sweeps his light: the one time an ambush can knock out the moon. */
export function moonthiefSearching(e: EnemyState): boolean {
  return e.isBoss && states.has(e as BossState) && (e as MoonthiefBoss).search.state !== 'none';
}

/** While he searches and an ambush is ready, auto-aim goes for him, not for his shadow or a Duskpaw beside him. */
export function moonthiefAimBias(game: Game, e: EnemyState): number {
  return moonthiefSearching(e) && ambushArmed(game) ? M.shadow.bossBias : 0;
}

// ---------------------------------------------------------------- the end

function clearAll(game: Game, b: MoonthiefBoss): void {
  const st = states.get(b);
  if (!st) return;
  breakOff(game, b, st);
  releaseToken(game, b);
  clearWisps(game);
  clearSummoned(game, st);
  clearForestHazards(game);
  clearBriars(game);
  burstAllShades(game);
  setSearching(game, false);
  st.chaseLeft = 0;
  st.shadesLeft = 0;
  st.bonusT = 0;
  st.litT = 0;
  st.props.length = 0;
  b.search.state = 'none';
  b.search.t = 0;
  b.shadow.alive = false;
  b.shadow.t = 0;
  endTrick(b);
  b.dive.state = 'none';
  b.dive.t = 0;
  b.moon01 = 1;
  b.stunT = 0;
  b.y = 0;
  st.unsubscribe?.();
  st.unsubscribe = null;
}

export const MOONTHIEF: BossDef = {
  id: 'moonthief',
  name: 'Moonthief',
  subtitle: 'Bring the moon home',
  portrait: './ui/moonthief.webp',
  steadfast: true,
  create,
  update,
  damageFactor(_game: Game, b: BossState): number {
    return (states.get(b)?.bonusT ?? 0) > 0 ? M.moonfall.bonusFactor : 1;
  },
  startPhase(game: Game, b: BossState): void {
    const st = states.get(b);
    if (st && b.state !== 'purified' && b.state !== 'dead') checkPhase(game, b as MoonthiefBoss, st);
  },
  onFreed(game: Game, b: BossState): void {
    clearAll(game, b as MoonthiefBoss);
  },
  dispose(game: Game): void {
    const b = moonthiefOf(game);
    if (b) clearAll(game, b);
  },
};

export const SECOND_MOONTHIEF: BossDef = {
  ...MOONTHIEF,
  subtitle: 'Three of him, and one moon',
  create(game, x, z) {
    const b = create(game, x, z);
    b.maxHp = b.hp = Math.round(b.maxHp * SECOND_THIEF.hpMul);
    return b;
  },
};
