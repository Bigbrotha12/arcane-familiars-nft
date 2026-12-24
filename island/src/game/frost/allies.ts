import type { AssistState, EnemyState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import type { Game } from '../sim.ts';
import { TUNING } from '../tuning.ts';
import type { AllyBehaviour } from '../stages/types.ts';
import { dist, yawFromDir } from '../util.ts';
import { damageEnemy, sfx, showDamageNumber } from '../combat.ts';
import { allyColor, allyDamageStyle, chooseAllyTarget, registerAlly } from '../assist.ts';

const ALLY_COLORS: Record<'glinthare' | 'hushowl' | 'mammoss', number> = {
  glinthare: 0xffe08a,
  hushowl: 0x6f8fe0,
  mammoss: 0x8fb35a,
};

function isAliveTarget(e: EnemyState): boolean {
  return e.state !== 'dead' && e.state !== 'purified' && e.state !== 'spawn' && e.graceT <= 0;
}

function makeFrostAlly(
  wild: 'glinthare' | 'hushowl' | 'mammoss',
  role: string,
  burst: 'lightBurst' | 'windBurst' | 'earthBurst'
): AllyBehaviour {
  return {
    color: ALLY_COLORS[wild],
    role,
    hoverY: 0,
    update(game: Game, a: AssistState): void {
      if (a.attackCd > 0) return;
      const target = chooseAllyTarget(game, a);
      if (!target) return;
      const C = TUNING.assist[wild];
      a.attackCd = C.cooldown * (game.boons.has('bramblePact') ? TUNING.boons.brambleCooldownMul : 1);
      if (game.boons.has('bramblePact')) game.boonProc('bramblePact');
      a.attackSeq++;
      a.yaw = yawFromDir(target.x - a.x, target.z - a.z);
      setAnim(a.anim, wild === 'mammoss' ? 'attack1' : 'cast', 0.3);
      sfx(
        game,
        wild === 'hushowl' ? 'windCast' : wild === 'mammoss' ? 'earthSlam' : 'lightCast',
        target.x,
        target.z,
        0.4
      );
      const py = game.world.heightAt(target.x, target.z);
      game.vfx.burst(burst, { x: target.x, y: py + 0.35, z: target.z } as never, {
        radius: C.radius,
        color: allyColor(wild),
      });
      const lvlMul = Math.pow(TUNING.assist.levelDamageScale, a.level - 1);
      const list = game.enemies.slice();
      for (const e of list) {
        if (!isAliveTarget(e)) continue;
        if (dist(e.x, e.z, target.x, target.z) > C.radius + e.radius) continue;
        if (e.wavering && game.enemies.some((o) => o !== e && isAliveTarget(o) && !o.wavering)) continue;
        const dx = e.x - target.x;
        const dz = e.z - target.z;
        const l = Math.hypot(dx, dz) || 1;
        const dealt = damageEnemy(game, e, C.damage * lvlMul, null, 'assist', {
          knockback: 0.4,
          dirX: dx / l,
          dirZ: dz / l,
          silentNumber: true,
          silentSound: true,
          noImpact: true,
          leaveAtOne: e.wavering,
        });
        if (dealt > 0) {
          showDamageNumber(
            game,
            { x: e.x, y: e.y + e.height + 0.35, z: e.z } as never,
            `${Math.round(dealt)}`,
            allyDamageStyle(wild)
          );
        }
        if (wild === 'mammoss' && (e.state as string) !== 'dead' && (e.state as string) !== 'purified') {
          const slow = 'slow' in C ? C.slow : 0;
          const slowTime = 'slowTime' in C ? C.slowTime : 0;
          if (slow > 0 && slowTime > 0) {
            e.slowT = Math.max(e.slowT, slowTime);
            e.slowFactor = Math.min(e.slowFactor, 1 - slow);
          }
        }
      }
    },
  };
}

export function registerFrostAllies(): void {
  registerAlly('glinthare', makeFrostAlly('glinthare', 'Joins you: bounds onto your target', 'lightBurst'));
  registerAlly('hushowl', makeFrostAlly('hushowl', 'Joins you: dives at your target', 'windBurst'));
  registerAlly('mammoss', makeFrostAlly('mammoss', 'Joins you: snowballs and slows', 'earthBurst'));
}
