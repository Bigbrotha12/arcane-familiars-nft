import { Vector3 } from 'three';
import type { Game } from '../sim.ts';
import type { AssistState, EnemyState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import { TUNING } from '../tuning.ts';
import type { AllyBehaviour } from '../stages/types.ts';
import { dist, yawFromDir } from '../util.ts';
import { damageEnemy, sfx, showDamageNumber } from '../combat.ts';
import { allyColor, allyDamageStyle, chooseAllyTarget } from '../assist.ts';
import type { TelegraphView } from '../../core/contracts.ts';

interface CaveAllyState {
  kind: 'driftshell' | 'geodig' | 'pingwing' | null;
  spinT: number;
  spinDur: number;
  spinSX: number;
  spinSZ: number;
  spinEX: number;
  spinEZ: number;
  spinDX: number;
  spinDZ: number;
  spinHit: boolean;
  spinHits: Set<number>;
  eruptActive: boolean;
  eruptT: number;
  eruptDelay: number;
  eruptX: number;
  eruptZ: number;
  eruptView: TelegraphView | null;
}

export interface AllyEruptProbe {
  x: number;
  z: number;
  progress: number;
}

const allyStates = new WeakMap<AssistState, CaveAllyState>();
const tmpPos = new Vector3();

export function readAllyErupt(a: AssistState, out: AllyEruptProbe): boolean {
  const st = allyStates.get(a);
  if (!st || st.kind !== 'geodig' || !st.eruptActive) return false;
  out.x = st.eruptX;
  out.z = st.eruptZ;
  out.progress = Math.min(1, st.eruptT / Math.max(0.001, st.eruptDelay));
  return true;
}

function stateOf(a: AssistState): CaveAllyState {
  let s = allyStates.get(a);
  if (!s) {
    s = {
      kind: null,
      spinT: 0,
      spinDur: 0,
      spinSX: 0,
      spinSZ: 0,
      spinEX: 0,
      spinEZ: 0,
      spinDX: 0,
      spinDZ: 1,
      spinHit: false,
      spinHits: new Set<number>(),
      eruptActive: false,
      eruptT: 0,
      eruptDelay: 0.35,
      eruptX: 0,
      eruptZ: 0,
      eruptView: null,
    };
    allyStates.set(a, s);
  }
  return s;
}

function isAliveTarget(e: EnemyState): boolean {
  return e.state !== 'dead' && e.state !== 'purified' && e.state !== 'spawn' && e.graceT <= 0;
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

function levelMul(a: AssistState): number {
  return Math.pow(TUNING.assist.levelDamageScale, a.level - 1);
}

function updateDriftshellAlly(game: Game, a: AssistState, dt: number): void {
  const st = stateOf(a);
  st.kind = 'driftshell';
  if (st.spinT > 0) {
    st.spinT = Math.max(0, st.spinT - dt);
    const dur = Math.max(0.001, st.spinDur);
    const p = 1 - st.spinT / dur;
    const ease = 1 - (1 - p) * (1 - p);
    a.x = st.spinSX + (st.spinEX - st.spinSX) * ease;
    a.z = st.spinSZ + (st.spinEZ - st.spinSZ) * ease;
    a.yaw = yawFromDir(st.spinDX, st.spinDZ);
    const C = TUNING.assist.driftshell;
    const amount = C.damage * levelMul(a);
    for (let i = game.enemies.length - 1; i >= 0; i--) {
      const e = game.enemies[i]!;
      if (!isAliveTarget(e)) continue;
      if (st.spinHits.has(e.id)) continue;
      if (dist(e.x, e.z, a.x, a.z) > C.radius + e.radius) continue;
      st.spinHits.add(e.id);
      if (!st.spinHit) {
        st.spinHit = true;
        const py = game.world.heightAt(a.x, a.z);
        game.vfx.burst('waterBurst', { x: a.x, y: py + 0.45, z: a.z } as never, {
          radius: C.radius,
          color: allyColor('driftshell'),
        });
        game.vfx.burst('slash', { x: a.x, y: py + 0.7, z: a.z } as never, {
          dir: a.yaw,
          radius: C.radius,
          color: allyColor('driftshell'),
        });
        sfx(game, 'waterCast', a.x, a.z, 0.45, 1.15);
      }
      const dx = e.x - a.x;
      const dz = e.z - a.z;
      const l = Math.hypot(dx, dz) || 1;
      allyStrike(game, a, e, amount, 0.6, dx / l, dz / l);
    }
    if (st.spinT <= 0) {
      a.x = st.spinEX;
      a.z = st.spinEZ;
      st.spinHit = false;
      st.spinHits.clear();
    }
    return;
  }
  const target = aimTarget(game, a);
  if (!target) return;
  const C = TUNING.assist.driftshell;
  const dx = target.x - a.x;
  const dz = target.z - a.z;
  const d = Math.hypot(dx, dz) || 1;
  const dirX = dx / d;
  const dirZ = dz / d;
  const travel = Math.min(C.lunge, d + 1.2);
  st.spinSX = a.x;
  st.spinSZ = a.z;
  st.spinDX = dirX;
  st.spinDZ = dirZ;
  game.moveEntity(a.x, a.z, dirX * travel, dirZ * travel, 0.4);
  st.spinEX = game.moveResX;
  st.spinEZ = game.moveResZ;
  st.spinDur = TUNING.assist.lungeTime;
  st.spinT = st.spinDur;
  st.spinHit = false;
  st.spinHits.clear();
  setAnim(a.anim, 'charge', st.spinDur);
  sfx(game, 'waterCast', a.x, a.z, 0.3, 1.1);
}

function updateGeodigAlly(game: Game, a: AssistState, dt: number): void {
  const st = stateOf(a);
  st.kind = 'geodig';
  const C = TUNING.assist.geodig;
  if (st.eruptActive) {
    st.eruptT += dt;
    st.eruptView?.setProgress(Math.min(1, st.eruptT / st.eruptDelay));
    if (st.eruptT >= st.eruptDelay) {
      st.eruptActive = false;
      if (st.eruptView) {
        st.eruptView.destroy();
        st.eruptView = null;
      }
      const ex = st.eruptX;
      const ez = st.eruptZ;
      const py = game.world.heightAt(ex, ez);
      game.vfx.burst('earthBurst', { x: ex, y: py + 0.25, z: ez } as never, {
        radius: C.radius,
        color: allyColor('geodig'),
      });
      game.vfx.burst('lightBurst', { x: ex, y: py + 0.5, z: ez } as never, {
        radius: C.radius * 0.75,
        color: allyColor('geodig'),
      });
      game.vfx.burst('dust', { x: ex, y: py + 0.2, z: ez } as never, { radius: C.radius });
      sfx(game, 'earthSlam', ex, ez, 0.6, 1.1);
      game.rule?.onHeavySlam?.(game, ex, ez, true);
      const amount = C.damage * levelMul(a);
      for (let i = game.enemies.length - 1; i >= 0; i--) {
        const e = game.enemies[i]!;
        if (!isAliveTarget(e)) continue;
        if (dist(e.x, e.z, ex, ez) > C.radius + e.radius) continue;
        const dx = e.x - ex;
        const dz = e.z - ez;
        const l = Math.hypot(dx, dz) || 1;
        allyStrike(game, a, e, amount, 0.8, dx / l, dz / l);
      }
    }
    return;
  }
  const target = aimTarget(game, a);
  if (!target) return;
  st.eruptX = target.x;
  st.eruptZ = target.z;
  st.eruptT = 0;
  st.eruptDelay = 0.35;
  st.eruptActive = true;
  if (st.eruptView) st.eruptView.destroy();
  st.eruptView = game.vfx.telegraph(
    { kind: 'circle', x: target.x, z: target.z, radius: C.radius },
    false,
    allyColor('geodig')
  );
  st.eruptView.setProgress(0);
  setAnim(a.anim, 'leap', 0.35);
  sfx(game, 'earthSlam', a.x, a.z, 0.2, 1.3);
}

function updatePingwingAlly(game: Game, a: AssistState, _dt: number): void {
  const st = stateOf(a);
  st.kind = 'pingwing';
  const target = aimTarget(game, a);
  if (!target) return;
  const C = TUNING.assist.pingwing;
  const tx = target.x;
  const tz = target.z;
  const amount = C.damage * levelMul(a);
  const color = allyColor('pingwing');
  game.addFxRing(tx, tz, color, 0.25, C.radius, 0.36);
  game.vfx.burst('windBurst', { x: tx, y: game.world.heightAt(tx, tz) + 0.5, z: tz } as never, {
    radius: C.radius,
    color,
  });
  sfx(game, 'windCast', tx, tz, 0.45, 1.2);
  setAnim(a.anim, 'cast', 0.3);
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i]!;
    if (!isAliveTarget(e)) continue;
    if (dist(e.x, e.z, tx, tz) > C.radius + e.radius) continue;
    const dx = e.x - tx;
    const dz = e.z - tz;
    const l = Math.hypot(dx, dz) || 1;
    allyStrike(game, a, e, amount, 0.3, dx / l, dz / l);
    if (e.state !== 'dead' && e.state !== 'purified' && !e.wavering && e.graceT <= 0) {
      e.mark = 'wind';
      e.markT = TUNING.markDuration;
    }
  }
}

export const CAVE_ALLY_BEHAVIOURS: Record<'driftshell' | 'geodig' | 'pingwing', AllyBehaviour> = {
  driftshell: {
    color: 0x5fd4c4,
    role: 'Joins you: spins through your target',
    hoverY: 0,
    update: (game, a, dt) => updateDriftshellAlly(game, a, dt),
  },
  geodig: {
    color: 0xffd15c,
    role: 'Joins you: erupts under your target',
    hoverY: 0,
    update: (game, a, dt) => updateGeodigAlly(game, a, dt),
  },
  pingwing: {
    color: 0x7c8cf0,
    role: 'Joins you: sound ring marks enemies with wind',
    hoverY: 0.45,
    update: (game, a, dt) => updatePingwingAlly(game, a, dt),
  },
};

export function disposeCaveAllies(game: Game): void {
  for (const a of game.assists) {
    const st = allyStates.get(a);
    if (!st) continue;
    if (st.eruptView) {
      st.eruptView.destroy();
      st.eruptView = null;
    }
    st.eruptActive = false;
  }
}
