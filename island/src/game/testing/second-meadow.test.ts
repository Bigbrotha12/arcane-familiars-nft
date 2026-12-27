import { describe, expect, it } from 'vitest';
import type { Bonds, PlayableId, StagePick, WildId } from '../../core/contracts.ts';
import { damageEnemy } from '../combat.ts';
import { createInputFrame } from '../entities.ts';
import { RunFlow } from '../run.ts';
import { STAGE_IDS, defaultSave, recordSecond } from '../save.ts';
import { BlightField } from '../second/blight-field.ts';
import { getBlightRule } from '../second/blight-rule.ts';
import { BLIGHT, SECOND_GUARDIAN } from '../second/tuning.ts';
import { Game } from '../sim.ts';
import { SECOND_MEADOW } from '../stages/second-meadow.ts';
import { HERO_ORDER, TUNING } from '../tuning.ts';
import { hitEnemy, plainStats, step } from './helpers.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

const DT = 1 / 60;

function grow(field: BlightField, seconds: number, creep: number, hold: number): void {
  for (let i = 0; i < seconds * 60; i++) field.update(DT, creep, hold);
}

const share = (field: BlightField): number => field.data.reduce((n, v) => n + (v > 127 ? 1 : 0), 0);

function makeSecond(islet = 1) {
  const world = createStubWorld();
  const shown: unknown[] = [];
  world.setBlight = (field) => shown.push(field);
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const game = new Game({ world, vfx, audio, stage: createStubStage() }, 5, HERO_ORDER, SECOND_MEADOW);
  plainStats(game);
  game.frame = createInputFrame();
  game.placeAtIslet(islet);
  const rule = getBlightRule(game)!;
  const at = game.isletCenter(islet);
  /** An arena with one foe that does nothing, in the middle of the island. */
  const fight = () => {
    game.director.state = 'combat';
    const e = game.spawnEnemy('honeyguard', at.x, at.z);
    Object.assign(e, { graceT: 0, state: 'stunned', stunT: 999, hp: 5000, maxHp: 5000, waverUsed: true });
    return e;
  };
  const tick = (seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) rule.update(game, DT);
  };
  return { game, world, vfx, audio, rule, at, fight, tick, shown };
}

describe('the ground of the blight', () => {
  it('creeps in from the rim and stops before the middle', () => {
    const field = new BlightField(10, -4, 14, 3);
    expect(share(field)).toBe(0);
    grow(field, 10, 0.5, 6);
    expect(field.at(10, -4)).toBe(0);
    expect(field.at(10 + 13.5, -4)).toBe(1);
    const early = share(field);
    grow(field, 40, 0.5, 6);
    expect(field.front).toBe(6);
    expect(share(field)).toBeGreaterThan(early);
    expect(field.at(10, -4)).toBe(0);
    expect(field.at(200, 200)).toBe(0);
  });

  it('is the same for the same seed', () => {
    const [a, b, c] = [3, 3, 4].map((seed) => {
      const f = new BlightField(0, 0, 14, seed);
      grow(f, 12, 0.5, 6);
      return f.data;
    });
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it('a burnt hole is green at once, pushes the edge back, and closes again from its rim', () => {
    const field = new BlightField(0, 0, 14, 3);
    grow(field, 40, 0.5, 6);
    expect(field.burn(11, 0, 4)).toBeGreaterThan(20);
    expect(field.front).toBeGreaterThan(6);
    grow(field, 0.4, 0, 6);
    expect(field.at(11, 0)).toBe(0);
    grow(field, BLIGHT.regrow + 2.4, 0, 6);
    expect(field.at(11, 0)).toBe(0);
    expect(field.at(11, 3.7)).toBeGreaterThan(0.5);
    grow(field, BLIGHT.regrowMiddle, 0, 6);
    expect(field.at(11, 0)).toBeGreaterThan(0.5);
  });

  it('a planted patch comes up in the green and dries out, or burns', () => {
    const field = new BlightField(0, 0, 14, 3);
    field.plant(0, 0, 3, 4);
    grow(field, 1.5, 0, 6);
    expect(field.at(0, 0)).toBe(1);
    grow(field, 4, 0, 6);
    expect(field.at(0, 0)).toBe(0);
    field.plant(0, 0, 3, 60);
    grow(field, 1.5, 0, 6);
    field.burn(0, 0, 4);
    grow(field, 12, 0, 6);
    expect(field.at(0, 0)).toBe(0);
  });
});

describe('the rule of the second Meadow', () => {
  it('waits for a fight, and leaves when it is won', () => {
    const h = makeSecond();
    h.tick(1);
    expect(h.rule.field).toBeNull();
    h.fight();
    h.tick(BLIGHT.startDelay + 1);
    expect(h.rule.field).not.toBeNull();
    expect(h.shown.at(-1)).toBe(h.rule.field);
    h.rule.onArenaCleared(h.game);
    expect(h.rule.field).toBeNull();
    expect(h.shown.at(-1)).toBeNull();
  });

  it('hurts after a short grace, never staggers and never takes the last health', () => {
    const h = makeSecond();
    h.fight();
    const hero = h.game.activeHero();
    hero.x = h.at.x;
    hero.z = h.at.z;
    h.tick(30);
    hero.x = h.at.x;
    hero.z = h.at.z + h.at.radius - 1;
    expect(h.rule.blighted(hero.x, hero.z)).toBe(true);
    h.tick(BLIGHT.grace - 0.1);
    expect(hero.hp).toBe(hero.maxHp);
    h.tick(0.3);
    expect(hero.hp).toBe(hero.maxHp - BLIGHT.tickDamage);
    expect(h.game.stats.hurtCount).toBe(0);
    h.tick(60);
    expect(hero.hp).toBeCloseTo(hero.maxHp * BLIGHT.floor, 5);
    expect(hero.down).toBe(false);
  });

  it('spares a hero on the green', () => {
    const h = makeSecond();
    h.fight();
    const hero = h.game.activeHero();
    hero.x = h.at.x;
    hero.z = h.at.z;
    h.tick(60);
    expect(hero.hp).toBe(hero.maxHp);
  });

  it('makes foes in it tougher, and a combo burns it away around them', () => {
    const h = makeSecond();
    const e = h.fight();
    const green = damageEnemy(h.game, e, 100, null, 'test');
    h.tick(30);
    e.z = h.at.z + h.at.radius - 2;
    expect(damageEnemy(h.game, e, 100, null, 'test')).toBeCloseTo(green * BLIGHT.foeFactor, 0);
    hitEnemy(h as never, e, 'fire', 5);
    hitEnemy(h as never, e, 'water', 5);
    expect(h.rule.burns).toBe(1);
    expect(h.vfx.stats.burstNames.get('blightBurn')).toBe(1);
    expect(h.audio.played.some((p) => p.name === 'blightBurn')).toBe(true);
    h.tick(0.4);
    expect(h.rule.blighted(e.x, e.z)).toBe(false);
  });

  it('says nothing when a combo has nothing to burn', () => {
    const h = makeSecond();
    const e = h.fight();
    h.tick(3);
    hitEnemy(h as never, e, 'fire', 5);
    hitEnemy(h as never, e, 'water', 5);
    expect(h.game.stats.reactions).toBe(1);
    expect(h.rule.burns).toBe(0);
  });
});

describe('the Guardian at midnight', () => {
  const makeBoss = () => {
    const h = makeSecond(4);
    h.game.prepareIsletCombat(4);
    h.game.director.startBoss(h.game);
    return { ...h, boss: h.game.boss! };
  };

  it('is hardier, and has the blight in place of the vines', () => {
    const h = makeBoss();
    expect(h.boss.maxHp).toBe(Math.round(TUNING.boss.hp * SECOND_GUARDIAN.hpMul));
    h.game.god = true;
    step(h.game, TUNING.boss.introTime + 0.1);
    Object.assign(h.boss, { state: 'idle', invulnT: 0, graceT: 0, hp: h.boss.maxHp * TUNING.boss.phase2At + 10 });
    const before = h.game.arenaRadius;
    damageEnemy(h.game, h.boss, 40, null, 'test');
    expect(h.boss.phase).toBe(2);
    step(h.game, 6);
    expect(h.game.arenaRadius).toBe(before);
    expect(h.rule.field).not.toBeNull();
  });

  it('throws seeds that are announced, hurt once and leave blight that a combo burns', () => {
    const h = makeBoss();
    const S = SECOND_GUARDIAN.seeds;
    const hero = h.game.activeHero();
    let landed: { x: number; z: number }[] = [];
    let warned = 0;
    for (let i = 0; i < 60 * 90 && landed.length === 0; i++) {
      hero.hp = hero.maxHp;
      const kind = h.boss.attackKind;
      const spots = h.boss.roots.map((r) => ({ x: r.x, z: r.z }));
      if (kind === 'seeds') warned += DT;
      h.game.stepFixed(DT);
      if (kind === 'seeds' && h.boss.attackKind !== 'seeds') landed = spots;
    }
    expect(landed).toHaveLength(S.count);
    expect(warned).toBeGreaterThanOrEqual(0.59);
    expect(hero.maxHp - hero.hp).toBeLessThanOrEqual(S.damage * 1.5);
    const first = landed[0]!;
    for (let i = 0; i < 90; i++) h.rule.update(h.game, DT);
    expect(h.rule.blighted(first.x, first.z)).toBe(true);
    h.rule.burn(h.game, first.x, first.z, BLIGHT.burnRadius);
    for (let i = 0; i < 30; i++) h.rule.update(h.game, DT);
    expect(h.rule.blighted(first.x, first.z)).toBe(false);
  });

  it('shakes the blight loose when he runs into the barrier', () => {
    const h = makeBoss();
    h.game.god = true;
    h.tick(BLIGHT.startDelay + 1);
    for (let i = 0; i < 60 * 50; i++) h.rule.field?.update(DT, 1, 8);
    h.boss.x = h.at.x;
    h.boss.z = h.at.z + h.at.radius - 2;
    Object.assign(h.boss, { state: 'stunned', stunnedFromWall: true, stunT: 3 });
    h.rule.update(h.game, DT);
    h.rule.update(h.game, DT);
    expect(h.rule.burns).toBe(1);
  });
});

const flush = async (n = 40): Promise<void> => {
  for (let i = 0; i < n; i++) await Promise.resolve();
};

const bonded = (...ids: PlayableId[]): Bonds =>
  Object.fromEntries(ids.map((id) => [id, { xp: 500, points: { attack: 1, defense: 1, speed: 0, arcane: 0 } }]));

function makeFlow(opts: { freed?: number; bonds?: Bonds; tamed?: WildId[]; pick?: StagePick }) {
  const save = createFreshSave();
  save.tutorialDone = true;
  save.tamed = opts.tamed ?? [];
  save.bonds = opts.bonds ?? {};
  for (const id of STAGE_IDS.slice(0, opts.freed ?? 6)) save.stages[id] = { cleared: true, bestSeconds: 400 };
  const ui = createStubUi();
  ui.mapResult = opts.pick ?? 'second:meadow';
  const world = createStubWorld();
  const nights: number[] = [];
  world.setNight = (amount) => nights.push(amount);
  const run = new RunFlow({
    stage: createStubStage(),
    world,
    vfx: createStubVfx(),
    audio: createStubAudio(),
    ui,
    save,
    seed: 7,
    delayScale: 0,
  });
  run.init();
  const play = async () => {
    ui.titleResolve?.('play');
    await flush();
  };
  const win = async () => {
    const shown = ui.summaries.length;
    run.game!.mode = 'victory';
    run.game!.events.push({ type: 'bossPurified' });
    for (let i = 0; i < 400 && ui.summaries.length === shown; i++) {
      run.update(createInputFrame(), DT, DT);
      await flush(4);
    }
    return ui.summaries.at(-1)!;
  };
  return { run, ui, save, nights, play, win };
}

describe('the way into the second journey', () => {
  it('is not on the map before all six guardians are free', async () => {
    const h = makeFlow({ freed: 5, bonds: bonded(...HERO_ORDER), pick: 'meadow' });
    await h.play();
    expect(h.ui.mapCalls[0]!.second).toBeUndefined();
    h.ui.teamSelectResolve?.([...HERO_ORDER]);
    await flush();
    expect(h.run.game!.stageDef.second).toBeUndefined();
  });

  it('says how many familiars are ready and stays shut below three', async () => {
    const h = makeFlow({ bonds: bonded('cinderKit', 'cometPup', 'fernhop') });
    await h.play();
    const card = h.ui.mapCalls[0]!.second!.stages[0]!;
    expect(card.unlocked).toBe(false);
    // Fernhop has the bond but is not a friend yet.
    expect(card.lockText).toBe('Needs 3 familiars at bond level 5. You have 2');
    expect(h.run.game?.stageDef.second).toBeFalsy();
  });

  it('takes a team from level 5 to the meadow at night, and keeps its own record', async () => {
    const h = makeFlow({ bonds: bonded(...HERO_ORDER) });
    await h.play();
    expect(h.ui.mapCalls[0]!.second!.stages[0]).toMatchObject({ unlocked: true, bestSeconds: null });
    expect(h.ui.teamSelectOptions[0]).toMatchObject({ minLevel: 5, stage: 'meadow' });
    h.ui.teamSelectResolve?.([...HERO_ORDER]);
    await flush();
    expect(h.run.game!.stageDef.name).toBe('Meadow at Midnight');
    expect(h.nights.at(-1)).toBe(1);
    expect(h.save.storySeen).toContain('second-meadow:opening');
    const before = structuredClone(h.save.stages);
    const summary = await h.win();
    expect(summary).toMatchObject({ won: true, second: true });
    expect(h.save.second.meadow?.cleared).toBe(true);
    expect(h.save.stages).toEqual(before);
    expect(h.save.storySeen).toContain('second-meadow:freed');
    expect(h.save.feats.badges).toContain('second-meadow');
    h.ui.summaryResolve?.('title');
    await flush();
    expect(h.nights.at(-1)).toBe(0);
  });

  it('the dark caves wait for the meadow, and follow it from the summary', async () => {
    const h = makeFlow({ bonds: bonded(...HERO_ORDER) });
    await h.play();
    expect(h.ui.mapCalls[0]!.second!.stages[1]).toMatchObject({
      id: 'caves',
      unlocked: false,
      lockText: 'Finish Meadow at Midnight first',
    });
    h.ui.teamSelectResolve?.([...HERO_ORDER]);
    await flush();
    expect((await h.win()).nextStage).toBe('caves');
    h.ui.summaryResolve?.('next');
    await flush();
    expect(h.ui.teamSelectOptions.at(-1)).toMatchObject({ minLevel: 5, stage: 'caves' });
    h.ui.teamSelectResolve?.([...HERO_ORDER]);
    await flush();
    expect(h.run.game!.stageDef.name).toBe('Lights Out');
    expect(h.nights.at(-1)).toBe(1);
    expect((await h.win()).nextStage).toBe('ember');
    h.ui.summaryResolve?.('next');
    await flush();
    h.ui.teamSelectResolve?.([...HERO_ORDER]);
    await flush();
    expect(h.run.game!.stageDef.name).toBe('High Tide');
    expect((await h.win()).nextStage).toBe('frost');
    h.ui.summaryResolve?.('next');
    await flush();
    h.ui.teamSelectResolve?.([...HERO_ORDER]);
    await flush();
    expect(h.run.game!.stageDef.name).toBe('Whiteout');
    expect((await h.win()).nextStage).toBe('forest');
    h.ui.summaryResolve?.('next');
    await flush();
    h.ui.teamSelectResolve?.([...HERO_ORDER]);
    await flush();
    expect(h.run.game!.stageDef.name).toBe('New Moon');
    expect((await h.win()).nextStage).toBe('archive');
    h.ui.summaryResolve?.('next');
    await flush();
    h.ui.teamSelectResolve?.([...HERO_ORDER]);
    await flush();
    expect(h.run.game!.stageDef.name).toBe('Red Ink');
    expect((await h.win()).nextStage).toBeNull();
    expect(h.save.feats.badges).toContain('second-caves');
  });

  it('the first journey stays as it was', async () => {
    const h = makeFlow({ bonds: bonded(...HERO_ORDER), pick: 'meadow' });
    await h.play();
    expect(h.ui.teamSelectOptions[0]?.minLevel).toBeUndefined();
    h.ui.teamSelectResolve?.([...HERO_ORDER]);
    await flush();
    expect(getBlightRule(h.run.game!)).toBeNull();
    expect(h.nights.at(-1)).toBe(0);
  });

  it('keeps the best time of each side apart', () => {
    const save = defaultSave();
    expect(recordSecond(save, 500, 'meadow')).toBe(true);
    expect(recordSecond(save, 600, 'meadow')).toBe(false);
    expect(save.second.meadow).toEqual({ cleared: true, bestSeconds: 500 });
    expect(save.stages.meadow?.bestSeconds ?? null).toBeNull();
  });
});
