import { describe, expect, it } from 'vitest';
import { Game } from '../sim.ts';
import type { TestHarness } from './helpers.ts';
import { createInputFrame } from '../entities.ts';
import type { EnemyState } from '../entities.ts';
import type { PlayableId, WildId } from '../../core/contracts.ts';
import { FIXED_DT, HERO_ORDER, PLAYABLES, PLAYABLE_ORDER, reactionKind } from '../tuning.ts';
import { FROST } from '../stages/frost.ts';
import type { StageDef } from '../stages/types.ts';
import { createFrostRule } from '../frost/rule.ts';
import type { FrostRule } from '../frost/rule.ts';
import { RULE_TUNING } from '../frost/tuning-rule.ts';
import { FROST_ISLETS } from '../../world/frost/layout.ts';
import {
  addFrost,
  blockAt,
  clearSentinels,
  freezeEnemy,
  getFrostRule,
  launchBlock,
  onQueenStruck,
  raiseSentinels,
  startSigh,
} from '../frost/shared.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import { damageEnemy, triggerReaction } from '../combat.ts';

const FROST_STAGE: StageDef = {
  ...FROST,
  boons: ['curlingStone', 'avalanche', 'deepFreeze', 'coldSnap'],
  createRule: createFrostRule,
};

interface FrostHarness extends TestHarness {
  rule: FrostRule;
}

function makeFrost(seed = 1001, islet = 4, team: readonly PlayableId[] = HERO_ORDER): FrostHarness {
  const world = createStubWorld({ layout: FROST_ISLETS });
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const game = new Game({ world, vfx, audio, stage }, seed, team, FROST_STAGE);
  game.placeAtIslet(islet);
  if (islet >= 1) game.prepareIsletCombat(islet);
  const frame = createInputFrame();
  frame.aimX = 0;
  frame.aimZ = -1;
  game.frame = frame;
  return { game, world, vfx, audio, stage, frame, rule: game.rule as FrostRule };
}

function dummy(h: TestHarness, wild: EnemyState['wild'], x: number, z: number, hp = 1000): EnemyState {
  const e = h.game.spawnEnemy(wild as WildId, x, z);
  e.graceT = 0;
  e.state = 'stunned';
  e.stateT = 0;
  e.stunT = 999;
  e.attackCd = 999;
  e.waverUsed = true;
  e.hp = hp;
  e.maxHp = hp;
  e.x = x;
  e.prevX = x;
  e.z = z;
  e.prevZ = z;
  e.y = 0;
  return e;
}

function hit(
  h: TestHarness,
  e: EnemyState,
  opts: { heavy?: boolean; ability?: boolean; castId?: number; dirX?: number; dirZ?: number; amount?: number } = {}
): number {
  return damageEnemy(h.game, e, opts.amount ?? 1, null, 'test', {
    heroHit: true,
    heavy: opts.heavy ?? false,
    ability: opts.ability ?? false,
    castId: opts.castId ?? 0,
    dirX: opts.dirX ?? 0,
    dirZ: opts.dirZ ?? 0,
    silentNumber: true,
    silentSound: true,
    noImpact: true,
  });
}

describe('frost rule: teams that cannot react', () => {
  it('a team that can only trigger Bloom and a team that cannot react at all can both freeze and launch', () => {
    const bloomTeam: readonly PlayableId[] = ['cinderKit', 'fernhop', 'honeyguard'];
    const noReactTeam: readonly PlayableId[] = ['fernhop', 'honeyguard', 'mammoss'];
    const elem = (id: PlayableId): string => PLAYABLES[id].element;
    for (const a of bloomTeam) {
      for (const b of bloomTeam) {
        const k = reactionKind(elem(a) as never, elem(b) as never);
        expect(k === null || k === 'bloom').toBe(true);
      }
    }
    expect(
      bloomTeam.some((a) => bloomTeam.some((b) => reactionKind(elem(a) as never, elem(b) as never) === 'bloom'))
    ).toBe(true);
    for (const a of noReactTeam) {
      for (const b of noReactTeam) {
        expect(reactionKind(elem(a) as never, elem(b) as never)).toBeNull();
      }
    }

    for (const team of [bloomTeam, noReactTeam]) {
      const h = makeFrost(1011, 4, team);
      const hero = h.game.activeHero();
      const e = dummy(h, 'fernhop', hero.x, hero.z - 1.8, 1e6);
      h.frame.autoAim = true;
      h.frame.attackHeld = true;
      let froze = false;
      for (let i = 0; i < Math.round(8.5 / FIXED_DT); i++) {
        h.game.stepFixed(FIXED_DT);
        e.x = hero.x;
        e.z = hero.z - 1.8;
        if (e.state === 'frozen') {
          froze = true;
          break;
        }
      }
      expect(froze).toBe(true);
      const freezeEvent = h.game.events.findIndex((ev) => ev.type === 'freeze');
      expect(freezeEvent).toBeGreaterThanOrEqual(0);
      let launched = false;
      for (let i = 0; i < Math.round(5 / FIXED_DT); i++) {
        h.game.stepFixed(FIXED_DT);
        if (h.game.events.slice(freezeEvent).some((ev) => ev.type === 'blockLaunch')) {
          launched = true;
          break;
        }
      }
      expect(launched).toBe(true);
      if (team === bloomTeam) {
        const e2 = dummy(h, 'fernhop', hero.x + 1.2, hero.z - 2.4, 1e6);
        triggerReaction(h.game, e2, 'bloom', 'earth', 'fire');
        expect(e2.state).toBe('frozen');
        h.rule.update(h.game, 0.21);
        const before = e2.hp;
        hit(h, e2, { heavy: true, castId: 999, dirX: 1, dirZ: 0 });
        expect(h.rule.blocks.find((b) => b.enemyId === e2.id)?.state).toBe('slide');
        expect(before - e2.hp).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe('frost rule: every familiar freezes by marks within about 8 s of normal attacks', () => {
  for (const id of PLAYABLE_ORDER) {
    it(`${id} freezes and can launch by holding attack`, () => {
      const h = makeFrost(1101, 4, [id, id, id]);
      const hero = h.game.activeHero();
      const def = PLAYABLES[id];
      const dist = def.melee ? 2.0 : 4.5;
      const e = dummy(h, 'fernhop', hero.x, hero.z - dist, 1e6);
      h.frame.autoAim = true;
      h.frame.attackHeld = true;
      let steps = 0;
      const maxSteps = Math.round(8.5 / FIXED_DT);
      while (steps < maxSteps && e.state !== 'frozen') {
        h.game.stepFixed(FIXED_DT);
        e.x = hero.x;
        e.z = hero.z - dist;
        steps++;
      }
      expect(e.state).toBe('frozen');
      const seconds = steps * FIXED_DT;
      expect(seconds, `${id} froze in ${seconds.toFixed(2)} s`).toBeLessThanOrEqual(8.0);
      expect((e.frost ?? 0) === 0 || e.state === 'frozen').toBe(true);
      const freezeIndex = h.game.events.findIndex((ev) => ev.type === 'freeze');
      expect(freezeIndex).toBeGreaterThanOrEqual(0);
      let launched = false;
      for (let i = 0; i < Math.round(5 / FIXED_DT); i++) {
        h.game.stepFixed(FIXED_DT);
        if (h.game.events.slice(freezeIndex).some((ev) => ev.type === 'blockLaunch')) {
          launched = true;
          break;
        }
      }
      expect(launched).toBe(true);
    });
  }
});

describe('frost rule: direction and bends', () => {
  it('bends up to 25 degrees towards an enemy and only 12 degrees with manual aim', () => {
    for (const manual of [false, true]) {
      const h = makeFrost(1201, 4);
      const cx = 67;
      const cz = 36;
      const hero = h.game.activeHero();
      hero.x = cx - 4;
      hero.z = cz + 4;
      h.frame.facingCone = manual ? 0.5 : 0;
      const blockEnemy = dummy(h, 'glinthare', cx, cz);
      const deg = 20 * (Math.PI / 180);
      const target = dummy(h, 'glinthare', cx + Math.cos(deg) * 8, cz + Math.sin(deg) * 8);
      h.game.enemies.length = 0;
      h.game.enemies.push(blockEnemy, target);
      freezeEnemy(h.game, blockEnemy);
      h.rule.update(h.game, 0.25);
      hit(h, blockEnemy, { heavy: true, castId: 5, dirX: 1, dirZ: 0 });
      const b = h.rule.blocks.find((x) => x.enemyId === blockEnemy.id)!;
      expect(b.state).toBe('slide');
      const yaw = Math.atan2(b.vx, b.vz);
      const baseYaw = Math.atan2(1, 0);
      const bend = ((yaw - baseYaw) * 180) / Math.PI;
      const expected = manual ? RULE_TUNING.block.bendDegreesManual : deg * (180 / Math.PI);
      expect(Math.abs(bend)).toBeCloseTo(expected, 1);
      expect(Math.abs(bend)).toBeLessThanOrEqual(
        (manual ? RULE_TUNING.block.bendDegreesManual : RULE_TUNING.block.bendDegrees) + 1e-6
      );
    }
    expect(RULE_TUNING.block.bendDegrees).toBe(25);
    expect(RULE_TUNING.block.bendDegreesManual).toBe(12);
  });

  it('uses the hit direction, or from the blow centre to the block when the hit has no direction', () => {
    const h = makeFrost(1211, 4);
    const cx = 67;
    const cz = 36;
    const hero = h.game.activeHero();
    hero.x = cx - 5;
    hero.z = cz - 3;
    const blockEnemy = dummy(h, 'glinthare', cx, cz);
    h.game.enemies.length = 0;
    h.game.enemies.push(blockEnemy);
    freezeEnemy(h.game, blockEnemy);
    h.rule.update(h.game, 0.25);
    hit(h, blockEnemy, { heavy: true, castId: 6, dirX: 0, dirZ: -1 });
    const b = h.rule.blocks.find((x) => x.enemyId === blockEnemy.id)!;
    expect(b.state).toBe('slide');
    expect(b.vx).toBeCloseTo(0, 5);
    expect(b.vz).toBeCloseTo(-RULE_TUNING.block.launchSpeed, 5);

    // zero direction with no recorded blow falls back to the hero-to-block direction
    const h2 = makeFrost(1212, 4);
    const hero2 = h2.game.activeHero();
    hero2.x = cx - 5;
    hero2.z = cz;
    const block2 = dummy(h2, 'glinthare', cx, cz);
    h2.game.enemies.length = 0;
    h2.game.enemies.push(block2);
    freezeEnemy(h2.game, block2);
    h2.rule.update(h2.game, 0.25);
    hit(h2, block2, { heavy: true, castId: 7, dirX: 0, dirZ: 0 });
    const b2 = h2.rule.blocks.find((x) => x.enemyId === block2.id)!;
    expect(b2.state).toBe('slide');
    expect(b2.vx).toBeCloseTo(RULE_TUNING.block.launchSpeed, 5);
    expect(b2.vz).toBeCloseTo(0, 5);

    // a slam records its centre through onStrike; standing in it launches away from the centre, not from the hero
    const h3 = makeFrost(1213, 4);
    const hero3 = h3.game.activeHero();
    hero3.x = cx - 2;
    hero3.z = cz + 4;
    const block3 = dummy(h3, 'glinthare', cx, cz);
    h3.game.enemies.length = 0;
    h3.game.enemies.push(block3);
    freezeEnemy(h3.game, block3);
    h3.rule.update(h3.game, 0.25);
    h3.rule.onStrike!(h3.game, cx - 1, cz, 2, 1, {
      heroHit: true,
      heavy: true,
      ability: true,
      dirX: 0,
      dirZ: 0,
      castId: 8,
    });
    hit(h3, block3, { heavy: true, ability: true, castId: 8, dirX: 0, dirZ: 0 });
    const b3 = h3.rule.blocks.find((x) => x.enemyId === block3.id)!;
    expect(b3.state).toBe('slide');
    expect(b3.vx).toBeGreaterThan(0);
    expect(Math.abs(b3.vz)).toBeLessThan(1e-3);
  });

  it('a frozen block with no block at the blow centre falls back to the hero-to-block direction', () => {
    const h = makeFrost(1214, 4);
    const cx = 67;
    const cz = 36;
    const hero = h.game.activeHero();
    hero.x = cx;
    hero.z = cz;
    const block = dummy(h, 'glinthare', cx + 1, cz);
    h.game.enemies.length = 0;
    h.game.enemies.push(block);
    freezeEnemy(h.game, block);
    h.rule.update(h.game, 0.25);
    // hero stands on the centre; fall back to the hero's facing
    hero.yaw = Math.PI / 2;
    hit(h, block, { heavy: true, castId: 9, dirX: 0, dirZ: 0 });
    const b = h.rule.blocks.find((x) => x.enemyId === block.id)!;
    expect(b.state).toBe('slide');
    expect(Math.hypot(b.vx, b.vz)).toBeCloseTo(RULE_TUNING.block.launchSpeed, 5);
    expect(b.vx).toBeGreaterThan(0.1);
  });
});

describe('frost rule: shared helpers, events, reset and dispose', () => {
  it('exposes shared helpers for the boss, familiars and view', () => {
    const h = makeFrost(1301, 4);
    const cx = 67;
    const cz = 36;
    const e = dummy(h, 'glinthare', cx, cz);
    h.game.enemies.length = 0;
    h.game.enemies.push(e);
    expect(getFrostRule(h.game)).not.toBeNull();
    expect(addFrost(h.game, e, 1, 500)).toBe(1);
    expect(addFrost(h.game, e, 1, 500)).toBe(1);
    expect(addFrost(h.game, e, 2, 501)).toBe(0);
    expect(e.state).toBe('frozen');
    h.rule.update(h.game, 0.25);
    const b = blockAt(h.game, cx, cz, 0.1);
    expect(b).not.toBeNull();
    expect(b!.enemyId).toBe(e.id);
    expect(blockAt(h.game, cx + 20, cz, 0.1)).toBeNull();
    expect(launchBlock(h.game, b!, 1, 0)).toBe(true);
    expect(b!.state).toBe('slide');
    expect(launchBlock(h.game, b!, 1, 0)).toBe(false);
    const sentinels = raiseSentinels(h.game, 2, cx, cz);
    expect(sentinels).toHaveLength(2);
    const props = h.rule.aimProps(h.game);
    for (const s of sentinels) expect(props.some((p) => p.id === s.id)).toBe(true);
    clearSentinels(h.game);
    expect(h.rule.blocks.filter((x) => x.kind === 'sentinel')).toHaveLength(0);
    startSigh(h.game, 0, 1);
    expect(h.rule.sigh.state).toBe('warn');
  });

  it('emits freeze, blockLaunch and sweep events with x and z and plays the frost sounds and bursts', () => {
    const h = makeFrost(1311, 4);
    const cx = 67;
    const cz = 36;
    const hero = h.game.activeHero();
    hero.x = cx - 5;
    hero.z = cz + 8;
    const inside = dummy(h, 'glinthare', cx, cz);
    const a = dummy(h, 'glinthare', cx + 3, cz);
    const b = dummy(h, 'glinthare', cx + 5.5, cz);
    const c = dummy(h, 'glinthare', cx + 8, cz);
    h.game.enemies.length = 0;
    h.game.enemies.push(inside, a, b, c);
    triggerReaction(h.game, inside, 'bloom', 'earth', 'fire');
    const freezeEv = h.game.events.find((e) => e.type === 'freeze')!;
    expect(freezeEv.x).toBe(cx);
    expect(freezeEv.z).toBe(cz);
    expect(h.audio.count('freeze')).toBe(1);
    expect(h.vfx.stats.burstNames.get('freeze')).toBe(1);
    h.rule.update(h.game, 0.21);
    hit(h, inside, { heavy: false, castId: 50, amount: 1 });
    expect(h.audio.count('iceCrack')).toBe(1);
    expect(h.vfx.stats.burstNames.get('snowPuff') ?? 0).toBeGreaterThanOrEqual(1);
    hit(h, inside, { heavy: true, castId: 51, dirX: 1, dirZ: 0, amount: 1 });
    const launchEv = h.game.events.find((e) => e.type === 'blockLaunch')!;
    expect(launchEv.x).toBe(cx);
    expect(launchEv.z).toBe(cz);
    expect(h.audio.count('iceLaunch')).toBe(1);
    for (let i = 0; i < 80; i++) h.rule.update(h.game, FIXED_DT);
    const sweepEv = h.game.events.find((e) => e.type === 'sweep');
    expect(sweepEv).toBeDefined();
    expect(typeof sweepEv!.x).toBe('number');
    expect(typeof sweepEv!.z).toBe('number');
    expect(h.audio.count('sweep')).toBe(1);
    expect(h.audio.count('iceShatter')).toBeGreaterThanOrEqual(1);
    expect(h.vfx.stats.burstNames.get('iceShatter') ?? 0).toBeGreaterThanOrEqual(1);
  });

  it('reset clears blocks, sentinels, the sigh and curios and restores the snowman and wall', () => {
    const h = makeFrost(1321, 4);
    const cx = 67;
    const cz = 36;
    const e = dummy(h, 'glinthare', cx, cz);
    freezeEnemy(h.game, e);
    raiseSentinels(h.game, 2, cx, cz);
    startSigh(h.game, 1, 0);
    h.rule.onArenaCleared(h.game, 1);
    expect(h.rule.curio.kind).toBe('fishingHole');
    expect(h.rule.sigh.state).toBe('warn');
    h.rule.reset(h.game);
    expect(h.rule.sigh.state).toBe('idle');
    expect(h.rule.sigh.t).toBe(0);
    expect(h.rule.sigh.strength).toBe(0);
    expect(h.rule.wall.state).toBe('whole');
    expect(h.rule.wall.t).toBe(0);
    expect(h.rule.snowman.present).toBe(true);
    expect(h.rule.curio.kind).toBeNull();
    expect(h.rule.blocks).toHaveLength(1);
    expect(h.rule.blocks[0]!.kind).toBe('snowman');
    expect(e.state).toBe('frozen');
    h.rule.dispose(h.game);
    expect(h.rule.blocks).toHaveLength(0);
    expect(RULE_TUNING.start.gateTime).toBe(12);
  });

  it('a sensor listener can unsubscribe and onQueenStruck is optional through shared helpers', () => {
    const h = makeFrost(1331, 4);
    let calls = 0;
    const off = onQueenStruck(h.game, () => {
      calls++;
    });
    off();
    h.rule.onBossFreed(h.game);
    expect(calls).toBe(0);
    expect(h.rule.blocks).toHaveLength(0);
  });

  it('steam freezes only the closest enemy even when it is listed later', () => {
    const h = makeFrost(1341, 4);
    const cx = 67;
    const cz = 36;
    const farther = dummy(h, 'glinthare', cx + 1.6, cz);
    const closer = dummy(h, 'glinthare', cx + 0.9, cz);
    h.game.enemies.length = 0;
    h.game.enemies.push(farther, closer);
    h.game.triggerSteam(cx, cz, 2.2);
    expect(closer.state).toBe('frozen');
    expect(farther.state).not.toBe('frozen');
  });
});
