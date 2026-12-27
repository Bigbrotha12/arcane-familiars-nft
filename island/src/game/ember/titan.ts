import { Vector3 } from 'three';
import type { Game } from '../sim.ts';
import type { BossState } from '../entities.ts';
import { makeAnim, setAnim } from '../entities.ts';
import { TUNING } from '../tuning.ts';
import type { BossDef } from '../stages/types.ts';
import type { TelegraphView } from '../../core/contracts.ts';
import { approachAngle, dist, mulberry32, yawFromDir } from '../util.ts';
import type { Rng } from '../util.ts';
import { cancelEnemyAttack, damageEnemy, damageHero, releaseToken, sfx, showDamageNumber } from '../combat.ts';
import { TITAN_TUNING } from './tuning-enemies.ts';
import { SECOND_TITAN } from '../second/tuning.ts';
import { getEmberRule, onBurst, startBossSurges, stopBossSurges } from './shared.ts';

export interface TitanAliveState {
  rng: Rng;
  mode: 'idle' | 'drinkWalk' | 'drink';
  drinkTimer: number;
  drinkPoolIndex: number;
  drinkPoolR: number;
  /** The pool he is walking to turned to glass on the way; shattering it still denies the drink. */
  drinkGlassed: boolean;
  drinkTX: number;
  drinkTZ: number;
  walkT: number;
  stallT: number;
  walkProgress: number;
  walkTotal: number;
  drinkT: number;
  empowered: number;
  deniedBonusT: number;
  doorOpen: number;
  heat: number;
  lineView: TelegraphView | null;
  fistViewB: TelegraphView | null;
  ringView: TelegraphView | null;
  coalViews: (TelegraphView | null)[];
  fistAX: number;
  fistAZ: number;
  fistBX: number;
  fistBZ: number;
  slamRadius: number;
  coalX: number[];
  coalZ: number[];
  coalRadius: number;
  bellowsLength: number;
  bellowsAngle: number;
  ringActive: boolean;
  ringR: number;
  ringMax: number;
  ringMin: number;
  ringWidth: number;
  ringSpeed: number;
  ringHit: boolean;
  ringDamage: number;
  summoned: number[];
  smokeT: number;
  burstCd: number;
  unsubBurst: (() => void) | null;
  /** Second journey: attacks since he last called the tide, and the glass made before this call. */
  sinceCall: number;
  glassBefore: number;
  strength: number;
}

export interface TitanBoss extends BossState {
  heat01: number;
  door01: number;
  drinkTarget: { x: number; z: number; r: number; index: number } | null;
}

const titanStates = new WeakMap<BossState, TitanAliveState>();

function stateOf(b: BossState): TitanAliveState | null {
  return titanStates.get(b) ?? null;
}

export function titanStateOf(b: BossState): TitanAliveState | null {
  return stateOf(b);
}

const NO_POOLS: readonly { x: number; z: number; r: number; islet: number; state: 'lava' | 'glass' | 'empty' }[] = [];

function poolsOf(
  game: Game
): readonly { x: number; z: number; r: number; islet: number; state: 'lava' | 'glass' | 'empty' }[] {
  return getEmberRule(game)?.pools ?? NO_POOLS;
}

function tf(b: BossState): number {
  return b.phase === 3 ? TITAN_TUNING.phase3TimeFactor : 1;
}

function damageMul(b: BossState): number {
  return (b.phase === 3 ? TITAN_TUNING.phase3DamageFactor : 1) * (stateOf(b)?.strength ?? 1);
}

function timeOf(b: BossState, base: number): number {
  return Math.max(0.35, base * tf(b));
}

function attackGap(b: BossState, base: number): number {
  return Math.max(0.35, base * tf(b));
}

function drinkInterval(b: BossState): number {
  return b.phase === 3 ? TITAN_TUNING.drink.intervalPhase3 : TITAN_TUNING.drink.interval;
}

function clearTelegraphs(b: BossState, st: TitanAliveState): void {
  if (b.telegraph) {
    b.telegraph.destroy();
    b.telegraph = null;
  }
  if (st.lineView) {
    st.lineView.destroy();
    st.lineView = null;
  }
  if (st.fistViewB) {
    st.fistViewB.destroy();
    st.fistViewB = null;
  }
  if (st.ringView) {
    st.ringView.destroy();
    st.ringView = null;
  }
  for (let i = 0; i < st.coalViews.length; i++) {
    const v = st.coalViews[i];
    if (v) {
      v.destroy();
      st.coalViews[i] = null;
    }
  }
}

function moveBossNoop(game: Game, b: BossState, dt: number): void {
  if (b.vx !== 0 || b.vz !== 0) {
    game.moveEntity(b.x, b.z, b.vx * dt, b.vz * dt, b.radius);
    b.x = game.moveResX;
    b.z = game.moveResZ;
    b.vx *= Math.exp(-dt / 0.12);
    b.vz *= Math.exp(-dt / 0.12);
    if (Math.abs(b.vx) < 0.02) b.vx = 0;
    if (Math.abs(b.vz) < 0.02) b.vz = 0;
  }
}

function faceHero(game: Game, b: BossState, dt: number, rate: number): void {
  const h = game.activeHero();
  const want = yawFromDir(h.x - b.x, h.z - b.z);
  b.yaw = approachAngle(b.yaw, want, rate * dt);
}

function createTitanBossState(game: Game, x: number, z: number): BossState {
  const T = TITAN_TUNING;
  const h = game.activeHero();
  const yaw = yawFromDir(h.x - x, h.z - z);
  const scale = TUNING.visual.enemyScale;
  const b: TitanBoss = {
    id: game.nextId++,
    wild: 'emberTitan',
    name: 'Ember Titan',
    hp: T.hp,
    maxHp: T.hp,
    radius: T.radius * scale,
    height: T.height * scale,
    speed: T.speed,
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
    graceT: T.introTime,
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
    attackCd: 1.0,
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
    invulnT: T.introTime,
    phaseShockDone: false,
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
    heat01: 0,
    door01: 0,
    drinkTarget: null,
  };
  const st: TitanAliveState = {
    rng: mulberry32(((game.seed + b.id * 6151) ^ 0x2f6e2b1) >>> 0),
    mode: 'idle',
    drinkTimer: T.drink.interval,
    drinkPoolIndex: -1,
    drinkPoolR: 0,
    drinkGlassed: false,
    drinkTX: 0,
    drinkTZ: 0,
    walkT: 0,
    stallT: 0,
    walkProgress: 0,
    walkTotal: 1,
    drinkT: 0,
    empowered: 0,
    deniedBonusT: 0,
    doorOpen: 0,
    heat: 0,
    lineView: null,
    fistViewB: null,
    ringView: null,
    coalViews: [null, null, null],
    fistAX: 0,
    fistAZ: 0,
    fistBX: 0,
    fistBZ: 0,
    slamRadius: T.slam.radius,
    coalX: [0, 0, 0],
    coalZ: [0, 0, 0],
    coalRadius: T.coals.radius,
    bellowsLength: T.bellows.length,
    bellowsAngle: T.bellows.angle,
    ringActive: false,
    ringR: 0,
    ringMax: 0,
    ringMin: 0,
    ringWidth: T.slam.ringWidth,
    ringSpeed: T.slam.ringSpeed,
    ringHit: false,
    ringDamage: 0,
    summoned: [],
    smokeT: 0,
    burstCd: 0,
    unsubBurst: null,
    sinceCall: 0,
    glassBefore: 0,
    strength: 1,
  };
  titanStates.set(b, st);
  const burstRadius = T.drink.burstRadius;
  st.unsubBurst = onBurst(game, (bx, bz) => {
    const burstReach = game.boons.has('bigBang') ? 7 : burstRadius;
    titanBurstHit(game, bx, bz, burstReach);
  });
  game.clearVineTelegraph();
  return b;
}

function titanDamageFactor(_game: Game, b: BossState): number {
  const st = stateOf(b);
  return st && st.deniedBonusT > 0 ? TITAN_TUNING.drink.denyDamageFactor : 1;
}

function clearSummoned(game: Game, st: TitanAliveState): void {
  if (st.summoned.length === 0) return;
  for (const id of st.summoned) {
    for (let i = game.enemies.length - 1; i >= 0; i--) {
      const e = game.enemies[i]!;
      if (e.id !== id || e.isBoss) continue;
      cancelEnemyAttack(game, e);
      e.state = 'dead';
      game.enemies.splice(i, 1);
    }
  }
  st.summoned.length = 0;
}

function stopRing(st: TitanAliveState): void {
  st.ringActive = false;
  st.ringR = 0;
  st.ringMax = 0;
  st.ringHit = false;
}

function startTitanPhase(game: Game, b: BossState, nextPhase: 2 | 3): void {
  const T = TITAN_TUNING;
  const st = stateOf(b);
  if (!st) return;
  const tb = b as TitanBoss;
  clearTelegraphs(b, st);
  cancelEnemyAttack(game, b);
  releaseToken(game, b);
  st.mode = 'idle';
  tb.drinkTarget = null;
  stopRing(st);
  b.phase = nextPhase;
  b.state = 'phase';
  b.stateT = T.transitionTime;
  b.invulnT = T.transitionTime + 0.2;
  b.phaseShockDone = false;
  b.doubleLeft = 0;
  b.attackT = 0;
  b.attackDur = 0.55;
  b.attackKind = 'phaseShock';
  b.attackSeq++;
  b.telegraph = game.vfx.telegraph({ kind: 'ring', x: b.x, z: b.z, inner: 0.8, outer: T.transitionShockRadius }, true);
  b.telegraph.setProgress(0);
  setAnim(b.anim, 'windup', 0.55);
  sfx(game, 'bossPhase', b.x, b.z, 1);
  sfx(game, 'bossRoar', b.x, b.z, 1);
  game.shake(0.55);
  game.slowmoT = Math.max(game.slowmoT, T.phaseSlowmo);
  b.flashSeq++;
  b.flashColor = 0xffffff;
  game.stage?.punchZoom(0.2);
  const py = game.world.heightAt(b.x, b.z);
  game.vfx.burst('lightBurst', { x: b.x, y: py + 2.4, z: b.z } as never, { radius: 7, color: 0xffd9a0 });
  game.vfx.burst('windBurst', { x: b.x, y: py + 1.5, z: b.z } as never, { radius: 6 });
  game.vfx.burst('fireBurst', { x: b.x, y: py + 2.2, z: b.z } as never, { radius: 5 });
  if (nextPhase === 2) {
    st.drinkTimer = Math.min(st.drinkTimer, drinkInterval(b));
    startBossSurges(game);
    st.summoned.length = 0;
    for (let i = 0; i < 2; i++) {
      const a = i * Math.PI + 0.7;
      const dx = Math.sin(a) * 5.5;
      const dz = Math.cos(a) * 5.5;
      game.moveEntity(b.x, b.z, dx, dz, 0.6);
      const fox = game.spawnEnemy('foxfire', game.moveResX, game.moveResZ);
      st.summoned.push(fox.id);
    }
  } else {
    st.drinkTimer = Math.min(st.drinkTimer, drinkInterval(b));
  }
}

function startSlam(game: Game, b: BossState, st: TitanAliveState, sizeMul: number, facingYaw: number): void {
  clearTelegraphs(b, st);
  const S = TITAN_TUNING.slam;
  b.attackDir = facingYaw;
  b.yaw = facingYaw;
  b.attackT = 0;
  b.attackSeq++;
  b.attackKind = 'slam';
  b.attackDone = false;
  b.state = 'telegraph';
  b.attackDur = timeOf(b, S.telegraph);
  const radius = S.radius * sizeMul;
  const off = S.fistOffset * sizeMul;
  const px = Math.cos(facingYaw);
  const pz = -Math.sin(facingYaw);
  st.slamRadius = radius;
  const reach = S.fistReach * sizeMul;
  const cx = b.x + Math.sin(facingYaw) * reach;
  const cz = b.z + Math.cos(facingYaw) * reach;
  st.fistAX = cx + px * off;
  st.fistAZ = cz + pz * off;
  st.fistBX = cx - px * off;
  st.fistBZ = cz - pz * off;
  b.telegraph = game.vfx.telegraph({ kind: 'circle', x: st.fistAX, z: st.fistAZ, radius }, true);
  b.telegraph.setProgress(0);
  st.fistViewB = game.vfx.telegraph({ kind: 'circle', x: st.fistBX, z: st.fistBZ, radius }, true);
  st.fistViewB.setProgress(0);
  const ringMax = S.ringRadius * sizeMul;
  st.ringWidth = S.ringWidth * sizeMul;
  st.ringMax = ringMax;
  st.ringView = game.vfx.telegraph(
    { kind: 'ring', x: b.x, z: b.z, inner: S.ringStart * sizeMul, outer: ringMax },
    true
  );
  st.ringView.setProgress(0);
  setAnim(b.anim, 'windup', b.attackDur);
  sfx(game, 'warn', b.x, b.z, 0.75);
}

function startBellows(game: Game, b: BossState, st: TitanAliveState, sizeMul: number, facingYaw: number): void {
  clearTelegraphs(b, st);
  const B = TITAN_TUNING.bellows;
  b.attackDir = facingYaw;
  b.yaw = facingYaw;
  b.attackT = 0;
  b.attackSeq++;
  b.attackKind = 'bellows';
  b.attackDone = false;
  b.state = 'telegraph';
  b.attackDur = timeOf(b, B.telegraph);
  st.bellowsLength = B.length * sizeMul;
  st.bellowsAngle = B.angle * sizeMul;
  b.telegraph = game.vfx.telegraph(
    { kind: 'cone', x: b.x, z: b.z, dir: facingYaw, radius: st.bellowsLength, angle: st.bellowsAngle },
    true
  );
  b.telegraph.setProgress(0);
  setAnim(b.anim, 'cast', b.attackDur);
  sfx(game, 'bossRoar', b.x, b.z, 0.65, 1.15);
}

function startCoals(game: Game, b: BossState, st: TitanAliveState, sizeMul: number): void {
  clearTelegraphs(b, st);
  const C = TITAN_TUNING.coals;
  const h = game.activeHero();
  const yaw = yawFromDir(h.x - b.x, h.z - b.z);
  b.attackDir = yaw;
  b.yaw = yaw;
  b.attackT = 0;
  b.attackSeq++;
  b.attackKind = 'coals';
  b.attackDone = false;
  b.state = 'telegraph';
  b.attackDur = timeOf(b, C.telegraph);
  const radius = C.radius * sizeMul;
  const spread = C.spread * sizeMul;
  const px = Math.cos(yaw);
  const pz = -Math.sin(yaw);
  st.coalRadius = radius;
  st.coalX[0] = h.x;
  st.coalZ[0] = h.z;
  st.coalX[1] = h.x + px * spread;
  st.coalZ[1] = h.z + pz * spread;
  st.coalX[2] = h.x - px * spread;
  st.coalZ[2] = h.z - pz * spread;
  for (let i = 0; i < C.count; i++) {
    const view = game.vfx.telegraph({ kind: 'circle', x: st.coalX[i]!, z: st.coalZ[i]!, radius }, true);
    view.setProgress(0);
    st.coalViews[i] = view;
  }
  setAnim(b.anim, 'cast', b.attackDur);
  sfx(game, 'bossRoar', b.x, b.z, 0.55, 1.25);
}

interface TideCaller {
  arenaGlassed: number;
  mayCallTide(game: Game): boolean;
  warnTide(game: Game, seconds: number): void;
  callTide(game: Game): void;
  breakTide(game: Game): void;
}

/** The rule of the second journey, where he can call the lava. */
function tideOf(game: Game): TideCaller | null {
  const rule = game.rule as Partial<TideCaller> | null;
  return rule?.callTide ? (rule as TideCaller) : null;
}

function startTideCall(game: Game, b: BossState, st: TitanAliveState, tide: TideCaller): void {
  clearTelegraphs(b, st);
  b.attackT = 0;
  b.attackSeq++;
  b.attackCount++;
  b.attackKind = 'tideCall';
  b.lastAttack = 'tideCall';
  b.attackDone = false;
  b.state = 'telegraph';
  b.attackDur = SECOND_TITAN.call.telegraph;
  st.sinceCall = 0;
  st.glassBefore = tide.arenaGlassed;
  tide.warnTide(game, b.attackDur);
  setAnim(b.anim, 'cast', b.attackDur);
  sfx(game, 'bossRoar', b.x, b.z, 0.7, 0.8);
}

/** A pool turned to glass while he called: the lava does not come and he loses his balance. */
function breakTideCall(game: Game, b: BossState, st: TitanAliveState, tide: TideCaller): void {
  const { brokenStun } = SECOND_TITAN.call;
  tide.breakTide(game);
  releaseToken(game, b);
  b.state = 'stunned';
  b.stunT = brokenStun;
  b.stunnedFromWall = false;
  b.attackKind = null;
  st.doorOpen = 1;
  setAnim(b.anim, 'stun', brokenStun);
  const py = game.world.heightAt(b.x, b.z);
  game.vfx.burst('lightBurst', { x: b.x, y: py + 2.6, z: b.z } as never, { radius: 3.4, color: 0xbff8ff });
  showDamageNumber(game, new Vector3(b.x, py + 4.2, b.z), 'TIDE BROKEN', 'crit');
  sfx(game, 'critHit', b.x, b.z, 0.9, 0.75);
  game.shake(0.35);
}

function beginAttack(game: Game, b: BossState, st: TitanAliveState, kind: string): void {
  let sizeMul = 1;
  if (st.empowered > 0) {
    sizeMul = TITAN_TUNING.drink.sizeFactor;
    st.empowered--;
  }
  const h = game.activeHero();
  const yaw = yawFromDir(h.x - b.x, h.z - b.z);
  if (kind === 'slam') startSlam(game, b, st, sizeMul, yaw);
  else if (kind === 'bellows') startBellows(game, b, st, sizeMul, yaw);
  else startCoals(game, b, st, sizeMul);
  b.lastAttack = kind;
  b.attackCount++;
  const tb = b as TitanBoss;
  tb.heat01 = sizeMul > 1 ? 1 : 0;
  st.heat = tb.heat01;
}

function chooseAttack(game: Game, b: BossState, st: TitanAliveState, d: number): string {
  const opts: string[] = ['slam', 'bellows', 'coals'];
  if (d > 10) opts.push('coals', 'bellows');
  if (d < 4.5) opts.push('slam');
  let pick = opts[Math.floor(st.rng() * opts.length) % opts.length]!;
  if (pick === b.lastAttack) {
    const alt = opts[Math.floor(st.rng() * opts.length) % opts.length];
    if (alt) pick = alt;
  }
  return pick;
}

function resolveSlam(game: Game, b: BossState, st: TitanAliveState, sizeMul: number): void {
  const S = TITAN_TUNING.slam;
  const h = game.activeHero();
  const reach = st.slamRadius + h.radius * 0.5;
  const hitA = dist(h.x, h.z, st.fistAX, st.fistAZ) <= reach;
  const hitB = dist(h.x, h.z, st.fistBX, st.fistBZ) <= reach;
  if (!h.down && (hitA || hitB)) {
    const dx = h.x - b.x;
    const dz = h.z - b.z;
    const l = Math.hypot(dx, dz) || 1;
    damageHero(game, h, S.damage * damageMul(b), 'slam', {
      dirX: dx / l,
      dirZ: dz / l,
      knockback: S.knockback,
      attackerId: b.id,
    });
  }
  const py = game.world.heightAt(b.x, b.z);
  game.vfx.burst('earthBurst', { x: st.fistAX, y: py + 0.35, z: st.fistAZ } as never, { radius: st.slamRadius });
  game.vfx.burst('earthBurst', { x: st.fistBX, y: py + 0.35, z: st.fistBZ } as never, { radius: st.slamRadius });
  game.vfx.burst('fireBurst', { x: b.x, y: py + 0.4, z: b.z } as never, { radius: st.slamRadius });
  game.vfx.burst('dust', { x: b.x, y: py + 0.2, z: b.z } as never, { radius: st.slamRadius * 1.3 });
  sfx(game, 'earthSlam', b.x, b.z, 1);
  game.shake(0.5);
  game.rule?.onHeavySlam?.(game, b.x, b.z, false);
  st.ringActive = true;
  st.ringR = S.ringStart * sizeMul;
  st.ringMax = S.ringRadius * sizeMul;
  st.ringMin = S.ringStart * sizeMul;
  st.ringWidth = S.ringWidth * sizeMul;
  st.ringSpeed = S.ringSpeed;
  st.ringHit = false;
  st.ringDamage = S.ringDamage * damageMul(b);
  b.state = 'recovery';
  b.stateT = S.recovery * tf(b) * (b.phase === 3 ? TITAN_TUNING.recoveryPhase3 : 1);
  b.attackKind = null;
  b.anim.name = null;
  b.anim.seq++;
}

function resolveBellows(game: Game, b: BossState, st: TitanAliveState): void {
  const B = TITAN_TUNING.bellows;
  const h = game.activeHero();
  const dx = h.x - b.x;
  const dz = h.z - b.z;
  const d = Math.hypot(dx, dz);
  const half = st.bellowsAngle * 0.5;
  let inside = false;
  if (!h.down) {
    if (d <= h.radius * 0.5) {
      inside = true;
    } else if (d <= st.bellowsLength + h.radius * 0.5) {
      const ang = Math.abs(wrap(yawFromDir(dx, dz) - b.attackDir));
      const margin = Math.asin(Math.min(1, (h.radius * 0.5) / Math.max(0.001, d)));
      inside = ang <= half + margin;
    }
  }
  if (inside) {
    const l = d || 1;
    damageHero(game, h, B.damage * damageMul(b), 'bellows', {
      dirX: dx / l,
      dirZ: dz / l,
      knockback: B.knockback,
      attackerId: b.id,
    });
  }
  const fx = Math.sin(b.attackDir);
  const fz = Math.cos(b.attackDir);
  const py = game.world.heightAt(b.x, b.z);
  game.vfx.burst(
    'fireBurst',
    { x: b.x + fx * st.bellowsLength * 0.5, y: py + 0.8, z: b.z + fz * st.bellowsLength * 0.5 } as never,
    {
      radius: st.bellowsLength * 0.45,
    }
  );
  game.vfx.burst(
    'steam',
    { x: b.x + fx * st.bellowsLength * 0.5, y: py + 0.5, z: b.z + fz * st.bellowsLength * 0.5 } as never,
    {
      radius: st.bellowsLength * 0.35,
    }
  );
  sfx(game, 'fireBurst', b.x, b.z, 0.85);
  game.shake(0.35);
  b.state = 'recovery';
  b.stateT = B.recovery * tf(b) * (b.phase === 3 ? TITAN_TUNING.recoveryPhase3 : 1);
  b.attackKind = null;
  if (b.anim.name) {
    b.anim.name = null;
    b.anim.seq++;
  }
}

function resolveCoals(game: Game, b: BossState, st: TitanAliveState): void {
  const C = TITAN_TUNING.coals;
  const h = game.activeHero();
  let inside = false;
  if (!h.down) {
    const reach = st.coalRadius + h.radius * 0.5;
    for (let i = 0; i < C.count; i++) {
      if (dist(h.x, h.z, st.coalX[i]!, st.coalZ[i]!) <= reach) {
        inside = true;
        break;
      }
    }
  }
  if (inside) {
    const dx = h.x - b.x;
    const dz = h.z - b.z;
    const l = Math.hypot(dx, dz) || 1;
    damageHero(game, h, C.damage * damageMul(b), 'coals', {
      dirX: dx / l,
      dirZ: dz / l,
      knockback: C.knockback,
      attackerId: b.id,
    });
  }
  for (let i = 0; i < C.count; i++) {
    const py = game.world.heightAt(st.coalX[i]!, st.coalZ[i]!);
    game.vfx.burst('fireBurst', { x: st.coalX[i]!, y: py + 0.3, z: st.coalZ[i]! } as never, {
      radius: st.coalRadius,
    });
    game.vfx.burst('earthBurst', { x: st.coalX[i]!, y: py + 0.2, z: st.coalZ[i]! } as never, {
      radius: st.coalRadius * 0.6,
    });
  }
  sfx(game, 'fireBurst', st.coalX[0]!, st.coalZ[0]!, 0.75);
  game.shake(0.3);
  b.state = 'recovery';
  b.stateT = C.recovery * tf(b) * (b.phase === 3 ? TITAN_TUNING.recoveryPhase3 : 1);
  b.attackKind = null;
  if (b.anim.name) {
    b.anim.name = null;
    b.anim.seq++;
  }
}

function resolveTitanAttack(game: Game, b: BossState, st: TitanAliveState): void {
  const kind = b.attackKind;
  clearTelegraphs(b, st);
  if (kind === 'slam') {
    const sizeMul = TITAN_TUNING.slam.radius > 0 ? st.slamRadius / TITAN_TUNING.slam.radius : 1;
    resolveSlam(game, b, st, sizeMul);
  } else if (kind === 'bellows') {
    resolveBellows(game, b, st);
  } else if (kind === 'coals') {
    resolveCoals(game, b, st);
  }
}

function nearestLavaIndex(game: Game, x: number, z: number): number {
  const pools = poolsOf(game);
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < pools.length; i++) {
    const p = pools[i]!;
    if (p.state !== 'lava') continue;
    if (p.islet !== game.islet) continue;
    const d = dist(x, z, p.x, p.z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function denyDrink(game: Game, b: TitanBoss, st: TitanAliveState): void {
  const D = TITAN_TUNING.drink;
  clearTelegraphs(b, st);
  st.mode = 'idle';
  st.drinkT = 0;
  st.walkT = 0;
  b.drinkTarget = null;
  b.state = 'stunned';
  b.stunT = D.denyStun;
  b.stateT = 0;
  b.attackKind = null;
  b.chargeDist = 0;
  b.stunnedFromWall = false;
  st.deniedBonusT = D.denyBonusTime;
  st.empowered = 0;
  b.heat01 = 0;
  st.heat = 0;
  st.drinkTimer = drinkInterval(b);
  releaseToken(game, b);
  setAnim(b.anim, 'stun', D.denyStun);
  b.flashSeq++;
  b.flashColor = 0xfff3c4;
  const py = game.world.heightAt(b.x, b.z);
  game.vfx.burst('fireBurst', { x: b.x, y: py + 2.2, z: b.z } as never, { radius: 3.4, color: 0xffc36a });
  game.vfx.burst('lightBurst', { x: b.x, y: py + 2.6, z: b.z } as never, { radius: 2.8, color: 0xfff3c4 });
  sfx(game, 'critHit', b.x, b.z, 0.9, 0.75);
  sfx(game, 'bossRoar', b.x, b.z, 0.5, 1.35);
  game.shake(0.4);
  showDamageNumber(game, new Vector3(b.x, py + 4.2, b.z), 'DENIED', 'crit');
}

function startDrinkWalk(game: Game, b: TitanBoss, st: TitanAliveState, index: number): void {
  const D = TITAN_TUNING.drink;
  const pools = poolsOf(game);
  const pool = pools[index]!;
  clearTelegraphs(b, st);
  st.mode = 'drinkWalk';
  st.drinkPoolIndex = index;
  st.drinkPoolR = pool.r;
  st.drinkGlassed = false;
  st.drinkTX = pool.x;
  st.drinkTZ = pool.z;
  st.walkT = 0;
  st.stallT = 0;
  st.walkProgress = 0;
  st.walkTotal = 1;
  st.drinkT = 0;
  b.state = 'charge';
  b.attackKind = 'drinkWalk';
  b.attackT = 0;
  b.attackSeq++;
  b.attackDone = false;
  b.drinkTarget = { x: pool.x, z: pool.z, r: pool.r, index };
  const dx = pool.x - b.x;
  const dz = pool.z - b.z;
  const len = Math.max(0.5, Math.hypot(dx, dz));
  st.walkTotal = len;
  const yaw = yawFromDir(dx, dz);
  b.attackDir = yaw;
  b.yaw = yaw;
  st.lineView = game.vfx.telegraph({ kind: 'line', x: b.x, z: b.z, dir: yaw, length: len, width: 2.4 }, true);
  st.lineView.setProgress(0);
  setAnim(b.anim, 'charge', D.maxWalk);
  sfx(game, 'bossRoar', b.x, b.z, 0.45, 0.95);
}

function finishDrink(game: Game, b: TitanBoss, st: TitanAliveState): void {
  const D = TITAN_TUNING.drink;
  clearTelegraphs(b, st);
  st.mode = 'idle';
  st.drinkT = 0;
  st.walkT = 0;
  b.drinkTarget = null;
  st.empowered = D.empoweredAttacks;
  b.heat01 = 1;
  st.heat = 1;
  st.drinkTimer = drinkInterval(b);
  releaseToken(game, b);
}

function updateDrinkWalk(game: Game, b: TitanBoss, st: TitanAliveState, dt: number): void {
  const D = TITAN_TUNING.drink;
  st.walkT += dt;
  if (poolsOf(game)[st.drinkPoolIndex]?.state === 'glass') st.drinkGlassed = true;
  const dx = st.drinkTX - b.x;
  const dz = st.drinkTZ - b.z;
  const d = Math.hypot(dx, dz);
  const reach = Math.max(0.4, st.drinkPoolR * 0.35);
  const speed = b.speed * D.walkSpeedFactor * (b.phase === 3 ? TITAN_TUNING.phase3SpeedFactor : 1);
  if (d > reach) {
    const step = Math.min(d, speed * dt);
    game.moveEntity(b.x, b.z, (dx / d) * step, (dz / d) * step, b.radius);
    const moved = Math.hypot(game.moveResX - b.x, game.moveResZ - b.z);
    b.x = game.moveResX;
    b.z = game.moveResZ;
    if (moved < step * 0.25) st.stallT += dt;
    else st.stallT = 0;
  }
  const remaining = Math.hypot(st.drinkTX - b.x, st.drinkTZ - b.z);
  st.walkProgress = Math.max(0, Math.min(1, 1 - remaining / Math.max(0.5, st.walkTotal)));
  st.lineView?.setProgress(st.walkProgress);
  const arrived = d <= reach + 0.05;
  if (arrived || st.walkT >= D.maxWalk || st.stallT >= D.stallTime) {
    beginBite(game, b, st);
  }
}

function beginBite(game: Game, b: TitanBoss, st: TitanAliveState): void {
  const pools = poolsOf(game);
  const pool = pools[st.drinkPoolIndex];
  st.walkT = TITAN_TUNING.drink.maxWalk;
  if (!pool || pool.state !== 'lava') {
    if (pool && (pool.state === 'glass' || st.drinkGlassed)) {
      denyDrink(game, b, st);
      return;
    }
    clearTelegraphs(b, st);
    st.mode = 'idle';
    b.drinkTarget = null;
    st.drinkTimer = drinkInterval(b);
    beginAttack(game, b, st, 'slam');
    return;
  }
  clearTelegraphs(b, st);
  b.drinkTarget = { x: pool.x, z: pool.z, r: pool.r, index: st.drinkPoolIndex };
  st.mode = 'drink';
  st.drinkT = 0;
  b.state = 'storm';
  b.attackKind = 'drink';
  st.lineView = null;
  setAnim(b.anim, 'cast', TITAN_TUNING.drink.drinkTime);
  sfx(game, 'fireBurst', b.x, b.z, 0.55, 0.8);
}

function updateDrink(game: Game, b: TitanBoss, st: TitanAliveState, dt: number): void {
  const D = TITAN_TUNING.drink;
  st.drinkT += dt;
  st.heat = Math.min(1, 0.35 + (st.drinkT / D.drinkTime) * 0.4);
  b.heat01 = st.heat;
  const pool = poolsOf(game)[st.drinkPoolIndex];
  if (!pool || pool.state !== 'lava') {
    denyDrink(game, b, st);
    return;
  }
  if (st.drinkT >= D.drinkTime) {
    finishDrink(game, b, st);
    b.state = 'recovery';
    b.stateT = 0.4 * tf(b);
    b.attackKind = null;
    if (b.anim.name) {
      b.anim.name = null;
      b.anim.seq++;
    }
    const py = game.world.heightAt(b.x, b.z);
    game.vfx.burst('fireBurst', { x: b.x, y: py + 2.4, z: b.z } as never, { radius: 4, color: 0xfff3d0 });
    sfx(game, 'solarFlare', b.x, b.z, 0.55, 0.8);
  }
}

export function titanBurstHit(game: Game, x: number, z: number, radius: number): void {
  const list: (BossState | null)[] = [game.boss];
  for (const e of game.enemies) {
    if (e.isBoss && e !== game.boss) list.push(e as BossState);
  }
  for (const b of list) {
    if (!b || (b.wild as string) !== 'emberTitan') continue;
    if (b.state === 'purified' || b.state === 'dead') continue;
    const st = titanStates.get(b);
    if (!st) continue;
    if (b.hp <= 0) continue;
    if (dist(x, z, b.x, b.z) > radius + b.radius) continue;
    if (st.burstCd > 0) continue;
    const dealt = damageEnemy(game, b, TITAN_TUNING.drink.burstDamage, null, 'burst', { crit: true });
    if (dealt > 0) st.burstCd = TITAN_TUNING.drink.burstCooldown;
  }
}

function wrap(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function updateTitanBoss(game: Game, b: BossState, dt: number): void {
  const T = TITAN_TUNING;
  const st = titanStates.get(b);
  if (!st) return;
  const tb = b as TitanBoss;
  if (b.state === 'purified' || b.state === 'dead') {
    clearTelegraphs(b, st);
    stopRing(st);
    return;
  }
  if (b.invulnT > 0) b.invulnT = Math.max(0, b.invulnT - dt);
  if (st.burstCd > 0) st.burstCd = Math.max(0, st.burstCd - dt);
  if (st.deniedBonusT > 0) {
    st.deniedBonusT = Math.max(0, st.deniedBonusT - dt);
    if (st.deniedBonusT <= 0) st.deniedBonusT = 0;
  }
  const doorTarget = b.state === 'stunned' ? 1 : 0;
  st.doorOpen += (doorTarget - st.doorOpen) * Math.min(1, dt * 12);
  tb.door01 = st.doorOpen;
  if (b.state !== 'spawn' && b.state !== 'phase') {
    if (st.drinkTimer > 0) st.drinkTimer = Math.max(0, st.drinkTimer - dt);
  }
  if (b.hp > 0 && b.state !== 'phase' && b.state !== 'spawn' && b.state !== 'stunned') {
    const ratio = b.hp / b.maxHp;
    if (b.phase === 1 && ratio <= T.phase2At) startTitanPhase(game, b, 2);
    else if (b.phase === 2 && ratio <= T.phase3At) startTitanPhase(game, b, 3);
  }
  updateRing(game, b, st, dt);

  if (b.state === 'spawn') {
    if (b.graceT <= 0) {
      b.state = 'idle';
      b.anim.name = null;
      b.anim.seq++;
    }
    faceHero(game, b, dt, 2.5);
    moveBossNoop(game, b, dt);
    tb.heat01 = st.heat;
    return;
  }

  if (b.state === 'phase') {
    b.stateT -= dt;
    if (!b.phaseShockDone) {
      b.attackT += dt;
      b.telegraph?.setProgress(Math.min(1, b.attackT / b.attackDur));
      if (b.attackT >= b.attackDur) {
        b.phaseShockDone = true;
        if (b.telegraph) {
          b.telegraph.destroy();
          b.telegraph = null;
        }
        const h = game.activeHero();
        if (!h.down && dist(h.x, h.z, b.x, b.z) <= T.transitionShockRadius + h.radius * 0.5) {
          const dx = h.x - b.x;
          const dz = h.z - b.z;
          const l = Math.hypot(dx, dz) || 1;
          damageHero(game, h, T.transitionShockDamage * damageMul(b), 'shockwave', {
            dirX: dx / l,
            dirZ: dz / l,
            knockback: 4,
            attackerId: b.id,
          });
        }
        const py = game.world.heightAt(b.x, b.z);
        game.vfx.burst('earthBurst', { x: b.x, y: py + 0.4, z: b.z } as never, {
          radius: T.transitionShockRadius,
        });
        game.vfx.burst('fireBurst', { x: b.x, y: py + 0.6, z: b.z } as never, {
          radius: T.transitionShockRadius * 0.8,
        });
        sfx(game, 'earthSlam', b.x, b.z, 0.8);
        game.shake(0.45);
      }
    }
    moveBossNoop(game, b, dt);
    if (b.stateT <= 0) {
      b.state = 'idle';
      b.attackKind = null;
      b.attackCd = attackGap(b, T.attackCooldown[b.phase]);
      if (b.anim.name) {
        b.anim.name = null;
        b.anim.seq++;
      }
    }
    tb.heat01 = st.heat;
    return;
  }

  if (b.state === 'stunned') {
    b.stunT -= dt;
    moveBossNoop(game, b, dt);
    if (b.stunT <= 0) {
      b.stunT = 0;
      releaseToken(game, b);
      b.state = 'idle';
      b.stunnedFromWall = false;
      b.attackKind = null;
      b.attackCd = 0.4;
      if (b.anim.name) {
        b.anim.name = null;
        b.anim.seq++;
      }
    }
    tb.heat01 = st.heat;
    return;
  }

  if (st.mode === 'drinkWalk') {
    updateDrinkWalk(game, tb, st, dt);
    tb.heat01 = st.heat;
    return;
  }
  if (st.mode === 'drink') {
    updateDrink(game, tb, st, dt);
    tb.heat01 = st.heat;
    return;
  }

  if (b.state === 'recovery') {
    b.stateT -= dt;
    moveBossNoop(game, b, dt);
    if (b.stateT <= 0) {
      releaseToken(game, b);
      b.state = 'idle';
      b.attackKind = null;
      if (b.anim.name) {
        b.anim.name = null;
        b.anim.seq++;
      }
      b.attackCd = attackGap(b, T.attackCooldown[b.phase] * (0.85 + st.rng() * 0.3));
    }
    tb.heat01 = st.heat;
    return;
  }

  if (b.state === 'telegraph') {
    b.attackT += dt;
    const tide = b.attackKind === 'tideCall' ? tideOf(game) : null;
    if (tide) {
      moveBossNoop(game, b, dt);
      if (tide.arenaGlassed > st.glassBefore) breakTideCall(game, b, st, tide);
      else if (b.attackT >= b.attackDur) {
        tide.callTide(game);
        game.shake(0.4);
        b.state = 'recovery';
        b.stateT = SECOND_TITAN.call.recovery * tf(b);
        b.attackKind = null;
        b.anim.name = null;
        b.anim.seq++;
      }
      tb.heat01 = b.state === 'telegraph' ? b.attackT / b.attackDur : st.heat;
      return;
    }
    const prog = Math.min(1, b.attackT / b.attackDur);
    if (b.attackKind === 'coals') {
      for (let i = 0; i < st.coalViews.length; i++) st.coalViews[i]?.setProgress(prog);
    } else if (b.attackKind === 'slam') {
      b.telegraph?.setProgress(prog);
      st.fistViewB?.setProgress(prog);
      st.ringView?.setProgress(prog);
    } else {
      b.telegraph?.setProgress(prog);
    }
    moveBossNoop(game, b, dt);
    if (b.attackT >= b.attackDur) resolveTitanAttack(game, b, st);
    tb.heat01 = st.heat;
    return;
  }

  const h = game.activeHero();
  const dx = h.x - b.x;
  const dz = h.z - b.z;
  const d = Math.hypot(dx, dz) || 1;
  faceHero(game, b, dt, 3 + (b.phase === 3 ? T.phase3SpeedFactor : 1));
  if (b.attackCd > 0) b.attackCd -= dt;
  if (d > 6.2) {
    const sp = b.speed * (b.phase === 3 ? T.phase3SpeedFactor : 1) * (b.slowT > 0 ? b.slowFactor : 1);
    game.moveEntity(b.x, b.z, (dx / d) * sp * dt, (dz / d) * sp * dt, b.radius);
    b.x = game.moveResX;
    b.z = game.moveResZ;
  }
  moveBossNoop(game, b, dt);
  if (b.attackCd <= 0) {
    const wantsDrink = st.drinkTimer <= 0;
    if (!b.tokenHeld) {
      if (!game.requestToken(b)) {
        b.attackCd = 0.12;
        tb.heat01 = st.heat;
        return;
      }
    }
    const tide = tideOf(game);
    if (tide) st.sinceCall++;
    if (tide && st.sinceCall > SECOND_TITAN.call.every && tide.mayCallTide(game)) {
      startTideCall(game, b, st, tide);
    } else if (wantsDrink) {
      const idx = nearestLavaIndex(game, b.x, b.z);
      if (idx < 0) {
        st.drinkTimer = drinkInterval(b);
        beginAttack(game, b, st, 'slam');
      } else {
        startDrinkWalk(game, tb, st, idx);
      }
    } else {
      const kind = chooseAttack(game, b, st, d);
      beginAttack(game, b, st, kind);
    }
  }
  tb.heat01 = st.heat;
}

function updateRing(game: Game, b: BossState, st: TitanAliveState, dt: number): void {
  if (!st.ringActive) return;
  st.ringR += st.ringSpeed * dt;
  const h = game.activeHero();
  if (!st.ringHit && !h.down) {
    const d = dist(h.x, h.z, b.x, b.z);
    const inDrawnBand = d >= st.ringMin && d <= st.ringMax;
    if (inDrawnBand && Math.abs(d - st.ringR) <= st.ringWidth * 0.5 + h.radius * 0.5) {
      st.ringHit = true;
      const dx = h.x - b.x;
      const dz = h.z - b.z;
      const l = Math.hypot(dx, dz) || 1;
      damageHero(game, h, st.ringDamage, 'ringWave', {
        dirX: dx / l,
        dirZ: dz / l,
        knockback: TITAN_TUNING.slam.knockback * 0.75,
        attackerId: b.id,
      });
    }
  }
  if (st.ringR >= st.ringMax) stopRing(st);
}

function onTitanFreed(game: Game, b: BossState): void {
  const st = titanStates.get(b);
  if (!st) return;
  clearTelegraphs(b, st);
  cancelEnemyAttack(game, b);
  releaseToken(game, b);
  st.mode = 'idle';
  stopRing(st);
  st.drinkTimer = drinkInterval(b);
  clearSummoned(game, st);
  const tb = b as TitanBoss;
  tb.heat01 = 0;
  tb.door01 = 0;
  tb.drinkTarget = null;
  st.heat = 0;
  st.doorOpen = 0;
  st.empowered = 0;
  st.deniedBonusT = 0;
  if (st.unsubBurst) {
    st.unsubBurst();
    st.unsubBurst = null;
  }
  stopBossSurges(game);
  const rule = getEmberRule(game);
  if (rule?.surges) {
    for (const s of rule.surges) {
      s.state = 'idle';
      s.t = 0;
    }
  }
}

function disposeEmberTitan(game: Game): void {
  const seen = new Set<BossState>();
  const list: (BossState | null)[] = [game.boss, ...(game.enemies as BossState[])];
  for (const b of list) {
    if (!b || seen.has(b)) continue;
    seen.add(b);
    if ((b.wild as string) !== 'emberTitan') continue;
    const st = titanStates.get(b);
    if (st) {
      clearTelegraphs(b, st);
      stopRing(st);
      st.mode = 'idle';
      st.summoned.length = 0;
      if (st.unsubBurst) {
        st.unsubBurst();
        st.unsubBurst = null;
      }
    }
    stopBossSurges(game);
    if (b.telegraph) {
      b.telegraph.destroy();
      b.telegraph = null;
    }
    const tb = b as TitanBoss;
    tb.heat01 = 0;
    tb.door01 = 0;
    tb.drinkTarget = null;
  }
}

export const EMBER_TITAN: BossDef = {
  id: 'emberTitan',
  name: 'Ember Titan',
  subtitle: 'Free the heart of the forge',
  portrait: './ui/emberTitan.webp',
  steadfast: true,
  create: createTitanBossState,
  update: updateTitanBoss,
  damageFactor: titanDamageFactor,
  startPhase(game: Game, b: BossState, phase: 2 | 3): void {
    if (b.state === 'purified' || b.state === 'dead' || b.state === 'phase') return;
    if (b.phase >= phase) return;
    const ratio = b.hp / b.maxHp;
    const at = phase === 2 ? TITAN_TUNING.phase2At : TITAN_TUNING.phase3At;
    if (b.hp > 0 && ratio <= at) startTitanPhase(game, b, phase);
  },
  onFreed(game: Game, b: BossState): void {
    onTitanFreed(game, b);
  },
  dispose(game: Game): void {
    disposeEmberTitan(game);
  },
};

export const SECOND_EMBER_TITAN: BossDef = {
  ...EMBER_TITAN,
  subtitle: 'He calls the lava out of the ground',
  create(game, x, z) {
    const b = createTitanBossState(game, x, z);
    b.maxHp = b.hp = Math.round(b.maxHp * SECOND_TITAN.hpMul);
    stateOf(b)!.strength = SECOND_TITAN.damageMul;
    return b;
  },
};
