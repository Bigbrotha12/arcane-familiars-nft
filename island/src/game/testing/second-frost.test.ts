import { describe, expect, it } from 'vitest';
import {
  FIRE_WARMTH,
  FROST_CURIO,
  FROST_FIRES,
  FROST_ISLET_DEFS,
  FROST_LANDMARK_COLLIDERS,
  FROST_ROCKS,
} from '../../world/frost/layout.ts';
import { createInputFrame } from '../entities.ts';
import { queenStruck } from '../frost/queen.ts';
import { QUEEN_TUNING } from '../frost/tuning-enemies.ts';
import { getBlizzardRule } from '../second/blizzard-rule.ts';
import { BLIZZARD, SECOND_QUEEN } from '../second/tuning.ts';
import { Game } from '../sim.ts';
import { SECOND_FROST } from '../stages/second-frost.ts';
import { HERO_ORDER } from '../tuning.ts';
import { dist } from '../util.ts';
import { plainStats, step } from './helpers.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';

const DT = 1 / 60;

function makeStorm(islet = 1) {
  const audio = createStubAudio();
  const game = new Game(
    { world: createStubWorld(SECOND_FROST.layout), vfx: createStubVfx(), audio, stage: createStubStage() },
    5,
    HERO_ORDER,
    SECOND_FROST
  );
  plainStats(game);
  game.frame = createInputFrame();
  game.placeAtIslet(islet);
  const rule = getBlizzardRule(game)!;
  const hero = game.activeHero();
  const fires = rule.fires.filter((f) => f.islet === islet);
  const stand = (p: { x: number; z: number }) => {
    hero.x = p.x;
    hero.z = p.z;
  };
  const tick = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) rule.update(game, DT);
  };
  /** A blizzard that has just broken, with the hero far from every fire. */
  const storm = () => {
    game.director.state = 'combat';
    tick(0.02);
    rule.warnStorm(game, 0.1);
    tick(0.15);
    expect(rule.blizzard.state).toBe('blow');
    expect(rule.fireAt(hero.x, hero.z)).toBeNull();
  };
  return { game, audio, rule, hero, fires, stand, tick, storm };
}

describe('the camp fires', () => {
  it('burn clear of rocks, landmarks, curios and the middle', () => {
    for (const islet of [1, 2, 3, 4]) {
      const def = FROST_ISLET_DEFS[islet]!;
      expect(FROST_FIRES[islet]!.length).toBe(islet === 4 ? QUEEN_TUNING.winter.spots : 2);
      for (const f of FROST_FIRES[islet]!) {
        const d = dist(f.x, f.z, def.x, def.z);
        expect(d).toBeGreaterThan(FIRE_WARMTH + 2);
        expect(d + FIRE_WARMTH).toBeLessThan(def.radius * 0.8);
        for (const c of [...FROST_ROCKS, ...FROST_LANDMARK_COLLIDERS])
          expect(dist(f.x, f.z, c.x, c.z) - c.r, `island ${islet}`).toBeGreaterThan(1.4);
        for (const c of FROST_CURIO) expect(dist(f.x, f.z, c.x, c.z)).toBeGreaterThan(3);
      }
    }
  });
});

describe('the blizzard', () => {
  it('warns, blows and drops, on a clock of its own', () => {
    const h = makeStorm();
    h.game.director.state = 'combat';
    h.tick(BLIZZARD.firstAfter + 0.1);
    expect(h.rule.blizzard.state).toBe('warn');
    expect(h.audio.played.some((p) => p.name === 'whiteout')).toBe(true);
    h.tick(1);
    expect(h.rule.chill[0]).toBe(0);
    h.tick(BLIZZARD.warn - 1);
    expect(h.rule.blizzard.state).toBe('blow');
    h.stand(h.fires[0]!);
    h.tick(BLIZZARD.blow);
    expect(h.rule.blizzard.state).toBe('calm');
    h.tick(BLIZZARD.every[0] + 0.1);
    expect(h.rule.blizzard.state).toBe('warn');
  });

  it('freezes a hero who stands still, never to the end, and lets go again', () => {
    const h = makeStorm();
    h.storm();
    h.tick(BLIZZARD.freezeAfter - 0.3);
    expect(h.rule.frozenT).toBe(0);
    h.hero.hp = h.hero.maxHp * BLIZZARD.floor + 1;
    h.tick(0.4);
    expect(h.rule.frozenT).toBeGreaterThan(0);
    expect(h.hero.hp).toBeCloseTo(h.hero.maxHp * BLIZZARD.floor, 5);
    h.tick(BLIZZARD.frozenTime);
    expect(h.rule.frozenT).toBe(0);
    expect(h.rule.chill[0]).toBe(0);
    h.tick(BLIZZARD.frozenRest - 0.3);
    expect(h.rule.chill[0]).toBe(0);
  });

  it('spares a hero on the move, and one with a charge has longer', () => {
    const h = makeStorm();
    h.storm();
    h.hero.vx = h.hero.speed;
    h.tick(4);
    expect(h.rule.chill[0]).toBe(0);
    h.hero.vx = 0;
    h.hero.charging = true;
    h.tick(BLIZZARD.freezeAfter * 1.5);
    expect(h.rule.frozenT).toBe(0);
    expect(h.rule.chill[0]).toBeCloseTo(0.75, 1);
  });

  it('holds a frozen hero until it is shaken off, struck or swapped', () => {
    const freeze = () => {
      const h = makeStorm();
      // No wave runs here, so the director would end the fight and the storm with it.
      h.game.director.update = () => {};
      h.storm();
      h.tick(BLIZZARD.freezeAfter + 0.05);
      expect(h.rule.frozenT).toBeGreaterThan(0);
      return h;
    };
    const held = freeze();
    expect(held.rule.urgentHint(held.game)).toContain('Frozen');
    held.game.frame.moveX = 1;
    const { x } = held.hero;
    step(held.game, 0.5);
    expect(held.hero.x).toBe(x);

    const pressed = freeze();
    for (let i = 0; i < 6; i++) {
      pressed.game.frame.attackPressed = true;
      pressed.game.stepFixed(DT);
      pressed.game.frame.attackPressed = false;
      pressed.game.stepFixed(DT);
    }
    expect(pressed.rule.frozenT).toBeLessThan(BLIZZARD.frozenTime - 6 * BLIZZARD.pressBreaks + 0.1);

    const struck = freeze();
    struck.game.stats.hurtCount++;
    struck.tick(0.05);
    expect(struck.rule.frozenT).toBe(0);

    const swapped = freeze();
    swapped.game.frame.swapPressed = true;
    swapped.game.stepFixed(DT);
    swapped.game.frame.swapPressed = false;
    step(swapped.game, 0.1);
    expect(swapped.game.activeHero()).not.toBe(swapped.hero);
    expect(swapped.rule.frozenT).toBe(0);
    expect(swapped.rule.chill[0]).toBe(0);
  });

  it('a fire keeps a hero warm until it has burnt down, and a combo lights it again', () => {
    const h = makeStorm();
    const [fire] = h.fires as [(typeof h.fires)[0]];
    h.storm();
    h.stand(fire);
    h.tick(BLIZZARD.fuel - 0.2);
    expect(h.rule.chill[0]).toBe(0);
    expect(fire.lit).toBe(true);
    h.tick(0.4);
    expect(fire.lit).toBe(false);
    expect(h.rule.chill[0]).toBeGreaterThan(0);
    h.rule.onReaction(h.game, fire.x + BLIZZARD.comboReach + 1, fire.z);
    expect(fire.lit).toBe(false);
    h.rule.onReaction(h.game, fire.x + 2, fire.z);
    expect(fire.lit).toBe(true);
    expect(fire.fuel).toBe(1);
  });

  it('only a fire strike lights a fire', () => {
    const h = makeStorm();
    const [fire] = h.fires as [(typeof h.fires)[0]];
    const hit = { heroHit: true, heavy: false, ability: false, dirX: 1, dirZ: 0, castId: 1 };
    fire.lit = false;
    fire.fuel = 0;
    const element = h.hero.element;
    h.hero.element = 'water';
    h.rule.onStrike(h.game, fire.x, fire.z, 1, 5, hit);
    expect(fire.lit).toBe(false);
    h.hero.element = 'fire';
    h.rule.onStrike(h.game, fire.x, fire.z, 1, 5, hit);
    expect(fire.lit).toBe(true);
    h.hero.element = element;
  });

  it('a fire that went out catches again in the calm', () => {
    const h = makeStorm();
    const [fire] = h.fires as [(typeof h.fires)[0]];
    fire.lit = false;
    fire.fuel = 0;
    h.tick(BLIZZARD.regrow * BLIZZARD.catchAt - 0.2);
    expect(fire.lit).toBe(false);
    h.tick(0.4);
    expect(fire.lit).toBe(true);
  });

  it('keeps frozen foes frozen while it blows', () => {
    const h = makeStorm();
    const e = h.game.spawnEnemy('fernhop', h.hero.x + 6, h.hero.z);
    Object.assign(e, { graceT: 0, state: 'circle' });
    h.storm();
    h.stand(h.fires[1]!);
    expect(h.rule.freezeEnemy(h.game, e, 1)).toBe(true);
    h.tick(3);
    expect(e.state).toBe('frozen');
    h.rule.breakStorm(h.game);
    h.tick(1.1);
    expect(e.state).not.toBe('frozen');
  });

  it('no wind of the regular peak blows across it', () => {
    const h = makeStorm(2);
    h.storm();
    h.rule.startSigh(h.game, 1, 0);
    expect(h.rule.sigh.state).toBe('idle');
    h.rule.breakStorm(h.game);
    h.rule.startSigh(h.game, 1, 0);
    expect(h.rule.sigh.state).toBe('warn');
  });

  it('drops when the island is won, and a new run starts warm', () => {
    const h = makeStorm();
    h.storm();
    h.game.director.state = 'idle' as never;
    h.tick(0.05);
    expect(h.rule.blizzard.state).toBe('calm');
    h.storm();
    h.tick(1);
    h.rule.reset(h.game);
    expect(h.rule.blizzard.state).toBe('calm');
    expect(h.rule.chill).toEqual([0, 0, 0]);
    expect(h.rule.fires.every((f) => f.lit && f.fuel === 1)).toBe(true);
  });
});

describe('the Queen in the blizzard', () => {
  const makeBoss = () => {
    const h = makeStorm(4);
    h.game.prepareIsletCombat(4);
    h.game.director.startBoss(h.game);
    h.game.noHeroDown = true;
    const boss = h.game.boss!;
    step(h.game, QUEEN_TUNING.introTime + 0.1);
    return { ...h, boss };
  };
  const makeCall = () => {
    const h = makeBoss();
    for (let i = 0; i < 60 * 60 && h.boss.attackKind !== 'stormCall'; i++) h.game.stepFixed(DT);
    expect(h.boss.attackKind).toBe('stormCall');
    expect(h.rule.blizzard.state).toBe('warn');
    expect(h.rule.urgentHint(h.game)).toContain('Slide ice');
    return h;
  };

  it('is hardier, calls the storm with ice at hand, and it puts out every fire', () => {
    const h = makeCall();
    expect(h.boss.maxHp).toBe(Math.round(QUEEN_TUNING.hp * SECOND_QUEEN.hpMul));
    expect(h.rule.blocks.some((b) => b.kind === 'sentinel')).toBe(true);
    step(h.game, SECOND_QUEEN.call.telegraph + 0.05);
    expect(h.rule.blizzard.state).toBe('blow');
    expect(h.fires.every((f) => !f.lit)).toBe(true);
    step(h.game, BLIZZARD.blow + BLIZZARD.regrow * BLIZZARD.catchAt + 0.2);
    expect(h.rule.storms).toBe(1);
    expect(h.fires.every((f) => f.lit)).toBe(true);
  });

  it('ice that strikes her breaks the call', () => {
    const h = makeCall();
    queenStruck(h.game, 'sentinel', h.boss.x, h.boss.z);
    expect(h.boss.state).toBe('stunned');
    step(h.game, SECOND_QUEEN.call.telegraph);
    expect(h.rule.storms).toBe(0);
    expect(h.rule.blizzard.state).toBe('calm');
    expect(h.fires.every((f) => f.lit)).toBe(true);
  });

  it('her Long Winter spares the fires, which all burn for it', () => {
    const h = makeBoss();
    for (const f of h.fires) {
      f.lit = false;
      f.fuel = 0;
    }
    h.boss.phase = 3;
    h.boss.hp = h.boss.maxHp * 0.2;
    for (let i = 0; i < 60 * 30 && h.boss.attackKind !== 'winter'; i++) h.game.stepFixed(DT);
    expect(h.boss.attackKind).toBe('winter');
    const { spots } = (h.boss as unknown as { winter: { spots: { x: number; z: number; r: number }[] } }).winter;
    expect(spots.map((s) => [s.x, s.z, s.r])).toEqual(h.fires.map((f) => [f.x, f.z, FIRE_WARMTH]));
    expect(h.fires.every((f) => f.lit)).toBe(true);
    expect(h.rule.blizzard.state).toBe('calm');
  });
});
