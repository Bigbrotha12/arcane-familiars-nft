import { describe, expect, it } from 'vitest';
import { Game } from '../sim.ts';
import { createInputFrame } from '../entities.ts';
import type { EnemyState, InputFrame } from '../entities.ts';
import type { PlayableId, WildId } from '../../core/contracts.ts';
import { HERO_ORDER, TUNING } from '../tuning.ts';
import { createBot, botThink } from '../bot.ts';
import type { BotState } from '../bot.ts';
import { EMBER } from '../stages/ember.ts';
import { EMBER_CHANNELS, EMBER_ISLETS } from '../../world/ember/layout.ts';
import { distToSegment } from '../../world/noise.ts';
import { dist } from '../util.ts';
import type { EmberRule } from '../ember/rule.ts';
import { titanStateOf } from '../ember/titan.ts';
import { emberSafeDodge, emberSafeDodgeX, emberSafeDodgeZ } from '../ember/bot-ember.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';

interface Harness {
  game: Game;
  frame: InputFrame;
}

function makeEmber(seed: number, islet: number, team: readonly PlayableId[] = HERO_ORDER): Harness {
  const world = createStubWorld({ layout: EMBER_ISLETS, instantBridges: true });
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const game = new Game({ world, vfx, audio, stage }, seed, team, EMBER);
  game.placeAtIslet(islet);
  const frame = createInputFrame();
  game.frame = frame;
  return { game, frame };
}

function spawnDummy(game: Game, wild: WildId, x: number, z: number, hp = 500): EnemyState {
  const e = game.spawnEnemy(wild, x, z);
  e.graceT = 0;
  e.state = 'stunned';
  e.stunT = 999;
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

describe('Ember bot plays the rule', () => {
  it('walks to the start pool and cools it to open the gate', () => {
    const h = makeEmber(11, 0);
    const rule = h.game.rule as EmberRule;
    expect(rule.startGateOpen(h.game)).toBe(false);
    const bot = createBot(11, true);
    const frames = advance(h, bot, 6, () => rule.startGateOpen(h.game));
    expect(rule.startGateOpen(h.game)).toBe(true);
    expect(rule.pools[0]!.state).toBe('glass');
    expect(frames).toBeLessThan(60 * 6);
  });

  it('walks around lava and never dodges into it', () => {
    const h = makeEmber(21, 2);
    const rule = h.game.rule as EmberRule;
    const pool = rule.pools.find((p) => p.islet === 2 && p.state === 'lava')!;
    const hero = h.game.activeHero();
    hero.x = pool.x - 5.0;
    hero.z = pool.z;
    hero.prevX = hero.x;
    hero.prevZ = hero.z;
    const startX = hero.x;
    const startZ = hero.z;
    spawnDummy(h.game, 'fernhop', pool.x + 5.8, pool.z, 999);
    const bot = createBot(21, true);
    let touched = false;
    for (let i = 0; i < 240; i++) {
      botThink(h.game, bot, h.frame, 1 / 60);
      h.game.frame = h.frame;
      h.game.stepFixed(1 / 60);
      for (const p of rule.pools) {
        if (p.islet === 2 && p.state === 'lava' && dist(hero.x, hero.z, p.x, p.z) <= p.r) touched = true;
      }
    }
    expect(touched).toBe(false);
    expect(Math.hypot(hero.x - startX, hero.z - startZ)).toBeGreaterThan(1.5);

    const safeHero = h.game.activeHero();
    safeHero.x = pool.x + pool.r + 0.6;
    safeHero.z = pool.z;
    expect(emberSafeDodge(h.game, safeHero, -1, 0)).toBe(true);
    const landingX = safeHero.x + emberSafeDodgeX() * TUNING.dodge.distance;
    const landingZ = safeHero.z + emberSafeDodgeZ() * TUNING.dodge.distance;
    expect(dist(landingX, landingZ, pool.x, pool.z)).toBeGreaterThan(pool.r + 0.2);
  });

  it('leaves a surge channel during its warning', () => {
    const h = makeEmber(31, 2);
    const rule = h.game.rule as EmberRule;
    const ch = EMBER_CHANNELS[2]![0]!;
    const hero = h.game.activeHero();
    hero.x = (ch.ax + ch.bx) * 0.5;
    hero.z = (ch.az + ch.bz) * 0.5;
    hero.prevX = hero.x;
    hero.prevZ = hero.z;
    const view = rule.surges.find((s) => s.ax === ch.ax && s.az === ch.az && s.bx === ch.bx && s.bz === ch.bz)!;
    view.state = 'warn';
    view.t = 0;
    const bot = createBot(31, true);
    advance(h, bot, 1.1, () => distToSegment(hero.x, hero.z, ch.ax, ch.az, ch.bx, ch.bz).dist > ch.w * 0.5 + 0.3);
    expect(distToSegment(hero.x, hero.z, ch.ax, ch.az, ch.bx, ch.bz).dist).toBeGreaterThan(ch.w * 0.5 + 0.25);
  });

  it('hardens the pool the Titan walks to before he drinks', () => {
    const h = makeEmber(41, 4, ['rippleDrake', 'cinderKit', 'cometPup']);
    const rule = h.game.rule as EmberRule;
    h.game.prepareIsletCombat(4);
    h.game.director.startBoss(h.game);
    const boss = h.game.boss!;
    boss.graceT = 0;
    boss.invulnT = 0;
    boss.state = 'idle';
    boss.attackCd = 0;
    const st = titanStateOf(boss)!;
    st.drinkTimer = 0;
    h.game.god = true;
    const bot = createBot(41, true);
    let targetPool = -1;
    let denied = false;
    for (let i = 0; i < 600; i++) {
      botThink(h.game, bot, h.frame, 1 / 60);
      h.game.frame = h.frame;
      h.game.stepFixed(1 / 60);
      if (st.drinkPoolIndex >= 0) targetPool = st.drinkPoolIndex;
      const bossState = boss.state as string;
      if (targetPool >= 0 && rule.pools[targetPool]!.state === 'glass' && bossState === 'stunned') {
        denied = true;
        break;
      }
      if (st.drinkPoolIndex >= 0 && st.mode === 'idle' && bossState !== 'stunned' && bossState !== 'phase') break;
    }
    expect(targetPool).toBeGreaterThanOrEqual(0);
    expect(rule.pools[targetPool]!.state).toBe('glass');
    expect(denied).toBe(true);
  });

  it('reacts near a pool when enemies cluster there and bursts old glass under them', () => {
    const h = makeEmber(51, 1);
    const rule = h.game.rule as EmberRule;
    const poolIdx = rule.pools.findIndex((p) => p.islet === 1);
    const pool = rule.pools[poolIdx]!;
    const hero = h.game.activeHero();
    hero.x = pool.x + pool.r + 0.85;
    hero.z = pool.z;
    hero.prevX = hero.x;
    hero.prevZ = hero.z;
    const e1 = spawnDummy(h.game, 'fernhop', pool.x + 0.8, pool.z, 500);
    const e2 = spawnDummy(h.game, 'fernhop', pool.x - 0.8, pool.z + 0.4, 500);
    expect(rule.hardenPool(h.game, poolIdx)).toBe(true);
    rule.update(h.game, 0.7);
    expect(pool.state).toBe('glass');
    const bot = createBot(51, true);
    advance(h, bot, 3, () => pool.state === 'empty');
    expect(pool.state).toBe('empty');
    expect(e1.hp).toBeLessThan(500);
    expect(e2.hp).toBeLessThan(500);

    const h2 = makeEmber(52, 1);
    const rule2 = h2.game.rule as EmberRule;
    const idx2 = rule2.pools.findIndex((p) => p.islet === 1);
    const pool2 = rule2.pools[idx2]!;
    const hero2 = h2.game.activeHero();
    hero2.x = pool2.x + pool2.r + 0.85;
    hero2.z = pool2.z;
    hero2.prevX = hero2.x;
    hero2.prevZ = hero2.z;
    spawnDummy(h2.game, 'fernhop', pool2.x + 0.8, pool2.z, 500);
    spawnDummy(h2.game, 'fernhop', pool2.x - 0.8, pool2.z + 0.6, 500);
    spawnDummy(h2.game, 'fernhop', pool2.x, pool2.z - 1.2, 500);
    const bot2 = createBot(52, true);
    advance(h2, bot2, 5, () => h2.game.events.some((ev) => ev.type === 'lavaHarden'));
    expect(h2.game.events.some((ev) => ev.type === 'lavaHarden')).toBe(true);
  });

  it('uses the brazier curio after the arena is cleared', () => {
    const h = makeEmber(71, 1);
    const rule = h.game.rule as EmberRule;
    rule.onArenaCleared(h.game, 1);
    expect(rule.curio.kind).toBe('brazier');
    const hero = h.game.activeHero();
    hero.x = rule.curio.x;
    hero.z = rule.curio.z;
    hero.prevX = hero.x;
    hero.prevZ = hero.z;
    const hp0 = hero.hp;
    const bot = createBot(71, true);
    advance(h, bot, 2.5, () => rule.curio.used);
    expect(rule.curio.used).toBe(true);
    expect(hero.hp).toBe(Math.max(1, hp0 - 25));
  });
});
