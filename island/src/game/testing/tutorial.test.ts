import { describe, expect, it } from 'vitest';
import { makeGame, step } from './helpers.ts';
import { Tutorial } from '../tutorial.ts';
import type { TutorialView } from '../../core/contracts.ts';
import { FIXED_DT } from '../tuning.ts';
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

interface Harness {
  h: ReturnType<typeof makeGame>;
  tut: Tutorial;
  views: (TutorialView | null)[];
  finished: { skipped: boolean } | null;
}

function makeTutorial(seed = 21): Harness {
  const h = makeGame(seed, 0);
  const views: (TutorialView | null)[] = [];
  let finished: { skipped: boolean } | null = null;
  const tut = new Tutorial(h.game, {
    onView: (v) => views.push(v),
    onFinished: (skipped) => {
      finished = { skipped };
    },
  });
  return {
    h,
    tut,
    views,
    get finished() {
      return finished;
    },
  } as Harness;
}

function tick(h: ReturnType<typeof makeGame>, seconds: number): void {
  const n = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < n; i++) h.game.stepFixed(FIXED_DT);
}

function moveToward(h: ReturnType<typeof makeGame>, x: number, z: number, maxSeconds = 6): boolean {
  const hero = h.game.activeHero();
  for (let i = 0; i < maxSeconds * 60; i++) {
    const dx = x - hero.x;
    const dz = z - hero.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.25) {
      h.frame.moveX = 0;
      h.frame.moveZ = 0;
      return true;
    }
    h.frame.moveX = dx / d;
    h.frame.moveZ = dz / d;
    h.game.stepFixed(FIXED_DT);
  }
  h.frame.moveX = 0;
  h.frame.moveZ = 0;
  return false;
}

function waitDone(h: ReturnType<typeof makeGame>, tut: Tutorial): void {
  h.frame.attackHeld = false;
  h.frame.tameHeld = false;
  h.frame.qPressed = false;
  h.frame.ePressed = false;
  h.frame.dodgePressed = false;
  h.frame.pickHero = -1;
  const target = tut.stepIndex + 1;
  for (let i = 0; i < 90 && tut.stepIndex < target && !(tut.stepIndex === target - 1 && tut.done); i++) {
    h.game.stepFixed(FIXED_DT);
  }
  for (let i = 0; i < 110 && tut.stepIndex < target; i++) h.game.stepFixed(FIXED_DT);
}

describe('tutorial state machine', () => {
  it('asks for a charged attack to finish the attack lesson', () => {
    const t = makeTutorial();
    const h = t.h;
    for (const m of (t.tut as unknown as { markers: { x: number; z: number }[] }).markers) moveToward(h, m.x, m.z, 4);
    tick(h, 1.1);
    expect(t.views.at(-1)).toMatchObject({ step: 'attack', charge: false });
    h.frame.autoAim = true;
    h.frame.hold = 'charge';
    for (let i = 0; i < 14; i++) {
      h.frame.attackPressed = i % 2 === 0;
      h.frame.attackHeld = i % 2 === 0;
      h.game.stepFixed(FIXED_DT);
      h.frame.attackPressed = false;
      tick(h, 0.15);
    }
    expect(t.views.at(-1)).toMatchObject({ step: 'attack', progress: 5, charge: true, done: false });
    h.frame.attackPressed = true;
    h.frame.attackHeld = true;
    h.game.stepFixed(FIXED_DT);
    h.frame.attackPressed = false;
    tick(h, 1.6);
    expect(t.tut.progress).toBe(5);
    h.frame.attackHeld = false;
    tick(h, 0.5);
    expect(t.views.at(-1)).toMatchObject({ step: 'attack', progress: 6, charge: false, done: true });
  });

  it('walks through all seven steps with real inputs, holds done views and finishes cleanly', () => {
    const t = makeTutorial();
    const h = t.h;
    const g = h.game;
    const hero = g.activeHero();
    expect(t.views[0]).toMatchObject({ step: 'move', index: 0, total: 7, goal: 2, progress: 0, done: false });
    expect(g.noHeroDown).toBe(true);
    expect(g.trainingEnemy).toBeNull();

    // 1. move: reach the two markers
    const markers = (t.tut as unknown as { markers: { x: number; z: number; reached: boolean }[] }).markers;
    expect(markers.length).toBe(2);
    expect(t.tut.progress).toBe(0);
    // walk just short of marker 0; nothing counts yet
    moveToward(h, markers[0]!.x, markers[0]!.z, 4);
    expect(t.tut.progress).toBe(1);
    moveToward(h, markers[1]!.x, markers[1]!.z, 4);
    expect(t.tut.progress).toBe(2);
    expect(t.tut.done).toBe(true);
    expect(t.views.at(-1)).toMatchObject({ step: 'move', progress: 2, done: true });
    tick(h, 0.45);
    expect(t.tut.stepIndex).toBe(0);
    tick(h, 0.6);
    expect(t.tut.stepIndex).toBe(1);
    expect(t.views.at(-1)).toMatchObject({ step: 'attack', progress: 0, goal: 6, done: false });
    expect(g.trainingEnemy).not.toBeNull();
    expect(g.enemies.includes(g.trainingEnemy!)).toBe(true);

    // 2. attack: six hits on the training Fernhop
    const hpStart = g.trainingEnemy!.hp;
    h.frame.autoAim = true;
    h.frame.attackHeld = true;
    for (let i = 0; i < 60 * 6 && t.tut.progress < 6; i++) g.stepFixed(FIXED_DT);
    h.frame.attackHeld = false;
    expect(t.tut.progress).toBe(6);
    expect(t.tut.done).toBe(true);
    expect(g.trainingEnemy!.hp).toBeGreaterThanOrEqual(1);
    expect(g.trainingEnemy!.hp).toBeLessThanOrEqual(hpStart);
    waitDone(h, t.tut);
    expect(t.tut.stepIndex).toBe(2);

    // 3. abilities: cast both Q and E
    h.frame.autoAim = true;
    h.frame.qPressed = true;
    g.stepFixed(FIXED_DT);
    h.frame.qPressed = false;
    tick(h, 0.05);
    expect(t.tut.progress).toBe(1);
    expect(hero.cooldowns.q).toBeGreaterThan(0);
    tick(h, 0.8);
    h.frame.ePressed = true;
    g.stepFixed(FIXED_DT);
    h.frame.ePressed = false;
    tick(h, 0.7);
    expect(t.tut.progress).toBe(2);
    expect(t.tut.done).toBe(true);
    expect(hero.cooldowns.e).toBeGreaterThan(0);
    waitDone(h, t.tut);
    expect(t.tut.stepIndex).toBe(3);

    // 4. swap: leave the tired familiar and come back
    expect(t.views.at(-1)).toMatchObject({ step: 'swap', progress: 0, goal: 2 });
    tick(h, 0.5);
    expect(t.tut.progress).toBe(0);
    h.frame.pickHero = 1;
    g.stepFixed(FIXED_DT);
    h.frame.pickHero = -1;
    expect(t.tut.progress).toBe(1);
    expect(hero.cooldowns.q).toBeGreaterThan(0);
    tick(h, 4.2);
    h.frame.pickHero = 0;
    g.stepFixed(FIXED_DT);
    h.frame.pickHero = -1;
    expect(t.tut.progress).toBe(2);
    expect(t.tut.done).toBe(true);
    expect(g.stats.reactions).toBe(0);
    waitDone(h, t.tut);
    expect(t.tut.stepIndex).toBe(4);

    // 5. dodge: wait for the slow telegraphed attack and dodge near impact
    h.frame.autoAim = true;
    const hpDodgeStart = g.activeHero().hp;
    for (let i = 0; i < 60 * 6 && !t.tut.done; i++) {
      const st = t.tut as unknown as { spanPhase: string; spanT: number; spanDur: number };
      if (st.spanPhase === 'telegraph' && st.spanT >= st.spanDur - 0.32 && g.activeHero().dodgeCharges > 0) {
        h.frame.dodgePressed = true;
        g.stepFixed(FIXED_DT);
        h.frame.dodgePressed = false;
      } else {
        g.stepFixed(FIXED_DT);
      }
    }
    expect(t.tut.done).toBe(true);
    expect(t.tut.progress).toBe(1);
    expect(g.activeHero().hp).toBe(hpDodgeStart);
    waitDone(h, t.tut);
    expect(t.tut.stepIndex).toBe(5);

    // 6. react: three different pairs, each after a hit of one's own
    expect(t.views.at(-1)).toMatchObject({ step: 'react', progress: 0, goal: 3, found: [] });
    const strikeWith = (el: string): void => {
      h.frame.autoAim = true;
      h.frame.attackHeld = true;
      const own = g.stats.reactions;
      const e = g.trainingEnemy!;
      e.mark = null;
      for (let i = 0; i < 60 * 4 && e.mark !== el; i++) g.stepFixed(FIXED_DT);
      h.frame.attackHeld = false;
      expect(e.mark).toBe(el);
      expect(g.stats.reactions).toBe(own);
      moveToward(h, e.x, e.z, 3);
      tick(h, 0.3);
    };
    const swapTo = (index: number): void => {
      h.frame.pickHero = index;
      g.stepFixed(FIXED_DT);
      h.frame.pickHero = -1;
      expect(g.activeIndex).toBe(index);
    };
    strikeWith('fire');
    swapTo(1);
    expect(t.tut.progress).toBe(1);
    expect(t.views.at(-1)).toMatchObject({ progress: 1, found: ['solar'] });
    // the swap's own hit sets off a combo again, but the player has not struck since
    tick(h, 0.6);
    moveToward(h, g.trainingEnemy!.x, g.trainingEnemy!.z, 3);
    const before = g.stats.reactions;
    swapTo(2);
    expect(g.stats.reactions).toBeGreaterThan(before);
    expect(t.tut.progress).toBe(1);
    tick(h, 0.6);
    strikeWith('water');
    swapTo(1);
    expect(t.tut.progress).toBe(2);
    // a pair that is already ticked off does not count twice
    tick(h, 0.6);
    strikeWith('light');
    swapTo(0);
    expect(t.tut.progress).toBe(2);
    tick(h, 0.6);
    strikeWith('fire');
    swapTo(2);
    expect(t.tut.progress).toBe(3);
    expect(t.tut.done).toBe(true);
    expect(g.trainingEnemy!.hp).toBeGreaterThanOrEqual(1);
    waitDone(h, t.tut);
    expect(t.tut.stepIndex).toBe(6);

    // 7. tame: first a wavering foe, then a healthy one that has to be weakened
    expect(g.trainingEnemy!.wavering).toBe(true);
    const tameIt = (until: () => boolean): void => {
      const e = g.trainingEnemy!;
      moveToward(h, e.x, e.z, 4);
      h.frame.tameHeld = true;
      for (let i = 0; i < 60 * 3 && !until(); i++) g.stepFixed(FIXED_DT);
      h.frame.tameHeld = false;
    };
    tameIt(() => t.tut.progress === 1);
    expect(t.tut.progress).toBe(1);
    expect(t.tut.done).toBe(false);
    tick(h, 1.5);
    const enemy = g.trainingEnemy!;
    expect(enemy.wavering).toBe(false);
    expect(enemy.hp).toBe(enemy.maxHp);
    // holding tame does nothing while it is strong, and neither does the new friend's help
    moveToward(h, enemy.x, enemy.z, 4);
    h.frame.tameHeld = true;
    tick(h, 3);
    h.frame.tameHeld = false;
    expect(t.tut.progress).toBe(1);
    h.frame.attackHeld = true;
    for (let i = 0; i < 60 * 6 && !enemy.wavering; i++) g.stepFixed(FIXED_DT);
    h.frame.attackHeld = false;
    expect(enemy.wavering).toBe(true);
    tameIt(() => t.tut.done);
    expect(t.tut.done).toBe(true);
    expect(g.assists.length).toBe(1);
    expect(g.assists[0]!.wild).toBe('fernhop');
    expect(g.assists[0]!.level).toBe(1);
    expect(g.enemies.includes(enemy)).toBe(false);
    expect(g.trainingEnemy).toBeNull();
    const finishViewsBefore = t.views.length;
    tick(h, 1.7);
    expect(g.noHeroDown).toBe(false);
    expect(t.finished).toEqual({ skipped: false });
    expect(t.views.length).toBeGreaterThan(finishViewsBefore);
    expect(t.views.at(-1)).toBeNull();
    expect(t.tut.active).toBe(false);
    expect(h.audio.count('tutorialStep')).toBe(7);
  });

  it('skips at any time, cleans markers/enemy/hooks and reports skipped', () => {
    const t = makeTutorial(22);
    const g = t.h.game;
    const markers = (t.tut as unknown as { markers: { x: number; z: number }[] }).markers;
    moveToward(t.h, markers[0]!.x, markers[0]!.z, 4);
    expect(t.tut.progress).toBe(1);
    t.tut.skip();
    expect(t.finished).toEqual({ skipped: true });
    expect(t.tut.active).toBe(false);
    expect(t.views.at(-1)).toBeNull();
    expect(g.trainingEnemy).toBeNull();
    expect(g.noHeroDown).toBe(false);
    expect(g.onHeroHitEnemy).toBeNull();
    expect(g.onAbilityUsed).toBeNull();
    expect(g.onTame).toBeNull();
    expect(g.onReaction).toBeNull();
    expect(g.tutorial).toBeNull();
    // stepping afterwards does nothing and never respawns the training enemy
    step(g, 1);
    expect(g.enemies.length).toBe(0);
    expect(t.views.at(-1)).toBeNull();
  });

  it('never lets the training enemy die or the hero fall, and respawns it if removed oddly', () => {
    const t = makeTutorial(23);
    const g = t.h.game;
    // jump to attack step by driving the move step
    const markers = (t.tut as unknown as { markers: { x: number; z: number }[] }).markers;
    moveToward(t.h, markers[0]!.x, markers[0]!.z, 4);
    moveToward(t.h, markers[1]!.x, markers[1]!.z, 4);
    tick(t.h, 1.0);
    expect(t.tut.stepIndex).toBe(1);
    const e = g.trainingEnemy!;
    hloop: {
      for (let i = 0; i < 40; i++) {
        (e as unknown as { hp: number }).hp = 1;
        // direct heavy damage cannot remove it
        t.h.frame.autoAim = true;
        t.h.frame.attackHeld = true;
        g.stepFixed(FIXED_DT);
        if (g.trainingEnemy !== e) break hloop;
      }
    }
    expect(g.trainingEnemy).not.toBeNull();
    expect(g.trainingEnemy!.hp).toBeGreaterThanOrEqual(1);
    expect(g.trainingEnemy!.state).not.toBe('dead');
    // hero hp floor / no down even when forced low
    const hero = g.activeHero();
    hero.hp = 1;
    step(g, 0.2);
    expect(hero.down).toBe(false);
    // remove oddly -> respawns near next step
    const idx = g.enemies.indexOf(g.trainingEnemy!);
    if (idx >= 0) g.enemies.splice(idx, 1);
    tick(t.h, 0.1);
    expect(g.trainingEnemy).not.toBeNull();
    expect(g.enemies.includes(g.trainingEnemy!)).toBe(true);
  });
});

function makeRun(seed = 31) {
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const ui = createStubUi();
  const save = createFreshSave();
  const applied: string[] = [];
  const run = new RunFlow({
    stage,
    world,
    vfx,
    audio,
    ui,
    save,
    seed,
    delayScale: 0,
    onSettingsApplied: (s) => applied.push(s.aim),
  });
  return { run, world, vfx, audio, stage, ui, save, applied, frame: createInputFrame() };
}

async function flush(n = 25): Promise<void> {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

describe('boot, title tutorial and pause flows', () => {
  it('shows the gate once, then title with music and aim mode, and skips gate for autoplay', async () => {
    const h = makeRun();
    h.run.init();
    // init() bypasses the gate for harnesses; test boot explicitly on a fresh flow
    expect(h.ui.titleCalls).toBe(1);
    expect(h.ui.aimModes.length).toBeGreaterThan(0);
    const h2 = makeRun(33);
    let resolved = false;
    const booting = h2.run.boot().then(() => {
      resolved = true;
    });
    expect(h2.ui.gateCalls).toBe(1);
    expect(h2.ui.titleCalls).toBe(0);
    await flush(5);
    expect(resolved).toBe(false);
    h2.ui.gateResolve?.();
    await booting;
    expect(h2.ui.titleCalls).toBe(1);
    expect(h2.run.mode).toBe('title');
    expect(['title']).toContain(h2.audio.music);
    expect(h2.ui.titleOptions[0]!.tutorialDone).toBe(false);
    // returning to title later does not show the gate again
    h2.ui.titleResolve?.('play');
    await flush();
    expect(h2.run.mode).toBe('playing');
    h2.run.enterTitle();
    await flush();
    expect(h2.ui.gateCalls).toBe(1);
    // autoplay boot skips the gate
    const h3 = makeRun(34);
    await h3.run.boot({ skipGate: true, autoplay: true });
    expect(h3.ui.gateCalls).toBe(0);
    expect(h3.run.mode).toBe('playing');
    expect(h3.run.tutorialActive).toBe(false);
  });

  it('Play from title enters the tutorial when the title returns tutorial, bridge stays shut until skipped', async () => {
    const h = makeRun();
    h.run.init();
    expect(h.ui.titleOptions[0]!.tutorialDone).toBe(false);
    h.ui.titleResolve?.('tutorial');
    await flush();
    expect(h.run.mode).toBe('playing');
    expect(h.run.tutorialActive).toBe(true);
    expect(h.world.isBridgeOpen(0)).toBe(false);
    expect(h.ui.tutorialViews.length).toBeGreaterThan(0);
    expect(h.ui.lastTutorial).toMatchObject({ step: 'move', goal: 2 });
    expect(h.save.tutorialDone).toBe(false);
    h.ui.onTutorialSkip?.();
    await flush();
    expect(h.run.tutorialActive).toBe(false);
    expect(h.save.tutorialDone).toBe(true);
    expect(h.ui.lastTutorial).toBeNull();
    expect(h.world.isBridgeOpen(0)).toBe(true);
    expect(h.run.mode).toBe('playing');
    expect(h.ui.banners.some((b) => b.title === 'Ready!')).toBe(false);
  });

  it('natural tutorial completion saves progress, shows Ready banner and opens bridge 0', async () => {
    const h = makeRun(35);
    h.run.init();
    h.ui.titleResolve?.('tutorial');
    await flush();
    const game = h.run.game!;
    const tut = game.tutorial as unknown as { cleanup: () => void; hooks: { onFinished: (s: boolean) => void } };
    expect(tut).not.toBeNull();
    tut.cleanup();
    tut.hooks.onFinished(false);
    await flush();
    expect(h.run.tutorialActive).toBe(false);
    expect(h.save.tutorialDone).toBe(true);
    expect(h.ui.lastTutorial).toBeNull();
    expect(h.ui.banners.some((b) => b.title === 'Ready!')).toBe(true);
    expect(h.world.isBridgeOpen(0)).toBe(true);
  });

  it('tutorialDone true makes title Play start a normal run; restart from pause during tutorial restarts it', async () => {
    const h = makeRun(36);
    h.save.tutorialDone = true;
    h.run.init();
    expect(h.ui.titleOptions[0]!.tutorialDone).toBe(true);
    h.ui.titleResolve?.('play');
    await flush();
    expect(h.run.tutorialActive).toBe(false);
    expect(h.world.isBridgeOpen(0)).toBe(true);
    // pause then restart inside tutorial
    const t = makeRun(37);
    t.run.init();
    t.ui.titleResolve?.('tutorial');
    await flush();
    expect(t.run.tutorialActive).toBe(true);
    const oldGame = t.run.game;
    t.ui.pauseQueue.push({ action: 'restart', settings: t.save.settings });
    t.run.requestPause();
    expect(t.run.mode).toBe('paused');
    await flush(40);
    expect(t.run.mode).toBe('playing');
    expect(t.run.tutorialActive).toBe(true);
    expect(t.run.game).not.toBe(oldGame);
    expect(t.ui.lastTutorial).toMatchObject({ step: 'move' });
    expect(t.world.isBridgeOpen(0)).toBe(false);
  });

  it('applies aim setting live to UI and hook, and arena hints switch key labels', async () => {
    const h = makeRun(38);
    h.save.settings.aim = 'auto';
    h.run.initForRun({ islet: 1 });
    await flush();
    expect(h.ui.aimMode).toBe('auto');
    for (let i = 0; i < 5; i++) {
      h.run.update(h.frame, FIXED_DT, FIXED_DT);
    }
    expect(h.ui.hints.filter((x) => x).at(-1)).toContain('[J]');
    expect(h.ui.hints.filter((x) => x).at(-1)).toContain('[K]');
    h.ui.onSettingsChanged?.({ ...h.save.settings, aim: 'mouse' });
    expect(h.save.settings.aim).toBe('mouse');
    expect(h.ui.aimMode).toBe('mouse');
    expect(h.applied.at(-1)).toBe('mouse');
    let text: string | null = null;
    for (let i = 0; i < 25 && !text; i++) {
      h.run.update(h.frame, FIXED_DT, FIXED_DT);
      const candidate = h.ui.hints.filter((x) => x).at(-1) ?? null;
      if (candidate && candidate.includes('[Left Click]')) text = candidate;
    }
    expect(text).toContain('[Left Click]');
    expect(text).toContain('[Q]');
    // islet 0 no longer shows the old home-islet hints
    const h2 = makeRun(39);
    h2.run.initForRun({ islet: 0 });
    await flush();
    for (let i = 0; i < 5; i++) h2.run.update(h2.frame, FIXED_DT, FIXED_DT);
    expect(h2.ui.hints.every((x) => x === null)).toBe(true);
    expect(h2.save.tutorialDone).toBe(false);
  });

  it('explains the portrait dots once to players who have not done the swap lesson', async () => {
    const told = (h: ReturnType<typeof makeRun>) =>
      h.ui.hints.filter((x) => x?.includes('Dots above a portrait')).length;
    const h = makeRun(40);
    h.run.initForRun({ islet: 1 });
    await flush();
    const play = (seconds: number) => {
      for (let i = 0; i < seconds * 60; i++) h.run.update(h.frame, FIXED_DT, FIXED_DT);
    };
    const [active, benched] = h.run.game!.heroes;
    active!.cooldowns.q = 6;
    play(0.2);
    expect(told(h)).toBe(0);
    benched!.cooldowns.q = 6;
    play(0.2);
    expect(told(h)).toBe(1);
    play(8);
    benched!.cooldowns.q = 6;
    play(0.2);
    expect(told(h)).toBe(1);
    expect(h.save.storySeen).toContain('tip:ability-dots');

    const done = makeRun(41);
    done.run.init();
    done.ui.titleResolve?.('tutorial');
    await flush();
    const tut = done.run.game!.tutorial as unknown as {
      cleanup: () => void;
      hooks: { onFinished: (s: boolean) => void };
    };
    tut.cleanup();
    tut.hooks.onFinished(false);
    expect(done.save.storySeen).toContain('tip:ability-dots');
  });
});
