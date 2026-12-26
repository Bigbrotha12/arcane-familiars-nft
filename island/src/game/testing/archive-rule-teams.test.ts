import { describe, expect, it } from 'vitest';
import type { Element, PlayableId } from '../../core/contracts.ts';
import { onSpell, onWord } from '../archive/shared.ts';
import type { EnemyState } from '../entities.ts';
import { RULE_TUNING } from '../archive/tuning-rule.ts';
import { abilityUsefulRange } from '../targeting.ts';
import { FIXED_DT } from '../tuning.ts';
import type { ArchiveHarness } from './archive-rule-harness.ts';
import { dummy, makeArchive, moveHero } from './archive-rule-harness.ts';

const THREE: readonly PlayableId[] = ['cinderKit', 'cometPup', 'rippleDrake'];
const TWO: readonly PlayableId[] = ['cinderKit', 'foxfire', 'rippleDrake'];
const ONE: readonly PlayableId[] = ['rippleDrake', 'driftshell', 'quillcoil'];
const SECONDS = 60;

interface Tally {
  words: number;
  spells: Element[];
  bySource: Record<string, number>;
}

function listen(h: ArchiveHarness): Tally {
  const tally: Tally = { words: 0, spells: [], bySource: {} };
  onWord(h.game, (_g, _w, source) => {
    tally.words++;
    tally.bySource[source] = (tally.bySource[source] ?? 0) + 1;
  });
  onSpell(h.game, (_g, word) => tally.spells.push(word));
  return tally;
}

function crowd(h: ArchiveHarness): EnemyState[] {
  return [
    [1.6, 0],
    [0, 1.6],
    [-1.6, 0],
    [0, -1.6],
  ].map(([x, z]) => dummy(h, x!, z!, 1e6));
}

/**
 * Stands in a crowd and only attacks and swaps, as often as the swap allows. With a `goal` it holds back the familiar
 * of that element from the second word, so that it can write the third.
 */
function swapper(team: readonly PlayableId[], goal: Element | null): Tally {
  const h = makeArchive(1, team);
  const c = h.game.isletCenter(1);
  moveHero(h, c.x, c.z);
  const list = crowd(h);
  const places = list.map((e) => ({ x: e.x, z: e.z }));
  const tally = listen(h);
  const lone = h.game.heroes.filter((x) => x.element === goal).length === 1;
  let wordAt = -99;
  onWord(h.game, (g) => (wordAt = g.time));
  for (let i = 0; i < SECONDS / FIXED_DT; i++) {
    const { game, frame } = h;
    const now = game.activeHero();
    game.god = true;
    frame.attackHeld = true;
    // Nobody is knocked out of reach: this measures the rule, not the aim.
    list.forEach((e, k) => Object.assign(e, places[k]!, { vx: 0, vz: 0 }));
    now.x = c.x;
    now.z = c.z;
    const n = h.rule.page.words.length;
    const ready = game.heroes.filter((x) => x !== now && x.cooldowns.swap <= 0);
    const written = game.time - wordAt >= RULE_TUNING.page.wordGap;
    let next = ready.find((x) => x.element !== now.element);
    if (goal && n === 2) {
      // Whoever just wrote is the one wanted for the third: a quick change turns the marks around without a word.
      if (now.element === goal) next = written ? undefined : next;
      else next = written ? ready.find((x) => x.element === goal) : undefined;
    }
    if (goal && n === 1 && !(lone && team.length > new Set(game.heroes.map((x) => x.element)).size)) {
      const other = ready.find((x) => x.element !== now.element && x.element !== goal);
      // The goal's own familiar may slip in while the page still takes nothing: that only turns the marks around.
      next = now.element === goal || other ? (written ? other : undefined) : written ? undefined : next;
    }
    frame.pickHero = next ? next.index : -1;
    game.stepFixed(FIXED_DT);
  }
  return tally;
}

/** One element only: runs between the two lecterns and gives each one an ability whenever it is rested. */
function reader(islet: number): Tally {
  const h = makeArchive(islet, ONE);
  const spots = h.rule.lecterns.filter((l) => l.islet === islet);
  moveHero(h, spots[0]!.x + 3, spots[0]!.z);
  const tally = listen(h);
  dummy(h, 0, 4, 1e6);
  for (let i = 0; i < SECONDS / FIXED_DT; i++) {
    const { game, frame } = h;
    const hero = game.activeHero();
    game.god = true;
    frame.autoAim = false;
    frame.pickHero = -1;
    frame.qPressed = frame.ePressed = false;
    const goal = spots.reduce((a, b) => (a.rest <= b.rest ? a : b));
    const dx = goal.x - hero.x;
    const dz = goal.z - hero.z;
    const d = Math.hypot(dx, dz);
    frame.aimX = dx / d;
    frame.aimZ = dz / d;
    frame.cursorX = goal.x;
    frame.cursorZ = goal.z;
    const slot = (['q', 'e'] as const).find(
      (s) => hero.cooldowns[s] <= 0 && Math.min(6, abilityUsefulRange(hero.id, s)) >= d - 1
    );
    const wading = h.rule.tide.state === 'high' && hero.element === 'water';
    const move = d > 2.2;
    frame.moveX = move ? dx / d : 0;
    frame.moveZ = move ? dz / d : 0;
    const spare = (['q', 'e'] as const).find((s) => hero.cooldowns[s] <= 0);
    if (goal.rest === 0 && slot) frame[slot === 'q' ? 'qPressed' : 'ePressed'] = true;
    else if (wading && spare) frame[spare === 'q' ? 'qPressed' : 'ePressed'] = true;
    else if ((goal.rest === 0 && d < 4) || wading) {
      const other = game.heroes.find(
        (x) => x !== hero && x.cooldowns.swap <= 0 && (x.cooldowns.q <= 0 || x.cooldowns.e <= 0)
      );
      if (other) frame.pickHero = other.index;
    }
    game.stepFixed(FIXED_DT);
  }
  return tally;
}

const per10 = (t: Tally): number => (t.words / SECONDS) * 10;
const print = (name: string, t: Tally): void => {
  const count: Record<string, number> = {};
  for (const s of t.spells) count[s] = (count[s] ?? 0) + 1;
  console.log(`${name}: ${per10(t).toFixed(1)} words/10 s, ${JSON.stringify(t.bySource)}, ${JSON.stringify(count)}`);
};

describe('how fast teams write', () => {
  it('three elements: any of the three spells, whichever the player holds back', () => {
    const free = swapper(THREE, null);
    print('3 elements, no plan', free);
    expect(per10(free)).toBeGreaterThan(2);
    for (const goal of ['fire', 'light', 'water'] as const) {
      const t = swapper(THREE, goal);
      print(`3 elements, wants ${goal}`, t);
      expect(t.spells.length).toBeGreaterThan(4);
      expect(t.spells.filter((s) => s === goal).length / t.spells.length).toBeGreaterThan(0.8);
    }
  });

  it('two and one: both spells', () => {
    const free = swapper(TWO, null);
    print('2+1, no plan', free);
    expect(per10(free)).toBeGreaterThan(2);
    for (const goal of ['fire', 'water'] as const) {
      const t = swapper(TWO, goal);
      print(`2+1, wants ${goal}`, t);
      expect(t.spells.filter((s) => s === goal).length).toBeGreaterThan(3);
    }
  });

  it('one element: only through lecterns and the tide, and always its own spell', () => {
    const swaps = swapper(ONE, null);
    expect(swaps.words).toBe(0);
    for (const islet of [1, 2, 3]) {
      const t = reader(islet);
      print(`1 element, hall ${islet}`, t);
      expect(t.words).toBeGreaterThanOrEqual(6);
      expect(new Set(t.spells)).toEqual(new Set(['water']));
    }
  });
});
