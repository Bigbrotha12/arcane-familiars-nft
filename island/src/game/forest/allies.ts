import { allyBehaviour, allyDamageStyle, chooseAllyTarget, registerAlly } from '../assist.ts';
import { damageEnemy, sfx, showDamageNumber, staggerEnemy } from '../combat.ts';
import type { AssistState, EnemyState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import type { Game } from '../sim.ts';
import type { AllyBehaviour } from '../stages/types.ts';
import { TUNING } from '../tuning.ts';
import { dist, yawFromDir } from '../util.ts';

type ForestAllyKind = 'duskpaw' | 'lunadust' | 'briarfang';

function isAliveTarget(e: EnemyState): boolean {
  return e.state !== 'dead' && e.state !== 'purified' && e.state !== 'spawn' && e.graceT <= 0;
}

function touch(game: Game, kind: ForestAllyKind, e: EnemyState): void {
  if (kind === 'duskpaw') {
    e.burnT = Math.max(e.burnT, 2);
    e.burnDps = Math.max(e.burnDps, 6);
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

/** Provisional: strikes its target from where it stands. */
function strikeTarget(game: Game, a: AssistState, kind: ForestAllyKind): void {
  if (a.attackCd > 0) return;
  const target = chooseAllyTarget(game, a);
  if (!target) return;
  const C = TUNING.assist[kind];
  const pact = game.boons.has('bramblePact');
  a.attackCd = C.cooldown * (pact ? TUNING.boons.brambleCooldownMul : 1);
  if (pact) game.boonProc('bramblePact');
  a.attackSeq++;
  a.yaw = yawFromDir(target.x - a.x, target.z - a.z);
  const { x, z } = target;
  setAnim(a.anim, kind === 'lunadust' ? 'cast' : 'attack1', 0.3);
  sfx(game, kind === 'duskpaw' ? 'fireCast' : kind === 'lunadust' ? 'lightCast' : 'briar', x, z, 0.35, 1.1);
  game.vfx.burst(
    kind === 'duskpaw' ? 'fireBurst' : kind === 'lunadust' ? 'moonDust' : 'earthBurst',
    game.tmpVec.set(x, game.world.heightAt(x, z) + 0.35, z),
    { radius: C.radius, color: allyBehaviour(kind).color }
  );
  const amount = C.damage * Math.pow(TUNING.assist.levelDamageScale, a.level - 1);
  for (const e of game.enemies.slice()) {
    if (!isAliveTarget(e)) continue;
    const d = dist(e.x, e.z, x, z);
    if (d > C.radius + e.radius) continue;
    if (e.wavering && game.enemies.some((o) => o !== e && isAliveTarget(o) && !o.wavering)) continue;
    const dealt = damageEnemy(game, e, amount, null, 'assist', {
      knockback: 0.4,
      dirX: (e.x - a.x) / (dist(e.x, e.z, a.x, a.z) || 1),
      dirZ: (e.z - a.z) / (dist(e.x, e.z, a.x, a.z) || 1),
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

const ally = (kind: ForestAllyKind, color: number, role: string, hoverY: number): AllyBehaviour => ({
  color,
  role,
  hoverY,
  update: (game, a) => strikeTarget(game, a, kind),
});

export function registerForestAllies(): void {
  registerAlly('duskpaw', ally('duskpaw', 0xe8743b, 'Joins you: pounces on your target and burns it', 0));
  registerAlly(
    'lunadust',
    ally('lunadust', 0xdfe6ff, 'Joins you: dusts your target, slows and marks it with light', 0.35)
  );
  registerAlly('briarfang', ally('briarfang', 0x6fa04a, 'Joins you: bites your target and roots it', 0));
}
