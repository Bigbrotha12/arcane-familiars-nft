import { describe, expect, it } from 'vitest';
import type { Element, PlayableId, StageId, WildId } from '../../core/contracts.ts';
import { ABILITY_DEFS } from '../abilities.ts';
import { damageEnemy, damageHero, startWaver } from '../combat.ts';
import type { CrystalState, EnemyState } from '../entities.ts';
import { createInputFrame } from '../entities.ts';
import { forestKitBotUse } from '../forest/bot-kits.ts';
import { FOREST_KITS, enemyAsleep, nineLivesActive } from '../forest/kits.ts';
import { heroLost, heroSeenAt } from '../senses.ts';
import { Game } from '../sim.ts';
import { RunFlow } from '../run.ts';
import { MEADOW } from '../stages/meadow.ts';
import type { HitInfo, StageRule } from '../stages/types.ts';
import { FIXED_DT, PLAYABLES, TUNING } from '../tuning.ts';
import { dummy as forestDummy, makeForest, moveHero, run as runForest } from './forest-rule-harness.ts';
import { fullStrength, spawnDummyAt, step } from './helpers.ts';
import type { TestHarness } from './helpers.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

interface Probe {
  areas: { x: number; z: number; radius: number; element: Element }[];
  strikes: HitInfo[];
  hits: { id: number; hit: HitInfo }[];
  shades: { x: number; z: number; kind: string; opts: unknown }[];
}

interface Harness extends TestHarness {
  probe: Probe;
}

const DUSK: PlayableId[] = ['duskpaw', 'cometPup', 'rippleDrake'];
const LUNA: PlayableId[] = ['lunadust', 'cinderKit', 'rippleDrake'];
const BRIAR: PlayableId[] = ['briarfang', 'cinderKit', 'cometPup'];

function make(team: PlayableId[], opts: { id?: StageId; shade?: boolean } = {}): Harness {
  const probe: Probe = { areas: [], strikes: [], hits: [], shades: [] };
  const rule: StageRule = {
    reset() {},
    update() {},
    onAbility: (_g, x, z, radius, element) => void probe.areas.push({ x, z, radius, element }),
    onStrike: (_g, _x, _z, _r, _d, hit) => {
      probe.strikes.push({ ...hit });
      return false;
    },
    onEnemyHit: (_g, e, hit) => void probe.hits.push({ id: e.id, hit: { ...hit } }),
  };
  if (opts.shade) {
    Object.assign(rule, {
      shades: [],
      hide: {},
      openShade: (_g: Game, x: number, z: number, kind: string, o: unknown) => {
        probe.shades.push({ x, z, kind, opts: o });
        return null;
      },
    });
  }
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const def = { ...MEADOW, id: opts.id ?? ('meadow' as const), createRule: () => rule };
  const game = new Game({ world, vfx, audio, stage }, 5, team, def);
  game.placeAtIslet(0);
  const frame = createInputFrame();
  game.frame = frame;
  const hero = game.activeHero();
  hero.x = hero.z = hero.prevX = hero.prevZ = 0;
  frame.aimX = 1;
  frame.aimZ = 0;
  frame.cursorX = 5;
  return { game, world, vfx, audio, stage, frame, probe };
}

function dummy(h: Harness, x: number, z = 0, wild: WildId = 'fernhop'): EnemyState {
  const e = spawnDummyAt(h, wild, x, z);
  e.hp = e.maxHp = 1000;
  e.waverUsed = true;
  return e;
}

/** Free to act, but it never gets round to attacking. */
function awake(h: Harness, x: number, z = 0): EnemyState {
  const e = dummy(h, x, z);
  e.state = 'circle';
  e.stunT = 0;
  return e;
}

function crystal(h: Harness, x: number, z = 0): CrystalState {
  const c: CrystalState = {
    id: h.game.nextId++,
    islet: 0,
    x,
    z,
    hp: 500,
    maxHp: 500,
    radius: 0.48,
    kind: 'heal',
    alive: true,
    phase: 0,
    flashSeq: 0,
    noted: false,
  };
  h.game.crystals.push(c);
  return c;
}

function press(h: Harness, key: 'qPressed' | 'ePressed' | 'swapPressed'): void {
  h.frame[key] = true;
  h.game.stepFixed(FIXED_DT);
  h.frame[key] = false;
}

const lost = (e: EnemyState): number => 1000 - e.hp;

function heroStrike(h: Harness, e: EnemyState, amount = 10): number {
  return damageEnemy(h.game, e, amount, null, 'melee', { heroHit: true });
}

describe('forest kits: table and wiring', () => {
  it('keeps the numbers of the design', () => {
    expect(FOREST_KITS.duskPounce).toMatchObject({ cooldown: 8, range: 6.5, radius: 1.8, damage: 24 });
    expect(FOREST_KITS.duskPounce).toMatchObject({ shadeRadius: 1.6, shadeTime: 2.5, lostTime: 1 });
    expect(FOREST_KITS.nineLives).toMatchObject({ cooldown: 14, duration: 4, radius: 2.6, damage: 26, refund: 0.3 });
    expect(FOREST_KITS.moonbeam).toMatchObject({ cooldown: 10, radius: 1.5, speed: 6, duration: 2, damage: 7 });
    expect(FOREST_KITS.moonbeam.tick).toBe(0.25);
    expect(FOREST_KITS.dreamDust).toMatchObject({ cooldown: 13, radius: 2.8, range: 6, sleep: 2.5, eliteSleep: 1.2 });
    expect(FOREST_KITS.dreamDust).toMatchObject({ bossSlow: 0.2, wakeMul: 1.5 });
    expect(FOREST_KITS.brambleRun).toMatchObject({ cooldown: 9, distance: 6, damage: 16, briarTime: 2.5 });
    expect(FOREST_KITS.brambleRun).toMatchObject({ briarDamage: 6, briarTick: 0.5, root: 0.4 });
    expect(FOREST_KITS.packHowl).toMatchObject({ cooldown: 16, damageMul: 1.2, duration: 5, radius: 5, flinch: 0.6 });
    expect(PLAYABLES.lunadust.darts).toMatchObject({ count: 2, damage: 7 });
    expect(PLAYABLES.lunadust.darts!.homing).toBeGreaterThan(0);
  });

  it('works in every stage, reports its area in its element and strikes blocks and crystals', () => {
    for (const id of ['meadow', 'caves', 'ember', 'frost', 'forest'] as const) {
      for (const team of [DUSK, LUNA, BRIAR]) {
        for (const slot of ['q', 'e'] as const) {
          const h = make(team, { id });
          const hero = h.game.activeHero();
          awake(h, 3);
          const def = ABILITY_DEFS[slot === 'q' ? PLAYABLES[hero.id].qId : PLAYABLES[hero.id].eId];
          press(h, slot === 'q' ? 'qPressed' : 'ePressed');
          expect(hero.cooldowns[slot], def.id).toBeCloseTo(def.cooldown, 5);
          const castId = hero.castId;
          if (def.id === 'nineLives') damageHero(h.game, hero, 10, 'test');
          step(h.game, 0.6);
          expect(h.probe.areas.length, `${def.id} ${id}`).toBeGreaterThan(0);
          expect(h.probe.areas.every((a) => a.element === hero.element)).toBe(true);
          expect(h.probe.strikes.length, `${def.id} ${id}`).toBeGreaterThan(0);
          expect(h.probe.strikes.every((s) => s.castId === castId && s.heavy && s.ability)).toBe(true);
        }
      }
    }
  });
});

describe('Dusk Pounce', () => {
  it('leaps at most 6.5 m and strikes 1.8 m around the landing for 24 with a fire mark', () => {
    const h = make(DUSK);
    h.frame.cursorX = 9;
    const near = dummy(h, 6.5, 1.5);
    const far = dummy(h, 6.5, -3.5);
    const c = crystal(h, 6);
    press(h, 'qPressed');
    const hero = h.game.activeHero();
    step(h.game, 0.15);
    expect(hero.y).toBeGreaterThan(0.5);
    expect(lost(near)).toBe(0);
    step(h.game, 0.3);
    expect(hero.y).toBe(0);
    expect(hero.x).toBeCloseTo(6.5, 3);
    expect(lost(near)).toBeCloseTo(24, 5);
    expect(near.mark).toBe('fire');
    expect(lost(far)).toBe(0);
    expect(c.hp).toBe(500 - 12);
    expect(h.probe.hits[0]!.hit).toMatchObject({ heroHit: true, heavy: true, ability: true, castId: hero.castId });
  });

  it('lands on the target with auto aim and with a facing cone', () => {
    for (const mode of ['auto', 'cone'] as const) {
      const h = make(DUSK);
      const e = dummy(h, 0, 4);
      h.frame.autoAim = mode === 'auto';
      h.frame.facingCone = mode === 'cone' ? 0.4 : 0;
      h.frame.aimX = 0.1;
      h.frame.aimZ = 1;
      press(h, 'qPressed');
      step(h.game, 0.4);
      expect(h.game.activeHero().z, mode).toBeCloseTo(4, 2);
      expect(lost(e), mode).toBeCloseTo(24, 5);
    }
  });

  it('leaves a shade for 2.5 s where wild familiars look for it for the first second', () => {
    const h = make(DUSK);
    press(h, 'qPressed');
    expect(heroLost(h.game)).toMatchObject({ by: 'cloak', quiet: false, x: 0, z: 0 });
    step(h.game, 0.9);
    expect(heroSeenAt(h.game).x).toBe(0);
    step(h.game, 0.15);
    expect(heroLost(h.game)).toBeNull();
    expect(h.game.forestKits.dusks).toHaveLength(1);
    step(h.game, 1.4);
    expect(h.game.forestKits.dusks).toHaveLength(1);
    step(h.game, 0.1);
    expect(h.game.forestKits.dusks).toHaveLength(0);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
  });

  it('opens a real shade in the forest and cloaks nobody', () => {
    const h = make(DUSK, { id: 'forest', shade: true });
    press(h, 'qPressed');
    expect(h.probe.shades).toEqual([{ x: 0, z: 0, kind: 'kit', opts: { radius: 1.6, seconds: 2.5 } }]);
    expect(heroLost(h.game)).toBeNull();
    expect(h.game.forestKits.dusks).toHaveLength(0);
  });
});

describe('Nine Lives', () => {
  it('lets the next hit miss, claws back once for 26 fire within 2.6 m and is used up', () => {
    const h = make(DUSK);
    const near = dummy(h, 2.5);
    const far = dummy(h, 4.5);
    press(h, 'ePressed');
    const hero = h.game.activeHero();
    expect(damageHero(h.game, hero, 40, 'test')).toBe('dodged');
    expect(hero.hp).toBe(hero.maxHp);
    expect(nineLivesActive(h.game, hero)).toBe(false);
    step(h.game, 0.1);
    expect(lost(near)).toBeCloseTo(26, 5);
    expect(near.mark).toBe('fire');
    expect(lost(far)).toBe(0);
    expect(h.probe.hits.every((p) => !p.hit.heroHit)).toBe(true);
    hero.invuln = 0;
    expect(damageHero(h.game, hero, 10, 'test')).toBe('hit');
    step(h.game, 4.2);
    expect(lost(near)).toBeCloseTo(26, 5);
    expect(hero.cooldowns.e).toBeCloseTo(14 - 4.3, 1);
  });

  it('is not spent by a hit that would not have hurt', () => {
    const h = make(DUSK);
    press(h, 'ePressed');
    const hero = h.game.activeHero();
    hero.invuln = 1;
    expect(damageHero(h.game, hero, 40, 'test')).toBe('immune');
    expect(nineLivesActive(h.game, hero)).toBe(true);
  });

  it('gives 30% of the cooldown back after 4 quiet seconds', () => {
    const h = make(DUSK);
    press(h, 'ePressed');
    step(h.game, 3.9);
    expect(h.game.activeHero().cooldowns.e).toBeCloseTo(10.1, 1);
    step(h.game, 0.1);
    expect(h.game.activeHero().cooldowns.e).toBeCloseTo(10 - 4.2, 1);
  });
});

describe('Moonbeam', () => {
  it('burns 8 times for 7 in 2 s with a light mark and one cast', () => {
    const h = make(LUNA);
    h.frame.cursorX = 4;
    const e = dummy(h, 4);
    const out = dummy(h, 4, 3);
    const c = crystal(h, 4, -1);
    press(h, 'qPressed');
    step(h.game, 0.2);
    expect(lost(e)).toBe(0);
    step(h.game, 0.05);
    expect(lost(e)).toBeCloseTo(7, 5);
    expect(e.mark).toBe('light');
    step(h.game, 2);
    expect(lost(e)).toBeCloseTo(56, 5);
    expect(lost(out)).toBe(0);
    expect(c.hp).toBeCloseTo(500 - 28, 5);
    expect(new Set(h.probe.hits.map((p) => p.hit.castId)).size).toBe(1);
    expect(h.game.forestKits.beams).toHaveLength(0);
  });

  it('follows the cursor, the facing and the auto-aim target at 6 m/s', () => {
    const h = make(LUNA);
    h.frame.cursorX = 6;
    press(h, 'qPressed');
    h.frame.cursorX = -6;
    const beam = h.game.forestKits.beams[0]!;
    const x = beam.x;
    step(h.game, 0.5);
    expect(x - beam.x).toBeCloseTo(3, 1);
    step(h.game, 1.45);
    expect(beam.x).toBeLessThan(-5);

    const cone = make(LUNA);
    cone.frame.facingCone = 0.4;
    press(cone, 'qPressed');
    cone.frame.aimX = 0;
    cone.frame.aimZ = 1;
    step(cone.game, 1.5);
    expect(cone.game.forestKits.beams[0]!.z).toBeCloseTo(5, 1);

    const auto = make(LUNA);
    auto.frame.autoAim = true;
    const e = dummy(auto, 5);
    press(auto, 'qPressed');
    e.x = 2;
    e.z = 3;
    step(auto.game, 1);
    expect(auto.game.forestKits.beams[0]!.x).toBeCloseTo(2, 1);
    expect(auto.game.forestKits.beams[0]!.z).toBeCloseTo(3, 1);
  });
});

describe('Dream Dust', () => {
  function dusted(setup?: (e: EnemyState) => void): { h: Harness; e: EnemyState } {
    const h = make(LUNA);
    h.frame.cursorX = 5;
    const e = awake(h, 5);
    setup?.(e);
    press(h, 'ePressed');
    return { h, e };
  }

  it('reaches 6 m, 2.8 m around it, and sleep lasts 2.5 s, 1.2 s for elites', () => {
    const h = make(LUNA);
    h.frame.cursorX = 10;
    const inside = awake(h, 6, 2.6);
    const outside = awake(h, 6, -4);
    const elite = awake(h, 7);
    elite.elite = true;
    press(h, 'ePressed');
    expect(enemyAsleep(h.game, inside)).toBe(true);
    expect(enemyAsleep(h.game, outside)).toBe(false);
    expect(lost(inside)).toBe(0);
    step(h.game, 1.1);
    expect(elite.state).toBe('stunned');
    step(h.game, 0.15);
    expect(elite.state).not.toBe('stunned');
    step(h.game, 1.15);
    expect(inside.state).toBe('stunned');
    step(h.game, 0.15);
    expect(inside.state).not.toBe('stunned');
    expect(h.game.forestKits.sleepers).toHaveLength(0);
  });

  it('wakes on the first hero hit, which does half as much again', () => {
    const { h, e } = dusted();
    expect(heroStrike(h, e)).toBeCloseTo(15, 5);
    expect(enemyAsleep(h.game, e)).toBe(false);
    step(h.game, 0.05);
    expect(e.state).not.toBe('stunned');
    expect(heroStrike(h, e)).toBeCloseTo(10, 5);
  });

  it('sleeps through allies, burning, reactions, retaliation and lasting damage', () => {
    const { h, e } = dusted();
    const quiet: [string, object][] = [
      ['assist', {}],
      ['burn', {}],
      ['reaction', { reaction: true }],
      ['ability', { heroHit: true, hitHeroHit: false }],
      ['ability', { heroHit: true, noImpact: true }],
    ];
    for (const [source, opts] of quiet) {
      expect(damageEnemy(h.game, e, 10, null, source, opts), source).toBeCloseTo(10, 5);
      expect(enemyAsleep(h.game, e), source).toBe(true);
    }
    step(h.game, 1);
    expect(e.state).toBe('stunned');
  });

  it('gives back a longer stagger that was there before', () => {
    const { h, e } = dusted((x) => {
      x.state = 'stunned';
      x.stunT = 5;
    });
    heroStrike(h, e);
    step(h.game, 1);
    expect(e.state).toBe('stunned');
  });

  it('never touches a wavering enemy and only slows a boss by 20%', () => {
    const h = make(LUNA);
    const w = awake(h, 5);
    w.waverUsed = false;
    startWaver(h.game, w);
    const boss = awake(h, 5, 1);
    boss.isBoss = true;
    const before = boss.state;
    h.frame.ePressed = true;
    h.game.buffers.e = 0.2;
    ABILITY_DEFS.dreamDust.cast(h.game, h.game.activeHero(), {
      frame: h.frame,
      aimX: 1,
      aimZ: 0,
      target: null,
      auto: false,
      prefYaw: 0,
    });
    expect(w.state).toBe('waver');
    expect(h.game.forestKits.sleepers).toHaveLength(0);
    expect(boss.state).toBe(before);
    expect(boss.slowFactor).toBeCloseTo(0.8, 5);
    expect(boss.slowT).toBeCloseTo(2.5, 5);
  });
});

describe('Bramble Run', () => {
  it('dashes 6 m through enemies for 16 and leaves briars: 6 every 0.5 s for 2.5 s', () => {
    const h = make(BRIAR);
    const onWay = dummy(h, 3, 1.2);
    const aside = dummy(h, 3, -3.5);
    const c = crystal(h, 4);
    press(h, 'qPressed');
    expect(h.game.activeHero().dashT).toBeGreaterThan(0);
    step(h.game, 0.35);
    expect(h.game.activeHero().x).toBeCloseTo(6, 2);
    expect(lost(onWay)).toBeCloseTo(16, 5);
    expect(onWay.mark).toBe('earth');
    expect(c.hp).toBe(500 - 8);
    const dash = h.probe.hits.length;
    onWay.x = 3;
    onWay.z = 0;
    onWay.vx = onWay.vz = 0;
    step(h.game, 3);
    expect(lost(onWay)).toBeCloseTo(16 + 5 * 6, 5);
    expect(lost(aside)).toBe(0);
    expect(h.probe.hits.slice(dash).every((p) => !p.hit.heroHit)).toBe(true);
    expect(h.game.forestKits.strips).toHaveLength(0);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
  });

  it('marks with earth by the dash only, so standing in briars never sets off reactions', () => {
    const h = make(BRIAR);
    press(h, 'qPressed');
    step(h.game, 0.35);
    const e = dummy(h, 3);
    e.mark = 'fire';
    e.markT = 10;
    step(h.game, 1.2);
    expect(lost(e)).toBeCloseTo(2 * 6, 5);
    expect(e.mark).toBe('fire');
  });

  it('roots each enemy once for 0.4 s, never a boss or a wavering one', () => {
    const h = make(BRIAR);
    press(h, 'qPressed');
    step(h.game, 0.4);
    const e = awake(h, 3);
    const w = awake(h, 4);
    w.waverUsed = false;
    startWaver(h.game, w);
    h.game.stepFixed(FIXED_DT);
    expect(e.state).toBe('stunned');
    expect(e.stunT).toBeLessThanOrEqual(0.4);
    expect(w.state).toBe('waver');
    step(h.game, 0.45);
    expect(e.state).not.toBe('stunned');
    e.x = 3;
    e.z = 0;
    step(h.game, 0.1);
    expect(e.state).not.toBe('stunned');
  });
});

describe('Pack Howl', () => {
  it('makes team and allies hit 20% harder for 5 s, also after a swap, and does not stack', () => {
    const h = make(BRIAR);
    const e = dummy(h, 8);
    press(h, 'ePressed');
    expect(heroStrike(h, e)).toBeCloseTo(12, 5);
    expect(damageEnemy(h.game, e, 10, null, 'assist')).toBeCloseTo(12, 5);
    expect(damageEnemy(h.game, e, 10, null, 'burn')).toBeCloseTo(10, 5);
    expect(damageEnemy(h.game, e, 10, null, 'ambush')).toBeCloseTo(10, 5);
    h.game.activeHero().cooldowns.e = 0;
    press(h, 'ePressed');
    expect(heroStrike(h, e)).toBeCloseTo(12, 5);
    press(h, 'swapPressed');
    expect(h.game.activeIndex).toBe(1);
    expect(heroStrike(h, e)).toBeCloseTo(12, 5);
    step(h.game, 4.9);
    expect(heroStrike(h, e)).toBeCloseTo(12, 5);
    step(h.game, 0.15);
    expect(heroStrike(h, e)).toBeCloseTo(10, 5);
  });

  it('makes enemies within 5 m flinch 0.6 s and hurts nobody', () => {
    const h = make(BRIAR);
    const near = awake(h, 4.8);
    const far = awake(h, 7);
    press(h, 'ePressed');
    expect(near.state).toBe('stunned');
    expect(near.stunT).toBeCloseTo(0.6, 1);
    expect(far.state).not.toBe('stunned');
    expect(lost(near)).toBe(0);
    step(h.game, 0.65);
    expect(near.state).not.toBe('stunned');
  });
});

describe('forest kits: swap, defeat and the end of a run', () => {
  it('ends what follows the hero on a swap', () => {
    const l = make(LUNA);
    press(l, 'qPressed');
    press(l, 'swapPressed');
    expect(l.game.activeIndex).toBe(1);
    expect(l.game.forestKits.beams).toHaveLength(0);

    const d = make(DUSK);
    press(d, 'ePressed');
    press(d, 'swapPressed');
    const other = d.game.activeHero();
    other.invuln = 0;
    expect(d.game.forestKits.lives).toHaveLength(0);
    expect(damageHero(d.game, other, 10, 'test')).toBe('hit');

    const p = make(DUSK);
    press(p, 'qPressed');
    press(p, 'swapPressed');
    expect(p.game.activeIndex).toBe(0);
    step(p.game, 0.4);
    if (p.game.activeIndex === 0) press(p, 'swapPressed');
    expect(p.game.activeIndex).toBe(1);
    expect(heroLost(p.game)).toBeNull();

    const b = make(BRIAR);
    press(b, 'qPressed');
    press(b, 'swapPressed');
    expect(b.game.activeIndex).toBe(0);
    step(b.game, 3.2);
    expect(b.game.forestKits.strips).toHaveLength(0);
  });

  it('ends cleanly when the hero falls mid-ability', () => {
    const cases: [PlayableId[], 'qPressed' | 'ePressed'][] = [
      [DUSK, 'qPressed'],
      [LUNA, 'qPressed'],
      [BRIAR, 'qPressed'],
    ];
    for (const [team, key] of cases) {
      const h = make(team);
      press(h, key);
      const hero = h.game.activeHero();
      hero.invuln = 0;
      expect(damageHero(h.game, hero, 999, 'test')).toBe('down');
      step(h.game, 0.1);
      expect(h.game.forestKits.beams).toHaveLength(0);
      expect(hero.dashT).toBe(0);
      expect(hero.leapDur).toBe(0);
      step(h.game, 3);
      expect(h.game.forestKits).toMatchObject({ dusks: [], strips: [], sleepers: [], claws: [] });
      expect(h.vfx.stats.activeTelegraphs).toBe(0);
    }
  });

  it('leaves nothing behind after defeat, a new run or dispose', () => {
    for (const end of ['defeat', 'reset', 'dispose'] as const) {
      for (const team of [DUSK, LUNA, BRIAR]) {
        const h = make(team);
        awake(h, 5);
        press(h, 'ePressed');
        press(h, 'qPressed');
        const hero = h.game.activeHero();
        if (end === 'defeat') {
          h.game.mode = 'defeat';
          h.game.stepFixed(FIXED_DT);
        } else if (end === 'reset') h.game.resetRun(9);
        else h.game.dispose();
        expect(h.game.forestKits, `${end} ${hero.id}`).toEqual({
          dusks: [],
          lives: [],
          claws: [],
          beams: [],
          sleepers: [],
          strips: [],
          howlT: 0,
        });
        expect(heroLost(h.game)).toBeNull();
        if (end !== 'reset') expect([hero.leapDur, hero.dashT, hero.y]).toEqual([0, 0, 0]);
      }
    }
  });
});

describe('the bot and the forest kits', () => {
  it('uses each ability when it helps', () => {
    const h = make(DUSK);
    const e = awake(h, 4);
    const ctx = { game: h.game, hero: h.game.activeHero(), target: e, d: 4, bossThreat: false, many: true };
    expect(forestKitBotUse('duskPounce', ctx)).toBe(true);
    expect(forestKitBotUse('duskPounce', { ...ctx, d: 0.8 })).toBe(false);
    expect(forestKitBotUse('brambleRun', { ...ctx, d: 8 })).toBe(false);
    expect(forestKitBotUse('moonbeam', { ...ctx, target: null })).toBe(false);
    expect(forestKitBotUse('nineLives', ctx)).toBe(false);
    e.state = 'telegraph';
    expect(forestKitBotUse('nineLives', ctx)).toBe(true);
    expect(forestKitBotUse('dreamDust', ctx)).toBe(true);
    expect(forestKitBotUse('dreamDust', { ...ctx, target: { ...e, isBoss: true } })).toBe(false);
    expect(forestKitBotUse('packHowl', ctx)).toBe(true);
    h.game.forestKits.howlT = 2;
    expect(forestKitBotUse('packHowl', ctx)).toBe(false);
  });
});

describe('forest kits under the real forest rule', () => {
  it('opens a real shade where Dusk Pounce began', () => {
    const h = makeForest(1, DUSK);
    const { arenaCenterX: x, arenaCenterZ: z } = h.game;
    moveHero(h, x, z);
    forestDummy(h, x + 4, z);
    h.frame.qPressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.qPressed = false;
    const kit = h.rule.shades.filter((s) => s.kind === 'kit');
    expect(kit).toHaveLength(1);
    expect(kit[0]!.radius).toBeCloseTo(1.6, 5);
    expect(Math.hypot(kit[0]!.x - x, kit[0]!.z - z)).toBeLessThan(0.3);
    expect(h.game.forestKits.dusks).toHaveLength(0);
    runForest(h, 5);
    expect(h.rule.shades.some((s) => s.kind === 'kit')).toBe(false);
  });

  it.each([DUSK, LUNA, BRIAR])('casts both abilities of %s and leaves nothing behind', (...team: PlayableId[]) => {
    const h = makeForest(1, team);
    const { arenaCenterX: x, arenaCenterZ: z } = h.game;
    moveHero(h, x, z);
    const e = forestDummy(h, x + 3, z);
    for (const key of ['qPressed', 'ePressed'] as const) {
      h.frame[key] = true;
      h.game.stepFixed(FIXED_DT);
      h.frame[key] = false;
      expect(h.game.activeHero().cooldowns[key === 'qPressed' ? 'q' : 'e']).toBeGreaterThan(0);
      runForest(h, 6);
    }
    if (team[0] !== 'lunadust') expect(e.hp).toBeLessThan(e.maxHp);
    const k = h.game.forestKits;
    expect([k.dusks, k.lives, k.claws, k.beams, k.sleepers, k.strips].every((l) => l.length === 0)).toBe(true);
    expect(k.howlT).toBe(0);
  });
});

async function winRate(team: PlayableId[], startSeed: number): Promise<number> {
  let wins = 0;
  for (let seed = startSeed; seed < startSeed + 40; seed++) {
    const world = createStubWorld();
    const ui = createStubUi();
    const save = createFreshSave();
    save.settings.aim = 'auto';
    save.tutorialDone = true;
    save.team = [...team];
    save.tamed = team.filter((id) => id in TUNING.enemies) as WildId[];
    const run = new RunFlow({
      stage: createStubStage(),
      world,
      vfx: createStubVfx(),
      audio: createStubAudio(),
      ui,
      save,
      seed,
      delayScale: 0,
    });
    const frame = createInputFrame();
    run.initForRun({ islet: 0, autopilot: true, team: [...team] });
    fullStrength(run.game!);
    for (let i = 0; i < 60 * 60 * 20 && ui.summaries.length === 0; i++) {
      run.update(frame, FIXED_DT, FIXED_DT);
      world.update(FIXED_DT, run.game!.tmpVec.set(0, 0, 0));
      if (run.mode === 'transition' || run.mode === 'ending' || run.mode === 'summary') {
        for (let j = 0; j < 24; j++) await Promise.resolve();
      } else if (i % 30 === 0) await Promise.resolve();
    }
    expect(ui.summaries.length, `seed ${seed} finishes`).toBeGreaterThan(0);
    if (ui.summaries[0]!.won) wins++;
    run.dispose();
  }
  return wins / 40;
}

describe('forest familiars in the meadow, 40 bot runs per team', () => {
  const teams: [PlayableId[], number][] = [
    [['duskpaw', 'cometPup', 'rippleDrake'], 8400],
    [['cinderKit', 'lunadust', 'rippleDrake'], 8500],
    [['cinderKit', 'cometPup', 'briarfang'], 8600],
  ];
  for (const [team, seed] of teams) {
    it(`${team.join(' + ')} wins between 40% and 75%`, async () => {
      const rate = await winRate(team, seed + Number(process.env.FOREST_KITS_SEED ?? 0));
      if (process.env.FOREST_KITS_LOG) console.log(team.join('+'), rate);
      expect(rate).toBeGreaterThanOrEqual(0.4);
      expect(rate).toBeLessThanOrEqual(0.75);
    }, 180000);
  }
});
