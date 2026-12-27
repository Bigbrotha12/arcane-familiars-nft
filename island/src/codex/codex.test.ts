import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayableId, StageId, WildId } from '../core/contracts.ts';
import type { EnemyState } from '../game/entities.ts';
import { ABILITY_DEFS } from '../game/abilities.ts';
import { COMBO_BOOK } from '../game/combo-book.ts';
import {
  BOND,
  MAX_BOND_XP,
  gainedChoice,
  hasChoice,
  noPoints,
  bondLevel,
  bondTitle,
  pointBoost,
  pointsEarned,
  runXp,
} from '../game/bond.ts';
import { SAVE_KEY, STAGES_KEY, defaultSave, loadSave, recordBest, writeSave } from '../game/save.ts';
import { RELEASED_STAGES, stageById } from '../game/stages/index.ts';
import { makeGame, spawnDummyAt, step, type TestHarness } from '../game/testing/helpers.ts';
import { BOON_DEFS, FIXED_DT, HEROES } from '../game/tuning.ts';
import { PLAYABLES, STAGE_WILD_ORDERS } from '../ui/data.ts';
import { ticks } from './abilities.ts';
import { buildCodex } from './build.ts';
import { readMarks } from './marks.ts';
import type { AbilityId, CodexData, Fact } from './types.ts';

const EVERY_STAGE: StageId[] = ['meadow', 'caves', 'ember', 'frost', 'forest', 'archive'];
const codex = buildCodex(EVERY_STAGE);

/** Every string and number in the data, with where it was found. */
function leaves(value: unknown, at = 'codex'): { at: string; value: string | number }[] {
  if (typeof value === 'string' || typeof value === 'number') return [{ at, value }];
  if (value === undefined) return [{ at, value: NaN }];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, v]) => leaves(v, `${at}.${key}`));
}

const familiar = (id: PlayableId) => codex.familiars.find((f) => f.id === id)!;

function shown(id: AbilityId, label: string): number {
  const facts: readonly Fact[] = codex.familiars.flatMap((f) => f.abilities).find((a) => a.id === id)!.facts;
  const found = facts.find((f) => f.label === label);
  if (!found) throw new Error(`${id} has no "${label}"`);
  return found.value;
}

describe('the codex is complete', () => {
  for (const released of [RELEASED_STAGES, EVERY_STAGE, EVERY_STAGE.slice(0, 3), EVERY_STAGE.slice(0, 1)]) {
    it(`has a page for everything in ${released.join(', ')}`, () => {
      const data = buildCodex(released);
      const wilds = released.flatMap((s) => STAGE_WILD_ORDERS[s]);
      expect(data.familiars.map((f) => f.id)).toEqual(['cinderKit', 'cometPup', 'rippleDrake', ...wilds]);
      expect(data.places.map((p) => p.id)).toEqual(released);
      expect(data.combos.map((c) => c.id)).toEqual(COMBO_BOOK.map((c) => c.id));
      expect(data.powers.map((p) => p.id)).toEqual(
        BOON_DEFS.filter((b) => !b.stage || released.includes(b.stage)).map((b) => b.id)
      );
      for (const f of data.familiars) {
        expect(f.abilities.map((a) => a.id)).toEqual([HEROES[f.id].qId, HEROES[f.id].eId]);
        expect(f.wild?.found.length ?? 1).toBeGreaterThan(0);
      }
    });

    it(`has no gaps, NaN or long dashes in ${released.join(', ')}`, () => {
      for (const leaf of leaves(buildCodex(released))) {
        if (typeof leaf.value === 'number') expect(leaf.value, leaf.at).toSatisfy(Number.isFinite);
        else {
          expect(leaf.value.trim(), leaf.at).not.toBe('');
          expect(leaf.value, leaf.at).not.toMatch(/NaN|undefined|Infinity|—|–/);
        }
      }
    });
  }

  it('says nothing about a stage that is not out', () => {
    for (const cut of [1, 2, 3, 4, 5]) {
      const text = JSON.stringify(buildCodex(EVERY_STAGE.slice(0, cut)));
      for (const hidden of EVERY_STAGE.slice(cut)) {
        const stage = stageById(hidden);
        const known = EVERY_STAGE.slice(0, cut).some((id) => stageById(id).boss.name === stage.boss.name);
        const names = [
          stage.name,
          ...(known ? [] : [stage.boss.name]),
          ...STAGE_WILD_ORDERS[hidden].map((id) => PLAYABLES[id].name),
        ];
        for (const name of names) expect(text, `${name} with ${cut} stages`).not.toContain(name);
      }
    }
  });

  it('has a different address for each familiar', () => {
    expect(new Set(codex.familiars.map((f) => f.slug)).size).toBe(codex.familiars.length);
    expect(familiar('cinderKit').slug).toBe('cinder-kit');
  });
});

describe('the numbers are what the game does', () => {
  function stage(id: PlayableId): TestHarness {
    const others = codex.starters.filter((x) => x !== id);
    return makeGame(7, 0, [id, ...others].slice(0, 3));
  }

  function dummy(h: TestHarness, ahead: number): EnemyState {
    const hero = h.game.activeHero();
    hero.yaw = 0;
    const e = spawnDummyAt(h, 'fernhop', hero.x, hero.z + ahead);
    e.hp = e.maxHp = 5000;
    e.waverUsed = true;
    e.rootImmune = true;
    e.carryImmune = true;
    h.frame.aimX = 0;
    h.frame.aimZ = 1;
    h.frame.cursorX = e.x;
    h.frame.cursorZ = e.z;
    return e;
  }

  function cast(id: PlayableId, slot: 'q' | 'e', ahead: number, seconds: number) {
    const h = stage(id);
    const e = dummy(h, ahead);
    const hero = h.game.activeHero();
    if (slot === 'q') h.frame.qPressed = true;
    else h.frame.ePressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.qPressed = h.frame.ePressed = false;
    const cooldown = hero.cooldowns[slot];
    step(h.game, seconds, h.frame);
    return { damage: 5000 - e.hp, cooldown };
  }

  const cases: [PlayableId, 'q' | 'e', number, number, (id: AbilityId) => number][] = [
    ['cinderKit', 'e', 2, 1, (id) => shown(id, 'Damage')],
    ['cometPup', 'q', 5, 1.2, (id) => shown(id, 'Damage')],
    ['rippleDrake', 'q', 4, 1.5, (id) => shown(id, 'Damage')],
    ['fernhop', 'q', 4, 1.2, (id) => shown(id, 'Damage')],
    ['fernhop', 'e', 3, 6, (id) => shown(id, 'Damage') * ticks(4, 0.6)],
    ['honeyguard', 'q', 5, 1.2, (id) => shown(id, 'Damage')],
    ['pingwing', 'q', 4, 1.2, (id) => shown(id, 'Damage')],
    ['pingwing', 'e', 3, 1.5, (id) => shown(id, 'Damage')],
    ['basaltusk', 'q', 4, 1.2, (id) => shown(id, 'Damage')],
    ['kettletoad', 'q', 4, 1.2, (id) => shown(id, 'Damage')],
    ['hushowl', 'q', 4, 1.5, (id) => shown(id, 'Damage')],
    ['hushowl', 'e', 3, 1.2, (id) => shown(id, 'Damage')],
    ['duskpaw', 'q', 3, 1.5, (id) => shown(id, 'Damage')],
    ['lunadust', 'q', 4, 1.2, (id) => shown(id, 'Damage') * 4], // four ticks of the beam in 1.2 s
    ['briarfang', 'q', 3, 1.2, (id) => shown(id, 'Damage') + shown(id, 'Briars')],
  ];
  for (const [id, slot, ahead, seconds, expected] of cases) {
    const ability = slot === 'q' ? HEROES[id].qId : HEROES[id].eId;
    it(`${ability}: damage and cooldown`, () => {
      const got = cast(id, slot, ahead, seconds);
      const burn = ability === 'blazeRing' ? got.damage - expected(ability) : 0;
      expect(got.damage - burn).toBeCloseTo(expected(ability), 1);
      expect(burn).toBeGreaterThanOrEqual(0);
      expect(got.cooldown).toBeGreaterThan(shown(ability, 'Cooldown') - 2 * FIXED_DT);
      expect(got.cooldown).toBeLessThanOrEqual(shown(ability, 'Cooldown'));
    });
  }

  it('Healing Spring heals what it says', () => {
    const h = stage('rippleDrake');
    const hero = h.game.activeHero();
    hero.hp = 10;
    h.frame.ePressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.ePressed = false;
    step(h.game, 7, h.frame);
    expect(Math.abs(hero.hp - 10 - shown('healingSpring', 'In all'))).toBeLessThan(1);
  });

  for (const id of codex.familiars.map((f) => f.id)) {
    it(`${id}: damage per second with the attack held`, () => {
      const h = stage(id);
      const e = dummy(h, 1.6);
      const { cycle, steps } = familiar(id).attack;
      h.frame.attackHeld = true;
      const before = e.hp;
      const rounds = 6;
      for (let t = 0; t < rounds * cycle; t += FIXED_DT) {
        h.game.stepFixed(FIXED_DT);
        // Kept in place, so knockback does not decide the result.
        const hero = h.game.activeHero();
        e.x = hero.x;
        e.z = hero.z + 1.6;
      }
      const perRound = steps.reduce((sum, s) => sum + s.damage, 0);
      const dps = (before - e.hp) / (rounds * cycle);
      expect(Math.abs(dps - familiar(id).stats.attack) * cycle).toBeLessThan(perRound * 0.18);
    });
  }

  it('every shown cooldown is the one in the game', () => {
    for (const f of codex.familiars) {
      for (const a of f.abilities) expect(shown(a.id, 'Cooldown')).toBe(ABILITY_DEFS[a.id].cooldown);
    }
  });
});

describe('reading the save', () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const marks = (data: CodexData = codex) => readMarks(localStorage, data);

  it('has no marks without a save', () => {
    expect(readMarks(null, codex)).toBeNull();
    expect(marks()).toBeNull();
  });

  it('has no marks with an unreadable save', () => {
    for (const bad of ['{', 'null', '[]', '7', '"x"']) {
      kept.set(SAVE_KEY, bad);
      kept.set(STAGES_KEY, bad);
      expect(marks(), bad).toBeNull();
    }
    expect(
      readMarks(
        {
          getItem: () => {
            throw new Error('blocked');
          },
        },
        codex
      )
    ).toBeNull();
  });

  it('survives odd values inside a readable save', () => {
    kept.set(
      SAVE_KEY,
      JSON.stringify({ tamed: ['fernhop', 'dragon', 3], team: ['fernhop', 'fernhop'], bestSeconds: 'x' })
    );
    kept.set(STAGES_KEY, JSON.stringify({ stages: 4, tamed: 'all', combos: [null, 'steam'] }));
    const m = marks()!;
    expect([...m.tamed]).toEqual(['fernhop']);
    expect([...m.combos]).toEqual(['steam']);
    expect(m.freed.size).toBe(0);
    expect(m.team).toEqual(codex.starters);
  });

  it('reads an old save from before there were stages', () => {
    kept.set(
      SAVE_KEY,
      JSON.stringify({ tamed: ['honeyguard'], team: ['honeyguard', 'cometPup', 'cinderKit'], bestSeconds: 400 })
    );
    const m = marks()!;
    expect([...m.freed]).toEqual(['meadow']);
    expect(m.team[0]).toBe('honeyguard');
  });

  it('agrees with the game about a full save', () => {
    const save = defaultSave();
    save.tamed = EVERY_STAGE.flatMap((s) => [...STAGE_WILD_ORDERS[s]]) as WildId[];
    save.team = ['mammoss', 'foxfire', 'cinderKit'];
    save.combos = COMBO_BOOK.map((c) => c.id);
    writeSave(save);
    for (const id of EVERY_STAGE) recordBest(save, 500, id);
    const loaded = loadSave();
    const before = new Map(kept);
    const m = marks()!;
    expect([...m.tamed].sort()).toEqual([...loaded.tamed].sort());
    expect(m.team).toEqual(loaded.team);
    expect([...m.combos]).toEqual(loaded.combos);
    expect([...m.freed]).toEqual(expect.arrayContaining(EVERY_STAGE));
    expect(kept).toEqual(before);
  });

  it('tells the bond rules of the game', () => {
    const { maxLevel, pointLevels, choiceLevel, pointValue, titles, winXp, arenaXp, lossMaxXp } = codex.bond;
    const hasChoiceAt = (level: number): boolean =>
      hasChoice({ xp: BOND.steps.slice(0, level - 1).reduce((a, b) => a + b, 0), points: noPoints() });
    expect(bondLevel(MAX_BOND_XP)).toBe(maxLevel);
    expect(pointsEarned(maxLevel)).toBe(pointLevels.length);
    for (const level of pointLevels) expect(pointsEarned(level) - pointsEarned(level - 1)).toBe(1);
    expect(gainedChoice({ id: 'cinderKit', from: 0, to: MAX_BOND_XP })).toBe(true);
    expect([hasChoiceAt(choiceLevel - 1), hasChoiceAt(choiceLevel)]).toEqual([false, true]);
    expect(pointBoost(1)).toBeCloseTo(1 + pointValue / 100);
    for (const t of titles) expect(bondTitle(t.level)).toBe(t.name);
    expect([winXp, arenaXp, lossMaxXp]).toEqual([runXp(true, 0), runXp(false, 1), runXp(false, 99)]);
  });

  it('keeps quiet about familiars and places that are not out', () => {
    kept.set(STAGES_KEY, JSON.stringify({ tamed: ['mammoss'], stages: { frost: { cleared: true } } }));
    const m = marks(buildCodex(['meadow']))!;
    expect(m.tamed.size + m.freed.size).toBe(0);
  });
});
