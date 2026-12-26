import type { PlayableId } from '../../core/contracts.ts';
import type { InputFrame } from '../entities.ts';
import { createInputFrame } from '../entities.ts';
import { Game } from '../sim.ts';
import { MEADOW } from '../stages/meadow.ts';
import type { StageDef, StageRule } from '../stages/types.ts';
import { HERO_ORDER } from '../tuning.ts';
import type { TestHarness } from './helpers.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import { plainStats } from './helpers.ts';

/** A meadow whose stage rule is a fake that records or answers one hook. */
export function makeRuleGame(
  rule: StageRule | null,
  team: readonly PlayableId[] = HERO_ORDER,
  stage: StageDef = MEADOW
): TestHarness {
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stubStage = createStubStage();
  const def: StageDef = { ...stage, createRule: rule ? () => rule : null };
  const game = new Game({ world, vfx, audio, stage: stubStage }, 42, team, def);
  plainStats(game);
  game.placeAtIslet(0);
  const frame: InputFrame = createInputFrame();
  frame.aimX = 0;
  frame.aimZ = 1;
  game.frame = frame;
  for (const h of game.heroes) {
    h.x = 0;
    h.z = 0;
    h.y = 0;
    h.yaw = 0;
  }
  return { game, world, vfx, audio, stage: stubStage, frame };
}
