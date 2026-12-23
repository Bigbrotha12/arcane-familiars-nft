import { describe, expect, it } from 'vitest';
import { Game } from '../sim.ts';
import type { StageDef } from '../stages/types.ts';
import { MEADOW } from '../stages/meadow.ts';
import { createInputFrame } from '../entities.ts';
import type { EnemyState, InputFrame } from '../entities.ts';
import type { PlayableId } from '../../core/contracts.ts';
import { HERO_ORDER, TUNING } from '../tuning.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import type { StubVfx } from './stubs.ts';
import { CAVE_WARDEN } from '../caves/warden.ts';
import { registerCaveFamiliars } from '../caves/enemies.ts';

function caveStage(): StageDef {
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
    createRule: null,
    moods: { explore: 'caves', boss: 'cavesBoss' },
    music: 'caves',
  };
}

interface Harness {
  game: Game;
  vfx: StubVfx;
  frame: InputFrame;
}

function makeGame(seed = 1234, islet = 1): Harness {
  registerCaveFamiliars();
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const team: readonly PlayableId[] = HERO_ORDER;
  const game = new Game({ world, vfx, audio, stage }, seed, team, caveStage());
  game.placeAtIslet(islet);
  const frame = createInputFrame();
  game.frame = frame;
  return { game, vfx, frame };
}

function step(game: Game, seconds: number): void {
  const n = Math.max(1, Math.round(seconds / (1 / 60)));
  for (let i = 0; i < n; i++) game.stepFixed(1 / 60);
}

function dummy(game: Game, x: number, z: number, hp = 200): EnemyState {
  const e = game.spawnEnemy('fernhop', x, z);
  e.graceT = 0;
  e.hp = hp;
  e.maxHp = hp;
  e.waverUsed = true;
  e.state = 'stunned';
  e.stunT = 999;
  e.attackCd = 999;
  return e;
}

describe('Cave familiar allies', () => {
  it('Driftshell ally spins through its target for the tuning damage and scales with level', () => {
    const h = makeGame(51);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const e = dummy(h.game, c.x + 3, c.z);
    h.game.addAssist('driftshell');
    const a = h.game.assists[0]!;
    expect(a.wild).toBe('driftshell');
    a.x = c.x + 1;
    a.z = c.z;
    a.attackCd = 0;
    step(h.game, 0.6);
    expect(e.hp).toBeCloseTo(200 - TUNING.assist.driftshell.damage, 4);
    expect(h.game.stats.damageBySource.assist).toBeCloseTo(TUNING.assist.driftshell.damage, 4);
    expect(h.vfx.stats.lastNumberStyle).toBe('allyDriftshell');
    expect(a.attackCd).toBeGreaterThan(0);
  });

  it('Driftshell ally level 2 deals 25% more damage', () => {
    const h = makeGame(52);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const e = dummy(h.game, c.x + 3, c.z);
    h.game.addAssist('driftshell');
    h.game.addAssist('driftshell');
    const a = h.game.assists[0]!;
    expect(a.level).toBe(2);
    a.x = c.x + 1;
    a.z = c.z;
    a.attackCd = 0;
    step(h.game, 0.6);
    expect(e.hp).toBeCloseTo(200 - TUNING.assist.driftshell.damage * TUNING.assist.levelDamageScale, 4);
  });

  it('Geodig ally telegraphs and erupts under its target', () => {
    const h = makeGame(53);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const e = dummy(h.game, c.x + 3, c.z);
    h.game.addAssist('geodig');
    const a = h.game.assists[0]!;
    expect(a.wild).toBe('geodig');
    a.x = c.x + 1;
    a.z = c.z;
    a.attackCd = 0;
    const teleBefore = h.vfx.stats.telegraphs;
    step(h.game, 1 / 60);
    expect(h.vfx.stats.telegraphs).toBe(teleBefore + 1);
    expect(e.hp).toBe(200);
    step(h.game, 0.45);
    expect(e.hp).toBeCloseTo(200 - TUNING.assist.geodig.damage, 4);
    expect(h.game.stats.damageBySource.assist).toBeCloseTo(TUNING.assist.geodig.damage, 4);
    expect(h.vfx.stats.lastNumberStyle).toBe('allyGeodig');
  });

  it('Pingwing ally sound ring damages and marks nearby enemies with wind', () => {
    const h = makeGame(54);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const near1 = dummy(h.game, c.x + 3, c.z);
    const near2 = dummy(h.game, c.x + 4, c.z + 1);
    const far = dummy(h.game, c.x + 12, c.z);
    h.game.addAssist('pingwing');
    const a = h.game.assists[0]!;
    expect(a.wild).toBe('pingwing');
    a.x = c.x + 1;
    a.z = c.z;
    a.attackCd = 0;
    step(h.game, 1 / 60);
    const dmg = TUNING.assist.pingwing.damage;
    expect(near1.hp).toBeCloseTo(200 - dmg, 4);
    expect(near2.hp).toBeCloseTo(200 - dmg, 4);
    expect(far.hp).toBe(200);
    expect(near1.mark).toBe('wind');
    expect(near2.mark).toBe('wind');
    expect(near1.markT).toBeGreaterThan(0);
    expect(far.mark).toBeNull();
    expect(h.vfx.stats.lastNumberStyle).toBe('allyPingwing');
  });
});
