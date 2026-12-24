import { describe, expect, it } from 'vitest';
import type { InputFrame } from '../entities.ts';
import { createInputFrame } from '../entities.ts';
import type { Game } from '../sim.ts';
import { Game as GameClass } from '../sim.ts';
import type { AimProp, StageDef, StageRule } from '../stages/types.ts';
import { MEADOW } from '../stages/meadow.ts';
import { FIXED_DT } from '../tuning.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';

class PropRule implements StageRule {
  props: AimProp[] = [];
  calls = 0;
  reset(): void {}
  update(): void {}
  aimProps(_game: Game): readonly AimProp[] {
    this.calls++;
    return this.props;
  }
}

function prop(id: number, x: number, z: number, reluctance: number, radius = 0.4): AimProp {
  return { id, x, z, radius, hoverY: 0, reluctance };
}

function setup(rule: PropRule) {
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const def: StageDef = { ...MEADOW, createRule: () => rule };
  const game = new GameClass({ world, vfx, audio, stage }, 15, undefined, def);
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
  return { game, frame };
}

function dummy(game: Game, x: number, z: number) {
  const e = game.spawnEnemy('fernhop', x, z);
  e.graceT = 0;
  e.state = 'stunned';
  e.stunT = 999;
  e.hp = 999;
  e.maxHp = 999;
  return e;
}

describe('aimProps hook', () => {
  it('returns the same prop array and lets auto-aim pick a prop after enemies with its reluctance', () => {
    const rule = new PropRule();
    const props = [prop(-101, 0, 1.5, 2)];
    rule.props = props;
    const { game, frame } = setup(rule);
    const enemy = dummy(game, 0, 3);
    frame.autoAim = true;
    game.stepFixed(FIXED_DT);
    expect(game.activeHero().targetId).toBe(enemy.id);
    game.enemies.length = 0;
    game.stepFixed(FIXED_DT);
    expect(game.activeHero().targetId).toBe(-101);
    expect(rule.calls).toBeGreaterThan(0);

    const inf = new PropRule();
    inf.props = [prop(-102, 0, 1.5, Infinity)];
    const second = setup(inf);
    second.frame.autoAim = true;
    second.game.stepFixed(FIXED_DT);
    expect(second.game.activeHero().targetId).toBe(-1);
  });

  it('lunges at a prop when no enemy is there', () => {
    const rule = new PropRule();
    rule.props = [prop(-101, 0, 2.0, 0.2)];
    const { game, frame } = setup(rule);
    frame.autoAim = true;
    frame.attackHeld = true;
    game.stepFixed(FIXED_DT);
    expect(game.activeHero().attacking).toBe(true);
    expect(game.activeHero().z).toBeGreaterThan(0.5);
    expect(game.activeHero().targetId).toBe(-101);
  });

  it('lets the manual cone pick a prop, with enemies before it', () => {
    const rule = new PropRule();
    rule.props = [prop(-101, 2, 0, 1)];
    const { game, frame } = setup(rule);
    frame.autoAim = false;
    frame.facingCone = 0.6;
    frame.aimX = 1;
    frame.aimZ = 0;
    game.stepFixed(FIXED_DT);
    expect(game.activeHero().targetId).toBe(-101);

    const enemy = dummy(game, 1.2, 0);
    game.stepFixed(FIXED_DT);
    expect(game.activeHero().targetId).toBe(enemy.id);
  });

  it('homes hero shots toward an aim prop', () => {
    const rule = new PropRule();
    rule.props = [prop(-101, 0, 4, 0.5, 0.6)];
    const { game } = setup(rule);
    const p = game.spawnProjectile({
      kind: 'heroBolt',
      element: 'wind',
      owner: 'hero',
      source: 'bolt',
      x: 0.5,
      y: 0.9,
      z: 0,
      dirX: 0,
      dirZ: 1,
      speed: 10,
      radius: 0.3,
      damage: 5,
      maxT: 2,
      homing: 5,
    });
    for (let i = 0; i < 6; i++) game.updateProjectiles(1 / 60);
    expect(p.vx).toBeLessThan(-0.01);
    expect(p.x).toBeLessThan(0.5);

    rule.props = [prop(-102, 0, 4, Infinity, 0.6)];
    const q = game.spawnProjectile({
      kind: 'heroBolt',
      element: 'wind',
      owner: 'hero',
      source: 'bolt',
      x: 0.5,
      y: 0.9,
      z: 0,
      dirX: 0,
      dirZ: 1,
      speed: 10,
      radius: 0.3,
      damage: 5,
      maxT: 2,
      homing: 5,
    });
    for (let i = 0; i < 6; i++) game.updateProjectiles(1 / 60);
    expect(q.vx).toBe(0);
    expect(q.x).toBeCloseTo(0.5, 5);
  });
});
