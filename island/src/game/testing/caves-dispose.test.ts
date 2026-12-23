import { describe, expect, it } from 'vitest';
import { Game } from '../sim.ts';
import { RunFlow } from '../run.ts';
import { CAVES } from '../stages/caves.ts';
import { CAVES_ISLETS } from '../../world/caves/layout.ts';
import { HERO_ORDER } from '../tuning.ts';
import { createInputFrame } from '../entities.ts';
import type { BossState } from '../entities.ts';
import type { CavesRule } from '../caves/rule.ts';
import { castSonar, castTidalShell, plantGeode } from '../caves/kits.ts';
import { registerCaveFamiliars } from '../caves/enemies.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

registerCaveFamiliars();

function makeCaves(seed = 101, islet = 1) {
  const world = createStubWorld({ layout: CAVES_ISLETS });
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const game = new Game({ world, vfx, audio, stage }, seed, HERO_ORDER, CAVES);
  game.placeAtIslet(islet);
  const frame = createInputFrame();
  game.frame = frame;
  return { game, world, vfx, audio, stage, frame };
}

function forceBossSpikes(game: Game): BossState {
  game.god = true;
  const b = game.boss as BossState;
  for (let i = 0; i < 120; i++) game.stepFixed(1 / 60);
  b.state = 'idle';
  b.graceT = 0;
  b.invulnT = 0;
  b.attackCd = 0;
  for (let i = 0; i < 60 * 40; i++) {
    if ((b.state as string) === 'telegraph' && b.attackKind === 'spikes') return b;
    if (b.state !== 'idle' && b.state !== 'telegraph') {
      b.state = 'idle';
      b.attackCd = 0;
    }
    b.hp = b.maxHp;
    game.stepFixed(1 / 60);
  }
  throw new Error('spikes attack never started');
}

describe('telegraph views are cleaned up on dispose', () => {
  it('stage rule stalactites', () => {
    const h = makeCaves();
    (h.game.rule as CavesRule).onHeavySlam(h.game, 0, 0, false);
    expect(h.vfx.stats.activeTelegraphs).toBe(1);
    h.game.dispose();
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
  });

  it('boss spike lines', () => {
    const h = makeCaves(77, 4);
    h.game.prepareIsletCombat(4);
    h.game.director.startBoss(h.game);
    forceBossSpikes(h.game);
    expect(h.vfx.stats.activeTelegraphs).toBeGreaterThanOrEqual(5);
    h.game.dispose();
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
  });

  it('ally Geodig circle', () => {
    const h = makeCaves();
    const hero = h.game.activeHero();
    const foe = h.game.spawnEnemy('fernhop', hero.x + 2, hero.z);
    foe.graceT = 0;
    foe.state = 'stunned';
    foe.stunT = 99;
    foe.hp = 500;
    h.game.addAssist('geodig');
    h.game.assists[0]!.attackCd = 0;
    for (let i = 0; i < 60 && h.vfx.stats.activeTelegraphs === 0; i++) h.game.stepFixed(1 / 60);
    expect(h.vfx.stats.activeTelegraphs).toBeGreaterThan(0);
    h.game.dispose();
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
  });

  it('kit views', () => {
    const h = makeCaves();
    const hero = h.game.activeHero();
    castTidalShell(h.game, hero);
    castSonar(h.game, hero);
    plantGeode(h.game, hero, hero.x + 2, hero.z);
    expect(h.vfx.stats.activeTelegraphs).toBeGreaterThanOrEqual(3);
    h.game.dispose();
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
  });
});

describe('leaving a run clears warning views', () => {
  async function makeFlow() {
    const world = createStubWorld({ layout: CAVES_ISLETS });
    const vfx = createStubVfx();
    const audio = createStubAudio();
    const stage = createStubStage();
    const ui = createStubUi();
    const save = createFreshSave();
    save.storySeen = ['caves:opening'];
    const run = new RunFlow({ stage, world, vfx, audio, ui, save, seed: 5151, delayScale: 0 });
    run.initForRun({ stage: 'caves', islet: 1, team: [...HERO_ORDER] });
    for (let i = 0; i < 30; i++) await Promise.resolve();
    const frame = createInputFrame();
    const game = run.game!;
    game.god = true;
    const hero = game.activeHero();
    (game.rule as CavesRule).onHeavySlam(game, hero.x + 1, hero.z, false);
    castSonar(game, hero);
    expect(vfx.stats.activeTelegraphs).toBeGreaterThanOrEqual(2);
    return { run, vfx, game, frame };
  }

  it('restart', async () => {
    const h = await makeFlow();
    h.run.startRun({ stage: 'caves', islet: 1, team: [...HERO_ORDER] });
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    h.run.dispose();
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
  });

  it('defeat', async () => {
    const h = await makeFlow();
    h.game.events.push({ type: 'defeat' });
    h.run.update(h.frame, 1 / 60, 1 / 60);
    expect(h.run.mode).toBe('ending');
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    h.run.dispose();
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
  });

  it('title', async () => {
    const h = await makeFlow();
    h.run.enterTitle();
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    h.run.dispose();
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
  });
});
