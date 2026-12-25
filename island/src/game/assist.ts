import { Vector3 } from 'three';
import type { WildId } from '../core/contracts.ts';
import type { Game } from './sim.ts';
import type { AssistState, EnemyState } from './entities.ts';
import { makeAnim, setAnim } from './entities.ts';
import { TUNING, WILD_NAMES } from './tuning.ts';
import type { AllyBehaviour } from './stages/types.ts';
import { dist, yawFromDir } from './util.ts';
import { damageEnemy, sfx, showDamageNumber } from './combat.ts';

export const ALLY_BEHAVIOURS: Partial<Record<WildId, AllyBehaviour>> = {};

export function registerAlly(id: WildId, behaviour: AllyBehaviour): void {
  ALLY_BEHAVIOURS[id] = behaviour;
}

export function allyBehaviour(id: WildId): AllyBehaviour {
  const behaviour = ALLY_BEHAVIOURS[id];
  if (!behaviour) throw new Error(`Unknown ally id: ${String(id)}`);
  return behaviour;
}

export function allyRole(id: WildId): string {
  return allyBehaviour(id).role;
}

export function allyColor(id: WildId): number {
  return allyBehaviour(id).color;
}

export function allyHoverY(id: WildId): number {
  return allyBehaviour(id).hoverY;
}

export function allyDamageStyle(id: WildId): string {
  return `ally${id.charAt(0).toUpperCase()}${id.slice(1)}`;
}

function spawnAssist(game: Game, wild: WildId, orbit: number): AssistState {
  allyBehaviour(wild);
  const h = game.activeHero();
  const onLeft = orbit >= 0;
  const a: AssistState = {
    id: game.nextId++,
    wild: wild as AssistState['wild'],
    name: WILD_NAMES[wild],
    x: h.x + (onLeft ? -1.6 : 1.6),
    z: h.z + 1.2,
    prevX: h.x,
    prevZ: h.z,
    yaw: h.yaw,
    prevYaw: h.yaw,
    level: 1,
    attackCd: 0.6,
    orbit,
    anim: makeAnim(),
    flashSeq: 0,
    flashColor: 0xffffff,
    attackSeq: 0,
    lungeT: 0,
    lungeDur: TUNING.assist.lungeTime,
    lungeDirX: 0,
    lungeDirZ: 1,
    lungeStartX: 0,
    lungeStartZ: 0,
    lungeEndX: 0,
    lungeEndZ: 0,
    lungeHit: true,
    lungeKind: null,
    slamT: 0,
  };
  a.prevX = a.x;
  a.prevZ = a.z;
  return a;
}

function levelAssist(game: Game, a: AssistState): boolean {
  if (a.level >= TUNING.assist.maxLevel) return false;
  a.level++;
  a.attackCd = Math.min(a.attackCd, 0.35);
  game.vfx.burst(
    'levelUp',
    {
      x: a.x,
      y: game.world.heightAt(a.x, a.z) + 0.8,
      z: a.z,
    } as never,
    { radius: 1.6 }
  );
  sfx(game, 'tameSuccess', a.x, a.z, 0.5, 1.15);
  return true;
}

export function addAssist(game: Game, wild: WildId): AssistState {
  allyBehaviour(wild);
  const same = game.assists.filter((a) => a.wild === wild);
  if (!game.boons.has('kindred')) {
    const existing = same[0];
    if (existing) {
      levelAssist(game, existing);
      return existing;
    }
    const orbit = game.assists.length === 0 ? 2.4 : -2.4;
    const a = spawnAssist(game, wild, orbit);
    game.assists.push(a);
    while (game.assists.length > 1) game.assists.shift();
    return a;
  }

  if (game.assists.length < 2) {
    const prior = game.assists.length;
    const orbit = prior === 0 ? 2.4 : game.assists[0]!.orbit >= 0 ? -2.4 : 2.4;
    const a = spawnAssist(game, wild, orbit);
    game.assists.push(a);
    if (prior === 1) game.boonProc('kindred');
    return a;
  }

  if (same.length > 0) {
    let lowest = same[0]!;
    for (const a of same) if (a.level < lowest.level) lowest = a;
    levelAssist(game, lowest);
    return lowest;
  }

  const oldest = game.assists[0]!;
  const remaining = game.assists.slice(1);
  let orbit = oldest.orbit;
  if (remaining.some((a) => Math.sign(a.orbit) === Math.sign(orbit))) {
    orbit = remaining[0] && remaining[0].orbit >= 0 ? -2.4 : 2.4;
  }
  const a = spawnAssist(game, wild, orbit);
  game.assists.push(a);
  while (game.assists.length > 2) game.assists.shift();
  game.boonProc('kindred');
  return a;
}

/** The ally that leaves when `wild` is tamed now, or null when nobody has to. */
export function allyReplacedBy(game: Game, wild: WildId): AssistState | null {
  const slots = game.boons.has('kindred') ? 2 : 1;
  if (game.assists.length < slots || game.assists.some((a) => a.wild === wild)) return null;
  return game.assists[0] ?? null;
}

function assistCooldownMul(game: Game): number {
  return game.boons.has('bramblePact') ? TUNING.boons.brambleCooldownMul : 1;
}

function isAliveTarget(e: EnemyState): boolean {
  return e.state !== 'dead' && e.state !== 'purified' && e.state !== 'spawn' && e.graceT <= 0;
}

export function chooseAllyTarget(game: Game, a: AssistState): EnemyState | null {
  const reach = TUNING.assist[a.wild].reach;
  const hero = game.activeHero();
  const candidates: { e: EnemyState; d: number }[] = [];
  for (const e of game.enemies) {
    if (!isAliveTarget(e)) continue;
    const d = dist(a.x, a.z, e.x, e.z);
    if (d <= reach + e.radius) candidates.push({ e, d });
  }
  if (candidates.length === 0) return null;
  const steady = candidates.filter((c) => !c.e.wavering);
  const pool = steady.length > 0 ? steady : candidates;
  const preferred = pool.find((c) => c.e.id === hero.targetId);
  if (preferred) return preferred.e;
  pool.sort((x, y) => x.d - y.d || x.e.id - y.e.id);
  return pool[0]!.e;
}

function spawnAllyNumber(game: Game, wild: WildId, e: EnemyState, amount: number): void {
  if (!(amount > 0)) return;
  const pos = new Vector3(e.x, e.y + e.height + 0.35, e.z);
  showDamageNumber(game, pos, `${Math.round(amount)}`, allyDamageStyle(wild));
}

function strike(
  game: Game,
  a: AssistState,
  e: EnemyState,
  amount: number,
  knockback: number,
  dirX: number,
  dirZ: number
): void {
  if (e.wavering && game.enemies.some((o) => o !== e && isAliveTarget(o) && !o.wavering)) return;
  const dealt = damageEnemy(game, e, amount, null, 'assist', {
    knockback,
    dirX,
    dirZ,
    silentNumber: true,
    silentSound: true,
    noImpact: true,
    leaveAtOne: e.wavering,
  });
  spawnAllyNumber(game, a.wild, e, dealt);
}

function beginLunge(game: Game, a: AssistState, target: EnemyState, travel: number, kind: 'pounce' | 'slam'): void {
  const dx = target.x - a.x;
  const dz = target.z - a.z;
  const d = Math.hypot(dx, dz) || 1;
  a.lungeStartX = a.x;
  a.lungeStartZ = a.z;
  a.lungeDirX = dx / d;
  a.lungeDirZ = dz / d;
  if (travel > 0.01) {
    game.moveEntity(a.x, a.z, a.lungeDirX * travel, a.lungeDirZ * travel, 0.4);
    a.lungeEndX = game.moveResX;
    a.lungeEndZ = game.moveResZ;
  } else {
    a.lungeEndX = a.x;
    a.lungeEndZ = a.z;
  }
  a.lungeT = TUNING.assist.lungeTime;
  a.lungeDur = TUNING.assist.lungeTime;
  a.lungeHit = false;
  a.lungeKind = kind;
  a.yaw = yawFromDir(dx, dz);
}

function contactLunge(game: Game, a: AssistState): void {
  const lvlMul = Math.pow(TUNING.assist.levelDamageScale, a.level - 1);
  if (a.lungeKind === 'pounce') {
    const C = TUNING.assist.fernhop;
    const pos = { x: a.x, y: game.world.heightAt(a.x, a.z) + 0.7, z: a.z };
    game.vfx.burst('slash', pos as never, { dir: a.yaw, radius: 1.4, color: allyColor('fernhop') });
    game.vfx.burst('earthBurst', pos as never, { radius: C.radius * 0.7, color: allyColor('fernhop') });
    sfx(game, 'hit', a.x, a.z, 0.28, 1.25);
    for (const e of game.enemies.slice()) {
      if (!isAliveTarget(e)) continue;
      if (dist(e.x, e.z, a.x, a.z) <= C.radius + e.radius) {
        const dx = e.x - a.x;
        const dz = e.z - a.z;
        const l = Math.hypot(dx, dz) || 1;
        strike(game, a, e, C.damage * lvlMul, 0.45, dx / l, dz / l);
      }
    }
  } else if (a.lungeKind === 'slam') {
    const C = TUNING.assist.honeyguard;
    const py = game.world.heightAt(a.x, a.z);
    game.vfx.burst('earthBurst', { x: a.x, y: py + 0.2, z: a.z } as never, {
      radius: C.radius,
      color: allyColor('honeyguard'),
    });
    game.vfx.burst('dust', { x: a.x, y: py + 0.2, z: a.z } as never, { radius: C.radius });
    sfx(game, 'earthSlam', a.x, a.z, 0.35, 1.1);
    game.rule?.onHeavySlam?.(game, a.x, a.z, true);
    for (const e of game.enemies.slice()) {
      if (!isAliveTarget(e)) continue;
      const d = dist(e.x, e.z, a.x, a.z);
      if (e.isBoss) continue;
      if (d <= C.tauntRange && !e.wavering) e.aiT = Math.max(e.aiT, C.tauntTime);
    }
    for (const e of game.enemies.slice()) {
      if (!isAliveTarget(e)) continue;
      if (dist(e.x, e.z, a.x, a.z) <= C.radius + e.radius) {
        const dx = e.x - a.x;
        const dz = e.z - a.z;
        const l = Math.hypot(dx, dz) || 1;
        strike(game, a, e, C.damage * lvlMul, 0.8, dx / l, dz / l);
      }
    }
  }
}

function updateLunge(game: Game, a: AssistState, dt: number): boolean {
  if (a.lungeT <= 0) return false;
  a.lungeT = Math.max(0, a.lungeT - dt);
  const dur = Math.max(0.001, a.lungeDur);
  const p = 1 - a.lungeT / dur;
  const contact = TUNING.assist.lungeContact;
  const q = Math.min(1, p / contact);
  const ease = 1 - (1 - q) * (1 - q);
  a.x = a.lungeStartX + (a.lungeEndX - a.lungeStartX) * ease;
  a.z = a.lungeStartZ + (a.lungeEndZ - a.lungeStartZ) * ease;
  a.yaw = yawFromDir(a.lungeDirX, a.lungeDirZ);
  if (!a.lungeHit && p >= contact) {
    a.lungeHit = true;
    contactLunge(game, a);
  }
  if (a.lungeT <= 0) {
    a.x = a.lungeEndX;
    a.z = a.lungeEndZ;
    a.lungeKind = null;
  }
  return true;
}

function separateAllies(game: Game): void {
  const list = game.assists;
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i]!;
      const b = list[j]!;
      const minDist = 1.2;
      let dx = b.x - a.x;
      let dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d >= minDist) continue;
      if (d < 1e-4) {
        dx = a.orbit >= 0 ? 1 : -1;
        dz = 0;
      } else {
        dx /= d;
        dz /= d;
      }
      const push = (minDist - d) / 2;
      game.moveEntity(a.x, a.z, -dx * push, -dz * push, 0.4);
      a.x = game.moveResX;
      a.z = game.moveResZ;
      game.moveEntity(b.x, b.z, dx * push, dz * push, 0.4);
      b.x = game.moveResX;
      b.z = game.moveResZ;
    }
  }
}

function startAllyAttack(game: Game, a: AssistState): EnemyState | null {
  if (a.attackCd > 0) return null;
  const target = chooseAllyTarget(game, a);
  if (!target) return null;
  a.attackCd = TUNING.assist[a.wild].cooldown * assistCooldownMul(game);
  if (game.boons.has('bramblePact')) game.boonProc('bramblePact');
  a.attackSeq++;
  a.yaw = yawFromDir(target.x - a.x, target.z - a.z);
  return target;
}

function updateFernhopAlly(game: Game, a: AssistState): void {
  const target = startAllyAttack(game, a);
  if (!target) return;
  const C = TUNING.assist.fernhop;
  const d = dist(a.x, a.z, target.x, target.z);
  const travel = Math.min(C.lunge, Math.max(0, d - target.radius - 0.5));
  beginLunge(game, a, target, travel, 'pounce');
  setAnim(a.anim, 'attack1', 0.3);
}

function updateZephyrAlly(game: Game, a: AssistState): void {
  const target = startAllyAttack(game, a);
  if (!target) return;
  const C = TUNING.assist.zephyrPip;
  const lvlMul = Math.pow(TUNING.assist.levelDamageScale, a.level - 1);
  const dx = target.x - a.x;
  const dz = target.z - a.z;
  const l = Math.hypot(dx, dz) || 1;
  setAnim(a.anim, 'cast', 0.3);
  sfx(game, 'windCast', a.x, a.z, 0.35);
  game.spawnProjectile({
    kind: 'assistBolt',
    element: 'wind',
    owner: 'hero',
    source: 'assist',
    x: a.x + (dx / l) * 0.5,
    y: game.world.heightAt(a.x, a.z) + 0.9,
    z: a.z + (dz / l) * 0.5,
    dirX: dx / l,
    dirZ: dz / l,
    speed: C.speed,
    radius: 0.32,
    damage: C.damage * lvlMul,
    maxT: C.range / C.speed,
    homing: 2.0,
    assistWild: 'zephyrPip',
  });
}

function updateHoneyguardAlly(game: Game, a: AssistState): void {
  const target = startAllyAttack(game, a);
  if (!target) return;
  const d = dist(a.x, a.z, target.x, target.z);
  const travel = Math.min(3.0, Math.max(0, d - 1.2));
  beginLunge(game, a, target, travel, 'slam');
  setAnim(a.anim, 'attack1', 0.42);
}

registerAlly('fernhop', {
  color: 0x10b981,
  role: 'Joins you: pounces on your target',
  hoverY: 0,
  update: updateFernhopAlly,
});

registerAlly('zephyrPip', {
  color: 0x22d3ee,
  role: 'Joins you: shoots from range',
  hoverY: 0.35,
  update: updateZephyrAlly,
});

registerAlly('honeyguard', {
  color: 0xf59e0b,
  role: 'Joins you: draws foes to its slam',
  hoverY: 0,
  update: updateHoneyguardAlly,
});

export function updateAssists(game: Game, dt: number): void {
  if (game.assists.length === 0) return;
  const h = game.activeHero();
  const maxSlots = game.boons.has('kindred') ? 2 : 1;
  while (game.assists.length > maxSlots) game.assists.shift();
  for (let i = 0; i < game.assists.length; i++) {
    const a = game.assists[i]!;
    a.attackCd -= dt;
    if (updateLunge(game, a, dt)) continue;

    // desired follow position behind-left/right of active hero
    const ang = h.yaw + Math.PI + a.orbit;
    const desiredX = h.x + Math.sin(ang) * TUNING.assist.followDist;
    const desiredZ = h.z + Math.cos(ang) * TUNING.assist.followDist;
    const dh = dist(a.x, a.z, h.x, h.z);
    if (dh > 14) {
      a.x = desiredX;
      a.z = desiredZ;
    } else if (dist(a.x, a.z, desiredX, desiredZ) > 0.8) {
      const dx = desiredX - a.x;
      const dz = desiredZ - a.z;
      const d = Math.hypot(dx, dz) || 1;
      const sp = TUNING.assist.speed;
      game.moveEntity(a.x, a.z, (dx / d) * sp * dt, (dz / d) * sp * dt, 0.4);
      a.x = game.moveResX;
      a.z = game.moveResZ;
      a.yaw = yawFromDir(dx, dz);
    } else {
      a.yaw = h.yaw;
    }

    allyBehaviour(a.wild).update(game, a, dt);
  }
  separateAllies(game);
}
