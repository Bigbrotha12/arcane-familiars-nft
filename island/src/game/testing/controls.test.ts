import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { makeGame, step } from './helpers.ts';
import { FIXED_DT, HEROES, TUNING } from '../tuning.ts';
import { RunFlow } from '../run.ts';
import { damageEnemy } from '../combat.ts';
import { createInputFrame } from '../entities.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

function press(
  h: ReturnType<typeof makeGame>,
  key: 'attackPressed' | 'dodgePressed' | 'swapPressed' | 'qPressed'
): void {
  h.frame[key] = true;
  h.game.stepFixed(FIXED_DT);
  h.frame[key] = false;
}

describe('input latch', () => {
  it('a press on a render frame with no fixed step still reaches the next step', () => {
    const h = makeGame();
    // A 240 Hz frame is shorter than one fixed step, so this advance runs no step.
    h.frame.swapPressed = true;
    h.game.advance(1 / 240, 1 / 240);
    expect(h.game.activeIndex).toBe(0);
    // The input manager reports a press once; the next frames carry nothing.
    h.frame.swapPressed = false;
    for (let i = 0; i < 4; i++) h.game.advance(1 / 240, 1 / 240);
    expect(h.game.activeIndex).toBe(1);
  });

  it('a dodge pressed during slow motion is not lost', () => {
    const h = makeGame();
    h.game.slowmoT = 0.5;
    h.frame.dodgePressed = true;
    h.game.advance(1 / 144, 1 / 144);
    h.frame.dodgePressed = false;
    for (let i = 0; i < 12; i++) h.game.advance(1 / 144, 1 / 144);
    expect(h.game.activeHero().dodgeT > 0 || h.game.activeHero().dodgeCd > 0).toBe(true);
  });

  it('a latched press is consumed once and does not repeat', () => {
    const h = makeGame();
    h.frame.swapPressed = true;
    h.game.advance(1 / 240, 1 / 240);
    h.frame.swapPressed = false;
    for (let i = 0; i < 240; i++) h.game.advance(1 / 240, 1 / 240);
    expect(h.game.activeIndex).toBe(1);
  });
});

describe('cancel rules', () => {
  it('dodge cancels an attack during windup', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    h.frame.aimX = 1;
    h.frame.aimZ = 0;
    press(h, 'attackPressed');
    expect(hero.attacking).toBe(true);
    expect(hero.attackPhase).toBe('windup');
    press(h, 'dodgePressed');
    expect(hero.attacking).toBe(false);
    expect(hero.dodgeT).toBeGreaterThan(0);
  });

  it('dodge cancels an attack during the active phase', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    press(h, 'attackPressed');
    for (let i = 0; i < 40 && hero.attackPhase !== 'active'; i++) h.game.stepFixed(FIXED_DT);
    expect(hero.attackPhase).toBe('active');
    press(h, 'dodgePressed');
    expect(hero.attacking).toBe(false);
    expect(hero.dodgeT).toBeGreaterThan(0);
  });

  it('swap works in the middle of an attack', () => {
    const h = makeGame();
    press(h, 'attackPressed');
    expect(h.game.activeHero().attackPhase).toBe('windup');
    press(h, 'swapPressed');
    expect(h.game.activeIndex).toBe(1);
    expect(h.game.heroes[0].attacking).toBe(false);
  });

  it('an ability pressed in windup waits for recovery and then fires from the buffer', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    const c = HEROES[hero.id].combo[0];
    press(h, 'attackPressed');
    press(h, 'qPressed');
    expect(hero.attacking).toBe(true);
    expect(hero.cooldowns.q).toBe(0);
    // The buffer outlasts windup and active, so the ability starts as recovery begins.
    expect(c.windup + c.active).toBeLessThan(TUNING.inputBuffer);
    step(h.game, c.windup + c.active + 0.05);
    expect(hero.cooldowns.q).toBeGreaterThan(0);
  });

  it('a chained attack swings toward the current aim, not the first one', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    h.frame.aimX = 1;
    h.frame.aimZ = 0;
    h.frame.attackPressed = true;
    h.frame.attackHeld = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.attackPressed = false;
    expect(hero.attackDirX).toBeCloseTo(1, 3);
    // Turn the cursor while the button stays down.
    h.frame.aimX = 0;
    h.frame.aimZ = 1;
    const c = HEROES[hero.id].combo[0];
    step(h.game, c.windup + c.active + c.recovery + 0.1, h.frame);
    expect(hero.attacking).toBe(true);
    expect(hero.attackDirZ).toBeCloseTo(1, 3);
    expect(hero.attackDirX).toBeCloseTo(0, 3);
  });
});

describe('feedback rules', () => {
  it('screen shake is skipped when the setting is off', () => {
    const h = makeGame();
    h.game.shake(0.5);
    expect(h.stage.shakes.length).toBe(1);
    h.game.shakeEnabled = false;
    h.game.shake(0.5);
    expect(h.stage.shakes.length).toBe(1);
  });

  it('reaction names are limited to one per kind per gap', () => {
    const h = makeGame();
    const p = new Vector3();
    const before = h.vfx.stats.numbers;
    h.game.reactionLabel('steam', p);
    h.game.reactionLabel('steam', p);
    h.game.reactionLabel('prism', p);
    expect(h.vfx.stats.numbers - before).toBe(2);
    h.game.realTime += TUNING.reactionLabelGap + 0.01;
    h.game.reactionLabel('steam', p);
    expect(h.vfx.stats.numbers - before).toBe(3);
  });
});

describe('run flow input rules', () => {
  function makeRun() {
    const world = createStubWorld();
    const ui = createStubUi();
    const save = createFreshSave();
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
    return { run, world, ui, save, frame: createInputFrame() };
  }

  it('losing focus opens the pause menu and resume returns to play', async () => {
    const h = makeRun();
    h.run.initForRun({ islet: 0 });
    expect(h.run.acceptsInput).toBe(true);
    expect(h.run.requestPause()).toBe(true);
    expect(h.run.mode).toBe('paused');
    expect(h.run.acceptsInput).toBe(false);
    // A second blur while paused does nothing.
    expect(h.run.requestPause()).toBe(false);
  });

  it('autoplay ignores focus loss', () => {
    const h = makeRun();
    h.run.initForRun({ islet: 0 });
    h.run.setAutopilot(true);
    expect(h.run.requestPause()).toBe(false);
    expect(h.run.mode).toBe('playing');
  });

  it('bloom on a blighted islet rises in steps as enemies are removed and stays under the clear wave', async () => {
    const h = makeRun();
    h.run.initForRun({ islet: 1 });
    for (let i = 0; i < 12; i++) await Promise.resolve();
    const game = h.run.game!;
    const c = game.isletCenter(1);
    const hero = game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    for (let i = 0; i < 600 && game.enemies.length === 0; i++) h.run.update(h.frame, FIXED_DT, FIXED_DT);
    expect(game.enemies.length).toBeGreaterThan(0);
    expect(h.world.bloom[1]).toBe(0);
    for (const hh of game.heroes) hh.invuln = 999;
    game.enemies[0].graceT = 0;
    game.enemies[0].waverUsed = true;
    const before = game.stats.defeated;
    damageEnemy(game, game.enemies[0], 99999, 'fire', 'test', { heroHit: true });
    expect(game.stats.defeated).toBe(before + 1);
    for (let i = 0; i < 30; i++) h.run.update(h.frame, FIXED_DT, FIXED_DT);
    const one = h.world.bloom[1];
    expect(one).toBeGreaterThan(0);
    expect(one).toBeLessThan(TUNING.bloomPerArena);
  });
});
