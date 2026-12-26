import type { SfxName, VfxName } from '../../core/contracts.ts';
import { allyBehaviour, allyDamageStyle, chooseAllyTarget, registerAlly } from '../assist.ts';
import { damageEnemy, sfx, showDamageNumber, staggerEnemy } from '../combat.ts';
import type { AssistState, EnemyState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import type { Game } from '../sim.ts';
import type { AllyBehaviour } from '../stages/types.ts';
import { TUNING } from '../tuning.ts';
import { dist, yawFromDir } from '../util.ts';

type ForestAllyKind = 'duskpaw' | 'lunadust' | 'briarfang';

/** An attack under way: Duskpaw and Briarfang run to it, Lunadust stays and lets the dust fall. */
interface AllyMove {
  active: boolean;
  t: number;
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

const LOOKS: Record<ForestAllyKind, AllyLook> = {
  duskpaw: { time: 0.22, burst: 'fireBurst', start: 'dodge', land: 'fireCast' },
  lunadust: { time: 0.35, burst: 'moonDust', start: 'lightCast', land: 'lightBurst' },
  briarfang: { time: 0.26, burst: 'briarBurst', start: 'dodge', land: 'briar' },
};

const BURN_TIME = 2;
const BURN_DPS = 6;

const moves = new WeakMap<AssistState, AllyMove>();

function moveOf(a: AssistState): AllyMove {
  let m = moves.get(a);
  if (!m) {
    m = { active: false, t: 0, fromX: 0, fromZ: 0, toX: 0, toZ: 0 };
    moves.set(a, m);
  }
  return m;
}

function isAliveTarget(e: EnemyState): boolean {
  return e.state !== 'dead' && e.state !== 'purified' && e.state !== 'spawn' && e.graceT <= 0;
}

function touch(game: Game, kind: ForestAllyKind, e: EnemyState): void {
  if (kind === 'duskpaw') {
    e.burnT = Math.max(e.burnT, BURN_TIME);
    e.burnDps = Math.max(e.burnDps, BURN_DPS);
  } else if (kind === 'lunadust') {
    const { slow, slowTime } = TUNING.assist.lunadust;
    e.slowT = Math.max(e.slowT, slowTime);
    e.slowFactor = Math.min(e.slowFactor, 1 - slow);
    e.mark = 'light';
    e.markT = TUNING.markDuration;
  } else if (!e.rootImmune && !e.wavering) {
    staggerEnemy(game, e, TUNING.assist.briarfang.root);
  }
}

function begin(game: Game, a: AssistState, m: AllyMove, kind: ForestAllyKind): void {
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
  m.fromX = a.x;
  m.fromZ = a.z;
  if (kind === 'lunadust') {
    m.toX = target.x;
    m.toZ = target.z;
    setAnim(a.anim, 'cast', LOOKS[kind].time);
  } else {
    const travel = Math.max(0, d - target.radius - 0.3);
    game.moveEntity(a.x, a.z, (dx / d) * travel, (dz / d) * travel, 0.4);
    m.toX = game.moveResX;
    m.toZ = game.moveResZ;
    setAnim(a.anim, kind === 'duskpaw' ? 'leap' : 'attack1', LOOKS[kind].time);
  }
  sfx(game, LOOKS[kind].start, a.x, a.z, 0.3, 1.2);
}

function land(game: Game, a: AssistState, m: AllyMove, kind: ForestAllyKind): void {
  const C = TUNING.assist[kind];
  const x = m.toX;
  const z = m.toZ;
  m.active = false;
  game.vfx.burst(LOOKS[kind].burst, game.tmpVec.set(x, game.world.heightAt(x, z) + 0.35, z), {
    radius: C.radius,
    color: allyBehaviour(kind).color,
  });
  sfx(game, LOOKS[kind].land, x, z, 0.35, 1.1);
  const amount = C.damage * Math.pow(TUNING.assist.levelDamageScale, a.level - 1);
  for (const e of game.enemies.slice()) {
    if (!isAliveTarget(e) || dist(e.x, e.z, x, z) > C.radius + e.radius) continue;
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
    if (isAliveTarget(e)) touch(game, kind, e);
  }
}

function updateAlly(game: Game, a: AssistState, kind: ForestAllyKind, dt: number): void {
  const m = moveOf(a);
  if (!m.active) {
    begin(game, a, m, kind);
    return;
  }
  m.t += dt;
  const p = Math.min(1, m.t / LOOKS[kind].time);
  if (kind !== 'lunadust') {
    a.x = m.fromX + (m.toX - m.fromX) * p;
    a.z = m.fromZ + (m.toZ - m.fromZ) * p;
  }
  a.yaw = yawFromDir(m.toX - m.fromX, m.toZ - m.fromZ);
  if (p >= 1) land(game, a, m, kind);
}

const ally = (kind: ForestAllyKind, color: number, role: string, hoverY: number): AllyBehaviour => ({
  color,
  role,
  hoverY,
  update: (game, a, dt) => updateAlly(game, a, kind, dt),
});

export function registerForestAllies(): void {
  registerAlly('duskpaw', ally('duskpaw', 0xe8743b, 'Joins you: pounces on your target and burns it', 0));
  registerAlly(
    'lunadust',
    ally('lunadust', 0xdfe6ff, 'Joins you: dusts your target, slows and marks it with light', 0.35)
  );
  registerAlly('briarfang', ally('briarfang', 0x6fa04a, 'Joins you: bites your target and roots it', 0));
}
