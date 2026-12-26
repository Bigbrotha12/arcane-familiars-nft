import type { SfxName, VfxName } from '../../core/contracts.ts';
import { allyBehaviour, allyDamageStyle, chooseAllyTarget, registerAlly } from '../assist.ts';
import { damageEnemy, sfx, showDamageNumber } from '../combat.ts';
import type { AssistState, EnemyState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import type { Game } from '../sim.ts';
import type { AllyBehaviour } from '../stages/types.ts';
import { TUNING } from '../tuning.ts';
import { dist, yawFromDir } from '../util.ts';

type ArchiveAllyKind = 'quillcoil' | 'glyphstone' | 'foldwing';

const LOOKS: Record<ArchiveAllyKind, { burst: VfxName; sound: SfxName }> = {
  quillcoil: { burst: 'inkSplash', sound: 'waterCast' },
  glyphstone: { burst: 'fireBurst', sound: 'tabletStamp' },
  foldwing: { burst: 'pageBurst', sound: 'paperFold' },
};

const BURN_TIME = 2;
const BURN_DPS = 6;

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

/** Provisional: strikes its target from where it stands. */
function strikeTarget(game: Game, a: AssistState, kind: ArchiveAllyKind): void {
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
  setAnim(a.anim, 'cast', 0.3);
  sfx(game, LOOKS[kind].sound, x, z, 0.35, 1.1);
  game.vfx.burst(LOOKS[kind].burst, game.tmpVec.set(x, game.world.heightAt(x, z) + 0.35, z), {
    radius: C.radius,
    color: allyBehaviour(kind).color,
  });
  const amount = C.damage * Math.pow(TUNING.assist.levelDamageScale, a.level - 1);
  for (const e of game.enemies.slice()) {
    if (!isAliveTarget(e) || dist(e.x, e.z, x, z) > C.radius + e.radius) continue;
    if (e.wavering && game.enemies.some((o) => o !== e && isAliveTarget(o) && !o.wavering)) continue;
    const dx = e.x - a.x;
    const dz = e.z - a.z;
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

const ally = (kind: ArchiveAllyKind, color: number, role: string, hoverY: number): AllyBehaviour => ({
  color,
  role,
  hoverY,
  update: (game, a) => strikeTarget(game, a, kind),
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
