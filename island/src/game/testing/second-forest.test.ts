import { describe, expect, it } from 'vitest';
import { FOREST_ISLET_DEFS, insideIslet } from '../../world/forest/layout.ts';
import { createInputFrame } from '../entities.ts';
import type { MoonthiefBoss } from '../forest/moonthief.ts';
import { MOONTHIEF_TUNING } from '../forest/tuning-enemies.ts';
import { HUNT_HINTS, getHuntRule } from '../second/hunt-rule.ts';
import { HUNT, SECOND_THIEF } from '../second/tuning.ts';
import { Game } from '../sim.ts';
import { SECOND_FOREST } from '../stages/second-forest.ts';
import type { HitInfo } from '../stages/types.ts';
import { HERO_ORDER } from '../tuning.ts';
import { dist } from '../util.ts';
import { plainStats, step } from './helpers.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';

const DT = 1 / 60;
const BLOW: HitInfo = { heroHit: true, heavy: false, ability: false, dirX: 0, dirZ: 1, castId: 0 };

function makeHunt(islet = 1) {
  const audio = createStubAudio();
  const game = new Game(
    { world: createStubWorld(SECOND_FOREST.layout), vfx: createStubVfx(), audio, stage: createStubStage() },
    5,
    HERO_ORDER,
    SECOND_FOREST
  );
  plainStats(game);
  game.frame = createInputFrame();
  game.placeAtIslet(islet);
  const rule = getHuntRule(game)!;
  const hero = game.activeHero();
  const tick = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) rule.update(game, DT);
  };
  const until = (done: () => boolean, seconds = 20) => {
    for (let i = 0; i < seconds * 60 && !done(); i++) rule.update(game, DT);
    expect(done()).toBe(true);
  };
  /** A shadow that hunts, this far north of the hero. */
  const hunter = (away = 6) => {
    rule.raiseHunter(game, hero.x, hero.z - away);
    const h = rule.hunters.at(-1)!;
    until(() => h.state === 'hunt');
    return h;
  };
  /** The hero stands in an open shade and is hidden. */
  const hide = () => {
    rule.openShade(game, hero.x, hero.z, 'kit');
    until(() => rule.hide.state === 'hidden');
  };
  return { game, audio, rule, hero, tick, until, hunter, hide };
}

describe('the shadows that hunt', () => {
  it('rise one after another inside the clearing, never more than the island allows', () => {
    for (const islet of [1, 2, 3]) {
      const h = makeHunt(islet);
      h.game.god = true;
      h.game.director.state = 'combat';
      h.tick(HUNT.firstAfter - 0.2);
      expect(h.rule.hunters).toHaveLength(0);
      let most = 0;
      for (let i = 0; i < 40 * 60; i++) {
        const before = h.rule.risen;
        h.rule.update(h.game, DT);
        most = Math.max(most, h.rule.hunters.filter((x) => x.state !== 'gone').length);
        if (h.rule.risen === before) continue;
        const s = h.rule.hunters.at(-1)!;
        expect(insideIslet(islet, s.x, s.z)).toBe(true);
        expect(dist(s.x, s.z, h.hero.x, h.hero.z)).toBeGreaterThan(4);
      }
      expect(h.rule.risen).toBeGreaterThanOrEqual(most);
      expect(most).toBe(HUNT.most[islet - 1]);
      expect(h.audio.played.some((p) => p.name === 'shadowHunt')).toBe(true);
    }
  });

  it('comes after the hero, warns, and bites the marked circle', () => {
    const h = makeHunt();
    const s = h.hunter();
    h.until(() => s.state === 'rear');
    const hp = h.hero.hp;
    h.tick(HUNT.rearTime - 0.1);
    expect(h.hero.hp).toBe(hp);
    h.tick(0.15);
    expect(h.hero.hp).toBeCloseTo(hp - HUNT.damage, 5);
    expect(h.rule.bites).toBe(1);
    expect(s.state).toBe('gone');
    h.tick(HUNT.fade + 0.1);
    expect(h.rule.hunters).toHaveLength(0);
  });

  it('is slower than every familiar for the first seconds', () => {
    const h = makeHunt();
    const s = h.hunter(8);
    const z = s.z;
    h.tick(1);
    expect(s.z - z).toBeLessThan(5.6);
    expect(s.z - z).toBeGreaterThan(4);
  });

  it('lies still after a miss, and a strike then turns it into shade', () => {
    const h = makeHunt();
    const s = h.hunter();
    h.until(() => s.state === 'rear');
    h.hero.x += HUNT.biteRadius + 2;
    h.until(() => s.state === 'dazed');
    expect(h.rule.aimProps(h.game)).toHaveLength(1);
    h.tick(0.2);
    expect(h.rule.onStrike(h.game, s.x, s.z, 1, 10, { ...BLOW, heroHit: false })).toBe(false);
    expect(h.rule.onStrike(h.game, s.x, s.z, 1, 10, BLOW)).toBe(true);
    expect(s.state).toBe('gone');
    expect(h.rule.shades.some((x) => x.kind === 'kit' && dist(x.x, x.z, s.x, s.z) < 3)).toBe(true);
    expect(h.rule.aimProps(h.game)).toHaveLength(0);
    expect(h.rule.hintSteps()[2]!.done).toBe(true);
  });

  it('hunts on when nobody strikes it in time', () => {
    const h = makeHunt();
    const s = h.hunter();
    h.until(() => s.state === 'rear');
    h.hero.x += 8;
    h.until(() => s.state === 'dazed');
    h.tick(HUNT.dazed + 0.05);
    expect(s.state).toBe('hunt');
  });

  it('only light stops one on the move', () => {
    const h = makeHunt();
    const s = h.hunter();
    h.game.activeIndex = HERO_ORDER.indexOf('cinderKit');
    expect(h.rule.onStrike(h.game, s.x, s.z, 1, 10, BLOW)).toBe(false);
    expect(s.state).toBe('hunt');
    h.game.activeIndex = HERO_ORDER.indexOf('cometPup');
    expect(h.game.activeHero().element).toBe('light');
    expect(h.rule.onStrike(h.game, s.x, s.z, 1, 10, BLOW)).toBe(true);
    expect(s.state).toBe('dazed');
    // The rest of the same swing does not burst it as well.
    h.rule.onStrike(h.game, s.x, s.z, 1, 10, BLOW);
    expect(s.state).toBe('dazed');
  });

  it('leaves with the fight, and a new run starts without any', () => {
    const h = makeHunt();
    h.hunter();
    h.rule.onArenaCleared(h.game, 1);
    expect(h.rule.hunters.every((s) => s.state === 'gone')).toBe(true);
    h.hunter();
    h.rule.reset(h.game);
    expect(h.rule.hunters).toHaveLength(0);
    expect(h.rule.risen).toBe(0);
  });
});

describe('shade without a moon', () => {
  it('hides nobody for long', () => {
    const h = makeHunt();
    h.hide();
    h.tick(HUNT.hideTime - 0.1);
    expect(h.rule.hide.state).toBe('hidden');
    h.tick(0.15);
    expect(h.rule.hide.state).toBe('lockout');
  });

  it('makes a shadow search, and give up before the shade is used up', () => {
    const h = makeHunt();
    const s = h.hunter();
    h.hide();
    h.tick(0.05);
    expect(s.state).toBe('sniff');
    h.tick(HUNT.giveUp + 0.05);
    expect(s.state).toBe('gone');
    expect(h.rule.hide.state).toBe('hidden');
    expect(h.rule.hintSteps()[0]!.done).toBe(true);
    expect(h.rule.scattered).toBe(0);
  });

  it('finds the hero again who comes out too soon', () => {
    const h = makeHunt();
    const s = h.hunter();
    h.hide();
    h.tick(0.3);
    h.rule.burstAllShades(h.game);
    h.tick(0.05);
    expect(s.state).toBe('hunt');
  });

  it('an ambush throws the shadows around at whoever it struck', () => {
    const h = makeHunt();
    h.rule.raiseHunter(h.game, h.hero.x, h.hero.z - 6);
    const far = h.hunter();
    const near = h.rule.hunters[0]!;
    expect(near.state).toBe('hunt');
    const foe = h.game.spawnEnemy('fernhop', h.hero.x + 2, h.hero.z);
    foe.graceT = 0;
    foe.state = 'idle';
    foe.maxHp = foe.hp = 5000;
    near.x = h.hero.x - 5;
    near.z = h.hero.z;
    far.x = h.hero.x + HUNT.gather + 6;
    far.z = h.hero.z;
    h.hide();
    h.rule.onHeroCast(h.game, h.hero, 77, 'attack');
    h.rule.onHeroHit(h.game, foe, { ...BLOW, castId: 77 }, false);
    const before = foe.hp;
    h.tick(0.02);
    expect(near.state).toBe('gone');
    expect(near.burst).toBe(true);
    expect(far.state).not.toBe('gone');
    expect(before - foe.hp).toBeGreaterThan(HUNT.gatherDamage);
    expect(h.rule.scattered).toBe(1);
    expect(h.rule.hintSteps()[1]!.done).toBe(true);
  });

  it('has no searching ring of light, and hints that fit a phone', () => {
    const h = makeHunt(3);
    h.game.god = true;
    h.game.director.state = 'combat';
    for (let i = 0; i < 30 * 60; i++) {
      h.rule.update(h.game, DT);
      expect(h.rule.gaze.state).toBe('idle');
    }
    for (const line of HUNT_HINTS) expect(line.length).toBeLessThanOrEqual(75);
  });
});

describe('the Moonthief in three places', () => {
  const makeTrick = () => {
    const h = makeHunt(4);
    h.game.prepareIsletCombat(4);
    h.game.director.startBoss(h.game);
    h.game.noHeroDown = true;
    const boss = h.game.boss as MoonthiefBoss;
    for (let i = 0; i < 60 * 90 && boss.trick.state !== 'stand'; i++) h.game.stepFixed(DT);
    expect(boss.trick.state).toBe('stand');
    return { ...h, boss };
  };

  it('is hardier, and stands around the hero on good ground', () => {
    const h = makeTrick();
    expect(h.boss.maxHp).toBe(Math.round(MOONTHIEF_TUNING.hp * SECOND_THIEF.hpMul));
    expect(h.boss.trick.copies).toHaveLength(2);
    expect(h.rule.urgentHint(h.game)).toContain('moon');
    const all = [h.boss, ...h.boss.trick.copies];
    for (const s of all) {
      expect(insideIslet(4, s.x, s.z)).toBe(true);
      expect(dist(s.x, s.z, h.hero.x, h.hero.z)).toBeGreaterThan(3.5);
      expect(dist(s.x, s.z, FOREST_ISLET_DEFS[4]!.x, FOREST_ISLET_DEFS[4]!.z)).toBeLessThan(
        FOREST_ISLET_DEFS[4]!.radius
      );
    }
    expect(dist(all[1]!.x, all[1]!.z, all[2]!.x, all[2]!.z)).toBeGreaterThan(SECOND_THIEF.trick.apart);
    expect(h.boss.y).toBe(0);
    expect(h.boss.invulnT).toBe(0);
  });

  it('a strike at the one with the moon ends it and stuns him', () => {
    const h = makeTrick();
    h.rule.raiseHunter(h.game, h.hero.x, h.hero.z - 5);
    h.rule.onHeroHit(h.game, h.boss, BLOW, false);
    expect(h.boss.state).toBe('stunned');
    expect(h.boss.moon01).toBe(0);
    expect(h.boss.trick.state).toBe('none');
    expect(h.rule.found).toBe(1);
    expect(h.rule.hunters.every((s) => s.state === 'gone')).toBe(true);
    step(h.game, SECOND_THIEF.trick.brokenStun + 0.2);
    expect(h.boss.state).not.toBe('stunned');
  });

  it('a strike at a false one lets a shadow loose', () => {
    const h = makeTrick();
    const [copy] = h.boss.trick.copies;
    const before = h.rule.risen;
    expect(h.rule.aimProps(h.game)).toHaveLength(2);
    expect(h.rule.onStrike(h.game, copy!.x, copy!.z, 1, 10, BLOW)).toBe(true);
    expect(copy!.alive).toBe(false);
    expect(h.rule.risen).toBe(before + 1);
    expect(h.boss.trick.state).toBe('stand');
    expect(h.rule.aimProps(h.game)).toHaveLength(1);
  });

  it('nobody found him: briars burst for each that still stands', () => {
    const h = makeTrick();
    h.boss.trick.copies[0]!.alive = false;
    step(h.game, SECOND_THIEF.trick.stand + 0.05);
    expect(h.boss.trick.state).toBe('none');
    const seen = new Set<number>();
    for (let i = 0; i < 120; i++) {
      h.game.stepFixed(DT);
      for (const b of h.rule.briars) seen.add(b.id);
    }
    expect(seen.size).toBe(2);
  });

  it('comes to an end when he is freed', () => {
    const h = makeTrick();
    h.game.stageDef.boss.onFreed?.(h.game, h.boss);
    expect(h.boss.trick.state).toBe('none');
    expect(h.rule.aimProps(h.game)).toHaveLength(0);
  });
});
