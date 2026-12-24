import type { EnemyState } from '../entities.ts';
import type { Game } from '../sim.ts';
import { TUNING } from '../tuning.ts';
import type { WildBehaviour } from '../stages/types.ts';
import { ENEMY_COLORS, moveEnemy, registerWild, startEnemyTelegraph, targetPos } from '../enemies.ts';
import { damageHero, sfx } from '../combat.ts';
import { dist } from '../util.ts';

interface ProvisionalAttack {
  kind: string;
  telegraph: number;
  radius: number;
  damage: number;
  cooldown: number;
  burst: 'lightBurst' | 'windBurst' | 'earthBurst';
  sound: 'lightCast' | 'windCast' | 'earthSlam';
}

function provisionalBehaviour(color: number, attack: ProvisionalAttack): WildBehaviour {
  return {
    color,
    hoverY: 0,
    updateIdle(game: Game, e: EnemyState, dt: number): void {
      const tgt = targetPos(game, e);
      const dx = tgt.x - e.x;
      const dz = tgt.z - e.z;
      const d = Math.hypot(dx, dz) || 1;
      if (e.attackCd > 0) e.attackCd -= dt;
      if (d > 2.8) {
        const speed = e.speed * (e.slowT > 0 ? e.slowFactor : 1);
        moveEnemy(game, e, (dx / d) * speed * dt, (dz / d) * speed * dt, dt);
      }
      if (e.attackCd <= 0 && d <= 8 && game.requestToken(e)) {
        e.attackX = tgt.x;
        e.attackZ = tgt.z;
        startEnemyTelegraph(
          game,
          e,
          attack.kind,
          attack.telegraph,
          { kind: 'circle', x: tgt.x, z: tgt.z, radius: attack.radius },
          Math.atan2(dx, dz)
        );
      }
    },
    resolveAttack(game: Game, e: EnemyState): void {
      if (e.telegraph) {
        e.telegraph.destroy();
        e.telegraph = null;
      }
      const py = game.world.heightAt(e.attackX, e.attackZ);
      game.vfx.burst(attack.burst, { x: e.attackX, y: py + 0.2, z: e.attackZ } as never, {
        radius: attack.radius,
        color,
      });
      sfx(game, attack.sound, e.attackX, e.attackZ, 0.55);
      const h = game.activeHero();
      if (!h.down && dist(h.x, h.z, e.attackX, e.attackZ) <= attack.radius + h.radius * 0.5) {
        const dx = h.x - e.attackX;
        const dz = h.z - e.attackZ;
        const l = Math.hypot(dx, dz) || 1;
        damageHero(game, h, attack.damage, 'circle', {
          dirX: dx / l,
          dirZ: dz / l,
          knockback: 2.0,
          attackerId: e.id,
        });
      }
      e.state = 'recovery';
      e.stateT = 0.45;
      e.attackCd = attack.cooldown;
      e.attackKind = null;
      e.anim.name = null;
      e.anim.seq++;
    },
  };
}

export function registerFrostWilds(): void {
  const gl = TUNING.enemies.glinthare;
  registerWild(
    'glinthare',
    provisionalBehaviour(ENEMY_COLORS.glinthare, {
      kind: 'bound',
      telegraph: gl.boundTelegraph,
      radius: gl.boundRadius,
      damage: gl.boundDamage,
      cooldown: gl.attackCooldown,
      burst: 'lightBurst',
      sound: 'lightCast',
    })
  );
  const hu = TUNING.enemies.hushowl;
  registerWild(
    'hushowl',
    provisionalBehaviour(ENEMY_COLORS.hushowl, {
      kind: 'dive',
      telegraph: hu.shadowTime + hu.lockTime,
      radius: hu.diveRadius,
      damage: hu.diveDamage,
      cooldown: hu.attackCooldown,
      burst: 'windBurst',
      sound: 'windCast',
    })
  );
  const ma = TUNING.enemies.mammoss;
  registerWild(
    'mammoss',
    provisionalBehaviour(ENEMY_COLORS.mammoss, {
      kind: 'roll',
      telegraph: ma.rollTime,
      radius: ma.ballWidth + 0.4,
      damage: ma.ballDamage,
      cooldown: ma.attackCooldown,
      burst: 'earthBurst',
      sound: 'earthSlam',
    })
  );
}
