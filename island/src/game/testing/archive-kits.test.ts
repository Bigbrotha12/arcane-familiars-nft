import { describe, expect, it } from 'vitest';
import type { Element, PlayableId, StageId, WildId } from '../../core/contracts.ts';
import { ABILITY_DEFS, repeatAbility, rewriteSource } from '../abilities.ts';
import { archiveKitBotUse } from '../archive/bot-kits.ts';
import { ARCHIVE_KITS, archiveGuardFactor, foldActive } from '../archive/kits.ts';
import { damageHero, downHero, startWaver } from '../combat.ts';
import type { CrystalState, EnemyState } from '../entities.ts';
import { createInputFrame } from '../entities.ts';
import { Game } from '../sim.ts';
import { stageById } from '../stages/index.ts';
import { MEADOW } from '../stages/meadow.ts';
import type { HitInfo, StageRule } from '../stages/types.ts';
import type { AbilityId } from '../tuning.ts';
import { FIXED_DT, PLAYABLES, TUNING } from '../tuning.ts';
import { dummy as forestDummy, hideIn, makeForest, old, run as runForest } from './forest-rule-harness.ts';
import type { TestHarness } from './helpers.ts';
import { spawnDummyAt, step, plainStats } from './helpers.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import { runTeamBalance } from './teamBalance.ts';

interface Probe {
  areas: { x: number; z: number; radius: number; element: Element; castId?: number }[];
  strikes: HitInfo[];
  hits: { id: number; hit: HitInfo }[];
}

interface Harness extends TestHarness {
  probe: Probe;
}

const QUILL: PlayableId[] = ['quillcoil', 'cinderKit', 'cometPup'];
const GLYPH: PlayableId[] = ['glyphstone', 'cometPup', 'rippleDrake'];
const FOLD: PlayableId[] = ['foldwing', 'cinderKit', 'rippleDrake'];
const TEAMS = [QUILL, GLYPH, FOLD];
const STAGES: StageId[] = ['meadow', 'caves', 'ember', 'frost', 'forest', 'archive'];
const IDS = Object.keys(ABILITY_DEFS) as AbilityId[];
const REWRITABLE = IDS.filter((id) => ABILITY_DEFS[id].rewritable);

function make(team: PlayableId[], id: StageId = 'meadow'): Harness {
  const probe: Probe = { areas: [], strikes: [], hits: [] };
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
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const game = new Game({ world, vfx, audio, stage }, 5, team, { ...MEADOW, id, createRule: () => rule });
  plainStats(game);
  return ready({ game, world, vfx, audio, stage, frame: createInputFrame(), probe });
}

function ready(h: Harness): Harness {
  h.game.placeAtIslet(0);
  h.game.frame = h.frame;
  h.game.crystals.length = 0;
  const hero = h.game.activeHero();
  hero.x = hero.z = hero.prevX = hero.prevZ = 0;
  h.frame.aimX = 1;
  h.frame.aimZ = 0;
  h.frame.cursorX = 5;
  h.frame.cursorZ = 0;
  return h;
}

function dummy(h: Harness, x: number, z = 0, wild: WildId = 'fernhop'): EnemyState {
  const e = spawnDummyAt(h, wild, x, z);
  e.hp = e.maxHp = 1000;
  e.waverUsed = true;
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
    noted: true,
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

const flying = (h: Harness): number => h.vfx.stats.projectiles - h.vfx.stats.destroyedProjectiles;

const emptyKits = { inks: [], wards: [], tablets: [], cranes: [], folds: [] };

function pin(e: EnemyState, x: number, z: number): void {
  e.x = x;
  e.z = z;
  e.vx = e.vz = 0;
}

function cast(h: Harness, id: AbilityId, target: EnemyState | null = null, power = 0): boolean {
  const { game, frame } = h;
  const ctx = { frame, aimX: 1, aimZ: 0, target, auto: false, prefYaw: Math.PI / 2 };
  const hero = game.activeHero();
  return power ? repeatAbility(game, hero, ABILITY_DEFS[id], ctx, power) : ABILITY_DEFS[id].cast(game, hero, ctx);
}

describe('archive kits: table and wiring', () => {
  it('keeps the numbers of the design', () => {
    const K = ARCHIVE_KITS;
    expect(K.flourish).toMatchObject({ cooldown: 8, distance: 6, duration: 0.5, invuln: 0.3, damage: 14 });
    expect(K.flourish).toMatchObject({ inkTime: 2.5, inkTick: 0.5, inkDamage: 5, slow: 0.35 });
    expect(K.rewrite).toMatchObject({ cooldown: 12, power: 0.7 });
    expect(K.wardStone).toMatchObject({ cooldown: 13, range: 5, radius: 3, duration: 5, guard: 0.4 });
    expect(K.tabletToss).toMatchObject({ cooldown: 9, targets: 4, leap: 7, damage: 20, refund: 1 });
    expect(K.thousandCranes).toMatchObject({ cooldown: 13, cranes: 8, radius: 2.6, duration: 4 });
    expect(K.thousandCranes).toMatchObject({ damage: 7, interval: 0.7 });
    expect(K.foldAway).toMatchObject({ cooldown: 11, duration: 0.8, speedMul: 1.3, radius: 3, damage: 12, push: 3 });
  });

  it.each(STAGES)('works in %s, reports its area in its element and strikes blocks', (id) => {
    for (const team of TEAMS) {
      for (const slot of ['q', 'e'] as const) {
        const h = make(team, id);
        const hero = h.game.activeHero();
        dummy(h, 2);
        const def = ABILITY_DEFS[slot === 'q' ? PLAYABLES[hero.id].qId : PLAYABLES[hero.id].eId];
        press(h, slot === 'q' ? 'qPressed' : 'ePressed');
        expect(hero.cooldowns[slot], def.id).toBeCloseTo(def.cooldown, 5);
        const { castId } = hero;
        step(h.game, 1);
        expect(h.probe.areas.length, def.id).toBeGreaterThan(0);
        expect(h.probe.areas.every((a) => a.element === hero.element)).toBe(true);
        expect(h.probe.strikes.length, def.id).toBeGreaterThan(0);
        expect(h.probe.strikes.every((s) => s.castId === castId && s.heroHit && s.heavy && s.ability)).toBe(true);
        expect(h.probe.hits.every((p) => p.hit.castId === castId || p.hit.castId === 0)).toBe(true);
      }
    }
  });

  it.each(TEAMS)('aims both abilities of %s by itself, with a facing and with a cursor', (...team: PlayableId[]) => {
    for (const mode of ['auto', 'cone', 'cursor'] as const) {
      for (const key of ['qPressed', 'ePressed'] as const) {
        const h = make(team);
        const e = dummy(h, 0, 2.4);
        h.frame.autoAim = mode === 'auto';
        h.frame.facingCone = mode === 'cone' ? 0.4 : 0;
        h.frame.aimX = mode === 'cursor' ? 0 : 0.1;
        h.frame.aimZ = 1;
        h.frame.cursorX = mode === 'cursor' ? 0 : 5;
        h.frame.cursorZ = mode === 'cursor' ? 2.4 : 0;
        press(h, key);
        step(h.game, 1.5);
        expect(lost(e), `${team[0]} ${key} ${mode}`).toBeGreaterThan(0);
      }
    }
  });
});

describe('Flourish', () => {
  it('glides 6 m along an S in 0.5 s, untouchable for the first 0.3 s', () => {
    const h = make(QUILL);
    const hero = h.game.activeHero();
    press(h, 'qPressed');
    let left = 0;
    let right = 0;
    let safe = 0;
    for (let t = 0; hero.dashT > 0; t++) {
      if (hero.invuln > 0) safe += FIXED_DT;
      h.game.stepFixed(FIXED_DT);
      left = Math.min(left, hero.z);
      right = Math.max(right, hero.z);
      expect(t * FIXED_DT).toBeLessThan(0.52);
    }
    expect(safe).toBeGreaterThan(0.28);
    expect(safe).toBeLessThan(0.34);
    expect(hero.x).toBeCloseTo(6, 2);
    expect(hero.z).toBeCloseTo(0, 2);
    expect(left).toBeLessThan(-0.8);
    expect(right).toBeGreaterThan(0.8);
  });

  it('strikes what it passes once for 14 with a water mark, and its ink stings 5 times for 5 and slows by 35%', () => {
    const h = make(QUILL);
    const e = dummy(h, 3);
    const aside = dummy(h, 3, 5);
    const c = crystal(h, 5);
    press(h, 'qPressed');
    step(h.game, 0.5);
    expect(lost(e)).toBeCloseTo(14, 5);
    expect(e.mark).toBe('water');
    expect(c.hp).toBe(500 - 7);
    const glide = h.probe.hits.length;
    e.mark = 'fire';
    e.markT = 10;
    pin(e, 3, 0);
    step(h.game, 0.1);
    expect(e.slowFactor).toBeCloseTo(0.65, 5);
    step(h.game, 2.6);
    expect(lost(e)).toBeCloseTo(14 + 25, 5);
    expect(e.mark).toBe('fire');
    expect(e.slowFactor).toBe(1);
    expect(lost(aside)).toBe(0);
    expect(h.probe.hits.slice(glide).every((p) => !p.hit.heroHit)).toBe(true);
    expect(h.game.archiveKits.inks).toHaveLength(0);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
  });
});

describe('Ward Stone', () => {
  it('lands up to 5 m away, keeps 40% of the damage off a hero inside and burns enemies there for 5 s', () => {
    const h = make(GLYPH);
    h.frame.cursorX = 9;
    const inside = dummy(h, 7);
    const outside = dummy(h, -3);
    press(h, 'qPressed');
    const ward = h.game.archiveKits.wards[0]!;
    expect([ward.x, ward.z, ward.radius]).toEqual([5, 0, 3]);
    const hero = h.game.activeHero();
    const hurt = (): number => {
      hero.hp = hero.maxHp;
      hero.invuln = 0;
      damageHero(h.game, hero, 20, 'test');
      return hero.maxHp - hero.hp;
    };
    expect(hurt()).toBeCloseTo(20, 5);
    hero.x = 3;
    expect(hurt()).toBeCloseTo(12, 5);
    step(h.game, 1);
    expect(inside.burnDps).toBe(ARCHIVE_KITS.wardStone.burnDps);
    expect(lost(inside)).toBeGreaterThan(2);
    expect(lost(outside)).toBe(0);
    step(h.game, 3.9);
    expect(h.game.archiveKits.wards).toHaveLength(1);
    step(h.game, 0.1);
    expect(h.game.archiveKits.wards).toHaveLength(0);
    expect(hurt()).toBeCloseTo(20, 5);
    step(h.game, 1.1);
    expect(inside.burnDps).toBe(0);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
  });

  it('protects whoever is swapped in', () => {
    const h = make(GLYPH);
    h.frame.cursorX = 1;
    press(h, 'qPressed');
    press(h, 'swapPressed');
    expect(h.game.activeHero().id).toBe('cometPup');
    expect(archiveGuardFactor(h.game, h.game.activeHero())).toBeCloseTo(0.6, 5);
  });

  it('written in ink it is weaker and stings instead of burning', () => {
    const h = make(QUILL);
    h.frame.cursorX = 2;
    const e = dummy(h, 3);
    cast(h, 'wardStone', null, 0.7);
    expect(archiveGuardFactor(h.game, h.game.activeHero())).toBeCloseTo(1 - 0.28, 5);
    step(h.game, 5.1);
    expect(e.burnT).toBe(0);
    expect(lost(e)).toBeCloseTo(5 * ARCHIVE_KITS.wardStone.burnDps * 0.7, 4);
  });
});

describe('Tablet Toss', () => {
  it('leaps between four of five enemies for 20 each, comes back and is ready 3 s sooner', () => {
    const h = make(GLYPH);
    const foes = [dummy(h, 4), dummy(h, 6, 3), dummy(h, 6, -2), dummy(h, 9, 1), dummy(h, 9, 5)];
    press(h, 'ePressed');
    const hero = h.game.activeHero();
    expect(flying(h)).toBe(1);
    let t = FIXED_DT;
    while (h.game.archiveKits.tablets.length > 0) {
      h.game.stepFixed(FIXED_DT);
      t += FIXED_DT;
      expect(t).toBeLessThan(4);
    }
    expect(foes.map(lost).filter((d) => Math.abs(d - 20) < 1e-6)).toHaveLength(4);
    expect(foes.filter((e) => e.hp === 1000)).toHaveLength(1);
    expect(foes.filter((e) => e.mark === 'fire')).toHaveLength(4);
    expect(hero.cooldowns.e).toBeCloseTo(9 - t - 3 + FIXED_DT, 1);
    expect(new Set(h.probe.hits.map((p) => p.hit.castId))).toEqual(new Set([hero.castId]));
    expect(flying(h)).toBe(0);
  });

  it('strikes one enemy only once, gives nothing back for it and never leaps further than 7 m', () => {
    const h = make(GLYPH);
    const near = dummy(h, 4);
    const far = dummy(h, 12.5);
    press(h, 'ePressed');
    step(h.game, 3);
    expect(lost(near)).toBeCloseTo(20, 5);
    expect(lost(far)).toBe(0);
    expect(h.game.activeHero().cooldowns.e).toBeCloseTo(6, 1);
  });

  it('flies to the aimed spot without a target, strikes a crystal on the way once and comes back', () => {
    const h = make(GLYPH);
    h.frame.cursorX = 7;
    const c = crystal(h, 4);
    press(h, 'ePressed');
    step(h.game, 0.35);
    expect(h.game.archiveKits.tablets[0]!.x).toBeGreaterThan(5);
    step(h.game, 1);
    expect(c.hp).toBe(500 - 10);
    expect(h.game.archiveKits.tablets).toHaveLength(0);
  });

  it('goes on when its target falls and leaves wavering ones alone', () => {
    const h = make(GLYPH);
    const first = dummy(h, 6);
    const next = dummy(h, 6, 2);
    const waver = dummy(h, 6, 4);
    waver.waverUsed = false;
    startWaver(h.game, waver);
    press(h, 'ePressed');
    first.state = 'dead';
    step(h.game, 2);
    expect(lost(next)).toBeCloseTo(20, 5);
    expect(lost(waver)).toBe(0);
  });
});

describe('Thousand Cranes', () => {
  it('strikes each enemy near for 7 with a wind mark at most every 0.7 s, for 4 s, with one cast', () => {
    const h = make(FOLD);
    const near = dummy(h, 2.5);
    const far = dummy(h, 4.5);
    press(h, 'qPressed');
    const { castId } = h.game.activeHero();
    step(h.game, 0.6);
    expect(lost(near)).toBeCloseTo(7, 5);
    expect(near.mark).toBe('wind');
    step(h.game, 0.2);
    expect(lost(near)).toBeCloseTo(14, 5);
    step(h.game, 4);
    expect(lost(near)).toBeCloseTo(42, 5);
    expect(lost(far)).toBe(0);
    expect(h.probe.hits.every((p) => p.hit.castId === castId && p.hit.heroHit)).toBe(true);
    expect(h.game.archiveKits).toEqual(emptyKits);
  });

  it('flies with the hero', () => {
    const h = make(FOLD);
    const e = dummy(h, 8);
    press(h, 'qPressed');
    step(h.game, 0.2);
    expect(lost(e)).toBe(0);
    h.game.activeHero().x = 6;
    step(h.game, 0.2);
    expect(lost(e)).toBeCloseTo(7, 5);
  });
});

describe('Fold Away', () => {
  it('is untouchable and 30% faster for 0.8 s, then shoves everything within 3 m by 3 m for 12', () => {
    const h = make(FOLD);
    const hero = h.game.activeHero();
    const e = dummy(h, 2);
    const far = dummy(h, 0, 5);
    press(h, 'ePressed');
    expect(foldActive(h.game, hero)).toBe(true);
    step(h.game, 0.7);
    expect(damageHero(h.game, hero, 30, 'test')).toBe('immune');
    expect(lost(e)).toBe(0);
    step(h.game, 0.15);
    expect(foldActive(h.game, hero)).toBe(false);
    expect(lost(e)).toBeCloseTo(12, 5);
    expect(e.mark).toBe('wind');
    expect(lost(far)).toBe(0);
    expect(damageHero(h.game, hero, 30, 'test')).toBe('hit');
    step(h.game, 1);
    expect(e.x).toBeGreaterThan(4.5);
    expect(e.x).toBeLessThan(5.6);
  });

  it('walks through an enemy at 1.3 times the speed', () => {
    const way = (fold: boolean): number => {
      const h = make(FOLD);
      dummy(h, 2);
      if (fold) press(h, 'ePressed');
      h.frame.moveX = 1;
      step(h.game, 0.7);
      return h.game.activeHero().x;
    };
    expect(way(true) / way(false)).toBeCloseTo(1.3, 1);
  });
});

describe('Rewrite', () => {
  it('never remembers what Quillcoil itself cast', () => {
    const h = make(QUILL);
    const { game } = h;
    expect(rewriteSource(game).id).toBe('flourish');
    press(h, 'swapPressed');
    press(h, 'ePressed');
    step(game, TUNING.swap.cooldown);
    expect(rewriteSource(game).id).toBe('blazeRing');
    h.frame.pickHero = 0;
    game.stepFixed(FIXED_DT);
    h.frame.pickHero = -1;
    const hero = game.activeHero();
    expect(hero.id).toBe('quillcoil');
    press(h, 'qPressed');
    step(game, 1);
    expect(rewriteSource(game).id).toBe('blazeRing');
    press(h, 'ePressed');
    expect(hero.castKind).toBe('blazeRing');
    expect(hero.cooldowns.e).toBeCloseTo(12, 5);
  });

  it('writes a Flourish at 70% when the last ability belongs to one familiar alone', () => {
    const h = make(QUILL);
    h.game.lastAbility = { heroIndex: 1, id: 'nineLives' };
    const e = dummy(h, 3);
    press(h, 'ePressed');
    step(h.game, 0.5);
    expect(lost(e)).toBeCloseTo(14 * 0.7, 5);
    expect(h.game.activeHero().cooldowns.q).toBe(0);
  });

  it('looks for a target as far as the ability it repeats', () => {
    const h = make(QUILL);
    h.frame.autoAim = true;
    h.game.lastAbility = { heroIndex: 1, id: 'tabletToss' };
    const e = dummy(h, 0, 8.5);
    press(h, 'ePressed');
    step(h.game, 1);
    expect(lost(e)).toBeCloseTo(14, 5);
    expect(h.game.activeHero().cooldowns.e).toBeCloseTo(11, 1);
  });

  it.each(['meadow', 'archive'] as const)('repeats every rewritable ability in %s and leaves nothing', (stage) => {
    for (const id of REWRITABLE) {
      const world = createStubWorld();
      const vfx = createStubVfx();
      const audio = createStubAudio();
      const stub = createStubStage();
      const game = new Game({ world, vfx, audio, stage: stub }, 5, QUILL, stageById(stage));
      plainStats(game);
      const probe: Probe = { areas: [], strikes: [], hits: [] };
      const h = ready({ game, world, vfx, audio, stage: stub, frame: createInputFrame(), probe });
      const e = dummy(h, 2);
      game.lastAbility = { heroIndex: 1, id };
      const hero = game.activeHero();
      h.frame.autoAim = true;
      press(h, 'ePressed');
      expect(hero.cooldowns.e, id).toBeCloseTo(12, 5);
      expect(game.castElement.get(hero.castId), id).toBe('water');
      expect(game.powerOf(hero.castId), id).toBe(0.7);
      expect(game.lastAbility.id).toBe(id);
      // Past the ring that shows Rewrite is ready again.
      step(game, 13);
      expect(e.mark === null || e.mark === 'water', id).toBe(true);
      expect(game.archiveKits, id).toEqual(emptyKits);
      expect([hero.dashT, hero.leapDur, hero.y], id).toEqual([0, 0, 0]);
      expect(vfx.stats.activeTelegraphs, id).toBe(0);
    }
  });
});

describe('ending early', () => {
  it('ends cranes and the fold with a swap, with no gust and no borrowed protection', () => {
    const h = make(FOLD);
    const e = dummy(h, 2);
    const hero = h.game.activeHero();
    press(h, 'qPressed');
    press(h, 'ePressed');
    step(h.game, 0.1);
    press(h, 'swapPressed');
    expect(h.game.activeHero().id).toBe('cinderKit');
    expect(h.game.archiveKits).toEqual(emptyKits);
    expect(hero.invuln).toBe(0);
    // The swap itself may have set it on fire.
    e.burnT = 0;
    const { hp } = e;
    step(h.game, 2);
    expect(e.hp).toBe(hp);
  });

  it('lets a thrown tablet come back to whoever is out, and pays its thrower', () => {
    const h = make(GLYPH);
    dummy(h, 5);
    dummy(h, 5, 2);
    press(h, 'ePressed');
    press(h, 'swapPressed');
    step(h.game, 2);
    expect(h.game.archiveKits.tablets).toHaveLength(0);
    expect(h.game.heroes[0]!.cooldowns.e).toBeCloseTo(9 - 2 - 1, 1);
  });

  it('leaves nothing behind after a defeat, a victory, a new run or dispose', () => {
    for (const end of ['defeat', 'victory', 'reset', 'dispose'] as const) {
      for (const team of TEAMS) {
        for (const key of ['qPressed', 'ePressed'] as const) {
          const h = make(team);
          dummy(h, 5);
          press(h, key);
          step(h.game, 0.1);
          const hero = h.game.activeHero();
          if (end === 'defeat') {
            for (const other of h.game.heroes) if (other !== hero) other.down = true;
            downHero(h.game, hero);
            h.game.stepFixed(FIXED_DT);
          } else if (end === 'victory') {
            h.game.mode = 'victory';
            h.game.stepFixed(FIXED_DT);
          } else if (end === 'reset') h.game.resetRun(9);
          else h.game.dispose();
          const label = `${end} ${hero.id} ${key}`;
          expect(h.game.archiveKits, label).toEqual(emptyKits);
          expect(h.vfx.stats.activeTelegraphs, label).toBe(0);
          expect(flying(h), label).toBe(0);
          if (end !== 'reset') expect([hero.dashT, hero.leapDur, hero.y], label).toEqual([0, 0, 0]);
        }
      }
    }
  });

  it.each(IDS)('takes every mark of %s off the ground after its familiar is knocked out in the middle of it', (id) => {
    const owner = Object.values(PLAYABLES).find((p) => p.qId === id || p.eId === id)!.id;
    const others = (['cinderKit', 'cometPup', 'rippleDrake'] as const).filter((x) => x !== owner);
    for (const wait of [0, 0.1, 0.3]) {
      const h = make([owner, others[0]!, others[1]!]);
      dummy(h, 2.5);
      expect(cast(h, id)).toBe(true);
      step(h.game, wait);
      downHero(h.game, h.game.activeHero());
      expect(h.game.abilityTelegraph).toBeNull();
      step(h.game, 14);
      expect(h.vfx.stats.activeTelegraphs, `${id} ${wait}`).toBe(0);
      expect(flying(h), `${id} ${wait}`).toBe(0);
      expect(h.game.archiveKits).toEqual(emptyKits);
    }
  });

  it('takes the circle of Blaze Ring away when the run is won or begun anew during it', () => {
    for (const end of ['victory', 'reset'] as const) {
      const h = make(['cinderKit', 'cometPup', 'rippleDrake']);
      press(h, 'ePressed');
      expect(h.vfx.stats.activeTelegraphs).toBe(1);
      if (end === 'reset') h.game.resetRun(3);
      else {
        h.game.mode = 'victory';
        h.game.stepFixed(FIXED_DT);
      }
      expect(h.vfx.stats.activeTelegraphs, end).toBe(0);
    }
  });
});

describe('archive kits under the real forest rule', () => {
  it.each(TEAMS)('spring at most one ambush per ability of %s', (...team: PlayableId[]) => {
    for (const key of ['qPressed', 'ePressed'] as const) {
      const h = makeForest(1, team);
      const shade = old(h);
      hideIn(h, shade, 2);
      for (const dx of [1.8, 2.4]) forestDummy(h, shade.x + dx, shade.z);
      h.game.events.length = 0;
      h.frame[key] = true;
      h.game.stepFixed(FIXED_DT);
      h.frame[key] = false;
      let sprung = 0;
      const seen = new Set<object>();
      runForest(h, 5, () => {
        for (const e of h.game.events) {
          if (e.type !== 'ambush' || seen.has(e)) continue;
          seen.add(e);
          sprung++;
        }
      });
      // Only the rune strikes nobody.
      const strikes = PLAYABLES[team[0]!][key === 'qPressed' ? 'qId' : 'eId'] !== 'wardStone';
      expect(sprung, `${team[0]} ${key}`).toBe(strikes ? 1 : 0);
    }
  });
});

describe('the bot and the archive kits', () => {
  it('uses each ability when it helps', () => {
    const h = make(FOLD);
    const { game } = h;
    const e = dummy(h, 2);
    const ctx = { game, hero: game.activeHero(), target: e, d: 2, bossThreat: false, many: true };
    expect(archiveKitBotUse('flourish', ctx)).toBe(true);
    expect(archiveKitBotUse('flourish', { ...ctx, d: 8 })).toBe(false);
    expect(archiveKitBotUse('wardStone', ctx)).toBe(true);
    expect(archiveKitBotUse('wardStone', { ...ctx, many: false })).toBe(false);
    expect(archiveKitBotUse('tabletToss', ctx)).toBe(true);
    expect(archiveKitBotUse('tabletToss', { ...ctx, target: null })).toBe(false);
    expect(archiveKitBotUse('thousandCranes', ctx)).toBe(true);
    expect(archiveKitBotUse('foldAway', ctx)).toBe(false);
    e.state = 'telegraph';
    expect(archiveKitBotUse('foldAway', ctx)).toBe(true);
    pin(e, 6, 0);
    expect(archiveKitBotUse('thousandCranes', { ...ctx, d: 6 })).toBe(false);
  });

  it('rewrites when the ability it would repeat is of use', () => {
    const h = make(QUILL);
    const { game } = h;
    const ctx = { game, hero: game.activeHero(), target: dummy(h, 3), d: 3, bossThreat: false, many: false };
    const use = (id: AbilityId): boolean => {
      game.lastAbility = { heroIndex: 1, id };
      return ABILITY_DEFS.rewrite.botUse!(ctx);
    };
    expect(use('blazeRing')).toBe(true);
    expect(use('healingSpring')).toBe(false);
    ctx.hero.hp = 10;
    expect(use('healingSpring')).toBe(true);
  });
});

describe('archive familiars in the meadow', () => {
  // The runs and seeds of the other team tests: 40 runs alone scatter by 7 points.
  it.each<PlayableId[]>([
    ['cinderKit', 'cometPup', 'quillcoil'],
    ['glyphstone', 'cometPup', 'rippleDrake'],
    ['cinderKit', 'foldwing', 'rippleDrake'],
  ])(
    'wins between 40%% and 75%% of 80 bot runs with %s, %s and %s',
    async (...team: PlayableId[]) => {
      const res = await runTeamBalance(team, true, 80, 5000);
      expect([res.finished, res.stuck, res.runErrors]).toEqual([80, 0, 0]);
      expect(res.winRate).toBeGreaterThanOrEqual(0.4);
      expect(res.winRate).toBeLessThanOrEqual(0.75);
    },
    60000
  );
});
