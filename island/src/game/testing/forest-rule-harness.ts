import type { PlayableId, WildId } from '../../core/contracts.ts';
import { FOREST_ISLETS, FOREST_LANDMARK_COLLIDERS, FOREST_ROCKS, insideIslet } from '../../world/forest/layout.ts';
import type { EnemyState } from '../entities.ts';
import { createInputFrame } from '../entities.ts';
import type { ForestRule } from '../forest/rule.ts';
import type { Shade } from '../forest/shared.ts';
import { Game } from '../sim.ts';
import { stageById } from '../stages/index.ts';
import { FIXED_DT, HERO_ORDER } from '../tuning.ts';
import type { TestHarness } from './helpers.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import { plainStats } from './helpers.ts';

export interface ForestHarness extends TestHarness {
  rule: ForestRule;
}

export const SOLIDS = [...FOREST_ROCKS, ...FOREST_LANDMARK_COLLIDERS];

/** The forest rule on the forest's own ground: its outlines, rocks and landmarks. */
export function makeForest(islet = 1, team: readonly PlayableId[] = HERO_ORDER, seed = 7): ForestHarness {
  const world = createStubWorld({ layout: FOREST_ISLETS });
  const flat = world.isWalkable.bind(world);
  world.isWalkable = (x, z) => {
    if (SOLIDS.some((s) => Math.hypot(x - s.x, z - s.z) < s.r)) return false;
    return FOREST_ISLETS.some((_, i) => insideIslet(i, x, z, 0.04)) || flat(x, z);
  };
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const game = new Game({ world, vfx, audio, stage }, seed, team, {
    ...stageById('forest'),
    layout: [FOREST_ISLETS[0]!, FOREST_ISLETS[1]!, FOREST_ISLETS[2]!, FOREST_ISLETS[3]!, FOREST_ISLETS[4]!],
  });
  plainStats(game);
  game.placeAtIslet(islet);
  if (islet >= 1) {
    game.prepareIsletCombat(islet);
    game.director.islet = islet;
    game.director.state = 'combat';
    // A wave that never ends by itself.
    game.director.allSpawned = false;
    game.director.queue = [{ wild: 'fernhop', elite: false, t: Infinity, x: 0, z: 0, spawned: false }];
  }
  const frame = createInputFrame();
  frame.autoAim = true;
  game.frame = frame;
  const h: ForestHarness = { game, world, vfx, audio, stage, frame, rule: game.rule as ForestRule };
  game.stepFixed(FIXED_DT);
  return h;
}

export function run(h: ForestHarness, seconds: number, each?: () => void): void {
  for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
    each?.();
    h.game.stepFixed(FIXED_DT);
  }
}

export function moveHero(h: ForestHarness, x: number, z: number): void {
  for (const hero of h.game.heroes) {
    hero.x = hero.prevX = x;
    hero.z = hero.prevZ = z;
    hero.vx = hero.vz = 0;
  }
}

/** Stands still, does nothing, cannot start wavering. */
export function dummy(h: ForestHarness, x: number, z: number, hp = 1000, wild: WildId = 'fernhop'): EnemyState {
  const e = h.game.spawnEnemy(wild, x, z);
  e.graceT = 0;
  e.state = 'stunned';
  e.stunT = 999;
  e.attackCd = 999;
  e.waverUsed = true;
  e.hp = e.maxHp = hp;
  e.radius = 0.5;
  return e;
}

export function old(h: ForestHarness): Shade {
  return h.rule.shades.find((s) => s.kind === 'old')!;
}

/** Puts the hero into the first old shade until it is hidden for `seconds`. */
export function hideIn(h: ForestHarness, shade: Shade, seconds = 0): void {
  moveHero(h, shade.x, shade.z);
  for (let i = 0; i < 60 && h.rule.hide.state !== 'hidden'; i++) h.game.stepFixed(FIXED_DT);
  run(h, seconds);
}
