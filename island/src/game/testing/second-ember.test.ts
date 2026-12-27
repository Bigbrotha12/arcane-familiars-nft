import { describe, expect, it } from 'vitest';
import { EMBER_CHANNELS, EMBER_ISLET_DEFS, EMBER_STONES, channelDistance } from '../../world/ember/layout.ts';
import { createEmberProps } from '../../world/ember/props.ts';
import { createInputFrame } from '../entities.ts';
import { TITAN_TUNING } from '../ember/tuning-enemies.ts';
import { getTideRule } from '../second/tide-rule.ts';
import { LAVA_TIDE, SECOND_TITAN } from '../second/tuning.ts';
import { Game } from '../sim.ts';
import { SECOND_EMBER } from '../stages/second-ember.ts';
import { HERO_ORDER, TUNING } from '../tuning.ts';
import { dist } from '../util.ts';
import { plainStats, step } from './helpers.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';

const DT = 1 / 60;

function makeTide(islet = 1) {
  const audio = createStubAudio();
  const game = new Game(
    { world: createStubWorld(SECOND_EMBER.layout), vfx: createStubVfx(), audio, stage: createStubStage() },
    5,
    HERO_ORDER,
    SECOND_EMBER
  );
  plainStats(game);
  game.frame = createInputFrame();
  game.placeAtIslet(islet);
  const rule = getTideRule(game)!;
  const at = game.isletCenter(islet);
  const pools = rule.pools.map((p, index) => ({ p, index })).filter(({ p }) => p.islet === islet);
  const hero = game.activeHero();
  const stand = (p: { x: number; z: number }) => {
    hero.x = p.x;
    hero.z = p.z;
  };
  const tick = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) rule.update(game, DT);
  };
  /** A full flood, just risen. */
  const flood = () => {
    game.director.state = 'combat';
    rule.callTide(game);
    tick(LAVA_TIDE.rise + 0.1);
    expect(rule.tide.state).toBe('high');
  };
  const [stone] = EMBER_STONES[islet]!;
  return { game, audio, rule, at, pools, hero, stand, tick, flood, stone: stone! };
}

describe('the raised stones', () => {
  it('keep clear of pools, streams, props and the shore', () => {
    const { colliders } = createEmberProps(EMBER_ISLET_DEFS, 'high');
    const { rule } = makeTide();
    for (const islet of [1, 2, 3, 4]) {
      for (const s of EMBER_STONES[islet]!) {
        const def = EMBER_ISLET_DEFS[islet]!;
        const at = `island ${islet} stone ${(s.x - def.x).toFixed(1)}, ${(s.z - def.z).toFixed(1)}`;
        expect(dist(s.x, s.z, def.x, def.z), at).toBeLessThan(def.radius * 0.7);
        for (const p of rule.pools) expect(dist(s.x, s.z, p.x, p.z) - p.r - s.r, `${at} pool`).toBeGreaterThan(0.8);
        for (const c of EMBER_CHANNELS[islet]!)
          expect(channelDistance(c, s.x, s.z) - c.w / 2 - s.r, `${at} stream`).toBeGreaterThan(0.2);
        for (const c of colliders) expect(dist(s.x, s.z, c.x, c.z) - c.r - s.r, `${at} prop`).toBeGreaterThan(0.2);
      }
    }
  });
});

describe('the lava tide', () => {
  it('warns, rises, stands and runs off, on a clock of its own', () => {
    const h = makeTide();
    h.game.director.state = 'combat';
    h.tick(LAVA_TIDE.firstAfter + 0.1);
    expect(h.rule.tide.state).toBe('warn');
    expect(h.audio.played.some((p) => p.name === 'lavaTide')).toBe(true);
    expect(h.rule.floodedAt(h.at.x, h.at.z)).toBe(false);
    h.tick(LAVA_TIDE.warn);
    expect(h.rule.tide.state).toBe('rise');
    h.tick(LAVA_TIDE.rise);
    expect(h.rule.tide.state).toBe('high');
    h.tick(LAVA_TIDE.high);
    expect(h.rule.tide.state).toBe('ebb');
    h.tick(LAVA_TIDE.ebb);
    expect(h.rule.tide.state).toBe('low');
    h.tick(LAVA_TIDE.every[0] + 0.1);
    expect(h.rule.tide.state).toBe('warn');
  });

  it.each([1, 2, 3, 4])('covers all of island %i but the stones and glass', (islet) => {
    const h = makeTide(islet);
    h.rule.hardenPool(h.game, h.pools[0]!.index);
    h.rule.tide.feed.fill(1);
    h.rule.tide.islet = islet;
    const def = EMBER_ISLET_DEFS[islet]!;
    for (let x = -def.radius * 0.9; x < def.radius * 0.9; x += 0.7) {
      for (let z = -def.radius * 0.9; z < def.radius * 0.9; z += 0.7) {
        if (Math.hypot(x, z) > def.radius * 0.9) continue;
        const px = def.x + x;
        const pz = def.z + z;
        const dry =
          EMBER_STONES[islet]!.some((s) => dist(px, pz, s.x, s.z) <= s.r) ||
          dist(px, pz, h.pools[0]!.p.x, h.pools[0]!.p.z) <= h.pools[0]!.p.r;
        expect(h.rule.floodedAt(px, pz, 1), `${x.toFixed(1)}, ${z.toFixed(1)}`).toBe(!dry);
      }
    }
  });

  it('burns a hero on the floor, never to the end, and spares one on a stone or on glass', () => {
    const h = makeTide();
    const [{ p, index }] = h.pools as [(typeof h.pools)[0]];
    h.flood();
    h.stand(h.stone);
    h.hero.hp = h.hero.maxHp;
    h.tick(1);
    expect(h.hero.hp).toBe(h.hero.maxHp);
    h.rule.hardenPool(h.game, index);
    h.stand(p);
    h.tick(1);
    expect(h.hero.hp).toBe(h.hero.maxHp);
    h.stand({ x: p.x - p.r - 1, z: p.z });
    h.tick(1);
    expect(h.hero.hp).toBeLessThan(h.hero.maxHp);
    h.hero.hp = h.hero.maxHp * LAVA_TIDE.floor + 1;
    h.tick(1.5);
    expect(h.hero.hp).toBeCloseTo(h.hero.maxHp * LAVA_TIDE.floor, 5);
  });

  it('glass neither melts nor shatters until the lava is gone', () => {
    const h = makeTide();
    const { p, index } = h.pools[0]!;
    h.rule.hardenPool(h.game, index);
    h.tick(9);
    h.flood();
    h.tick(LAVA_TIDE.high - 0.5);
    expect(h.rule.burstPool(h.game, index)).toBe(false);
    expect(p.state).toBe('glass');
    h.tick(LAVA_TIDE.ebb + 0.6);
    expect(h.rule.burstPool(h.game, index)).toBe(true);
  });

  it('with every pool cooled the middle stays dry', () => {
    const h = makeTide();
    for (const { index } of h.pools) h.rule.hardenPool(h.game, index);
    h.tick(1);
    h.flood();
    expect(h.rule.floodedAt(h.at.x, h.at.z)).toBe(false);
    expect(h.rule.floodedAt(h.at.x + 14, h.at.z)).toBe(true);
  });

  it('burns foes down to wavering at most, and none that live in lava', () => {
    const h = makeTide();
    const foe = (wild: 'fernhop' | 'foxfire', x: number) => {
      const e = h.game.spawnEnemy(wild, h.at.x + x, h.at.z + 0.5);
      Object.assign(e, { graceT: 0, state: 'stunned', stunT: 999, hp: 100, maxHp: 100 });
      return e;
    };
    const hop = foe('fernhop', 1);
    const fox = foe('foxfire', -1);
    h.flood();
    h.tick(2);
    expect(hop.hp).toBeLessThan(100);
    expect(fox.hp).toBe(100);
    hop.hp = 31;
    h.tick(2);
    expect(hop.hp).toBeGreaterThanOrEqual(100 * TUNING.enemies.tameThreshold);
  });

  it('runs off when the island is won, and starts over dry', () => {
    const h = makeTide();
    h.flood();
    h.game.director.state = 'idle' as never;
    h.tick(LAVA_TIDE.ebb + 0.1);
    expect(h.rule.tide.state).toBe('low');
    h.flood();
    h.rule.reset(h.game);
    expect(h.rule.tide.state).toBe('low');
    expect(h.rule.tide.level).toBe(0);
  });
});

describe('the Titan at high tide', () => {
  const makeCall = () => {
    const h = makeTide(4);
    h.game.prepareIsletCombat(4);
    h.game.director.startBoss(h.game);
    h.game.noHeroDown = true;
    const boss = h.game.boss!;
    step(h.game, TITAN_TUNING.introTime + 0.1);
    for (let i = 0; i < 60 * 90 && boss.attackKind !== 'tideCall'; i++) {
      h.hero.hp = h.hero.maxHp;
      h.game.stepFixed(DT);
    }
    expect(boss.attackKind).toBe('tideCall');
    expect(h.rule.tide.state).toBe('warn');
    return { ...h, boss };
  };

  it('is hardier and calls the lava, which rises only then', () => {
    const h = makeCall();
    expect(h.boss.maxHp).toBe(Math.round(TITAN_TUNING.hp * SECOND_TITAN.hpMul));
    expect(h.rule.tides).toBe(0);
    step(h.game, SECOND_TITAN.call.telegraph + 0.1);
    expect(h.rule.tide.state).toBe('rise');
    step(h.game, LAVA_TIDE.rise + LAVA_TIDE.high + LAVA_TIDE.ebb + 0.2);
    expect(h.rule.tides).toBe(1);
  });

  it('a pool turned to glass breaks his call', () => {
    const h = makeCall();
    const lava = h.pools.find(({ p }) => p.state === 'lava')!;
    h.rule.hardenPool(h.game, lava.index);
    step(h.game, 0.1);
    expect(h.boss.state).toBe('stunned');
    step(h.game, SECOND_TITAN.call.telegraph);
    expect(h.rule.tides).toBe(0);
    expect(h.rule.tide.level).toBe(0);
  });
});
