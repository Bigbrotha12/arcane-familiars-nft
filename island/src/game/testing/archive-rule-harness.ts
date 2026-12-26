import type { Element, PlayableId, WildId } from '../../core/contracts.ts';
import { ARCHIVE_ISLETS } from '../../world/archive/layout.ts';
import { createWalk } from '../../world/archive/walk.ts';
import type { ArchiveRule } from '../archive/rule.ts';
import { damageEnemy } from '../combat.ts';
import type { EnemyState } from '../entities.ts';
import { createInputFrame } from '../entities.ts';
import { Game } from '../sim.ts';
import { stageById } from '../stages/index.ts';
import { FIXED_DT, HERO_ORDER } from '../tuning.ts';
import type { TestHarness } from './helpers.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import { plainStats } from './helpers.ts';

export interface ArchiveHarness extends TestHarness {
  rule: ArchiveRule;
  /** Every call of `setTide`, as [islet, level]. */
  tides: [number, number][];
}

/** The archive rule on the archive's own ground: its halls, lecterns, rocks and landmarks. */
export function makeArchive(islet = 1, team: readonly PlayableId[] = HERO_ORDER, seed = 7): ArchiveHarness {
  const world = createStubWorld({ layout: ARCHIVE_ISLETS });
  const walk = createWalk((i) => world.isBridgeOpen(i));
  world.isWalkable = walk.isWalkable;
  world.resolveMove = (_from, to, radius) => walk.resolveMove(to, radius);
  const tides: [number, number][] = [];
  world.setTide = (i, level) => void tides.push([i, level]);
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const game = new Game({ world, vfx, audio, stage }, seed, team, stageById('archive'));
  plainStats(game);
  game.crystals.length = 0;
  game.placeAtIslet(islet);
  if (islet >= 1) fight(game, islet);
  const frame = createInputFrame();
  frame.autoAim = true;
  game.frame = frame;
  const h: ArchiveHarness = { game, world, vfx, audio, stage, frame, tides, rule: game.rule as ArchiveRule };
  game.stepFixed(FIXED_DT);
  return h;
}

/** An arena whose wave never ends by itself. */
export function fight(game: Game, islet: number): void {
  game.prepareIsletCombat(islet);
  game.director.islet = islet;
  game.director.state = 'combat';
  game.director.waveTotal = 2;
  game.director.allSpawned = false;
  game.director.queue = [{ wild: 'fernhop', elite: false, t: Infinity, x: 0, z: 0, spawned: false }];
}

export function run(h: ArchiveHarness, seconds: number, each?: () => void): void {
  for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
    each?.();
    h.game.stepFixed(FIXED_DT);
  }
}

export function moveHero(h: ArchiveHarness, x: number, z: number): void {
  for (const hero of h.game.heroes) {
    hero.x = hero.prevX = x;
    hero.z = hero.prevZ = z;
    hero.vx = hero.vz = 0;
  }
}

/** Stands still, does nothing, cannot start wavering. Placed relative to the middle of the hall. */
export function dummy(h: ArchiveHarness, dx: number, dz: number, hp = 1000, wild: WildId = 'fernhop'): EnemyState {
  const c = h.game.isletCenter(h.game.islet);
  const e = h.game.spawnEnemy(wild, c.x + dx, c.z + dz);
  e.graceT = 0;
  e.state = 'stunned';
  e.stunT = 999;
  e.attackCd = 999;
  e.waverUsed = true;
  e.hp = e.maxHp = hp;
  e.radius = 0.5;
  return e;
}

/** One hit of the active hero with a number of its own. */
export function hit(h: ArchiveHarness, e: EnemyState, element: Element, castId = ++h.game.castSeq, amount = 1): number {
  damageEnemy(h.game, e, amount, element, 'melee', { heroHit: true, castId, silentSound: true });
  return castId;
}

/** Sets off exactly one reaction that ends on `element`. */
export function react(h: ArchiveHarness, e: EnemyState, element: Element, castId?: number): number {
  e.mark = element === 'fire' ? 'water' : 'fire';
  e.markT = 5;
  return hit(h, e, element, castId);
}

/** Writes these words with one reaction each, as fast as the page takes them. */
export function write(h: ArchiveHarness, e: EnemyState, words: readonly Element[]): void {
  words.forEach((w, i) => {
    if (i > 0) run(h, 0.6);
    react(h, e, w);
  });
}
