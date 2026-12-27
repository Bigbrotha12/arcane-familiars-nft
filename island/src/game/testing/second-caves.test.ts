import { describe, expect, it } from 'vitest';
import { damageEnemy } from '../combat.ts';
import { registerCaveFamiliars } from '../caves/enemies.ts';
import { WARDEN_TUNING } from '../caves/tuning-enemies.ts';
import { createInputFrame } from '../entities.ts';
import { getDarkRule } from '../second/dark-rule.ts';
import { DARK, SECOND_WARDEN } from '../second/tuning.ts';
import { Game } from '../sim.ts';
import { SECOND_CAVES } from '../stages/second-caves.ts';
import { HERO_ORDER } from '../tuning.ts';
import { hitEnemy, plainStats, step } from './helpers.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';

registerCaveFamiliars();

const DT = 1 / 60;

function makeDark(islet = 1) {
  const world = createStubWorld(SECOND_CAVES.layout);
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const game = new Game({ world, vfx, audio, stage: createStubStage() }, 5, HERO_ORDER, SECOND_CAVES);
  plainStats(game);
  game.frame = createInputFrame();
  game.placeAtIslet(islet);
  const rule = getDarkRule(game)!;
  const at = game.isletCenter(islet);
  const crystals = rule.crystals.filter((c) => c.islet === islet);
  const hero = game.activeHero();
  const stand = (p: { x: number; z: number }) => {
    hero.x = p.x;
    hero.z = p.z;
  };
  const tick = (seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) rule.update(game, DT);
  };
  /** A foe that does nothing. */
  const foe = (x: number, z: number) => {
    const e = game.spawnEnemy('geodig', x, z);
    Object.assign(e, { graceT: 0, state: 'stunned', stunT: 999, hp: 5000, maxHp: 5000, waverUsed: true });
    return e;
  };
  stand(at);
  tick(DT);
  return { game, world, vfx, audio, rule, at, crystals, hero, stand, tick, foe };
}

describe('the light in the second Caves', () => {
  it('is only round the hero until a crystal wakes', () => {
    const h = makeDark();
    const [c] = h.crystals;
    expect(h.rule.isDark(h.at.x, h.at.z)).toBe(false);
    expect(h.rule.isDark(c!.x, c!.z)).toBe(true);
    h.stand(c!);
    h.tick(0.1);
    h.stand({ x: h.at.x * 2 - c!.x, z: h.at.z * 2 - c!.z });
    h.tick(0.1);
    expect(h.rule.isDark(c!.x, c!.z)).toBe(false);
  });

  it('a crystal burns out under a waiting hero, sleeps, and wakes again', () => {
    const h = makeDark();
    const c = h.crystals[0]!;
    h.stand(c);
    h.tick(DARK.burn - 0.5);
    expect(c.lit).toBeGreaterThan(0);
    h.tick(1);
    expect(c.lit).toBe(0);
    expect(c.asleep).toBe(true);
    expect(h.rule.unlitCrystalNear(c.x, c.z, 1)).toBeNull();
    h.rule.onStrike(h.game, c.x, c.z, 1);
    h.tick(DARK.rest - 1);
    expect(c.lit).toBe(0);
    h.tick(1);
    expect(c.lit).toBeGreaterThan(0);
  });

  it('a combo leaves a spark for a while, and never more lights than the world can show', () => {
    const h = makeDark();
    const spot = { x: h.at.x + 9, z: h.at.z };
    expect(h.rule.isDark(spot.x, spot.z)).toBe(true);
    h.rule.onReaction(h.game, spot.x, spot.z, 'fire');
    h.rule.onReaction(h.game, spot.x + 0.5, spot.z, 'fire');
    h.tick(0.1);
    expect(h.rule.sparks).toHaveLength(1);
    expect(h.rule.isDark(spot.x, spot.z)).toBe(false);
    h.tick(DARK.sparkTime);
    expect(h.rule.isDark(spot.x, spot.z)).toBe(true);
    for (const islet of [1, 2, 3, 4]) h.rule.onArenaCleared(h.game, islet);
    for (let i = 0; i < 9; i++) h.rule.onReaction(h.game, h.at.x + i * 3, h.at.z, 'fire');
    h.tick(0.1);
    expect(h.rule.sparks).toHaveLength(DARK.maxSparks);
    expect(h.rule.lights).toHaveLength(8);
  });

  it('foes in the dark take less and are picked later', () => {
    const h = makeDark();
    const near = h.foe(h.at.x + 1, h.at.z);
    const far = h.foe(h.at.x + 9, h.at.z);
    const lit = damageEnemy(h.game, near, 100, null, 'test');
    expect(damageEnemy(h.game, far, 100, null, 'test')).toBeCloseTo(lit * DARK.foeFactor, 0);
    expect(h.rule.aimBias(h.game, near)).toBe(0);
    expect(h.rule.aimBias(h.game, far)).toBeGreaterThan(0);
  });

  it('a won island keeps its light', () => {
    const h = makeDark();
    h.rule.onArenaCleared(h.game, 1);
    h.tick(60);
    expect(h.crystals.every((c) => c.lit > 0.9)).toBe(true);
  });

  it('starts over dark', () => {
    const h = makeDark();
    h.rule.onArenaCleared(h.game, 1);
    h.rule.onReaction(h.game, 0, 0, 'fire');
    h.rule.reset(h.game);
    expect(h.rule.sparks).toHaveLength(0);
    expect(h.rule.crystals.every((c) => c.lit === 0 && !c.asleep)).toBe(true);
  });
});

describe('the Warden with the lights out', () => {
  const makeSnuff = () => {
    const h = makeDark(4);
    h.game.prepareIsletCombat(4);
    h.game.director.startBoss(h.game);
    h.game.noHeroDown = true;
    const boss = h.game.boss!;
    step(h.game, WARDEN_TUNING.introTime + 0.1);
    // Lights that do not burn down by themselves, so only he can put them out.
    h.rule.onArenaCleared(h.game, 4);
    const target = h.crystals[0]!;
    for (let i = 0; i < 60 * 90 && boss.attackKind !== 'snuff'; i++) {
      h.hero.hp = h.hero.maxHp;
      h.game.stepFixed(DT);
    }
    expect(boss.attackKind).toBe('snuff');
    return { ...h, boss, target };
  };

  it('freed, he gets all his lights back', () => {
    const h = makeDark(4);
    const nights: number[] = [];
    h.world.setNight = (amount) => nights.push(amount);
    h.rule.onBossFreed(h.game);
    expect(nights).toEqual([0]);
    expect(h.rule.isDark(h.at.x + 20, h.at.z)).toBe(false);
  });

  it('is hardier', () => {
    const { boss } = makeSnuff();
    expect(boss.maxHp).toBe(Math.round(WARDEN_TUNING.hp * SECOND_WARDEN.hpMul));
  });

  it('puts the lit crystals out and hurts whoever stands beside them', () => {
    const h = makeSnuff();
    h.stand(h.target);
    h.hero.hp = h.hero.maxHp;
    h.hero.invuln = 0;
    h.game.noHeroDown = false;
    for (let i = 0; i < SECOND_WARDEN.snuff.telegraph * 60 + 2; i++) {
      h.stand(h.target);
      h.game.stepFixed(DT);
    }
    expect(h.target.lit).toBe(0);
    expect(h.target.asleep).toBe(true);
    expect(h.game.stats.damageTakenBySource.snuff).toBeGreaterThan(0);
    expect(h.audio.played.some((p) => p.name === 'lightsOut')).toBe(true);
  });

  it('a combo on him breaks it, and the lights stay on', () => {
    const h = makeSnuff();
    hitEnemy(h as never, h.boss, 'fire', 5);
    hitEnemy(h as never, h.boss, 'water', 5);
    expect(h.boss.state).toBe('stunned');
    step(h.game, 0.5);
    expect(h.target.lit).toBeGreaterThan(0);
    expect(h.audio.played.some((p) => p.name === 'lightsOut')).toBe(false);
  });
});
