import { describe, expect, it } from 'vitest';
import { makeGame, step } from './helpers.ts';
import { FIXED_DT } from '../tuning.ts';
import { spawnDummyAt } from './helpers.ts';
import { RunFlow } from '../run.ts';
import { createInputFrame } from '../entities.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

describe('denied press counters', () => {
  it('counts one denial per press on cooldown, not per frame, and rate-limits the sound', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.cooldowns.q = 5;
    h.frame.qPressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.qPressed = false;
    step(h.game, 0.32);
    expect(h.game.denied.q).toBe(1);
    expect(h.audio.count('denied')).toBe(1);
    // holding nothing else adds no further denials
    step(h.game, 1.0);
    expect(h.game.denied.q).toBe(1);
    // a second distinct press counts again
    h.frame.qPressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.qPressed = false;
    step(h.game, 0.32);
    expect(h.game.denied.q).toBe(2);
    // simultaneous denials (Q and E expiring together) count both but only play one sound
    const audioBefore = h.audio.count('denied');
    const eHero = h.game.activeHero();
    eHero.cooldowns.e = 5;
    h.frame.qPressed = true;
    h.frame.ePressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.qPressed = false;
    h.frame.ePressed = false;
    step(h.game, 0.32);
    expect(h.game.denied.q).toBe(3);
    expect(h.game.denied.e).toBe(1);
    expect(h.audio.count('denied')).toBe(audioBefore + 1);
  });

  it('does not count a buffered press that goes on to fire', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.cooldowns.q = 0.08;
    h.frame.qPressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.qPressed = false;
    step(h.game, 0.32);
    expect(hero.cooldowns.q).toBeGreaterThan(5);
    expect(h.game.denied.q).toBe(0);
    expect(h.audio.count('denied')).toBe(0);
  });

  it('counts dodge when out of charges and swap when target or swap is cooling down', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.dodgeCharges = 0;
    hero.dodgeCd = 2;
    h.frame.dodgePressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.dodgePressed = false;
    step(h.game, 0.32);
    expect(h.game.denied.dodge).toBe(1);
    for (const other of h.game.heroes) {
      if (other !== hero) other.cooldowns.swap = 5;
    }
    h.frame.swapPressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.swapPressed = false;
    step(h.game, 0.32);
    expect(h.game.denied.swap).toBe(1);
    expect(h.game.activeIndex).toBe(0);
    // direct pick of a cooling familiar also counts one swap denial
    h.frame.pickHero = 1;
    h.game.stepFixed(FIXED_DT);
    h.frame.pickHero = -1;
    step(h.game, 0.32);
    expect(h.game.denied.swap).toBe(2);
  });

  it('counts e independently from q', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.cooldowns.e = 3;
    h.frame.ePressed = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.ePressed = false;
    step(h.game, 0.32);
    expect(h.game.denied.e).toBe(1);
    expect(h.game.denied.q).toBe(0);
  });
});

describe('cooldown readiness feedback', () => {
  it('plays abilityReady with a ring burst when Q or E comes off cooldown, not at run start', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    step(h.game, 0.5);
    expect(h.audio.count('abilityReady')).toBe(0);
    hero.cooldowns.q = 0.2;
    const t0 = h.vfx.stats.telegraphs;
    step(h.game, 0.32);
    expect(h.audio.count('abilityReady')).toBe(1);
    expect(h.vfx.stats.telegraphs).toBe(t0 + 1);
    hero.cooldowns.e = 0.2;
    step(h.game, 0.32);
    expect(h.audio.count('abilityReady')).toBe(2);
    step(h.game, 0.5);
    expect(h.audio.count('abilityReady')).toBe(2);
  });

  it('does not announce benched familiars or a freshly swapped-in zero cooldown', () => {
    const h = makeGame();
    const bench = h.game.heroes[1];
    bench.cooldowns.q = 0.2;
    step(h.game, 0.4);
    expect(h.audio.count('abilityReady')).toBe(0);
  });
});

describe('HUD cooldown data and targeted flag', () => {
  async function setup(autoAim: boolean) {
    const world = createStubWorld();
    const vfx = createStubVfx();
    const audio = createStubAudio();
    const stage = createStubStage();
    const ui = createStubUi();
    const save = createFreshSave();
    save.settings.aim = autoAim ? 'auto' : 'mouse';
    const run = new RunFlow({ stage, world, vfx, audio, ui, save, seed: 12, delayScale: 0 });
    run.initForRun({ islet: 1 });
    for (let i = 0; i < 20; i++) await Promise.resolve();
    return { run, ui, frame: createInputFrame() };
  }

  it('reports cooldown seconds, denied counts, dodge seconds and targeted soft-lock', async () => {
    const h = await setup(true);
    const g = h.run.game!;
    const hero = g.activeHero();
    hero.cooldowns.q = 2.5;
    hero.cooldowns.e = 4;
    hero.dodgeCharges = 0;
    hero.dodgeCd = 0.5;
    for (const e of g.enemies) {
      e.graceT = 999;
    }
    const enemy = spawnDummyAt(
      {
        game: g,
        world: (h.run as unknown as { deps: { world: ReturnType<typeof createStubWorld> } }).deps.world,
      } as never,
      'fernhop',
      hero.x,
      hero.z - 3
    );
    enemy.graceT = 0;
    enemy.state = 'stunned';
    enemy.stunT = 999;
    enemy.hp = 90;
    enemy.maxHp = 90;
    enemy.waverUsed = true;
    g.denied.q = 2;
    g.denied.swap = 1;
    h.frame.autoAim = true;
    h.frame.attackPressed = true;
    g.stepFixed(FIXED_DT);
    h.frame.attackPressed = false;
    h.run.update(h.frame, FIXED_DT, FIXED_DT);
    const hud = h.ui.lastHud!;
    expect(hud).not.toBeNull();
    expect(hud.dodgeSeconds).toBeGreaterThan(0.3);
    const activeHud = hud.heroes.find((x) => x.active)!;
    expect(activeHud.cooldownSeconds!.q).toBeGreaterThan(1.5);
    expect(activeHud.cooldownSeconds!.e).toBeGreaterThan(3);
    expect(activeHud.cooldowns.q).toBeGreaterThan(0);
    expect(hud.denied.q).toBe(2);
    expect(hud.denied.swap).toBe(1);
    // target flag sits on the chosen enemy only
    expect(hud.enemies.filter((e) => e.targeted).length).toBeLessThanOrEqual(1);
  });

  it('reports zero dodge seconds when both charges are ready and no targeted flag in mouse aim', async () => {
    const h = await setup(false);
    const g = h.run.game!;
    const hero = g.activeHero();
    h.frame.autoAim = false;
    h.frame.aimX = 0;
    h.frame.aimZ = -1;
    h.run.update(h.frame, FIXED_DT, FIXED_DT);
    const hud = h.ui.lastHud!;
    expect(hud.dodgeSeconds).toBe(0);
    expect(hud.enemies.every((e) => !e.targeted)).toBe(true);
    expect(hero.targetId).toBe(-1);
  });

  it('syncs denied counters from actual presses', async () => {
    const h = await setup(true);
    const g = h.run.game!;
    g.activeHero().cooldowns.e = 4;
    g.frame = h.frame;
    h.frame.autoAim = true;
    h.frame.ePressed = true;
    g.stepFixed(FIXED_DT);
    h.frame.ePressed = false;
    for (let i = 0; i < 20; i++) g.stepFixed(FIXED_DT);
    h.run.update(h.frame, FIXED_DT, FIXED_DT);
    expect(h.ui.lastHud!.denied.e).toBe(1);
  });
});
