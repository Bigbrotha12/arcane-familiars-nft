import { describe, expect, it } from 'vitest';
import type { TelegraphShape } from '../../core/contracts.ts';
import { createInputFrame } from '../entities.ts';
import type { BossState, EnemyState, InputFrame } from '../entities.ts';
import { Game } from '../sim.ts';
import type { StageDef, StageRule } from '../stages/types.ts';
import { MEADOW } from '../stages/meadow.ts';
import { HERO_ORDER } from '../tuning.ts';
import { mulberry32 } from '../util.ts';
import { cancelEnemyAttack, damageEnemy, releaseToken } from '../combat.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import type { StubAudio, StubVfx } from './stubs.ts';
import { FROST_ISLETS } from '../../world/frost/layout.ts';
import { registerFrostWilds } from '../frost/enemies.ts';
import { FROST_QUEEN, queenStateOf } from '../frost/queen.ts';
import type { QueenAliveState, QueenBoss } from '../frost/queen.ts';
import { QUEEN_TUNING } from '../frost/tuning-enemies.ts';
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
  autoWake = true;
  sentinelWakeTime = 7;
  nextId = -1;

  reset(): void {}
  update(game: Game, dt: number): void {
    if (!this.autoWake) return;
    for (let i = this.blocks.length - 1; i >= 0; i--) {
      const b = this.blocks[i]!;
      if (b.kind !== 'sentinel') continue;
      b.t += dt;
      if (b.t >= this.sentinelWakeTime) {
        this.blocks.splice(i, 1);
        this.emitWake(game, b);
      }
    }
  }

  freezeEnemy(game: Game, e: EnemyState): boolean {
    if (e.isBoss || e.wavering || e.graceT > 0 || e.state === 'frozen') return false;
    cancelEnemyAttack(game, e);
    releaseToken(game, e);
    e.state = 'frozen';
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
  boss: BossState;
}

function queenStage(rule: FakeFrostRule): StageDef {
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

function makeQueen(seed = 77): Harness {
  registerFrostWilds();
  const world = createStubWorld({ layout: FROST_ISLETS });
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const rule = new FakeFrostRule();
  const game = new Game({ world, vfx, audio, stage }, seed, HERO_ORDER, queenStage(rule));
  plainStats(game);
  game.placeAtIslet(4);
  game.prepareIsletCombat(4);
  game.director.startBoss(game);
  const boss = game.boss!;
  const frame = createInputFrame();
  game.frame = frame;
  const shapes: TelegraphShape[] = [];
  const orig = vfx.telegraph.bind(vfx);
  vfx.telegraph = (shape: TelegraphShape, hostile: boolean, color?: number) => {
    shapes.push(shape);
    return orig(shape, hostile, color);
  };
  return { game, vfx, audio, frame, rule, shapes, boss };
}

function step(game: Game, seconds: number): void {
  const n = Math.max(1, Math.round(seconds / (1 / 60)));
  for (let i = 0; i < n; i++) {
    game.stepFixed(1 / 60);
    if (game.mode !== 'playing') break;
  }
}

function readyBoss(h: Harness): QueenAliveState {
  const b = h.boss;
  h.game.god = true;
  b.attackCd = 999;
  step(h.game, QUEEN_TUNING.introTime + 0.1);
  b.state = 'idle';
  b.graceT = 0;
  b.invulnT = 0;
  b.attackCd = 0;
  b.tokenHeld = false;
  h.game.tokenHolders.clear();
  const st = queenStateOf(b)!;
  st.sentinelT = 999;
  st.sighT = 999;
  st.hushT = 999;
  st.winterEveryT = 999;
  return st;
}

function centerBoss(h: Harness): void {
  const b = h.boss;
  b.x = h.game.arenaCenterX;
  b.z = h.game.arenaCenterZ;
  b.prevX = b.x;
  b.prevZ = b.z;
}

function forceAttack(h: Harness, kind: string, maxSeconds = 20): QueenAliveState {
  const b = h.boss;
  const st = queenStateOf(b)!;
  for (let i = 0; i < Math.round(maxSeconds * 60); i++) {
    if (b.state === 'telegraph' && b.attackKind === kind) return st;
    if (b.state === 'idle') {
      b.attackCd = 0;
      st.sentinelT = 999;
      st.sighT = 999;
      st.hushT = 999;
      if (b.phase === 3) st.winterEveryT = 999;
      h.shapes.length = 0;
    }
    h.game.stepFixed(1 / 60);
  }
  throw new Error(`Attack ${kind} never started`);
}

function pointOutsideSpots(h: Harness, x: number, z: number, radius: number): boolean {
  const b = h.boss as QueenBoss;
  for (let i = 0; i < b.winter.spots.length; i++) {
    const s = b.winter.spots[i]!;
    if (Math.hypot(x - s.x, z - s.z) <= s.r + radius * 0.5 + 0.15) return false;
  }
  return true;
}

function moveHeroOutsideSpots(h: Harness): void {
  const hero = h.game.activeHero();
  if (pointOutsideSpots(h, hero.x, hero.z, hero.radius)) return;
  const cx = h.game.arenaCenterX;
  const cz = h.game.arenaCenterZ;
  for (const rad of [15, 18, 12, 9, 6]) {
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2 + 0.13;
      const x = cx + Math.sin(a) * rad;
      const z = cz + Math.cos(a) * rad;
      if (!h.game.world.isWalkable(x, z) || !h.game.withinArena(x, z, 0.5)) continue;
      if (pointOutsideSpots(h, x, z, hero.radius)) {
        hero.x = x;
        hero.z = z;
        return;
      }
    }
  }
}

function enterPhase3(h: Harness, keepHp = true): void {
  const b = h.boss;
  if (b.phase === 1) {
    b.hp = b.maxHp * 0.59;
    h.game.stepFixed(1 / 60);
    step(h.game, QUEEN_TUNING.transitionTime + 0.05);
  }
  if (b.phase === 2) {
    b.hp = b.maxHp * 0.27;
    h.game.stepFixed(1 / 60);
    step(h.game, QUEEN_TUNING.transitionTime + 0.05);
  }
  expect(b.phase).toBe(3);
  if (!keepHp) b.hp = b.maxHp * 0.2;
}

function makeRealQueen(seed = 77): Harness {
  registerFrostWilds();
  const world = createStubWorld({ layout: FROST_ISLETS });
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const rule = createFrostRule();
  const game = new Game({ world, vfx, audio, stage }, seed, HERO_ORDER, {
    ...queenStage(new FakeFrostRule()),
    createRule: () => rule,
  });
  plainStats(game);
  game.placeAtIslet(4);
  game.prepareIsletCombat(4);
  game.director.startBoss(game);
  const boss = game.boss!;
  const frame = createInputFrame();
  game.frame = frame;
  const shapes: TelegraphShape[] = [];
  const orig = vfx.telegraph.bind(vfx);
  vfx.telegraph = (shape: TelegraphShape, hostile: boolean, color?: number) => {
    shapes.push(shape);
    return orig(shape, hostile, color);
  };
  const adapter = rule as unknown as FakeFrostRule;
  return { game, vfx, audio, frame, rule: adapter, shapes, boss };
}

describe('Queen of Frostpeak with the real frost rule', () => {
  it('raises real sentinels, a launched sentinel cracks her crown, a waking one fires her lances', () => {
    const h = makeRealQueen(301);
    const b = h.boss as QueenBoss;
    const st = queenStateOf(b)!;
    const rule = createFrostRuleView(h);
    h.game.god = true;
    step(h.game, QUEEN_TUNING.introTime + 0.1);
    b.graceT = 0;
    b.invulnT = 0;
    b.attackCd = 999;
    const hero = h.game.activeHero();
    b.x = h.game.arenaCenterX;
    b.z = h.game.arenaCenterZ;
    hero.x = b.x + 11;
    hero.z = b.z;
    hero.maxHp = 1e6;
    hero.hp = 1e6;
    st.sentinelT = 0;
    st.sighT = 999;
    st.hushT = 999;
    st.winterEveryT = 999;
    let sentinels: BlockView[] = [];
    for (let i = 0; i < 120 && sentinels.length === 0; i++) {
      b.attackCd = 999;
      b.x = h.game.arenaCenterX;
      b.z = h.game.arenaCenterZ;
      h.game.stepFixed(1 / 60);
      sentinels = rule.blocks.filter((x) => x.kind === 'sentinel');
    }
    expect(sentinels).toHaveLength(2);
    for (const s of sentinels) {
      const d = Math.hypot(s.x - b.x, s.z - b.z);
      expect(d).toBeGreaterThanOrEqual(4.9);
      expect(d).toBeLessThanOrEqual(8.1);
      expect(Math.hypot(s.x - hero.x, s.z - hero.z)).toBeGreaterThanOrEqual(3.9);
    }
    // A set stands: no second set.
    step(h.game, 1);
    expect(rule.blocks.filter((x) => x.kind === 'sentinel')).toHaveLength(2);
    // Launch one straight at her once the block is old enough.
    const target = sentinels[0]!;
    const hp0 = b.hp;
    const dx = b.x - target.x;
    const dz = b.z - target.z;
    const l = Math.hypot(dx, dz) || 1;
    rule.launchBlock(h.game, target, dx / l, dz / l);
    let struck = false;
    for (let i = 0; i < 120 && !struck; i++) {
      b.x = h.game.arenaCenterX;
      b.z = h.game.arenaCenterZ;
      h.game.stepFixed(1 / 60);
      if (b.hp < hp0) struck = true;
    }
    expect(struck).toBe(true);
    expect(hp0 - b.hp).toBe(120);
    expect(b.crown).toBe(2);
    // Let the remaining sentinel wake: the Queen's four lances appear and then fire.
    const wakeCount0 = h.shapes.length;
    for (let i = 0; i < 60 * 8; i++) {
      b.x = h.game.arenaCenterX;
      b.z = h.game.arenaCenterZ;
      b.attackCd = 999;
      st.sentinelT = 999;
      h.game.stepFixed(1 / 60);
      if (rule.blocks.filter((x) => x.kind === 'sentinel').length === 0) break;
    }
    expect(rule.blocks.filter((x) => x.kind === 'sentinel')).toHaveLength(0);
    const added = h.shapes.slice(wakeCount0).filter((sh) => sh.kind === 'line');
    expect(added.length).toBeGreaterThanOrEqual(4);
    for (const sh of added.slice(0, 4)) {
      const s = sh as { length: number; width: number };
      expect(s.length).toBeCloseTo(6, 5);
      expect(s.width).toBeCloseTo(1.1, 5);
    }
    step(h.game, 1.4);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    // The sigh goes through the rule and is cleared when she is freed.
    b.hp = b.maxHp * 0.59;
    h.game.stepFixed(1 / 60);
    step(h.game, QUEEN_TUNING.transitionTime + 0.1);
    st.sighT = 0;
    for (let i = 0; i < 120 && rule.sigh.state === 'idle'; i++) {
      b.attackCd = 999;
      h.game.stepFixed(1 / 60);
    }
    expect(rule.sigh.state).toBe('warn');
    h.game.killAll();
    expect(b.state).toBe('purified');
    expect(rule.sigh.state).toBe('idle');
    expect(rule.blocks.filter((x) => x.kind === 'sentinel')).toHaveLength(0);
    expect(h.game.enemies.filter((e) => e.wild === 'hushowl')).toHaveLength(0);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
  });
});

function createFrostRuleView(h: Harness): {
  blocks: BlockView[];
  sigh: SighView;
  launchBlock(game: Game, block: BlockView, dirX: number, dirZ: number): boolean;
} {
  return h.game.rule as unknown as {
    blocks: BlockView[];
    sigh: SighView;
    launchBlock: (g: Game, b: BlockView, dx: number, dz: number) => boolean;
  };
}

describe('Queen of Frostpeak', () => {
  it('spawns with the design stats, crown plates and plain view state', () => {
    const h = makeQueen(71);
    const b = h.boss as QueenBoss;
    expect(b.maxHp).toBe(QUEEN_TUNING.hp);
    expect(b.hp).toBe(6700);
    expect(b.wild).toBe('frostQueen');
    expect(b.name).toBe('Queen of Frostpeak');
    expect(b.armorFactor).toBe(1);
    expect(FROST_QUEEN.steadfast).toBe(true);
    expect(FROST_QUEEN.plates!(b)).toEqual({ left: 3, total: 3 });
    expect(b.crown).toBe(3);
    expect(b.winter.t).toBe(0);
    expect(b.winter.dur).toBe(0);
    expect(b.winter.phase).toBe(0);
    expect(b.winter.spots).toHaveLength(3);
    expect(b.staff01).toBe(0);
    expect(b.eyes01).toBe(0);
    expect(FROST_QUEEN.damageFactor!(h.game, b)).toBe(1);
  });

  it('ice lances telegraph 0.8 s as three 11 x 1.3 lines: hit inside, miss outside, dodge avoids', () => {
    const h = makeQueen(81);
    const st = readyBoss(h);
    centerBoss(h);
    forceAttack(h, 'lances');
    const b = h.boss;
    const L = QUEEN_TUNING.lances;
    expect(b.attackDur).toBeCloseTo(L.telegraph, 5);
    expect(h.shapes).toHaveLength(3);
    for (let i = 0; i < h.shapes.length; i++) {
      const s = h.shapes[i] as { kind: string; x: number; z: number; dir: number; length: number; width: number };
      expect(s.kind).toBe('line');
      expect(s.length).toBeCloseTo(L.length, 5);
      expect(s.width).toBeCloseTo(L.width, 5);
      expect(s.x).toBeCloseTo(b.x, 4);
      expect(s.z).toBeCloseTo(b.z, 4);
    }
    const hero = h.game.activeHero();
    const aim = b.attackDir;
    // Centre line.
    hero.x = b.x + Math.sin(aim) * 5;
    hero.z = b.z + Math.cos(aim) * 5;
    hero.invuln = 0;
    h.game.god = false;
    step(h.game, b.attackDur - b.attackT + 0.03);
    expect(h.game.stats.damageTakenBySource.lances).toBe(L.damage);
    expect(h.vfx.stats.activeTelegraphs).toBe(0);

    // Side line.
    const h2 = makeQueen(82);
    readyBoss(h2);
    centerBoss(h2);
    forceAttack(h2, 'lances');
    const b2 = h2.boss;
    const hero2 = h2.game.activeHero();
    const side = b2.attackDir + L.spread;
    hero2.x = b2.x + Math.sin(side) * 6;
    hero2.z = b2.z + Math.cos(side) * 6;
    hero2.invuln = 0;
    h2.game.god = false;
    step(h2.game, b2.attackDur - b2.attackT + 0.03);
    expect(h2.game.stats.damageTakenBySource.lances).toBe(L.damage);

    // Between lines.
    const h3 = makeQueen(83);
    readyBoss(h3);
    centerBoss(h3);
    forceAttack(h3, 'lances');
    const b3 = h3.boss;
    const hero3 = h3.game.activeHero();
    const gap = b3.attackDir + L.spread * 0.5;
    hero3.x = b3.x + Math.sin(gap) * 6;
    hero3.z = b3.z + Math.cos(gap) * 6;
    hero3.invuln = 0;
    h3.game.god = false;
    step(h3.game, b3.attackDur - b3.attackT + 0.03);
    expect(h3.game.stats.damageTakenBySource.lances ?? 0).toBe(0);

    // Dodge.
    const h4 = makeQueen(84);
    readyBoss(h4);
    centerBoss(h4);
    forceAttack(h4, 'lances');
    const b4 = h4.boss;
    const hero4 = h4.game.activeHero();
    hero4.x = b4.x + Math.sin(b4.attackDir) * 5;
    hero4.z = b4.z + Math.cos(b4.attackDir) * 5;
    hero4.invuln = 0;
    h4.game.god = false;
    step(h4.game, Math.max(0, b4.attackDur - b4.attackT - 0.12));
    hero4.dodgeActive = true;
    hero4.dodgeT = 0.01;
    step(h4.game, 0.2);
    expect(h4.game.stats.damageTakenBySource.lances ?? 0).toBe(0);
    void st;
  });

  it('snowflake: 1 s telegraph, six 9 x 1.2 arms, safe between the arms, arms turn 30 degrees each cast', () => {
    const h = makeQueen(91);
    readyBoss(h);
    centerBoss(h);
    forceAttack(h, 'snowflake');
    const b = h.boss;
    const S = QUEEN_TUNING.snowflake;
    expect(b.attackDur).toBeCloseTo(S.telegraph, 5);
    expect(h.shapes).toHaveLength(S.arms);
    const dirs: number[] = [];
    for (let i = 0; i < h.shapes.length; i++) {
      const s = h.shapes[i] as { kind: string; x: number; z: number; dir: number; length: number; width: number };
      expect(s.kind).toBe('line');
      expect(s.length).toBeCloseTo(S.length, 5);
      expect(s.width).toBeCloseTo(S.width, 5);
      expect(s.x).toBeCloseTo(b.x, 4);
      expect(s.z).toBeCloseTo(b.z, 4);
      dirs.push(s.dir);
    }
    // Arms are 60 degrees apart.
    expect(dirs[1]! - dirs[0]!).toBeCloseTo(Math.PI / 3, 4);
    // On an arm.
    const hero = h.game.activeHero();
    hero.x = b.x + Math.sin(dirs[0]!) * 5;
    hero.z = b.z + Math.cos(dirs[0]!) * 5;
    hero.invuln = 0;
    h.game.god = false;
    step(h.game, b.attackDur - b.attackT + 0.03);
    expect(h.game.stats.damageTakenBySource.snowflake).toBe(S.damage);

    // Safe between two arms.
    const h2 = makeQueen(92);
    readyBoss(h2);
    centerBoss(h2);
    forceAttack(h2, 'snowflake');
    const b2 = h2.boss;
    const arm0 = (h2.shapes[0] as { dir: number }).dir;
    const hero2 = h2.game.activeHero();
    const mid = arm0 + Math.PI / 6;
    hero2.x = b2.x + Math.sin(mid) * 5;
    hero2.z = b2.z + Math.cos(mid) * 5;
    hero2.invuln = 0;
    h2.game.god = false;
    step(h2.game, b2.attackDur - b2.attackT + 0.03);
    expect(h2.game.stats.damageTakenBySource.snowflake ?? 0).toBe(0);

    // Dodge.
    const h3 = makeQueen(93);
    readyBoss(h3);
    centerBoss(h3);
    forceAttack(h3, 'snowflake');
    const b3 = h3.boss;
    const arm3 = (h3.shapes[0] as { dir: number }).dir;
    const hero3 = h3.game.activeHero();
    hero3.x = b3.x + Math.sin(arm3) * 4;
    hero3.z = b3.z + Math.cos(arm3) * 4;
    hero3.invuln = 0;
    h3.game.god = false;
    step(h3.game, Math.max(0, b3.attackDur - b3.attackT - 0.12));
    hero3.dodgeActive = true;
    hero3.dodgeT = 0.01;
    step(h3.game, 0.2);
    expect(h3.game.stats.damageTakenBySource.snowflake ?? 0).toBe(0);

    // Arms turn 30 degrees each cast.
    const h4 = makeQueen(94);
    readyBoss(h4);
    centerBoss(h4);
    const b4 = h4.boss;
    const st4 = queenStateOf(b4)!;
    st4.sentinelT = 999;
    st4.sighT = 999;
    st4.hushT = 999;
    hero.x = h4.game.arenaCenterX + 17;
    hero.z = h4.game.arenaCenterZ;
    const casts: number[][] = [];
    let prevState = b4.state;
    let prevShapeLen = 0;
    for (let i = 0; i < 60 * 30 && casts.length < 2; i++) {
      if (b4.state === 'idle') {
        b4.attackCd = 0;
        // Leaving lances as the last attack makes the next pick snowflake whichever way the rng falls.
        st4.lastAttack = 'lances';
      }
      h4.game.stepFixed(1 / 60);
      if (b4.state === 'telegraph' && prevState !== 'telegraph') {
        prevShapeLen = h4.shapes.length - QUEEN_TUNING.snowflake.arms;
      }
      if (b4.state === 'telegraph' && b4.attackKind === 'snowflake' && b4.attackT === 0) {
        const cur: number[] = [];
        for (let k = prevShapeLen; k < prevShapeLen + QUEEN_TUNING.snowflake.arms; k++) {
          cur.push((h4.shapes[k] as { dir: number }).dir);
        }
        casts.push(cur);
      }
      prevState = b4.state;
    }
    expect(casts).toHaveLength(2);
    const delta = casts[1]![0]! - casts[0]![0]!;
    const mod = ((delta % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3);
    expect(mod).toBeCloseTo(Math.PI / 6, 3);
    const a1 = casts[0]![1]! - casts[0]![0]!;
    expect(a1).toBeCloseTo(Math.PI / 3, 4);
  });

  it('gown spin: 0.6 s telegraph, radius 3.4, only when the hero is close: hit inside, miss outside, dodge avoids', () => {
    const h = makeQueen(101);
    readyBoss(h);
    centerBoss(h);
    h.boss.attackCd = 0;
    const st = queenStateOf(h.boss)!;
    // Far hero: the first several attacks never spin.
    const hero = h.game.activeHero();
    hero.x = h.boss.x + 8.5;
    hero.z = h.boss.z;
    st.lastAttack = null;
    let seen = 0;
    let prev = h.boss.state;
    for (let i = 0; i < 60 * 25 && seen < 6; i++) {
      if (h.boss.state === 'idle') h.boss.attackCd = 0;
      h.game.stepFixed(1 / 60);
      if (h.boss.state === 'telegraph' && prev !== 'telegraph') {
        seen++;
        expect(h.boss.attackKind).not.toBe('spin');
      }
      prev = h.boss.state;
    }
    expect(seen).toBeGreaterThanOrEqual(3);

    centerBoss(h);
    hero.x = h.boss.x + 2.4;
    hero.z = h.boss.z;
    forceAttack(h, 'spin');
    const b = h.boss;
    const P = QUEEN_TUNING.spin;
    expect(b.attackDur).toBeCloseTo(P.telegraph, 5);
    expect(h.shapes).toHaveLength(1);
    const shape = h.shapes[0] as { kind: string; x: number; z: number; radius: number };
    expect(shape.kind).toBe('circle');
    expect(shape.radius).toBeCloseTo(P.radius, 5);
    expect(shape.x).toBeCloseTo(b.x, 4);
    hero.invuln = 0;
    h.game.god = false;
    step(h.game, b.attackDur - b.attackT + 0.03);
    expect(h.game.stats.damageTakenBySource.spin).toBe(P.damage);

    const h2 = makeQueen(102);
    readyBoss(h2);
    centerBoss(h2);
    const near2 = h2.game.activeHero();
    near2.x = h2.boss.x + 2.4;
    near2.z = h2.boss.z;
    forceAttack(h2, 'spin');
    const b2 = h2.boss;
    const hero2 = h2.game.activeHero();
    hero2.x = b2.x + P.radius + hero2.radius * 0.5 + 0.5;
    hero2.z = b2.z;
    hero2.invuln = 0;
    h2.game.god = false;
    step(h2.game, b2.attackDur - b2.attackT + 0.03);
    expect(h2.game.stats.damageTakenBySource.spin ?? 0).toBe(0);

    const h3 = makeQueen(103);
    readyBoss(h3);
    centerBoss(h3);
    const near3 = h3.game.activeHero();
    near3.x = h3.boss.x + 2.2;
    near3.z = h3.boss.z;
    forceAttack(h3, 'spin');
    const b3 = h3.boss;
    const hero3 = h3.game.activeHero();
    hero3.x = b3.x + 2;
    hero3.z = b3.z;
    hero3.invuln = 0;
    h3.game.god = false;
    step(h3.game, Math.max(0, b3.attackDur - b3.attackT - 0.12));
    hero3.dodgeActive = true;
    hero3.dodgeT = 0.01;
    step(h3.game, 0.2);
    expect(h3.game.stats.damageTakenBySource.spin ?? 0).toBe(0);
  });

  it('drifts slowly, keeps 5 to 9 m from the hero and is never stuck', () => {
    const h = makeQueen(111);
    readyBoss(h);
    const b = h.boss;
    const st = queenStateOf(b)!;
    const hero = h.game.activeHero();
    const cx = h.game.arenaCenterX;
    const cz = h.game.arenaCenterZ;
    hero.x = cx;
    hero.z = cz;
    b.x = cx + 13;
    b.z = cz;
    b.attackCd = 999;
    st.sentinelT = 999;
    let minD = 999;
    for (let i = 0; i < 60 * 5; i++) {
      b.attackCd = 999;
      h.game.stepFixed(1 / 60);
      const d = Math.hypot(b.x - hero.x, b.z - hero.z);
      minD = Math.min(minD, d);
    }
    const dEnd = Math.hypot(b.x - hero.x, b.z - hero.z);
    expect(dEnd).toBeLessThanOrEqual(9.4);
    expect(dEnd).toBeGreaterThanOrEqual(4.7);
    expect(minD).toBeGreaterThanOrEqual(4.5);

    // Hero steps right up to her: she backs away.
    hero.x = b.x + 1.2;
    hero.z = b.z;
    for (let i = 0; i < 60 * 3; i++) {
      b.attackCd = 999;
      h.game.stepFixed(1 / 60);
    }
    const startD = Math.hypot(b.x - hero.x, b.z - hero.z);
    expect(startD).toBeGreaterThanOrEqual(4.5);
    expect(h.game.withinArena(b.x, b.z, b.radius)).toBe(true);
    expect(h.game.world.isWalkable(b.x, b.z)).toBe(true);
  });

  it('crown cracks three times: 120 damage each, then 3.5 s stun, 30% more damage for 6 s and whole again', () => {
    const h = makeQueen(121);
    readyBoss(h);
    centerBoss(h);
    const b = h.boss as QueenBoss;
    const hero = h.game.activeHero();
    hero.x = b.x + 15;
    hero.z = b.z;
    b.invulnT = 0;
    const hp0 = b.hp;
    h.rule.emitStruck(h.game, 'sentinel', b.x, b.z);
    expect(hp0 - b.hp).toBe(120);
    expect(b.crown).toBe(2);
    expect(FROST_QUEEN.plates!(b)).toEqual({ left: 2, total: 3 });
    h.rule.emitStruck(h.game, 'enemy', b.x, b.z);
    expect(b.crown).toBe(1);
    expect(hp0 - b.hp).toBe(240);
    h.rule.emitStruck(h.game, 'sentinel', b.x, b.z);
    expect(b.crown).toBe(0);
    expect(hp0 - b.hp).toBe(360);
    expect(b.state).toBe('stunned');
    expect(b.stunT).toBeGreaterThan(3.45);
    expect(b.stunT).toBeLessThanOrEqual(3.5);
    expect(FROST_QUEEN.plates!(b)).toEqual({ left: 0, total: 3 });
    expect(FROST_QUEEN.damageFactor!(h.game, b)).toBeCloseTo(1.3, 5);
    // No further cracks or block damage while the crown is broken.
    const hp1 = b.hp;
    h.rule.emitStruck(h.game, 'sentinel', b.x, b.z);
    expect(b.hp).toBe(hp1);
    expect(b.crown).toBe(0);
    // 30% more damage during the window.
    const hp2 = b.hp;
    const dealt = damageEnemy(h.game, b, 100, null, 'test', { silentNumber: true, silentSound: true });
    expect(dealt).toBeCloseTo(130, 4);
    expect(hp2 - b.hp).toBeCloseTo(130, 4);

    step(h.game, 3.45);
    expect(b.state).toBe('stunned');
    expect(FROST_QUEEN.damageFactor!(h.game, b)).toBeCloseTo(1.3, 5);
    step(h.game, 0.15);
    expect(b.state).not.toBe('stunned');
    expect(FROST_QUEEN.damageFactor!(h.game, b)).toBeCloseTo(1.3, 5);
    step(h.game, 2.5);
    expect(b.crown).toBe(3);
    expect(FROST_QUEEN.plates!(b)).toEqual({ left: 3, total: 3 });
    expect(FROST_QUEEN.damageFactor!(h.game, b)).toBe(1);
    expect(b.invulnT).toBe(0);
  });

  it('a crown break interrupts her attack and clears its warnings', () => {
    const h = makeQueen(122);
    readyBoss(h);
    centerBoss(h);
    const b = h.boss;
    b.invulnT = 0;
    h.game.god = false;
    const hero = h.game.activeHero();
    hero.maxHp = 1e6;
    hero.hp = 1e6;
    forceAttack(h, 'lances');
    expect(h.vfx.stats.activeTelegraphs).toBe(3);
    b.invulnT = 0;
    h.rule.emitStruck(h.game, 'sentinel', b.x, b.z);
    h.rule.emitStruck(h.game, 'sentinel', b.x, b.z);
    h.rule.emitStruck(h.game, 'sentinel', b.x, b.z);
    expect(b.state).toBe('stunned');
    expect(b.telegraph).toBeNull();
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    expect(h.game.tokenHolders.size).toBe(0);
  });

  it('raises sentinels every 14 s: two in phase 1, three later, never while stunned, in Long Winter or with a set standing', () => {
    const h = makeQueen(131);
    h.rule.autoWake = false;
    readyBoss(h);
    centerBoss(h);
    const b = h.boss;
    const st = queenStateOf(b)!;
    const hero = h.game.activeHero();
    hero.x = b.x + 12;
    hero.z = b.z;
    h.game.god = true;
    st.sentinelT = QUEEN_TUNING.sentinels.interval;
    let raisedAt = -1;
    for (let i = 0; i < 60 * 15 && raisedAt < 0; i++) {
      h.game.stepFixed(1 / 60);
      if (h.rule.raised.length > 0) raisedAt = (i + 1) / 60;
    }
    expect(raisedAt).toBeGreaterThan(13.8);
    expect(raisedAt).toBeLessThanOrEqual(15.0);
    expect(h.rule.raised[0]!.n).toBe(2);
    expect(h.rule.raised[0]!.x).toBeCloseTo(b.x, 3);
    expect(h.rule.raised[0]!.z).toBeCloseTo(b.z, 3);
    expect(h.rule.blocks.filter((x) => x.kind === 'sentinel')).toHaveLength(2);

    // A set still stands: no new set even after another interval.
    step(h.game, 15);
    expect(h.rule.raised).toHaveLength(1);
    // Half used: one sentinel sliding away, the other still standing.
    h.rule.blocks[0]!.state = 'slide';
    h.rule.blocks[0]!.x += 2;
    step(h.game, 2);
    expect(h.rule.raised).toHaveLength(1);
    // Both gone: the next set comes as soon as she can raise it.
    const gone = h.rule.blocks.filter((x) => x.kind === 'sentinel');
    h.rule.blocks = [];
    for (const g of gone) h.rule.emitWake(h.game, g);
    step(h.game, 0.8);
    expect(h.rule.raised).toHaveLength(2);
    expect(h.rule.raised[1]!.n).toBe(2);
    // And then holds while this new set stands again.
    h.rule.blocks = [];
    step(h.game, 0.2);

    // Never while stunned: hold the timer at zero through a crown break.
    st.sentinelT = 0;
    b.invulnT = 0;
    for (let i = 0; i < 3; i++) h.rule.emitStruck(h.game, 'sentinel', b.x, b.z);
    expect(b.state).toBe('stunned');
    const countBefore = h.rule.raised.length;
    step(h.game, 1.0);
    expect(h.rule.raised.length).toBe(countBefore);
    step(h.game, 2.8);
    expect(b.state).not.toBe('stunned');
    expect(h.rule.raised.length).toBe(countBefore + 1);
    h.rule.blocks = [];

    // Phase 2 onward: three per set.
    b.hp = b.maxHp * 0.59;
    step(h.game, 0.05);
    expect(b.phase).toBe(2);
    step(h.game, QUEEN_TUNING.transitionTime + 0.1);
    st.sentinelT = 0;
    step(h.game, 0.5);
    expect(h.rule.raised[h.rule.raised.length - 1]!.n).toBe(3);
    expect(h.rule.blocks.filter((x) => x.kind === 'sentinel')).toHaveLength(3);
  });

  it('a sentinel that wakes fires four 6 x 1.1 lances after 1.2 s in four directions for 16', () => {
    const h = makeQueen(141);
    readyBoss(h);
    centerBoss(h);
    const b = h.boss;
    b.invulnT = 0;
    h.game.god = false;
    const hero = h.game.activeHero();
    hero.maxHp = 1e6;
    hero.hp = 1e6;
    const sx = b.x + 8;
    const sz = b.z + 2;
    hero.x = sx;
    hero.z = sz - 3;
    const before = h.shapes.length;
    const viewBefore = h.vfx.stats.activeTelegraphs;
    const block: BlockView = {
      id: -5,
      kind: 'sentinel',
      enemyId: 0,
      x: sx,
      z: sz,
      radius: 0.8,
      state: 'rest',
      vx: 0,
      vz: 0,
      t: 7,
      left: 0,
      cracks: 0,
      travelled: 0,
      hits: 0,
    };
    h.rule.emitWake(h.game, block);
    expect(h.shapes.length - before).toBe(4);
    expect(h.vfx.stats.activeTelegraphs - viewBefore).toBe(4);
    const aim = Math.atan2(hero.x - sx, hero.z - sz);
    for (let i = before; i < h.shapes.length; i++) {
      const s = h.shapes[i] as { kind: string; x: number; z: number; dir: number; length: number; width: number };
      expect(s.kind).toBe('line');
      expect(s.x).toBeCloseTo(sx, 4);
      expect(s.z).toBeCloseTo(sz, 4);
      expect(s.length).toBeCloseTo(6, 5);
      expect(s.width).toBeCloseTo(1.1, 5);
    }
    const dirs = h.shapes.slice(before).map((s) => (s as { dir: number }).dir);
    expect(dirs[0]).toBeCloseTo(aim, 4);
    expect(dirs[1]! - dirs[0]!).toBeCloseTo(Math.PI / 2, 4);
    // It fires exactly after 1.2 s.
    hero.invuln = 0;
    step(h.game, 1.0);
    expect(h.game.stats.damageTakenBySource.sentinelLance ?? 0).toBe(0);
    step(h.game, 0.25);
    expect(h.game.stats.damageTakenBySource.sentinelLance).toBe(16);
    expect(h.vfx.stats.activeTelegraphs).toBe(viewBefore);

    // Off the four directions: safe.
    const h2 = makeQueen(142);
    readyBoss(h2);
    centerBoss(h2);
    h2.boss.invulnT = 0;
    h2.game.god = false;
    const hero2 = h2.game.activeHero();
    hero2.maxHp = 1e6;
    hero2.hp = 1e6;
    hero2.x = sx + 3;
    hero2.z = sz - 3;
    h2.rule.emitWake(h2.game, block);
    hero2.invuln = 0;
    step(h2.game, 0.6);
    hero2.x = sx + 3; // keep on the diagonal
    hero2.z = sz - 3;
    step(h2.game, 0.7);
    expect(h2.game.stats.damageTakenBySource.sentinelLance ?? 0).toBe(0);

    // Dodge.
    const h3 = makeQueen(143);
    readyBoss(h3);
    centerBoss(h3);
    h3.boss.invulnT = 0;
    h3.game.god = false;
    const hero3 = h3.game.activeHero();
    hero3.maxHp = 1e6;
    hero3.hp = 1e6;
    hero3.x = sx;
    hero3.z = sz - 3;
    h3.rule.emitWake(h3.game, block);
    hero3.invuln = 0;
    step(h3.game, 1.1);
    hero3.dodgeActive = true;
    hero3.dodgeT = 0.01;
    step(h3.game, 0.15);
    expect(h3.game.stats.damageTakenBySource.sentinelLance ?? 0).toBe(0);
  });

  it('phase 2 at 60%: two Hushowls join (again after 25 s when none is left) and the sigh crosses every 16 s', () => {
    const h = makeQueen(151);
    readyBoss(h);
    centerBoss(h);
    const b = h.boss;
    const st = queenStateOf(b)!;
    const hero = h.game.activeHero();
    hero.x = b.x + 10;
    hero.z = b.z;
    b.hp = b.maxHp * 0.59;
    h.game.stepFixed(1 / 60);
    expect(b.phase).toBe(2);
    expect(b.state).toBe('phase');
    expect(b.invulnT).toBeGreaterThan(0);
    const owls = (): EnemyState[] => h.game.enemies.filter((e) => e.wild === 'hushowl');
    expect(owls()).toHaveLength(2);
    expect(st.summoned).toHaveLength(2);
    step(h.game, QUEEN_TUNING.transitionTime + 0.1);
    expect(b.state).not.toBe('phase');
    expect(owls()).toHaveLength(2);
    // Kill them: they come back after 25 s.
    for (const o of owls()) {
      o.state = 'dead';
      h.game.enemies.splice(h.game.enemies.indexOf(o), 1);
    }
    expect(owls()).toHaveLength(0);
    st.sighT = 999; // isolate the owls here
    st.sentinelT = 999;
    step(h.game, st.hushT - 0.4);
    expect(st.hushT).toBeGreaterThan(0.15);
    expect(owls()).toHaveLength(0);
    step(h.game, 0.8);
    expect(owls()).toHaveLength(2);

    // Sigh every 16 s, pointing from her across the court toward the hero.
    const h2 = makeQueen(152);
    readyBoss(h2);
    centerBoss(h2);
    const b2 = h2.boss;
    const st2 = queenStateOf(b2)!;
    const hero2 = h2.game.activeHero();
    hero2.x = b2.x;
    hero2.z = b2.z + 10;
    h2.game.god = true;
    b2.hp = b2.maxHp * 0.59;
    h2.game.stepFixed(1 / 60);
    expect(b2.phase).toBe(2);
    st2.sentinelT = 999;
    // First sigh 16 s after phase 2 begins.
    let firstSighT = -1;
    for (let i = 0; i < 60 * 17 && firstSighT < 0; i++) {
      b2.attackCd = 999;
      hero2.x = b2.x;
      hero2.z = b2.z + 10;
      h2.game.stepFixed(1 / 60);
      if (h2.rule.sighs.length > 0) firstSighT = (i + 1) / 60;
    }
    expect(firstSighT).toBeGreaterThan(15.8);
    expect(firstSighT).toBeLessThanOrEqual(16.2);
    const s = h2.rule.sighs[0]!;
    expect(s.dirX).toBeCloseTo(0, 1);
    expect(s.dirZ).toBeGreaterThan(0.9);
    st2.hushT = 999;
    step(h2.game, 16.2);
    expect(h2.rule.sighs.length).toBe(2);
  });

  it('phase 3 at 28%: Long Winter 3 s after the phase begins, warm circles, two 15 bites 0.6 s apart, a dodge passes one', () => {
    const W = QUEEN_TUNING.winter;
    // Outside every circle: both bites land.
    const h = makeQueen(161);
    readyBoss(h);
    centerBoss(h);
    const b = h.boss as QueenBoss;
    const hero = h.game.activeHero();
    hero.maxHp = 1e6;
    hero.hp = 1e6;
    hero.x = b.x + 16;
    hero.z = b.z;
    h.game.god = false;
    b.hp = b.maxHp * 0.59;
    h.game.stepFixed(1 / 60);
    step(h.game, QUEEN_TUNING.transitionTime + 0.1);
    expect(b.phase).toBe(2);
    b.hp = b.maxHp * 0.27;
    let phase3Frame = -1;
    let winterFrame = -1;
    for (let i = 0; i < 60 * 9; i++) {
      h.game.stepFixed(1 / 60);
      if (phase3Frame < 0 && b.phase === 3) phase3Frame = i;
      if (phase3Frame >= 0 && winterFrame < 0 && b.winter.phase > 0) winterFrame = i;
      if (winterFrame >= 0) break;
    }
    expect(phase3Frame).toBeGreaterThanOrEqual(0);
    expect(winterFrame).toBeGreaterThan(phase3Frame);
    const winterDelay = (winterFrame - phase3Frame) / 60;
    expect(winterDelay).toBeGreaterThan(W.firstDelay - 0.12);
    expect(winterDelay).toBeLessThan(W.firstDelay + 0.12);
    expect(b.state).toBe('storm');
    expect(b.winter.dur).toBeCloseTo(W.dur, 5);
    expect(b.winter.spots).toHaveLength(3);
    for (const spot of b.winter.spots) {
      expect(spot.r).toBeCloseTo(W.radius, 5);
      expect(h.game.world.isWalkable(spot.x, spot.z)).toBe(true);
      expect(h.game.withinArena(spot.x, spot.z, 0.5)).toBe(true);
    }
    hero.invuln = 0;
    let t3 = -1;
    let t36 = -1;
    let earlyBite = false;
    for (let i = 1; i <= 60 * 5; i++) {
      moveHeroOutsideSpots(h);
      const before = h.game.stats.damageTakenBySource.winterBite ?? 0;
      h.game.stepFixed(1 / 60);
      const now = h.game.stats.damageTakenBySource.winterBite ?? 0;
      if (i < 170 && now > 0) earlyBite = true;
      if (now > before && b.winter.phase > 0) {
        if (t3 < 0) t3 = i / 60;
        else if (t36 < 0) t36 = i / 60;
      }
    }
    expect(earlyBite).toBe(false);
    expect(t3).toBeCloseTo(W.warnTime, 2);
    expect(t36 - t3).toBeGreaterThan(0.55);
    expect(t36 - t3).toBeLessThan(0.66);
    expect(h.game.stats.damageTakenBySource.winterBite).toBe(W.biteDamage * 2);
    expect(b.winter.phase).toBe(0);
    expect(b.state).not.toBe('storm');

    // Inside a warm circle: safe.
    const h2 = makeQueen(162);
    readyBoss(h2);
    centerBoss(h2);
    const b2 = h2.boss as QueenBoss;
    const hero2 = h2.game.activeHero();
    hero2.maxHp = 1e6;
    hero2.hp = 1e6;
    hero2.x = b2.x + 16;
    hero2.z = b2.z;
    h2.game.god = true;
    enterPhase3(h2);
    let started = false;
    for (let i = 0; i < 60 * 5 && !started; i++) {
      h2.game.stepFixed(1 / 60);
      if (b2.winter.phase > 0) started = true;
    }
    expect(started).toBe(true);
    let nearest = b2.winter.spots[0]!;
    let bestD = Infinity;
    for (const spot of b2.winter.spots) {
      const d = Math.hypot(spot.x - hero2.x, spot.z - hero2.z);
      if (d < bestD) {
        bestD = d;
        nearest = spot;
      }
    }
    expect(bestD).toBeLessThanOrEqual(W.heroNearMax + 0.001);
    hero2.x = nearest.x;
    hero2.z = nearest.z;
    h2.game.god = false;
    hero2.invuln = 0;
    step(h2.game, W.dur + 0.2);
    expect(h2.game.stats.damageTakenBySource.winterBite ?? 0).toBe(0);
    expect(b2.winter.phase).toBe(0);

    // A dodge passes one bite.
    const h3 = makeQueen(163);
    readyBoss(h3);
    centerBoss(h3);
    const b3 = h3.boss as QueenBoss;
    const hero3 = h3.game.activeHero();
    hero3.maxHp = 1e6;
    hero3.hp = 1e6;
    hero3.x = b3.x + 16;
    hero3.z = b3.z;
    h3.game.god = true;
    enterPhase3(h3);
    let wStarted = false;
    for (let i = 0; i < 60 * 5 && !wStarted; i++) {
      h3.game.stepFixed(1 / 60);
      if (b3.winter.phase > 0) wStarted = true;
    }
    expect(wStarted).toBe(true);
    h3.game.god = false;
    hero3.invuln = 0;
    let dodged = false;
    for (let i = 1; i <= 60 * 5; i++) {
      moveHeroOutsideSpots(h3);
      if (!dodged && b3.winter.t >= W.warnTime - 0.12 && b3.winter.t < W.warnTime) {
        hero3.dodgeActive = true;
        hero3.dodgeT = 0.01;
        dodged = true;
      }
      h3.game.stepFixed(1 / 60);
    }
    expect(dodged).toBe(true);
    expect(h3.game.stats.damageTakenBySource.winterBite).toBe(W.biteDamage);
  });

  it('one warm circle is within 8 m of the active hero when Long Winter begins', () => {
    for (let seed = 200; seed < 206; seed++) {
      const h = makeQueen(seed);
      readyBoss(h);
      centerBoss(h);
      const b = h.boss as QueenBoss;
      const hero = h.game.activeHero();
      hero.maxHp = 1e6;
      hero.hp = 1e6;
      hero.x = h.game.arenaCenterX - 9;
      hero.z = h.game.arenaCenterZ + 6;
      h.game.god = true;
      enterPhase3(h);
      step(h.game, QUEEN_TUNING.winter.firstDelay + 0.3);
      expect(b.winter.phase).toBeGreaterThan(0);
      let best = Infinity;
      for (const spot of b.winter.spots) best = Math.min(best, Math.hypot(spot.x - hero.x, spot.z - hero.z));
      expect(best).toBeLessThanOrEqual(QUEEN_TUNING.winter.heroNearMax + 0.001);
      // No sentinel raised in Long Winter.
      const raised = h.rule.raised.length;
      h.game.god = true;
      step(h.game, 1);
      expect(h.rule.raised.length).toBe(raised);
    }
  });

  it('phase 3 attack gaps are at most 12% shorter', () => {
    const gapIn = (phase3: boolean): number => {
      const h = makeQueen(171);
      readyBoss(h);
      centerBoss(h);
      const b = h.boss;
      const hero = h.game.activeHero();
      hero.x = b.x + 2;
      hero.z = b.z;
      h.game.god = true;
      if (phase3) {
        enterPhase3(h);
        queenStateOf(b)!.winterEveryT = 999;
        queenStateOf(b)!.sentinelT = 999;
        queenStateOf(b)!.sighT = 999;
        queenStateOf(b)!.hushT = 999;
      }
      const st = queenStateOf(b)!;
      st.sentinelT = 999;
      st.sighT = 999;
      st.hushT = 999;
      b.attackCd = 0;
      for (let i = 0; i < 600 && b.state !== 'telegraph'; i++) {
        h.game.stepFixed(1 / 60);
      }
      expect(b.state).toBe('telegraph');
      for (let i = 0; i < 600 && b.state !== 'idle'; i++) {
        st.sentinelT = 999;
        st.sighT = 999;
        st.hushT = 999;
        st.winterEveryT = 999;
        h.game.stepFixed(1 / 60);
      }
      expect(b.state).toBe('idle');
      return b.attackCd;
    };
    const g1 = gapIn(false);
    const g3 = gapIn(true);
    expect(g1).toBeCloseTo(QUEEN_TUNING.attackCooldown, 4);
    expect(g3).toBeCloseTo(QUEEN_TUNING.attackCooldown * 0.88, 4);
    expect(g3).toBeLessThanOrEqual(g1 * 0.88 + 1e-6);
  });

  it('everything she owns is gone the moment she is freed and in dispose', () => {
    const h = makeQueen(181);
    readyBoss(h);
    centerBoss(h);
    const b = h.boss as QueenBoss;
    const st = queenStateOf(b)!;
    const hero = h.game.activeHero();
    hero.maxHp = 1e6;
    hero.hp = 1e6;
    hero.x = b.x + 16;
    hero.z = b.z;
    h.game.god = true;
    // Enter phase 2 with owls, sentinels, a sigh and an attack warning on screen.
    b.hp = b.maxHp * 0.59;
    h.game.stepFixed(1 / 60);
    step(h.game, QUEEN_TUNING.transitionTime + 0.1);
    expect(h.game.enemies.filter((e) => e.wild === 'hushowl')).toHaveLength(2);
    st.sentinelT = 0;
    st.sighT = 0;
    b.attackCd = 0;
    for (let i = 0; i < 120; i++) {
      h.game.stepFixed(1 / 60);
      if (h.rule.blocks.some((x) => x.kind === 'sentinel') && h.rule.sighs.length > 0) break;
    }
    expect(h.rule.blocks.filter((x) => x.kind === 'sentinel').length).toBeGreaterThan(0);
    expect(h.rule.sighs.length).toBeGreaterThan(0);
    forceAttack(h, 'lances');
    expect(h.vfx.stats.activeTelegraphs).toBeGreaterThan(0);
    // A sentinel wake strike is in flight too.
    h.rule.emitWake(
      h.game,
      h.rule.blocks.find((x) => x.kind === 'sentinel')!
    );
    expect(h.vfx.stats.activeTelegraphs).toBeGreaterThan(3);
    h.game.killAll();
    expect(b.state).toBe('purified');
    expect(b.telegraph).toBeNull();
    expect(h.vfx.stats.activeTelegraphs).toBe(0);
    expect(h.rule.blocks.filter((x) => x.kind === 'sentinel')).toHaveLength(0);
    expect(h.rule.clearedSentinels).toBeGreaterThan(0);
    expect(h.rule.clearedSigh).toBeGreaterThan(0);
    expect(h.rule.sigh.state).toBe('idle');
    expect(h.game.enemies.filter((e) => e.wild === 'hushowl')).toHaveLength(0);
    expect(h.game.enemies).toHaveLength(1);
    expect(st.summoned).toHaveLength(0);
    expect(st.wakeCasts.every((c) => !c.active)).toBe(true);
    expect(b.winter.phase).toBe(0);
    expect(b.winter.t).toBe(0);
    expect(b.staff01).toBeLessThan(0.05);
    expect(st.unsubStruck).toBeNull();
    expect(st.unsubWake).toBeNull();
    // Freed state opens her eyes and lowers the staff.
    for (let i = 0; i < 20; i++) FROST_QUEEN.update(h.game, b, 0.1);
    expect(b.eyes01).toBeGreaterThan(0.9);
    expect(b.staff01).toBeLessThan(0.05);

    // Dispose during Long Winter with warnings, sentinels and owls alive.
    const h2 = makeQueen(182);
    readyBoss(h2);
    centerBoss(h2);
    const b2 = h2.boss as QueenBoss;
    const hero2 = h2.game.activeHero();
    hero2.maxHp = 1e6;
    hero2.hp = 1e6;
    hero2.x = b2.x + 16;
    hero2.z = b2.z;
    h2.game.god = true;
    b2.hp = b2.maxHp * 0.59;
    h2.game.stepFixed(1 / 60);
    step(h2.game, QUEEN_TUNING.transitionTime + 0.1);
    b2.hp = b2.maxHp * 0.27;
    h2.game.stepFixed(1 / 60);
    step(h2.game, QUEEN_TUNING.transitionTime + 0.1);
    const st2 = queenStateOf(b2)!;
    st2.sentinelT = 0;
    st2.sighT = 0;
    b2.attackCd = 0;
    for (let i = 0; i < 240; i++) {
      h2.game.stepFixed(1 / 60);
      if (b2.winter.phase > 0 && h2.rule.blocks.some((x) => x.kind === 'sentinel')) break;
    }
    expect(b2.winter.phase).toBeGreaterThan(0);
    expect(h2.rule.blocks.filter((x) => x.kind === 'sentinel').length).toBeGreaterThan(0);
    expect(h2.game.enemies.filter((e) => e.wild === 'hushowl').length).toBeGreaterThan(0);
    h2.rule.emitWake(
      h2.game,
      h2.rule.blocks.find((x) => x.kind === 'sentinel')!
    );
    expect(h2.vfx.stats.activeTelegraphs).toBeGreaterThan(0);
    h2.game.dispose();
    expect(h2.vfx.stats.activeTelegraphs).toBe(0);
    expect(h2.rule.blocks.filter((x) => x.kind === 'sentinel')).toHaveLength(0);
    expect(h2.rule.sigh.state).toBe('idle');
    expect(b2.telegraph).toBeNull();
    expect(b2.winter.phase).toBe(0);
    expect(b2.winter.t).toBe(0);
    expect(st2.wakeCasts.every((c) => !c.active)).toBe(true);
    expect(st2.summoned).toHaveLength(0);
    expect(h2.game.enemies.filter((e) => e.wild === 'hushowl')).toHaveLength(0);
  });

  it('200 simulated seconds with random hero movement: no state outlasts its design time and she is never stuck', () => {
    const h = makeQueen(191);
    readyBoss(h);
    centerBoss(h);
    const b = h.boss as QueenBoss;
    const st = queenStateOf(b)!;
    const hero = h.game.activeHero();
    hero.maxHp = 1e9;
    hero.hp = 1e9;
    h.game.god = false;
    hero.x = b.x + 6;
    hero.z = b.z;
    // Start in phase 3 so Long Winter, the sigh, sentinels and her attacks all overlap.
    enterPhase3(h, false);
    st.sentinelT = QUEEN_TUNING.sentinels.interval;
    st.sighT = QUEEN_TUNING.sigh.interval;
    st.hushT = QUEEN_TUNING.hushowls.resummon;
    st.winterEveryT = QUEEN_TUNING.winter.firstDelay;

    const rng = mulberry32(0x51ee7);
    const dt = 1 / 60;
    let stateName = b.state;
    let stateT = 0;
    let maxStateT = 0;
    let maxStateName = stateName;
    let lastDirT = 0;
    let dirX = 0;
    let dirZ = 0;
    const counts: Record<string, number> = {};
    let moved = 0;
    let px = b.x;
    let pz = b.z;
    const total = 200 * 60;
    for (let i = 0; i < total; i++) {
      lastDirT -= dt;
      if (lastDirT <= 0) {
        lastDirT = 0.25 + rng() * 0.35;
        const a = rng() * Math.PI * 2;
        dirX = Math.sin(a);
        dirZ = Math.cos(a);
      }
      h.frame.autoAim = true;
      h.frame.moveX = dirX;
      h.frame.moveZ = dirZ;
      b.hp = b.maxHp * 0.2;
      hero.hp = hero.maxHp;
      if (hero.down) hero.down = false;
      h.game.stepFixed(dt);
      if (b.state !== stateName) {
        stateName = b.state;
        stateT = 0;
      }
      stateT += dt;
      if (stateT > maxStateT) {
        maxStateT = stateT;
        maxStateName = stateName;
      }
      counts[b.state] = (counts[b.state] ?? 0) + 1;
      moved += Math.hypot(b.x - px, b.z - pz);
      px = b.x;
      pz = b.z;
      if (h.game.mode !== 'playing') break;
    }
    // Longest state: Long Winter channel (4.2 s); a crown stun is 3.5 s.
    expect(maxStateT).toBeLessThanOrEqual(QUEEN_TUNING.winter.dur + 0.1);
    expect(maxStateName).not.toBe('purified');
    expect(counts.telegraph ?? 0).toBeGreaterThan(60);
    expect(counts.storm ?? 0).toBeGreaterThan(60);
    expect(counts.recovery ?? 0).toBeGreaterThan(30);
    expect(b.attackCount).toBeGreaterThan(25);
    expect(moved).toBeGreaterThan(40);
    expect(h.rule.raised.length).toBeGreaterThan(5);
    expect(h.rule.sighs.length).toBeGreaterThan(5);
    for (let i = 0; i < 60 * 8 && b.state !== 'storm' && b.state !== 'stunned'; i++) {
      b.hp = b.maxHp * 0.2;
      hero.hp = hero.maxHp;
      h.frame.moveX = 0;
      h.frame.moveZ = 0;
      h.game.stepFixed(dt);
    }
    void st;
  });
});
