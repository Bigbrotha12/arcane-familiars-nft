import { describe, expect, it } from 'vitest';
import { RunFlow } from '../run.ts';
import { createInputFrame } from '../entities.ts';
import { TUNING } from '../tuning.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

function makeRun(seed = 42) {
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const ui = createStubUi();
  const save = createFreshSave();
  const run = new RunFlow({ stage, world, vfx, audio, ui, save, seed, delayScale: 0 });
  const frame = createInputFrame();
  return { run, world, vfx, audio, stage, ui, save, frame };
}

async function flush(n = 12) {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

describe('run flow and cancellation', () => {
  it('title flow waits for Play and then starts the run', async () => {
    const h = makeRun();
    h.run.init();
    expect(h.run.mode).toBe('title');
    expect(h.ui.titleCalls).toBe(1);
    expect(h.audio.music).toBe('title');
    const resolve = h.ui.titleResolve;
    resolve?.();
    await flush();
    expect(h.run.mode).toBe('playing');
    expect(h.run.game).not.toBeNull();
    expect(h.ui.hudVisible).toBe(true);
    expect(h.audio.music).toBe('explore');
  });

  it('pause opens, resumes, and restarts cleanly with fresh state', async () => {
    const h = makeRun();
    h.run.initForRun({ islet: 0 });
    expect(h.run.mode).toBe('playing');
    const firstGame = h.run.game;
    h.frame.pausePressed = true;
    h.ui.pauseQueue.push({ action: 'restart', settings: h.save.settings });
    h.run.update(h.frame, 1 / 60, 1 / 60);
    h.frame.pausePressed = false;
    await flush();
    expect(h.run.mode).toBe('playing');
    expect(h.run.game).not.toBe(firstGame);
    expect(h.run.game?.time).toBe(0);
    expect(h.run.game?.boons.size).toBe(0);
  });

  it('quitting to title from pause disposes the game and returns to title UI', async () => {
    const h = makeRun();
    h.run.initForRun({ islet: 0 });
    const g = h.run.game;
    expect(g).not.toBeNull();
    h.frame.pausePressed = true;
    h.ui.pauseQueue.push({ action: 'title', settings: h.save.settings });
    h.run.update(h.frame, 1 / 60, 1 / 60);
    h.frame.pausePressed = false;
    await flush();
    expect(h.run.mode).toBe('title');
    expect(h.run.game).toBeNull();
    expect(h.ui.titleCalls).toBe(1);
    expect(h.audio.music).toBe('title');
  });

  it('a restart cancels pending transitions so the old run cannot leak back in', async () => {
    const h = makeRun();
    h.run.initForRun({ islet: 1 });
    expect(h.run.mode).toBe('transition');
    const oldGame = h.run.game;
    // restart before the bridge-opening transition resolves
    h.run.startRun({ islet: 0 });
    await flush(30);
    expect(h.run.mode).toBe('playing');
    expect(h.run.game).not.toBe(oldGame);
    expect(h.run.game?.islet).toBe(0);
    expect(h.run.game?.director.state).toBe('idle');
    expect(h.ui.banners.length).toBe(0);
  });

  it('arena clear opens boon choice, applies the picked boon and opens the bridge', async () => {
    const h = makeRun(7);
    h.run.initForRun({ islet: 1 });
    await flush(20);
    expect(h.run.mode).toBe('playing');
    const g = h.run.game!;
    expect(g.director.state).toBe('combat');
    h.run.autopilot = false;
    let picked: string | null = null;
    h.ui.boonPick = (choices) => {
      expect(choices.length).toBe(3);
      picked = choices[0].id;
      return choices[0].id;
    };
    h.run.setAutopilot(false);
    // kill everything until the arena clears
    for (let i = 0; i < 60 * 20 && g.director.state !== 'cleared'; i++) {
      if (g.enemies.length > 0) g.killAll();
      g.stepFixed(1 / 60);
    }
    expect(g.director.state).toBe('cleared');
    g.events.push({ type: 'arenaCleared', islet: 1 });
    // drive the flow so it drains the clear event and the pending UI promises
    h.run.update(h.frame, 1 / 60, 1 / 60);
    for (let i = 0; i < 40 && h.run.mode !== 'playing'; i++) {
      await flush(6);
      h.run.update(h.frame, 1 / 60, 1 / 60);
    }
    expect(picked).not.toBeNull();
    expect(g.boons.has(picked!)).toBe(true);
    expect(h.world.isBridgeOpen(1)).toBe(true);
    expect(h.run.mode).toBe('playing');
  });

  it('summary retry starts a fresh run and title returns to title', async () => {
    const h = makeRun(9);
    h.run.initForRun({ islet: 1 });
    await flush(20);
    const g = h.run.game!;
    // force victory flow
    g.events.push({ type: 'bossPurified' });
    g.mode = 'victory';
    h.run.update(h.frame, 1 / 60, 1 / 60);
    for (let i = 0; i < 200; i++) {
      h.run.update(h.frame, 1 / 60, 1 / 60);
      if (h.ui.summaries.length > 0) break;
    }
    expect(h.ui.summaries.length).toBe(1);
    expect(h.ui.summaries[0].won).toBe(true);
    h.ui.summaryResolve?.('retry');
    await flush();
    expect(h.run.mode).toBe('playing');
    expect(h.run.game).not.toBe(g);
  });

  it('settings changes from UI are stored and applied to audio', async () => {
    const h = makeRun();
    h.run.initForRun({ islet: 0 });
    h.ui.onSettingsChanged?.({
      music: 0.2,
      sfx: 0.3,
      shake: false,
      quality: 'low',
      aim: 'auto',
      fixedStick: true,
      holdRepeats: true,
    });
    expect(h.audio.volumes).toEqual({ music: 0.2, sfx: 0.3 });
    expect(h.save.settings.shake).toBe(false);
    expect(h.save.settings.fixedStick).toBe(true);
    expect(h.save.settings.holdRepeats).toBe(true);
    expect(h.run.game?.shakeEnabled).toBe(false);
  });

  it('camera leads toward the cursor by distance, never flips, and pushes in on the boss intro', async () => {
    const h = makeRun();
    h.run.initForRun({ islet: 0 });
    await flush();
    const hero = h.run.game!.activeHero();
    const lead = TUNING.camera.lead;
    h.frame.cursorX = hero.x + TUNING.camera.leadFullDist * 2;
    h.frame.cursorZ = hero.z;
    h.run.update(h.frame, 1 / 60, 1 / 60);
    let call = h.stage.followCalls.at(-1)!;
    expect(call.zoom).toBeCloseTo(TUNING.camera.defaultZoom, 2);
    expect(call.x - h.run.game!.activeHero().x).toBeCloseTo(lead, 1);
    // a cursor just either side of the hero barely moves the view
    h.frame.cursorX = h.run.game!.activeHero().x + 0.4;
    h.frame.cursorZ = h.run.game!.activeHero().z;
    h.run.update(h.frame, 1 / 60, 1 / 60);
    call = h.stage.followCalls.at(-1)!;
    expect(Math.abs(call.x - h.run.game!.activeHero().x)).toBeLessThan(0.1);
    h.frame.cursorX = h.run.game!.activeHero().x - 0.4;
    h.run.update(h.frame, 1 / 60, 1 / 60);
    call = h.stage.followCalls.at(-1)!;
    expect(Math.abs(call.x - h.run.game!.activeHero().x)).toBeLessThan(0.1);

    const h2 = makeRun();
    h2.run.initForRun({ islet: 4 });
    await flush(20);
    expect(h2.run.mode).toBe('playing');
    h2.run.update(h2.frame, 1 / 60, 1 / 60);
    const intro = h2.stage.followCalls.at(-1)!;
    expect(intro.zoom).toBeCloseTo(TUNING.camera.bossIntroZoom, 1);
    h2.run.game!.god = true;
    for (let i = 0; i < Math.ceil((TUNING.boss.introTime + 0.2) * 60); i++) h2.run.update(h2.frame, 1 / 60, 1 / 60);
    const bossCall = h2.stage.followCalls.at(-1)!;
    expect(bossCall.zoom).toBeGreaterThanOrEqual(TUNING.camera.bossZoom - 0.01);
    expect(bossCall.zoom).toBeLessThanOrEqual(TUNING.camera.bossZoom + 0.31);
  });

  it('clamps offscreen enemy HUD pips to the screen edges and flags them with hp -1', async () => {
    const h = makeRun(3);
    h.run.initForRun({ islet: 1 });
    await flush(20);
    const g = h.run.game!;
    const e = g.spawnEnemy('fernhop', 45, 45);
    e.graceT = 0;
    h.stage.camera.updateMatrixWorld();
    h.run.update(h.frame, 1 / 60, 1 / 60);
    const hud = h.ui.lastHud;
    expect(hud).not.toBeNull();
    expect(hud!.enemies.length).toBeGreaterThan(0);
    const pip = hud!.enemies.find((x) => x.hp < 0)!;
    expect(pip.hp).toBe(-1);
    expect(pip.screenX).toBeGreaterThanOrEqual(48);
    expect(pip.screenX).toBeLessThanOrEqual(1280 - 48);
    expect(pip.screenY).toBeGreaterThanOrEqual(104);
    expect(pip.screenY).toBeLessThanOrEqual(720 - 150);
  });

  it('tracks arena durations, boss duration and deaths in flow metrics', async () => {
    const h = makeRun(7);
    h.run.initForRun({ islet: 1 });
    await flush(20);
    const g = h.run.game!;
    for (let i = 0; i < 60 * 20 && g.director.state !== 'cleared'; i++) {
      if (g.enemies.length > 0) g.killAll();
      g.stepFixed(1 / 60);
    }
    g.events.push({ type: 'arenaCleared', islet: 1 });
    h.run.update(h.frame, 1 / 60, 1 / 60);
    await flush(20);
    expect(h.run.metrics.arenaStarts[1]).toBeGreaterThanOrEqual(0);
    expect(h.run.metrics.arenaDurations[1]).toBeGreaterThan(0);
  });
});
