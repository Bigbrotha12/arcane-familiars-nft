import { describe, expect, it, vi } from 'vitest';
import type { Element, PlayableId } from '../../core/contracts.ts';
import { ARCHIVE_DOOR, ARCHIVE_ISLETS, ARCHIVE_LECTERNS, ARCHIVE_PLATES } from '../../world/archive/layout.ts';
import * as shared from '../archive/shared.ts';
import { boonById, publicBoon } from '../boons.ts';
import { damageEnemy, damageHero, triggerSteamAt } from '../combat.ts';
import { STAGE_IDS } from '../save.ts';
import { stageById } from '../stages/index.ts';
import { FIXED_DT, HERO_ORDER, TUNING } from '../tuning.ts';
import { mulberry32 } from '../util.ts';
import type { ArchiveHarness } from './archive-rule-harness.ts';
import { dummy, hit, makeArchive, moveHero, react, run, write } from './archive-rule-harness.ts';
import { makeGame } from './helpers.ts';

const TEAM: readonly PlayableId[] = ['cinderKit', 'cometPup', 'rippleDrake'];
const ENEMIES = { floor: TUNING.enemies.tameThreshold };

const words = (h: ArchiveHarness): Element[] => [...h.rule.page.words];

function center(h: ArchiveHarness): { x: number; z: number } {
  return h.game.isletCenter(h.game.islet);
}

/** Hero in the middle of the hall, looking at nobody. */
function hall(islet = 1, team = TEAM): ArchiveHarness {
  const h = makeArchive(islet, team);
  moveHero(h, center(h).x, center(h).z);
  return h;
}

/** Casts at once, `strength` 1, centred on the hall. */
function cast(h: ArchiveHarness, word: Element, strength = 1, blank = false): void {
  shared.castSpell(h.game, word, strength, center(h).x, center(h).z, blank);
}

describe('healing', () => {
  it('is weaker down here, but never stops: a fifth for resting familiars and Steam Engine', () => {
    const h = hall();
    for (const hero of h.game.heroes) hero.hp = 50;
    run(h, 4);
    expect(h.game.heroes[1]!.hp).toBeCloseTo(50 + 4 * TUNING.benchedRegen * 0.2, 1);
    for (const hero of h.game.heroes) hero.hp = 50;
    h.game.giveBoon('steamEngine');
    triggerSteamAt(h.game, center(h).x, center(h).z, 3);
    for (const hero of h.game.heroes) expect(hero.hp).toBeCloseTo(52);
    const { boonTexts } = h.game.stageDef;
    expect(publicBoon(boonById('steamEngine')!, boonTexts).description).toBe(
      'Steam Burst heals the whole team for 2 HP.'
    );
  });

  it('is the same as ever on the other stages', () => {
    for (const id of STAGE_IDS) {
      if (id === 'archive') continue;
      const def = stageById(id);
      expect([def.benchRegenMul ?? 1, def.steamEngineMul ?? 1, def.boonTexts]).toEqual([1, 1, undefined]);
    }
  });
});

describe('words', () => {
  it('writes the element of the strike that set the reaction off', () => {
    const h = hall();
    const e = dummy(h, 3, 0);
    react(h, e, 'light');
    expect(words(h)).toEqual(['light']);
    expect(h.game.events).toContainEqual({ type: 'word', element: 'light', x: e.x, z: e.z, source: 'reaction' });
  });

  it('takes one word per cast, however many enemies react', () => {
    const h = hall();
    const list = [dummy(h, 3, 0), dummy(h, 0, 3), dummy(h, -3, 0)];
    const id = react(h, list[0]!, 'light');
    react(h, list[1]!, 'light', id);
    run(h, 1);
    react(h, list[2]!, 'light', id);
    expect(words(h)).toEqual(['light']);
  });

  it('never takes two within 0.6 s', () => {
    const h = hall();
    const e = dummy(h, 3, 0);
    react(h, e, 'light');
    run(h, 0.55);
    react(h, e, 'fire');
    expect(words(h)).toEqual(['light']);
    run(h, 0.05);
    react(h, e, 'fire');
    expect(words(h)).toEqual(['light', 'fire']);
  });

  it('writes nothing for allies, steam from puddles, plain hits and the extras of a combo', () => {
    const h = hall();
    const e = dummy(h, 3, 0);
    dummy(h, 3, 2);
    e.mark = 'fire';
    e.markT = 5;
    damageEnemy(h.game, e, 1, 'water', 'assist', { heroHit: false });
    damageEnemy(h.game, e, 1, 'water', 'melee', { heroHit: true, castId: 0 });
    triggerSteamAt(h.game, e.x, e.z, 3);
    hit(h, dummy(h, -3, 0), 'fire');
    expect(words(h)).toEqual([]);
    run(h, 1);
    // Gale carries fire to the other one; the shards and pulls after it must stay silent.
    react(h, e, 'wind');
    run(h, 2);
    expect(words(h)).toEqual(['wind']);
  });

  it("lets an ally's mark set up a reaction of the hero", () => {
    const h = hall();
    const e = dummy(h, 3, 0);
    e.mark = 'wind';
    e.markT = 5;
    hit(h, e, 'fire');
    expect(words(h)).toEqual(['fire']);
  });

  it('keeps words through swaps and drops them with the arena, a new hall and a restart', () => {
    const h = hall();
    const e = dummy(h, 3, 0);
    write(h, e, ['light', 'fire']);
    h.game.setActiveHero(2, true, false);
    run(h, 5);
    expect(words(h)).toEqual(['light', 'fire']);
    h.game.director.state = 'cleared';
    h.rule.onArenaCleared?.(h.game, 1);
    expect(words(h)).toEqual([]);
    h.game.director.state = 'combat';
    write(h, e, ['light']);
    h.game.setIsletGeometry(2);
    run(h, FIXED_DT);
    expect(words(h)).toEqual([]);
    write(h, e, ['light']);
    h.game.resetRun(3);
    expect(words(h)).toEqual([]);
    expect(h.rule.page.seq).toBe(0);
  });

  it('writes nothing between two halls', () => {
    const h = hall();
    const e = dummy(h, 3, 0);
    h.game.director.state = 'cleared';
    react(h, e, 'light');
    expect(shared.writeWord(h.game, 'fire', 'lectern', 0)).toBe(false);
    expect(words(h)).toEqual([]);
  });

  it('tells listeners and plays a higher note for each word', () => {
    const h = hall();
    const heard: string[] = [];
    const off = shared.onWord(h.game, (_g, word, source) => heard.push(`${word} ${source}`));
    const play = vi.spyOn(h.audio, 'play');
    const e = dummy(h, 3, 0);
    write(h, e, ['light', 'fire', 'wind']);
    expect(heard).toEqual(['light reaction', 'fire reaction', 'wind reaction']);
    const notes = play.mock.calls.filter(([name]) => name === 'wordWrite').map(([, o]) => o?.variant);
    expect(notes).toEqual([0, 1, 2]);
    off();
    run(h, 1);
    react(h, e, 'fire');
    expect(heard).toHaveLength(3);
  });

  it('is silent and harmless outside the archive', () => {
    const { game } = makeGame();
    expect(shared.getArchiveRule(game)).toBeNull();
    expect(shared.writeWord(game, 'fire', 'dodge', 1)).toBe(false);
    expect(shared.wipeWord(game)).toBe(false);
    expect(shared.pageHud(game)).toBeNull();
    expect(shared.tideLevel(game)).toBe(0);
    expect(shared.inkAt(game, 0, 0)).toBe(false);
    shared.startTide(game);
    shared.castSpell(game, 'fire', 1, 0, 0, false);
  });
});

describe('the page', () => {
  it('shows the spell the active familiar would cast, and how strong', () => {
    const h = hall();
    const e = dummy(h, 3, 0);
    write(h, e, ['light']);
    expect(shared.pageHud(h.game)).toMatchObject({ words: ['light'], next: null, strength: 1 });
    run(h, 0.6);
    react(h, e, 'fire');
    expect(shared.pageHud(h.game)).toMatchObject({ next: 'fire', strength: 1.25 });
    h.game.setActiveHero(2, true, false);
    expect(shared.pageHud(h.game)).toMatchObject({ next: 'water', strength: 1 });
  });

  it('is read 0.4 s after the third word; the last decides, equal earlier ones add 25% each', () => {
    for (const [list, word, strength] of [
      [['fire', 'light', 'wind'], 'wind', 1],
      [['light', 'fire', 'light'], 'light', 1.25],
      [['fire', 'fire', 'fire'], 'fire', 1.5],
    ] as const) {
      const h = hall();
      const spells: unknown[] = [];
      shared.onSpell(h.game, (_g, ...rest) => spells.push(rest));
      write(h, dummy(h, 3, 0), list);
      run(h, 0.4 - 2 * FIXED_DT);
      expect(spells).toEqual([]);
      expect(h.rule.page.words).toHaveLength(3);
      run(h, 3 * FIXED_DT);
      expect(spells).toEqual([[word, strength, false]]);
      expect(words(h)).toEqual([]);
    }
  });

  it('begins the next page with a word written while this one is read', () => {
    const h = hall();
    write(h, dummy(h, 3, 0), ['fire', 'fire', 'light']);
    const page = (h.rule as unknown as { pageSys: { wordAt: number } }).pageSys;
    page.wordAt = -99;
    expect(shared.writeWord(h.game, 'earth', 'dodge', 0)).toBe(true);
    expect(words(h)).toEqual(['fire', 'fire', 'light']);
    run(h, 0.5);
    expect(words(h)).toEqual(['earth']);
  });

  it('is centred on the target of the hero, or else on whoever is nearest to the last word', () => {
    const h = hall();
    const far = dummy(h, 6, 0);
    const near = dummy(h, -4, 0);
    write(h, near, ['fire', 'fire', 'earth']);
    run(h, 0.5, () => (h.game.activeHero().targetId = -1));
    expect(h.game.events.filter((ev) => ev.type === 'spell')).toMatchObject([{ element: 'earth', x: near.x }]);
    run(h, 0.6);
    write(h, near, ['fire', 'fire', 'earth']);
    h.frame.autoAim = false;
    h.frame.facingCone = 0;
    const update = h.rule.update.bind(h.rule);
    h.rule.update = (g, dt) => {
      g.activeHero().targetId = far.id;
      update(g, dt);
    };
    run(h, 0.5);
    expect(h.game.events.filter((ev) => ev.type === 'spell')[1]).toMatchObject({ x: far.x });
  });

  it('waits, full, while nobody is there to hear it', () => {
    const h = hall();
    const e = dummy(h, 3, 0);
    write(h, e, ['fire', 'light', 'light']);
    e.wavering = true;
    e.state = 'waver';
    e.waverT = 99;
    run(h, 4);
    expect(words(h)).toHaveLength(3);
    expect(shared.writeWord(h.game, 'fire', 'dodge', 0)).toBe(false);
    dummy(h, 0, 4);
    run(h, 0.1);
    expect(words(h)).toHaveLength(0);
  });

  it('loses its last word to ink, at most every 3 s, but never a page that is being read', () => {
    const h = hall();
    const e = dummy(h, 3, 0);
    expect(shared.wipeWord(h.game)).toBe(false);
    write(h, e, ['fire', 'light']);
    expect(shared.wipeWord(h.game)).toBe(true);
    expect(words(h)).toEqual(['fire']);
    expect(h.game.events.at(-1)).toMatchObject({ type: 'wordWipe', element: 'light' });
    run(h, 2.9);
    expect(shared.wipeWord(h.game)).toBe(false);
    run(h, 0.1);
    expect(shared.wipeWord(h.game)).toBe(true);
    run(h, 4);
    write(h, e, ['fire', 'light', 'light']);
    expect(shared.wipeWord(h.game)).toBe(false);
  });
});

describe('spells', () => {
  it('Emberfall burns up to six enemies for 26', () => {
    const h = hall();
    const list = Array.from({ length: 8 }, (_, i) => dummy(h, 2 + i * 0.8, i % 2 ? 1.5 : -1.5));
    cast(h, 'fire');
    expect(h.rule.spells.map((s) => s.kind)).toEqual(Array(6).fill('page'));
    const burning = new Set<number>();
    run(h, 1, () => {
      for (const e of list) if (e.burnT > 0) burning.add(e.id);
    });
    expect(burning.size).toBe(6);
    expect(h.game.stats.damageBySource.spell).toBeCloseTo(6 * 26, 5);
    expect(h.rule.spells).toHaveLength(0);
  });

  it('Undertow rolls through the hall: 20 damage, wet, 3 m away, and 2 health for the living', () => {
    const h = hall();
    const near = dummy(h, 2, 0);
    const far = dummy(h, -11, 0);
    for (const hero of h.game.heroes) hero.hp = 50;
    h.game.heroes[2]!.down = true;
    const x0 = near.x;
    cast(h, 'water');
    expect(h.game.heroes.map((hero) => Math.round(hero.hp))).toEqual([52, 52, 50]);
    run(h, 0.2);
    expect(near.hp).toBe(980);
    expect(far.hp).toBe(1000);
    run(h, 1.3);
    expect(far.hp).toBe(980);
    expect([near.mark, far.mark]).toEqual(['water', 'water']);
    expect(near.x - x0).toBeGreaterThan(2.7);
    expect(near.x - x0).toBeLessThan(3.4);
  });

  it('Page Storm draws everything within 8 m together: 16 damage and wind', () => {
    const h = hall();
    const c = center(h);
    const list = [dummy(h, 6, 0), dummy(h, 0, 6), dummy(h, -4, -4)];
    const out = dummy(h, 9.5, 0);
    cast(h, 'wind');
    run(h, 1);
    for (const e of list) {
      expect(e.hp).toBe(984);
      expect(e.mark).toBe('wind');
      expect(Math.hypot(e.x - c.x, e.z - c.z)).toBeLessThan(2);
    }
    expect(out.hp).toBe(1000);
  });

  it('Page Storm never moves a boss', () => {
    const h = hall(4);
    const boss = dummy(h, 5, 0);
    boss.isBoss = true;
    cast(h, 'wind');
    expect([boss.vx, boss.vz]).toEqual([0, 0]);
  });

  it('Illumination strikes the three nearest for 45 and staggers 1.2 s', () => {
    const h = hall();
    const list = [2, 3, 4, 5].map((d) => dummy(h, d, 0));
    for (const e of list) {
      e.state = 'circle';
      e.stunT = 0;
    }
    cast(h, 'light');
    expect(list.map((e) => e.hp)).toEqual([955, 955, 955, 1000]);
    expect(list.map((e) => e.stunT)).toEqual([1.2, 1.2, 1.2, 0]);
  });

  it('Deep Root holds everything within 8 m for 2.5 s; what it holds takes 25% more', () => {
    const h = hall();
    const held = dummy(h, 5, 0);
    const free = dummy(h, 9.5, 0);
    held.state = 'circle';
    held.stunT = 0;
    cast(h, 'earth');
    expect(held.hp).toBe(984);
    expect(held.stunT).toBe(2.5);
    const before = held.hp;
    damageEnemy(h.game, held, 100, null, 'melee', { heroHit: true });
    damageEnemy(h.game, free, 100, null, 'melee', { heroHit: true });
    expect(before - held.hp).toBe(125);
    expect(1000 - free.hp).toBe(100);
    run(h, 2.55);
    held.state = 'stunned';
    held.stunT = 5;
    const later = held.hp;
    damageEnemy(h.game, held, 100, null, 'melee', { heroHit: true });
    expect(later - held.hp).toBe(100);
  });

  it('grows with its strength', () => {
    const h = hall();
    const e = dummy(h, 3, 0);
    cast(h, 'light', 1.5);
    expect(1000 - e.hp).toBeCloseTo(67.5, 5);
  });

  it('writes no words, sets off no reaction and uses up no critical hit', () => {
    const h = hall();
    for (const word of ['fire', 'water', 'wind', 'light', 'earth'] as const) {
      const e = dummy(h, 3, 0);
      e.mark = word === 'fire' ? 'water' : 'fire';
      e.markT = 5;
      h.game.nextCrit = true;
      cast(h, word);
      run(h, 1.5);
      expect(h.game.nextCrit).toBe(true);
    }
    expect(h.game.stats.reactions).toBe(0);
    expect(words(h)).toEqual([]);
  });

  it('never takes a familiar below the point where it can be tamed', () => {
    const h = hall();
    for (const word of ['fire', 'water', 'wind', 'light', 'earth'] as const) {
      const e = dummy(h, 3, 0, 100);
      e.waverUsed = false;
      for (let i = 0; i < 8; i++) {
        e.burnT = 0;
        cast(h, word, 1.5);
        run(h, 1, () => (e.burnT = 0));
      }
      expect(e.hp).toBeCloseTo(100 * ENEMIES.floor + 1, 5);
      expect(e.wavering).toBe(false);
      h.game.enemies.length = 0;
    }
  });

  it('does not set fire to somebody who has nothing left to lose', () => {
    const h = hall();
    const e = dummy(h, 3, 0, 100);
    e.hp = 31;
    cast(h, 'fire');
    run(h, 4);
    expect(e.hp).toBe(31);
  });

  it('leaves nobody off the ground, wherever a pull or wave finds them', () => {
    const rng = mulberry32(99);
    let checked = 0;
    let farthest = 0;
    for (const islet of [1, 2, 3, 4]) {
      const h = makeArchive(islet);
      const isl = ARCHIVE_ISLETS[islet]!;
      const list = Array.from({ length: 50 }, () => dummy(h, 0, 0));
      const free = (r: number): { x: number; z: number } => {
        for (;;) {
          const a = rng() * Math.PI * 2;
          const d = Math.sqrt(rng()) * isl.radius;
          h.game.moveEntity(isl.x + Math.cos(a) * d, isl.z + Math.sin(a) * d, 0, 0, r);
          const p = { x: h.game.moveResX, z: h.game.moveResZ };
          if (h.world.isWalkable(p.x, p.z)) return p;
        }
      };
      for (let round = 0; round < 50; round++) {
        const at = free(0.5);
        moveHero(h, at.x, at.z);
        for (const e of list) {
          const p = free(e.radius);
          e.x = p.x;
          e.z = p.z;
          farthest = Math.max(farthest, Math.hypot(p.x - isl.x, p.z - isl.z) / isl.radius);
          e.vx = e.vz = 0;
          e.hp = e.maxHp;
          e.state = 'stunned';
          e.stunT = 999;
        }
        shared.castSpell(h.game, round % 2 ? 'water' : 'wind', 1.5, at.x, at.z, false);
        for (let i = 0; i < 40; i++) {
          h.game.stepFixed(FIXED_DT);
          for (const e of list) {
            if (!h.world.isWalkable(e.x, e.z)) throw new Error(`off the ground in hall ${islet} at ${e.x}, ${e.z}`);
          }
        }
        checked += list.length;
      }
    }
    expect(checked).toBe(10000);
    expect(farthest).toBeGreaterThan(0.85);
  }, 60000);

  it('leaves nothing behind when it frees the guardian', () => {
    const h = hall(4);
    h.game.director.startBoss(h.game);
    const boss = h.game.boss!;
    boss.invulnT = 0;
    boss.graceT = 0;
    boss.state = 'stunned';
    boss.x = center(h).x + 3;
    boss.z = center(h).z;
    boss.hp = 1;
    cast(h, 'light');
    if (h.game.mode === 'playing') run(h, 0.1);
    expect(h.game.mode).toBe('victory');
    h.rule.update(h.game, FIXED_DT);
    expect(h.rule.spells).toHaveLength(0);
    expect(words(h)).toHaveLength(0);
  });
});

describe('lecterns', () => {
  const spot = ARCHIVE_LECTERNS.find((l) => l.islet === 1)!;
  const strike = (h: ArchiveHarness, ability: boolean, castId: number, at = spot): boolean =>
    h.rule.onStrike!(h.game, at.x, at.z, 0.5, 10, {
      heroHit: true,
      heavy: false,
      ability,
      dirX: 0,
      dirZ: 1,
      castId,
    });

  it('stand two to an arena and three before the Reader', () => {
    const h = makeArchive();
    expect([1, 2, 3, 4].map((i) => h.rule.lecterns.filter((l) => l.islet === i).length)).toEqual([2, 2, 2, 3]);
  });

  it('write the element of an ability, then rest 12 s; other blows and shots pass them by', () => {
    const h = hall();
    const hero = h.game.activeHero();
    expect(strike(h, false, h.game.newCast(hero, 'attack'))).toBe(false);
    expect(words(h)).toEqual([]);
    strike(h, true, h.game.beginCast(hero));
    expect(words(h)).toEqual([hero.element]);
    const view = h.rule.lecterns.find((l) => l.islet === 1)!;
    expect(view).toMatchObject({ rest: 1, word: hero.element });
    run(h, 11.9);
    strike(h, true, h.game.beginCast(hero));
    expect(words(h)).toHaveLength(1);
    run(h, 0.15);
    expect(view).toMatchObject({ rest: 0, word: null });
    strike(h, true, h.game.beginCast(hero));
    expect(words(h)).toHaveLength(2);
  });

  it('answer the area of an ability as well, and only once per cast', () => {
    const h = hall();
    const hero = h.game.activeHero();
    const id = h.game.beginCast(hero);
    h.game.abilityArea(spot.x, spot.z, 1, hero.element, id);
    strike(h, true, id);
    const other = ARCHIVE_LECTERNS.filter((l) => l.islet === 1)[1]!;
    run(h, 1);
    strike(h, true, id, other);
    expect(words(h)).toEqual([hero.element]);
    expect(h.rule.lecterns.filter((l) => l.rest > 0)).toHaveLength(1);
  });

  it('do not rest when the page took no word', () => {
    const h = hall();
    const e = dummy(h, 3, 0);
    react(h, e, 'light');
    strike(h, true, h.game.beginCast(h.game.activeHero()));
    expect(words(h)).toHaveLength(1);
    expect(h.rule.lecterns.every((l) => l.rest === 0)).toBe(true);
  });

  it('rest 12 s in the hall of the Reader, or as long as he says', () => {
    const h = hall(4);
    const boss = ARCHIVE_LECTERNS.find((l) => l.islet === 4)!;
    const view = h.rule.lecterns.find((l) => l.islet === 4)!;
    strike(h, true, h.game.beginCast(h.game.activeHero()), boss);
    run(h, 11.9);
    expect(view.rest).toBeGreaterThan(0);
    run(h, 0.15);
    expect(view.rest).toBe(0);
    shared.setLecternRest(h.game, 3);
    strike(h, true, h.game.beginCast(h.game.activeHero()), boss);
    run(h, 3.05);
    expect(view.rest).toBe(0);
  });

  it('make a Blank Page of the last word: 3 s off both abilities of the whole team', () => {
    for (const [lit, off] of [
      [true, 3],
      [false, 0],
    ] as const) {
      const h = hall();
      const e = dummy(h, 3, 0);
      const seen: boolean[] = [];
      shared.onSpell(h.game, (_g, _w, _s, blank) => seen.push(blank));
      write(h, e, ['light', 'light']);
      run(h, 0.6);
      if (lit) strike(h, true, h.game.beginCast(h.game.activeHero()));
      else react(h, e, 'fire');
      h.game.heroes.forEach((hero) => {
        hero.cooldowns.q = 9;
        hero.cooldowns.e = 9;
      });
      h.game.heroes[1]!.cooldowns.e = 1;
      const t0 = h.game.time;
      while (seen.length === 0) h.game.stepFixed(FIXED_DT);
      const passed = h.game.time - t0;
      expect(seen).toEqual([lit]);
      for (const hero of h.game.heroes) expect(hero.cooldowns.q).toBeCloseTo(9 - off - passed, 1);
      expect(h.game.heroes[1]!.cooldowns.e).toBeCloseTo(lit ? 0.001 : 1 - passed, 1);
    }
  });

  it('light up the word their cast wrote through a combo a moment before', () => {
    const h = hall();
    const e = dummy(h, 3, 0);
    write(h, e, ['light', 'light']);
    run(h, 0.6);
    const id = h.game.beginCast(h.game.activeHero());
    react(h, e, 'fire', id);
    strike(h, true, id);
    const seen: boolean[] = [];
    shared.onSpell(h.game, (_g, _w, _s, blank) => seen.push(blank));
    run(h, 0.5);
    expect(seen).toEqual([true]);
    expect(h.rule.lecterns.filter((l) => l.rest > 0)).toHaveLength(1);
  });

  it('are aimed at by abilities only, late, rested, and not past an enemy', () => {
    const h = hall();
    moveHero(h, spot.x + 4, spot.z);
    expect(h.rule.aimProps!(h.game)).toHaveLength(0);
    const seen = h.rule.aimProps!(h.game, true);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toMatchObject({ x: spot.x, z: spot.z, reluctance: 6 });
    expect(seen.every((p) => p.id < 0)).toBe(true);
    const c = center(h);
    const e = dummy(h, spot.x + 2 - c.x, spot.z + 2.9 - c.z);
    expect(h.rule.aimProps!(h.game, true).some((p) => p.x === spot.x)).toBe(false);
    e.z = spot.z + 3.2;
    expect(h.rule.aimProps!(h.game, true).some((p) => p.x === spot.x)).toBe(true);
    strike(h, true, h.game.beginCast(h.game.activeHero()));
    expect(h.rule.aimProps!(h.game, true).some((p) => p.x === spot.x)).toBe(false);
  });

  it('get a word from a real ability aimed at them', () => {
    const h = hall(1, ['rippleDrake', 'rippleDrake', 'rippleDrake']);
    moveHero(h, spot.x + 3, spot.z);
    h.frame.qPressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.qPressed = false;
    run(h, 1.5);
    expect(words(h)).toEqual(['water']);
  });

  it('keep bodies out: the world knows them', () => {
    const h = hall();
    h.game.moveEntity(spot.x + 3, spot.z, -3, 0, 0.5);
    expect(Math.hypot(h.game.moveResX - spot.x, h.game.moveResZ - spot.z)).toBeGreaterThan(0.9);
    expect(h.rule.blocksSpawn!(spot.x, spot.z, 0.5)).toBe(true);
  });
});

describe('the brass door', () => {
  const swing = (h: ArchiveHarness, i: number, castId = ++h.game.castSeq): void => {
    const p = ARCHIVE_PLATES[i]!;
    h.rule.onStrike!(h.game, p.x, p.z, 1.6, 5, {
      heroHit: true,
      heavy: false,
      ability: false,
      dirX: 0,
      dirZ: 1,
      castId,
    });
  };

  it('lights one plate per blow in the element of the familiar; the third casts the spell for show and opens', () => {
    const h = makeArchive(0, TEAM);
    moveHero(h, 0, 12);
    const spells: unknown[] = [];
    shared.onSpell(h.game, (_g, ...rest) => spells.push(rest));
    const e = dummy(h, 2, 0);
    swing(h, 0, 50);
    swing(h, 1, 50);
    expect(h.rule.plates.map((p) => p.lit)).toEqual(['fire', null, null]);
    h.game.setActiveHero(1, true, false);
    swing(h, 1);
    expect(h.rule.door.state).toBe('closed');
    h.game.setActiveHero(2, true, false);
    swing(h, 2);
    expect(h.rule.plates.map((p) => p.lit)).toEqual(['fire', 'light', 'water']);
    expect(h.rule.startGateOpen!(h.game)).toBe(false);
    const before = h.game.heroes.map((hero) => (hero.hp = 40));
    run(h, 0.45);
    expect(h.rule.startGateOpen!(h.game)).toBe(true);
    expect(h.rule.spells).toMatchObject([{ kind: 'wave', show: true, fromX: ARCHIVE_DOOR.x }]);
    run(h, 2);
    expect(e.hp).toBe(1000);
    expect(h.game.heroes[2]!.hp).toBe(before[2]);
    expect(spells).toEqual([]);
    expect(h.rule.spells).toHaveLength(0);
  });

  it('is lit by standing on a plate for 0.6 s', () => {
    const h = makeArchive(0, TEAM);
    moveHero(h, ARCHIVE_PLATES[0]!.x, ARCHIVE_PLATES[0]!.z);
    run(h, 0.55);
    expect(h.rule.plates[0]!.lit).toBeNull();
    run(h, 0.1);
    expect(h.rule.plates[0]!.lit).toBe('fire');
    expect(h.rule.plates[1]!.lit).toBeNull();
  });

  it('opens by itself after 12 s, and is shut again after a restart', () => {
    const h = makeArchive(0, TEAM);
    moveHero(h, 0, 16);
    run(h, 11.9);
    expect(h.rule.startGateOpen!(h.game)).toBe(false);
    run(h, 0.15);
    expect(h.rule.startGateOpen!(h.game)).toBe(true);
    h.game.resetRun(4);
    expect(h.rule.door.state).toBe('closed');
  });

  it('shows every spell without harm', () => {
    for (const word of ['fire', 'water', 'wind', 'light', 'earth'] as const) {
      const h = makeArchive(0, TEAM);
      moveHero(h, 0, 18);
      const e = dummy(h, 0, -5);
      const at = { x: e.x, z: e.z, hp: e.hp };
      for (let i = 0; i < 3; i++) {
        h.game.castElement.set(900 + i, word);
        swing(h, i, 900 + i);
      }
      run(h, 0.43);
      expect(h.rule.spells.length).toBeGreaterThan(0);
      run(h, 2);
      expect({ x: e.x, z: e.z, hp: e.hp }).toEqual(at);
      expect(e.mark).toBeNull();
    }
  });
});

describe('ink', () => {
  it('slows heroes by 35% on foot while it lies there, and does nothing else', () => {
    const h = hall();
    const hero = h.game.activeHero();
    const hp = hero.hp;
    shared.inkSplash(h.game, hero.x, hero.z, 1.5, 2);
    expect(shared.inkAt(h.game, hero.x + 1.4, hero.z)).toBe(true);
    expect(shared.inkAt(h.game, hero.x + 1.6, hero.z)).toBe(false);
    expect(h.rule.heroDrift!(h.game)!.speedMul).toBeCloseTo(0.65, 6);
    hero.dodgeActive = true;
    expect(h.rule.heroDrift!(h.game)).toBeNull();
    hero.dodgeActive = false;
    run(h, 2.02);
    expect(h.rule.ink).toHaveLength(0);
    expect(h.rule.heroDrift!(h.game)).toBeNull();
    expect(hero.hp).toBe(hp);
  });
});

describe('damageHero', () => {
  it('says when a blow landed, which is what ink attacks wait for before they wipe', () => {
    const h = hall(1, HERO_ORDER);
    expect(damageHero(h.game, h.game.activeHero(), 5, 'ink')).toBe('hit');
    expect(damageHero(h.game, h.game.activeHero(), 5, 'ink')).toBe('immune');
  });
});
