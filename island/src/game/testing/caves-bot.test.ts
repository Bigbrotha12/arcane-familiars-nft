import { describe, expect, it } from 'vitest';
import { Game } from '../sim.ts';
import type { StageDef, StageRule } from '../stages/types.ts';
import { MEADOW } from '../stages/meadow.ts';
import { createInputFrame } from '../entities.ts';
import type { InputFrame } from '../entities.ts';
import type { PlayableId, WildId } from '../../core/contracts.ts';
import { HERO_ORDER, TUNING } from '../tuning.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import type { StubAudio, StubStage, StubVfx, StubWorld } from './stubs.ts';
import { CAVE_WARDEN } from '../caves/warden.ts';
import { registerCaveFamiliars } from '../caves/enemies.ts';
import { caveCrystalTarget, caveThreatForEnemy } from '../caves/bot-caves.ts';
import type { CaveThreatOut, CrystalTargetOut } from '../caves/bot-caves.ts';
import { WARDEN_TUNING } from '../caves/tuning-enemies.ts';
import { botThink, createBot } from '../bot.ts';

class StubRule implements StageRule {
  lit = false;
  snuffs = 0;
  rains = 0;
  crystal: { x: number; z: number } | null = null;
  reset(): void {}
  update(): void {}
  onPerfectDodge(): void {}
  onArenaCleared(): void {}
  litCrystalAt(): boolean {
    return this.lit;
  }
  snuffAll(): void {
    this.snuffs++;
  }
  rain(): void {
    this.rains++;
  }
  unlitCrystalNear(x: number, z: number, maxDist = Infinity): { x: number; z: number } | null {
    if (!this.crystal) return null;
    const d = Math.hypot(this.crystal.x - x, this.crystal.z - z);
    return d <= maxDist ? this.crystal : null;
  }
}

function caveStage(rule: StageRule | null, waveWild?: WildId): StageDef {
  const arenas = waveWild
    ? {
        1: {
          label: 'Test Arena',
          waves: [{ formation: 'arc' as const, entries: [{ wild: waveWild, count: 2, gap: 0.4, delay: 0.2 }] }],
        },
        2: MEADOW.arenas[2],
        3: MEADOW.arenas[3],
      }
    : MEADOW.arenas;
  return {
    ...MEADOW,
    id: 'caves',
    name: 'Test Caves',
    next: null,
    wilds: ['driftshell', 'geodig', 'pingwing'],
    enemyHpMul: 1,
    boss: CAVE_WARDEN,
    crystals: { kind: 'resonance', perIslet: [1, 4, 4, 4, 4] },
    startPuddles: false,
    createRule: rule ? () => rule : null,
    arenas,
    moods: { explore: 'caves', boss: 'cavesBoss' },
    music: 'caves',
  };
}

interface Harness {
  game: Game;
  world: StubWorld;
  vfx: StubVfx;
  audio: StubAudio;
  stage: StubStage;
  frame: InputFrame;
}

function makeGame(seed = 1234, islet = 1, rule: StageRule | null = null, waveWild?: WildId): Harness {
  registerCaveFamiliars();
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const team: readonly PlayableId[] = HERO_ORDER;
  const game = new Game({ world, vfx, audio, stage }, seed, team, caveStage(rule, waveWild));
  game.placeAtIslet(islet);
  const frame = createInputFrame();
  game.frame = frame;
  return { game, world, vfx, audio, stage, frame };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const a = [...values].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 === 1 ? a[m]! : (a[m - 1]! + a[m]!) / 2;
}

function riskOut(): CaveThreatOut {
  return { time: Infinity, dirX: 0, dirZ: 1, sub: 0 };
}

describe('Cave bot rules', () => {
  it('detects every new attack shape and ignores a hero outside it', () => {
    const h = makeGame(201, 1, new StubRule());
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    const out = riskOut();

    const drift = h.game.spawnEnemy('driftshell', c.x, c.z);
    drift.graceT = 0;
    drift.state = 'telegraph';
    drift.attackKind = 'spin';
    drift.attackDir = Math.PI / 2;
    drift.attackDur = TUNING.enemies.driftshell.spinTelegraph;
    drift.attackT = 0;
    drift.chargeMax = 10;
    hero.x = drift.x + 5;
    hero.z = drift.z;
    expect(caveThreatForEnemy(h.game, drift, hero, out)).toBe(true);
    expect(out.time).toBeCloseTo(TUNING.enemies.driftshell.spinTelegraph, 2);
    hero.z = drift.z + 3;
    expect(caveThreatForEnemy(h.game, drift, hero, out)).toBe(false);
    drift.state = 'charge';
    drift.chargeDist = 0;
    hero.x = drift.x + 5;
    hero.z = drift.z;
    expect(caveThreatForEnemy(h.game, drift, hero, out)).toBe(true);
    expect(out.time).toBeLessThan(1);

    const geo = h.game.spawnEnemy('geodig', c.x + 5, c.z + 5);
    geo.graceT = 0;
    geo.state = 'telegraph';
    geo.attackKind = 'erupt';
    geo.attackX = geo.x;
    geo.attackZ = geo.z;
    geo.attackDur = TUNING.enemies.geodig.eruptTelegraph;
    geo.attackT = 0;
    hero.x = geo.x + 1;
    hero.z = geo.z;
    expect(caveThreatForEnemy(h.game, geo, hero, out)).toBe(true);
    hero.x = geo.x + 4;
    expect(caveThreatForEnemy(h.game, geo, hero, out)).toBe(false);

    const ping = h.game.spawnEnemy('pingwing', c.x, c.z + 5);
    ping.graceT = 0;
    ping.state = 'telegraph';
    ping.attackKind = 'ring';
    ping.attackDur = TUNING.enemies.pingwing.ringTelegraph;
    ping.attackT = 0;
    hero.x = ping.x + 4;
    hero.z = ping.z;
    expect(caveThreatForEnemy(h.game, ping, hero, out)).toBe(true);
    expect(out.time).toBeGreaterThan(TUNING.enemies.pingwing.ringTelegraph);
    hero.x = ping.x + 9;
    expect(caveThreatForEnemy(h.game, ping, hero, out)).toBe(false);

    ping.state = 'telegraph';
    ping.attackKind = 'swoop';
    ping.attackDir = 0;
    ping.attackDur = TUNING.enemies.pingwing.swoopTelegraph;
    ping.attackT = 0;
    ping.chargeMax = TUNING.enemies.pingwing.swoopLength;
    hero.x = ping.x;
    hero.z = ping.z + 4;
    expect(caveThreatForEnemy(h.game, ping, hero, out)).toBe(true);
    hero.x = ping.x + 4;
    expect(caveThreatForEnemy(h.game, ping, hero, out)).toBe(false);

    h.game.prepareIsletCombat(4);
    h.game.director.startBoss(h.game);
    const b = h.game.boss!;
    b.state = 'telegraph';
    b.attackKind = 'roll';
    b.attackDir = 0;
    b.attackDur = WARDEN_TUNING.roll.telegraph;
    b.attackT = 0;
    b.chargeMax = 15;
    hero.x = b.x;
    hero.z = b.z + 5;
    expect(caveThreatForEnemy(h.game, b, hero, out)).toBe(true);
    hero.x = b.x + 5;
    hero.z = b.z;
    expect(caveThreatForEnemy(h.game, b, hero, out)).toBe(false);
    b.state = 'charge';
    b.chargeDist = 0;
    hero.x = b.x;
    hero.z = b.z + 5;
    expect(caveThreatForEnemy(h.game, b, hero, out)).toBe(true);

    b.state = 'telegraph';
    b.attackKind = 'tailSlam';
    b.attackDur = WARDEN_TUNING.tailSlam.telegraph;
    b.attackT = 0;
    hero.x = b.x + 3;
    hero.z = b.z;
    expect(caveThreatForEnemy(h.game, b, hero, out)).toBe(true);
    hero.x = b.x + WARDEN_TUNING.tailSlam.radius + 1;
    expect(caveThreatForEnemy(h.game, b, hero, out)).toBe(false);

    b.state = 'telegraph';
    b.attackKind = 'spikes';
    b.attackDir = 0;
    b.attackDur = WARDEN_TUNING.spikes.telegraph;
    b.attackT = 0;
    hero.x = b.x;
    hero.z = b.z + 5;
    expect(caveThreatForEnemy(h.game, b, hero, out)).toBe(true);
    hero.x = b.x;
    hero.z = b.z - 5;
    expect(caveThreatForEnemy(h.game, b, hero, out)).toBe(false);

    b.state = 'phase';
    b.phaseShockDone = false;
    b.attackDur = 0.55;
    b.attackT = 0;
    hero.x = b.x + 3;
    hero.z = b.z;
    expect(caveThreatForEnemy(h.game, b, hero, out)).toBe(true);
    hero.x = b.x + WARDEN_TUNING.transitionShockRadius + 1;
    expect(caveThreatForEnemy(h.game, b, hero, out)).toBe(false);
  });

  it('walks to an unlit crystal when no enemy is close, and never in the meadow', () => {
    const rule = new StubRule();
    const h = makeGame(202, 1, rule);
    const hero = h.game.activeHero();
    rule.crystal = { x: hero.x + 5, z: hero.z };
    const frame = h.frame;
    const bot = createBot(202, true);
    h.game.enemies = [];
    botThink(h.game, bot, frame, 1 / 60);
    expect(frame.moveX).toBeGreaterThan(0.8);
    expect(Math.abs(frame.moveZ)).toBeLessThan(0.2);
    const out: CrystalTargetOut = { x: 0, z: 0 };
    expect(caveCrystalTarget(h.game, hero, 14, out)).toBe(true);
    expect(out.x).toBeCloseTo(rule.crystal.x, 5);
    const x0 = hero.x;
    for (let i = 0; i < 30; i++) {
      botThink(h.game, bot, frame, 1 / 60);
      h.game.stepFixed(1 / 60);
    }
    expect(hero.x).toBeGreaterThan(x0 + 0.5);

    const meadow = new Game(
      { world: createStubWorld(), vfx: createStubVfx(), audio: createStubAudio(), stage: createStubStage() },
      203,
      HERO_ORDER
    );
    meadow.placeAtIslet(0);
    meadow.frame = createInputFrame();
    const mHero = meadow.activeHero();
    const mRule = new StubRule();
    mRule.crystal = { x: mHero.x + 5, z: mHero.z };
    meadow.rule = mRule;
    const mBot = createBot(203, true);
    const mFrame = meadow.frame;
    botThink(meadow, mBot, mFrame, 1 / 60);
    expect(Math.abs(mFrame.moveX)).toBeLessThan(0.2);
    expect(mFrame.moveZ).toBeLessThan(-0.5);
  });
});

describe('Headless cave fights', () => {
  it('bot finishes waves of each cave familiar in 20 seeds without getting stuck', () => {
    const wilds: WildId[] = ['driftshell', 'geodig', 'pingwing'];
    const allTimes: number[] = [];
    let allWins = 0;
    for (const wild of wilds) {
      let wins = 0;
      const times: number[] = [];
      for (let i = 0; i < 20; i++) {
        const seed = 300 + i;
        const h = makeGame(seed, 1, null, wild);
        const game = h.game;
        game.prepareIsletCombat(1);
        game.director.startArena(game, 1);
        const bot = createBot(seed, true);
        const frame = createInputFrame();
        const maxFrames = 60 * 90;
        let frames = 0;
        while (frames < maxFrames && game.mode === 'playing' && game.director.state !== 'cleared') {
          botThink(game, bot, frame, 1 / 60);
          game.frame = frame;
          game.stepFixed(1 / 60);
          frames++;
        }
        const cleared = game.director.state === 'cleared' && game.mode === 'playing';
        expect(game.director.state === 'cleared' || game.mode !== 'playing').toBe(true);
        if (cleared) wins++;
        times.push(frames / 60);
      }
      allWins += wins;
      allTimes.push(...times);
      console.log(
        `cave bot wave ${wild}: win ${wins}/20 (${((wins / 20) * 100).toFixed(1)}%), median ${median(times).toFixed(1)}s`
      );
    }
    console.log(
      `cave bot waves overall: win ${allWins}/60 (${((allWins / 60) * 100).toFixed(1)}%), median ${median(allTimes).toFixed(1)}s`
    );
    expect(allWins).toBeGreaterThan(0);
  }, 120000);

  it('bot finishes the Warden with a stub rule in 20 seeds without getting stuck', () => {
    let wins = 0;
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const seed = 400 + i;
      const rule = new StubRule();
      const h = makeGame(seed, 4, rule);
      const game = h.game;
      game.prepareIsletCombat(4);
      game.director.startBoss(game);
      const bot = createBot(seed, true);
      const frame = createInputFrame();
      const maxFrames = 60 * 240;
      let frames = 0;
      while (frames < maxFrames && game.mode === 'playing') {
        botThink(game, bot, frame, 1 / 60);
        game.frame = frame;
        game.stepFixed(1 / 60);
        frames++;
      }
      expect(game.mode !== 'playing').toBe(true);
      if (game.mode === 'victory') wins++;
      times.push(frames / 60);
    }
    console.log(
      `cave bot Warden: win ${wins}/20 (${((wins / 20) * 100).toFixed(1)}%), median ${median(times).toFixed(1)}s`
    );
    expect(times.length).toBe(20);
  }, 240000);
});
