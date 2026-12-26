import { describe, expect, it } from 'vitest';
import { Game } from '../sim.ts';
import type { StageDef, StageRule } from '../stages/types.ts';
import { MEADOW } from '../stages/meadow.ts';
import { createInputFrame } from '../entities.ts';
import type { BossState, EnemyState, InputFrame } from '../entities.ts';
import type { PlayableId } from '../../core/contracts.ts';
import { HERO_ORDER } from '../tuning.ts';
import { damageEnemy } from '../combat.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import type { StubAudio, StubStage, StubVfx, StubWorld } from './stubs.ts';
import { CAVE_WARDEN } from '../caves/warden.ts';
import { breakPlates } from '../caves/shared.ts';
import { WARDEN_TUNING } from '../caves/tuning-enemies.ts';
import { registerCaveFamiliars } from '../caves/enemies.ts';
import { plainStats } from './helpers.ts';

class StubRule implements StageRule {
  lit = false;
  crystalX = 0;
  crystalZ = 0;
  snuffs = 0;
  rains: { count: number; seconds: number }[] = [];
  heavySlams = 0;
  reset(): void {}
  update(): void {}
  onPerfectDodge(): void {}
  onArenaCleared(): void {}
  litCrystalAt(x: number, z: number, r: number): boolean {
    if (!this.lit) return false;
    return Math.hypot(x - this.crystalX, z - this.crystalZ) <= r;
  }
  snuffAll(): void {
    this.snuffs++;
  }
  rain(count: number, seconds: number): void {
    this.rains.push({ count, seconds });
  }
  onHeavySlam(): void {
    this.heavySlams++;
  }
}

function caveStage(rule: StageRule): StageDef {
  return {
    ...MEADOW,
    id: 'caves',
    name: 'Test Caves',
    next: null,
    wilds: ['driftshell', 'geodig', 'pingwing'],
    enemyHpMul: 1,
    boss: CAVE_WARDEN,
    crystals: { kind: 'resonance', perIslet: [1, 4, 4, 4, 4] },
    startPuddles: false,
    createRule: () => rule,
    moods: { explore: 'caves', boss: 'cavesBoss' },
    music: 'caves',
  };
}

interface WardenHarness {
  game: Game;
  world: StubWorld;
  vfx: StubVfx;
  audio: StubAudio;
  stage: StubStage;
  frame: InputFrame;
  boss: BossState;
  rule: StubRule;
}

function makeWarden(seed = 77, rule = new StubRule()): WardenHarness {
  registerCaveFamiliars();
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const team: readonly PlayableId[] = HERO_ORDER;
  const game = new Game({ world, vfx, audio, stage }, seed, team, caveStage(rule));
  plainStats(game);
  game.placeAtIslet(4);
  game.prepareIsletCombat(4);
  game.director.startBoss(game);
  const boss = game.boss!;
  const frame = createInputFrame();
  game.frame = frame;
  return { game, world, vfx, audio, stage, frame, boss, rule };
}

function step(game: Game, seconds: number): void {
  const n = Math.max(1, Math.round(seconds / (1 / 60)));
  for (let i = 0; i < n; i++) {
    game.stepFixed(1 / 60);
    if (game.mode !== 'playing') break;
  }
}

function readyBoss(h: WardenHarness): void {
  const b = h.boss;
  h.game.god = true;
  step(h.game, WARDEN_TUNING.introTime + 0.1);
  b.state = 'idle';
  b.graceT = 0;
  b.invulnT = 0;
  b.attackCd = 0;
  b.tokenHeld = false;
  h.game.tokenHolders.clear();
}

function forceAttack(h: WardenHarness, kind: string, maxSeconds = 30): void {
  const b = h.boss;
  b.state = 'idle';
  b.attackCd = 0;
  if (b.tokenHeld) {
    b.tokenHeld = false;
    h.game.tokenHolders.delete(b.id);
  }
  for (let i = 0; i < Math.round(maxSeconds * 60); i++) {
    const stateNow = b.state as string;
    if (stateNow === 'telegraph' && b.attackKind === kind) return;
    if (stateNow !== 'idle' && stateNow !== 'telegraph' && stateNow !== 'charge') {
      b.state = 'idle';
      b.attackCd = 0;
    }
    b.hp = b.maxHp;
    h.game.stepFixed(1 / 60);
  }
  throw new Error(`Attack ${kind} never started`);
}

function heroInLine(b: BossState, dist: number): { x: number; z: number } {
  return { x: b.x + Math.sin(b.attackDir) * dist, z: b.z + Math.cos(b.attackDir) * dist };
}

describe('Cave Warden', () => {
  it('spawns with the design stats, plates and damage factor', () => {
    const h = makeWarden(77);
    const b = h.boss;
    expect(b.maxHp).toBe(WARDEN_TUNING.hp);
    expect(b.hp).toBe(WARDEN_TUNING.hp);
    expect(b.wild).toBe('caveWarden');
    expect(CAVE_WARDEN.plates!(b)).toEqual({ left: 3, total: 3 });
    expect(CAVE_WARDEN.damageFactor!(h.game, b)).toBeCloseTo(0.65, 5);
    readyBoss(h);
    const before = b.hp;
    expect(damageEnemy(h.game, b, 100, null, 'test')).toBeCloseTo(65, 5);
    expect(before - b.hp).toBeCloseTo(65, 5);
  });

  it('reactions remove one plate, all plates stun 3 s and open 7 s, then plates grow back', () => {
    const h = makeWarden(78);
    const b = h.boss;
    readyBoss(h);
    h.game.god = true;
    damageEnemy(h.game, b, 1, 'fire', 'melee', { heroHit: true });
    damageEnemy(h.game, b, 1, 'water', 'melee', { heroHit: true });
    expect(CAVE_WARDEN.plates!(b)).toEqual({ left: 2, total: 3 });
    expect(CAVE_WARDEN.damageFactor!(h.game, b)).toBeCloseTo(0.65, 5);
    breakPlates(h.game, 'all');
    expect(CAVE_WARDEN.plates!(b)).toEqual({ left: 0, total: 3 });
    expect(b.state).toBe('stunned');
    expect(b.stunT).toBeGreaterThan(2.8);
    expect(b.stunT).toBeLessThanOrEqual(3);
    expect(CAVE_WARDEN.damageFactor!(h.game, b)).toBe(1);
    expect(damageEnemy(h.game, b, 100, null, 'test')).toBe(100);
    step(h.game, 2.8);
    expect(b.state).toBe('stunned');
    step(h.game, 0.3);
    expect(b.state).not.toBe('stunned');
    expect(CAVE_WARDEN.damageFactor!(h.game, b)).toBe(1);
    step(h.game, 4.1);
    expect(CAVE_WARDEN.plates!(b)).toEqual({ left: 3, total: 3 });
    expect(CAVE_WARDEN.damageFactor!(h.game, b)).toBeCloseTo(0.65, 5);
  });

  it('roll telegraphs 0.65 s, hits inside its line, misses beside it, and the dodge avoids it', () => {
    const h = makeWarden(81);
    readyBoss(h);
    forceAttack(h, 'roll');
    const b = h.boss;
    expect(b.attackDur).toBeCloseTo(WARDEN_TUNING.roll.telegraph, 2);
    const hero = h.game.activeHero();
    const pos = heroInLine(b, 4);
    hero.x = pos.x;
    hero.z = pos.z;
    hero.invuln = 0;
    h.game.god = false;
    const left = b.attackDur - b.attackT;
    step(h.game, left + 0.35);
    expect(h.game.stats.damageTakenBySource.roll).toBe(WARDEN_TUNING.roll.damage);

    const h2 = makeWarden(82);
    readyBoss(h2);
    forceAttack(h2, 'roll');
    const b2 = h2.boss;
    const hero2 = h2.game.activeHero();
    const dirX = Math.sin(b2.attackDir);
    const dirZ = Math.cos(b2.attackDir);
    hero2.x = b2.x + dirX * 4 - dirZ * 4;
    hero2.z = b2.z + dirZ * 4 + dirX * 4;
    hero2.invuln = 0;
    h2.game.god = false;
    step(h2.game, b2.attackDur - b2.attackT + 0.35);
    expect(h2.game.stats.damageTakenBySource.roll ?? 0).toBe(0);

    const h3 = makeWarden(83);
    readyBoss(h3);
    forceAttack(h3, 'roll');
    const b3 = h3.boss;
    const hero3 = h3.game.activeHero();
    const left3 = b3.attackDur - b3.attackT;
    step(h3.game, Math.max(0, left3 - 0.06));
    const pos3 = heroInLine(b3, 1.5);
    hero3.x = pos3.x;
    hero3.z = pos3.z;
    hero3.invuln = 0;
    hero3.dodgeActive = true;
    hero3.dodgeT = 0.01;
    h3.game.god = false;
    step(h3.game, 0.14);
    expect(h3.game.stats.damageTakenBySource.roll ?? 0).toBe(0);
  });

  it('keeps every hit within the balance caps and the phase 3 multiplier at 1.15', () => {
    expect(WARDEN_TUNING.roll.damage).toBeLessThanOrEqual(44);
    expect(WARDEN_TUNING.tailSlam.damage).toBeLessThanOrEqual(40);
    expect(WARDEN_TUNING.spikes.damage).toBeLessThanOrEqual(30);
    expect(WARDEN_TUNING.phase3DamageFactor).toBeCloseTo(1.15, 5);
    expect(WARDEN_TUNING.hp).toBeGreaterThanOrEqual(4600);
  });

  it('keeps every phase 3 warning at 0.55 s or longer and idle gaps at 0.45 s or longer', () => {
    for (const [k, kind] of (['roll', 'tailSlam', 'spikes'] as const).entries()) {
      const h = makeWarden(91 + k * 7);
      readyBoss(h);
      h.boss.phase = 3;
      forceAttack(h, kind, 60);
      expect(h.boss.attackDur).toBeGreaterThanOrEqual(0.549);
    }
    const h = makeWarden(92);
    readyBoss(h);
    forceAttack(h, 'tailSlam');
    const b = h.boss;
    for (let i = 0; i < 60 * 10; i++) {
      h.game.stepFixed(1 / 60);
      if (b.state === 'idle' && b.attackCd > 0) break;
    }
    expect(b.state).toBe('idle');
    expect(b.attackCd).toBeGreaterThanOrEqual(0.43);
  });

  it('roll bounces once in phases 1 and 2, three times in phase 3 with 0.45 s leg telegraphs', () => {
    const h = makeWarden(84);
    readyBoss(h);
    forceAttack(h, 'roll');
    const b = h.boss;
    let teleCount = 1;
    let wasTele = true;
    let minDur = b.attackDur;
    let sawNewLeg = false;
    for (let i = 0; i < 60 * 12; i++) {
      h.game.stepFixed(1 / 60);
      const isTele = b.state === 'telegraph' && b.attackKind === 'roll';
      if (isTele && !wasTele) {
        teleCount++;
        sawNewLeg = true;
        minDur = Math.min(minDur, b.attackDur);
      }
      wasTele = isTele;
      if (teleCount > 1 && b.state === 'recovery') break;
    }
    expect(sawNewLeg).toBe(true);
    expect(teleCount).toBe(2);
    expect(minDur).toBeGreaterThanOrEqual(0.449);

    const h3 = makeWarden(85);
    readyBoss(h3);
    h3.boss.phase = 3;
    forceAttack(h3, 'roll');
    const b3 = h3.boss;
    let teleCount3 = 1;
    let wasTele3 = true;
    for (let i = 0; i < 60 * 20; i++) {
      h3.game.stepFixed(1 / 60);
      const isTele = b3.state === 'telegraph' && b3.attackKind === 'roll';
      if (isTele && !wasTele3) teleCount3++;
      wasTele3 = isTele;
      if (teleCount3 > 1 && b3.state === 'recovery') break;
    }
    expect(teleCount3).toBe(4);
  });

  it('a lit crystal stops the roll and removes all plates', () => {
    const h = makeWarden(86);
    readyBoss(h);
    forceAttack(h, 'roll');
    const b = h.boss;
    const dirX = Math.sin(b.attackDir);
    const dirZ = Math.cos(b.attackDir);
    h.rule.lit = true;
    h.rule.crystalX = b.x + dirX * 4;
    h.rule.crystalZ = b.z + dirZ * 4;
    step(h.game, 1.0);
    expect(b.state).toBe('stunned');
    expect(CAVE_WARDEN.plates!(b)).toEqual({ left: 0, total: 3 });
    expect(CAVE_WARDEN.damageFactor!(h.game, b)).toBe(1);
  });

  it('tail slam telegraphs for at least 0.45 s, hits inside the ring, misses outside, dodges, and calls onHeavySlam', () => {
    const h = makeWarden(91);
    readyBoss(h);
    forceAttack(h, 'tailSlam');
    const b = h.boss;
    expect(b.attackDur).toBeGreaterThanOrEqual(0.449);
    expect(b.attackDur).toBeCloseTo(WARDEN_TUNING.tailSlam.telegraph, 2);
    const hero = h.game.activeHero();
    hero.x = b.x + 3;
    hero.z = b.z;
    hero.invuln = 0;
    h.game.god = false;
    step(h.game, b.attackDur - b.attackT + 0.04);
    expect(h.game.stats.damageTakenBySource.tailSlam).toBe(WARDEN_TUNING.tailSlam.damage);
    expect(h.rule.heavySlams).toBe(1);

    const h2 = makeWarden(92);
    readyBoss(h2);
    forceAttack(h2, 'tailSlam');
    const b2 = h2.boss;
    const hero2 = h2.game.activeHero();
    hero2.x = b2.x + WARDEN_TUNING.tailSlam.radius + 1.5;
    hero2.z = b2.z;
    hero2.invuln = 0;
    h2.game.god = false;
    step(h2.game, b2.attackDur - b2.attackT + 0.04);
    expect(h2.game.stats.damageTakenBySource.tailSlam ?? 0).toBe(0);

    const h3 = makeWarden(93);
    readyBoss(h3);
    forceAttack(h3, 'tailSlam');
    const b3 = h3.boss;
    const hero3 = h3.game.activeHero();
    const left3 = b3.attackDur - b3.attackT;
    step(h3.game, Math.max(0, left3 - 0.06));
    hero3.x = b3.x + 3;
    hero3.z = b3.z;
    hero3.invuln = 0;
    hero3.dodgeActive = true;
    hero3.dodgeT = 0.01;
    h3.game.god = false;
    step(h3.game, 0.12);
    expect(h3.game.stats.damageTakenBySource.tailSlam ?? 0).toBe(0);
    expect(h3.rule.heavySlams).toBe(1);
  });

  it('spikes fan of five lines telegraphs, hits its fan, misses behind, and dodges', () => {
    const h = makeWarden(94);
    readyBoss(h);
    const before = h.vfx.stats.telegraphs;
    forceAttack(h, 'spikes');
    const b = h.boss;
    expect(b.attackDur).toBeGreaterThanOrEqual(0.449);
    expect(h.vfx.stats.telegraphs - before).toBe(WARDEN_TUNING.spikes.count);
    const hero = h.game.activeHero();
    const pos = heroInLine(b, 5);
    hero.x = pos.x;
    hero.z = pos.z;
    hero.invuln = 0;
    h.game.god = false;
    step(h.game, b.attackDur - b.attackT + 0.04);
    expect(h.game.stats.damageTakenBySource.spikes).toBe(WARDEN_TUNING.spikes.damage);

    const h2 = makeWarden(95);
    readyBoss(h2);
    forceAttack(h2, 'spikes');
    const b2 = h2.boss;
    const hero2 = h2.game.activeHero();
    hero2.x = b2.x - Math.sin(b2.attackDir) * 5;
    hero2.z = b2.z - Math.cos(b2.attackDir) * 5;
    hero2.invuln = 0;
    h2.game.god = false;
    step(h2.game, b2.attackDur - b2.attackT + 0.04);
    expect(h2.game.stats.damageTakenBySource.spikes ?? 0).toBe(0);

    const h3 = makeWarden(96);
    readyBoss(h3);
    forceAttack(h3, 'spikes');
    const b3 = h3.boss;
    const hero3 = h3.game.activeHero();
    const left3 = b3.attackDur - b3.attackT;
    step(h3.game, Math.max(0, left3 - 0.06));
    const pos3 = heroInLine(b3, 5);
    hero3.x = pos3.x;
    hero3.z = pos3.z;
    hero3.invuln = 0;
    hero3.dodgeActive = true;
    hero3.dodgeT = 0.01;
    h3.game.god = false;
    step(h3.game, 0.12);
    expect(h3.game.stats.damageTakenBySource.spikes ?? 0).toBe(0);
  });

  it('transitions through all three phases with roar, shockwave, no vine ring, and faster phase 3', () => {
    const h = makeWarden(101);
    const b = h.boss;
    readyBoss(h);
    h.game.god = true;
    type FakeBoss = EnemyState;
    const pingwings = () => h.game.enemies.filter((e: FakeBoss) => !e.isBoss && e.wild === 'pingwing');
    b.hp = b.maxHp * WARDEN_TUNING.phase2At + 1;
    damageEnemy(h.game, b, 3, null, 'test');
    expect(b.phase).toBe(2);
    expect(b.state).toBe('phase');
    step(h.game, 1 / 60);
    expect(b.invulnT).toBeGreaterThan(1.4);
    expect(h.rule.snuffs).toBe(1);
    expect(h.rule.rains).toEqual([{ count: 8, seconds: 6 }]);
    expect(pingwings().length).toBe(2);
    expect(h.game.vineTelegraph).toBeNull();
    expect(h.game.arenaRadius).toBeCloseTo(h.game.arenaBaseRadius, 5);
    expect(damageEnemy(h.game, b, 100, null, 'test')).toBe(0);
    step(h.game, WARDEN_TUNING.transitionTime + 0.25);
    expect(b.state).not.toBe('phase');
    expect(b.phase).toBe(2);
    expect(h.game.vineTelegraph).toBeNull();
    expect(h.game.arenaRadius).toBeCloseTo(h.game.arenaBaseRadius, 5);

    b.invulnT = 0;
    b.state = 'idle';
    b.hp = b.maxHp * WARDEN_TUNING.phase3At + 1;
    damageEnemy(h.game, b, 3, null, 'test');
    expect(b.phase).toBe(3);
    expect(b.state).toBe('phase');
    step(h.game, 1 / 60);
    expect(b.invulnT).toBeGreaterThan(1.4);
    expect(pingwings().length).toBe(2);
    expect(damageEnemy(h.game, b, 100, null, 'test')).toBe(0);
    step(h.game, WARDEN_TUNING.transitionTime + 0.25);
    expect(b.state).not.toBe('phase');
    expect(b.phase).toBe(3);

    forceAttack(h, 'tailSlam');
    expect(b.attackDur).toBeCloseTo(
      Math.max(0.55, WARDEN_TUNING.tailSlam.telegraph * WARDEN_TUNING.phase3TimeFactor),
      2
    );
    expect(b.attackDur).toBeLessThanOrEqual(WARDEN_TUNING.tailSlam.telegraph);
    const hero = h.game.activeHero();
    hero.maxHp = 999;
    hero.hp = 999;
    hero.x = b.x + 3;
    hero.z = b.z;
    hero.invuln = 0;
    h.game.god = false;
    step(h.game, b.attackDur - b.attackT + 0.04);
    expect(h.game.stats.damageTakenBySource.tailSlam).toBeCloseTo(
      WARDEN_TUNING.tailSlam.damage * WARDEN_TUNING.phase3DamageFactor,
      4
    );
  });

  it('is purified at 0 HP, clears adds and ends in victory', () => {
    const h = makeWarden(102);
    const b = h.boss;
    readyBoss(h);
    const add = h.game.spawnEnemy('fernhop', b.x + 4, b.z);
    add.graceT = 0;
    add.hp = 5;
    b.invulnT = 0;
    b.state = 'idle';
    b.hp = 3;
    damageEnemy(h.game, b, 50, null, 'test');
    expect(b.hp).toBe(0);
    expect(b.state).toBe('purified');
    expect(h.game.mode).toBe('victory');
    expect(h.game.enemies.includes(b)).toBe(true);
    expect(h.game.enemies.includes(add)).toBe(false);
    expect(h.game.events.some((e) => e.type === 'bossPurified')).toBe(true);
    expect(h.vfx.stats.burstNames.get('purify') ?? 0).toBeGreaterThan(0);
  });
});
