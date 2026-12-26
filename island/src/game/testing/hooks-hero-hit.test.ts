import { describe, expect, it } from 'vitest';
import { damageEnemy } from '../combat.ts';
import type { EnemyState } from '../entities.ts';
import type { Game } from '../sim.ts';
import type { HitInfo, StageRule } from '../stages/types.ts';
import { spawnDummyAt } from './helpers.ts';
import { makeRuleGame } from './hook-game.ts';

class HitRule implements StageRule {
  log: string[] = [];
  last: HitInfo | null = null;
  factor = 1;
  reset(): void {}
  update(): void {}
  onEnemyHit(_game: Game, e: EnemyState, hit: HitInfo): void {
    this.log.push(`enemy:${e.id}:${hit.heroHit}`);
  }
  onHeroHit(_game: Game, e: EnemyState, hit: HitInfo, killed: boolean): void {
    this.last = hit;
    this.log.push(`hero:${e.id}:${killed}`);
  }
  damageFactor(): number {
    return this.factor;
  }
}

describe('onHeroHit hook', () => {
  it('runs once after onEnemyHit, also for a hit that kills or starts wavering', () => {
    const rule = new HitRule();
    const { game, ...rest } = makeRuleGame(rule);
    const h = { game, ...rest };
    const a = spawnDummyAt(h, 'fernhop', 0, 2);
    damageEnemy(game, a, 5, 'fire', 'melee', { heroHit: true, castId: 7, dirX: 0, dirZ: 2 });
    expect(rule.log).toEqual([`enemy:${a.id}:true`, `hero:${a.id}:false`]);
    expect(rule.last).toMatchObject({ castId: 7, heroHit: true, dirZ: 1 });

    rule.log.length = 0;
    const b = spawnDummyAt(h, 'fernhop', 3, 2);
    b.hp = b.maxHp * 0.3;
    damageEnemy(game, b, b.maxHp * 0.1, null, 'melee', { heroHit: true });
    expect(b.wavering).toBe(true);
    expect(rule.log.at(-1)).toBe(`hero:${b.id}:false`);

    rule.log.length = 0;
    const c = spawnDummyAt(h, 'fernhop', -3, 2);
    damageEnemy(game, c, 9999, null, 'melee', { heroHit: true });
    expect(rule.log).toEqual([`hero:${c.id}:true`]);
  });

  it('runs once when the reaction of the hit does the killing', () => {
    const rule = new HitRule();
    const h = makeRuleGame(rule);
    const e = spawnDummyAt(h, 'fernhop', 0, 2);
    e.waverUsed = true;
    e.hp = 6;
    e.mark = 'water';
    e.markT = 5;
    damageEnemy(h.game, e, 5, 'fire', 'melee', { heroHit: true });
    expect(e.state).toBe('dead');
    expect(rule.log.filter((l) => l.startsWith(`hero:${e.id}`))).toEqual([`hero:${e.id}:true`]);
  });

  it('stays silent for burning, allies, reactions and hits that disown the hero', () => {
    const rule = new HitRule();
    const h = makeRuleGame(rule);
    const e = spawnDummyAt(h, 'fernhop', 0, 2);
    e.hp = e.maxHp = 500;
    damageEnemy(h.game, e, 5, null, 'burn');
    damageEnemy(h.game, e, 5, null, 'reaction', { reaction: true });
    damageEnemy(h.game, e, 5, 'light', 'starGuard', { heroHit: true, hitHeroHit: false });
    expect(rule.log.filter((l) => l.startsWith('hero'))).toEqual([]);
    expect(rule.log).toHaveLength(3);
  });
});

describe('ambush damage', () => {
  it('is only a number: no mark, reaction, crit, waver or rule hook', () => {
    const rule = new HitRule();
    rule.factor = 3;
    const h = makeRuleGame(rule);
    const e = spawnDummyAt(h, 'fernhop', 0, 2);
    e.hp = e.maxHp = 100;
    e.mark = 'water';
    e.markT = 5;
    h.game.nextCrit = true;
    const texts: string[] = [];
    h.vfx.damageNumber = (_p, text, style) => void texts.push(`${text}/${style}`);
    const dealt = damageEnemy(h.game, e, 40, 'fire', 'ambush', { floorFrac: 0, knockback: 1 });
    expect(dealt).toBe(40);
    expect(texts).toEqual(['40/ambush']);
    expect(e.mark).toBe('water');
    expect(h.game.nextCrit).toBe(true);
    expect(h.game.stats.reactions).toBe(0);
    expect(h.game.combo).toBe(0);
    expect(rule.log).toEqual([]);
    damageEnemy(h.game, e, 9999, null, 'ambush', { floorFrac: 0 });
    expect(e.wavering).toBe(false);
    expect(e.hp).toBeGreaterThan(0);
  });
});
