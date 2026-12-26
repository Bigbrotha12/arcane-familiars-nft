import type { SfxName, VfxName } from '../../core/contracts.ts';
import { damageHero, sfx } from '../combat.ts';
import type { EnemyState } from '../entities.ts';
import { ENEMY_COLORS, faceTarget, moveEnemy, registerWild, startEnemyTelegraph, targetPos } from '../enemies.ts';
import type { Game } from '../sim.ts';
import type { WildBehaviour } from '../stages/types.ts';
import { TUNING } from '../tuning.ts';
import { dist, yawFromDir } from '../util.ts';

interface CircleAttack {
  kind: string;
  telegraph: number;
  radius: number;
  damage: number;
  cooldown: number;
  rest: number;
  /** Stops walking up at this distance. */
  keep: number;
  hoverY: number;
  look: VfxName;
  sound: SfxName;
}

/** Provisional: walks up and strikes one marked circle. */
function walker(color: number, attack: CircleAttack): WildBehaviour {
  return {
    color,
    hoverY: attack.hoverY,
    updateIdle(game: Game, e: EnemyState, dt: number): void {
      const tgt = targetPos(game, e);
      const dx = tgt.x - e.x;
      const dz = tgt.z - e.z;
      const d = Math.hypot(dx, dz) || 1;
      e.y = attack.hoverY;
      faceTarget(e, tgt.x, tgt.z, dt, 8);
      const step = d > attack.keep ? e.speed * (e.slowT > 0 ? e.slowFactor : 1) * dt : 0;
      moveEnemy(game, e, (dx / d) * step, (dz / d) * step, dt);
      if (e.attackCd <= 0 && d <= attack.keep + 3 && game.requestToken(e)) {
        e.attackX = tgt.x;
        e.attackZ = tgt.z;
        const shape = { kind: 'circle', x: tgt.x, z: tgt.z, radius: attack.radius } as const;
        startEnemyTelegraph(game, e, attack.kind, attack.telegraph, shape, yawFromDir(dx, dz));
      }
    },
    resolveAttack(game: Game, e: EnemyState): void {
      e.telegraph?.destroy();
      e.telegraph = null;
      const { attackX: x, attackZ: z } = e;
      game.vfx.burst(attack.look, game.tmpVec.set(x, game.world.heightAt(x, z) + 0.2, z), { radius: attack.radius });
      sfx(game, attack.sound, x, z, 0.55, 1);
      const h = game.activeHero();
      const d = dist(h.x, h.z, x, z);
      if (!h.down && d <= attack.radius + h.radius * 0.5) {
        damageHero(game, h, attack.damage, attack.kind, {
          dirX: (h.x - x) / (d || 1),
          dirZ: (h.z - z) / (d || 1),
          knockback: 2,
          attackerId: e.id,
        });
      }
      e.state = 'recovery';
      e.stateT = attack.rest;
      e.attackCd = attack.cooldown;
      e.attackKind = null;
      e.anim.name = null;
      e.anim.seq++;
    },
  };
}

export function registerForestWilds(): void {
  const { duskpaw: D, lunadust: L, briarfang: B } = TUNING.enemies;
  registerWild(
    'duskpaw',
    walker(ENEMY_COLORS.duskpaw, {
      kind: 'pounce',
      telegraph: D.pounceTelegraph,
      radius: D.pounceWidth,
      damage: D.pounceDamage,
      cooldown: D.attackCooldown,
      rest: D.restTime,
      keep: 2.6,
      hoverY: 0,
      look: 'fireBurst',
      sound: 'fireCast',
    })
  );
  registerWild(
    'lunadust',
    walker(ENEMY_COLORS.lunadust, {
      kind: 'dust',
      telegraph: L.dustTelegraph,
      radius: L.dustRadius,
      damage: L.dustDamage,
      cooldown: L.attackCooldown,
      rest: L.recovery,
      keep: L.keepDistance,
      hoverY: 0.35,
      look: 'moonDust',
      sound: 'lightCast',
    })
  );
  registerWild(
    'briarfang',
    walker(ENEMY_COLORS.briarfang, {
      kind: 'bite',
      telegraph: B.lineTelegraph,
      radius: B.lineWidth,
      damage: B.biteDamage,
      cooldown: B.attackCooldown,
      rest: B.restTime,
      keep: 2.6,
      hoverY: 0,
      look: 'briarBurst',
      sound: 'briar',
    })
  );
}
