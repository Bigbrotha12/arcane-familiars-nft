import { describe, expect, it } from 'vitest';
import { Game } from '../sim.ts';
import type { StageDef, StageRule } from '../stages/types.ts';
import { MEADOW } from '../stages/meadow.ts';
import { createInputFrame } from '../entities.ts';
import type { EnemyState, InputFrame } from '../entities.ts';
import type { PlayableId } from '../../core/contracts.ts';
import { HERO_ORDER, TUNING } from '../tuning.ts';
import { damageEnemy } from '../combat.ts';
import { pickSoftLockTarget } from '../targeting.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import type { StubAudio, StubStage, StubVfx, StubWorld } from './stubs.ts';
import { CAVE_WARDEN } from '../caves/warden.ts';
import { geodigEruptsLeft, isBurrowed, pingwingRings, registerCaveFamiliars } from '../caves/enemies.ts';
import { plainStats } from './helpers.ts';

function caveStage(rule?: StageRule): StageDef {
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
    createRule: rule ? () => rule : null,
    moods: { explore: 'caves', boss: 'cavesBoss' },
    music: 'caves',
  };
}

interface Harness {
  game: Game;
  world: StubWorld;
  vfx: StubVfx;
  audio: StubAudio;
  stage: StubStage;
  frame: InputFrame;
}

function makeGame(seed = 1234, islet = 1, rule?: StageRule): Harness {
  registerCaveFamiliars();
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const team: readonly PlayableId[] = HERO_ORDER;
  const game = new Game({ world, vfx, audio, stage }, seed, team, caveStage(rule));
  plainStats(game);
  game.placeAtIslet(islet);
  const frame = createInputFrame();
  game.frame = frame;
  return { game, world, vfx, audio, stage, frame };
}

function step(game: Game, seconds: number, frame?: InputFrame): void {
  const n = Math.max(1, Math.round(seconds / (1 / 60)));
  for (let i = 0; i < n; i++) {
    if (frame) game.frame = frame;
    game.stepFixed(1 / 60);
    if (game.mode !== 'playing') break;
  }
}

function spawnWild(
  h: Harness,
  wild: 'driftshell' | 'geodig' | 'pingwing',
  x: number,
  z: number,
  elite = false
): EnemyState {
  const e = h.game.spawnEnemy(wild, x, z, elite);
  e.graceT = 0;
  e.state = 'circle';
  e.attackCd = 999;
  return e;
}

describe('Cave wild familiars', () => {
  it('registers the three cave familiars idempotently', () => {
    registerCaveFamiliars();
    registerCaveFamiliars();
    const h = makeGame();
    for (const wild of ['driftshell', 'geodig', 'pingwing'] as const) {
      const e = h.game.spawnEnemy(wild, 0, -38);
      expect(e.wild).toBe(wild);
      h.game.addAssist(wild);
    }
  });

  it('Driftshell telegraphs, hits in its line, misses outside it, and ends dizzy after two bounces', () => {
    const h = makeGame(11);
    h.game.god = true;
    h.game.prepareIsletCombat(1);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x + 5;
    hero.z = c.z;
    const e = spawnWild(h, 'driftshell', c.x, c.z);
    e.attackCd = 0;
    step(h.game, 1 / 60);
    expect(e.state).toBe('telegraph');
    expect(e.attackKind).toBe('spin');
    expect(e.attackDur).toBeCloseTo(TUNING.enemies.driftshell.spinTelegraph, 2);
    expect(e.attackDir).toBeCloseTo(Math.PI / 2, 2);
    // hero steps out of the line
    const hpBefore = hero.hp;
    hero.z = c.z + 6;
    step(h.game, TUNING.enemies.driftshell.spinTelegraph + 0.05);
    expect(e.state).toBe('charge');
    let spinTelegraphs = 0;
    let wasTele = e.state === 'telegraph' && e.attackKind === 'spin';
    let stunned = false;
    let stunLeft = 0;
    let minLegDur = Infinity;
    for (let i = 0; i < 60 * 16; i++) {
      h.game.stepFixed(1 / 60);
      const isTele = e.state === 'telegraph' && e.attackKind === 'spin';
      if (isTele && !wasTele) {
        spinTelegraphs++;
        minLegDur = Math.min(minLegDur, e.attackDur);
      }
      wasTele = isTele;
      if (e.state === 'stunned') {
        stunned = true;
        stunLeft = e.stunT;
        break;
      }
    }
    expect(stunned).toBe(true);
    expect(e.anim.name).toBe('stun');
    expect(stunLeft).toBeGreaterThan(2.3);
    expect(stunLeft).toBeLessThanOrEqual(TUNING.enemies.driftshell.dizzyTime);
    expect(spinTelegraphs).toBe(2);
    expect(minLegDur).toBeGreaterThanOrEqual(0.449);
    expect(h.game.stats.damageTakenBySource.spin ?? 0).toBe(0);
    expect(hero.hp).toBe(hpBefore);
  });

  it('Driftshell hits a hero standing in its line and the dodge avoids it', () => {
    const h = makeGame(12);
    h.game.prepareIsletCombat(1);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const e = spawnWild(h, 'driftshell', c.x, c.z + 5);
    e.attackCd = 0;
    step(h.game, 1 / 60);
    expect(e.attackKind).toBe('spin');
    step(h.game, TUNING.enemies.driftshell.spinTelegraph + 0.02);
    expect(e.state).toBe('charge');
    hero.invuln = 0;
    step(h.game, 0.45);
    expect(h.game.stats.damageTakenBySource.spin).toBe(TUNING.enemies.driftshell.spinDamage);
    // dodge through the next one
    const h2 = makeGame(13);
    h2.game.prepareIsletCombat(1);
    const hero2 = h2.game.activeHero();
    hero2.x = c.x;
    hero2.z = c.z;
    const e2 = spawnWild(h2, 'driftshell', c.x, c.z + 2.2);
    e2.attackCd = 0;
    step(h2.game, 1 / 60);
    step(h2.game, TUNING.enemies.driftshell.spinTelegraph + 0.02);
    expect(e2.state).toBe('charge');
    hero2.invuln = 0;
    hero2.dodgeActive = true;
    hero2.dodgeT = 0.01;
    step(h2.game, 0.2);
    expect(h2.game.stats.damageTakenBySource.spin ?? 0).toBe(0);
  });

  it('Driftshell bounces off a lit crystal and elite Driftshell bounces four times', () => {
    const crystal = { x: 0, z: 0 };
    const rule = {
      reset(): void {},
      update(): void {},
      onPerfectDodge(): void {},
      onArenaCleared(): void {},
      litCrystalAt(x: number, z: number, r: number): boolean {
        return Math.hypot(x - crystal.x, z - crystal.z) <= r;
      },
    } as StageRule;
    const h = makeGame(14, 1, rule);
    h.game.god = true;
    h.game.prepareIsletCombat(1);
    const c = h.game.isletCenter(1);
    crystal.x = c.x + 3;
    crystal.z = c.z;
    const hero = h.game.activeHero();
    hero.x = c.x + 6;
    hero.z = c.z;
    const e = spawnWild(h, 'driftshell', c.x, c.z);
    e.attackCd = 0;
    step(h.game, 1 / 60);
    expect(e.state).toBe('telegraph');
    let sawBounceTele = false;
    for (let i = 0; i < 60 * 4; i++) {
      h.game.stepFixed(1 / 60);
      if (e.state === 'telegraph' && e.attackKind === 'spin' && e.attackT < 0.05 && i > 2) {
        sawBounceTele = true;
        expect(e.x).toBeLessThan(c.x + 5);
        expect(e.x).toBeGreaterThan(c.x + 1);
        break;
      }
    }
    expect(sawBounceTele).toBe(true);

    const h2 = makeGame(15);
    h2.game.god = true;
    h2.game.prepareIsletCombat(1);
    const hero2 = h2.game.activeHero();
    hero2.x = c.x + 5;
    hero2.z = c.z;
    const elite = spawnWild(h2, 'driftshell', c.x, c.z, true);
    elite.attackCd = 0;
    let teleCount = 0;
    let wasTele = false;
    let stunned = false;
    for (let i = 0; i < 60 * 20; i++) {
      h2.game.stepFixed(1 / 60);
      const isTele = elite.state === 'telegraph' && elite.attackKind === 'spin';
      if (isTele && !wasTele) teleCount++;
      wasTele = isTele;
      if (elite.state === 'stunned') {
        stunned = true;
        break;
      }
    }
    expect(stunned).toBe(true);
    expect(teleCount).toBe(5);
  });

  it('Geodig burrows untargetable and untouchable for at most 1.6 s, telegraphs 0.6 s, erupts and throws four shards', () => {
    const h = makeGame(21);
    h.game.prepareIsletCombat(1);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const e = spawnWild(h, 'geodig', c.x + 4, c.z);
    e.attackCd = 0;
    step(h.game, 1 / 60);
    expect(e.state).toBe('charge');
    expect(e.attackKind).toBe('burrow');
    expect(isBurrowed(e)).toBe(true);
    expect(e.tokenHeld).toBe(true);
    expect(e.graceT).toBeGreaterThan(0);
    const hpBefore = e.hp;
    expect(damageEnemy(h.game, e, 30, 'fire', 'test', { heroHit: true })).toBe(0);
    expect(e.hp).toBe(hpBefore);
    expect(
      pickSoftLockTarget(h.game.enemies, {
        heroX: hero.x,
        heroZ: hero.z,
        preferredYaw: 0,
        moving: false,
        range: 12,
      })
    ).toBeNull();
    let burrowTime = 0;
    let eruptDur = 0;
    let sawTelegraph = false;
    for (let i = 0; i < 60 * 4; i++) {
      h.game.stepFixed(1 / 60);
      if (e.state === 'charge' && e.attackKind === 'burrow') burrowTime += 1 / 60;
      if (e.state === 'telegraph' && e.attackKind === 'erupt') {
        sawTelegraph = true;
        eruptDur = e.attackDur;
        break;
      }
    }
    expect(sawTelegraph).toBe(true);
    expect(burrowTime).toBeLessThanOrEqual(TUNING.enemies.geodig.burrowTime + 0.05);
    expect(eruptDur).toBeCloseTo(TUNING.enemies.geodig.eruptTelegraph, 2);
    expect(isBurrowed(e)).toBe(false);
    expect(e.graceT).toBe(0);
    const lock = pickSoftLockTarget(h.game.enemies, {
      heroX: hero.x,
      heroZ: hero.z,
      preferredYaw: 0,
      moving: false,
      range: 12,
    });
    expect(lock).toBe(e);
    // step out before the eruption
    hero.x = e.attackX + 4;
    hero.z = e.attackZ;
    const projBefore = h.vfx.stats.projectiles;
    const hpBeforeEr = hero.hp;
    step(h.game, eruptDur + 0.05);
    expect(h.game.stats.damageTakenBySource.erupt ?? 0).toBe(0);
    expect(hero.hp).toBe(hpBeforeEr);
    expect(h.vfx.stats.projectiles - projBefore).toBe(TUNING.enemies.geodig.shardCount);
  });

  it('Geodig eruption hits inside its circle, misses outside, and the dodge avoids it', () => {
    for (const mode of ['hit', 'miss', 'dodge'] as const) {
      const h = makeGame(22);
      h.game.prepareIsletCombat(1);
      const c = h.game.isletCenter(1);
      const hero = h.game.activeHero();
      hero.x = c.x;
      hero.z = c.z;
      const e = spawnWild(h, 'geodig', c.x + 3.5, c.z);
      e.attackCd = 0;
      step(h.game, 1 / 60);
      for (let i = 0; i < 60 * 4; i++) {
        h.game.stepFixed(1 / 60);
        if (e.state === 'telegraph' && e.attackKind === 'erupt') break;
      }
      expect(e.state).toBe('telegraph');
      if (mode === 'hit') {
        hero.x = e.attackX;
        hero.z = e.attackZ;
        hero.invuln = 0;
        step(h.game, e.attackDur - e.attackT + 0.03);
        expect(h.game.stats.damageTakenBySource.erupt).toBe(TUNING.enemies.geodig.eruptDamage);
      } else if (mode === 'miss') {
        hero.x = e.attackX + TUNING.enemies.geodig.eruptRadius + 1.2;
        hero.z = e.attackZ;
        hero.invuln = 0;
        step(h.game, e.attackDur - e.attackT + 0.03);
        expect(h.game.stats.damageTakenBySource.erupt ?? 0).toBe(0);
      } else {
        hero.x = e.attackX;
        hero.z = e.attackZ;
        hero.invuln = 0;
        step(h.game, Math.max(0, e.attackDur - e.attackT - 0.12));
        hero.dodgeActive = true;
        hero.dodgeT = 0.01;
        step(h.game, 0.2);
        expect(h.game.stats.damageTakenBySource.erupt ?? 0).toBe(0);
      }
    }
  });

  it('elite Geodig erupts twice in a row', () => {
    const h = makeGame(23);
    h.game.god = true;
    h.game.prepareIsletCombat(1);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const e = spawnWild(h, 'geodig', c.x + 4, c.z, true);
    e.attackCd = 0;
    const projBefore = h.vfx.stats.projectiles;
    let eruptTelegraphs = 0;
    let lastSeq = -1;
    let finished = false;
    for (let i = 0; i < 60 * 8; i++) {
      h.game.stepFixed(1 / 60);
      const isTele = e.state === 'telegraph' && e.attackKind === 'erupt';
      if (isTele && e.attackSeq !== lastSeq) {
        eruptTelegraphs++;
        lastSeq = e.attackSeq;
      }
      if (eruptTelegraphs > 0 && e.state !== 'telegraph' && e.state !== 'charge' && !e.tokenHeld) {
        finished = true;
        break;
      }
    }
    expect(finished).toBe(true);
    expect(eruptTelegraphs).toBe(2);
    expect(h.vfx.stats.projectiles - projBefore).toBe(TUNING.enemies.geodig.shardCount * 2);
    expect(geodigEruptsLeft(e)).toBe(0);
  });

  it('Pingwing sound ring hits only its expanding edge, stops at 7 m, and can be dodged through', () => {
    const h = makeGame(31);
    h.game.prepareIsletCombat(1);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x + 4;
    hero.z = c.z;
    const e = spawnWild(h, 'pingwing', c.x, c.z);
    e.attackCd = 0;
    step(h.game, 1 / 60);
    expect(e.attackKind).toBe('ring');
    expect(e.attackDur).toBeCloseTo(TUNING.enemies.pingwing.ringTelegraph, 2);
    const left = e.attackDur - e.attackT;
    step(h.game, left + 0.02);
    expect(e.state).toBe('charge');
    expect(e.attackKind).toBe('ring');
    const rings = pingwingRings(e);
    expect(rings).not.toBeNull();
    // the ring is still small and far from the hero
    hero.invuln = 0;
    step(h.game, 0.25);
    expect(h.game.stats.damageTakenBySource.ring ?? 0).toBe(0);
    step(h.game, 0.3);
    expect(h.game.stats.damageTakenBySource.ring).toBe(TUNING.enemies.pingwing.ringDamage);
    step(h.game, 1.0);
    expect(pingwingRings(e)).toBeNull();

    const h2 = makeGame(32);
    h2.game.prepareIsletCombat(1);
    const hero2 = h2.game.activeHero();
    hero2.x = c.x + 3;
    hero2.z = c.z;
    const e2 = spawnWild(h2, 'pingwing', c.x, c.z);
    e2.attackCd = 0;
    step(h2.game, 1 / 60);
    step(h2.game, e2.attackDur - e2.attackT + 0.02);
    hero2.invuln = 0;
    step(h2.game, 0.2);
    hero2.dodgeActive = true;
    hero2.dodgeT = 0.01;
    step(h2.game, 0.25);
    expect(h2.game.stats.damageTakenBySource.ring ?? 0).toBe(0);

    const h3 = makeGame(33);
    h3.game.god = true;
    h3.game.prepareIsletCombat(1);
    const hero3 = h3.game.activeHero();
    hero3.x = c.x + 5;
    hero3.z = c.z;
    const e3 = spawnWild(h3, 'pingwing', c.x, c.z, true);
    e3.attackCd = 0;
    step(h3.game, 1 / 60);
    step(h3.game, e3.attackDur - e3.attackT + 0.02);
    const slots = pingwingRings(e3);
    expect(slots).not.toBeNull();
    const startR0 = slots![0]!.r;
    const startR1 = slots![1]!.r;
    step(h3.game, 0.2);
    const after = pingwingRings(e3)!;
    expect(after[0]!.r).toBeGreaterThan(startR0);
    expect(after[1]!.r).toBeCloseTo(startR1, 3);
    step(h3.game, 0.4);
    const after2 = pingwingRings(e3)!;
    expect(after2[1]!.r).toBeGreaterThan(0);
  });

  it('Pingwing swoops through a line, misses off the line, and the dodge avoids it', () => {
    const c = { x: 0, z: -38 };
    const h = makeGame(41);
    h.game.prepareIsletCombat(1);
    c.x = h.game.isletCenter(1).x;
    c.z = h.game.isletCenter(1).z;
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const e = spawnWild(h, 'pingwing', c.x + 11, c.z);
    e.attackCd = 0;
    step(h.game, 1 / 60);
    expect(e.state).toBe('telegraph');
    expect(e.attackKind).toBe('swoop');
    expect(e.attackDur).toBeCloseTo(TUNING.enemies.pingwing.swoopTelegraph, 2);
    const dirX = Math.sin(e.attackDir);
    const dirZ = Math.cos(e.attackDir);
    hero.x = e.x + dirX * 5;
    hero.z = e.z + dirZ * 5;
    hero.invuln = 0;
    step(h.game, e.attackDur - e.attackT + 0.02);
    expect(e.state).toBe('charge');
    step(h.game, 0.5);
    expect(h.game.stats.damageTakenBySource.swoop).toBe(TUNING.enemies.pingwing.swoopDamage);
    expect((hero.x - e.x) * dirX + (hero.z - e.z) * dirZ).toBeLessThan(-2);

    const h2 = makeGame(42);
    h2.game.prepareIsletCombat(1);
    const hero2 = h2.game.activeHero();
    hero2.x = c.x;
    hero2.z = c.z;
    const e2 = spawnWild(h2, 'pingwing', c.x + 11, c.z);
    e2.attackCd = 0;
    step(h2.game, 1 / 60);
    const d2x = Math.sin(e2.attackDir);
    const d2z = Math.cos(e2.attackDir);
    hero2.x = e2.x + d2x * 5 - d2z * 4;
    hero2.z = e2.z + d2z * 5 + d2x * 4;
    hero2.invuln = 0;
    step(h2.game, e2.attackDur - e2.attackT + 0.02 + 0.5);
    expect(h2.game.stats.damageTakenBySource.swoop ?? 0).toBe(0);

    const h3 = makeGame(43);
    h3.game.prepareIsletCombat(1);
    const hero3 = h3.game.activeHero();
    hero3.x = c.x;
    hero3.z = c.z;
    const e3 = spawnWild(h3, 'pingwing', c.x + 11, c.z);
    e3.attackCd = 0;
    step(h3.game, 1 / 60);
    const d3x = Math.sin(e3.attackDir);
    const d3z = Math.cos(e3.attackDir);
    hero3.x = e3.x + d3x * 2;
    hero3.z = e3.z + d3z * 2;
    hero3.invuln = 0;
    step(h3.game, e3.attackDur - e3.attackT + 0.02);
    hero3.dodgeActive = true;
    hero3.dodgeT = 0.01;
    step(h3.game, 0.2);
    expect(h3.game.stats.damageTakenBySource.swoop ?? 0).toBe(0);
  });
});
