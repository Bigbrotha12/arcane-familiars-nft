import { describe, expect, it } from 'vitest';
import { RunFlow } from '../run.ts';
import type { RunDeps } from '../run.ts';
import { Game } from '../sim.ts';
import { botThink, createBot } from '../bot.ts';
import { createInputFrame } from '../entities.ts';
import type { InputFrame } from '../entities.ts';
import type { PlayableId, StageId, WildId } from '../../core/contracts.ts';
import { CAVES } from '../stages/caves.ts';
import { CAVES_ECHO, CAVES_ISLETS } from '../../world/caves/layout.ts';
import { COMBO_BOOK, comboBook } from '../combo-book.ts';
import type { CavesRule } from '../caves/rule.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';
import type { StubAudio, StubStage, StubUi, StubVfx, StubWorld } from './stubs.ts';

const FLUSH = 24;

async function flush(n = FLUSH): Promise<void> {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

const STARTERS: PlayableId[] = ['cinderKit', 'cometPup', 'rippleDrake'];

interface Harness {
  run: RunFlow;
  world: StubWorld;
  vfx: StubVfx;
  audio: StubAudio;
  stage: StubStage;
  ui: StubUi;
  save: ReturnType<typeof createFreshSave>;
  frame: InputFrame;
}

function setWorldStage(world: StubWorld, stage: StageId): void {
  (world as unknown as { stage: StageId }).stage = stage;
}

function makeRun(opts: { prepare?: boolean; forceStory?: boolean; autoPrepare?: boolean } = {}): Harness & {
  prepares: StageId[];
  resolvePrepare: () => void;
  rejectPrepare: (err: unknown) => void;
} {
  const world = createStubWorld({ layout: CAVES_ISLETS });
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const ui = createStubUi();
  const save = createFreshSave();
  save.tutorialDone = true;
  const prepares: StageId[] = [];
  let resolvePrepare: (() => void) | null = null;
  let rejectPrepare: ((err: unknown) => void) | null = null;
  const deps: RunDeps = {
    stage,
    world,
    vfx,
    audio,
    ui,
    save,
    seed: 4101,
    delayScale: 0,
    forceStory: opts.forceStory,
  };
  if (opts.prepare) {
    deps.prepareStage = async (def) => {
      prepares.push(def.id);
      if (opts.autoPrepare) {
        setWorldStage(world, def.id);
        return;
      }
      await new Promise<void>((resolve, reject) => {
        resolvePrepare = () => {
          setWorldStage(world, def.id);
          resolve();
        };
        rejectPrepare = reject;
      });
    };
  }
  const run = new RunFlow(deps);
  const frame = createInputFrame();
  return {
    run,
    world,
    vfx,
    audio,
    stage,
    ui,
    save,
    frame,
    prepares,
    resolvePrepare: () => resolvePrepare?.(),
    rejectPrepare: (err: unknown) => rejectPrepare?.(err),
  };
}

async function advance(h: Harness, frames: number, realDt = 1 / 60): Promise<void> {
  for (let i = 0; i < frames; i++) {
    h.run.update(h.frame, 1 / 60, realDt);
    await flush(4);
  }
}

describe('stage swap and title flow', () => {
  it('plays through the stage map when caves are unlocked, runs the team screen, and remembers lastStage', async () => {
    const h = makeRun({ prepare: true });
    h.save.stages.meadow = { cleared: true, bestSeconds: 321 };
    h.save.tamed = ['geodig'];
    h.save.lastStage = 'meadow';
    h.ui.mapResult = 'caves';
    h.run.init();
    expect(h.run.mode).toBe('title');
    h.ui.titleResolve?.('play');
    await flush();
    expect(h.ui.mapCalls.length).toBe(1);
    const call = h.ui.mapCalls[0]!;
    expect(call.current).toBe('meadow');
    const meadowCard = call.stages.find((s) => s.id === 'meadow')!;
    const cavesCard = call.stages.find((s) => s.id === 'caves')!;
    expect(meadowCard.unlocked).toBe(true);
    expect(meadowCard.bestSeconds).toBe(321);
    expect(cavesCard.unlocked).toBe(true);
    expect(cavesCard.wilds).toEqual(['driftshell', 'geodig', 'pingwing']);
    expect(cavesCard.found).toEqual(['geodig']);
    expect(h.ui.teamSelectCalls).toBe(1);
    expect(h.ui.teamSelectOptions[0]!.unlocked).toEqual(['geodig']);
    h.ui.teamSelectResolve?.(['cinderKit', 'cometPup', 'geodig']);
    await flush();
    expect(h.ui.fadeCalls).toEqual([true]);
    expect(h.prepares).toEqual(['caves']);
    expect(h.run.acceptsInput).toBe(false);
    h.resolvePrepare();
    await flush(40);
    expect(h.ui.fadeCalls).toEqual([true, false]);
    expect(h.run.stageId).toBe('caves');
    expect(h.save.lastStage).toBe('caves');
    expect(h.run.game?.stageDef.id).toBe('caves');
    expect(h.run.team).toEqual(['cinderKit', 'cometPup', 'geodig']);
    expect(h.run.mode).toBe('playing');
    expect(h.run.acceptsInput).toBe(true);
    expect(h.ui.storyCards.length).toBe(1);
  });

  it('goes straight into the meadow when the caves are locked and skips the map', async () => {
    const h = makeRun();
    h.run.init();
    h.ui.titleResolve?.('play');
    await flush();
    expect(h.ui.mapCalls.length).toBe(0);
    expect(h.ui.teamSelectCalls).toBe(0);
    expect(h.run.stageId).toBe('meadow');
    expect(h.run.mode).toBe('playing');
    expect(h.run.game?.stageDef.id).toBe('meadow');
  });

  it('map null returns to the title', async () => {
    const h = makeRun({ prepare: true });
    h.save.stages.meadow = { cleared: true, bestSeconds: 200 };
    h.ui.mapResult = null;
    h.run.init();
    const titles = h.ui.titleCalls;
    h.ui.titleResolve?.('play');
    await flush();
    expect(h.ui.mapCalls.length).toBe(1);
    expect(h.run.mode).toBe('title');
    expect(h.ui.titleCalls).toBe(titles + 1);
    expect(h.prepares.length).toBe(0);
  });

  it('leaving during loading makes the late answer do nothing', async () => {
    const h = makeRun({ prepare: true });
    h.save.stages.meadow = { cleared: true, bestSeconds: 120 };
    h.ui.mapResult = 'caves';
    h.run.init();
    h.ui.titleResolve?.('play');
    await flush();
    expect(h.prepares).toEqual(['caves']);
    expect(h.ui.fadeCalls).toEqual([true]);
    h.run.enterTitle();
    await flush();
    expect(h.run.mode).toBe('title');
    expect(h.run.game).toBeNull();
    const titles = h.ui.titleCalls;
    const fades = h.ui.fadeCalls.slice();
    h.resolvePrepare();
    await flush(40);
    expect(h.run.mode).toBe('title');
    expect(h.run.game).toBeNull();
    expect(h.run.stageId).toBe('meadow');
    expect(h.ui.titleCalls).toBe(titles);
    expect(h.ui.fadeCalls).toEqual(fades);
  });

  it('a failed load fades back, shows the title and the hint', async () => {
    const h = makeRun({ prepare: true });
    h.save.stages.meadow = { cleared: true, bestSeconds: 120 };
    h.ui.mapResult = 'caves';
    h.run.init();
    const titles = h.ui.titleCalls;
    h.ui.titleResolve?.('play');
    await flush();
    expect(h.prepares).toEqual(['caves']);
    h.rejectPrepare(new Error('offline'));
    await flush(40);
    expect(h.run.mode).toBe('title');
    expect(h.run.game).toBeNull();
    expect(h.ui.fadeCalls).toEqual([true, false]);
    expect(h.ui.titleCalls).toBe(titles + 1);
    expect(h.ui.hints).toContain('Could not load the caves. Check your connection and try again.');
  });

  it('leaving the caves for the title swaps the meadow back in', async () => {
    const h = makeRun({ prepare: true, autoPrepare: true });
    h.save.storySeen = ['caves:opening'];
    h.run.startRun({ stage: 'caves', islet: 0, team: STARTERS });
    await flush(40);
    expect(h.run.stageId).toBe('caves');
    expect(h.world.stage).toBe('caves');
    expect(h.run.mode).toBe('playing');
    h.run.enterTitle();
    await flush(40);
    expect(h.prepares).toEqual(['caves', 'meadow']);
    expect(h.world.stage).toBe('meadow');
    expect(h.run.mode).toBe('title');
    expect(h.run.stageId).toBe('meadow');
    expect(h.ui.fadeCalls).toEqual([true, false, true, false]);
  });
});

describe('stage story', () => {
  it('shows the opening once over a drifting camera with input off', async () => {
    const h = makeRun();
    h.save.storySeen = ['caves:opening'];
    h.run.startRun({ stage: 'caves', islet: 0, team: STARTERS });
    await flush();
    expect(h.run.mode).toBe('playing');
    expect(h.ui.storyCards.length).toBe(0);

    const h2 = makeRun();
    let resolveStory: () => void = () => {};
    const origStory = h2.ui.showStory;
    h2.ui.showStory = (card) => {
      h2.ui.storyCards.push(card);
      return new Promise<void>((res) => {
        resolveStory = res;
      });
    };
    void origStory;
    h2.run.startRun({ stage: 'caves', islet: 0, team: STARTERS });
    await flush();
    expect(h2.run.mode).toBe('story');
    expect(h2.run.acceptsInput).toBe(false);
    expect(h2.ui.storyCards.length).toBe(1);
    expect(h2.ui.storyCards[0]).toEqual({ speaker: '', portrait: null, lines: CAVES.story.opening });
    h2.run.update(h2.frame, 1 / 60, 0.5);
    expect(h2.stage.followCalls.length).toBeGreaterThan(0);
    resolveStory();
    await flush();
    expect(h2.run.mode).toBe('playing');
    expect(h2.run.acceptsInput).toBe(true);
    expect(h2.save.storySeen).toContain('caves:opening');

    h2.run.startRun({ stage: 'caves', islet: 0, team: STARTERS });
    await flush();
    expect(h2.ui.storyCards.length).toBe(1);
    expect(h2.run.mode).toBe('playing');
  });

  it('never shows story in autopilot, tutorial or skip runs unless forceStory', async () => {
    const h = makeRun();
    h.run.startRun({ stage: 'caves', islet: 1, autopilot: true, team: STARTERS });
    await flush(40);
    expect(h.ui.storyCards.length).toBe(0);
    expect(h.run.mode).toBe('playing');

    const h2 = makeRun({ forceStory: true });
    h2.run.startRun({ stage: 'caves', islet: 0, autopilot: true, team: STARTERS });
    await flush(40);
    expect(h2.ui.storyCards.length).toBe(1);
  });

  it('shows the freed story once and holds the summary until it ends and the pause has passed', async () => {
    const h = makeRun({ forceStory: true });
    h.save.storySeen = ['caves:opening'];
    let resolveStory: () => void = () => {};
    h.ui.showStory = (card) => {
      h.ui.storyCards.push(card);
      return new Promise<void>((res) => {
        resolveStory = res;
      });
    };
    h.run.initForRun({ stage: 'caves', islet: 4, team: STARTERS });
    await flush(40);
    expect(h.run.mode).toBe('playing');
    h.run.game!.events.push({ type: 'bossPurified' });
    h.run.update(h.frame, 1 / 60, 0.1);
    await flush();
    expect(h.run.mode).toBe('ending');
    expect(h.ui.storyCards.length).toBe(1);
    expect(h.ui.storyCards[0]).toEqual({
      speaker: 'Cave Warden',
      portrait: './ui/caveWarden.webp',
      lines: CAVES.story.freed,
    });
    expect(h.ui.summaries.length).toBe(0);
    await advance(h, 40, 0.1);
    expect(h.ui.summaries.length).toBe(0);
    resolveStory();
    await flush();
    await advance(h, 1, 0.05);
    expect(h.ui.summaries.length).toBe(1);
    expect(h.ui.summaries[0]!.stage).toBe('caves');
    expect(h.ui.summaries[0]!.won).toBe(true);
    expect(h.save.storySeen).toContain('caves:freed');

    h.run.startRun({ stage: 'caves', islet: 4, team: STARTERS });
    await flush(40);
    h.ui.showStory = (card) => {
      h.ui.storyCards.push(card);
      return Promise.resolve();
    };
    h.run.game!.events.push({ type: 'bossPurified' });
    h.run.update(h.frame, 1 / 60, 0.1);
    await advance(h, 30, 0.1);
    expect(h.ui.storyCards.length).toBe(1);
    expect(h.ui.summaries.length).toBe(2);
  });

  it('shows the echo carving hint once while the hero is near it', async () => {
    const h = makeRun();
    h.save.storySeen = ['caves:opening'];
    h.run.startRun({ stage: 'caves', islet: 0, team: STARTERS });
    await flush();
    const g = h.run.game!;
    const hero = g.activeHero();
    hero.x = CAVES_ECHO.x;
    hero.z = CAVES_ECHO.z;
    h.run.update(h.frame, 1 / 60, 1 / 60);
    await flush();
    const line = CAVES.story.echo!;
    expect(h.ui.hints).toContain(line);
    expect(h.save.storySeen).toContain('caves:echo');
    const count = h.ui.hints.filter((t) => t === line).length;
    await advance(h, 10);
    hero.x = CAVES_ECHO.x;
    hero.z = CAVES_ECHO.z;
    await advance(h, 10);
    expect(h.ui.hints.filter((t) => t === line).length).toBe(count);
  });
});

describe('combos, curios and summary flow', () => {
  it('discovers combos once, shows the banner and passes the book to the pause menu', async () => {
    const h = makeRun();
    h.run.initForRun({ stage: 'meadow', islet: 0, team: STARTERS });
    await flush();
    expect(COMBO_BOOK.length).toBe(10);
    const g = h.run.game!;
    g.events.push({ type: 'combo', id: 'firestorm' });
    h.run.update(h.frame, 1 / 60, 1 / 60);
    await flush();
    expect(h.save.combos).toEqual(['firestorm']);
    const banners = h.ui.banners.filter((b) => b.tone === 'combo');
    expect(banners.length).toBe(1);
    const entry = COMBO_BOOK.find((c) => c.id === 'firestorm')!;
    expect(banners[0]).toEqual({ title: entry.name, subtitle: entry.description, tone: 'combo' });
    g.events.push({ type: 'combo', id: 'firestorm' });
    h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(h.ui.banners.filter((b) => b.tone === 'combo').length).toBe(1);
    for (const c of COMBO_BOOK) {
      if (c.id === 'firestorm') continue;
      g.events.push({ type: 'combo', id: c.id });
      h.run.update(h.frame, 1 / 60, 1 / 60);
    }
    expect(h.save.combos.length).toBe(10);
    expect(h.ui.banners.filter((b) => b.tone === 'combo').length).toBe(10);
    const book = comboBook(h.save.combos);
    expect(book.map((b) => b.id)).toEqual(COMBO_BOOK.map((c) => c.id));
    expect(book.every((b) => b.found)).toBe(true);

    const frame = createInputFrame();
    frame.pausePressed = true;
    h.ui.pauseQueue.push({ action: 'resume', settings: h.save.settings });
    h.run.update(frame, 1 / 60, 1 / 60);
    await flush();
    expect(h.ui.pauseCombos.length).toBe(1);
    expect(h.ui.pauseCombos[0]!.length).toBe(10);
    expect(h.ui.pauseCombos[0]!.every((e) => e.found)).toBe(true);
    expect(h.run.mode).toBe('playing');
  });

  it('uses the curio after holding, offers two boons like an arena, and prefers taming in the HUD', async () => {
    const h = makeRun();
    h.save.storySeen = ['caves:opening'];
    h.run.startRun({ stage: 'caves', islet: 0, team: STARTERS });
    await flush();
    const g = h.run.game!;
    const rule = g.rule as CavesRule;
    rule.onArenaCleared(g, 2);
    expect(rule.curio.kind).toBe('pool');
    g.setIsletGeometry(2);
    const hero = g.activeHero();
    for (const hh of g.heroes) hh.hp = 80;
    hero.x = rule.curio.x + 1;
    hero.z = rule.curio.z;
    hero.prevX = hero.x;
    hero.prevZ = hero.z;
    g.director.state = 'cleared';
    h.run.update(h.frame, 1 / 60, 1 / 60);
    await flush();
    expect(h.ui.lastHud?.curioPrompt?.name).toBe('Glowing Pool');
    expect(h.ui.lastHud?.curioPrompt?.text).toBe(rule.curio.prompt);
    expect(h.ui.lastHud?.objective).toContain('Glowing Pool');

    const tame = g.spawnEnemy('geodig', hero.x + 0.8, hero.z);
    tame.graceT = 0;
    tame.wavering = true;
    tame.state = 'waver';
    tame.waverUsed = true;
    tame.waverT = 8;
    tame.tameProgress = 0.2;
    tame.hp = 10;
    h.run.update(h.frame, 1 / 60, 1 / 60);
    await flush();
    expect(h.ui.lastHud?.tamePrompt).not.toBeNull();
    expect(h.ui.lastHud?.curioPrompt).toBeNull();
    tame.state = 'dead';
    g.enemies.splice(g.enemies.indexOf(tame), 1);

    h.ui.boonPick = (choices) => choices[1]?.id ?? '';
    h.frame.tameHeld = true;
    for (let i = 0; i < 90 && !rule.curio.used; i++) {
      h.run.update(h.frame, 1 / 60, 1 / 60);
      await flush(4);
    }
    h.frame.tameHeld = false;
    await flush(20);
    expect(rule.curio.used).toBe(true);
    expect(h.ui.boonsShown.length).toBe(1);
    expect(h.ui.boonsShown[0]!.length).toBe(2);
    expect(h.save.tamed.length).toBe(0);
    expect(g.boons.has(h.ui.boonsShown[0]![1]!.id)).toBe(true);
    expect(g.heroes.every((hh) => hh.hp <= 65)).toBe(true);
    await flush(8);
    h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(h.run.mode).toBe('playing');
  });

  it('leaves an unused nest curio in place when the bridge opens', async () => {
    const h = makeRun();
    h.save.storySeen = ['caves:opening'];
    h.run.startRun({ stage: 'caves', islet: 0, team: STARTERS });
    await flush();
    const g = h.run.game!;
    const rule = g.rule as CavesRule;
    rule.onArenaCleared(g, 1);
    expect(rule.curio.kind).toBe('nest');
    const curio = rule.curio;
    void h.world.openBridge(1).then(() => {});
    await flush();
    h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(rule.curio.kind).toBe('nest');
    expect(rule.curio.used).toBe(false);
    expect(curio.kind).toBe('nest');
  });

  it('next continues into the caves with the same team', async () => {
    const h = makeRun({ prepare: true, autoPrepare: true });
    h.save.storySeen = ['meadow:freed', 'caves:opening'];
    h.ui.showSummary = (summary) => {
      h.ui.summaries.push(summary);
      return Promise.resolve('next');
    };
    h.run.startRun({ stage: 'meadow', islet: 4, autopilot: true, team: STARTERS });
    await flush(40);
    expect(h.run.mode).toBe('playing');
    h.run.game!.events.push({ type: 'bossPurified' });
    h.run.update(h.frame, 1 / 60, 0.1);
    await flush();
    await advance(h, 30, 0.1);
    await flush(40);
    expect(h.ui.summaries.length).toBe(1);
    expect(h.ui.summaries[0]!.stage).toBe('meadow');
    expect(h.ui.summaries[0]!.nextStage).toBe('caves');
    expect(h.prepares).toEqual(['caves']);
    expect(h.run.stageId).toBe('caves');
    expect(h.world.stage).toBe('caves');
    expect(h.run.team).toEqual(STARTERS);
    expect(h.ui.teamSelectCalls).toBe(0);
    expect(h.run.game?.stageDef.id).toBe('caves');
  });

  it('offers the team screen before next when something was unlocked in the run', async () => {
    const h = makeRun({ prepare: true, autoPrepare: true, forceStory: true });
    h.save.storySeen = ['meadow:opening'];
    h.ui.showSummary = (summary) => {
      h.ui.summaries.push(summary);
      return Promise.resolve('next');
    };
    h.run.startRun({ stage: 'meadow', islet: 4, team: STARTERS });
    await flush(40);
    expect(h.run.mode).toBe('playing');
    h.run.game!.events.push({ type: 'tamed', wild: 'fernhop' as WildId, name: 'Fernhop' });
    h.run.update(h.frame, 1 / 60, 0.1);
    await flush();
    expect(h.run.game!.events.length).toBe(0);
    h.run.game!.events.push({ type: 'bossPurified' });
    h.run.update(h.frame, 1 / 60, 0.1);
    await flush();
    await advance(h, 40, 0.1);
    await flush();
    expect(h.ui.summaries.length).toBe(1);
    expect(h.ui.teamSelectCalls).toBe(1);
    expect(h.ui.teamSelectOptions[0]!.unlocked).toContain('fernhop');
    h.ui.teamSelectResolve?.(['cinderKit', 'cometPup', 'fernhop']);
    await flush(40);
    expect(h.run.stageId).toBe('caves');
    expect(h.run.team).toEqual(['cinderKit', 'cometPup', 'fernhop']);
  });

  it('the bot uses the nest curio always and the pool only when everyone is over 60 HP', () => {
    const makeGame = (islet: number): Game => {
      const world = createStubWorld({ layout: CAVES_ISLETS });
      const vfx = createStubVfx();
      const audio = createStubAudio();
      const stage = createStubStage();
      const game = new Game({ world, vfx, audio, stage }, 900, STARTERS, CAVES);
      game.placeAtIslet(islet);
      game.frame = createInputFrame();
      return game;
    };
    const botFrame = (game: Game): InputFrame => {
      const c = (game.rule as CavesRule).curio;
      const hero = game.activeHero();
      hero.x = c.x;
      hero.z = c.z;
      hero.prevX = hero.x;
      hero.prevZ = hero.z;
      const bot = createBot(900, true);
      const frame = createInputFrame();
      botThink(game, bot, frame, 1 / 60);
      return frame;
    };

    const nestGame = makeGame(1);
    (nestGame.rule as CavesRule).onArenaCleared(nestGame, 1);
    expect((nestGame.rule as CavesRule).curio.kind).toBe('nest');
    expect(botFrame(nestGame).tameHeld).toBe(true);

    const highGame = makeGame(2);
    (highGame.rule as CavesRule).onArenaCleared(highGame, 2);
    for (const h of highGame.heroes) h.hp = 80;
    expect((highGame.rule as CavesRule).curio.kind).toBe('pool');
    expect(botFrame(highGame).tameHeld).toBe(true);

    const lowGame = makeGame(2);
    (lowGame.rule as CavesRule).onArenaCleared(lowGame, 2);
    for (const h of lowGame.heroes) h.hp = 80;
    lowGame.heroes[2]!.hp = 30;
    expect(botFrame(lowGame).tameHeld).toBe(false);
  });

  it('Play again stays in the caves stage and keeps the team', async () => {
    const h = makeRun({ prepare: true, autoPrepare: true });
    h.save.storySeen = ['caves:opening', 'caves:freed'];
    h.ui.showSummary = (summary) => {
      h.ui.summaries.push(summary);
      return Promise.resolve('retry');
    };
    h.run.startRun({ stage: 'caves', islet: 4, autopilot: true, team: STARTERS });
    await flush(40);
    expect(h.run.stageId).toBe('caves');
    h.run.game!.events.push({ type: 'bossPurified' });
    h.run.update(h.frame, 1 / 60, 0.1);
    await flush();
    await advance(h, 30, 0.1);
    await flush(40);
    expect(h.ui.summaries.length).toBe(1);
    expect(h.prepares).toEqual(['caves']);
    expect(h.run.stageId).toBe('caves');
    expect(h.run.game?.stageDef.id).toBe('caves');
    expect(h.run.team).toEqual(STARTERS);
    expect(h.run.mode).toBe('playing');
  });
});
