import type { Game } from '../sim.ts';
import type { EnemyState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import { TUNING } from '../tuning.ts';
import type { WildBehaviour } from '../stages/types.ts';
import { clamp, dist, yawFromDir } from '../util.ts';
import { damageHero, releaseToken, sfx } from '../combat.ts';
import { ENEMY_COLORS, beginEnemyRecovery, registerWild, startEnemyTelegraph } from '../enemies.ts';
import { registerAlly } from '../assist.ts';
import { CAVE_ALLY_BEHAVIOURS } from './allies.ts';
import { caveLitCrystalAt } from './shared.ts';
import { frostAimPoint } from '../frost/kits.ts';

const PING_HOVER = 0.45;
const BURROW = { sinkFactor: 1.15, sinkTime: 0.14 };

export interface PingwingRingSlot {
  x: number;
  z: number;
  r: number;
  delay: number;
  touched: boolean;
  alive: boolean;
}

interface CaveEnemyState {
  kind: 'driftshell' | 'geodig' | 'pingwing' | null;
  bouncesLeft: number;
  legMax: number;
  legDist: number;
  legHit: boolean;
  burrowing: boolean;
  burrowT: number;
  eruptsLeft: number;
  rings: [PingwingRingSlot, PingwingRingSlot];
  ringCount: number;
  attackToggle: boolean;
  dustT: number;
}

const enemyStates = new WeakMap<EnemyState, CaveEnemyState>();

function stateOf(e: EnemyState): CaveEnemyState {
  let s = enemyStates.get(e);
  if (!s) {
    s = {
      kind: null,
      bouncesLeft: 0,
      legMax: 0,
      legDist: 0,
      legHit: false,
      burrowing: false,
      burrowT: 0,
      eruptsLeft: 0,
      rings: [
        { x: 0, z: 0, r: 0, delay: 0, touched: false, alive: false },
        { x: 0, z: 0, r: 0, delay: 0, touched: false, alive: false },
      ],
      ringCount: 0,
      attackToggle: false,
      dustT: 0,
    };
    enemyStates.set(e, s);
  }
  return s;
}

function cooldownJitter(e: EnemyState): number {
  const t = (e.id * 0.6180339887) % 1;
  return 0.9 + t * 0.2;
}

export function isCaveWild(e: EnemyState): boolean {
  const w = e.wild as string;
  return w === 'driftshell' || w === 'geodig' || w === 'pingwing';
}

export function isCaveBoss(e: EnemyState): boolean {
  return (e.wild as string) === 'caveWarden';
}

export function isCaveEnemy(e: EnemyState): boolean {
  return isCaveWild(e) || isCaveBoss(e);
}

export function isBurrowed(e: EnemyState): boolean {
  const s = enemyStates.get(e);
  return !!(s && s.kind === 'geodig' && s.burrowing);
}

export function driftshellBouncesLeft(e: EnemyState): number {
  const s = enemyStates.get(e);
  return s && s.kind === 'driftshell' ? s.bouncesLeft : 0;
}

/** True while a wild Geodig is fully below ground, so only its mound is drawn. */
export function enemyUnderground(e: EnemyState): boolean {
  const s = enemyStates.get(e);
  return !!s && s.kind === 'geodig' && s.burrowing && e.state === 'charge' && s.burrowT >= BURROW.sinkTime;
}

export function geodigEruptsLeft(e: EnemyState): number {
  const s = enemyStates.get(e);
  return s && s.kind === 'geodig' ? s.eruptsLeft : 0;
}

export function pingwingRings(e: EnemyState): readonly PingwingRingSlot[] | null {
  if (e.state !== 'charge' || e.attackKind !== 'ring') return null;
  const s = enemyStates.get(e);
  if (!s || s.kind !== 'pingwing' || s.ringCount <= 0) return null;
  return s.rings;
}

function rayLengthToEdge(game: Game, x: number, z: number, dir: number, radius: number): number {
  const r = Math.max(1, game.arenaRadius - radius);
  const ox = x - game.arenaCenterX;
  const oz = z - game.arenaCenterZ;
  const dx = Math.sin(dir);
  const dz = Math.cos(dir);
  const b = ox * dx + oz * dz;
  const c = ox * ox + oz * oz - r * r;
  const disc = b * b - c;
  if (disc <= 0) return 8;
  const t = -b + Math.sqrt(disc);
  return Math.max(1.5, Math.min(24, t));
}

function updateDriftshellIdle(game: Game, e: EnemyState, dt: number): void {
  const D = TUNING.enemies.driftshell;
  const h = frostAimPoint(game, e);
  const tx = h.x;
  const tz = h.z;
  const dx = tx - e.x;
  const dz = tz - e.z;
  const d = Math.hypot(dx, dz) || 1;
  const speed = e.speed * (e.slowT > 0 ? e.slowFactor : 1);
  faceH(speed, e, tx, tz, dt);
  e.y = 0;
  if (e.attackCd <= 0 && d <= 14 && game.requestToken(e)) {
    const st = stateOf(e);
    st.kind = 'driftshell';
    st.bouncesLeft = e.elite ? 4 : D.spinBounces;
    const yaw = yawFromDir(dx, dz);
    const len = rayLengthToEdge(game, e.x, e.z, yaw, e.radius);
    e.chargeMax = len;
    startEnemyTelegraph(
      game,
      e,
      'spin',
      D.spinTelegraph,
      { kind: 'line', x: e.x, z: e.z, dir: yaw, length: len, width: D.spinWidth },
      yaw,
      D.spinTelegraph,
      'windup'
    );
    return;
  }
  if (d > 3.2) {
    moveEnemySimple(game, e, (dx / d) * speed * dt, (dz / d) * speed * dt);
  } else {
    const side = e.id % 2 === 0 ? 1 : -1;
    moveEnemySimple(game, e, (-dz / d) * side * speed * 0.45 * dt, (dx / d) * side * speed * 0.45 * dt);
  }
}

function faceH(_speed: number, e: EnemyState, tx: number, tz: number, dt: number): void {
  const want = yawFromDir(tx - e.x, tz - e.z);
  let d = want - e.yaw;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  const maxStep = 7 * dt;
  e.yaw = Math.abs(d) <= maxStep ? want : wrap(e.yaw + Math.sign(d) * maxStep);
}

function wrap(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function moveEnemySimple(game: Game, e: EnemyState, dx: number, dz: number): void {
  if (Math.abs(dx) < 1e-6 && Math.abs(dz) < 1e-6) return;
  game.moveEntity(e.x, e.z, dx, dz, e.radius);
  e.x = game.moveResX;
  e.z = game.moveResZ;
}

function resolveDriftshellAttack(game: Game, e: EnemyState): void {
  if (e.attackKind !== 'spin') return;
  if (e.telegraph) {
    e.telegraph.destroy();
    e.telegraph = null;
  }
  const st = stateOf(e);
  st.kind = 'driftshell';
  st.legMax = Math.max(1.5, e.chargeMax);
  st.legDist = 0;
  st.legHit = false;
  e.state = 'charge';
  e.stateT = 0;
  e.chargeDist = 0;
  e.chargeHit = false;
  setAnim(e.anim, 'charge', 1);
  sfx(game, 'waterCast', e.x, e.z, 0.45, 1.1);
}

function driftshellBounce(game: Game, e: EnemyState, hitCrystal: boolean): void {
  const D = TUNING.enemies.driftshell;
  const st = stateOf(e);
  if (st.bouncesLeft > 0) {
    st.bouncesLeft--;
    let nx = Math.sin(e.attackDir);
    let nz = Math.cos(e.attackDir);
    if (hitCrystal) {
      nx = -nx;
      nz = -nz;
    } else {
      const cx = e.x - game.arenaCenterX;
      const cz = e.z - game.arenaCenterZ;
      const cd = Math.hypot(cx, cz);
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
    }
    const newDir = yawFromDir(nx, nz);
    const len = rayLengthToEdge(game, e.x, e.z, newDir, e.radius);
    e.chargeMax = len;
    startEnemyTelegraph(
      game,
      e,
      'spin',
      0.45,
      { kind: 'line', x: e.x, z: e.z, dir: newDir, length: len, width: D.spinWidth },
      newDir,
      0.45,
      'windup'
    );
    sfx(game, 'warn', e.x, e.z, 0.25, 0.9);
    return;
  }
  finishDriftshellDizzy(game, e);
}

function finishDriftshellDizzy(game: Game, e: EnemyState): void {
  const D = TUNING.enemies.driftshell;
  e.state = 'stunned';
  e.stunT = D.dizzyTime;
  e.stateT = 0;
  e.attackKind = null;
  e.chargeDist = 0;
  e.chargeMax = 0;
  e.chargeHit = false;
  e.vx = 0;
  e.vz = 0;
  e.y = 0;
  e.attackCd = D.attackCooldown;
  releaseToken(game, e);
  setAnim(e.anim, 'stun', D.dizzyTime);
  sfx(game, 'critHit', e.x, e.z, 0.45, 0.8);
  game.shake(0.18);
}

function updateDriftshellCharge(game: Game, e: EnemyState, dt: number): void {
  if (e.attackKind !== 'spin') {
    beginEnemyRecovery(e, 0.4);
    return;
  }
  const D = TUNING.enemies.driftshell;
  const st = stateOf(e);
  const speed = D.spinSpeed * (e.slowT > 0 ? Math.max(0.75, e.slowFactor) : 1);
  const step = speed * dt;
  const dirX = Math.sin(e.attackDir);
  const dirZ = Math.cos(e.attackDir);
  const nx = e.x + dirX * step;
  const nz = e.z + dirZ * step;
  const hitCrystal = caveLitCrystalAt(game, nx, nz, e.radius + 0.45);
  const blocked = !game.world.isWalkable(nx, nz) || !game.withinArena(nx, nz, e.radius);
  if (hitCrystal || blocked) {
    driftshellBounce(game, e, hitCrystal && !blocked);
    return;
  }
  game.moveEntity(e.x, e.z, dirX * step, dirZ * step, e.radius);
  const ox = e.x;
  const oz = e.z;
  e.x = game.moveResX;
  e.z = game.moveResZ;
  const moved = Math.hypot(e.x - ox, e.z - oz);
  st.legDist += moved;
  e.chargeDist += moved;
  e.y = 0;
  st.dustT -= dt;
  if (st.dustT <= 0 && moved > 0.02) {
    st.dustT = 0.12;
    game.vfx.burst('waterBurst', { x: e.x, y: game.world.heightAt(e.x, e.z) + 0.25, z: e.z } as never, {
      scale: 0.5,
      color: ENEMY_COLORS.driftshell,
    });
  }
  const h = game.activeHero();
  if (!st.legHit && !h.down && dist(h.x, h.z, e.x, e.z) <= D.spinWidth * 0.5 + h.radius * 0.5) {
    st.legHit = true;
    const dx = h.x - e.x;
    const dz = h.z - e.z;
    const l = Math.hypot(dx, dz) || 1;
    damageHero(game, h, D.spinDamage, 'spin', {
      dirX: dx / l,
      dirZ: dz / l,
      knockback: 3.0,
      attackerId: e.id,
    });
  }
  if (moved < step * 0.35 || st.legDist >= st.legMax - 0.02) {
    driftshellBounce(game, e, false);
  }
}

function startGeodigBurrow(game: Game, e: EnemyState): void {
  const G = TUNING.enemies.geodig;
  if (e.telegraph) {
    e.telegraph.destroy();
    e.telegraph = null;
  }
  const st = stateOf(e);
  st.kind = 'geodig';
  st.burrowing = true;
  st.burrowT = 0;
  st.eruptsLeft = e.elite ? 2 : 1;
  e.state = 'charge';
  e.stateT = 0;
  e.attackKind = 'burrow';
  e.attackSeq++;
  e.attackT = 0;
  e.attackDur = G.burrowTime;
  e.chargeDist = 0;
  e.chargeMax = 0;
  e.chargeHit = false;
  e.graceT = 1;
  e.wavering = false;
  e.tameProgress = 0;
  e.y = 0;
  setAnim(e.anim, 'leap', G.burrowTime);
  const py = game.world.heightAt(e.x, e.z);
  game.vfx.burst('dust', { x: e.x, y: py + 0.2, z: e.z } as never, { radius: Math.max(1, e.radius * 1.8) });
  sfx(game, 'earthSlam', e.x, e.z, 0.35, 1.35);
}

function startGeodigEruptTelegraph(game: Game, e: EnemyState): void {
  const G = TUNING.enemies.geodig;
  const st = stateOf(e);
  st.burrowing = false;
  e.graceT = 0;
  const tgt = targetPosSafe(game, e);
  e.attackDir = yawFromDir(tgt.x - e.x, tgt.z - e.z);
  e.attackX = e.x;
  e.attackZ = e.z;
  e.y = 0;
  startEnemyTelegraph(
    game,
    e,
    'erupt',
    G.eruptTelegraph,
    { kind: 'circle', x: e.x, z: e.z, radius: G.eruptRadius },
    e.attackDir,
    G.eruptTelegraph,
    'windup'
  );
  sfx(game, 'warn', e.x, e.z, 0.3, 0.9);
}

function targetPosSafe(game: Game, e: EnemyState): { x: number; z: number } {
  if (e.heroTauntT > 0 || e.aiT <= 0 || game.assists.length === 0) {
    const h = frostAimPoint(game, e);
    return { x: h.x, z: h.z };
  }
  let best = game.assists[0]!;
  let bestD = dist(e.x, e.z, best.x, best.z);
  for (const a of game.assists) {
    const d = dist(e.x, e.z, a.x, a.z);
    if (d < bestD) {
      bestD = d;
      best = a;
    }
  }
  return { x: best.x, z: best.z };
}

function updateGeodigCharge(game: Game, e: EnemyState, dt: number): void {
  const G = TUNING.enemies.geodig;
  const st = stateOf(e);
  if (st.kind !== 'geodig' || !st.burrowing) {
    beginEnemyRecovery(e, 0.4);
    return;
  }
  e.graceT = 1;
  st.burrowT += dt;
  let tx: number;
  let tz: number;
  const activeHero = frostAimPoint(game, e);
  if (e.heroTauntT > 0 || e.aiT <= 0 || game.assists.length === 0) {
    tx = activeHero.x;
    tz = activeHero.z;
  } else {
    let best = game.assists[0]!;
    let bestD = dist(e.x, e.z, best.x, best.z);
    for (const a of game.assists) {
      const da = dist(e.x, e.z, a.x, a.z);
      if (da < bestD) {
        bestD = da;
        best = a;
      }
    }
    tx = best.x;
    tz = best.z;
  }
  const dx = tx - e.x;
  const dz = tz - e.z;
  const d = Math.hypot(dx, dz) || 1;
  faceH(e.speed, e, tx, tz, dt);
  e.y = -e.height * BURROW.sinkFactor * clamp(st.burrowT / BURROW.sinkTime, 0, 1);
  const speed = e.speed * 0.55 * (e.slowT > 0 ? Math.max(0.75, e.slowFactor) : 1);
  if (d > 0.4) moveEnemySimple(game, e, (dx / d) * speed * dt, (dz / d) * speed * dt);
  if (st.burrowT >= G.burrowTime || d <= 0.6) {
    startGeodigEruptTelegraph(game, e);
  }
}

function updateGeodigIdle(game: Game, e: EnemyState, dt: number): void {
  const h = frostAimPoint(game, e);
  const dx = h.x - e.x;
  const dz = h.z - e.z;
  const d = Math.hypot(dx, dz) || 1;
  const speed = e.speed * (e.slowT > 0 ? e.slowFactor : 1);
  faceH(speed, e, h.x, h.z, dt);
  e.y = 0;
  if (e.attackCd <= 0 && d <= 13 && game.requestToken(e)) {
    startGeodigBurrow(game, e);
    return;
  }
  if (d > 2.4) moveEnemySimple(game, e, (dx / d) * speed * dt, (dz / d) * speed * dt);
}

function resolveGeodigAttack(game: Game, e: EnemyState): void {
  const G = TUNING.enemies.geodig;
  if (e.attackKind !== 'erupt') return;
  if (e.telegraph) {
    e.telegraph.destroy();
    e.telegraph = null;
  }
  const st = stateOf(e);
  const ex = e.attackX;
  const ez = e.attackZ;
  e.x = ex;
  e.z = ez;
  e.y = 0;
  const py = game.world.heightAt(ex, ez);
  game.vfx.burst('earthBurst', { x: ex, y: py + 0.25, z: ez } as never, {
    radius: G.eruptRadius,
    color: ENEMY_COLORS.geodig,
  });
  game.vfx.burst('lightBurst', { x: ex, y: py + 0.5, z: ez } as never, {
    radius: G.eruptRadius * 0.7,
    color: ENEMY_COLORS.geodig,
  });
  game.vfx.burst('dust', { x: ex, y: py + 0.2, z: ez } as never, { radius: G.eruptRadius });
  sfx(game, 'earthSlam', ex, ez, 0.8, 1.05);
  game.shake(0.28);
  const h = game.activeHero();
  if (!h.down && dist(h.x, h.z, ex, ez) <= G.eruptRadius + h.radius * 0.5) {
    const dx = h.x - ex;
    const dz = h.z - ez;
    const l = Math.hypot(dx, dz) || 1;
    damageHero(game, h, G.eruptDamage, 'erupt', {
      dirX: dx / l,
      dirZ: dz / l,
      knockback: 2.2,
      attackerId: e.id,
    });
  }
  const baseYaw = e.attackDir;
  for (let i = 0; i < G.shardCount; i++) {
    const ang = baseYaw + (i / G.shardCount) * Math.PI * 2;
    const dx = Math.sin(ang);
    const dz = Math.cos(ang);
    game.spawnProjectile({
      kind: 'enemyDart',
      element: 'light',
      owner: 'enemy',
      source: 'geodigShard',
      x: ex + dx * (e.radius + 0.3),
      y: py + 0.8,
      z: ez + dz * (e.radius + 0.3),
      dirX: dx,
      dirZ: dz,
      speed: G.shardSpeed,
      radius: 0.3,
      damage: G.shardDamage,
      maxT: 3.8,
      homing: 0,
      ownerId: e.id,
    });
  }
  if (st.eruptsLeft > 1) {
    st.eruptsLeft--;
    startGeodigEruptTelegraph(game, e);
    return;
  }
  st.eruptsLeft = 0;
  e.attackKind = null;
  e.attackCd = G.attackCooldown * cooldownJitter(e);
  beginEnemyRecovery(e, 0.5);
}

function resolvePingwingAttack(game: Game, e: EnemyState): void {
  const G = TUNING.enemies.pingwing;
  if (e.telegraph) {
    e.telegraph.destroy();
    e.telegraph = null;
  }
  const st = stateOf(e);
  if (e.attackKind === 'ring') {
    e.state = 'charge';
    e.stateT = 0;
    e.attackKind = 'ring';
    e.chargeDist = 0;
    e.chargeMax = G.ringRadius;
    e.chargeHit = false;
    const n = e.elite ? 2 : 1;
    st.kind = 'pingwing';
    st.ringCount = n;
    for (let i = 0; i < 2; i++) {
      const s = st.rings[i]!;
      s.x = e.x;
      s.z = e.z;
      s.r = 0;
      s.delay = i === 0 ? 0 : 0.5;
      s.touched = false;
      s.alive = i < n;
    }
    setAnim(e.anim, 'cast', 0.6);
    sfx(game, 'windCast', e.x, e.z, 0.6, 1.25);
    return;
  }
  if (e.attackKind === 'swoop') {
    e.state = 'charge';
    e.stateT = 0;
    e.attackKind = 'swoop';
    e.chargeDist = 0;
    e.chargeMax = G.swoopLength;
    e.chargeHit = false;
    st.kind = 'pingwing';
    setAnim(e.anim, 'charge', 1);
    sfx(game, 'windCast', e.x, e.z, 0.5, 1.1);
  }
}

function updatePingwingCharge(game: Game, e: EnemyState, dt: number): void {
  const G = TUNING.enemies.pingwing;
  const st = stateOf(e);
  if (e.attackKind === 'ring') {
    let any = false;
    const h = game.activeHero();
    for (let i = 0; i < st.ringCount; i++) {
      const s = st.rings[i]!;
      if (!s.alive) continue;
      if (s.delay > 0) {
        s.delay -= dt;
        any = true;
        continue;
      }
      if (s.r < G.ringRadius) {
        s.r = Math.min(G.ringRadius, s.r + G.ringSpeed * dt);
      }
      if (!s.touched && s.r > 0 && !h.down) {
        const d = dist(h.x, h.z, s.x, s.z);
        if (Math.abs(d - s.r) <= G.ringWidth * 0.5 + h.radius * 0.5) {
          s.touched = true;
          const dx = h.x - s.x;
          const dz = h.z - s.z;
          const l = Math.hypot(dx, dz) || 1;
          damageHero(game, h, G.ringDamage, 'ring', {
            dirX: dx / l,
            dirZ: dz / l,
            knockback: 1.8,
            attackerId: e.id,
          });
        }
      }
      if (s.r < G.ringRadius) any = true;
      else s.alive = false;
    }
    e.y = PING_HOVER + Math.sin(game.time * 5 + e.id) * 0.06;
    if (!any) {
      st.ringCount = 0;
      e.attackKind = null;
      e.attackCd = G.attackCooldown * cooldownJitter(e);
      e.y = PING_HOVER;
      beginEnemyRecovery(e, 0.45);
    }
    return;
  }
  if (e.attackKind === 'swoop') {
    const speed = G.swoopSpeed * (e.slowT > 0 ? Math.max(0.75, e.slowFactor) : 1);
    const step = speed * dt;
    const dirX = Math.sin(e.attackDir);
    const dirZ = Math.cos(e.attackDir);
    const nx = e.x + dirX * step;
    const nz = e.z + dirZ * step;
    const ok = game.world.isWalkable(nx, nz) && game.withinArena(nx, nz, e.radius);
    const ox = e.x;
    const oz = e.z;
    game.moveEntity(e.x, e.z, dirX * step, dirZ * step, e.radius);
    e.x = game.moveResX;
    e.z = game.moveResZ;
    const moved = Math.hypot(e.x - ox, e.z - oz);
    e.chargeDist += moved;
    e.y = 0.2 + Math.sin(game.time * 10 + e.id) * 0.05;
    const h = game.activeHero();
    if (!e.chargeHit && !h.down && dist(h.x, h.z, e.x, e.z) <= G.swoopWidth * 0.5 + h.radius * 0.5) {
      e.chargeHit = true;
      damageHero(game, h, G.swoopDamage, 'swoop', {
        dirX,
        dirZ,
        knockback: 2.0,
        attackerId: e.id,
      });
    }
    if (!ok || moved < step * 0.35 || e.chargeDist >= G.swoopLength) {
      e.attackKind = null;
      e.attackCd = G.attackCooldown * cooldownJitter(e);
      e.y = PING_HOVER;
      beginEnemyRecovery(e, 0.45);
    }
    return;
  }
  beginEnemyRecovery(e, 0.4);
}

function updatePingwingIdle(game: Game, e: EnemyState, dt: number): void {
  const G = TUNING.enemies.pingwing;
  const h = frostAimPoint(game, e);
  const dx = h.x - e.x;
  const dz = h.z - e.z;
  const d = Math.hypot(dx, dz) || 1;
  const speed = e.speed * (e.slowT > 0 ? e.slowFactor : 1);
  faceH(e.speed, e, h.x, h.z, dt);
  e.y = PING_HOVER + Math.sin(game.time * 4 + e.id) * 0.07;
  if (e.attackCd <= 0 && d <= 12 && game.requestToken(e)) {
    const st = stateOf(e);
    st.kind = 'pingwing';
    let useRing: boolean;
    if (d > 10) useRing = false;
    else {
      st.attackToggle = !st.attackToggle;
      useRing = st.attackToggle;
    }
    if (useRing) {
      e.chargeMax = G.ringRadius;
      startEnemyTelegraph(
        game,
        e,
        'ring',
        G.ringTelegraph,
        { kind: 'ring', x: e.x, z: e.z, inner: 0, outer: G.ringRadius },
        e.yaw,
        G.ringTelegraph,
        'cast'
      );
    } else {
      const yaw = yawFromDir(dx, dz);
      e.chargeMax = G.swoopLength;
      startEnemyTelegraph(
        game,
        e,
        'swoop',
        G.swoopTelegraph,
        { kind: 'line', x: e.x, z: e.z, dir: yaw, length: G.swoopLength, width: G.swoopWidth },
        yaw,
        G.swoopTelegraph,
        'windup'
      );
    }
    return;
  }
  let mx: number;
  let mz: number;
  if (d < G.keepDistance - 1.6) {
    mx = -dx / d;
    mz = -dz / d;
  } else if (d > G.keepDistance + 1.6) {
    mx = dx / d;
    mz = dz / d;
  } else {
    const side = e.id % 2 === 0 ? 1 : -1;
    mx = (-dz / d) * side;
    mz = (dx / d) * side;
  }
  moveEnemySimple(game, e, mx * speed * dt, mz * speed * dt);
}

const DRIFTSHELL_WILD: WildBehaviour = {
  color: ENEMY_COLORS.driftshell,
  hoverY: 0,
  updateIdle: updateDriftshellIdle,
  resolveAttack: resolveDriftshellAttack,
  updateCharge: updateDriftshellCharge,
};

const GEODIG_WILD: WildBehaviour = {
  color: ENEMY_COLORS.geodig,
  hoverY: 0,
  updateIdle: updateGeodigIdle,
  resolveAttack: resolveGeodigAttack,
  updateCharge: updateGeodigCharge,
};

const PINGWING_WILD: WildBehaviour = {
  color: ENEMY_COLORS.pingwing,
  hoverY: PING_HOVER,
  updateIdle: updatePingwingIdle,
  resolveAttack: resolvePingwingAttack,
  updateCharge: updatePingwingCharge,
};

export function registerCaveFamiliars(): void {
  registerWild('driftshell', DRIFTSHELL_WILD);
  registerWild('geodig', GEODIG_WILD);
  registerWild('pingwing', PINGWING_WILD);
  registerAlly('driftshell', CAVE_ALLY_BEHAVIOURS.driftshell);
  registerAlly('geodig', CAVE_ALLY_BEHAVIOURS.geodig);
  registerAlly('pingwing', CAVE_ALLY_BEHAVIOURS.pingwing);
}

registerCaveFamiliars();
