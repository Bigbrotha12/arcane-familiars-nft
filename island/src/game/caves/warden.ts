import { Vector3 } from 'three';
import type { Game } from '../sim.ts';
import type { BossState } from '../entities.ts';
import { makeAnim, setAnim } from '../entities.ts';
import { TUNING } from '../tuning.ts';
import type { BossDef } from '../stages/types.ts';
import { approachAngle, dist, mulberry32, yawFromDir } from '../util.ts';
import { cancelEnemyAttack, damageHero, releaseToken, sfx, showDamageNumber } from '../combat.ts';
import type { TelegraphView } from '../../core/contracts.ts';
import { WARDEN_TUNING } from './tuning-enemies.ts';
import { caveLitCrystalAt } from './shared.ts';
import { SECOND_WARDEN } from '../second/tuning.ts';

interface WardenState {
  plates: number;
  openT: number;
  plateInfo: { left: number; total: number };
  rng: () => number;
  rollBouncesLeft: number;
  rollLegMax: number;
  rollLegDist: number;
  rollLegHit: boolean;
  spikeTelegraphs: TelegraphView[];
  /** Second journey: the crystals he is about to put out, and the attacks since he last did. */
  snuffAt: { x: number; z: number }[];
  sinceSnuff: number;
  strength: number;
  dustT: number;
  snuffPending: boolean;
  rainPending: boolean;
}

const wardenStates = new WeakMap<BossState, WardenState>();

function wStateOf(b: BossState): WardenState {
  const s = wardenStates.get(b);
  if (!s) throw new Error('Cave Warden state missing');
  return s;
}

function tf(b: BossState): number {
  return b.phase === 3 ? WARDEN_TUNING.phase3TimeFactor : 1;
}

const MIN_ATTACK_GAP = 0.45;
const MIN_TELEGRAPH = 0.45;
const PHASE3_MIN_TELEGRAPH = 0.55;

function telegraphTime(b: BossState, base: number): number {
  const floor = b.phase === 3 ? PHASE3_MIN_TELEGRAPH : MIN_TELEGRAPH;
  return Math.max(floor, base * tf(b));
}

function attackGap(b: BossState, base: number): number {
  return Math.max(MIN_ATTACK_GAP, base * tf(b));
}

function damageMul(b: BossState): number {
  return (b.phase === 3 ? WARDEN_TUNING.phase3DamageFactor : 1) * wStateOf(b).strength;
}

function clearSpikes(st: WardenState): void {
  for (let i = 0; i < st.spikeTelegraphs.length; i++) {
    st.spikeTelegraphs[i]?.destroy();
  }
  st.spikeTelegraphs.length = 0;
}

function rollRayLen(game: Game, b: BossState, dir: number): number {
  const r = Math.max(1, game.arenaRadius - b.radius);
  const ox = b.x - game.arenaCenterX;
  const oz = b.z - game.arenaCenterZ;
  const dx = Math.sin(dir);
  const dz = Math.cos(dir);
  const bb = ox * dx + oz * dz;
  const c = ox * ox + oz * oz - r * r;
  const disc = bb * bb - c;
  if (disc <= 0) return 14;
  return Math.max(2, Math.min(26, -bb + Math.sqrt(disc)));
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
  if (b.state === 'telegraph' || b.state === 'charge') return;
  const h = game.activeHero();
  const want = yawFromDir(h.x - b.x, h.z - b.z);
  b.yaw = approachAngle(b.yaw, want, rate * dt);
}

function createCaveBossState(game: Game, x: number, z: number): BossState {
  const W = WARDEN_TUNING;
  const h = game.activeHero();
  const yaw = yawFromDir(h.x - x, h.z - z);
  const scale = TUNING.visual.enemyScale;
  const b: BossState = {
    id: game.nextId++,
    wild: 'caveWarden',
    name: 'Cave Warden',
    hp: W.hp,
    maxHp: W.hp,
    radius: W.radius * scale,
    height: W.height * scale,
    speed: W.speed,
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
    graceT: W.introTime,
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
    invulnT: W.introTime,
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
  };
  const state: WardenState = {
    plates: W.plates,
    openT: 0,
    plateInfo: { left: W.plates, total: W.plates },
    rng: mulberry32(((game.seed + b.id * 7919) ^ 0x51ed27) >>> 0),
    rollBouncesLeft: 0,
    rollLegMax: 0,
    rollLegDist: 0,
    rollLegHit: false,
    spikeTelegraphs: [],
    snuffAt: [],
    sinceSnuff: 0,
    strength: game.stageDef.second ? SECOND_WARDEN.damageMul : 1,
    dustT: 0,
    snuffPending: false,
    rainPending: false,
  };
  wardenStates.set(b, state);
  game.clearVineTelegraph();
  return b;
}

export function breakPlates(game: Game, count: number | 'all'): void {
  let b: BossState | null = null;
  if (game.boss && (game.boss.wild as string) === 'caveWarden') {
    b = game.boss;
  } else {
    for (const e of game.enemies) {
      if (e.isBoss && (e.wild as string) === 'caveWarden') {
        b = e as BossState;
        break;
      }
    }
  }
  if (!b) return;
  applyPlateBreak(game, b, count);
}

function applyPlateBreak(game: Game, b: BossState, count: number | 'all'): void {
  const st = wardenStates.get(b);
  if (!st) return;
  if (b.state === 'purified' || b.state === 'dead') return;
  if (st.plates <= 0) return;
  const W = WARDEN_TUNING;
  const remove = count === 'all' ? st.plates : Math.min(st.plates, Math.max(0, count));
  if (remove <= 0) return;
  st.plates -= remove;
  st.plateInfo.left = st.plates;
  if (st.plates > 0) {
    const py = game.world.heightAt(b.x, b.z);
    game.vfx.burst('hit', { x: b.x, y: py + 2.4, z: b.z } as never, {
      radius: 2.2,
      color: 0x9fe8ff,
      scale: 1.1,
    });
    sfx(game, 'hit', b.x, b.z, 0.8, 0.7);
    return;
  }
  st.openT = W.plateOpen;
  st.rollBouncesLeft = 0;
  st.rollLegDist = 0;
  st.rollLegHit = false;
  if (b.state === 'phase') return;
  clearSpikes(st);
  cancelEnemyAttack(game, b);
  releaseToken(game, b);
  b.state = 'stunned';
  b.stunT = W.plateStun;
  b.stateT = 0;
  b.attackKind = null;
  b.chargeDist = 0;
  b.chargeMax = 0;
  b.stunnedFromWall = false;
  b.flashSeq++;
  b.flashColor = 0x9fe8ff;
  setAnim(b.anim, 'stun', W.plateStun);
  const py = game.world.heightAt(b.x, b.z);
  game.vfx.burst('earthBurst', { x: b.x, y: py + 0.4, z: b.z } as never, {
    radius: 3.2,
    color: 0x63beff,
  });
  game.vfx.burst('critHit', { x: b.x, y: py + 2.6, z: b.z } as never, {
    radius: 2.8,
    color: 0x9fe8ff,
  });
  sfx(game, 'critHit', b.x, b.z, 0.9, 0.7);
  sfx(game, 'bossRoar', b.x, b.z, 0.55, 1.25);
  game.shake(0.35);
  showDamageNumber(game, new Vector3(b.x, py + 4.2, b.z), 'PLATES BROKEN', 'crit');
}

function startCavePhase(game: Game, b: BossState, nextPhase: 2 | 3): void {
  const W = WARDEN_TUNING;
  const st = wStateOf(b);
  clearSpikes(st);
  cancelEnemyAttack(game, b);
  releaseToken(game, b);
  st.rollBouncesLeft = 0;
  st.rollLegDist = 0;
  st.rollLegHit = false;
  b.phase = nextPhase;
  b.state = 'phase';
  b.stateT = W.transitionTime;
  b.invulnT = W.transitionTime + 0.2;
  b.phaseShockDone = false;
  b.doubleLeft = 0;
  b.stormT = 0;
  b.attackT = 0;
  b.attackDur = 0.55;
  b.attackKind = 'phaseShock';
  b.attackSeq++;
  b.telegraph = game.vfx.telegraph({ kind: 'ring', x: b.x, z: b.z, inner: 0.8, outer: W.transitionShockRadius }, true);
  b.telegraph.setProgress(0);
  setAnim(b.anim, 'windup', 0.55);
  sfx(game, 'bossPhase', b.x, b.z, 1);
  sfx(game, 'bossRoar', b.x, b.z, 1);
  game.shake(0.55);
  game.slowmoT = Math.max(game.slowmoT, W.phaseSlowmo);
  b.flashSeq++;
  b.flashColor = 0xffffff;
  game.stage?.punchZoom(0.2);
  const py = game.world.heightAt(b.x, b.z);
  game.vfx.burst('lightBurst', { x: b.x, y: py + 2.4, z: b.z } as never, {
    radius: 7,
    color: 0xbff2ff,
  });
  game.vfx.burst('windBurst', { x: b.x, y: py + 1.5, z: b.z } as never, { radius: 6 });
  game.vfx.burst('solarFlare', { x: b.x, y: py + 2.2, z: b.z } as never, { radius: 5 });
  if (nextPhase === 2) {
    st.snuffPending = true;
    st.rainPending = true;
    for (let i = 0; i < 2; i++) {
      const a = i * Math.PI + 0.7;
      const dx = Math.sin(a) * 5.5;
      const dz = Math.cos(a) * 5.5;
      game.moveEntity(b.x, b.z, dx, dz, 0.6);
      game.spawnEnemy('pingwing', game.moveResX, game.moveResZ);
    }
  }
}

function spikeOffset(i: number): number {
  const S = WARDEN_TUNING.spikes;
  return (i - (S.count - 1) / 2) * (S.spread / Math.max(1, S.count - 1));
}

function startRollTelegraph(game: Game, b: BossState, dir: number, len: number, dur: number): void {
  const W = WARDEN_TUNING;
  const st = wStateOf(b);
  if (b.telegraph) {
    b.telegraph.destroy();
    b.telegraph = null;
  }
  clearSpikes(st);
  b.attackKind = 'roll';
  b.attackDir = dir;
  b.yaw = dir;
  b.attackT = 0;
  b.attackDur = Math.max(b.phase === 3 ? PHASE3_MIN_TELEGRAPH : MIN_TELEGRAPH, dur);
  b.attackSeq++;
  b.attackDone = false;
  b.state = 'telegraph';
  b.chargeMax = len;
  st.rollLegMax = len;
  st.rollLegDist = 0;
  st.rollLegHit = false;
  b.telegraph = game.vfx.telegraph({ kind: 'line', x: b.x, z: b.z, dir, length: len, width: W.roll.width }, true);
  b.telegraph.setProgress(0);
  setAnim(b.anim, 'windup', b.attackDur);
  sfx(game, 'bossCharge', b.x, b.z, 0.85);
}

function startWardenAttack(game: Game, b: BossState, kind: string): void {
  const W = WARDEN_TUNING;
  const st = wStateOf(b);
  const h = game.activeHero();
  const yaw = yawFromDir(h.x - b.x, h.z - b.z);
  if (b.telegraph) {
    b.telegraph.destroy();
    b.telegraph = null;
  }
  clearSpikes(st);
  b.attackDir = yaw;
  b.yaw = yaw;
  b.attackT = 0;
  b.attackSeq++;
  b.attackDone = false;
  b.attackKind = kind;
  const t = tf(b);
  if (kind === 'roll') {
    const len = rollRayLen(game, b, yaw);
    st.rollBouncesLeft = W.roll.bounces[b.phase];
    startRollTelegraph(game, b, yaw, len, W.roll.telegraph * t);
  } else if (kind === 'tailSlam') {
    b.state = 'telegraph';
    b.attackDur = telegraphTime(b, W.tailSlam.telegraph);
    b.telegraph = game.vfx.telegraph({ kind: 'ring', x: b.x, z: b.z, inner: 0.8, outer: W.tailSlam.radius }, true);
    b.telegraph.setProgress(0);
    setAnim(b.anim, 'windup', b.attackDur);
    sfx(game, 'warn', b.x, b.z, 0.7);
  } else if (kind === 'spikes') {
    const S = W.spikes;
    b.state = 'telegraph';
    b.attackDur = telegraphTime(b, S.telegraph);
    for (let i = 0; i < S.count; i++) {
      const dir = yaw + spikeOffset(i);
      const view = game.vfx.telegraph({ kind: 'line', x: b.x, z: b.z, dir, length: S.length, width: S.width }, true);
      view.setProgress(0);
      st.spikeTelegraphs.push(view);
    }
    setAnim(b.anim, 'cast', b.attackDur);
    sfx(game, 'bossRoar', b.x, b.z, 0.5, 1.2);
  } else if (kind === 'snuff') {
    const S = SECOND_WARDEN.snuff;
    b.state = 'telegraph';
    b.attackDur = S.telegraph;
    st.snuffAt = litCrystals(game);
    st.sinceSnuff = 0;
    for (const at of st.snuffAt) {
      const view = game.vfx.telegraph({ kind: 'circle', x: at.x, z: at.z, radius: S.radius }, true);
      view.setProgress(0);
      st.spikeTelegraphs.push(view);
    }
    setAnim(b.anim, 'cast', b.attackDur);
    sfx(game, 'warn', b.x, b.z, 0.8, 0.7);
    sfx(game, 'bossRoar', b.x, b.z, 0.5, 0.7);
  } else {
    b.state = 'telegraph';
    b.attackDur = Math.max(b.phase === 3 ? PHASE3_MIN_TELEGRAPH : MIN_TELEGRAPH, 0.5);
    setAnim(b.anim, 'windup', b.attackDur);
  }
}

/** The lit crystals of the island he stands on. */
function litCrystals(game: Game): { x: number; z: number }[] {
  const list = (game.rule as { crystals?: readonly { x: number; z: number; islet: number; lit: number }[] } | null)
    ?.crystals;
  return (list ?? []).filter((c) => c.lit > 0 && c.islet === game.islet).map(({ x, z }) => ({ x, z }));
}

function chooseWardenAttack(game: Game, b: BossState, d: number): string {
  const st = wStateOf(b);
  if (game.stageDef.second) {
    st.sinceSnuff++;
    if (st.sinceSnuff > SECOND_WARDEN.snuff.every && litCrystals(game).length > 0) {
      b.lastAttack = 'snuff';
      b.attackCount++;
      return 'snuff';
    }
  }
  const opts: string[] = ['roll', 'tailSlam', 'spikes'];
  if (d > 11) opts.push('roll', 'roll');
  if (d < 5) opts.push('tailSlam');
  const pickIndex = Math.floor(st.rng() * opts.length) % opts.length;
  let pick = opts[pickIndex]!;
  if (pick === b.lastAttack) {
    const alt = opts[Math.floor(st.rng() * opts.length) % opts.length];
    if (alt) pick = alt;
  }
  b.lastAttack = pick;
  b.attackCount++;
  return pick;
}

function resolveWardenAttack(game: Game, b: BossState): void {
  const W = WARDEN_TUNING;
  const st = wStateOf(b);
  const kind = b.attackKind;
  if (kind === 'roll') {
    if (b.telegraph) {
      b.telegraph.destroy();
      b.telegraph = null;
    }
    b.state = 'charge';
    b.stateT = 0;
    b.chargeDist = 0;
    b.chargeHit = false;
    st.rollLegDist = 0;
    st.rollLegHit = false;
    setAnim(b.anim, 'charge', 1);
    sfx(game, 'bossCharge', b.x, b.z, 1);
    return;
  }
  if (kind === 'tailSlam') {
    if (b.telegraph) {
      b.telegraph.destroy();
      b.telegraph = null;
    }
    const S = W.tailSlam;
    const h = game.activeHero();
    if (!h.down && dist(h.x, h.z, b.x, b.z) <= S.radius + h.radius * 0.5) {
      const dx = h.x - b.x;
      const dz = h.z - b.z;
      const l = Math.hypot(dx, dz) || 1;
      damageHero(game, h, S.damage * damageMul(b), 'tailSlam', {
        dirX: dx / l,
        dirZ: dz / l,
        knockback: S.knockback,
        attackerId: b.id,
      });
    }
    const py = game.world.heightAt(b.x, b.z);
    game.vfx.burst('earthBurst', { x: b.x, y: py + 0.3, z: b.z } as never, { radius: S.radius });
    game.vfx.burst('dust', { x: b.x, y: py + 0.2, z: b.z } as never, { radius: S.radius });
    sfx(game, 'earthSlam', b.x, b.z, 1);
    game.shake(0.5);
    game.rule?.onHeavySlam?.(game, b.x, b.z, false);
    b.state = 'recovery';
    b.stateT = S.recovery * tf(b) * (b.phase === 3 ? W.recoveryPhase3 : 1);
    b.attackKind = null;
    b.anim.name = null;
    b.anim.seq++;
    return;
  }
  if (kind === 'snuff') {
    clearSpikes(st);
    const S = SECOND_WARDEN.snuff;
    const h = game.activeHero();
    for (const at of st.snuffAt) {
      (game.rule as { snuffAt?: (game: Game, x: number, z: number) => void } | null)?.snuffAt?.(game, at.x, at.z);
    }
    if (st.snuffAt.length > 0) {
      (game.rule as { rain?: (count: number, seconds: number) => void } | null)?.rain?.(S.rocks, S.rockTime);
    }
    const near = st.snuffAt.find((at) => dist(h.x, h.z, at.x, at.z) <= S.radius + h.radius * 0.5);
    if (near && !h.down) {
      const dx = h.x - near.x;
      const dz = h.z - near.z;
      const l = Math.hypot(dx, dz) || 1;
      damageHero(game, h, S.damage * damageMul(b), 'snuff', {
        dirX: dx / l,
        dirZ: dz / l,
        knockback: S.knockback,
        attackerId: b.id,
      });
    }
    sfx(game, 'lightsOut', b.x, b.z, 1);
    game.shake(0.3);
    b.state = 'recovery';
    b.stateT = S.recovery * tf(b);
    b.attackKind = null;
    b.anim.name = null;
    b.anim.seq++;
    return;
  }
  if (kind === 'spikes') {
    clearSpikes(st);
    const S = W.spikes;
    const h = game.activeHero();
    const rx = h.x - b.x;
    const rz = h.z - b.z;
    let hit = false;
    const py = game.world.heightAt(b.x, b.z);
    for (let i = 0; i < S.count; i++) {
      const dir = b.attackDir + spikeOffset(i);
      const dx = Math.sin(dir);
      const dz = Math.cos(dir);
      const along = rx * dx + rz * dz;
      const lateral = Math.abs(rx * dz - rz * dx);
      if (
        !h.down &&
        !hit &&
        along > -0.2 &&
        along <= S.length + h.radius * 0.5 &&
        lateral <= S.width * 0.5 + h.radius * 0.5
      ) {
        hit = true;
      }
      for (let k = 1; k <= 2; k++) {
        const t = (k / 2.6) * S.length;
        game.vfx.burst('earthBurst', { x: b.x + dx * t, y: py + 0.25, z: b.z + dz * t } as never, {
          radius: S.width * 0.6,
          color: 0x63beff,
        });
      }
    }
    if (hit) {
      const l = Math.hypot(rx, rz) || 1;
      damageHero(game, h, S.damage * damageMul(b), 'spikes', {
        dirX: rx / l,
        dirZ: rz / l,
        knockback: S.knockback,
        attackerId: b.id,
      });
    }
    sfx(game, 'earthSlam', b.x, b.z, 0.9);
    game.shake(0.35);
    b.state = 'recovery';
    b.stateT = S.recovery * tf(b) * (b.phase === 3 ? W.recoveryPhase3 : 1);
    b.attackKind = null;
    b.anim.name = null;
    b.anim.seq++;
  }
}

function endWardenRoll(game: Game, b: BossState): void {
  void game;
  const W = WARDEN_TUNING;
  const st = wStateOf(b);
  st.rollBouncesLeft = 0;
  st.rollLegDist = 0;
  st.rollLegHit = false;
  b.chargeDist = 0;
  b.chargeMax = 0;
  b.state = 'recovery';
  b.stateT = W.roll.recovery * tf(b) * (b.phase === 3 ? W.recoveryPhase3 : 1);
  b.attackKind = null;
  if (b.anim.name) {
    b.anim.name = null;
    b.anim.seq++;
  }
}

function wardenRollBounce(game: Game, b: BossState): void {
  const st = wStateOf(b);
  if (st.rollBouncesLeft > 0) {
    st.rollBouncesLeft--;
    const cx = b.x - game.arenaCenterX;
    const cz = b.z - game.arenaCenterZ;
    const cd = Math.hypot(cx, cz);
    let nx = Math.sin(b.attackDir);
    let nz = Math.cos(b.attackDir);
    if (cd > 0.2) {
      const ux = cx / cd;
      const uz = cz / cd;
      const dot = nx * ux + nz * uz;
      nx -= 2 * dot * ux;
      nz -= 2 * dot * uz;
    } else {
      nx = -nx;
      nz = -nz;
    }
    const newDir = yawFromDir(nx, nz);
    const len = rollRayLen(game, b, newDir);
    startRollTelegraph(game, b, newDir, len, WARDEN_TUNING.roll.legTelegraph);
    return;
  }
  endWardenRoll(game, b);
}

function updateWardenRoll(game: Game, b: BossState, dt: number): void {
  const W = WARDEN_TUNING;
  const st = wStateOf(b);
  const speed = W.roll.speed * (b.phase === 3 ? W.phase3SpeedFactor : 1);
  const step = speed * dt;
  const dirX = Math.sin(b.attackDir);
  const dirZ = Math.cos(b.attackDir);
  const nx = b.x + dirX * step;
  const nz = b.z + dirZ * step;
  if (caveLitCrystalAt(game, nx, nz, W.radius * 0.6)) {
    const py = game.world.heightAt(nx, nz);
    game.vfx.burst('lightBurst', { x: nx, y: py + 1.0, z: nz } as never, {
      radius: 2.4,
      color: 0xbff2ff,
    });
    sfx(game, 'crystalChime', nx, nz, 0.9, 1.3);
    applyPlateBreak(game, b, 'all');
    if (b.state !== 'stunned') endWardenRoll(game, b);
    return;
  }
  const ok = game.world.isWalkable(nx, nz) && game.withinArena(nx, nz, b.radius);
  if (!ok) {
    wardenRollBounce(game, b);
    return;
  }
  const ox = b.x;
  const oz = b.z;
  game.moveEntity(b.x, b.z, dirX * step, dirZ * step, b.radius);
  b.x = game.moveResX;
  b.z = game.moveResZ;
  const moved = Math.hypot(b.x - ox, b.z - oz);
  st.rollLegDist += moved;
  b.chargeDist += moved;
  st.dustT -= dt;
  if (moved > 0.02 && st.dustT <= 0) {
    st.dustT = 0.1;
    game.vfx.burst('dust', { x: b.x, y: game.world.heightAt(b.x, b.z) + 0.25, z: b.z } as never, {
      scale: 0.7,
      color: 0x8e86b5,
    });
  }
  const h = game.activeHero();
  if (!st.rollLegHit && !h.down && dist(h.x, h.z, b.x, b.z) <= W.roll.width * 0.5 + h.radius * 0.5) {
    st.rollLegHit = true;
    damageHero(game, h, W.roll.damage * damageMul(b), 'roll', {
      dirX,
      dirZ,
      knockback: W.roll.knockback,
      attackerId: b.id,
    });
  }
  if (moved < step * 0.35 || st.rollLegDist >= st.rollLegMax - 0.04) {
    wardenRollBounce(game, b);
  }
}

function updateCaveBoss(game: Game, b: BossState, dt: number): void {
  const W = WARDEN_TUNING;
  const st = wardenStates.get(b);
  if (!st) return;
  if (st.snuffPending || st.rainPending) {
    const rule = game.rule as { snuffAll?: () => void; rain?: (count: number, seconds: number) => void } | null;
    if (st.snuffPending) {
      st.snuffPending = false;
      rule?.snuffAll?.();
    }
    if (st.rainPending) {
      st.rainPending = false;
      rule?.rain?.(8, 6);
    }
  }
  if (b.state === 'purified' || b.state === 'dead') {
    if (st.spikeTelegraphs.length > 0) clearSpikes(st);
    return;
  }
  if (b.invulnT > 0) b.invulnT = Math.max(0, b.invulnT - dt);
  if (b.state !== 'telegraph' || (b.attackKind !== 'spikes' && b.attackKind !== 'snuff')) {
    if (st.spikeTelegraphs.length > 0) clearSpikes(st);
  }
  if (st.openT > 0) {
    st.openT -= dt;
    if (st.openT <= 0) {
      st.openT = 0;
      if (st.plates <= 0) {
        st.plates = W.plates;
        st.plateInfo.left = st.plates;
        b.flashSeq++;
        b.flashColor = 0x9fe8ff;
        const py = game.world.heightAt(b.x, b.z);
        game.vfx.burst('crystalLight', { x: b.x, y: py + 2.4, z: b.z } as never, {
          radius: 4,
          color: 0x63beff,
        });
        sfx(game, 'crystalChime', b.x, b.z, 0.6, 0.8);
      }
    }
  }
  if (b.hp > 0 && b.state !== 'phase' && b.state !== 'spawn') {
    const ratio = b.hp / b.maxHp;
    if (b.phase === 1 && ratio <= W.phase2At) {
      startCavePhase(game, b, 2);
    } else if (b.phase === 2 && ratio <= W.phase3At) {
      startCavePhase(game, b, 3);
    }
  }

  if (b.state === 'spawn') {
    if (b.graceT <= 0) {
      b.state = 'idle';
      b.anim.name = null;
      b.anim.seq++;
    }
    faceHero(game, b, dt, 2.5);
    moveBossNoop(game, b, dt);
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
        if (!h.down && dist(h.x, h.z, b.x, b.z) <= W.transitionShockRadius + h.radius * 0.5) {
          const dx = h.x - b.x;
          const dz = h.z - b.z;
          const l = Math.hypot(dx, dz) || 1;
          damageHero(game, h, W.transitionShockDamage, 'shockwave', {
            dirX: dx / l,
            dirZ: dz / l,
            knockback: 4,
            attackerId: b.id,
          });
        }
        const py = game.world.heightAt(b.x, b.z);
        game.vfx.burst('earthBurst', { x: b.x, y: py + 0.4, z: b.z } as never, {
          radius: W.transitionShockRadius,
        });
        sfx(game, 'earthSlam', b.x, b.z, 0.8);
        game.shake(0.45);
      }
    }
    moveBossNoop(game, b, dt);
    if (b.stateT <= 0) {
      b.state = 'idle';
      b.attackKind = null;
      b.attackCd = attackGap(b, W.attackCooldown[b.phase]);
      if (b.anim.name) {
        b.anim.name = null;
        b.anim.seq++;
      }
    }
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
      b.attackCd = MIN_ATTACK_GAP;
      if (b.anim.name) {
        b.anim.name = null;
        b.anim.seq++;
      }
    }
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
      b.attackCd = attackGap(b, W.attackCooldown[b.phase] * (0.85 + st.rng() * 0.3));
    }
    return;
  }

  if (b.state === 'charge') {
    updateWardenRoll(game, b, dt);
    return;
  }

  if (b.state === 'telegraph') {
    b.attackT += dt;
    const prog = Math.min(1, b.attackT / b.attackDur);
    if (b.attackKind === 'spikes' || b.attackKind === 'snuff') {
      for (let i = 0; i < st.spikeTelegraphs.length; i++) {
        st.spikeTelegraphs[i]?.setProgress(prog);
      }
    } else {
      b.telegraph?.setProgress(prog);
    }
    moveBossNoop(game, b, dt);
    if (b.attackT >= b.attackDur) resolveWardenAttack(game, b);
    return;
  }

  const h = game.activeHero();
  const dx = h.x - b.x;
  const dz = h.z - b.z;
  const d = Math.hypot(dx, dz) || 1;
  faceHero(game, b, dt, 3 + (b.phase === 3 ? W.phase3SpeedFactor : 1));
  if (b.attackCd > 0) b.attackCd -= dt;
  if (d > 7) {
    const sp = b.speed * (b.phase === 3 ? W.phase3SpeedFactor : 1) * (b.slowT > 0 ? b.slowFactor : 1);
    game.moveEntity(b.x, b.z, (dx / d) * sp * dt, (dz / d) * sp * dt, b.radius);
    b.x = game.moveResX;
    b.z = game.moveResZ;
  }
  moveBossNoop(game, b, dt);
  if (b.attackCd <= 0) {
    if (!b.tokenHeld) {
      if (!game.requestToken(b)) {
        b.attackCd = 0.12;
        return;
      }
    }
    const kind = chooseWardenAttack(game, b, d);
    startWardenAttack(game, b, kind);
  }
}

function wardenDamageFactor(_game: Game, b: BossState): number {
  const st = wardenStates.get(b);
  if (!st) return 1;
  return st.plates > 0 ? WARDEN_TUNING.plateFactor : 1;
}

function wardenPlates(b: BossState): { left: number; total: number } {
  const st = wardenStates.get(b);
  if (!st) return { left: 0, total: WARDEN_TUNING.plates };
  st.plateInfo.left = st.plates;
  st.plateInfo.total = WARDEN_TUNING.plates;
  return st.plateInfo;
}

/** A combo while he gathers the dark: the crystals stay lit and he loses his balance. */
function breakSnuff(game: Game, b: BossState): void {
  const { brokenStun } = SECOND_WARDEN.snuff;
  clearSpikes(wStateOf(b));
  cancelEnemyAttack(game, b);
  releaseToken(game, b);
  b.state = 'stunned';
  b.stunT = brokenStun;
  b.stunnedFromWall = false;
  b.attackKind = null;
  setAnim(b.anim, 'stun', brokenStun);
  const py = game.world.heightAt(b.x, b.z);
  game.vfx.burst('lightBurst', { x: b.x, y: py + 2.4, z: b.z } as never, { radius: 4, color: 0xbff2ff });
  showDamageNumber(game, new Vector3(b.x, py + 4.2, b.z), 'LIGHTS STAY ON', 'crit');
  sfx(game, 'crystalChime', b.x, b.z, 0.9, 1.2);
}

export function startWardenPhase(game: Game, b: BossState, phase: 2 | 3): void {
  if ((b.wild as string) !== 'caveWarden') return;
  startCavePhase(game, b, phase);
}

function disposeCaveWarden(game: Game): void {
  const seen = new Set<BossState>();
  const list: (BossState | null)[] = [game.boss, ...(game.enemies as BossState[])];
  for (const b of list) {
    if (!b || seen.has(b)) continue;
    seen.add(b);
    if ((b.wild as string) !== 'caveWarden') continue;
    const st = wardenStates.get(b);
    if (st) {
      clearSpikes(st);
      st.snuffPending = false;
      st.rainPending = false;
    }
    if (b.telegraph) {
      b.telegraph.destroy();
      b.telegraph = null;
    }
    for (const r of b.roots) {
      if (r.telegraph) {
        r.telegraph.destroy();
        r.telegraph = null;
      }
    }
    b.roots.length = 0;
  }
}

export const CAVE_WARDEN: BossDef = {
  id: 'caveWarden',
  name: 'Cave Warden',
  subtitle: 'Free the guardian of the deep',
  portrait: './ui/caveWarden.webp',
  create: createCaveBossState,
  update: updateCaveBoss,
  damageFactor: wardenDamageFactor,
  plates: wardenPlates,
  startPhase(game: Game, b: BossState, phase: 2 | 3): void {
    if (b.state === 'purified' || b.state === 'dead' || b.state === 'phase') return;
    if (b.phase >= phase) return;
    const ratio = b.hp / b.maxHp;
    const at = phase === 2 ? WARDEN_TUNING.phase2At : WARDEN_TUNING.phase3At;
    if (b.hp > 0 && ratio <= at) startCavePhase(game, b, phase);
  },
  onReaction(game: Game, b: BossState): void {
    const snuffing = b.state === 'telegraph' && b.attackKind === 'snuff';
    applyPlateBreak(game, b, 1);
    if (snuffing && b.state === 'telegraph') breakSnuff(game, b);
  },
  onFreed(game: Game, b: BossState): void {
    const st = wStateOf(b);
    clearSpikes(st);
    cancelEnemyAttack(game, b);
    st.snuffPending = false;
    st.rainPending = false;
  },
  dispose(game: Game): void {
    disposeCaveWarden(game);
  },
};

export const SECOND_CAVE_WARDEN: BossDef = {
  ...CAVE_WARDEN,
  subtitle: 'He puts the lights out again',
  create(game, x, z) {
    const b = createCaveBossState(game, x, z);
    b.maxHp = b.hp = Math.round(b.maxHp * SECOND_WARDEN.hpMul);
    return b;
  },
};
