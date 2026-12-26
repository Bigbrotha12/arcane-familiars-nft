import { describe, expect, it } from 'vitest';
import type { TelegraphShape } from '../../core/contracts.ts';
import { createInputFrame } from '../entities.ts';
import type { EnemyState, InputFrame } from '../entities.ts';
import { Game } from '../sim.ts';
import type { StageDef, StageRule } from '../stages/types.ts';
import { MEADOW } from '../stages/meadow.ts';
import { HERO_ORDER, TUNING } from '../tuning.ts';
import { cancelEnemyAttack, damageEnemy, releaseToken } from '../combat.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import type { StubAudio, StubVfx } from './stubs.ts';
import { FROST_ISLETS } from '../../world/frost/layout.ts';
import { registerFrostWilds, mammossBallView } from '../frost/enemies.ts';
import { FROST_QUEEN } from '../frost/queen.ts';
import { FROST } from '../stages/frost.ts';
import { createFrostRule } from '../frost/rule.ts';
import type {
  BlockView,
  FrostRuleLike,
  QueenStruckKind,
  QueenStruckListener,
  SentinelWakeListener,
  SighView,
  SnowmanView,
  WallView,
} from '../frost/shared.ts';
import { plainStats } from './helpers.ts';

class FakeFrostRule implements StageRule, FrostRuleLike {
  blocks: BlockView[] = [];
  sigh: SighView = { state: 'idle', t: 0, dirX: 0, dirZ: 0, strength: 0, ice: 0 };
  wall: WallView = { state: 'whole', t: 0 };
  snowman: SnowmanView = { present: false, x: 0, z: 0, radius: 0.8, respawnT: 0 };
  struck: QueenStruckListener[] = [];
  wake: SentinelWakeListener[] = [];
  raised: { n: number; x: number; z: number }[] = [];
  sighs: { dirX: number; dirZ: number }[] = [];
  clearedSentinels = 0;
  clearedSigh = 0;
  nextId = -1;

  reset(): void {}
  update(): void {}

  freezeEnemy(game: Game, e: EnemyState, seconds?: number): boolean {
    const s = e.state as string;
    if (e.isBoss || e.wavering || e.graceT > 0 || s === 'dead' || s === 'purified' || s === 'spawn' || s === 'frozen')
      return false;
    cancelEnemyAttack(game, e);
    releaseToken(game, e);
    e.state = 'frozen';
    e.stateT = seconds ?? 4;
    return true;
  }

  addFrost(): number {
    return 0;
  }

  blockAt(): BlockView | null {
    return null;
  }

  launchBlock(): boolean {
    return false;
  }

  raiseSentinels(game: Game, n: number, cx: number, cz: number): BlockView[] {
    this.raised.push({ n, x: cx, z: cz });
    const out: BlockView[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.4;
      const b: BlockView = {
        id: this.nextId--,
        kind: 'sentinel',
        enemyId: 0,
        x: cx + Math.sin(a) * 6,
        z: cz + Math.cos(a) * 6,
        radius: 0.8,
        state: 'rest',
        vx: 0,
        vz: 0,
        t: 0,
        left: 1,
        cracks: 0,
        travelled: 0,
        hits: 0,
      };
      this.blocks.push(b);
      out.push(b);
    }
    void game;
    return out;
  }

  startSigh(game: Game, dirX: number, dirZ: number): void {
    this.sigh.state = 'warn';
    this.sigh.t = 0;
    this.sigh.dirX = dirX;
    this.sigh.dirZ = dirZ;
    this.sighs.push({ dirX, dirZ });
    void game;
  }

  clearSentinels(): void {
    this.blocks = this.blocks.filter((b) => b.kind !== 'sentinel');
    this.clearedSentinels++;
  }

  clearSigh(): void {
    this.sigh.state = 'idle';
    this.sigh.t = 0;
    this.clearedSigh++;
  }

  onQueenStruck(listener: QueenStruckListener): () => void {
    this.struck.push(listener);
    return () => {
      const i = this.struck.indexOf(listener);
      if (i >= 0) this.struck.splice(i, 1);
    };
  }

  onSentinelWake(listener: SentinelWakeListener): () => void {
    this.wake.push(listener);
    return () => {
      const i = this.wake.indexOf(listener);
      if (i >= 0) this.wake.splice(i, 1);
    };
  }

  emitStruck(game: Game, kind: QueenStruckKind, x = 0, z = 0): void {
    for (const l of this.struck.slice()) l(game, kind, x, z);
  }

  emitWake(game: Game, block: BlockView): void {
    for (const l of this.wake.slice()) l(game, block);
  }
}

interface Harness {
  game: Game;
  vfx: StubVfx;
  audio: StubAudio;
  frame: InputFrame;
  rule: FakeFrostRule;
  shapes: TelegraphShape[];
}

function frostStage(rule: FakeFrostRule): StageDef {
  return {
    ...MEADOW,
    id: 'frost',
    name: 'Test Frost',
    next: null,
    layout: FROST_ISLETS as unknown as StageDef['layout'],
    wilds: ['glinthare', 'hushowl', 'mammoss'],
    enemyHpMul: 1,
    boss: FROST_QUEEN,
    crystals: { kind: 'pickup', perIslet: [0, 0, 0, 0, 0] },
    lighting: 'frost',
    startLit: true,
    startPuddles: false,
    boons: [],
    createRule: () => rule,
    moods: { explore: 'frost', boss: 'frostBoss' },
    music: 'frost',
  };
}

function makeGame(seed = 11, islet = 1): Harness {
  registerFrostWilds();
  const world = createStubWorld({ layout: FROST_ISLETS });
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const rule = new FakeFrostRule();
  const game = new Game({ world, vfx, audio, stage }, seed, HERO_ORDER, frostStage(rule));
  plainStats(game);
  game.placeAtIslet(islet);
  const frame = createInputFrame();
  game.frame = frame;
  const shapes: TelegraphShape[] = [];
  const orig = vfx.telegraph.bind(vfx);
  vfx.telegraph = (shape: TelegraphShape, hostile: boolean, color?: number) => {
    shapes.push(shape);
    return orig(shape, hostile, color);
  };
  return { game, vfx, audio, frame, rule, shapes };
}

function step(game: Game, seconds: number): void {
  const n = Math.max(1, Math.round(seconds / (1 / 60)));
  for (let i = 0; i < n; i++) {
    game.stepFixed(1 / 60);
    if (game.mode !== 'playing') break;
  }
}

function spawnWild(game: Game, wild: 'glinthare' | 'hushowl' | 'mammoss', x: number, z: number): EnemyState {
  const e = game.spawnEnemy(wild, x, z);
  e.graceT = 0;
  e.state = 'circle';
  e.attackCd = 0;
  return e;
}

function dummy(game: Game, x: number, z: number, hp = 400): EnemyState {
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

function circles(shapes: TelegraphShape[]): { x: number; z: number; radius: number }[] {
  return shapes.filter((s): s is { kind: 'circle'; x: number; z: number; radius: number } => s.kind === 'circle');
}

describe('Frost wild familiars', () => {
  it('registers the three frost familiars as wilds and allies', () => {
    registerFrostWilds();
    registerFrostWilds();
    const h = makeGame(101);
    for (const wild of ['glinthare', 'hushowl', 'mammoss'] as const) {
      const e = h.game.spawnEnemy(wild, h.game.isletCenter(1).x + 5, h.game.isletCenter(1).z);
      expect(e.wild).toBe(wild);
      h.game.addAssist(wild);
      expect(h.game.assists[0]!.wild).toBe(wild);
    }
  });

  it('Glinthare shows all three landing spots at once in a zigzag and each bound hurts only where it lands', () => {
    const h = makeGame(111);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const T = TUNING.enemies.glinthare;
    const e = spawnWild(h.game, 'glinthare', c.x + 5, c.z);
    step(h.game, 1 / 60);
    expect(e.state).toBe('charge');
    expect(e.attackKind).toBe('bound');
    expect(h.vfx.stats.activeTelegraphs).toBe(3);
    expect(h.shapes).toHaveLength(3);
    const cs = circles(h.shapes);
    expect(cs).toHaveLength(3);
    for (const s of cs) expect(s.radius).toBeCloseTo(T.boundRadius, 5);
    // Last spot is on the hero; the first two zigzag to either side before it.
    expect(cs[2]!.x).toBeCloseTo(c.x, 4);
    expect(cs[2]!.z).toBeCloseTo(c.z, 4);
    const n1 = cs[0]!.z - c.z;
    const n2 = cs[1]!.z - c.z;
    expect(Math.sign(n1)).toBe(-Math.sign(n2));
    expect(Math.abs(n1)).toBeGreaterThan(0.8);
    expect(Math.abs(n2)).toBeGreaterThan(0.8);
    expect(cs[0]!.x).toBeGreaterThan(c.x);
    expect(cs[1]!.x).toBeGreaterThan(c.x);
    expect(cs[0]!.x - c.x).toBeGreaterThan(cs[1]!.x - c.x);

    // Stand on the second spot: only the second bound hurts, once.
    hero.x = cs[1]!.x;
    hero.z = cs[1]!.z;
    hero.invuln = 0;
    const t1 = T.boundTelegraph;
    const gap = T.boundGap;
    step(h.game, t1 - 0.05);
    expect(h.game.stats.damageTakenBySource.bound ?? 0).toBe(0);
    step(h.game, gap + 0.08);
    expect(h.game.stats.damageTakenBySource.bound).toBe(T.boundDamage);
    hero.invuln = 0;
    step(h.game, gap + 0.23);
    expect(h.game.stats.damageTakenBySource.bound).toBe(T.boundDamage);
    expect(e.state).toBe('recovery');
    expect(e.attackKind).toBeNull();
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    expect(e.tokenHeld).toBe(false);
    expect(e.stateT).toBeGreaterThan(T.restTime - 0.4);
    expect(e.stateT).toBeLessThanOrEqual(T.restTime + 0.01);
    for (let i = 0; i < 200 && e.state === 'recovery'; i++) h.game.stepFixed(1 / 60);
    expect(e.state).toBe('circle');
    expect(e.attackCd).toBeGreaterThan(T.attackCooldown - 0.05);
    expect(e.attackCd).toBeLessThanOrEqual(T.attackCooldown);
  });

  it('Glinthare misses a hero outside every circle and a dodge avoids a bound', () => {
    const h = makeGame(112);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const T = TUNING.enemies.glinthare;
    spawnWild(h.game, 'glinthare', c.x + 5, c.z);
    step(h.game, 1 / 60);
    hero.x = c.x;
    hero.z = c.z + T.boundRadius + hero.radius * 0.5 + 0.5;
    hero.invuln = 0;
    step(h.game, 1.6);
    expect(h.game.stats.damageTakenBySource.bound ?? 0).toBe(0);

    const h2 = makeGame(113);
    const c2 = h2.game.isletCenter(1);
    const hero2 = h2.game.activeHero();
    hero2.x = c2.x;
    hero2.z = c2.z;
    const e2 = spawnWild(h2.game, 'glinthare', c2.x + 5, c2.z);
    step(h2.game, 1 / 60);
    step(h2.game, e2.attackDur - e2.attackT - 0.1);
    hero2.invuln = 0;
    hero2.dodgeActive = true;
    hero2.dodgeT = 0.01;
    step(h2.game, 0.14);
    expect(h2.game.stats.damageTakenBySource.bound ?? 0).toBe(0);
  });

  it('freezing a Glinthare cancels its bounds, all three warnings and gives back its token', () => {
    const h = makeGame(114);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const e = spawnWild(h.game, 'glinthare', c.x + 5, c.z);
    step(h.game, 1 / 60);
    step(h.game, 0.2);
    expect(h.vfx.stats.activeTelegraphs).toBe(3);
    expect(e.tokenHeld).toBe(true);
    expect(h.rule.freezeEnemy(h.game, e)).toBe(true);
    expect(e.state).toBe('frozen');
    expect(e.telegraph).toBeNull();
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    expect(e.tokenHeld).toBe(false);
    expect(h.game.tokenHolders.size).toBe(0);
    expect(e.attackKind).toBeNull();
    // Thawing leaves no stale warning behind.
    e.attackCd = 99;
    e.state = 'circle';
    step(h.game, 0.1);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    expect(e.state).toBe('circle');
  });

  it('Hushowl is untouchable while up, its shadow follows then locks for 0.5 s and dives exactly there', () => {
    const h = makeGame(121);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const T = TUNING.enemies.hushowl;
    const e = spawnWild(h.game, 'hushowl', c.x + 5, c.z);
    step(h.game, 1 / 60);
    expect(e.state).toBe('charge');
    expect(e.attackKind).toBe('dive');
    expect(h.shapes).toHaveLength(1);
    const first = h.shapes[0] as { kind: 'circle'; x: number; z: number; radius: number };
    expect(first.kind).toBe('circle');
    expect(first.x).toBeCloseTo(c.x, 4);
    expect(first.z).toBeCloseTo(c.z, 4);
    expect(first.radius).toBeCloseTo(T.diveRadius, 5);
    expect(e.graceT).toBeGreaterThan(T.shadowTime);
    expect(e.graceT).toBeLessThanOrEqual(2.2);
    // Nothing can hit it while it is up.
    const hp0 = e.hp;
    expect(damageEnemy(h.game, e, 50, null, 'test', { silentNumber: true, silentSound: true })).toBe(0);
    expect(e.hp).toBe(hp0);
    expect(h.rule.freezeEnemy(h.game, e)).toBe(false);
    expect(e.state).toBe('charge');

    // Shadow follows the hero during shadowTime.
    const lockX = c.x + 2;
    let upFrames = 1;
    let landed = false;
    let lastFollowShape: TelegraphShape | null = null;
    for (let i = 0; i < 200 && !landed; i++) {
      if (i === T.shadowTime * 60 - 8) hero.x = lockX;
      if (i === T.shadowTime * 60 + 4) hero.x = c.x + 8;
      const before = h.shapes.length;
      h.game.stepFixed(1 / 60);
      upFrames++;
      if (h.shapes.length > before) lastFollowShape = h.shapes[h.shapes.length - 1]!;
      if (e.state !== 'charge') landed = true;
    }
    expect(landed).toBe(true);
    // The last shadow drawn while chasing was on the hero.
    const lf = lastFollowShape as unknown as { kind: string; x: number; z: number };
    expect(lf.kind).toBe('circle');
    expect(lf.x).toBeCloseTo(lockX, 3);
    expect(lf.z).toBeCloseTo(c.z, 3);
    // It dives where the shadow locked, not where the hero ran to.
    expect(e.x).toBeCloseTo(lockX, 3);
    expect(e.z).toBeCloseTo(c.z, 3);
    expect(e.y).toBe(0);
    expect(upFrames / 60).toBeLessThanOrEqual(2.2);
    expect(upFrames / 60).toBeGreaterThan(T.shadowTime + T.lockTime - 0.1);
    expect(h.game.stats.damageTakenBySource.dive ?? 0).toBe(0);
    expect(e.state).toBe('recovery');
    expect(e.stateT).toBeGreaterThan(T.dazeTime - 0.05);
    expect(e.stateT).toBeLessThanOrEqual(T.dazeTime);
    expect(e.anim.name).toBe('stun');
    expect(e.telegraph).toBeNull();
    expect(e.graceT).toBe(0);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    // Dazed on the ground and now hittable and freezable.
    expect(damageEnemy(h.game, e, 10, null, 'test', { silentNumber: true, silentSound: true })).toBe(10);
    expect(h.rule.freezeEnemy(h.game, e)).toBe(true);
    expect(e.state).toBe('frozen');
    expect(e.y).toBe(0);
  });

  it('Hushowl hits exactly its locked circle for 18 and a dodge avoids the dive', () => {
    const h = makeGame(122);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const T = TUNING.enemies.hushowl;
    const e = spawnWild(h.game, 'hushowl', c.x + 5, c.z);
    step(h.game, 1 / 60);
    step(h.game, T.shadowTime + T.lockTime - 0.1);
    hero.invuln = 0;
    step(h.game, 0.2);
    expect(h.game.stats.damageTakenBySource.dive).toBe(T.diveDamage);
    expect(e.state).toBe('recovery');

    const h2 = makeGame(123);
    const c2 = h2.game.isletCenter(1);
    const hero2 = h2.game.activeHero();
    hero2.x = c2.x;
    hero2.z = c2.z;
    const e2 = spawnWild(h2.game, 'hushowl', c2.x + 5, c2.z);
    step(h2.game, 1 / 60);
    step(h2.game, T.shadowTime + T.lockTime - 0.12);
    hero2.invuln = 0;
    hero2.dodgeActive = true;
    hero2.dodgeT = 0.01;
    step(h2.game, 0.14);
    expect(h2.game.stats.damageTakenBySource.dive ?? 0).toBe(0);
    expect(e2.state).toBe('recovery');
  });

  it('Mammoss marks a 1.2 s line, rolls its ball at ballSpeed and hits the hero once for 17', () => {
    const h = makeGame(131);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const T = TUNING.enemies.mammoss;
    const e = spawnWild(h.game, 'mammoss', c.x + 7, c.z);
    step(h.game, 1 / 60);
    expect(e.state).toBe('telegraph');
    expect(e.attackKind).toBe('roll');
    expect(e.attackDur).toBeCloseTo(T.rollTime, 5);
    const line = h.shapes[0] as { kind: string; x: number; z: number; dir: number; length: number; width: number };
    expect(line.kind).toBe('line');
    expect(line.length).toBeCloseTo(T.ballLength, 5);
    expect(line.width).toBeCloseTo(T.ballWidth, 5);
    expect(line.x).toBeCloseTo(e.x, 3);
    expect(line.z).toBeCloseTo(e.z, 3);
    expect(Math.sin(line.dir)).toBeCloseTo(-1, 2);
    expect(Math.cos(line.dir)).toBeCloseTo(0, 2);

    step(h.game, T.rollTime - 0.05);
    expect(e.state).toBe('telegraph');
    step(h.game, 0.08);
    expect(e.state).toBe('charge');
    expect(e.attackKind).toBe('roll');
    const b0 = { ...mammossBallView(e)! };
    expect(b0.active).toBe(true);
    step(h.game, 0.1);
    const b1 = mammossBallView(e)!;
    expect(b1.x - b0.x).toBeCloseTo(-T.ballSpeed * 0.1, 1);
    hero.invuln = 0;
    step(h.game, 1.2);
    expect(h.game.stats.damageTakenBySource.ball).toBe(T.ballDamage);
    // The ball melts at the end of its way and Mammoss recovers.
    step(h.game, 1.2);
    expect(mammossBallView(e)!.active).toBe(false);
    expect(['recovery', 'circle', 'idle'].includes(e.state)).toBe(true);
    expect(e.tokenHeld).toBe(false);
  });

  it('Mammoss ball can be walked away from', () => {
    const h = makeGame(132);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const T = TUNING.enemies.mammoss;
    const e = spawnWild(h.game, 'mammoss', c.x + 7, c.z);
    step(h.game, 1 / 60);
    step(h.game, T.rollTime + 0.02);
    expect(e.state).toBe('charge');
    hero.invuln = 0;
    // Step sideways out of the lane.
    h.frame.moveX = 0;
    h.frame.moveZ = 1;
    step(h.game, 0.5);
    h.frame.moveZ = 0;
    step(h.game, 1.3);
    expect(h.game.stats.damageTakenBySource.ball ?? 0).toBe(0);
    expect(mammossBallView(e)!.active).toBe(false);
  });

  it('the ball freezes the first enemy it touches and melts, leaving the rest alone', () => {
    const h = makeGame(133);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const T = TUNING.enemies.mammoss;
    const e = spawnWild(h.game, 'mammoss', c.x + 7, c.z);
    const first = dummy(h.game, c.x + 4.2, c.z);
    const second = dummy(h.game, c.x + 1.5, c.z);
    step(h.game, 1 / 60);
    step(h.game, T.rollTime + 0.02);
    let hitFrame = -1;
    for (let i = 0; i < 60 && hitFrame < 0; i++) {
      h.game.stepFixed(1 / 60);
      if (!mammossBallView(e)!.active) hitFrame = i;
    }
    expect(hitFrame).toBeGreaterThanOrEqual(0);
    expect(first.state).toBe('frozen');
    expect(second.state).toBe('stunned');
    expect(mammossBallView(e)!.active).toBe(false);
    expect(e.state).toBe('recovery');
  });

  it('a hero hit on the ball turns it to the nearest enemy, which it then freezes', () => {
    const h = makeGame(134);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const T = TUNING.enemies.mammoss;
    const e = spawnWild(h.game, 'mammoss', c.x + 7, c.z);
    const bait = dummy(h.game, c.x + 1.0, c.z + 5.0);
    step(h.game, 1 / 60);
    step(h.game, T.rollTime + 0.12);
    expect(e.state).toBe('charge');
    const b = mammossBallView(e)!;
    const ux = Math.sin(b.dir);
    const uz = Math.cos(b.dir);
    // A hero shot flying back along the ball's path.
    h.game.spawnProjectile({
      kind: 'heroBolt',
      element: 'light',
      owner: 'hero',
      source: 'bolt',
      x: b.x + ux * 1.2,
      y: h.game.world.heightAt(b.x, b.z) + 0.9,
      z: b.z + uz * 1.2,
      dirX: -ux,
      dirZ: -uz,
      speed: 14,
      radius: 0.3,
      damage: 5,
      maxT: 0.4,
      homing: 0,
      heavy: false,
      castId: 77,
    });
    step(h.game, 0.15);
    const b2 = mammossBallView(e)!;
    if (b2.active) {
      expect(b2.dir).toBeCloseTo(Math.atan2(bait.x - b2.x, bait.z - b2.z), 1);
    }
    step(h.game, 1.0);
    expect(bait.state).toBe('frozen');
    expect(e.state).not.toBe('charge');
  });

  it('a melee hit on the ball also turns it to the nearest enemy', () => {
    const h = makeGame(135);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    // Stand just beside the lane so the first swing can reach the rolling ball.
    hero.x = c.x + 1.6;
    hero.z = c.z + 1.5;
    const T = TUNING.enemies.mammoss;
    const e = spawnWild(h.game, 'mammoss', c.x + 7, c.z);
    const bait = dummy(h.game, c.x + 3.0, c.z + 5.0);
    step(h.game, 1 / 60);
    step(h.game, T.rollTime + 0.02);
    expect(e.state).toBe('charge');
    h.frame.autoAim = false;
    h.frame.facingCone = 0;
    for (let i = 0; i < 120; i++) {
      const b = { ...mammossBallView(e)! };
      if (!b.active) break;
      const dx = b.x - hero.x;
      const dz = b.z - hero.z;
      const d = Math.hypot(dx, dz) || 1;
      h.frame.aimX = dx / d;
      h.frame.aimZ = dz / d;
      if (!hero.attacking && d < 3.0 && d > 0.8) h.frame.attackPressed = true;
      h.game.stepFixed(1 / 60);
      h.frame.attackPressed = false;
      // Once deflected, check the direction on the next frames.
      const bAfter = mammossBallView(e)!;
      if (bAfter.active && Math.abs(bAfter.dir - b.dir) > 0.05) break;
      if (bait.state === 'frozen') break;
    }
    h.frame.attackPressed = false;
    step(h.game, 1.2);
    expect(bait.state).toBe('frozen');
  });

  it('freezing a Mammoss cancels its roll and warnings and gives back its token', () => {
    const h = makeGame(136);
    const c = h.game.isletCenter(1);
    const hero = h.game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const e = spawnWild(h.game, 'mammoss', c.x + 7, c.z);
    step(h.game, 1 / 60);
    step(h.game, 0.3);
    expect(e.state).toBe('telegraph');
    expect(h.vfx.stats.activeTelegraphs).toBe(1);
    expect(h.rule.freezeEnemy(h.game, e)).toBe(true);
    expect(e.state).toBe('frozen');
    expect(e.telegraph).toBeNull();
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    expect(e.tokenHeld).toBe(false);
    e.attackCd = 99;
    e.state = 'circle';
    step(h.game, 0.5);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    expect(mammossBallView(e)!.active).toBe(false);
  });

  it('frost allies fight for the player: bound marks light, dive bursts, snowball slows', () => {
    {
      const h = makeGame(141);
      const c = h.game.isletCenter(1);
      const hero = h.game.activeHero();
      hero.x = c.x;
      hero.z = c.z;
      const target = dummy(h.game, c.x + 3, c.z);
      h.game.addAssist('glinthare');
      const a = h.game.assists[0]!;
      a.x = c.x + 1;
      a.z = c.z;
      a.attackCd = 0;
      step(h.game, 0.6);
      expect(target.hp).toBeCloseTo(400 - TUNING.assist.glinthare.damage, 3);
      expect(target.mark).toBe('light');
      expect(h.vfx.stats.lastNumberStyle).toBe('allyGlinthare');
    }
    {
      const h = makeGame(142);
      const c = h.game.isletCenter(1);
      const hero = h.game.activeHero();
      hero.x = c.x;
      hero.z = c.z;
      const target = dummy(h.game, c.x + 3, c.z);
      h.game.addAssist('hushowl');
      const a = h.game.assists[0]!;
      a.x = c.x + 1;
      a.z = c.z;
      a.attackCd = 0;
      step(h.game, 0.7);
      expect(target.hp).toBeCloseTo(400 - TUNING.assist.hushowl.damage, 3);
      expect(target.mark).toBeNull();
      expect(h.audio.count('owlDive')).toBeGreaterThan(0);
    }
    {
      const h = makeGame(143);
      const c = h.game.isletCenter(1);
      const hero = h.game.activeHero();
      hero.x = c.x;
      hero.z = c.z;
      const target = dummy(h.game, c.x + 3, c.z);
      h.game.addAssist('mammoss');
      const a = h.game.assists[0]!;
      a.x = c.x + 1;
      a.z = c.z;
      a.attackCd = 0;
      step(h.game, 0.7);
      expect(target.hp).toBeCloseTo(400 - TUNING.assist.mammoss.damage, 3);
      expect(target.slowT).toBeGreaterThan(0);
      expect(target.slowFactor).toBeLessThanOrEqual(0.7);
      expect(h.vfx.stats.lastNumberStyle).toBe('allyMammoss');
    }
  });
});

describe('Frost wilds with the real frost rule', () => {
  it('the Mammoss ball freezes an enemy into a real block that thaws later', () => {
    registerFrostWilds();
    const world = createStubWorld({ layout: FROST_ISLETS });
    const vfx = createStubVfx();
    const audio = createStubAudio();
    const stage = createStubStage();
    const rule = createFrostRule();
    const game = new Game({ world, vfx, audio, stage }, 201, HERO_ORDER, {
      ...frostStage(new FakeFrostRule()),
      createRule: () => rule,
    });
    plainStats(game);
    game.placeAtIslet(1);
    game.frame = createInputFrame();
    const c = game.isletCenter(1);
    const hero = game.activeHero();
    hero.x = c.x;
    hero.z = c.z;
    const T = TUNING.enemies.mammoss;
    spawnWild(game, 'mammoss', c.x + 7, c.z);
    const target = dummy(game, c.x + 4.2, c.z);
    step(game, 1 / 60);
    step(game, T.rollTime + 0.02);
    let froze = false;
    for (let i = 0; i < 90 && !froze; i++) {
      game.stepFixed(1 / 60);
      if (target.state === 'frozen') froze = true;
    }
    expect(froze).toBe(true);
    const block = rule.blocks.find((b) => b.kind === 'enemy' && b.enemyId === target.id);
    expect(block).toBeDefined();
    expect(block!.state).toBe('rest');
    // It thaws after the freeze time and goes back to fighting.
    for (let i = 0; i < 60 * 4.4 && target.state === 'frozen'; i++) game.stepFixed(1 / 60);
    expect(target.state).not.toBe('frozen');
    expect(rule.blocks.some((b) => b.kind === 'enemy' && b.enemyId === target.id)).toBe(false);
  });
});

describe('Frost stage ring', () => {
  it('sets the Queen as boss and has the designed rosters, totals, rows and elites', () => {
    expect(FROST.boss).toBe(FROST_QUEEN);
    expect(FROST.boss.id).toBe('frostQueen');
    const total = (def: { waves: { entries: { count: number }[] }[] }): number => {
      let n = 0;
      for (const w of def.waves) for (const e of w.entries) n += e.count;
      return n;
    };
    expect(FROST.arenas[1].waves).toHaveLength(6);
    expect(FROST.arenas[2].waves).toHaveLength(6);
    expect(FROST.arenas[3].waves).toHaveLength(7);
    expect([total(FROST.arenas[1]), total(FROST.arenas[2]), total(FROST.arenas[3])]).toEqual([35, 35, 37]);
    const wildsOf = (islet: 1 | 2 | 3): Set<string> => {
      const set = new Set<string>();
      for (const w of FROST.arenas[islet].waves) for (const e of w.entries) set.add(e.wild);
      return set;
    };
    expect(wildsOf(1)).toEqual(new Set(['glinthare', 'fernhop']));
    expect(wildsOf(2)).toEqual(new Set(['hushowl', 'glinthare']));
    expect(wildsOf(3)).toEqual(new Set(['glinthare', 'hushowl', 'mammoss']));
    const eliteWaves: number[] = [];
    FROST.arenas[3].waves.forEach((w, i) => {
      if (w.entries.some((e) => e.elite)) eliteWaves.push(i + 1);
    });
    expect(eliteWaves).toEqual([4, 7]);
    for (const wi of [3, 6]) {
      const wave = FROST.arenas[3].waves[wi]!;
      const elites = wave.entries.filter((e) => e.elite);
      for (const e of elites) expect(e.count).toBe(1);
      expect(new Set(elites.map((e) => e.wild))).toEqual(new Set(['glinthare', 'hushowl', 'mammoss']));
    }
    const rowFormations = new Set(['behind', 'centerFar', 'arc', 'pincer']);
    for (const islet of [1, 2, 3] as const) {
      const waves = FROST.arenas[islet].waves;
      let rows = 0;
      for (const w of waves) {
        let n = 0;
        for (const e of w.entries) n += e.count;
        expect(n).toBeGreaterThanOrEqual(5);
        if (rowFormations.has(w.formation)) rows++;
      }
      expect(rows).toBeGreaterThanOrEqual(3);
    }
    for (const w of FROST.arenas[3].waves) {
      const wilds = new Set(w.entries.filter((e) => !e.elite).map((e) => e.wild));
      expect(wilds).toEqual(new Set(['glinthare', 'hushowl', 'mammoss']));
    }
  });
});
