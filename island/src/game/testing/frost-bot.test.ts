import { describe, expect, it } from 'vitest';
import { Game } from '../sim.ts';
import { createInputFrame } from '../entities.ts';
import type { EnemyState, InputFrame } from '../entities.ts';
import type { PlayableId } from '../../core/contracts.ts';
import { PLAYABLES, HERO_ORDER, TUNING } from '../tuning.ts';
import { createBot, botThink } from '../bot.ts';
import type { BotState } from '../bot.ts';
import { frostWildThreat } from '../frost/bot-frost.ts';
import { FROST } from '../stages/frost.ts';
import { FROST_ISLETS } from '../../world/frost/layout.ts';
import type { FrostRule } from '../frost/rule.ts';
import { damageEnemy, triggerReaction } from '../combat.ts';
import { freezeEnemy } from '../frost/shared.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';

interface Harness {
  game: Game;
  frame: InputFrame;
  rule: FrostRule;
}

function makeFrost(seed: number, islet: number, team: readonly PlayableId[] = HERO_ORDER): Harness {
  const world = createStubWorld({ layout: FROST_ISLETS, instantBridges: true });
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const game = new Game({ world, vfx, audio, stage }, seed, team, FROST);
  game.placeAtIslet(islet);
  const frame = createInputFrame();
  game.frame = frame;
  return { game, frame, rule: game.rule as FrostRule };
}

function advance(h: Harness, bot: BotState, seconds: number, until?: () => boolean): number {
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) {
    botThink(h.game, bot, h.frame, 1 / 60);
    h.game.frame = h.frame;
    h.game.stepFixed(1 / 60);
    if (until?.()) return i + 1;
    if (h.game.mode !== 'playing') break;
  }
  return steps;
}

function dummy(game: Game, x: number, z: number, hp = 1000, maxHp = hp): EnemyState {
  const e = game.spawnEnemy('glinthare', x, z);
  e.graceT = 0;
  e.state = 'stunned';
  e.stunT = 999;
  e.attackCd = 999;
  e.waverUsed = true;
  e.hp = hp;
  e.maxHp = maxHp;
  e.x = x;
  e.prevX = x;
  e.z = z;
  e.prevZ = z;
  return e;
}

function placeHero(h: Harness, x: number, z: number): void {
  const hero = h.game.activeHero();
  hero.x = x;
  hero.z = z;
  hero.prevX = x;
  hero.prevZ = z;
  hero.vx = 0;
  hero.vz = 0;
}

describe('frost bot plays the rule', () => {
  it('hits the snowman and breaks the wall within the opening seconds', () => {
    const h = makeFrost(11, 0);
    expect(h.rule.wall.state).toBe('whole');
    const bot = createBot(11, true);
    const frames = advance(h, bot, 6, () => h.rule.wall.state === 'broken');
    expect(h.rule.wall.state).toBe('broken');
    expect(frames).toBeLessThan(60 * 6);
  });

  it('walks to the right side of a sentinel and sends it at the Queen', () => {
    const world = createStubWorld({ layout: FROST_ISLETS, instantBridges: true });
    const game = new Game(
      { world, vfx: createStubVfx(), audio: createStubAudio(), stage: createStubStage() },
      21,
      HERO_ORDER,
      FROST
    );
    game.placeAtIslet(4);
    game.prepareIsletCombat(4);
    game.director.startBoss(game);
    game.god = true;
    const frame = createInputFrame();
    game.frame = frame;
    const rule = game.rule as FrostRule;
    const boss = game.boss!;
    boss.graceT = 0;
    boss.invulnT = 0;
    boss.state = 'idle';
    boss.attackCd = 999;
    const raised = rule.raiseSentinels(game, 1, boss.x, boss.z);
    expect(raised.length).toBe(1);
    const sentinel = raised[0]!;
    const hero = game.activeHero();
    hero.attackStep = PLAYABLES[hero.id].combo.length - 1;
    const h: Harness = { game, frame, rule };
    const bot = createBot(21, true);
    advance(h, bot, 6, () => sentinel.state === 'slide' || (game.boss as unknown as { crown: number }).crown < 3);
    expect(sentinel.state === 'slide' || (game.boss as unknown as { crown: number }).crown < 3).toBe(true);
  });

  it('sees the bounds of a hare in the circle it stands in, and only those still to come', () => {
    const h = makeFrost(91, 1);
    const c = h.game.isletCenter(1);
    placeHero(h, c.x, c.z);
    const hero = h.game.activeHero();
    const e = h.game.spawnEnemy('glinthare', c.x + 5, c.z);
    e.graceT = 0;
    e.state = 'circle';
    e.attackCd = 0;
    h.game.god = true;
    h.game.stepFixed(1 / 60);
    expect(e.state).toBe('charge');
    const T = TUNING.enemies.glinthare;
    const out = { time: 0, dirX: 0, dirZ: 0, sub: 0 };
    // The last bound of the zigzag lands on the hero.
    expect(frostWildThreat(h.game, e, hero, out)).toBe(true);
    expect(out.time).toBeLessThanOrEqual(T.boundTelegraph + T.boundGap * 2);
    expect(out.time).toBeGreaterThan(0.5);
    expect(Math.hypot(out.dirX, out.dirZ)).toBeCloseTo(1, 5);
    placeHero(h, c.x - 6, c.z);
    expect(frostWildThreat(h.game, e, hero, out)).toBe(false);
    placeHero(h, c.x, c.z);
    for (let i = 0; i < 90; i++) h.game.stepFixed(1 / 60);
    expect(e.state).toBe('recovery');
    expect(frostWildThreat(h.game, e, hero, out)).toBe(false);
  });

  it('walks to the nearest warm circle during Long Winter', () => {
    const world = createStubWorld({ layout: FROST_ISLETS, instantBridges: true });
    const game = new Game(
      { world, vfx: createStubVfx(), audio: createStubAudio(), stage: createStubStage() },
      31,
      HERO_ORDER,
      FROST
    );
    game.placeAtIslet(4);
    game.prepareIsletCombat(4);
    game.director.startBoss(game);
    game.god = true;
    const frame = createInputFrame();
    game.frame = frame;
    const rule = game.rule as FrostRule;
    const boss = game.boss!;
    boss.graceT = 0;
    boss.invulnT = 0;
    boss.state = 'storm';
    boss.attackKind = 'winter';
    boss.attackCd = 999;
    const view = (
      boss as unknown as {
        winter: { t: number; dur: number; phase: number; spots: { x: number; z: number; r: number }[] };
      }
    ).winter;
    view.t = 0.5;
    view.dur = 4.2;
    view.phase = 1;
    const hero = game.activeHero();
    view.spots = [
      { x: hero.x + 4, z: hero.z, r: 2.6 },
      { x: hero.x - 9, z: hero.z + 2, r: 2.6 },
      { x: hero.x, z: hero.z + 12, r: 2.6 },
    ];
    const h: Harness = { game, frame, rule };
    const bot = createBot(31, true);
    advance(h, bot, 1.5, () => Math.hypot(hero.x - view.spots[0]!.x, hero.z - view.spots[0]!.z) <= 2.3);
    expect(Math.hypot(hero.x - view.spots[0]!.x, hero.z - view.spots[0]!.z)).toBeLessThanOrEqual(2.4);
  });

  it('launches a frozen block into another enemy with a heavy hit', () => {
    const h = makeFrost(41, 1);
    h.game.enemies.length = 0;
    const blockEnemy = dummy(h.game, -31, -10, 100, 100);
    const target = dummy(h.game, -27, -10, 1000, 1000);
    target.speed = 0;
    blockEnemy.speed = 0;
    placeHero(h, -33.2, -10);
    const hero = h.game.activeHero();
    hero.attackStep = PLAYABLES[hero.id].combo.length - 1;
    expect(freezeEnemy(h.game, blockEnemy)).toBe(true);
    const bot = createBot(41, true);
    advance(h, bot, 7, () => target.hp < 1000);
    expect(h.game.events.some((ev) => ev.type === 'blockLaunch')).toBe(true);
    expect(target.hp).toBeLessThan(1000);
  });

  it('uses the fishing hole curio after an arena is cleared', () => {
    const h = makeFrost(51, 1);
    h.rule.onArenaCleared(h.game, 1);
    expect(h.rule.curio.kind).toBe('fishingHole');
    const curio = h.rule.curio;
    placeHero(h, curio.x, curio.z);
    const bot = createBot(51, true);
    advance(h, bot, 3, () => curio.used);
    expect(curio.used).toBe(true);
    expect(h.game.events.some((ev) => ev.type === 'curioBoon')).toBe(true);
  });
});

describe('frost rule edges the bot relies on', () => {
  it('a heavy hit on a frozen enemy always launches it even below the taming threshold', () => {
    const h = makeFrost(61, 1);
    h.game.enemies.length = 0;
    const e = dummy(h.game, -31, -10, 35, 100);
    expect(freezeEnemy(h.game, e)).toBe(true);
    h.game.stepFixed(0.25);
    damageEnemy(h.game, e, 30, 'fire', 'melee', {
      heroHit: true,
      heavy: true,
      castId: 77,
      dirX: 1,
      dirZ: 0,
    });
    const block = h.rule.blocks.find((b) => b.enemyId === e.id)!;
    expect(block.state).toBe('slide');
    expect(e.wavering).toBe(false);
    expect(e.hp).toBeGreaterThan(0);
  });

  it('allies, burn and reactions wear a resting frozen enemy down to the taming floor, never below and never into wavering', () => {
    const h = makeFrost(62, 1);
    h.game.enemies.length = 0;
    const e = dummy(h.game, -31, -10, 50, 100);
    e.waverUsed = false;
    expect(freezeEnemy(h.game, e)).toBe(true);
    const block = h.rule.blocks.find((b) => b.enemyId === e.id)!;
    damageEnemy(h.game, e, 5, null, 'burn', { silentNumber: true, silentSound: true, noImpact: true });
    expect(e.hp).toBe(45);
    for (let i = 0; i < 6; i++) {
      damageEnemy(h.game, e, 15, null, 'burn', { silentNumber: true, silentSound: true, noImpact: true });
    }
    damageEnemy(h.game, e, 20, null, 'assist', { silentNumber: true, silentSound: true, noImpact: true });
    triggerReaction(h.game, e, 'bloom', 'earth', 'fire');
    expect(e.hp).toBeCloseTo(31, 6);
    expect(e.wavering).toBe(false);
    expect(e.state).toBe('frozen');
    expect(block.state).toBe('rest');
  });
});
