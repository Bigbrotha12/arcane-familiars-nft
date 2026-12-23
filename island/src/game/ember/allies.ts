import { Vector3 } from 'three';
import type { Game } from '../sim.ts';
import type { AssistState, EnemyState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import { TUNING } from '../tuning.ts';
import type { AllyBehaviour } from '../stages/types.ts';
import { dist, yawFromDir } from '../util.ts';
import { damageEnemy, sfx, showDamageNumber } from '../combat.ts';
import { allyColor, allyDamageStyle, chooseAllyTarget } from '../assist.ts';
import { getEmberRule, hardenPool } from './shared.ts';

interface EmberAllyState {
  kind: 'foxfire' | 'basaltusk' | 'kettletoad' | null;
  hardenT: number;
  dashT: number;
  dashDur: number;
  dashSX: number;
  dashSZ: number;
  dashEX: number;
  dashEZ: number;
  dashDX: number;
  dashDZ: number;
  dashHit: boolean;
  dashHits: Set<number>;
}

const allyStates = new WeakMap<AssistState, EmberAllyState>();
const tmpPos = new Vector3();

function stateOf(a: AssistState): EmberAllyState {
  let s = allyStates.get(a);
  if (!s) {
    s = {
      kind: null,
      hardenT: TUNING.assist.kettletoad.hardenEvery,
      dashT: 0,
      dashDur: 0,
      dashSX: 0,
      dashSZ: 0,
      dashEX: 0,
      dashEZ: 0,
      dashDX: 0,
      dashDZ: 1,
      dashHit: false,
      dashHits: new Set<number>(),
    };
    allyStates.set(a, s);
  }
  return s;
}

function isAliveTarget(e: EnemyState): boolean {
  return e.state !== 'dead' && e.state !== 'purified' && e.state !== 'spawn' && e.graceT <= 0;
}

function levelMul(a: AssistState): number {
  return Math.pow(TUNING.assist.levelDamageScale, a.level - 1);
}

function aimTarget(game: Game, a: AssistState): EnemyState | null {
  if (a.attackCd > 0) return null;
  const target = chooseAllyTarget(game, a);
  if (!target) return null;
  a.attackCd = TUNING.assist[a.wild].cooldown * (game.boons.has('bramblePact') ? TUNING.boons.brambleCooldownMul : 1);
  if (game.boons.has('bramblePact')) game.boonProc('bramblePact');
  a.attackSeq++;
  a.yaw = yawFromDir(target.x - a.x, target.z - a.z);
  return target;
}

function allyStrike(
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
  if (dealt > 0) {
    tmpPos.set(e.x, e.y + e.height + 0.35, e.z);
    showDamageNumber(game, tmpPos, `${Math.round(dealt)}`, allyDamageStyle(a.wild));
  }
}

function updateFoxfireAlly(game: Game, a: AssistState): void {
  const st = stateOf(a);
  st.kind = 'foxfire';
  const target = aimTarget(game, a);
  if (!target) return;
  const C = TUNING.assist.foxfire;
  const dx = target.x - a.x;
  const dz = target.z - a.z;
  const l = Math.hypot(dx, dz) || 1;
  a.yaw = yawFromDir(dx, dz);
  setAnim(a.anim, 'cast', 0.3);
  sfx(game, 'fireCast', a.x, a.z, 0.35, 1.1);
  game.spawnProjectile({
    kind: 'assistBolt',
    element: 'fire',
    owner: 'hero',
    source: 'assist',
    x: a.x + (dx / l) * 0.5,
    y: game.world.heightAt(a.x, a.z) + 0.9,
    z: a.z + (dz / l) * 0.5,
    dirX: dx / l,
    dirZ: dz / l,
    speed: 16,
    radius: 0.3,
    damage: C.damage * levelMul(a),
    maxT: C.reach / 16,
    homing: 2.2,
    assistWild: 'foxfire',
  });
}

function updateBasaltuskAlly(game: Game, a: AssistState, dt: number): void {
  const st = stateOf(a);
  st.kind = 'basaltusk';
  if (st.dashT > 0) {
    st.dashT = Math.max(0, st.dashT - dt);
    const dur = Math.max(0.001, st.dashDur);
    const p = 1 - st.dashT / dur;
    const ease = 1 - (1 - p) * (1 - p);
    a.x = st.dashSX + (st.dashEX - st.dashSX) * ease;
    a.z = st.dashSZ + (st.dashEZ - st.dashSZ) * ease;
    a.yaw = yawFromDir(st.dashDX, st.dashDZ);
    const C = TUNING.assist.basaltusk;
    const amount = C.damage * levelMul(a);
    for (let i = game.enemies.length - 1; i >= 0; i--) {
      const e = game.enemies[i]!;
      if (!isAliveTarget(e)) continue;
      if (st.dashHits.has(e.id)) continue;
      if (dist(e.x, e.z, a.x, a.z) > C.radius + e.radius) continue;
      st.dashHits.add(e.id);
      if (!st.dashHit) {
        st.dashHit = true;
        game.vfx.burst('earthBurst', { x: a.x, y: game.world.heightAt(a.x, a.z) + 0.3, z: a.z } as never, {
          radius: C.radius,
          color: allyColor('basaltusk'),
        });
      }
      const ex = e.x - a.x;
      const ez = e.z - a.z;
      const l = Math.hypot(ex, ez) || 1;
      allyStrike(game, a, e, amount, 0.7, ex / l, ez / l);
    }
    if (st.dashT <= 0) {
      a.x = st.dashEX;
      a.z = st.dashEZ;
      st.dashHit = false;
      st.dashHits.clear();
    }
    return;
  }
  const target = aimTarget(game, a);
  if (!target) return;
  const C = TUNING.assist.basaltusk;
  const dx = target.x - a.x;
  const dz = target.z - a.z;
  const d = Math.hypot(dx, dz) || 1;
  const travel = Math.min(C.lunge, Math.max(0, d - 1.2));
  st.dashSX = a.x;
  st.dashSZ = a.z;
  st.dashDX = dx / d;
  st.dashDZ = dz / d;
  game.moveEntity(a.x, a.z, st.dashDX * travel, st.dashDZ * travel, 0.4);
  st.dashEX = game.moveResX;
  st.dashEZ = game.moveResZ;
  st.dashDur = TUNING.assist.lungeTime;
  st.dashT = st.dashDur;
  st.dashHit = false;
  st.dashHits.clear();
  a.yaw = yawFromDir(dx, dz);
  setAnim(a.anim, 'charge', st.dashDur);
  sfx(game, 'earthSlam', a.x, a.z, 0.4, 0.9);
}

function nearestLavaPoolIndex(game: Game, x: number, z: number): number {
  const pools = getEmberRule(game)?.pools;
  if (!pools) return -1;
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

function updateKettletoadAlly(game: Game, a: AssistState, dt: number): void {
  const st = stateOf(a);
  st.kind = 'kettletoad';
  const C = TUNING.assist.kettletoad;
  st.hardenT -= dt;
  if (st.hardenT <= 0) {
    const idx = nearestLavaPoolIndex(game, a.x, a.z);
    if (idx >= 0) {
      hardenPool(game, idx);
      st.hardenT = C.hardenEvery;
    } else {
      st.hardenT = 0;
    }
  }
  const target = aimTarget(game, a);
  if (!target) return;
  const amount = C.damage * levelMul(a);
  const tx = target.x;
  const tz = target.z;
  game.vfx.burst('steam', { x: tx, y: game.world.heightAt(tx, tz) + 0.5, z: tz } as never, { radius: C.radius });
  sfx(game, 'steam', tx, tz, 0.4);
  setAnim(a.anim, 'cast', 0.3);
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i]!;
    if (!isAliveTarget(e)) continue;
    if (dist(e.x, e.z, tx, tz) > C.radius + e.radius) continue;
    const dx = e.x - tx;
    const dz = e.z - tz;
    const l = Math.hypot(dx, dz) || 1;
    allyStrike(game, a, e, amount, 0.2, dx / l, dz / l);
    if (e.state !== 'dead' && e.state !== 'purified' && e.graceT <= 0) {
      e.slowT = Math.max(e.slowT, 1.5);
      e.slowFactor = Math.min(e.slowFactor, 0.7);
    }
  }
}

export const EMBER_ALLY_BEHAVIOURS: Record<'foxfire' | 'basaltusk' | 'kettletoad', AllyBehaviour> = {
  foxfire: {
    color: 0xff7a3c,
    role: 'Joins you: lobs fireballs at your target',
    hoverY: 0.2,
    update: updateFoxfireAlly,
  },
  basaltusk: {
    color: 0xc98a4b,
    role: 'Joins you: charges your target',
    hoverY: 0,
    update: updateBasaltuskAlly,
  },
  kettletoad: {
    color: 0x4fb7c9,
    role: 'Joins you: steam puff that slows; hardens the nearest pool',
    hoverY: 0,
    update: updateKettletoadAlly,
  },
};

export function disposeEmberAllies(game: Game): void {
  for (const a of game.assists) {
    const st = allyStates.get(a);
    if (!st) continue;
    st.dashT = 0;
    st.dashHits.clear();
  }
}
