import { describe, expect, it } from 'vitest';
import { makeGame, spawnDummyAt, step } from './helpers.ts';
import { TUNING } from '../tuning.ts';
import { createInputFrame } from '../entities.ts';
import { RunFlow } from '../run.ts';
import { chooseAllyTarget } from '../assist.ts';
import {
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
  createFreshSave,
} from './stubs.ts';

function sturdy(h: ReturnType<typeof makeGame>, x: number, z: number, hp = 140) {
  const e = spawnDummyAt(h, 'fernhop', x, z);
  e.hp = hp;
  e.maxHp = hp;
  e.waverUsed = true;
  return e;
}

describe('tamed ally behaviour', () => {
  it('prefers the hero target in reach, otherwise the nearest steady enemy, and avoids wavering targets', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const north = sturdy(h, 0, 3.0);
    const east = sturdy(h, 2.0, 0);
    h.game.addAssist('fernhop');
    const a = h.game.assists[0]!;
    a.x = 0;
    a.z = 0;
    a.attackCd = 0;
    hero.targetId = north.id;
    expect(chooseAllyTarget(h.game, a)?.id).toBe(north.id);
    hero.targetId = -1;
    expect(chooseAllyTarget(h.game, a)?.id).toBe(east.id);
    // north is wavering (and still the hero target, barely alive): leave it be for east
    north.wavering = true;
    north.state = 'waver';
    north.waverT = 30;
    north.hp = 20;
    hero.targetId = north.id;
    const pick = chooseAllyTarget(h.game, a);
    expect(pick?.id).toBe(east.id);
    expect(pick?.wavering).toBe(false);
  });

  it('pounces over about 0.2 s, lands on contact, shows a small ally-coloured number, and adds no shake or hit-stop', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const e = sturdy(h, 2.6, 0, 140);
    h.game.addAssist('fernhop');
    const a = h.game.assists[0]!;
    a.x = 0;
    a.z = 0;
    a.attackCd = 0;
    h.game.stepFixed(1 / 60);
    expect(a.lungeT).toBeCloseTo(TUNING.assist.lungeTime, 4);
    expect(e.hp).toBe(140);
    h.game.stepFixed(1 / 60);
    expect(a.lungeT).toBeLessThan(TUNING.assist.lungeTime);
    expect(a.x).toBeGreaterThan(0);
    step(h.game, 0.2);
    expect(e.hp).toBeLessThan(140);
    expect(e.hp).toBeGreaterThanOrEqual(140 - TUNING.assist.fernhop.damage - 1);
    expect(h.vfx.stats.lastNumberStyle).toBe('allyFernhop');
    expect(h.stage.kicks.length).toBe(0);
    expect(h.stage.shakes.length).toBe(0);
    expect(h.stage.hitStops.length).toBe(0);
    // returns to its follow spot behind the hero
    step(h.game, 1.5);
    const ang = hero.yaw + Math.PI + a.orbit;
    const fx = hero.x + Math.sin(ang) * TUNING.assist.followDist;
    const fz = hero.z + Math.cos(ang) * TUNING.assist.followDist;
    expect(Math.hypot(a.x - fx, a.z - fz)).toBeLessThan(0.9);
  });

  it('leaves a wavering enemy untouched while any other enemy is available', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const steady = sturdy(h, 1.2, 0, 140);
    const wavering = spawnDummyAt(h, 'fernhop', 1.25, 0.35);
    wavering.hp = 20;
    wavering.maxHp = 90;
    wavering.waverUsed = true;
    wavering.wavering = true;
    wavering.state = 'waver';
    wavering.waverT = 30;
    h.game.addAssist('fernhop');
    const a = h.game.assists[0]!;
    a.x = 0.8;
    a.z = 0;
    a.attackCd = 0;
    step(h.game, 0.3);
    expect(steady.hp).toBeLessThan(140);
    expect(wavering.hp).toBe(20);
  });

  it('never finishes off a wavering enemy', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const e = spawnDummyAt(h, 'fernhop', 1.2, 0);
    e.hp = 5;
    e.maxHp = 90;
    e.waverUsed = true;
    e.wavering = true;
    e.state = 'waver';
    e.waverT = 30;
    h.game.addAssist('fernhop');
    const a = h.game.assists[0]!;
    a.x = 0.5;
    a.z = 0;
    a.attackCd = 0;
    step(h.game, 0.35);
    expect(e.hp).toBe(1);
    expect(h.game.enemies.includes(e)).toBe(true);
    expect(h.game.stats.defeated).toBe(0);
  });

  it('Zephyr Pip shoots a homing bolt from range instead of lunging', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const e = sturdy(h, 7, 0, 140);
    const before = h.vfx.stats.projectiles;
    h.game.addAssist('zephyrPip');
    const a = h.game.assists[0]!;
    a.x = 0;
    a.z = 0;
    a.attackCd = 0;
    h.game.stepFixed(1 / 60);
    expect(h.vfx.stats.projectiles).toBe(before + 1);
    expect(a.lungeT).toBe(0);
    expect(e.hp).toBe(140);
    step(h.game, 0.8);
    expect(e.hp).toBeLessThan(140);
    expect(e.hp).toBeGreaterThanOrEqual(140 - TUNING.assist.zephyrPip.damage - 1);
    expect(h.vfx.stats.lastNumberStyle).toBe('allyZephyrPip');
    expect(h.stage.kicks.length).toBe(0);
    expect(h.stage.hitStops.length).toBe(0);
  });

  it('a taunted Fernhop pounces toward the ally and does not hurt a hero beside it', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    hero.yaw = 0;
    h.game.addAssist('honeyguard');
    const a = h.game.assists[0]!;
    const ang = hero.yaw + Math.PI + a.orbit;
    a.x = hero.x + Math.sin(ang) * TUNING.assist.followDist;
    a.z = hero.z + Math.cos(ang) * TUNING.assist.followDist;
    const e = spawnDummyAt(h, 'fernhop', a.x, a.z + 2.7);
    e.hp = 140;
    e.maxHp = 140;
    e.waverUsed = true;
    e.state = 'circle';
    e.stunT = 0;
    e.attackCd = 0;
    e.graceT = 0;
    e.aiT = 20;
    // hero stands inside the pounce circle but is not the taunted target
    hero.x = a.x + 0.9;
    hero.z = a.z;
    hero.prevX = hero.x;
    hero.prevZ = hero.z;
    const hp = hero.hp;
    step(h.game, 0.9);
    expect(e.state).not.toBe('spawn');
    expect(hero.hp).toBe(hp);
    expect(e.hp).toBeLessThan(140);
  });

  it('Honeyguard slams, taunts nearby small enemies for a moment, and bosses stay immune', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const small = sturdy(h, 1.8, 0, 140);
    h.game.director.startBoss(h.game);
    h.game.arenaLocked = false;
    const boss = h.game.boss!;
    boss.x = 2.2;
    boss.z = 0;
    boss.prevX = 2.2;
    boss.prevZ = 0;
    h.game.addAssist('honeyguard');
    const a = h.game.assists[0]!;
    a.x = 0.5;
    a.z = 0;
    a.attackCd = 0;
    h.game.stepFixed(1 / 60);
    expect(a.lungeT).toBeGreaterThan(0);
    expect(small.hp).toBe(140);
    step(h.game, 0.22);
    expect(small.hp).toBeLessThan(140);
    expect(small.aiT).toBeGreaterThan(0.5);
    expect(boss.aiT).toBe(0);
    expect(h.vfx.stats.lastNumberStyle).toBe('allyHoneyguard');
    expect(h.stage.kicks.length).toBe(0);
    expect(h.stage.hitStops.length).toBe(0);
  });
});

function makeRun(seed = 61) {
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

describe('ally HUD and join message', () => {
  it('pulses the medallion when the ally attacks and shows the level above 1', () => {
    const h = makeRun();
    h.run.initForRun({ islet: 0 });
    const g = h.run.game!;
    const hero = g.activeHero();
    hero.x = 0;
    hero.z = 0;
    g.addAssist('zephyrPip');
    g.addAssist('zephyrPip');
    const a = g.assists[0]!;
    // put the enemy in range and let the first attack fire
    const e = g.spawnEnemy('fernhop', 3, 0);
    e.hp = 200;
    e.maxHp = 200;
    e.waverUsed = true;
    e.graceT = 0;
    e.state = 'stunned';
    e.stunT = 999;
    a.attackCd = 0;
    for (let i = 0; i < 4; i++) h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(h.ui.lastHud?.assist?.name).toContain('Lv 2');
    const baseline = h.ui.assistAttacks;
    a.attackCd = 0;
    a.attackSeq++; // simulates next attack start, as updateAssists would
    for (let i = 0; i < 3; i++) h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(h.ui.assistAttacks).toBeGreaterThan(baseline);
  });

  it('announces the ally role in the tame banner', () => {
    const h = makeRun(62);
    h.run.initForRun({ islet: 0 });
    const g = h.run.game!;
    g.events.push({ type: 'tamed', wild: 'honeyguard', name: 'Honeyguard' });
    h.run.update(h.frame, 1 / 60, 1 / 60);
    const last = h.ui.banners.at(-1)!;
    expect(last.title).toContain('Honeyguard');
    expect(last.subtitle.toLowerCase()).toContain('draws');
  });
});
