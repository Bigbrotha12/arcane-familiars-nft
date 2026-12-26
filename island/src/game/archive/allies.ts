import type { SfxName, VfxName } from '../../core/contracts.ts';
import { allyBehaviour, allyDamageStyle, chooseAllyTarget, registerAlly } from '../assist.ts';
import { damageEnemy, sfx, showDamageNumber } from '../combat.ts';
import type { AssistState, EnemyState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import { onLine } from '../forest/enemies.ts';
import type { Game } from '../sim.ts';
import type { AllyBehaviour } from '../stages/types.ts';
import { TUNING } from '../tuning.ts';
import { dist, yawFromDir } from '../util.ts';

type ArchiveAllyKind = 'quillcoil' | 'glyphstone' | 'foldwing';

/** An attack under way: Glyphstone jumps to it, Quillcoil's ink and Foldwing's blade fly there. */
export interface ArchiveAllyMove {
  active: boolean;
  t: number;
  /** Seconds until it lands. */
  time: number;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
}

interface AllyLook {
  time: number;
  burst: VfxName;
  start: SfxName;
  land: SfxName;
}

const LOOKS: Record<ArchiveAllyKind, AllyLook> = {
  quillcoil: { time: 0.35, burst: 'inkSplash', start: 'waterCast', land: 'waterBurst' },
  glyphstone: { time: 0.3, burst: 'fireBurst', start: 'dodge', land: 'tabletStamp' },
  foldwing: { time: 0.3, burst: 'pageBurst', start: 'paperFold', land: 'hit' },
};

const BURN_TIME = 2;
const BURN_DPS = 6;
/** The blade flies on this far behind its target. */
const THROUGH = 1.5;

const moves = new WeakMap<AssistState, ArchiveAllyMove>();

function moveOf(a: AssistState): ArchiveAllyMove {
  let m = moves.get(a);
  if (!m) {
    m = { active: false, t: 0, time: 0, fromX: 0, fromZ: 0, toX: 0, toZ: 0 };
    moves.set(a, m);
  }
  return m;
}

/** The attack an ally from the archive is making, or null. */
export function archiveAllyMove(a: AssistState): ArchiveAllyMove | null {
  const m = moves.get(a);
  return m?.active ? m : null;
}

function isAliveTarget(e: EnemyState): boolean {
  return e.state !== 'dead' && e.state !== 'purified' && e.state !== 'spawn' && e.graceT <= 0;
}

function touch(kind: ArchiveAllyKind, e: EnemyState): void {
  if (kind === 'glyphstone') {
    e.burnT = Math.max(e.burnT, BURN_TIME);
    e.burnDps = Math.max(e.burnDps, BURN_DPS);
    return;
  }
  e.mark = kind === 'quillcoil' ? 'water' : 'wind';
  e.markT = TUNING.markDuration;
  if (kind === 'quillcoil') {
    const { slow, slowTime } = TUNING.assist.quillcoil;
    e.slowT = Math.max(e.slowT, slowTime);
    e.slowFactor = Math.min(e.slowFactor, 1 - slow);
  }
}

function begin(game: Game, a: AssistState, m: ArchiveAllyMove, kind: ArchiveAllyKind): void {
  if (a.attackCd > 0) return;
  const target = chooseAllyTarget(game, a);
  if (!target) return;
  const pact = game.boons.has('bramblePact');
  a.attackCd = TUNING.assist[kind].cooldown * (pact ? TUNING.boons.brambleCooldownMul : 1);
  if (pact) game.boonProc('bramblePact');
  a.attackSeq++;
  const dx = target.x - a.x;
  const dz = target.z - a.z;
  const d = Math.hypot(dx, dz) || 1;
  a.yaw = yawFromDir(dx, dz);
  m.active = true;
  m.t = 0;
  m.time = LOOKS[kind].time;
  m.fromX = a.x;
  m.fromZ = a.z;
  m.toX = target.x;
  m.toZ = target.z;
  if (kind === 'glyphstone') {
    const travel = Math.max(0, d - target.radius - 0.3);
    game.moveEntity(a.x, a.z, (dx / d) * travel, (dz / d) * travel, 0.4);
    m.toX = game.moveResX;
    m.toZ = game.moveResZ;
  } else if (kind === 'foldwing') {
    m.toX += (dx / d) * THROUGH;
    m.toZ += (dz / d) * THROUGH;
  }
  setAnim(a.anim, kind === 'glyphstone' ? 'leap' : 'cast', m.time);
  sfx(game, LOOKS[kind].start, a.x, a.z, 0.3, 1.2);
}

function covers(m: ArchiveAllyMove, kind: ArchiveAllyKind, e: EnemyState): boolean {
  const { radius } = TUNING.assist[kind];
  if (kind !== 'foldwing') return dist(e.x, e.z, m.toX, m.toZ) <= radius + e.radius;
  const dx = m.toX - m.fromX;
  const dz = m.toZ - m.fromZ;
  return onLine(e.x, e.z, e.radius, m.fromX, m.fromZ, yawFromDir(dx, dz), 0, Math.hypot(dx, dz), radius / 2);
}

function land(game: Game, a: AssistState, m: ArchiveAllyMove, kind: ArchiveAllyKind): void {
  const C = TUNING.assist[kind];
  m.active = false;
  const { toX: x, toZ: z } = m;
  game.vfx.burst(LOOKS[kind].burst, game.tmpVec.set(x, game.world.heightAt(x, z) + 0.35, z), {
    radius: C.radius,
    color: allyBehaviour(kind).color,
  });
  sfx(game, LOOKS[kind].land, x, z, 0.35, 1.1);
  const amount = C.damage * Math.pow(TUNING.assist.levelDamageScale, a.level - 1);
  for (const e of game.enemies.slice()) {
    if (!isAliveTarget(e) || !covers(m, kind, e)) continue;
    if (e.wavering && game.enemies.some((o) => o !== e && isAliveTarget(o) && !o.wavering)) continue;
    const dx = e.x - m.fromX;
    const dz = e.z - m.fromZ;
    const d = Math.hypot(dx, dz) || 1;
    const dealt = damageEnemy(game, e, amount, null, 'assist', {
      knockback: 0.4,
      dirX: dx / d,
      dirZ: dz / d,
      silentNumber: true,
      silentSound: true,
      noImpact: true,
      leaveAtOne: e.wavering,
    });
    if (dealt <= 0) continue;
    showDamageNumber(
      game,
      game.tmpVec.set(e.x, e.y + e.height + 0.35, e.z),
      `${Math.round(dealt)}`,
      allyDamageStyle(kind)
    );
    if (isAliveTarget(e)) touch(kind, e);
  }
}

function updateAlly(game: Game, a: AssistState, kind: ArchiveAllyKind, dt: number): void {
  const m = moveOf(a);
  if (!m.active) {
    begin(game, a, m, kind);
    return;
  }
  m.t += dt;
  const p = Math.min(1, m.t / m.time);
  if (kind === 'glyphstone') {
    a.x = m.fromX + (m.toX - m.fromX) * p;
    a.z = m.fromZ + (m.toZ - m.fromZ) * p;
  }
  a.yaw = yawFromDir(m.toX - m.fromX, m.toZ - m.fromZ);
  if (p >= 1) land(game, a, m, kind);
}

const ally = (kind: ArchiveAllyKind, color: number, role: string, hoverY: number): AllyBehaviour => ({
  color,
  role,
  hoverY,
  update: (game, a, dt) => updateAlly(game, a, kind, dt),
});

export function registerArchiveAllies(): void {
  registerAlly(
    'quillcoil',
    ally('quillcoil', 0x2f8f8c, 'Joins you: splashes ink on your target, slows and marks it with water', 0)
  );
  registerAlly('glyphstone', ally('glyphstone', 0xd9773a, 'Joins you: stamps on your target and burns it', 0));
  registerAlly(
    'foldwing',
    ally('foldwing', 0xf0e2c0, 'Joins you: throws a paper blade at your target and marks it with wind', 0.45)
  );
}
