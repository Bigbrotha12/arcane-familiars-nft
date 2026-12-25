import { castBurrow, heroUnderground } from '../caves/kits.ts';
import { describe, expect, it } from 'vitest';
import { Game } from '../sim.ts';
import type { TestHarness } from './helpers.ts';
import { createInputFrame } from '../entities.ts';
import type { BossState, EnemyState } from '../entities.ts';
import type { PlayableId, WildId } from '../../core/contracts.ts';
import { FIXED_DT, HERO_ORDER, TUNING, PLAYABLES } from '../tuning.ts';
import { FROST } from '../stages/frost.ts';
import type { StageDef } from '../stages/types.ts';
import { createFrostRule } from '../frost/rule.ts';
import type { FrostRule } from '../frost/rule.ts';
import { RULE_TUNING, CURIO_PROMPTS } from '../frost/tuning-rule.ts';
import { FROST_CURIO, FROST_ISLETS } from '../../world/frost/layout.ts';
import {
  blockAt,
  clearSentinels,
  clearSigh,
  freezeEnemy,
  launchBlock,
  onQueenStruck,
  onSentinelWake,
  raiseSentinels,
  startSigh,
} from '../frost/shared.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import { damageEnemy, damageHero, triggerReaction } from '../combat.ts';
import { rollBoonChoices } from '../boons.ts';
import { mulberry32 } from '../util.ts';

const FROST_STAGE: StageDef = {
  ...FROST,
  boons: ['curlingStone', 'avalanche', 'deepFreeze', 'coldSnap'],
  createRule: createFrostRule,
};

interface FrostHarness extends TestHarness {
  rule: FrostRule;
}

function makeFrost(seed = 801, islet = 1, team: readonly PlayableId[] = HERO_ORDER): FrostHarness {
  const world = createStubWorld({ layout: FROST_ISLETS });
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const game = new Game({ world, vfx, audio, stage }, seed, team, FROST_STAGE);
  game.placeAtIslet(islet);
  if (islet >= 1) game.prepareIsletCombat(islet);
  const frame = createInputFrame();
  game.frame = frame;
  return { game, world, vfx, audio, stage, frame, rule: game.rule as FrostRule };
}

function dummy(
  h: TestHarness,
  wild: EnemyState['wild'],
  x: number,
  z: number,
  hp = 1000,
  state: EnemyState['state'] = 'stunned'
): EnemyState {
  const e = h.game.spawnEnemy(wild as WildId, x, z);
  e.graceT = 0;
  e.state = state;
  e.stateT = 0;
  e.stunT = state === 'stunned' ? 999 : 0;
  e.attackCd = 999;
  e.waverUsed = true;
  e.hp = hp;
  e.maxHp = hp;
  e.x = x;
  e.prevX = x;
  e.z = z;
  e.prevZ = z;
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

function armArena(h: FrostHarness, islet: 2 | 3): void {
  h.game.director.islet = islet;
  h.game.director.state = 'combat';
  h.game.director.waveTotal = 1;
  h.game.director.waveIndex = 0;
  h.game.director.allSpawned = true;
  h.game.director.queue.length = 0;
}

function fakeQueen(x: number, z: number, radius = 1.2): BossState {
  return { id: 99999, x, z, radius, state: 'idle', isBoss: true } as unknown as BossState;
}

describe("frost rule: the Queen's sigh", () => {
  it('starts after 14 s in arena 2 and 12 s in arena 3, never in the first 6 s, warns 1.5 s then blows 2.5 s', () => {
    const h2 = makeFrost(811, 2);
    armArena(h2, 2);
    h2.rule.update(h2.game, 5.9);
    expect(h2.rule.sigh.state).toBe('idle');
    h2.rule.update(h2.game, 8.0);
    expect(h2.rule.sigh.state).toBe('idle');
    h2.rule.update(h2.game, 0.1);
    expect(h2.rule.sigh.state).toBe('warn');
    expect(h2.rule.sigh.strength).toBe(0);
    h2.rule.update(h2.game, 1.4);
    expect(h2.rule.sigh.state).toBe('warn');
    h2.rule.update(h2.game, 0.2);
    expect(h2.rule.sigh.state).toBe('blow');
    expect(h2.rule.sigh.strength).toBe(1);
    expect(h2.audio.count('windSigh')).toBe(1);
    h2.rule.update(h2.game, 2.4);
    expect(h2.rule.sigh.state).toBe('blow');
    h2.rule.update(h2.game, 0.2);
    expect(h2.rule.sigh.state).toBe('idle');
    expect(h2.rule.sigh.strength).toBe(0);
    // next one 14 s after the first
    h2.rule.update(h2.game, 9.9);
    expect(h2.rule.sigh.state).toBe('warn');
    expect(RULE_TUNING.sigh.arena2Interval).toBe(14);
    expect(RULE_TUNING.sigh.warnTime).toBe(1.5);
    expect(RULE_TUNING.sigh.blowTime).toBe(2.5);
    expect(RULE_TUNING.sigh.windStrength).toBe(1);
    expect(RULE_TUNING.sigh.firstDelay).toBe(6);
    void CURIO_PROMPTS;

    const h3 = makeFrost(812, 3);
    armArena(h3, 3);
    h3.rule.update(h3.game, 11.9);
    expect(h3.rule.sigh.state).toBe('idle');
    h3.rule.update(h3.game, 0.2);
    expect(h3.rule.sigh.state).toBe('warn');
    expect(RULE_TUNING.sigh.arena3Interval).toBe(12);
    h3.rule.update(h3.game, 1.5);
    expect(h3.rule.sigh.state).toBe('blow');
    h3.rule.update(h3.game, 2.5);
    expect(h3.rule.sigh.state).toBe('idle');
    h3.rule.update(h3.game, 7.6);
    expect(h3.rule.sigh.state).toBe('idle');
    h3.rule.update(h3.game, 0.4);
    expect(h3.rule.sigh.state).toBe('warn');
    h3.rule.update(h3.game, 1.5);
    expect(h3.rule.sigh.state).toBe('blow');
    expect(h3.audio.count('windSigh')).toBe(2);
  });

  it('pushes the active hero through heroDrift only while no dodge runs, never off walkable ground', () => {
    const h = makeFrost(821, 2);
    const cx = -4;
    const cz = -45;
    const hero = h.game.activeHero();
    hero.x = cx;
    hero.z = cz;
    h.game.frame.aimX = 0;
    h.game.frame.aimZ = -1;
    startSigh(h.game, 1, 0);
    expect(h.rule.sigh.state).toBe('warn');
    h.rule.update(h.game, 1.5);
    expect(h.rule.sigh.state).toBe('blow');
    // It swells instead of hitting all at once.
    expect(h.rule.heroDrift(h.game)!.vx).toBe(0);
    h.rule.update(h.game, 1);
    const d1 = h.rule.heroDrift(h.game);
    const d2 = h.rule.heroDrift(h.game);
    expect(d1).not.toBeNull();
    expect(d1).toBe(d2);
    expect(d1!.vx).toBeCloseTo(RULE_TUNING.sigh.pushSpeed, 6);
    expect(d1!.vz).toBeCloseTo(0, 6);
    expect(d1!.speedMul).toBe(1);
    hero.dodgeActive = true;
    expect(h.rule.heroDrift(h.game)).toBeNull();
    hero.dodgeActive = false;
    expect(h.rule.heroDrift(h.game)).toBe(d1);
    // close to the rim: the push never leaves walkable ground or the arena
    hero.x = cx + h.game.arenaRadius - hero.radius - 0.15;
    const before = hero.x;
    h.game.rule!.update!(h.game, 0.25);
    expect(hero.x).toBe(before);
    h.rule.reset(h.game);

    // step the real simulation for the whole blow, standing still
    hero.x = cx;
    hero.z = cz;
    hero.prevX = hero.x;
    hero.prevZ = hero.z;
    startSigh(h.game, 1, 0);
    for (let i = 0; i < 90; i++) h.game.stepFixed(FIXED_DT);
    expect(h.rule.sigh.state).toBe('blow');
    const x0 = hero.x;
    const hp0 = hero.hp;
    for (let i = 0; i < 151; i++) h.game.stepFixed(FIXED_DT);
    expect(h.rule.sigh.state).toBe('idle');
    const blown = RULE_TUNING.sigh.pushSpeed * (RULE_TUNING.sigh.blowTime - RULE_TUNING.sigh.rampTime);
    expect(hero.x - x0).toBeGreaterThan(blown - 0.3);
    expect(hero.x - x0).toBeLessThan(blown + 0.3);
    expect(hero.hp).toBe(hp0);
    expect(h.world.isWalkable(hero.x, hero.z)).toBe(true);

    // at the rim the real simulation stays on the ground
    hero.x = cx + h.game.arenaRadius - hero.radius - 0.1;
    hero.z = cz;
    hero.prevX = hero.x;
    hero.prevZ = hero.z;
    startSigh(h.game, 1, 0);
    for (let i = 0; i < 90 + 151; i++) h.game.stepFixed(FIXED_DT);
    expect(h.world.isWalkable(hero.x, hero.z)).toBe(true);
    expect(h.game.withinArena(hero.x, hero.z, hero.radius * 0.5)).toBe(true);
    expect(h.rule.sigh.state).toBe('idle');
  });

  it('barely moves free enemies, leaves warning enemies firm, slides resting blocks 3 m without launching them', () => {
    const h = makeFrost(831, 2);
    const cx = -4;
    const cz = -45;
    const hero = h.game.activeHero();
    hero.x = cx - 6;
    hero.z = cz + 5;
    const free = dummy(h, 'glinthare', cx - 4, cz + 3);
    free.state = 'stunned';
    free.stunT = 999;
    free.speed = 0;
    const warning = dummy(h, 'glinthare', cx - 4, cz - 3, 1000, 'telegraph');
    warning.attackKind = 'bound';
    warning.attackDur = 999;
    warning.attackT = 0;
    const blockEnemy = dummy(h, 'glinthare', cx + 2, cz - 4);
    const hFree = free.hp;
    const hWarn = warning.hp;
    const hBlock = blockEnemy.hp;
    freezeEnemy(h.game, blockEnemy, 8);
    const block = h.rule.blocks.find((b) => b.enemyId === blockEnemy.id)!;
    const fx0 = free.x;
    const wx0 = warning.x;
    const bx0 = block.x;
    const launchEvents = h.game.events.filter((e) => e.type === 'blockLaunch').length;
    startSigh(h.game, 1, 0);
    h.rule.update(h.game, 1.5);
    for (let i = 0; i < 60; i++) h.rule.update(h.game, FIXED_DT);
    expect(block.state).toBe('rest');
    expect(block.x - bx0).toBeGreaterThan(1);
    expect(block.x - bx0).toBeLessThan(1.4);
    expect(blockEnemy.x).toBeCloseTo(block.x, 5);
    expect(free.x - fx0).toBeCloseTo(RULE_TUNING.sigh.enemyPushSpeed, 1);
    expect(warning.x).toBe(wx0);
    for (let i = 0; i < 91; i++) h.rule.update(h.game, FIXED_DT);
    expect(h.rule.sigh.state).toBe('idle');
    expect(block.x - bx0).toBeCloseTo(RULE_TUNING.sigh.blockSlide, 1);
    expect(block.state).toBe('rest');
    expect(block.vx).toBe(0);
    expect(block.vz).toBe(0);
    expect(block.travelled).toBe(0);
    expect(blockEnemy.x).toBeCloseTo(block.x, 5);
    expect(free.x - fx0).toBeCloseTo(RULE_TUNING.sigh.enemyPushSpeed * RULE_TUNING.sigh.blowTime, 1);
    expect(warning.x).toBe(wx0);
    expect(h.game.events.filter((e) => e.type === 'blockLaunch').length).toBe(launchEvents);
    expect(free.hp).toBe(hFree);
    expect(warning.hp).toBe(hWarn);
    expect(blockEnemy.hp).toBe(hBlock);
    expect(h.world.isWalkable(block.x, block.z)).toBe(true);
  });

  it('freezes the ground: heroes slide on it for a while after the wind, then it melts', () => {
    const h = makeFrost(841, 2);
    const hero = h.game.activeHero();
    hero.x = hero.prevX = -4;
    hero.z = hero.prevZ = -45;
    /** Speed 0.15 s after letting go of the stick at full speed. */
    const glide = (): number => {
      h.game.frame.moveZ = 1;
      for (let i = 0; i < 40; i++) h.game.stepFixed(FIXED_DT);
      h.game.frame.moveZ = 0;
      for (let i = 0; i < 9; i++) h.game.stepFixed(FIXED_DT);
      const v = Math.hypot(hero.vx, hero.vz);
      hero.x = hero.prevX = -4;
      hero.z = hero.prevZ = -45;
      return v;
    };
    const dry = glide();
    startSigh(h.game, 1, 0);
    const S = RULE_TUNING.sigh;
    for (let i = 0; i < Math.round((S.warnTime + S.blowTime) * 60) + 2; i++) h.game.stepFixed(FIXED_DT);
    expect(h.rule.sigh.state).toBe('idle');
    expect(h.rule.sigh.ice).toBe(1);
    expect(h.rule.heroDrift(h.game)!.vx).toBe(0);
    const iced = glide();
    expect(iced).toBeGreaterThan(dry + 2);
    for (let i = 0; i < Math.round((S.iceHold + S.iceMeltTime) * 60); i++) h.game.stepFixed(FIXED_DT);
    expect(h.rule.sigh.ice).toBe(0);
    expect(h.rule.heroDrift(h.game)).toBeNull();
    expect(glide()).toBeCloseTo(dry, 1);
  });

  it('cannot reach a Geodig underground', () => {
    const h = makeFrost(842, 2);
    const hero = h.game.activeHero();
    hero.x = hero.prevX = -4;
    hero.z = hero.prevZ = -45;
    startSigh(h.game, 1, 0);
    for (let i = 0; i < 120; i++) h.game.stepFixed(FIXED_DT);
    expect(h.rule.sigh.state).toBe('blow');
    castBurrow(h.game, hero);
    const x = hero.x;
    for (let i = 0; i < 20; i++) h.game.stepFixed(FIXED_DT);
    expect(h.rule.sigh.state).toBe('blow');
    expect(heroUnderground(hero)).toBe(true);
    expect(hero.x).toBe(x);
    expect(hero.y).toBeLessThan(-hero.height);
  });

  it('cancel clears the sigh and clearSigh leaves it idle', () => {
    const h = makeFrost(841, 2);
    startSigh(h.game, 0, 1);
    expect(h.rule.sigh.state).toBe('warn');
    h.rule.update(h.game, 1.6);
    expect(h.rule.sigh.state).toBe('blow');
    clearSigh(h.game);
    expect(h.rule.sigh.state).toBe('idle');
    expect(h.rule.sigh.strength).toBe(0);
    startSigh(h.game, 0, 0);
    expect(Math.hypot(h.rule.sigh.dirX, h.rule.sigh.dirZ)).toBeCloseTo(1, 6);
  });
});

describe('frost rule: sentinels and auto-aim', () => {
  it('raises sentinels 5 to 8 m from the centre, 4 m apart and from the hero, walkable and not in a line behind each other', () => {
    for (const n of [2, 3]) {
      const h = makeFrost(851, 4);
      const cx = 67;
      const cz = 36;
      const hero = h.game.activeHero();
      hero.x = cx + 6;
      hero.z = cz + 1;
      hero.prevX = hero.x;
      hero.prevZ = hero.z;
      const blocks = raiseSentinels(h.game, n, cx, cz);
      expect(blocks).toHaveLength(n);
      for (const b of blocks) {
        expect(b.id).toBeLessThan(0);
        expect(b.kind).toBe('sentinel');
        expect(b.enemyId).toBe(0);
        expect(b.state).toBe('rest');
        expect(b.left).toBe(1);
        expect(b.cracks).toBe(0);
        expect(b.travelled).toBe(0);
        expect(b.hits).toBe(0);
        const d = Math.hypot(b.x - cx, b.z - cz);
        expect(d).toBeGreaterThanOrEqual(RULE_TUNING.sentinel.minCentreDist - 1e-6);
        expect(d).toBeLessThanOrEqual(RULE_TUNING.sentinel.maxCentreDist + 1e-6);
        expect(Math.hypot(b.x - hero.x, b.z - hero.z)).toBeGreaterThanOrEqual(RULE_TUNING.sentinel.minHeroDist - 1e-6);
        expect(h.world.isWalkable(b.x, b.z)).toBe(true);
        expect(h.game.withinArena(b.x, b.z, b.radius)).toBe(true);
      }
      for (let i = 0; i < blocks.length; i++) {
        for (let j = i + 1; j < blocks.length; j++) {
          const a = blocks[i]!;
          const b = blocks[j]!;
          expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(RULE_TUNING.sentinel.minSpacing - 1e-6);
          const pdx = a.x - hero.x;
          const pdz = a.z - hero.z;
          const cdx = b.x - hero.x;
          const cdz = b.z - hero.z;
          const pl = Math.hypot(pdx, pdz);
          const cl = Math.hypot(cdx, cdz);
          const dot = (pdx * cdx + pdz * cdz) / (pl * cl);
          if (dot > 0.2) {
            const perp = Math.abs(pdx * cdz - pdz * cdx) / pl;
            expect(perp).toBeGreaterThanOrEqual(RULE_TUNING.sentinel.radius * 2 - 1e-6);
          }
        }
      }
      clearSentinels(h.game);
      expect(h.rule.blocks.filter((b) => b.kind === 'sentinel')).toHaveLength(0);
      expect(blockAt(h.game, blocks[0]!.x, blocks[0]!.z, 0.2)).toBeNull();
    }
  });

  it('places a full set of three around arena centres from many hero positions with no two in a line', () => {
    const rng = mulberry32(0x5e17);
    for (let trial = 0; trial < 12; trial++) {
      const h = makeFrost(870 + trial, trial % 2 === 0 ? 1 : 3);
      const cx = h.game.arenaCenterX;
      const cz = h.game.arenaCenterZ;
      const hero = h.game.activeHero();
      const a = rng() * Math.PI * 2;
      const rr = h.game.arenaRadius * (0.2 + rng() * 0.65);
      hero.x = cx + Math.sin(a) * rr;
      hero.z = cz + Math.cos(a) * rr;
      const blocks = raiseSentinels(h.game, 3, cx, cz);
      expect(blocks, `trial ${trial}`).toHaveLength(3);
      for (const b of blocks) {
        const d = Math.hypot(b.x - cx, b.z - cz);
        expect(d).toBeGreaterThanOrEqual(5 - 1e-6);
        expect(d).toBeLessThanOrEqual(8 + 1e-6);
        expect(h.world.isWalkable(b.x, b.z)).toBe(true);
        expect(Math.hypot(b.x - hero.x, b.z - hero.z)).toBeGreaterThanOrEqual(4 - 1e-6);
      }
      for (let i = 0; i < blocks.length; i++) {
        for (let j = i + 1; j < blocks.length; j++) {
          const p = blocks[i]!;
          const q = blocks[j]!;
          expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThanOrEqual(4 - 1e-6);
          const pdx = p.x - hero.x;
          const pdz = p.z - hero.z;
          const qdx = q.x - hero.x;
          const qdz = q.z - hero.z;
          const pl = Math.hypot(pdx, pdz);
          const ql = Math.hypot(qdx, qdz);
          const dot = (pdx * qdx + pdz * qdz) / (pl * ql);
          if (dot > 0.2) {
            const perp = Math.abs(pdx * qdz - pdz * qdx) / pl;
            expect(perp, `trial ${trial}`).toBeGreaterThanOrEqual(RULE_TUNING.sentinel.radius * 2 - 1e-6);
          }
        }
      }
      clearSentinels(h.game);
    }
  });

  it('wakes sentinels after 7 s through the listener, and clearSentinels removes them without waking', () => {
    const h = makeFrost(861, 4);
    const hero = h.game.activeHero();
    hero.x = 67;
    hero.z = 36 + 8;
    const s = raiseSentinels(h.game, 2, 67, 36);
    expect(s).toHaveLength(2);
    const woken: number[] = [];
    const off = onSentinelWake(h.game, (_g, block) => {
      woken.push(block.id);
    });
    h.rule.update(h.game, 6.9);
    expect(woken).toHaveLength(0);
    expect(h.rule.blocks.filter((b) => b.kind === 'sentinel')).toHaveLength(2);
    h.rule.update(h.game, 0.2);
    expect(woken).toHaveLength(2);
    expect(woken.sort((a, b) => b - a)).toEqual(s.map((b) => b.id).sort((a, b) => b - a));
    expect(h.rule.blocks.filter((b) => b.kind === 'sentinel')).toHaveLength(0);
    off();
    const s2 = raiseSentinels(h.game, 1, 67, 36);
    expect(s2).toHaveLength(1);
    const woken2: number[] = [];
    onSentinelWake(h.game, (_g, block) => woken2.push(block.id));
    clearSentinels(h.game);
    h.rule.update(h.game, 8);
    expect(woken2).toHaveLength(0);
    expect(RULE_TUNING.sentinel.wakeTime).toBe(7);
  });

  it('a sliding sentinel bends at most 10 degrees towards the Queen', () => {
    const h = makeFrost(871, 4);
    const hero = h.game.activeHero();
    hero.x = 67;
    hero.z = 36 + 8;
    const s = raiseSentinels(h.game, 1, 67, 36)[0]!;
    s.x = 67;
    s.z = 36;
    const dirX = 1;
    const dirZ = 0;
    const queenAngle = 35 * (Math.PI / 180);
    h.game.boss = fakeQueen(s.x + Math.sin(queenAngle) * 5, s.z + Math.cos(queenAngle) * 5);
    h.rule.update(h.game, 0.25);
    expect(launchBlock(h.game, s, dirX, dirZ)).toBe(true);
    const len = Math.hypot(s.vx, s.vz);
    const yaw = Math.atan2(s.vx, s.vz);
    const startYaw = Math.atan2(dirX, dirZ);
    expect(len).toBeCloseTo(RULE_TUNING.block.launchSpeed, 5);
    const diff = Math.abs(yaw - startYaw);
    expect(diff).toBeGreaterThan(RULE_TUNING.sentinel.bendDegrees * (Math.PI / 180) - 0.02);
    expect(diff).toBeLessThanOrEqual(RULE_TUNING.sentinel.bendDegrees * (Math.PI / 180) + 1e-6);
    expect(Math.cos(yaw - queenAngle)).toBeGreaterThan(Math.cos(startYaw - queenAngle));
    expect(RULE_TUNING.sentinel.bendDegrees).toBe(10);
  });

  it('reports a sentinel and a sliding frozen enemy that hit the Queen once per launch', () => {
    const h = makeFrost(881, 4);
    const hero = h.game.activeHero();
    hero.x = 67;
    hero.z = 36 + 9;
    const s = raiseSentinels(h.game, 1, 67, 36)[0]!;
    s.x = 67 - 5;
    s.z = 36;
    h.game.boss = fakeQueen(67, 36, 1.2);
    const kinds: string[] = [];
    const off = onQueenStruck(h.game, (_g, kind, x, z) => {
      kinds.push(`${kind}@${Math.round(x)},${Math.round(z)}`);
    });
    h.rule.update(h.game, 0.25);
    launchBlock(h.game, s, 1, 0);
    for (let i = 0; i < 90; i++) h.rule.update(h.game, FIXED_DT);
    expect(kinds).toHaveLength(1);
    expect(kinds[0]!.startsWith('sentinel@')).toBe(true);
    off();
    const hits: string[] = [];
    onQueenStruck(h.game, (_g, kind) => hits.push(kind));
    const e = dummy(h, 'glinthare', 67 - 6, 36 - 3);
    freezeEnemy(h.game, e);
    h.rule.update(h.game, 0.25);
    const dist = Math.hypot(67 - (67 - 6), 36 - (36 - 3));
    hit(h, e, { heavy: true, castId: 5, dirX: 6 / dist, dirZ: 3 / dist });
    for (let i = 0; i < 60; i++) h.rule.update(h.game, FIXED_DT);
    expect(hits).toContain('enemy');
    expect(hits.filter((k) => k === 'enemy')).toHaveLength(1);
  });

  it('aimProps: snowman reluctance 0; sentinel Infinity unless the Queen is within 12 degrees behind it within 11 m, then 0 for a heavy next hit else 3', () => {
    const h = makeFrost(891, 4);
    const hero = h.game.activeHero();
    const cx = 67;
    const cz = 36;
    hero.x = cx;
    hero.z = cz;
    for (const hidden of h.game.heroes) {
      if (hidden !== hero) {
        hidden.x = cx - 15;
        hidden.z = cz - 15;
      }
    }
    hero.attackStep = 0;
    hero.attacking = false;
    const props = h.rule.aimProps(h.game);
    expect(h.rule.aimProps(h.game)).toBe(props);
    const snow = props.find((p) => p.id < 0)!;
    expect(snow.reluctance).toBe(0);
    expect(RULE_TUNING.snowman.hoverY).toBeGreaterThan(0);

    const s = raiseSentinels(h.game, 1, cx, cz)[0]!;
    s.x = cx;
    s.z = cz + 3;
    h.game.boss = fakeQueen(cx, cz + 6, 1.2);
    let list = h.rule.aimProps(h.game);
    let prop = list.find((p) => p.id === s.id)!;
    expect(prop).toBeDefined();
    expect(prop.reluctance).toBe(RULE_TUNING.sentinel.lightReluctance);
    expect(prop.reluctance).toBe(3);
    hero.attackStep = 2;
    h.game.boss = fakeQueen(cx, cz + 6, 1.2);
    list = h.rule.aimProps(h.game);
    prop = list.find((p) => p.id === s.id)!;
    expect(prop.reluctance).toBe(RULE_TUNING.sentinel.heavyReluctance);
    expect(prop.reluctance).toBe(0);

    // 13 degrees off at the hero: not behind the sentinel
    const off = 13 * (Math.PI / 180);
    h.game.boss = fakeQueen(cx + Math.sin(off) * 6, cz + Math.cos(off) * 6, 1.2);
    list = h.rule.aimProps(h.game);
    expect(list.find((p) => p.id === s.id)!.reluctance).toBe(Infinity);
    // farther than 11 m from the sentinel
    h.game.boss = fakeQueen(cx, cz + 14.5, 1.2);
    list = h.rule.aimProps(h.game);
    expect(list.find((p) => p.id === s.id)!.reluctance).toBe(Infinity);
    // queen in front of the sentinel, not behind it
    s.x = cx;
    s.z = cz + 7;
    h.game.boss = fakeQueen(cx, cz + 3, 1.2);
    list = h.rule.aimProps(h.game);
    expect(list.find((p) => p.id === s.id)!.reluctance).toBe(Infinity);
    expect(RULE_TUNING.sentinel.autoDetectDegrees).toBe(12);
    expect(RULE_TUNING.sentinel.autoDetectRange).toBe(11);
  });

  it('frozen enemies stay normal auto-aim targets and are preferred when the next hit is heavy', () => {
    const h = makeFrost(901, 4);
    const hero = h.game.activeHero();
    const cx = 67;
    const cz = 36;
    hero.x = cx;
    hero.z = cz;
    hero.yaw = 0;
    const normal = dummy(h, 'glinthare', cx, cz + 1.8);
    const frozen = dummy(h, 'glinthare', cx + 1.2, cz + 2.0);
    freezeEnemy(h.game, frozen);
    h.frame.autoAim = true;
    hero.attackStep = 0;
    h.game.stepFixed(FIXED_DT);
    expect(hero.targetId).toBe(normal.id);
    hero.attackStep = PLAYABLES[hero.id].combo.length - 1;
    h.game.stepFixed(FIXED_DT);
    expect(hero.targetId).toBe(frozen.id);
    expect(frozen.state).toBe('frozen');
    expect(TUNING.enemies.glinthare.hp).toBeGreaterThan(0);
  });
});

describe('frost rule: power-ups and curios', () => {
  it('Curling Stone slides blocks half again as far and hits 40% harder', () => {
    const h = makeFrost(911, 4);
    h.game.giveBoon('curlingStone');
    const cx = 67;
    const cz = 36;
    const hero = h.game.activeHero();
    hero.x = cx - 5;
    hero.z = cz + 10;
    const blockEnemy = dummy(h, 'glinthare', cx, cz);
    const victim = dummy(h, 'glinthare', cx + 3.5, cz);
    h.game.enemies.length = 0;
    h.game.enemies.push(blockEnemy, victim);
    freezeEnemy(h.game, blockEnemy);
    h.rule.update(h.game, 0.25);
    const hpV = victim.hp;
    hit(h, blockEnemy, { heavy: true, castId: 5, dirX: 1, dirZ: 0 });
    const hpIn = blockEnemy.hp;
    let lastTravelled = 0;
    for (let i = 0; i < 120; i++) {
      h.rule.update(h.game, FIXED_DT);
      const cur = h.rule.blocks.find((x) => x.enemyId === blockEnemy.id);
      if (!cur) break;
      lastTravelled = Math.max(lastTravelled, cur.travelled);
    }
    expect(lastTravelled).toBeGreaterThan(RULE_TUNING.block.maxDistance + 4);
    expect(lastTravelled).toBeLessThanOrEqual(RULE_TUNING.block.maxDistance * 1.5 + 1e-3);
    expect(h.rule.blocks.some((x) => x.enemyId === blockEnemy.id)).toBe(false);
    expect(hpV - victim.hp).toBeCloseTo(45 * 1.4, 5);
    expect(hpIn - blockEnemy.hp).toBeCloseTo(50 * 1.4, 5);
    // a sentinel shatter near the end of the longer slide reaches 2.5 m with 40% more damage
    const s = raiseSentinels(h.game, 1, cx, cz)[0]!;
    s.x = cx;
    s.z = cz;
    const near = dummy(h, 'hushowl', cx + 16.5, cz + 2.0);
    h.game.enemies.length = 0;
    h.game.enemies.push(near);
    h.rule.update(h.game, 0.25);
    const hpN = near.hp;
    launchBlock(h.game, s, 1, 0);
    for (let i = 0; i < 120; i++) h.rule.update(h.game, FIXED_DT);
    expect(h.rule.blocks.includes(s)).toBe(false);
    expect(hpN - near.hp).toBeCloseTo(32 * 1.4, 5);
    expect(RULE_TUNING.boon.curlingDistanceMul).toBe(1.5);
    expect(RULE_TUNING.boon.curlingDamageMul).toBe(1.4);
    expect(h.game.boonProcCount('curlingStone')).toBeGreaterThan(0);
  });

  it('Avalanche reaches 4.5 m instead of 2.5 m', () => {
    const h = makeFrost(921, 4);
    h.game.giveBoon('avalanche');
    const cx = 67;
    const cz = 36;
    const hero = h.game.activeHero();
    hero.x = cx - 5;
    hero.z = cz + 10;
    const s = raiseSentinels(h.game, 1, cx, cz)[0]!;
    s.x = cx;
    s.z = cz;
    const near = dummy(h, 'hushowl', cx + 11, cz + 4.0);
    const far = dummy(h, 'hushowl', cx + 11, cz + 5.6);
    h.game.enemies.length = 0;
    h.game.enemies.push(near, far);
    h.rule.update(h.game, 0.25);
    const hpNear = near.hp;
    const hpFar = far.hp;
    launchBlock(h.game, s, 1, 0);
    for (let i = 0; i < 90; i++) h.rule.update(h.game, FIXED_DT);
    expect(h.rule.blocks.includes(s)).toBe(false);
    expect(hpNear - near.hp).toBe(32);
    expect(far.hp).toBe(hpFar);
    expect(RULE_TUNING.boon.avalancheRadius).toBe(4.5);
    expect(h.game.boonProcCount('avalanche')).toBeGreaterThan(0);
  });

  it('Deep Freeze holds enemies 6 s and adds two frost marks to neighbours within 3 m, freezing a marked one', () => {
    const h = makeFrost(931, 4);
    h.game.giveBoon('deepFreeze');
    const cx = 67;
    const cz = 36;
    const hero = h.game.activeHero();
    hero.x = cx - 8;
    hero.z = cz - 8;
    const a = dummy(h, 'glinthare', cx, cz);
    const b = dummy(h, 'glinthare', cx, cz - 2.5);
    const c = dummy(h, 'glinthare', cx + 2.5, cz);
    const d = dummy(h, 'glinthare', cx - 3.2, cz);
    b.frost = 1;
    h.game.enemies.length = 0;
    h.game.enemies.push(a, b, c, d);
    triggerReaction(h.game, a, 'bloom', 'earth', 'fire');
    expect(a.state).toBe('frozen');
    expect(b.state).toBe('frozen');
    expect(c.frost).toBe(2);
    expect(c.state).not.toBe('frozen');
    expect(d.frost ?? 0).toBe(0);
    expect(h.game.events.filter((e) => e.type === 'freeze')).toHaveLength(2);
    h.rule.update(h.game, 4.1);
    expect(a.state).toBe('frozen');
    h.rule.update(h.game, 1.9);
    expect(a.state).not.toBe('frozen');
    h.rule.update(h.game, 1.5);
    const fresh = dummy(h, 'glinthare', cx, cz - 6);
    h.game.enemies.push(fresh);
    expect(freezeEnemy(h.game, fresh)).toBe(true);
    h.rule.update(h.game, 6.1);
    expect(fresh.state).not.toBe('frozen');
    expect(RULE_TUNING.boon.deepFreezeTime).toBe(6);
    expect(RULE_TUNING.boon.deepFreezeRadius).toBe(3);
    expect(RULE_TUNING.boon.deepFreezeMarks).toBe(2);
    expect(h.game.boonProcCount('deepFreeze')).toBeGreaterThan(0);
  });

  it('Cold Snap freezes the attacker on a perfect dodge', () => {
    const h = makeFrost(941, 2);
    const hero = h.game.activeHero();
    const e = dummy(h, 'glinthare', -4 + 2, -45);
    e.state = 'circle';
    e.attackCd = 999;
    h.game.giveBoon('coldSnap');
    hero.invuln = 0;
    hero.guardT = 0;
    hero.dodgeActive = true;
    hero.dodgeT = 0.02;
    hero.dodgePerfectDone = false;
    const res = damageHero(h.game, hero, 10, 'test', { attackerId: e.id });
    expect(res).toBe('perfect');
    expect(e.state).toBe('frozen');
    expect(h.game.boonProcCount('coldSnap')).toBe(1);
    expect(h.rule.blocks.some((b) => b.enemyId === e.id)).toBe(true);
  });

  it('Fishing Hole after arena 1 offers a free power-up and adds two enemies to the next arena', () => {
    const h = makeFrost(951, 1);
    h.rule.onArenaCleared(h.game, 1);
    const spot = FROST_CURIO.find((c) => c.islet === 1 && c.kind === 'fishingHole')!;
    expect(h.rule.curio.kind).toBe('fishingHole');
    expect(h.rule.curio.x).toBe(spot.x);
    expect(h.rule.curio.z).toBe(spot.z);
    expect(h.rule.curio.islet).toBe(1);
    expect(h.rule.curio.prompt).toBe(CURIO_PROMPTS.fishingHole);
    expect(h.rule.extraEnemies(h.game, 1)).toBe(0);
    expect(h.rule.extraEnemies(h.game, 2)).toBe(0);
    const hero = h.game.activeHero();
    hero.x = spot.x;
    hero.z = spot.z;
    for (let i = 0; i < 80; i++) h.rule.curioInteraction(h.game, hero, true, FIXED_DT);
    expect(h.rule.curio.used).toBe(true);
    expect(h.game.events).toContainEqual({ type: 'curioBoon', choices: 1 });
    expect(h.rule.extraEnemies(h.game, 2)).toBe(2);
    expect(h.rule.extraEnemies(h.game, 3)).toBe(0);
    expect(RULE_TUNING.curio.fishingExtraEnemies).toBe(2);
  });

  it('Wool Tent after arena 2 heals everyone 40%', () => {
    const h = makeFrost(961, 2);
    const spot = FROST_CURIO.find((c) => c.islet === 2 && c.kind === 'woolTent')!;
    h.rule.onArenaCleared(h.game, 2);
    expect(h.rule.curio.kind).toBe('woolTent');
    expect(h.rule.curio.x).toBe(spot.x);
    expect(h.rule.curio.z).toBe(spot.z);
    expect(h.rule.curio.prompt).toBe(CURIO_PROMPTS.woolTent);
    const hero = h.game.activeHero();
    hero.x = spot.x;
    hero.z = spot.z;
    for (const x of h.game.heroes) x.hp = 10;
    const maxHp = hero.maxHp;
    for (let i = 0; i < 80; i++) h.rule.curioInteraction(h.game, hero, true, FIXED_DT);
    expect(h.rule.curio.used).toBe(true);
    for (const x of h.game.heroes) expect(x.hp).toBeCloseTo(Math.min(x.maxHp, 10 + x.maxHp * 0.4), 5);
    expect(hero.hp).toBeCloseTo(Math.min(maxHp, 10 + maxHp * 0.4), 5);
    expect(RULE_TUNING.curio.woolTentHealFrac).toBe(0.4);
  });

  it('stage frost power-ups are only offered when the stage lists them', () => {
    const rng = mulberry32(77);
    const stageBoons = ['curlingStone', 'avalanche', 'deepFreeze', 'coldSnap', 'slowGlass', 'bigBang'];
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const plain = rollBoonChoices([], rng);
      for (const c of plain) expect(['curlingStone', 'avalanche', 'deepFreeze', 'coldSnap']).not.toContain(c.id);
      for (const c of rollBoonChoices([], rng, 3, undefined, stageBoons)) seen.add(c.id);
    }
    for (const id of ['curlingStone', 'avalanche', 'deepFreeze', 'coldSnap']) expect(seen.has(id)).toBe(true);
  });
});
