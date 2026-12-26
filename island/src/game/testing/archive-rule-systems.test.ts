import { describe, expect, it, vi } from 'vitest';
import type { Element, PlayableId } from '../../core/contracts.ts';
import { ARCHIVE_CURIO } from '../../world/archive/layout.ts';
import { startTide, tideLevel, castSpell, onSpell } from '../archive/shared.ts';
import { rollBoonChoices } from '../boons.ts';
import { damageHero } from '../combat.ts';
import { RunFlow } from '../run.ts';
import { ARCHIVE } from '../stages/archive.ts';
import { BOON_DEFS, FIXED_DT, HERO_ORDER, TUNING } from '../tuning.ts';
import { mulberry32 } from '../util.ts';
import type { ArchiveHarness } from './archive-rule-harness.ts';
import { dummy, fight, makeArchive, moveHero, react, run, write } from './archive-rule-harness.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

const TEAM: readonly PlayableId[] = ['cinderKit', 'cometPup', 'rippleDrake'];

function hall(islet = 2, team = TEAM): ArchiveHarness {
  const h = makeArchive(islet, team);
  const c = h.game.isletCenter(islet);
  moveHero(h, c.x, c.z);
  return h;
}

const words = (h: ArchiveHarness): Element[] => [...h.rule.page.words];

/** Seconds of the clock at which the bell rang. */
function bells(h: ArchiveHarness, seconds: number, each?: () => void): number[] {
  const out: number[] = [];
  let seen = h.rule.tide.state;
  let t = FIXED_DT;
  run(h, seconds, () => {
    each?.();
    if (h.rule.tide.state === 'warn' && seen !== 'warn') out.push(t);
    seen = h.rule.tide.state;
    t += FIXED_DT;
  });
  return out;
}

describe('the tide', () => {
  it('comes every 26 s in the second arena, every 24 s in the third, never by itself elsewhere', () => {
    const second = bells(hall(2), 80);
    expect(second).toHaveLength(3);
    second.forEach((t, i) => expect(t).toBeCloseTo(26 * (i + 1), 0));
    const third = bells(hall(3), 80);
    expect(third).toHaveLength(3);
    third.forEach((t, i) => expect(t).toBeCloseTo(24 * (i + 1), 0));
    expect(bells(hall(1), 60)).toEqual([]);
    const boss = hall(4);
    boss.game.director.state = 'boss';
    expect(bells(boss, 60)).toEqual([]);
  });

  it('rises 1.5 s after the bell, stands 6 s and ebbs, and moves the water of the world', () => {
    const h = hall();
    const play = vi.spyOn(h.audio, 'play');
    startTide(h.game);
    expect(play.mock.calls.map(([name]) => name)).toEqual(['tideBell', 'tideRise']);
    expect(h.game.events.at(-1)).toMatchObject({ type: 'tide', element: 'water' });
    run(h, 0.75);
    expect(tideLevel(h.game)).toBeCloseTo(0.5, 1);
    expect(h.rule.tide.state).toBe('warn');
    run(h, 0.8);
    expect(h.rule.tide).toMatchObject({ state: 'high', level: 1 });
    run(h, 5.9);
    expect(h.rule.tide.state).toBe('high');
    run(h, 0.1);
    expect(h.rule.tide.state).toBe('ebb');
    run(h, 1.6);
    expect(h.rule.tide).toMatchObject({ state: 'idle', level: 0 });
    expect(h.tides).toEqual([
      [2, 1],
      [2, 0],
    ]);
  });

  it('wets everybody at its start and 3 s later, but not over a mark younger than 2 s, and never reacts', () => {
    const h = hall();
    const bare = dummy(h, 4, 0);
    const fresh = dummy(h, -4, 0);
    const old = dummy(h, 0, 4);
    startTide(h.game);
    run(h, 1.4);
    expect(bare.mark).toBeNull();
    fresh.mark = 'fire';
    fresh.markT = TUNING.markDuration - 1;
    old.mark = 'fire';
    old.markT = TUNING.markDuration - 2.1;
    run(h, 0.15);
    expect([bare.mark, fresh.mark, old.mark]).toEqual(['water', 'fire', 'water']);
    bare.mark = null;
    bare.markT = 0;
    run(h, 2.8);
    expect(bare.mark).toBeNull();
    run(h, 0.2);
    expect([bare.mark, fresh.mark]).toEqual(['water', 'water']);
    expect(h.game.stats.reactions).toBe(0);
  });

  it('never starts by itself in the first 6 s nor when what is left cannot last 5 s', () => {
    const h = hall();
    (h.rule as unknown as { tideSys: { sinceT: number } }).tideSys.sinceT = 99;
    expect(bells(h, 5.9)).toEqual([]);
    expect(bells(h, 0.3)).toHaveLength(1);

    const end = hall();
    dummy(end, 6, 0, 400);
    end.game.director.allSpawned = true;
    end.game.director.queue = [];
    end.game.director.waveIndex = 1;
    expect(bells(end, 40)).toEqual([]);
    const more = hall();
    dummy(more, 6, 0, 900);
    more.game.director.allSpawned = true;
    more.game.director.queue = [];
    more.game.director.waveIndex = 1;
    expect(bells(more, 40)).toHaveLength(1);
  });

  it('writes a word for every ability of a water familiar, one per cast', () => {
    const h = hall();
    const [fire, , water] = h.game.heroes;
    h.game.beginCast(water!);
    expect(words(h)).toEqual([]);
    startTide(h.game);
    run(h, 1.6);
    h.game.beginCast(fire!);
    expect(words(h)).toEqual([]);
    const e = dummy(h, 3, 0);
    const id = h.game.beginCast(water!);
    expect(words(h)).toEqual(['water']);
    run(h, 1);
    react(h, e, 'water', id);
    expect(words(h)).toEqual(['water']);
    h.game.beginCast(water!);
    expect(words(h)).toEqual(['water', 'water']);
  });

  it('slows heroes on foot by 15%, but not water and wind', () => {
    const h = hall(2, ['cinderKit', 'zephyrPip', 'rippleDrake']);
    startTide(h.game);
    run(h, 1.6);
    expect(h.rule.heroDrift!(h.game)!.speedMul).toBeCloseTo(0.85, 6);
    h.game.setActiveHero(1, true, false);
    expect(h.rule.heroDrift!(h.game)).toBeNull();
    h.game.setActiveHero(2, true, false);
    expect(h.rule.heroDrift!(h.game)).toBeNull();
  });

  it('puts out fire on the ground without steam, also what is lit while it stands', () => {
    const h = hall();
    const c = h.game.isletCenter(2);
    h.game.igniteFire(c.x + 6, c.z, 2);
    h.game.igniteFire(c.x - 9, c.z + 3, 2);
    startTide(h.game);
    run(h, 1.6);
    expect(h.world.sampleSurface(c.x + 6, c.z).burning).toBe(0);
    expect(h.world.sampleSurface(c.x - 9, c.z + 3).burning).toBe(0);
    h.game.igniteFire(c.x, c.z + 8, 1.5);
    expect(h.world.sampleSurface(c.x, c.z + 8).burning).toBeGreaterThan(0);
    run(h, 1);
    expect(h.world.sampleSurface(c.x, c.z + 8).burning).toBe(0);
    expect(h.game.stats.reactions).toBe(0);
    expect(h.world.onSteam).not.toBeNull();
  });

  it('is gone with the arena and after a restart', () => {
    const h = hall();
    startTide(h.game);
    run(h, 2);
    h.game.director.state = 'cleared';
    h.rule.onArenaCleared?.(h.game, 2);
    expect(h.rule.tide).toMatchObject({ state: 'idle', level: 0 });
    expect(h.tides.at(-1)).toEqual([2, 0]);
    h.game.director.state = 'combat';
    startTide(h.game);
    run(h, 2);
    h.game.resetRun(5);
    expect(h.rule.tide).toMatchObject({ state: 'idle', level: 0 });
    expect(h.tides.at(-1)).toEqual([2, 0]);
  });
});

describe('power-ups of the archive', () => {
  const IDS = ['boldInk', 'footnote', 'rhyme', 'authorsHand'];

  it('are four, and offered nowhere else', () => {
    const own = BOON_DEFS.filter((b) => b.stage === 'archive');
    expect(own.map((b) => [b.id, b.rarity])).toEqual([
      ['boldInk', 'common'],
      ['footnote', 'rare'],
      ['rhyme', 'rare'],
      ['authorsHand', 'epic'],
    ]);
    expect(ARCHIVE.boons).toEqual(IDS);
    const rng = mulberry32(3);
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++) {
      for (const b of rollBoonChoices([], rng, 3, HERO_ORDER)) expect(IDS).not.toContain(b.id);
      for (const b of rollBoonChoices([], rng, 3, HERO_ORDER, ARCHIVE.boons)) seen.add(b.id);
    }
    for (const id of IDS) expect(seen).toContain(id);
  });

  it('Bold Ink: spells do 40% more', () => {
    const h = hall();
    h.game.giveBoon('boldInk');
    const e = dummy(h, 3, 0);
    const c = h.game.isletCenter(2);
    castSpell(h.game, 'light', 1, c.x, c.z, false);
    expect(1000 - e.hp).toBeCloseTo(45 * 1.4, 5);
    expect(h.game.boonProcCount('boldInk')).toBe(1);
  });

  it('Footnote: a perfect dodge writes a word', () => {
    for (const on of [true, false]) {
      const h = hall();
      if (on) h.game.giveBoon('footnote');
      const hero = h.game.activeHero();
      hero.dodgeActive = true;
      hero.dodgeT = 0.01;
      expect(damageHero(h.game, hero, 5, 'test')).toBe('perfect');
      expect(words(h)).toEqual(on ? [hero.element] : []);
    }
  });

  it('Rhyme: three equal words are read twice, the second time at 60%', () => {
    for (const [list, damage] of [
      [['light', 'light', 'light'], 45 * 1.5 * 1.6],
      [['fire', 'light', 'light'], 45 * 1.25],
    ] as const) {
      const h = hall();
      h.game.giveBoon('rhyme');
      const heard: number[] = [];
      onSpell(h.game, (_g, _w, strength) => heard.push(strength));
      const e = dummy(h, 3, 0, 5000);
      write(h, e, list);
      run(h, 0.3);
      const before = h.game.stats.damageBySource.spell ?? 0;
      expect(before).toBe(0);
      run(h, 1);
      expect(h.game.stats.damageBySource.spell).toBeCloseTo(damage, 4);
      expect(heard).toHaveLength(1);
    }
  });

  it("Author's Hand: the last word stays", () => {
    const h = hall();
    h.game.giveBoon('authorsHand');
    const e = dummy(h, 3, 0);
    write(h, e, ['fire', 'fire', 'light']);
    run(h, 0.6);
    expect(words(h)).toEqual(['light']);
    react(h, e, 'fire');
    run(h, 0.6);
    react(h, e, 'light');
    expect(words(h)).toEqual(['light', 'fire', 'light']);
  });
});

describe('curios', () => {
  const finish = (h: ArchiveHarness, islet: number): void => {
    h.game.director.state = 'cleared';
    h.rule.onArenaCleared!(h.game, islet);
  };
  const hold = (h: ArchiveHarness, seconds: number): void => {
    const hero = h.game.activeHero();
    moveHero(h, h.rule.curio.x + 1, h.rule.curio.z);
    for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) h.rule.curioInteraction(h.game, hero, true, FIXED_DT);
  };

  it('Overdue Book: one of three rare power-ups, and only the next arena is 15% tougher', () => {
    const h = hall(1);
    finish(h, 1);
    expect(h.rule.curio).toMatchObject({ kind: 'overdueBook', x: ARCHIVE_CURIO[0]!.x, used: false });
    hold(h, 1.2);
    expect(h.rule.curio.used).toBe(true);
    expect(h.game.events).toContainEqual({ type: 'curioBoon', choices: 3, rarity: 'rare' });
    h.game.director.state = 'combat';
    const plain = TUNING.enemies.quillcoil.hp * ARCHIVE.enemyHpMul;
    for (const [islet, mul] of [
      [2, 1.15],
      [3, 1],
    ] as const) {
      h.game.placeAtIslet(islet);
      fight(h.game, islet);
      const c = h.game.isletCenter(islet);
      const a = h.game.spawnEnemy('quillcoil', c.x + 5, c.z);
      run(h, 0.1);
      const b = h.game.spawnEnemy('quillcoil', c.x - 5, c.z);
      run(h, 0.1);
      for (const e of [a, b]) {
        expect(e.maxHp).toBeCloseTo(plain * mul, 5);
        expect(e.hp).toBeCloseTo(plain * mul, 5);
      }
      finish(h, islet);
      h.game.enemies.length = 0;
      h.game.director.state = 'combat';
    }
  });

  it('Reading Nook: everyone who stands heals 40%', () => {
    const h = hall(2);
    finish(h, 2);
    expect(h.rule.curio.kind).toBe('readingNook');
    for (const hero of h.game.heroes) hero.hp = 10;
    h.game.heroes[1]!.down = true;
    h.game.heroes[2]!.hp = h.game.heroes[2]!.maxHp - 1;
    hold(h, 1.2);
    const [a, b, c] = h.game.heroes;
    expect(a!.hp).toBeCloseTo(10 + 0.4 * a!.maxHp, 5);
    expect(b!.hp).toBe(10);
    expect(c!.hp).toBe(c!.maxHp);
  });

  it('offers only rare ones, and others once those run out', () => {
    const rng = mulberry32(8);
    for (let i = 0; i < 50; i++) {
      const got = rollBoonChoices([], rng, 3, HERO_ORDER, ARCHIVE.boons, 'rare');
      expect(got.map((b) => b.rarity)).toEqual(['rare', 'rare', 'rare']);
    }
    const rare = BOON_DEFS.filter((b) => b.rarity === 'rare').map((b) => b.id);
    expect(rollBoonChoices(rare, rng, 3, HERO_ORDER, [], 'rare')).toHaveLength(3);
  });

  it('puts the three rare ones on the screen', async () => {
    const ui = createStubUi();
    const flow = new RunFlow({
      stage: createStubStage(),
      world: createStubWorld(),
      vfx: createStubVfx(),
      audio: createStubAudio(),
      ui,
      save: createFreshSave(),
      seed: 5,
      delayScale: 0,
    });
    flow.startRun({ stage: 'archive', islet: 1, team: [...TEAM] });
    for (let i = 0; i < 20; i++) await Promise.resolve();
    flow.mode = 'playing';
    const choose = vi.spyOn(ui, 'chooseBoon');
    flow.game!.events.push({ type: 'curioBoon', choices: 3, rarity: 'rare' });
    flow.update({ ...flow.game!.frame }, FIXED_DT, FIXED_DT);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(choose.mock.calls[0]?.[0].map((b) => b.rarity)).toEqual(['rare', 'rare', 'rare']);
    flow.dispose();
  });
});

describe('the random stream', () => {
  it('is never touched by the rule', () => {
    const h = hall();
    const c = h.game.isletCenter(2);
    const e = dummy(h, 3, 0);
    for (const id of ['boldInk', 'footnote', 'rhyme', 'authorsHand']) h.game.giveBoon(id);
    const spy = vi.fn(() => 0.5);
    h.game.rng = spy;
    startTide(h.game);
    h.rule.inkSplash(h.game, c.x, c.z, 2, 2);
    for (const word of ['fire', 'water', 'wind', 'light', 'earth'] as const) castSpell(h.game, word, 1, c.x, c.z, true);
    for (let i = 0; i < 4; i++) {
      h.rule.writeWord(h.game, 'light', 'dodge', 0);
      run(h, 0.7);
    }
    h.rule.wipeWord(h.game);
    run(h, 8);
    expect(e.hp).toBeLessThan(1000);
    expect(spy).not.toHaveBeenCalled();
  });
});
