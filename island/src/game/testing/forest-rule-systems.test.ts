import { describe, expect, it } from 'vitest';
import type { BoonFlag } from '../boons.ts';
import { rollBoonChoices } from '../boons.ts';
import { FOREST_CURIO } from '../../world/forest/layout.ts';
import { ABILITY_DEFS } from '../abilities.ts';
import { damageEnemy } from '../combat.ts';
import { RULE_TUNING } from '../forest/tuning-rule.ts';
import { burstBriars, burstShade, clearBriars, onAmbush, openShade, startGaze } from '../forest/shared.ts';
import { CURIO_PROMPTS } from '../forest/tuning-rule.ts';
import { stageById } from '../stages/index.ts';
import { FIXED_DT, HERO_ORDER, PLAYABLES } from '../tuning.ts';
import { mulberry32 } from '../util.ts';
import { dummy, hideIn, makeForest, moveHero, old, run } from './forest-rule-harness.ts';
import type { ForestHarness } from './forest-rule-harness.ts';

/** Seconds until the gaze appears, from the start of the arena. */
function untilGaze(h: ForestHarness, max: number): number {
  let t = FIXED_DT;
  while (t < max && h.rule.gaze.state === 'idle') {
    h.game.stepFixed(FIXED_DT);
    t += FIXED_DT;
  }
  return t;
}

function ambush(h: ForestHarness, wait = 1.1) {
  const s = old(h);
  const e = dummy(h, s.x + 1.5, s.z);
  hideIn(h, s, wait);
  const cast = h.game.newCast(h.game.activeHero(), 'attack');
  return {
    e,
    strike(): void {
      damageEnemy(h.game, e, 1, null, 'melee', { heroHit: true, castId: cast, dirX: 1, dirZ: 0 });
      h.rule.update(h.game, FIXED_DT);
    },
  };
}

describe('the gaze', () => {
  it('comes every 9 s in arena 2 and every 6 s in arena 3, nowhere else', () => {
    for (const [islet, every] of [
      [2, 9],
      [3, 6],
    ] as const) {
      const h = makeForest(islet);
      h.game.god = true;
      expect(untilGaze(h, 30)).toBeCloseTo(every, 1);
      run(h, 5);
      expect(h.rule.gaze.state).toBe('idle');
      expect(5 + untilGaze(h, 30)).toBeCloseTo(every, 1);
    }
    for (const islet of [0, 1, 4]) {
      const h = makeForest(islet);
      expect(untilGaze(h, 30)).toBeGreaterThanOrEqual(30);
    }
  });

  it('follows at 4.5 m/s for 3.5 s, warns 0.7 s, then bursts with radius 2.4 for 34 damage', () => {
    const h = makeForest(2);
    const c = h.game.isletCenter(2);
    const hero = h.game.activeHero();
    moveHero(h, c.x - 9, c.z);
    startGaze(h.game, c.x + 9, c.z);
    run(h, 1);
    expect(c.x + 9 - h.rule.gaze.x).toBeCloseTo(4.5, 1);
    moveHero(h, c.x, c.z);
    run(h, 2.55);
    expect(h.rule.gaze.state).toBe('lock');
    expect(h.game.events.some((e) => e.type === 'gaze')).toBe(true);
    expect(h.vfx.stats.telegraphHostile.at(-1)).toBe(true);
    const hp = hero.hp;
    run(h, 0.6);
    expect(hero.hp).toBe(hp);
    run(h, 0.15);
    expect(hp - hero.hp).toBeCloseTo(34, 5);
    expect(h.rule.briars[0]).toMatchObject({ radius: 2.4, state: 'burst' });
    expect(h.vfx.stats.burstNames.get('briarBurst')).toBe(1);
    run(h, 1.1);
    expect(h.rule.briars).toHaveLength(0);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
  });

  it('goes to where the hero vanished and hurts the sniffers: 30, 0.8 s of root, never below the threshold', () => {
    const h = makeForest(2);
    const s = old(h);
    moveHero(h, s.x - 1.9, s.z);
    run(h, 0.3);
    expect(h.rule.hide.state).toBe('hidden');
    moveHero(h, s.x + 1.9, s.z);
    startGaze(h.game, s.x - 3, s.z, { follow: 1 });
    const strong = dummy(h, s.x - 2.5, s.z);
    const weak = dummy(h, s.x - 1.5, s.z, 100);
    weak.hp = 40;
    strong.state = 'circle';
    strong.stunT = 0;
    const hp = h.game.activeHero().hp;
    run(h, 1.65);
    expect(h.rule.gaze.x).toBeCloseTo(s.x - 1.9, 1);
    strong.x = s.x - 2.5;
    strong.z = s.z;
    run(h, 0.07);
    expect(1000 - strong.hp).toBe(30);
    expect(strong.state).toBe('stunned');
    expect(strong.stunT).toBeGreaterThan(0.7);
    expect(strong.stunT).toBeLessThanOrEqual(0.8);
    expect(weak.hp).toBeCloseTo(31, 5);
    expect(h.game.activeHero().hp).toBe(hp);
  });

  it('stops with the arena, and the briars of the boss can spare the wild ones', () => {
    const h = makeForest(2);
    const c = h.game.isletCenter(2);
    startGaze(h.game, c.x, c.z, { follow: 0 });
    run(h, 0.1);
    expect(h.rule.gaze.state).toBe('lock');
    h.rule.onArenaCleared!(h.game, 2);
    expect(h.rule.gaze.state).toBe('idle');
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    const e = dummy(h, c.x, c.z);
    burstBriars(h.game, c.x, c.z, 2, { enemyDamage: 0, root: 0 });
    expect(e.hp).toBe(1000);
    burstBriars(h.game, c.x, c.z, 2, { warn: 1 });
    clearBriars(h.game);
    expect(h.rule.briars).toHaveLength(0);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
  });
});

describe('the root door', () => {
  it('opens once the hero was hidden for 0.8 s in the old shade', () => {
    const h = makeForest(0);
    expect(h.rule.startGateOpen!(h.game)).toBe(false);
    hideIn(h, old(h), 0.6);
    expect(h.rule.door.state).toBe('dozing');
    moveHero(h, 0, 12);
    run(h, 0.1);
    expect(h.rule.door.state).toBe('awake');
    run(h, 4);
    hideIn(h, old(h), 0.75);
    expect(h.rule.startGateOpen!(h.game)).toBe(false);
    run(h, 0.1);
    expect(h.rule.startGateOpen!(h.game)).toBe(true);
  });

  it('opens by itself after 12 s', () => {
    const h = makeForest(0);
    run(h, 11.9);
    expect(h.rule.startGateOpen!(h.game)).toBe(false);
    run(h, 0.1);
    expect(h.rule.startGateOpen!(h.game)).toBe(true);
  });
});

describe('forest power-ups', () => {
  const IDS: readonly BoonFlag[] = ['longDusk', 'mothSwarm', 'patientPaws', 'nightWalker'];

  it('are only offered in the forest', () => {
    const offered = (stage: readonly string[]): Set<string> => {
      const seen = new Set<string>();
      for (let i = 0; i < 300; i++)
        for (const b of rollBoonChoices([], mulberry32(i), 3, HERO_ORDER, stage)) seen.add(b.id);
      return seen;
    };
    const here = offered(stageById('forest').boons);
    const elsewhere = offered(stageById('frost').boons);
    for (const id of IDS) {
      expect(here.has(id)).toBe(true);
      expect(elsewhere.has(id)).toBe(false);
    }
  });

  it('Long Dusk: shade lies twice as long and is half as wide again', () => {
    const h = makeForest();
    h.game.giveBoon('longDusk');
    const c = h.game.isletCenter(1);
    const s = openShade(h.game, c.x, c.z, 'dodge')!;
    expect(s.radius).toBeCloseTo(3.15, 5);
    moveHero(h, c.x, c.z + 9);
    run(h, 15.9);
    expect(s.state).toBe('open');
    run(h, 0.2);
    expect(s.state).toBe('sinking');
  });

  it('Moth Swarm: 20 damage to four more enemies', () => {
    const h = makeForest();
    h.game.giveBoon('mothSwarm');
    const { e, strike } = ambush(h);
    const others = [5, 6, 7, 8, 9].map((d) => dummy(h, e.x + d, e.z));
    strike();
    expect(others.map((o) => 1000 - o.hp)).toEqual([20, 20, 20, 20, 0]);
  });

  it('Patient Paws: the eyes are open after half a second', () => {
    const h = makeForest();
    h.game.giveBoon('patientPaws');
    hideIn(h, old(h), 0.4);
    expect(h.rule.hide.charge).toBeLessThan(1);
    run(h, 0.12);
    expect(h.rule.hide.charge).toBe(1);
  });

  it('Night Walker: only a full ambush gives back a dodge and a quarter of both cooldowns', () => {
    for (const [wait, works] of [
      [0.5, false],
      [1.1, true],
    ] as const) {
      const h = makeForest();
      h.game.giveBoon('nightWalker');
      const { strike } = ambush(h, wait);
      const hero = h.game.activeHero();
      const def = PLAYABLES[hero.id];
      hero.dodgeCharges = 0;
      hero.cooldowns.q = ABILITY_DEFS[def.qId].cooldown;
      hero.cooldowns.e = 0.5;
      strike();
      expect(hero.dodgeCharges).toBe(works ? 1 : 0);
      expect(hero.cooldowns.q / ABILITY_DEFS[def.qId].cooldown).toBeCloseTo(works ? 0.75 : 1, 5);
      expect(hero.cooldowns.e).toBeCloseTo(works ? 0 : 0.5, 2);
    }
  });
});

describe('forest curios', () => {
  function use(h: ForestHarness, islet: 1 | 2): void {
    h.game.director.state = 'cleared';
    h.rule.onArenaCleared!(h.game, islet);
    const spot = FOREST_CURIO.find((c) => c.islet === islet)!;
    expect(h.rule.curio).toMatchObject({ kind: spot.kind, x: spot.x, z: spot.z, prompt: CURIO_PROMPTS[spot.kind] });
    moveHero(h, spot.x, spot.z);
    h.frame.tameHeld = true;
    run(h, 1.2);
    h.frame.tameHeld = false;
    expect(h.rule.curio.used).toBe(true);
  }

  it('Firefly Jar: 30% faster abilities and twice the gaze in the next arena only', () => {
    const h = makeForest(1);
    h.game.god = true;
    use(h, 1);
    h.game.prepareIsletCombat(2);
    h.game.director.islet = 2;
    h.game.director.state = 'combat';
    h.game.stepFixed(FIXED_DT);
    const hero = h.game.activeHero();
    hero.cooldowns.q = 10;
    expect(untilGaze(h, 30)).toBeCloseTo(RULE_TUNING.gaze.firstDelay, 1);
    expect(10 - hero.cooldowns.q).toBeCloseTo(RULE_TUNING.gaze.firstDelay * 1.3, 1);
    h.game.prepareIsletCombat(3);
    h.game.director.islet = 3;
    h.game.stepFixed(FIXED_DT);
    hero.cooldowns.q = 10;
    run(h, 1);
    expect(hero.cooldowns.q).toBeCloseTo(9, 1);
  });

  it('Moon Well: everyone heals 40%', () => {
    const h = makeForest(2);
    for (const hero of h.game.heroes) hero.hp = hero.maxHp * 0.3;
    const active = h.game.activeHero();
    use(h, 2);
    expect(active.hp / active.maxHp).toBeCloseTo(0.7, 5);
    for (const hero of h.game.heroes) expect(hero.hp / hero.maxHp).toBeGreaterThanOrEqual(0.7 - 1e-9);
  });
});

describe('tidiness', () => {
  it('never draws from the game stream and plays the same twice', () => {
    const play = (): string => {
      const h = makeForest(2);
      h.game.god = true;
      const { strike } = ambush(h);
      let draws = 0;
      const rng = h.game.rng;
      h.game.rng = () => {
        draws++;
        return rng();
      };
      h.rule.onReactionEnd!(h.game, h.game.enemies[0]!);
      h.rule.onPerfectDodge!(h.game, null);
      const at = h.game.isletCenter(2);
      startGaze(h.game, at.x, at.z);
      h.rule.update(h.game, FIXED_DT);
      for (let i = 0; i < 20 / FIXED_DT; i++) h.rule.update(h.game, FIXED_DT);
      burstShade(h.game, old(h));
      expect(draws).toBe(0);
      strike();
      return JSON.stringify([h.rule.shades, h.rule.gaze, h.rule.hide]);
    };
    expect(play()).toBe(play());
  });

  it('leaves nothing behind after a reset or the end of the run', () => {
    const h = makeForest(2);
    let calls = 0;
    onAmbush(h.game, () => calls++);
    hideIn(h, old(h), 0.5);
    startGaze(h.game, 0, 0, { follow: 0 });
    run(h, 0.05);
    h.rule.reset(h.game);
    expect(h.rule.shades).toHaveLength(0);
    expect(h.rule.briars).toHaveLength(0);
    expect(h.rule.hide).toMatchObject({ state: 'seen', charge: 0 });
    expect(h.rule.gaze.state).toBe('idle');
    h.game.stepFixed(FIXED_DT);
    ambush(h).strike();
    expect(calls).toBe(0);
    h.game.dispose();
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
  });
});
