import { afterEach, describe, expect, it } from 'vitest';
import type { Bond, BondPoints, BondStat, Bonds, PlayableId } from '../../core/contracts.ts';
import type { AbilityCastCtx } from '../abilities.ts';
import { ABILITY_DEFS, repeatAbility } from '../abilities.ts';
import {
  BOND,
  BOND_STATS,
  MAX_BOND_LEVEL,
  MAX_BOND_XP,
  bondLevel,
  bondProgress,
  bondTitle,
  gainXp,
  gainedPoint,
  movePoint,
  noPoints,
  parseBonds,
  pointsEarned,
  pointsLeft,
  runXp,
} from '../bond.ts';
import { damageHero, triggerReaction } from '../combat.ts';
import { createHeroStates } from '../heroes.ts';
import { STAGES_KEY, defaultSave, loadSave, writeSave } from '../save.ts';
import { Game } from '../sim.ts';
import type { AbilityId } from '../tuning.ts';
import { HEROES, PLAYABLES, PLAYABLE_ORDER, TUNING, dodgeRecharge } from '../tuning.ts';
import { makeGame, spawnDummyAt, step } from './helpers.ts';
import type { TestHarness } from './helpers.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';

const five = (stat: BondStat): BondPoints => ({ ...noPoints(), [stat]: 5 });
const full = (points: BondPoints = noPoints()): Bond => ({ xp: MAX_BOND_XP, points });

describe('bond levels', () => {
  it('reach level n after the sum of the steps before it', () => {
    let xp = 0;
    BOND.steps.forEach((need, i) => {
      expect(bondProgress(xp)).toEqual({ level: i + 1, into: 0, need });
      expect(bondProgress(xp + need - 1)).toEqual({ level: i + 1, into: need - 1, need });
      xp += need;
    });
    expect(xp).toBe(1700);
    expect(bondProgress(xp)).toEqual({ level: MAX_BOND_LEVEL, into: 0, need: 0 });
    expect(bondLevel(xp * 5)).toBe(10);
  });

  it('bring a point at every second level and a title at four of the others', () => {
    const levels = Array.from({ length: 10 }, (_, i) => i + 1);
    expect(levels.map(pointsEarned)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4, 5]);
    expect(levels.map(bondTitle)).toEqual([
      null,
      null,
      'Friend',
      'Friend',
      'Companion',
      'Companion',
      'Trusted',
      'Trusted',
      'Devoted',
      'Devoted',
    ]);
  });

  it('a win gives 100, a loss 15 for each cleared arena', () => {
    expect(runXp(true, 3)).toBe(100);
    expect([0, 1, 2, 3, 4].map((n) => runXp(false, n))).toEqual([0, 15, 30, 45, 45]);
  });

  it('only the team gains, and never beyond the last level', () => {
    const before: Bonds = { cinderKit: { xp: 90, points: noPoints() }, fernhop: full(five('speed')) };
    const { bonds, gains } = gainXp(before, ['cinderKit', 'fernhop', 'geodig'], 100);
    expect(gains).toEqual([
      { id: 'cinderKit', from: 90, to: 190 },
      { id: 'fernhop', from: 1700, to: 1700 },
      { id: 'geodig', from: 0, to: 100 },
    ]);
    expect(gains.map(gainedPoint)).toEqual([true, false, true]);
    expect(bonds.fernhop).toEqual(full(five('speed')));
    expect(bonds.cometPup).toBeUndefined();
    expect(before.cinderKit!.xp).toBe(90);
  });
});

describe('bond points', () => {
  it('can be placed while there are some left, and moved back out', () => {
    let bond: Bond = { xp: 350, points: noPoints() };
    expect(pointsLeft(bond)).toBe(2);
    bond = movePoint(bond, 'attack', 1)!;
    bond = movePoint(bond, 'attack', 1)!;
    expect(bond.points.attack).toBe(2);
    expect(movePoint(bond, 'speed', 1)).toBeNull();
    expect(movePoint(bond, 'speed', -1)).toBeNull();
    bond = movePoint(bond, 'attack', -1)!;
    expect(movePoint(bond, 'speed', 1)!.points).toEqual({ attack: 1, defense: 0, speed: 1, arcane: 0 });
  });

  it('repairs what a save should not hold', () => {
    const points = { attack: 1, defense: 0, speed: 0, arcane: 1 };
    expect(parseBonds(null)).toEqual({});
    expect(parseBonds([1])).toEqual({});
    expect(
      parseBonds({
        cinderKit: { xp: 350, points },
        cometPup: { xp: 100, points },
        rippleDrake: { xp: 1e9, points: { attack: 5 } },
        fernhop: { xp: 350.9, points: { attack: -4, defense: 1.7, speed: 'x', arcane: null } },
        zephyrPip: { xp: 'many', points },
        honeyguard: { xp: -5 },
        geodig: 7,
        driftshell: { xp: 40 },
        nobody: { xp: 100 },
      })
    ).toEqual({
      cinderKit: { xp: 350, points },
      cometPup: { xp: 100, points: noPoints() },
      rippleDrake: full(five('attack')),
      fernhop: { xp: 350, points: { ...noPoints(), defense: 1 } },
      driftshell: { xp: 40, points: noPoints() },
    });
    expect(parseBonds(JSON.parse('{"cinderKit":{"xp":1e999}}'))).toEqual({});
  });
});

describe('bonds in the save', () => {
  const store = new Map<string, string>();
  const install = (): void => {
    store.clear();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
  };
  afterEach(() => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  it('come back as they were written', () => {
    install();
    const save = defaultSave();
    save.bonds = { cinderKit: full(five('arcane')), foldwing: { xp: 45, points: noPoints() } };
    writeSave(save);
    expect(loadSave().bonds).toEqual(save.bonds);
  });

  it('an older save loads with everything it had and no bonds', () => {
    install();
    const old = {
      stages: { caves: { cleared: true, bestSeconds: 300 } },
      tamed: ['geodig'],
      combos: ['steam'],
      storySeen: [],
      lastStage: 'caves',
    };
    store.set(STAGES_KEY, JSON.stringify(old));
    const save = loadSave();
    expect(save).toMatchObject({ ...old, bonds: {} });
  });

  it('damaged bonds leave the rest of the save alone', () => {
    install();
    store.set(STAGES_KEY, JSON.stringify({ tamed: ['geodig'], lastStage: 'caves', bonds: 'broken' }));
    expect(loadSave()).toMatchObject({ tamed: ['geodig'], lastStage: 'caves', bonds: {} });
  });
});

const POWER = 1.1;

/** A dummy that only stands there, right before the active hero. */
function duel(id: PlayableId): { h: TestHarness; foe: ReturnType<typeof spawnDummyAt> } {
  const team = [id, ...PLAYABLE_ORDER.filter((other) => other !== id)].slice(0, 3);
  const h = makeGame(5, 0, team);
  h.game.crystals.length = 0;
  h.game.placeAtIslet(0);
  const hero = h.game.activeHero();
  hero.yaw = 0;
  const foe = spawnDummyAt(h, 'honeyguard', hero.x, hero.z + 1.6);
  foe.hp = foe.maxHp = 99999;
  foe.armorFactor = 1;
  h.frame.cursorX = foe.x;
  h.frame.cursorZ = foe.z;
  h.frame.aimX = 0;
  h.frame.aimZ = 1;
  return { h, foe };
}

function castOn(h: TestHarness, foe: { x: number; z: number }): AbilityCastCtx {
  return { frame: h.frame, aimX: 0, aimZ: 1, target: foe as AbilityCastCtx['target'], auto: true, prefYaw: 0 };
}

function abilityDamage(id: PlayableId, ability: AbilityId, arcane: number): number {
  const { h, foe } = duel(id);
  const hero = h.game.activeHero();
  hero.arcaneMul = arcane;
  expect(ABILITY_DEFS[ability].cast(h.game, hero, castOn(h, foe))).toBe(true);
  // Glitter Run only leaves its trail while running.
  if (ability === 'glitterRun') h.frame.moveZ = 1;
  step(h.game, 8, h.frame);
  return h.game.stats.damageBySource.ability ?? 0;
}

const ABILITIES = PLAYABLE_ORDER.flatMap((id) =>
  [PLAYABLES[id].qId, PLAYABLES[id].eId].filter((a) => a !== 'rewrite').map((ability) => ({ id, ability }))
);
/** Help and tricks without a blow of their own. */
const NO_DAMAGE: readonly AbilityId[] = [
  'starGuard',
  'healingSpring',
  'featherBlink',
  'royalGuard',
  'tidalShell',
  'cinderCloak',
  'woollyHuddle',
  'nineLives',
  'dreamDust',
  'packHowl',
  'wardStone',
];

describe('what the points do in a run', () => {
  it('nothing at all without points', () => {
    for (const id of PLAYABLE_ORDER) {
      const def = HEROES[id];
      expect(createHeroStates([id], { [id]: full() })).toEqual(createHeroStates([id]));
      expect(createHeroStates([id])[0]).toMatchObject({
        takenMul: 1 - def.defense / 100,
        comboMul: def.arcane / 100,
        speed: def.speed,
        attackMul: 1,
        arcaneMul: 1,
      });
    }
    const { game } = makeGame();
    for (const kind of ['attack', 'ability', 'swap'] as const) game.newCast(game.activeHero(), kind);
    expect(game.castPower.size).toBe(0);
  });

  it('a game takes the points of its team, also after a reset', () => {
    const deps = {
      world: createStubWorld(),
      vfx: createStubVfx(),
      audio: createStubAudio(),
      stage: createStubStage(),
    };
    const bonds: Bonds = Object.fromEntries(BOND_STATS.map((stat, i) => [PLAYABLE_ORDER[i], full(five(stat))]));
    const game = new Game(deps, 1, PLAYABLE_ORDER.slice(0, 3), undefined, bonds);
    game.resetRun(2);
    const [a, d, s] = game.heroes;
    expect(a!.attackMul).toBeCloseTo(1.1, 9);
    expect(d!.takenMul).toBeCloseTo((1 - HEROES[d!.id].defense / 100) * 0.9, 9);
    expect(s!.speed).toBeCloseTo(HEROES[s!.id].speed * 1.1, 9);
    expect(dodgeRecharge(s!.speed)).toBeLessThan(dodgeRecharge(HEROES[s!.id].speed));
  });

  it('defense takes ten percent off a hit with all five points', () => {
    const { game } = makeGame();
    const hero = game.activeHero();
    hero.takenMul = createHeroStates([hero.id], { [hero.id]: full(five('defense')) })[0]!.takenMul;
    const before = hero.hp;
    damageHero(game, hero, 50, 'test');
    expect(before - hero.hp).toBeCloseTo(50 * (1 - HEROES[hero.id].defense / 100) * 0.9, 6);
  });

  it.each(PLAYABLE_ORDER)('attack makes the basic attacks of %s stronger and nothing else', (id) => {
    const run = (attack: number): number => {
      const { h, foe } = duel(id);
      h.game.activeHero().attackMul = attack;
      h.frame.attackHeld = true;
      h.frame.attackPressed = true;
      for (let t = 0; t < 3; t += 0.1) {
        foe.x = h.game.activeHero().x;
        foe.z = h.game.activeHero().z + 1.6;
        foe.mark = null;
        step(h.game, 0.1, h.frame);
      }
      const by = h.game.stats.damageBySource;
      return (by.melee ?? 0) + (by.bolt ?? 0) + (by.shard ?? 0);
    };
    const plain = run(1);
    expect(plain).toBeGreaterThan(20);
    expect(run(POWER) / plain).toBeCloseTo(POWER, 6);
    const { game } = makeGame();
    const hero = game.activeHero();
    hero.attackMul = POWER;
    expect(game.powerOf(game.newCast(hero, 'ability'))).toBe(1);
    expect(game.powerOf(game.newCast(hero, 'swap'))).toBe(1);
  });

  it.each(ABILITIES)('arcane reaches all damage of $ability', ({ id, ability }) => {
    const plain = abilityDamage(id, ability, 1);
    if (NO_DAMAGE.includes(ability)) {
      expect(plain).toBe(0);
      return;
    }
    expect(plain).toBeGreaterThan(0);
    expect(abilityDamage(id, ability, POWER) / plain).toBeCloseTo(POWER, 6);
  });

  it('arcane makes healing, shields and burning stronger', () => {
    const cast = (id: PlayableId, ability: AbilityId, arcane = POWER) => {
      const { h, foe } = duel(id);
      const hero = h.game.activeHero();
      hero.arcaneMul = arcane;
      ABILITY_DEFS[ability].cast(h.game, hero, castOn(h, foe));
      return { game: h.game, foe };
    };
    const ratio = (read: (arcane: number) => number): void =>
      expect(read(POWER) / read(1), read.toString()).toBeCloseTo(POWER, 6);
    ratio((a) => cast('rippleDrake', 'healingSpring', a).game.pools[0]!.healPerSec);
    ratio((a) => cast('driftshell', 'tidalShell', a).game.kits.tidal[0]!.remaining);
    ratio((a) => cast('mammoss', 'woollyHuddle', a).game.frostKits.huddles[0]!.shield);
    ratio((a) => cast('glyphstone', 'wardStone', a).game.archiveKits.wards[0]!.guard);
    ratio((a) => {
      const { game } = cast('mammoss', 'woollyHuddle', a);
      const [, ally] = game.heroes;
      ally!.hp = 10;
      step(game, 0.1);
      const before = ally!.hp;
      const regen = TUNING.benchedRegen * 4;
      step(game, 4);
      return ally!.hp - before - regen;
    });
    ratio((a) => {
      const { game, foe } = cast('cinderKit', 'blazeRing', a);
      step(game, 1);
      return foe.burnDps;
    });
    const { game } = cast('driftshell', 'tidalShell');
    expect(game.kits.tidal[0]!.full).toBe(game.kits.tidal[0]!.remaining);
  });

  it('arcane also counts for the combos it sets off, on top of its own', () => {
    const { h } = duel('lunadust');
    const { game } = h;
    const own = createHeroStates(['lunadust'], { lunadust: full(five('arcane')) })[0]!;
    game.activeHero().comboMul = own.comboMul;
    const foe = spawnDummyAt(h, 'honeyguard', 3, 3);
    foe.hp = foe.maxHp = 9999;
    triggerReaction(game, foe, 'steam', null, null, game.newCast(game.activeHero(), 'attack'));
    expect(9999 - foe.hp).toBeCloseTo(((TUNING.react.steam.damage * HEROES.lunadust.arcane) / 100) * 1.1, 6);
  });

  it('a rewritten ability has its own strength times the arcane of Quillcoil', () => {
    const { h, foe } = duel('quillcoil');
    const hero = h.game.activeHero();
    hero.arcaneMul = POWER;
    repeatAbility(h.game, hero, ABILITY_DEFS.cometDive, castOn(h, foe), 0.7);
    expect(h.game.powerOf(hero.castId)).toBeCloseTo(0.7 * POWER, 9);
    hero.arcaneMul = 1;
    repeatAbility(h.game, hero, ABILITY_DEFS.tidalShell, castOn(h, foe), 0.7);
    expect(h.game.kits.tidal[0]!.remaining).toBe(35);
  });
});
