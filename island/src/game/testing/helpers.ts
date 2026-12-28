import { Game } from '../sim.ts';
import type { EnemyState, InputFrame } from '../entities.ts';
import type { PlayableId } from '../../core/contracts.ts';
import { createInputFrame } from '../entities.ts';
import { ABILITY_DEFS } from '../abilities.ts';
import { FIXED_DT, HERO_ORDER, PLAYABLES } from '../tuning.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import type { StubAudio, StubStage, StubVfx, StubWorld } from './stubs.ts';
import { damageEnemy } from '../combat.ts';

export interface TestHarness {
  game: Game;
  world: StubWorld;
  vfx: StubVfx;
  audio: StubAudio;
  stage: StubStage;
  frame: InputFrame;
}

/** Heroes that take and give damage exactly as written, so tests can name the numbers of the attacks. */
export function plainStats(game: Game): void {
  for (const h of game.heroes) {
    h.takenMul = 1;
    h.comboMul = 1;
    h.attackMul = 1;
    h.arcaneMul = 1;
  }
}

/**
 * Takes the first stage's gentler start out of a run. Bots tell teams apart best when foes hit at full strength,
 * and the win rates the teams are held to were set there.
 */
export function fullStrength(game: Game): void {
  for (const hero of game.heroes) hero.takenMul /= game.stageDef.ease?.[0] ?? 1;
}

export function makeGame(seed = 1234, placeIslet = 0, team: readonly PlayableId[] = HERO_ORDER): TestHarness {
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const game = new Game({ world, vfx, audio, stage }, seed, team);
  plainStats(game);
  game.placeAtIslet(placeIslet);
  const frame = createInputFrame();
  game.frame = frame;
  return { game, world, vfx, audio, stage, frame };
}

export function step(game: Game, seconds: number, frame?: InputFrame): void {
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps; i++) {
    if (frame) game.frame = frame;
    game.stepFixed(FIXED_DT);
    if (game.mode !== 'playing') break;
  }
}

export function addDummyEnemy(h: TestHarness, wild: EnemyState['wild'] = 'fernhop', x = 4, z = 0): EnemyState {
  h.game.placeAtIslet(0);
  const enemy = h.game.spawnEnemy(
    wild as import('../../core/contracts.ts').WildId,
    h.game.activeHero().x + x,
    h.game.activeHero().z + z
  );
  enemy.graceT = 0;
  enemy.state = 'stunned';
  enemy.stunT = 999;
  enemy.attackCd = 999;
  return enemy;
}

export function spawnDummyAt(h: TestHarness, wild: EnemyState['wild'], x: number, z: number): EnemyState {
  const enemy = h.game.spawnEnemy(wild as import('../../core/contracts.ts').WildId, x, z);
  enemy.graceT = 0;
  enemy.state = 'stunned';
  enemy.stunT = 999;
  enemy.attackCd = 999;
  return enemy;
}

export function hitEnemy(
  h: TestHarness,
  e: EnemyState,
  element: import('../../core/contracts.ts').Element,
  amount = 10,
  source = 'melee'
) {
  return damageEnemy(h.game, e, amount, element, source, { heroHit: true });
}

export function maxQ(id: PlayableId): number {
  return ABILITY_DEFS[PLAYABLES[id].qId].cooldown;
}
