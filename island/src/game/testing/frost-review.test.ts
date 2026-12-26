import { describe, expect, it } from 'vitest';
import { Game } from '../sim.ts';
import { createInputFrame } from '../entities.ts';
import type { BossState, EnemyState, InputFrame } from '../entities.ts';
import type { PlayableId, WildId } from '../../core/contracts.ts';
import { FIXED_DT, HERO_ORDER, PLAYABLES, TUNING } from '../tuning.ts';
import { FROST } from '../stages/frost.ts';
import type { HitInfo } from '../stages/types.ts';
import { createFrostRule } from '../frost/rule.ts';
import type { FrostRule } from '../frost/rule.ts';
import { RULE_TUNING } from '../frost/tuning-rule.ts';
import { QUEEN_TUNING } from '../frost/tuning-enemies.ts';
import { queenStateOf } from '../frost/queen.ts';
import type { QueenBoss } from '../frost/queen.ts';
import { mammossBallView } from '../frost/enemies.ts';
import { FROST_KITS, castGlitterRun } from '../frost/kits.ts';
import { castSonar, castSwoop } from '../caves/kits.ts';
import { castBoilOver, castFoxfireTrio } from '../ember/kits.ts';
import { FROST_ISLETS } from '../../world/frost/layout.ts';
import { freezeEnemy, launchBlock, onQueenStruck, onSentinelWake, raiseSentinels } from '../frost/shared.ts';
import { damageEnemy, staggerEnemy, startWaver, triggerReaction } from '../combat.ts';
import { createStubAudio, createStubStage, createStubVfx, createStubWorld } from './stubs.ts';
import type { StubAudio, StubVfx } from './stubs.ts';
import { plainStats } from './helpers.ts';

interface Harness {
  game: Game;
  rule: FrostRule;
  frame: InputFrame;
  audio: StubAudio;
  vfx: StubVfx;
}

function makeFrost(seed: number, islet = 1, team: readonly PlayableId[] = HERO_ORDER): Harness {
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const world = createStubWorld({ layout: FROST_ISLETS });
  const game = new Game({ world, vfx, audio, stage: createStubStage() }, seed, team, {
    ...FROST,
    createRule: createFrostRule,
  });
  plainStats(game);
  game.placeAtIslet(islet);
  if (islet >= 1) game.prepareIsletCombat(islet);
  const frame = createInputFrame();
  game.frame = frame;
  return { game, rule: game.rule as FrostRule, frame, audio, vfx };
}

function dummy(h: Harness, x: number, z: number, hp = 1000, maxHp = hp, wild: WildId = 'glinthare'): EnemyState {
  const e = h.game.spawnEnemy(wild, x, z);
  e.graceT = 0;
  e.state = 'stunned';
  e.stunT = 999;
  e.attackCd = 999;
  e.hp = hp;
  e.maxHp = maxHp;
  return e;
}

function fakeQueen(x: number, z: number, radius = 1.2): BossState {
  return { id: 99999, x, z, radius, state: 'idle', isBoss: true } as unknown as BossState;
}

function placeHero(h: Harness, x: number, z: number): void {
  const hero = h.game.activeHero();
  hero.x = hero.prevX = x;
  hero.z = hero.prevZ = z;
}

function tick(h: Harness, seconds: number): void {
  const n = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < n; i++) h.game.stepFixed(FIXED_DT);
}

const CX = 67;
const CZ = 36;

function hitInfo(castId: number, heavy = false, heroHit = true): HitInfo {
  return { heroHit, heavy, ability: false, dirX: 1, dirZ: 0, castId };
}

describe('1. a block stops at the Queen', () => {
  it('a sentinel shatters at the point of contact', () => {
    const h = makeFrost(11, 4);
    placeHero(h, CX, CZ + 9);
    const s = raiseSentinels(h.game, 1, CX, CZ)[0]!;
    s.x = CX - 5;
    s.z = CZ;
    h.game.boss = fakeQueen(CX, CZ);
    let struck = 0;
    onQueenStruck(h.game, () => struck++);
    launchBlock(h.game, s, 1, 0);
    for (let i = 0; i < 90; i++) h.rule.update(h.game, FIXED_DT);
    expect(struck).toBe(1);
    expect(h.rule.blocks).not.toContain(s);
    expect(s.x).toBeLessThan(CX - 1.2);
    expect(h.audio.count('iceShatter')).toBe(1);
  });

  it('a frozen enemy shatters there too and comes out on her near side', () => {
    const h = makeFrost(12, 4);
    placeHero(h, CX, CZ + 9);
    const e = dummy(h, CX - 5, CZ);
    freezeEnemy(h.game, e);
    h.game.boss = fakeQueen(CX, CZ);
    let struck = 0;
    onQueenStruck(h.game, () => struck++);
    launchBlock(
      h.game,
      h.rule.blocks.find((b) => b.enemyId === e.id)!,
      1,
      0
    );
    for (let i = 0; i < 90; i++) h.rule.update(h.game, FIXED_DT);
    expect(struck).toBe(1);
    expect(e.state).toBe('stunned');
    expect(e.x).toBeLessThan(CX - 1.2);
    expect(1000 - e.hp).toBe(RULE_TUNING.block.shatterInsideDamage);
  });
});

describe('2. ice keeps the chance to be tamed', () => {
  const FLOOR = TUNING.enemies.tameThreshold * 100 + 1;

  it('every source counts above the floor and none starts wavering; the first hit after the ice does', () => {
    const h = makeFrost(21);
    placeHero(h, -4, 0);
    const e = dummy(h, 5, 0, 100);
    freezeEnemy(h.game, e);
    damageEnemy(h.game, e, 10, null, 'assist', {});
    expect(e.hp).toBe(90);
    damageEnemy(h.game, e, 10, null, 'burn', {});
    expect(e.hp).toBe(80);
    const before = e.hp;
    triggerReaction(h.game, e, 'bloom', 'earth', 'fire');
    expect(e.hp).toBeLessThan(before);
    // Magma Burst also burns; without this the burn would be the first hit after the ice.
    e.burnT = 0;
    damageEnemy(h.game, e, 500, 'fire', 'melee', { heroHit: true, castId: 3 });
    expect(e.hp).toBeCloseTo(FLOOR, 6);
    expect(e.state).toBe('frozen');
    expect(e.wavering).toBe(false);
    tick(h, 0.25);
    damageEnemy(h.game, e, 500, 'fire', 'melee', { heroHit: true, heavy: true, castId: 4, dirX: 1, dirZ: 0 });
    const block = h.rule.blocks.find((b) => b.enemyId === e.id)!;
    expect(block.state).toBe('slide');
    damageEnemy(h.game, e, 500, null, 'burn', {});
    expect(e.hp).toBeCloseTo(FLOOR, 6);
    tick(h, 1.2);
    expect(e.state).not.toBe('frozen');
    expect(e.wavering).toBe(false);
    expect(e.waverUsed).toBe(false);
    expect(e.hp).toBeCloseTo(FLOOR, 6);
    damageEnemy(h.game, e, 2, 'fire', 'melee', { heroHit: true, castId: 5 });
    expect(e.wavering).toBe(true);
  });

  it('an enemy frozen below the threshold keeps its health', () => {
    const h = makeFrost(22);
    const e = dummy(h, 5, 0, 20, 100);
    freezeEnemy(h.game, e);
    damageEnemy(h.game, e, 50, 'fire', 'melee', { heroHit: true, castId: 3 });
    damageEnemy(h.game, e, 50, null, 'burn', {});
    expect(e.hp).toBe(20);
    expect(e.wavering).toBe(false);
    expect(e.state).toBe('frozen');
  });

  it('a burning frozen enemy burns down to the floor only', () => {
    const h = makeFrost(23);
    placeHero(h, -4, 0);
    const e = dummy(h, 5, 0, 40, 100);
    freezeEnemy(h.game, e);
    e.burnT = 3;
    e.burnDps = 20;
    tick(h, 2.5);
    expect(e.state).toBe('frozen');
    expect(e.hp).toBeCloseTo(FLOOR, 6);
  });
});

describe('3. no thaw while sliding', () => {
  it('the countdown stands still in state slide', () => {
    const h = makeFrost(31);
    const c = h.game.isletCenter(1);
    const e = dummy(h, c.x - 5, c.z);
    freezeEnemy(h.game, e, 0.5);
    const block = h.rule.blocks.find((b) => b.enemyId === e.id)!;
    for (let i = 0; i < 27; i++) h.rule.update(h.game, FIXED_DT);
    const left = block.left;
    launchBlock(h.game, block, 1, 0);
    for (let i = 0; i < 20; i++) h.rule.update(h.game, FIXED_DT);
    expect(block.state).toBe('slide');
    expect(e.state).toBe('frozen');
    expect(block.left).toBe(left);
    expect(h.rule.blocks).toContain(block);
  });
});

describe("4. Mammoss's snowball", () => {
  function rolling(
    seed: number,
    team: readonly PlayableId[] = HERO_ORDER
  ): { h: Harness; e: EnemyState; cx: number; cz: number } {
    const h = makeFrost(seed, 1, team);
    h.game.god = true;
    const c = h.game.isletCenter(1);
    placeHero(h, c.x - 4, c.z);
    const e = h.game.spawnEnemy('mammoss', c.x + 5, c.z);
    e.graceT = 0;
    e.state = 'circle';
    e.attackCd = 0;
    tick(h, FIXED_DT);
    tick(h, TUNING.enemies.mammoss.rollTime + 0.25);
    expect(e.state).toBe('charge');
    expect(mammossBallView(e)!.active).toBe(true);
    return { h, e, cx: c.x, cz: c.z };
  }

  function boltAtBall(h: Harness, e: EnemyState, castId: number): void {
    const b = mammossBallView(e)!;
    h.game.spawnProjectile({
      kind: 'heroBolt',
      element: 'light',
      owner: 'hero',
      source: 'bolt',
      x: b.x,
      y: 0.9,
      z: b.z,
      dirX: 1,
      dirZ: 0,
      speed: 0.5,
      radius: 0.3,
      damage: 5,
      maxT: 0.05,
      homing: 0,
      castId,
    });
  }

  it('hit back with nobody else around it rolls home and freezes the Mammoss', () => {
    const { h, e } = rolling(41);
    boltAtBall(h, e, 77);
    tick(h, 1.6);
    expect(e.state).toBe('frozen');
    expect(mammossBallView(e)!.active).toBe(false);
    expect(h.rule.blocks.some((b) => b.enemyId === e.id)).toBe(true);
  });

  it('rolls home even when hit at the very end of its way', () => {
    const { h, e } = rolling(42);
    let guard = 0;
    while (mammossBallView(e)!.travelled < 9 && e.state === 'charge' && guard++ < 200) tick(h, FIXED_DT);
    expect(e.state).toBe('charge');
    boltAtBall(h, e, 77);
    tick(h, 2.5);
    expect(e.state).toBe('frozen');
  });

  const FROST_TEAM: readonly PlayableId[] = ['hushowl', 'glinthare', 'mammoss'];

  /** Presses an ability with manual aim along (dirX, dirZ), the cursor `reach` away. */
  function press(h: Harness, key: 'qPressed' | 'ePressed', dirX: number, dirZ: number, reach: number): void {
    const hero = h.game.activeHero();
    const f = h.frame;
    f.autoAim = false;
    f.aimX = dirX;
    f.aimZ = dirZ;
    f.cursorX = hero.x + dirX * reach;
    f.cursorZ = hero.z + dirZ * reach;
    f[key] = true;
    tick(h, FIXED_DT);
    f[key] = false;
  }

  it('Blizzard Wings turn it, but only inside their cone', () => {
    for (const front of [true, false]) {
      const { h, e } = rolling(43, FROST_TEAM);
      const b = mammossBallView(e)!;
      placeHero(h, b.x - 3, b.z);
      press(h, 'ePressed', front ? 1 : -1, 0, 3);
      expect(h.game.activeHero().cooldowns.e).toBeGreaterThan(0);
      expect(mammossBallView(e)!.turned).toBe(front);
    }
  });

  it('Silent Dive turns it where it lands', () => {
    const { h, e } = rolling(44, FROST_TEAM);
    const hero = h.game.activeHero();
    const b = mammossBallView(e)!;
    placeHero(h, b.x - TUNING.enemies.mammoss.ballSpeed * FROST_KITS.silentDive.airtime, b.z + 5);
    press(h, 'qPressed', 0, -1, 4);
    expect(hero.leapDur).toBeGreaterThan(0);
    let guard = 0;
    while (hero.leapDur > 0 && guard++ < 120) {
      expect(mammossBallView(e)!.turned).toBe(false);
      tick(h, FIXED_DT);
    }
    expect(mammossBallView(e)!.turned).toBe(true);
  });

  it("the snow hare's burst turns it", () => {
    const { h, e } = rolling(45, ['glinthare', 'hushowl', 'mammoss']);
    const b = mammossBallView(e)!;
    placeHero(h, b.x - 1, b.z + 2);
    press(h, 'qPressed', 0, 1, 4);
    expect(h.game.frostKits.hares).toHaveLength(1);
    expect(mammossBallView(e)!.turned).toBe(false);
    h.game.frostKits.hares[0]!.remaining = 0;
    tick(h, FIXED_DT);
    expect(mammossBallView(e)!.turned).toBe(true);
  });

  it('a ball a hero has turned rolls through the heroes without hurting them', () => {
    for (const turned of [true, false]) {
      const { h, e } = rolling(46);
      h.game.god = false;
      const b = mammossBallView(e)!;
      const hero = h.game.activeHero();
      if (turned) {
        boltAtBall(h, e, 77);
        // Between the ball and the Mammoss it now rolls home to.
        placeHero(h, (b.x + e.x) / 2, b.z);
      } else {
        placeHero(h, b.x - 1.5, b.z);
      }
      hero.invuln = 0;
      tick(h, 0.6);
      expect(h.game.stats.damageTakenBySource.ball ?? 0).toBe(turned ? 0 : TUNING.enemies.mammoss.ballDamage);
    }
  });

  const leave: [string, (h: Harness, e: EnemyState) => void][] = [
    ['frozen', (h, e) => void freezeEnemy(h.game, e)],
    ['staggered', (h, e) => staggerEnemy(h.game, e, 1)],
    ['wavering', (h, e) => startWaver(h.game, e)],
    ['dead', (h, e) => void damageEnemy(h.game, e, 1e6, null, 'test', {})],
  ];
  for (const [name, act] of leave) {
    it(`melts when the Mammoss is ${name}`, () => {
      const { h, e } = rolling(43);
      const melts = h.audio.count('snowRoll');
      act(h, e);
      expect(mammossBallView(e)!.active).toBe(false);
      tick(h, FIXED_DT * 2);
      expect(mammossBallView(e)!.active).toBe(false);
      expect(h.audio.count('snowRoll')).toBe(melts + 1);
      tick(h, 0.2);
      expect(h.audio.count('snowRoll')).toBe(melts + 1);
    });
  }

  function deflections(h: Harness, seconds: number): number {
    const before = h.audio.count('iceLaunch');
    tick(h, seconds);
    return h.audio.count('iceLaunch') - before;
  }

  it('one thorn patch and one tornado each turn it once', () => {
    for (const zone of ['thorns', 'tornadoes'] as const) {
      const { h, e, cx, cz } = rolling(44);
      dummy(h, cx - 1, cz + 7);
      const b = mammossBallView(e)!;
      const common = { x: b.x, z: b.z, radius: 6, t: 0, dur: 5, tick: 0, tickInterval: 9, damage: 0, castId: 500 };
      if (zone === 'thorns') {
        h.game.thorns.push({ ...common, slowDur: 0, slowFactor: 1, element: 'earth', view: null } as never);
      } else {
        h.game.tornadoes.push({ ...common, pull: 0, view: null, viewT: 9, vx: 0, vz: 0 } as never);
      }
      expect(deflections(h, 0.4), zone).toBe(1);
    }
  });

  it('one glitter trail turns it once', () => {
    const h0 = rolling(45);
    const { h, e, cx, cz } = h0;
    dummy(h, cx - 1, cz + 7);
    const hero = h.game.activeHero();
    castGlitterRun(h.game, hero);
    const run = h.game.frostKits.trails[0]!;
    const b = mammossBallView(e)!;
    for (let i = 0; i < 6; i++) h.game.frostKits.trails.push({ ...run, x: b.x - i * 0.5, z: b.z, view: null });
    expect(deflections(h, 0.4)).toBe(1);
  });
});

describe('5. Long Winter', () => {
  it('crumbles standing sentinels without lances when it begins', () => {
    const h = makeFrost(51, 4);
    h.game.director.startBoss(h.game);
    h.game.god = true;
    const b = h.game.boss as QueenBoss;
    const st = queenStateOf(b)!;
    tick(h, QUEEN_TUNING.introTime + 0.1);
    b.graceT = 0;
    b.invulnT = 0;
    b.phase = 3;
    b.hp = b.maxHp * 0.2;
    b.state = 'idle';
    b.attackCd = 999;
    st.sentinelT = 999;
    st.sighT = 999;
    st.hushT = 999;
    st.winterEveryT = 0.5;
    let woke = 0;
    onSentinelWake(h.game, () => woke++);
    expect(raiseSentinels(h.game, 2, b.x, b.z)).toHaveLength(2);
    const shatters = h.audio.count('iceShatter');
    tick(h, 0.6);
    expect(b.winter.phase).toBe(1);
    expect(h.rule.blocks.filter((x) => x.kind === 'sentinel')).toHaveLength(0);
    expect(h.audio.count('iceShatter')).toBe(shatters + 2);
    tick(h, 2);
    expect(woke).toBe(0);
  });
});

describe('6. light stays light', () => {
  /** Runs `act`, then reports how the hits on one tough dummy felt and what the stage rule was told. */
  function feel(team: readonly PlayableId[], act: (h: Harness) => void, seconds: number) {
    const h = makeFrost(61, 1, team);
    const c = h.game.isletCenter(1);
    placeHero(h, c.x, c.z);
    h.game.activeHero().yaw = 0;
    const e = dummy(h, c.x, c.z + 2.6, 1e6);
    const rule = h.game.rule as { onEnemyHit?: unknown };
    const hits: HitInfo[] = [];
    rule.onEnemyHit = (_g: Game, _e: EnemyState, hit: HitInfo) => void hits.push({ ...hit });
    let strongest = 0;
    let seq = e.hitSeq;
    const told: boolean[] = [];
    h.game.onHeroHitEnemy = (_e, _a, heavy) => void told.push(heavy);
    act(h);
    const n = Math.round(seconds / FIXED_DT);
    for (let i = 0; i < n; i++) {
      h.game.stepFixed(FIXED_DT);
      if (e.hitSeq !== seq) strongest = Math.max(strongest, e.hitStrength);
      seq = e.hitSeq;
      e.vx = e.vz = 0;
    }
    return { hits, strongest, told, heavySounds: h.audio.count('hitHeavy') };
  }

  const hold = (h: Harness): void => {
    h.frame.attackHeld = true;
    h.frame.aimX = 0;
    h.frame.aimZ = 1;
  };

  for (const id of ['rippleDrake', 'zephyrPip', 'pingwing', 'hushowl', 'foxfire'] as const) {
    it(`${id}: the shot that counts as heavy feels light`, () => {
      const r = feel([id, 'cinderKit', 'cometPup'], hold, 3);
      expect(r.hits.some((x) => x.heavy && x.heroHit && !x.ability)).toBe(true);
      expect(r.heavySounds).toBe(0);
      expect(r.strongest).toBeCloseTo(0.55, 6);
      expect(r.told).not.toContain(true);
    });
  }

  const casts: [string, PlayableId, (h: Harness) => void][] = [
    ['Swoop', 'pingwing', (h) => void castSwoop(h.game, h.game.activeHero(), 0, 1)],
    ['Sonar', 'pingwing', (h) => void castSonar(h.game, h.game.activeHero())],
    ['Foxfire Trio', 'foxfire', (h) => void castFoxfireTrio(h.game, h.game.activeHero(), 0, 1)],
    ['Boil Over', 'kettletoad', (h) => void castBoilOver(h.game, h.game.activeHero())],
  ];
  for (const [name, id, cast] of casts) {
    it(`${name} feels light and counts as heavy`, () => {
      const r = feel([id, 'cinderKit', 'cometPup'], cast, 1.6);
      expect(r.hits.length).toBeGreaterThan(0);
      expect(r.hits.filter((x) => x.ability).every((x) => x.heavy)).toBe(true);
      expect(r.hits.some((x) => x.ability)).toBe(true);
      expect(r.heavySounds).toBe(0);
      expect(r.strongest).toBeLessThan(0.6);
      expect(r.told).not.toContain(true);
    });
  }

  it('a combo finisher still feels heavy', () => {
    const r = feel(['cinderKit', 'cometPup', 'rippleDrake'], hold, 3);
    expect(r.heavySounds).toBeGreaterThan(0);
    expect(r.strongest).toBeCloseTo(1.25, 6);
  });
});

describe('7. auto-aim for abilities', () => {
  for (const aim of ['auto', 'manual'] as const) {
    for (const slot of ['q', 'e'] as const) {
      it(`${aim} ${slot} prefers a frozen enemy although the next basic hit is light`, () => {
        const team: PlayableId[] =
          slot === 'q' ? ['mammoss', 'cinderKit', 'cometPup'] : ['hushowl', 'cinderKit', 'cometPup'];
        const h = makeFrost(71, 4, team);
        placeHero(h, CX, CZ);
        const hero = h.game.activeHero();
        hero.yaw = 0;
        hero.attackStep = 0;
        hero.volleySeq = 0;
        dummy(h, CX - 0.4, CZ + 2.2);
        const frozen = dummy(h, CX + 1.6, CZ + 3.6);
        freezeEnemy(h.game, frozen);
        tick(h, 0.25);
        placeHero(h, CX, CZ);
        hero.yaw = 0;
        h.frame.autoAim = aim === 'auto';
        h.frame.facingCone = aim === 'auto' ? 0 : 1;
        h.frame.aimX = 0;
        h.frame.aimZ = 1;
        if (slot === 'q') h.frame.qPressed = true;
        else h.frame.ePressed = true;
        h.game.stepFixed(FIXED_DT);
        expect(hero.castId).toBeGreaterThan(0);
        const want = Math.atan2(frozen.x - CX, frozen.z - CZ);
        const got = slot === 'q' ? Math.atan2(h.game.frostKits.rolls[0]!.dirX, h.game.frostKits.rolls[0]!.dirZ) : want;
        expect(got).toBeCloseTo(want, 1);
        if (slot === 'e') {
          const block = h.rule.blocks.find((b) => b.enemyId === frozen.id)!;
          expect(block.state).toBe('slide');
          if (aim === 'auto') expect(hero.targetId).toBe(frozen.id);
        }
      });
    }
  }

  it('a well-placed sentinel has no reluctance for an ability, and still 3 m for a light hit', () => {
    const h = makeFrost(72, 4);
    placeHero(h, CX, CZ);
    const s = raiseSentinels(h.game, 1, CX, CZ)[0]!;
    s.x = CX;
    s.z = CZ + 3;
    h.game.boss = fakeQueen(CX, CZ + 6);
    const of = (ability?: boolean): number => h.rule.aimProps(h.game, ability).find((p) => p.id === s.id)!.reluctance;
    expect(of()).toBe(RULE_TUNING.sentinel.lightReluctance);
    expect(of(true)).toBe(RULE_TUNING.sentinel.heavyReluctance);
    h.game.boss = fakeQueen(CX, CZ - 6);
    expect(of(true)).toBe(Infinity);
  });
});

describe('8. cracks mean something on sentinels', () => {
  it('five light hits crumble one harmlessly; one swing counts once', () => {
    const h = makeFrost(81, 4);
    placeHero(h, CX, CZ + 9);
    const s = raiseSentinels(h.game, 1, CX, CZ)[0]!;
    const near = dummy(h, s.x + 1.2, s.z);
    let woke = 0;
    let gain = 0;
    onSentinelWake(h.game, () => woke++);
    const play = h.audio.play.bind(h.audio);
    h.audio.play = (name, o) => {
      if (name === 'iceShatter') gain = o?.gain ?? 1;
      return play(name, o);
    };
    for (let c = 1; c <= 4; c++) {
      h.rule.onStrike(h.game, s.x, s.z, 0.5, 5, hitInfo(c));
      h.rule.onStrike(h.game, s.x, s.z, 0.5, 5, hitInfo(c));
    }
    expect(h.rule.blocks).toContain(s);
    expect(s.cracks).toBeCloseTo(0.8, 6);
    h.rule.onStrike(h.game, s.x, s.z, 0.5, 5, hitInfo(0, false, false));
    expect(h.rule.blocks).toContain(s);
    expect(h.rule.onStrike(h.game, s.x, s.z, 0.5, 5, hitInfo(5))).toBe(true);
    expect(h.rule.blocks).not.toContain(s);
    expect(near.hp).toBe(1000);
    expect(gain).toBeGreaterThan(0);
    expect(gain).toBeLessThan(0.85);
    h.rule.update(h.game, 8);
    expect(woke).toBe(0);
  });

  it('a frozen enemy never crumbles from cracks', () => {
    const h = makeFrost(82);
    const e = dummy(h, 5, 0);
    freezeEnemy(h.game, e);
    for (let c = 1; c <= 9; c++) damageEnemy(h.game, e, 1, null, 'assist', { heroHit: false, castId: c });
    expect(e.state).toBe('frozen');
    expect(h.rule.blocks.find((b) => b.enemyId === e.id)!.cracks).toBe(1);
  });
});

describe('9. no garbage per frame', () => {
  it('reuses the shot hit and the ball view', () => {
    const h = makeFrost(91, 1, ['rippleDrake', 'cinderKit', 'cometPup']);
    const seen = new Set<HitInfo>();
    const rule = h.game.rule as { onStrike: unknown };
    rule.onStrike = (_g: Game, _x: number, _z: number, _r: number, _d: number, hit: HitInfo) => {
      seen.add(hit);
      return false;
    };
    const c = h.game.isletCenter(1);
    for (let i = 0; i < 2; i++) {
      h.game.spawnProjectile({
        kind: 'heroBolt',
        element: 'water',
        owner: 'hero',
        source: 'bolt',
        x: c.x + i,
        y: 1,
        z: c.z,
        dirX: 1,
        dirZ: 0,
        speed: 5,
        radius: 0.3,
        damage: 1,
        maxT: 1,
        homing: 0,
      });
    }
    tick(h, 0.2);
    expect(seen.size).toBe(1);
    const m = dummy(h, 5, 0, 100, 100, 'mammoss');
    m.state = 'circle';
    tick(h, FIXED_DT);
    expect(mammossBallView(m)).not.toBeNull();
    expect(mammossBallView(m)).toBe(mammossBallView(m));
  });
});

describe('10. launch spots', () => {
  it('names the point 1.6 m behind every resting sentinel, from reused objects, and none without a boss', () => {
    const h = makeFrost(101, 4);
    placeHero(h, CX, CZ + 9);
    const set = raiseSentinels(h.game, 2, CX, CZ);
    h.rule.update(h.game, FIXED_DT);
    expect(h.rule.launchSpots).toHaveLength(0);
    const queen = fakeQueen(CX, CZ);
    h.game.boss = queen;
    h.rule.update(h.game, FIXED_DT);
    const list = h.rule.launchSpots;
    expect(list.map((s) => s.id).sort()).toEqual(set.map((s) => s.id).sort());
    for (const spot of list) {
      const s = set.find((x) => x.id === spot.id)!;
      const d = Math.hypot(s.x - CX, s.z - CZ);
      expect(Math.hypot(spot.x - s.x, spot.z - s.z)).toBeCloseTo(1.6, 6);
      expect(Math.hypot(spot.x - CX, spot.z - CZ)).toBeCloseTo(d + 1.6, 6);
    }
    const first = list[0]!;
    h.rule.update(h.game, FIXED_DT);
    expect(h.rule.launchSpots).toBe(list);
    expect(list[0]).toBe(first);
    launchBlock(h.game, set[0]!, 1, 0);
    h.rule.update(h.game, FIXED_DT);
    expect(list.map((s) => s.id)).toEqual([set[1]!.id]);
    h.game.boss = null;
    h.rule.update(h.game, FIXED_DT);
    expect(list).toHaveLength(0);
    expect(PLAYABLES.cinderKit.combo.length).toBeGreaterThan(1);
  });
});
