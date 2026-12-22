import { describe, expect, it } from 'vitest';
import { makeGame, spawnDummyAt } from './helpers.ts';
import { downHero, reviveAllDown, reviveHero, reviveLongestDown } from '../combat.ts';
import { purifyEnemy } from '../heroes.ts';
import { TUNING } from '../tuning.ts';
import { createInputFrame } from '../entities.ts';
import { RunFlow } from '../run.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

function downFirstTwo(h: ReturnType<typeof makeGame>) {
  const g = h.game;
  downHero(g, g.heroes[0]!);
  g.time += 1;
  downHero(g, g.heroes[1]!);
}

function dirty(h: ReturnType<typeof makeGame>, hero: ReturnType<ReturnType<typeof makeGame>['game']['activeHero']>) {
  hero.cooldowns.q = 5;
  hero.cooldowns.e = 4;
  hero.cooldowns.swap = 3;
  hero.invuln = 2;
  hero.dodgeActive = true;
  hero.attacking = true;
  hero.castKind = 'blazeRing';
  hero.dashT = 0.4;
  hero.anim.name = 'hurt';
  hero.dodgeCharges = 0;
}

describe('reviving downed familiars', () => {
  it('taming revives the longest-down hero at 35% with a clean state and never makes them active', () => {
    const h = makeGame();
    const g = h.game;
    downFirstTwo(h);
    const first = g.heroes[0]!;
    const second = g.heroes[1]!;
    dirty(h, first);
    dirty(h, second);
    expect(g.activeIndex).toBe(2);
    expect(first.downAt).toBeLessThan(second.downAt);
    const e = spawnDummyAt(h, 'fernhop', 5, 5);
    e.wavering = true;
    e.state = 'waver';
    e.waverT = 30;
    e.hp = 10;
    e.maxHp = 90;
    e.waverUsed = true;
    purifyEnemy(g, e);
    expect(first.down).toBe(false);
    expect(second.down).toBe(true);
    expect(first.hp).toBeCloseTo(first.maxHp * TUNING.reviveOnTame, 2);
    expect(first.active).toBe(false);
    expect(g.activeIndex).toBe(2);
    expect(first.cooldowns).toEqual({ q: 0, e: 0, swap: 0 });
    expect(first.invuln).toBe(0);
    expect(first.dodgeActive).toBe(false);
    expect(first.attacking).toBe(false);
    expect(first.castKind).toBeNull();
    expect(first.dashT).toBe(0);
    expect(first.dodgeCharges).toBe(TUNING.dodge.charges);
    expect(first.anim.name).toBeNull();
    expect(g.events.some((ev) => ev.type === 'revived' && ev.heroId === first.id && ev.name === first.name)).toBe(true);
    expect(g.assists.length).toBe(1);
    // the revived hero has a ready swap and can be swapped to
    h.frame.pickHero = 0;
    g.stepFixed(1 / 60);
    expect(g.activeIndex).toBe(0);
    expect(first.active).toBe(true);
  });

  it('clearing an islet brings every downed hero back at 40% without changing the active one', () => {
    const h = makeGame();
    const g = h.game;
    downFirstTwo(h);
    const third = g.heroes[2]!;
    const revived = reviveAllDown(g, TUNING.reviveOnClear, 'clear');
    expect(revived.map((x) => x.index).sort()).toEqual([0, 1]);
    for (const i of [0, 1]) {
      const hero = g.heroes[i]!;
      expect(hero.down).toBe(false);
      expect(hero.hp).toBeCloseTo(hero.maxHp * TUNING.reviveOnClear, 2);
      expect(hero.active).toBe(false);
      expect(hero.cooldowns.swap).toBe(0);
    }
    expect(third.active).toBe(true);
    expect(g.activeIndex).toBe(2);
    expect(g.events.filter((ev) => ev.type === 'revived').length).toBe(2);
  });

  it('defeat when all three are down blocks every revive path', () => {
    const h = makeGame();
    const g = h.game;
    downHero(g, g.heroes[0]!);
    downHero(g, g.heroes[1]!);
    downHero(g, g.heroes[2]!);
    expect(g.mode).toBe('defeat');
    expect(g.heroes.every((x) => x.down)).toBe(true);
    expect(reviveLongestDown(g, 0.35, 'tame')).toBeNull();
    expect(reviveAllDown(g, 0.4, 'clear').length).toBe(0);
    expect(reviveHero(g, g.heroes[0]!, 0.4, 'clear')).toBe(false);
    expect(g.heroes.every((x) => x.down)).toBe(true);
    expect(g.events.filter((ev) => ev.type === 'revived').length).toBe(0);
  });

  it('director clears drop every downed hero back in at 40%', () => {
    const h = makeGame(11, 0);
    const g = h.game;
    g.prepareIsletCombat(1);
    g.placeAtIslet(1);
    g.director.startArena(g, 1);
    downHero(g, g.heroes[0]!);
    expect(g.heroes[0]!.down).toBe(true);
    // clear remaining enemies/waves until the arena is cleared
    for (let i = 0; i < 60 * 30 && g.director.state !== 'cleared'; i++) {
      if (g.director.state === 'combat' && g.enemies.length > 0) g.killAll();
      g.stepFixed(1 / 60);
    }
    expect(g.director.state).toBe('cleared');
    expect(g.heroes[0]!.down).toBe(false);
    expect(g.heroes[0]!.hp).toBeCloseTo(g.heroes[0]!.maxHp * TUNING.reviveOnClear, 2);
  });
});

function makeRun(seed = 71) {
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const ui = createStubUi();
  const save = createFreshSave();
  save.tutorialDone = true;
  const run = new RunFlow({ stage, world, vfx, audio, ui, save, seed, delayScale: 0 });
  return { run, world, vfx, audio, stage, ui, save, frame: createInputFrame() };
}

describe('revive hints', () => {
  it('hints once per run when a hero falls and announces each revival', () => {
    const h = makeRun();
    h.run.initForRun({ islet: 0 });
    const g = h.run.game!;
    downHero(g, g.heroes[0]!);
    h.run.update(h.frame, 1 / 60, 1 / 60);
    const downMsg = `${g.heroes[0]!.name} is down. Tame a creature or clear the island to bring them back.`;
    expect(h.ui.hints).toContain(downMsg);
    // a second down does not repeat the down hint
    downHero(g, g.heroes[1]!);
    for (let i = 0; i < 6; i++) h.run.update(h.frame, 1 / 60, 1 / 60);
    const downCount = h.ui.hints.filter((t) => typeof t === 'string' && t.includes('is down. Tame a creature')).length;
    expect(downCount).toBe(1);
    const first = g.heroes[0]!;
    reviveHero(g, first, TUNING.reviveOnTame, 'tame');
    for (let i = 0; i < 40; i++) h.run.update(h.frame, 1 / 60, 1 / 60);
    const seen = h.ui.hints.filter((t): t is string => typeof t === 'string');
    expect(seen.some((t) => t.includes(downMsg.split(' is down')[0]!) && t.includes('is back!'))).toBe(true);
    expect(first.down).toBe(false);
  });
});
