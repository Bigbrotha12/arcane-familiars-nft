import { describe, expect, it } from 'vitest';
import type { PlayableId } from '../../core/contracts.ts';
import type { ReaderBoss } from '../archive/reader.ts';
import { READER_TUNING } from '../archive/tuning-enemies.ts';
import { damageEnemy } from '../combat.ts';
import { createInputFrame } from '../entities.ts';
import type { EnemyState } from '../entities.ts';
import { PEN_HINTS, getPenRule } from '../second/pen-rule.ts';
import { PEN, SECOND_READER_TUNING } from '../second/tuning.ts';
import { Game } from '../sim.ts';
import { SECOND_ARCHIVE } from '../stages/second-archive.ts';
import { HERO_ORDER } from '../tuning.ts';
import { plainStats, step } from './helpers.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';

const DT = 1 / 60;
const PAGE = SECOND_READER_TUNING.page;

function makePen(islet = 1, team: readonly PlayableId[] = HERO_ORDER, seed = 5) {
  const audio = createStubAudio();
  const game = new Game(
    { world: createStubWorld(SECOND_ARCHIVE.layout), vfx: createStubVfx(), audio, stage: createStubStage() },
    seed,
    team,
    SECOND_ARCHIVE
  );
  plainStats(game);
  game.frame = createInputFrame();
  game.placeAtIslet(islet);
  if (islet < 4) game.director.state = 'combat';
  const rule = getPenRule(game)!;
  const tick = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) rule.update(game, DT);
  };
  const until = (done: () => boolean, seconds = 30) => {
    for (let i = 0; i < seconds * 60 && !done(); i++) rule.update(game, DT);
    expect(done()).toBe(true);
  };
  const lead = (element: string | null) => {
    const i = game.heroes.findIndex((h) => h.element === element);
    const from = game.activeHero();
    game.heroes[i]!.x = from.x;
    game.heroes[i]!.z = from.z;
    game.activeIndex = i;
    for (const h of game.heroes) h.active = h.index === i;
    return game.heroes[i]!;
  };
  const foe = (dx: number, dz: number): EnemyState => {
    const e = game.spawnEnemy('quillcoil', game.activeHero().x + dx, game.activeHero().z + dz);
    e.graceT = 0;
    e.state = 'idle';
    e.maxHp = e.hp = 5000;
    return e;
  };
  if (islet < 4) tick(DT);
  return { game, audio, rule, tick, until, lead, foe };
}

describe('the marks of the red pen', () => {
  it('cross out one of the three words and underline another, new ones on every island', () => {
    const { game, rule } = makePen();
    const seen: string[] = [];
    for (const islet of [1, 2, 3]) {
      game.placeAtIslet(islet);
      game.director.state = 'combat';
      rule.update(game, DT);
      expect(rule.crossed).not.toBeNull();
      expect(rule.underlined).not.toBe(rule.crossed);
      const words = game.heroes.map((h) => h.element);
      expect(words).toContain(rule.crossed);
      expect(words).toContain(rule.underlined);
      seen.push(rule.crossed!);
      const next = rule.underlined;
      rule.onArenaCleared(game, islet);
      game.director.state = 'cleared';
      rule.update(game, DT);
      expect(rule.crossed).toBeNull();
      if (islet === 3) break;
      game.placeAtIslet(islet + 1);
      game.director.state = 'combat';
      rule.update(game, DT);
      // What helped on the last island is crossed out on this one.
      expect(rule.crossed).toBe(next);
      rule.onArenaCleared(game, islet + 1);
      game.director.state = 'cleared';
      rule.update(game, DT);
    }
    expect(new Set(seen).size).toBeGreaterThan(1);
  });

  it('are told once, in words', () => {
    const { rule, tick } = makePen();
    expect(rule.takeNews()).toBeNull();
    tick(PEN.tellAfter + 0.1);
    const news = rule.takeNews()!;
    expect(news.title.toLowerCase()).toContain(rule.crossed!);
    expect(news.sub.toLowerCase()).toContain(rule.underlined!);
    expect(rule.takeNews()).toBeNull();
  });

  it('halve one and raise the other, instead of what the place itself likes', () => {
    const { game, rule, lead, foe } = makePen();
    const e = foe(0, -2);
    const hit = (element: string | null) => {
      const h = lead(element);
      e.hp = e.maxHp;
      e.mark = null;
      damageEnemy(game, e, 100, h.element, 'melee', { heroHit: true });
      return e.maxHp - e.hp;
    };
    const third = game.heroes.find((h) => h.element !== rule.crossed && h.element !== rule.underlined)!.element;
    const plain = hit(third);
    expect(hit(rule.crossed) / plain).toBeCloseTo(PEN.crossed, 2);
    expect(hit(rule.underlined) / plain).toBeCloseTo(PEN.underlined, 2);
    expect(rule.heroMark(game, lead(rule.crossed))).toBe('crossed');
  });

  it('let the crossed out one write no word', () => {
    const { game, rule } = makePen();
    expect(rule.writeWord(game, rule.crossed!, 'lectern', 0)).toBe(false);
    expect(rule.page.words).toHaveLength(0);
    expect(rule.writeWord(game, rule.underlined!, 'lectern', 0)).toBe(true);
    expect(rule.page.words).toHaveLength(1);
  });

  it('never leave a team with nobody', () => {
    const { game, rule } = makePen();
    for (const h of game.heroes) h.down = h.element !== rule.crossed;
    expect(rule.crossedNow(game)).toBeNull();
    // A team of one element keeps its word.
    const one = makePen();
    for (const h of one.game.heroes) h.element = 'water';
    one.rule.reset(one.game);
    one.tick(DT);
    expect(one.rule.crossed).toBeNull();
    expect(one.rule.underlined).toBe('water');
  });

  it('wash off for a while after a spell that ends in the underlined word', () => {
    const { game, rule, tick, foe } = makePen();
    foe(0, -5);
    const { crossed, underlined } = rule;
    const hero = game.activeHero();
    rule.castSpell(game, game.heroes.find((h) => h.element !== underlined)!.element, 1, hero.x, hero.z, false);
    expect(rule.dryT).toBe(0);
    rule.castSpell(game, underlined!, 1, hero.x, hero.z, false);
    expect(rule.crossedNow(game)).toBeNull();
    expect(rule.hintSteps()[1]!.done).toBe(true);
    expect(rule.writeWord(game, crossed!, 'lectern', 0)).toBe(true);
    const before = rule.lines;
    tick(PEN.dry - 0.2);
    expect(rule.lines).toBe(before);
    tick(0.4);
    expect(rule.crossedNow(game)).toBe(crossed);
  });
});

describe('the lines of the red pen', () => {
  it('are marked before they hurt, and run through the hero', () => {
    const h = makePen();
    h.foe(12, 0);
    h.lead(h.rule.underlined);
    h.until(() => h.rule.pen.state === 'aim');
    const hero = h.game.activeHero();
    const hp = hero.hp;
    h.tick(PEN.aimTime - 0.05);
    expect(hero.hp).toBe(hp);
    h.tick(PEN.writeTime + 0.1);
    expect(hero.hp).toBeLessThan(hp);
    expect(h.rule.cuts).toBe(1);
    expect(h.audio.played.some((p) => p.name === 'redPen')).toBe(true);
  });

  it('strike the foes they cross, and miss a hero who stepped aside', () => {
    const h = makePen();
    const e = h.foe(12, 0);
    h.until(() => h.rule.pen.state === 'aim');
    const { pen } = h.rule;
    const hero = h.game.activeHero();
    const hp = hero.hp;
    e.x = pen.lineX + Math.sin(pen.dir) * 3;
    e.z = pen.lineZ + Math.cos(pen.dir) * 3;
    hero.x += Math.cos(pen.dir) * 3;
    hero.z -= Math.sin(pen.dir) * 3;
    h.tick(PEN.aimTime + PEN.writeTime + 0.1);
    expect(hero.hp).toBe(hp);
    expect(e.maxHp - e.hp).toBeCloseTo(PEN.foeDamage, 0);
    expect(h.rule.hintSteps()[2]!.done).toBe(true);
  });

  it('come sooner while the crossed out one is in front', () => {
    const wait = (which: 'crossed' | 'underlined') => {
      const h = makePen();
      h.foe(12, 0);
      h.lead(h.rule[which]);
      let t = 0;
      for (; h.rule.pen.state !== 'aim'; t += DT) h.rule.update(h.game, DT);
      return t;
    };
    expect(wait('underlined') / wait('crossed')).toBeCloseTo(PEN.impatience, 1);
  });

  it('stop when the island is cleared, and the hints fit a phone', () => {
    const h = makePen();
    h.foe(12, 0);
    h.until(() => h.rule.pen.state === 'aim');
    h.rule.onArenaCleared(h.game, 1);
    expect(h.rule.pen.state).toBe('away');
    for (const line of PEN_HINTS) expect(line.length).toBeLessThanOrEqual(75);
  });
});

describe('the page the Reader crosses out', () => {
  const makePage = () => {
    const h = makePen(4);
    h.game.prepareIsletCombat(4);
    h.game.director.startBoss(h.game);
    h.game.noHeroDown = true;
    const boss = h.game.boss as ReaderBoss;
    for (let i = 0; i < 60 * 90 && !h.rule.redPage.active; i++) h.game.stepFixed(DT);
    expect(h.rule.redPage.active).toBe(true);
    return { ...h, boss };
  };
  const toLane = (h: ReturnType<typeof makePage>) => {
    const hero = h.game.activeHero();
    const off = h.rule.toLane(hero);
    hero.x += Math.cos(h.rule.redPage.dir) * off;
    hero.z -= Math.sin(h.rule.redPage.dir) * off;
  };

  it('leaves one golden line inside the hall, a short run away', () => {
    const h = makePage();
    expect(h.boss.maxHp).toBe(Math.round(READER_TUNING.hp * SECOND_READER_TUNING.hpMul));
    const off = Math.abs(h.rule.toLane(h.game.activeHero()));
    expect(off).toBeGreaterThan(PAGE.lane / 2);
    expect(off).toBeLessThan(PAGE.far + 0.5);
    expect(Math.abs(h.rule.redPage.lane)).toBeLessThan(h.boss.hall.radius * 0.75);
    expect(h.rule.urgentHint(h.game)).toContain('golden');
    expect(h.boss.attackKind).toBe('redPage');
  });

  it('strikes whoever stands anywhere else', () => {
    const h = makePage();
    const hero = h.game.activeHero();
    hero.invuln = 0;
    hero.hp = hero.maxHp;
    h.game.noHeroDown = false;
    step(h.game, PAGE.time + 0.05);
    expect(hero.hp).toBeLessThan(hero.maxHp);
    expect(h.rule.redPage.active).toBe(false);
    expect(h.boss.state).not.toBe('stunned');
  });

  it('spares the golden line, and he stumbles when the underlined one stands on it', () => {
    for (const underlined of [false, true]) {
      const h = makePage();
      h.lead(underlined ? h.rule.underlined : h.game.heroes.find((x) => x.element !== h.rule.underlined)!.element);
      toLane(h);
      const hero = h.game.activeHero();
      hero.hp = hero.maxHp;
      h.game.noHeroDown = false;
      step(h.game, PAGE.time + 0.05);
      expect(hero.hp).toBe(hero.maxHp);
      expect(h.boss.state === 'stunned').toBe(underlined);
      expect(h.boss.lost).toBe(underlined);
      if (!underlined) continue;
      expect(h.rule.pagesTurned).toBe(1);
      step(h.game, PAGE.stun + 0.1);
      expect(h.boss.state).not.toBe('stunned');
    }
  });

  it('is gone when he is freed', () => {
    const h = makePage();
    h.game.stageDef.boss.onFreed?.(h.game, h.boss);
    expect(h.rule.redPage.active).toBe(false);
  });

  it('new marks follow every page he has read aloud', () => {
    const h = makePen(4);
    h.game.prepareIsletCombat(4);
    h.game.director.startBoss(h.game);
    h.game.noHeroDown = true;
    const boss = h.game.boss as ReaderBoss;
    for (let i = 0; i < 60 * 60 && boss.reading.state === 'none'; i++) h.game.stepFixed(DT);
    const before = h.rule.crossed;
    expect(before).not.toBeNull();
    for (let i = 0; i < 60 * 60 && boss.reading.state !== 'none'; i++) h.game.stepFixed(DT);
    step(h.game, 0.1);
    expect(h.rule.crossed).not.toBe(before);
  });
});
