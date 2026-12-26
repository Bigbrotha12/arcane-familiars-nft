import { describe, expect, it, vi } from 'vitest';
import { RunFlow } from '../run.ts';
import type { RunDeps } from '../run.ts';
import { Game } from '../sim.ts';
import { botThink, createBot } from '../bot.ts';
import { createInputFrame } from '../entities.ts';
import type { InputFrame } from '../entities.ts';
import type { Boon, PlayableId, StageId, WildId } from '../../core/contracts.ts';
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

function makeRun(
  opts: {
    prepare?: boolean;
    forceStory?: boolean;
    autoPrepare?: boolean;
    delayScale?: number;
    prepareTimeoutMs?: number;
  } = {}
): Harness & {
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
    delayScale: opts.delayScale ?? 0,
    prepareTimeoutMs: opts.prepareTimeoutMs,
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

  it('leaving a stage keeps the run on screen until it is covered and lifts the cover on a finished title', async () => {
    const h = makeRun({ prepare: true });
    h.save.stages.meadow = { cleared: true, bestSeconds: 120 };
    h.ui.mapResult = 'caves';
    h.run.init();
    h.run.startRun({ stage: 'caves' });
    await flush();
    h.resolvePrepare();
    await flush(40);
    expect(h.run.game?.stageDef.id).toBe('caves');
    const seen: string[] = [];
    const titles = h.ui.titleCalls;
    vi.spyOn(h.ui, 'fade').mockImplementation(async (covered: boolean) => {
      seen.push(`${covered ? 'cover' : 'lift'} ${h.run.mode} game:${!!h.run.game} titles:${h.ui.titleCalls - titles}`);
    });
    h.run.enterTitle();
    const time = h.run.game?.time;
    h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(h.run.game?.time).toBe(time);
    await flush();
    h.resolvePrepare();
    await flush(40);
    expect(seen).toEqual(['cover transition game:true titles:0', 'lift title game:false titles:1']);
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
    expect(h.ui.hints).toContain('Could not load the next place. Check your connection and try again.');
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
    const line = `Carved in the wall: "${CAVES.story.echo!}"`;
    await advance(h, 2);
    expect(h.ui.hints).not.toContain(line);
    hero.x = CAVES_ECHO.x + 2.2;
    hero.z = CAVES_ECHO.z;
    await advance(h, 2);
    expect(h.ui.hints).not.toContain(line);
    hero.x = CAVES_ECHO.x;
    hero.z = CAVES_ECHO.z;
    h.run.update(h.frame, 1 / 60, 1 / 60);
    await flush();
    expect(h.ui.hints).toContain(line);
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
    h.run.game!.addAssist('fernhop');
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

describe('package 15 review fixes', () => {
  const lastHint = (h: Harness): string | null => {
    for (let i = h.ui.hints.length - 1; i >= 0; i--) {
      const v = h.ui.hints[i];
      if (typeof v === 'string') return v;
    }
    return null;
  };

  it('queues the pool power-up behind the arena clear power-up and blocks input under both', async () => {
    const h = makeRun({ delayScale: 0.02 });
    h.save.storySeen = ['caves:opening'];
    h.run.startRun({ stage: 'caves', islet: 2, team: STARTERS });
    await flush(30);
    expect(h.run.mode).toBe('playing');
    const g = h.run.game!;
    g.god = true;
    h.run.autopilot = false;
    let guard = 0;
    while (g.director.state !== 'cleared' && guard++ < 4000) {
      if (g.enemies.length > 0) g.killAll();
      g.stepFixed(1 / 60);
    }
    expect(g.director.state).toBe('cleared');
    h.run.update(h.frame, 1 / 60, 1 / 60);
    await flush();
    const rule = g.rule as CavesRule;
    expect(rule.curio.kind).toBe('pool');
    expect((h.run as unknown as { arenaBoonBusy: boolean }).arenaBoonBusy).toBe(true);

    const open: { choices: Boon[]; resolve: (id: string) => void }[] = [];
    h.ui.chooseBoon = (choices) => {
      h.ui.boonsShown.push(choices);
      return new Promise<string>((resolve) => open.push({ choices, resolve }));
    };
    for (const hh of g.heroes) hh.hp = 80;
    const hero = g.activeHero();
    hero.x = rule.curio.x;
    hero.z = rule.curio.z;
    hero.prevX = hero.x;
    hero.prevZ = hero.z;
    h.frame.tameHeld = true;
    for (let i = 0; i < 80; i++) {
      h.run.update(h.frame, 1 / 60, 1 / 60);
      await flush(2);
    }
    h.frame.tameHeld = false;
    expect(rule.curio.used).toBe(true);
    expect(open.length).toBe(0);

    await new Promise((r) => setTimeout(r, 80));
    await flush(20);
    expect(open.length).toBe(1);
    expect(open[0]!.choices.length).toBe(3);
    expect(h.run.mode).toBe('transition');
    expect(h.run.acceptsInput).toBe(false);
    for (let i = 0; i < 20; i++) {
      h.run.update(h.frame, 1 / 60, 1 / 60);
      await flush(2);
    }
    expect(open.length).toBe(1);
    expect(h.run.acceptsInput).toBe(false);

    const arenaPick = open[0]!.choices[0]!.id;
    open[0]!.resolve(arenaPick);
    await flush(30);
    h.run.update(h.frame, 1 / 60, 1 / 60);
    await flush(10);
    expect(open.length).toBe(2);
    expect(open[1]!.choices.length).toBe(2);
    expect(h.run.boonOpen).toBe(true);
    expect(h.run.acceptsInput).toBe(false);
    open[1]!.resolve(open[1]!.choices[0]!.id);
    await flush(30);
    for (let i = 0; i < 5; i++) {
      h.run.update(h.frame, 1 / 60, 1 / 60);
      await flush(2);
    }
    expect(h.run.mode).toBe('playing');
    expect(h.run.boonOpen).toBe(false);
    expect(h.run.acceptsInput).toBe(true);
    expect(g.boons.has(arenaPick)).toBe(true);
    expect(g.boons.size).toBe(2);
  });

  it('records the best time and saves when the guardian is freed, before the freed story ends', async () => {
    const h = makeRun({ forceStory: true });
    h.save.storySeen = ['caves:opening'];
    h.run.startRun({ stage: 'caves', islet: 4, team: STARTERS });
    await flush(30);
    expect(h.run.mode).toBe('playing');
    const g = h.run.game!;
    g.god = true;
    let resolveStory: () => void = () => {};
    h.ui.showStory = (card) => {
      h.ui.storyCards.push(card);
      return new Promise<void>((res) => {
        resolveStory = res;
      });
    };
    for (let i = 0; i < 20; i++) h.run.update(h.frame, 1 / 60, 0.1);
    g.events.push({ type: 'bossPurified' });
    g.mode = 'victory';
    h.run.update(h.frame, 1 / 60, 0.1);
    expect(h.run.mode).toBe('ending');
    expect(h.ui.storyCards.length).toBe(1);
    const best = h.save.stages.caves?.bestSeconds;
    expect(h.save.stages.caves?.cleared).toBe(true);
    expect(best).toBe(Math.round(h.run.runRealTime));
    expect(h.ui.summaries.length).toBe(0);
    await advance(h, 30, 0.1);
    expect(h.ui.summaries.length).toBe(0);
    resolveStory();
    await flush();
    await advance(h, 5, 0.1);
    expect(h.ui.summaries.length).toBe(1);
    expect(h.save.stages.caves?.bestSeconds).toBe(best);
  });

  it('gives up on a stage that takes more than its preparation limit', async () => {
    const h = makeRun({ prepare: true, prepareTimeoutMs: 25 });
    h.save.stages.meadow = { cleared: true, bestSeconds: 120 };
    h.ui.mapResult = 'caves';
    h.run.init();
    const titles = h.ui.titleCalls;
    h.ui.titleResolve?.('play');
    await flush();
    expect(h.prepares).toEqual(['caves']);
    await new Promise((r) => setTimeout(r, 60));
    await flush(40);
    expect(h.run.mode).toBe('title');
    expect(h.run.game).toBeNull();
    expect(h.ui.titleCalls).toBe(titles + 1);
    expect(h.ui.hints).toContain('Could not load the next place. Check your connection and try again.');
  });

  it('does not wait for stage music before starting', async () => {
    const h = makeRun({ prepare: true, autoPrepare: true });
    h.audio.setMusicSet = () => new Promise<void>(() => {});
    h.run.startRun({ stage: 'caves', islet: 1, team: STARTERS });
    await flush(40);
    expect(h.run.mode).toBe('playing');
    expect(h.run.stageId).toBe('caves');
    expect(h.run.game).not.toBeNull();
  });

  it('teaches the first cave arena with three hints, each until done and read or 12 s', async () => {
    const h = makeRun();
    h.save.storySeen = ['caves:opening'];
    h.run.startRun({ stage: 'caves', islet: 1, team: STARTERS });
    await flush(30);
    const g = h.run.game!;
    g.god = true;
    const rule = g.rule as CavesRule;
    const read = (): void => {
      for (let k = 0; k < 215; k++) h.run.update(h.frame, 1 / 60, 1 / 60);
    };
    h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(lastHint(h)).toBe('Touch a grey crystal to wake it');
    rule.hints.touched = true;
    h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(lastHint(h)).toBe('Touch a grey crystal to wake it');
    read();
    expect(lastHint(h)).toBe('Reactions near a lit crystal echo');
    rule.hints.echoed = true;
    read();
    expect(lastHint(h)).toBe('Light all four at once');
    rule.hints.resonated = true;
    read();
    expect(h.ui.hints.at(-1)).toBeNull();

    const h2 = makeRun();
    h2.save.storySeen = ['caves:opening'];
    h2.run.startRun({ stage: 'caves', islet: 1, team: STARTERS });
    await flush(30);
    const g2 = h2.run.game!;
    g2.god = true;
    for (let i = 0; i < 730; i++) h2.run.update(h2.frame, 1 / 60, 1 / 60);
    expect(lastHint(h2)).toBe('Reactions near a lit crystal echo');
    for (let i = 0; i < 730; i++) h2.run.update(h2.frame, 1 / 60, 1 / 60);
    expect(lastHint(h2)).toBe('Light all four at once');
    for (let i = 0; i < 730; i++) h2.run.update(h2.frame, 1 / 60, 1 / 60);
    expect(h2.ui.hints.at(-1)).toBeNull();
  });

  it('keeps the caves start bridge shut until the start crystal wakes and the bot manages it', async () => {
    const h = makeRun();
    h.save.storySeen = ['caves:opening'];
    h.run.startRun({ stage: 'caves', islet: 0, team: STARTERS });
    await flush(30);
    expect(h.run.mode).toBe('playing');
    const g = h.run.game!;
    expect(h.world.bridgeOpen[0]).toBe(false);
    expect(h.world.openCount).toBe(0);
    h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(h.ui.lastHud?.objective).toBe('Wake the crystal');
    const c = (g.rule as CavesRule).crystals.find((x) => x.islet === 0)!;
    g.damageCrystalsAt(c.x, c.z, 0.1, 1);
    h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(h.world.bridgeOpen[0]).toBe(true);
    expect(h.ui.lastHud?.objective).not.toBe('Wake the crystal');

    const h2 = makeRun();
    h2.save.storySeen = ['caves:opening'];
    h2.run.startRun({ stage: 'caves', islet: 0, autopilot: true, team: STARTERS });
    await flush(30);
    expect(h2.world.bridgeOpen[0]).toBe(false);
    for (let i = 0; i < 60 * 10 && !h2.world.bridgeOpen[0]; i++) {
      h2.run.update(h2.frame, 1 / 60, 1 / 60);
      if (i % 10 === 0) await flush(2);
    }
    expect(h2.world.bridgeOpen[0]).toBe(true);
  });

  it('reports cave crystal progress on the HUD in arenas and the boss fight only', async () => {
    const h = makeRun();
    h.save.storySeen = ['caves:opening'];
    h.run.startRun({ stage: 'caves', islet: 1, team: STARTERS });
    await flush(30);
    const g = h.run.game!;
    g.god = true;
    h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(h.ui.lastHud?.crystals).toEqual({ lit: 0, total: 4, charge: 1, rang: 0 });
    const c = (g.rule as CavesRule).crystals.find((x) => x.islet === 1)!;
    g.damageCrystalsAt(c.x, c.z, 0.1, 1);
    h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(h.ui.lastHud?.crystals).toEqual({ lit: 1, total: 4, charge: 1, rang: 0 });

    h.run.startRun({ stage: 'caves', islet: 4, team: STARTERS });
    await flush(40);
    expect(h.run.mode).toBe('playing');
    h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(h.ui.lastHud?.crystals).toEqual({ lit: 0, total: 4, charge: 1, rang: 0 });

    h.run.startRun({ stage: 'meadow', islet: 1, team: STARTERS });
    await flush(40);
    h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(h.ui.lastHud?.crystals).toBeNull();
  });

  it('Back from the team select after the stage map returns to the stage map', async () => {
    const h = makeRun({ prepare: true });
    h.save.tutorialDone = true;
    h.save.stages.meadow = { cleared: true, bestSeconds: 200 };
    h.save.tamed = ['geodig'];
    h.ui.mapResult = 'caves';
    h.run.init();
    h.ui.titleResolve?.('play');
    await flush();
    expect(h.ui.mapCalls.length).toBe(1);
    expect(h.ui.teamSelectCalls).toBe(1);
    h.ui.teamSelectResolve?.(null);
    await flush();
    expect(h.ui.mapCalls.length).toBe(2);
    expect(h.ui.teamSelectCalls).toBe(2);
    expect(h.run.mode).toBe('title');
    expect(h.prepares.length).toBe(0);
    h.ui.mapResult = null;
    h.ui.teamSelectResolve?.(null);
    await flush();
    expect(h.ui.mapCalls.length).toBe(3);
    expect(h.ui.titleCalls).toBe(2);
    expect(h.run.mode).toBe('title');
  });

  it('freezes story time and simulation time while the tab is hidden', async () => {
    const h = makeRun();
    h.save.storySeen = [];
    let resolveStory: () => void = () => {};
    h.ui.showStory = (card) => {
      h.ui.storyCards.push(card);
      return new Promise<void>((res) => {
        resolveStory = res;
      });
    };
    h.run.startRun({ stage: 'caves', islet: 0, team: STARTERS });
    await flush();
    expect(h.run.mode).toBe('story');
    vi.stubGlobal('document', { hidden: true });
    const storyTime = (): number => (h.run as unknown as { storyTime: number }).storyTime;
    const storyBefore = storyTime();
    for (let i = 0; i < 20; i++) h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(storyTime()).toBe(storyBefore);
    vi.stubGlobal('document', { hidden: false });
    h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(storyTime()).toBeGreaterThan(storyBefore);
    resolveStory();
    await flush(20);

    h.save.storySeen = ['caves:opening'];
    h.run.startRun({ stage: 'caves', islet: 1, team: STARTERS });
    await flush(30);
    const g = h.run.game!;
    const tBefore = g.time;
    const realBefore = h.run.runRealTime;
    vi.stubGlobal('document', { hidden: true });
    for (let i = 0; i < 20; i++) h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(g.time).toBe(tBefore);
    expect(h.run.runRealTime).toBe(realBefore);
    vi.stubGlobal('document', { hidden: false });
    h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(g.time).toBeGreaterThan(tBefore);
    expect(h.run.runRealTime).toBeGreaterThan(realBefore);
    vi.unstubAllGlobals();
  });
});
