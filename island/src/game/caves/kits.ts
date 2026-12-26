import { leaveAttack } from '../attack-chain.ts';
import type { TelegraphView } from '../../core/contracts.ts';
import type { HeroState, InputFrame } from '../entities.ts';
import { setAnim } from '../entities.ts';
import { damageEnemy, sfx } from '../combat.ts';
import type { Game } from '../sim.ts';
import { TUNING } from '../tuning.ts';
import { clamp, dist, yawFromDir } from '../util.ts';
import { readAllyErupt } from './allies.ts';
import type { AllyEruptProbe } from './allies.ts';

export const CAVE_KITS = {
  shellSpin: {
    cooldown: 7,
    usefulRange: 8.8,
    distance: 9,
    speed: 27,
    radius: 1.45,
    damage: 24,
    knockback: 0.9,
    damageTakenMul: 0.5,
    crystalFactor: 0.5,
    bounceThreshold: 0.2,
    trailInterval: 0.045,
    trailHeight: 0.35,
    castAnim: 0.25,
    botMin: 1.0,
    botMax: 8.6,
  },
  tidalShell: {
    cooldown: 13,
    usefulRange: 0,
    absorb: 35,
    duration: 4,
    puddleCount: 3,
    puddleRadius: 0.75,
    puddleDuration: 6,
    puddleSpread: 1.1,
    pushRadius: 3.8,
    pushDistance: 1.2,
    bossPushMul: 0.25,
    bubbleRadius: 2.2,
    viewRefresh: 0.2,
    castAnim: 0.3,
    botLowHpFrac: 0.45,
  },
  burrow: {
    cooldown: 9,
    usefulRange: 0,
    duration: 0.9,
    speedMul: 1.5,
    radius: 2.6,
    damage: 34,
    knockback: 1.3,
    vulnDuration: 0.35,
    electrifyRadius: 2.6,
    crystalFactor: 0.5,
    sinkFactor: 1.15,
    /** Out of sight after this long; only the mound shows from then on. */
    sinkTime: 0.14,
    popTime: 0.3,
    castAnim: 0.9,
    botMin: 0.8,
    botMax: 6.2,
  },
  geode: {
    cooldown: 12,
    usefulRange: 0,
    duration: 4,
    healPerSec: 4,
    healRadius: 3.2,
    triggerRadius: 3.2,
    shardCount: 3,
    shardDamage: 9,
    shardInterval: 0.6,
    shardSpeed: 15,
    shardRange: 5,
    shardRadius: 0.22,
    shardSpread: 0.34,
    shardHoming: 0.4,
    shardHeight: 0.9,
    shatterDamage: 26,
    shatterRadius: 3.2,
    shatterKnockback: 1.3,
    crystalFactor: 0.5,
    visualRadius: 0.9,
    castAnim: 0.3,
    botMax: 3.2,
    botMaxActive: 1,
  },
  swoop: {
    cooldown: 6,
    usefulRange: 8.4,
    distance: 8,
    speed: 24,
    radius: 1.55,
    damage: 20,
    knockback: 0.7,
    hover: 0.2,
    hoverHeight: 0.7,
    refund: 2,
    refundHits: 3,
    bounceThreshold: 0.55,
    crystalFactor: 0.5,
    trailInterval: 0.045,
    trailHeight: 0.4,
    castAnim: 0.333,
    botMin: 1.0,
    botMax: 8.4,
  },
  sonar: {
    cooldown: 11,
    usefulRange: 8,
    radius: 8,
    expandTime: 0.6,
    damage: 10,
    slow: 0.35,
    slowDuration: 3,
    crystalFactor: 0.4,
    castAnim: 0.3,
    botMin: 0,
    botMax: 7.8,
  },
} as const;

export type CaveKitId = keyof typeof CAVE_KITS;

export type KitVisualKind = 'geode' | 'tidalShell' | 'burrowHero' | 'burrowEnemy' | 'burrowAlly';

interface KitVisualFields {
  kind: KitVisualKind;
  x: number;
  z: number;
  radius: number;
  remaining: number;
  hits: number;
  strength: number;
  flashSeq: number;
  phase: number;
}

export type KitVisual = Readonly<KitVisualFields>;

export interface GeodeEffect {
  ownerIndex: number;
  x: number;
  z: number;
  elapsed: number;
  cd: number;
  view: TelegraphView | null;
  done: boolean;
  volleys: number;
  healFxT: number;
  flashSeq: number;
  visual: KitVisualFields;
  castId: number;
}

export interface TidalEffect {
  casterIndex: number;
  remaining: number;
  /** What it could take when it was cast. */
  full: number;
  timeLeft: number;
  view: TelegraphView | null;
  viewT: number;
  done: boolean;
  hits: number;
  flashSeq: number;
  visual: KitVisualFields;
}

export interface SonarEffect {
  x: number;
  z: number;
  elapsed: number;
  hitIds: Set<number>;
  view: TelegraphView | null;
  done: boolean;
  castId: number;
}

interface EnemyBurrowVisual extends KitVisualFields {
  ownerId: number;
}

interface AllyBurrowVisual extends KitVisualFields {
  ownerId: number;
}

export interface KitState {
  tidal: TidalEffect[];
  geodes: GeodeEffect[];
  sonars: SonarEffect[];
  vulnLocks: number[];
  swoopTravelLeft: number[];
  swoopPhase: number[];
  geodeShardIds: Set<number>;
  snapIds: number[];
  snapHp: number[];
  snapX: number[];
  snapZ: number[];
  snapCount: number;
  readonly visuals: readonly KitVisual[];
  burrowHeroVisuals: (KitVisualFields | undefined)[];
  burrowEnemyVisuals: EnemyBurrowVisual[];
  burrowAllyVisuals: AllyBurrowVisual[];
  allyProbe: AllyEruptProbe;
  absorb(game: Game, amount: number): number;
}

function makeVisual(kind: KitVisualKind, radius: number): KitVisualFields {
  return {
    kind,
    x: 0,
    z: 0,
    radius,
    remaining: 1,
    hits: 0,
    strength: 0,
    flashSeq: 0,
    phase: 0,
  };
}

export function createKitState(): KitState {
  return {
    tidal: [],
    geodes: [],
    sonars: [],
    vulnLocks: [],
    swoopTravelLeft: [],
    swoopPhase: [],
    geodeShardIds: new Set(),
    snapIds: [],
    snapHp: [],
    snapX: [],
    snapZ: [],
    snapCount: 0,
    visuals: [],
    burrowHeroVisuals: [],
    burrowEnemyVisuals: [],
    burrowAllyVisuals: [],
    allyProbe: { x: 0, z: 0, progress: 0 },
    absorb(game: Game, amount: number): number {
      return absorbTidalDamage(game, this, amount);
    },
  };
}

function resetHeroSlots(kits: KitState, count: number): void {
  kits.vulnLocks.length = count;
  kits.swoopTravelLeft.length = count;
  kits.swoopPhase.length = count;
  for (let i = 0; i < count; i++) {
    kits.vulnLocks[i] = 0;
    kits.swoopTravelLeft[i] = 0;
    kits.swoopPhase[i] = 0;
  }
}

export function clearKitState(game: Game): void {
  const kits = game.kits;
  if (!kits) return;
  for (const e of kits.tidal) {
    e.done = true;
    e.view?.destroy();
    e.view = null;
  }
  for (const g of kits.geodes) {
    g.done = true;
    g.view?.destroy();
    g.view = null;
  }
  for (const s of kits.sonars) {
    s.done = true;
    s.view?.destroy();
    s.view = null;
  }
  kits.tidal.length = 0;
  kits.geodes.length = 0;
  kits.sonars.length = 0;
  kits.snapCount = 0;
  kits.geodeShardIds.clear();
  resetHeroSlots(kits, game.heroes?.length ?? 0);
  (kits.visuals as KitVisualFields[]).length = 0;
  kits.burrowHeroVisuals.length = 0;
  kits.burrowEnemyVisuals.length = 0;
  kits.burrowAllyVisuals.length = 0;
}

function hasActiveLocks(kits: KitState): boolean {
  for (let i = 0; i < kits.vulnLocks.length; i++) if (kits.vulnLocks[i]! > 0) return true;
  return false;
}

function hasActiveEffects(kits: KitState): boolean {
  return kits.tidal.length > 0 || kits.geodes.length > 0 || kits.sonars.length > 0 || hasActiveLocks(kits);
}

function hasActiveGeodes(kits: KitState): boolean {
  for (let i = 0; i < kits.geodes.length; i++) if (!kits.geodes[i]!.done) return true;
  return false;
}

function tickLocksPre(game: Game, kits: KitState, dt: number): void {
  let locked = false;
  for (let i = 0; i < kits.vulnLocks.length; i++) {
    const v = kits.vulnLocks[i]!;
    if (v > 0) {
      const next = Math.max(0, v - dt);
      kits.vulnLocks[i] = next;
      if (next > 0) locked = true;
    }
  }
  if (!locked) return;
  const hero = game.activeHero();
  if (hero.down) return;
  const lock = kits.vulnLocks[game.activeIndex] ?? 0;
  if (lock <= 0) return;
  hero.invuln = 0;
  hero.shieldTimer = 0;
  const frame = game.frame;
  frame.dodgePressed = false;
  frame.swapPressed = false;
  frame.pickHero = -1;
  game.latch.dodge = false;
  game.latch.swap = false;
  game.latch.pick = -1;
  game.buffers.swap = 0;
  game.buffers.pick = -1;
}

function tickLocksPostHero(game: Game, kits: KitState): void {
  for (let i = 0; i < game.heroes.length; i++) {
    if ((kits.vulnLocks[i] ?? 0) <= 0) continue;
    const h = game.heroes[i]!;
    h.invuln = 0;
    h.shieldTimer = 0;
  }
}

export function isBurrowLocked(game: Game, hero: HeroState): boolean {
  const kits = game.kits;
  if (!kits) return false;
  return (kits.vulnLocks[hero.index] ?? 0) > 0;
}

function burstDoneTidal(game: Game, kits: KitState): void {
  for (let i = kits.tidal.length - 1; i >= 0; i--) {
    const e = kits.tidal[i]!;
    if (e.done) {
      burstTidal(game, e);
      kits.tidal.splice(i, 1);
    }
  }
}

export function hasActiveTidalShell(game: Game): boolean {
  const kits = game.kits;
  if (!kits) return false;
  for (let i = 0; i < kits.tidal.length; i++) if (!kits.tidal[i]!.done) return true;
  return false;
}

export function activeGeodeCount(game: Game): number {
  const kits = game.kits;
  if (!kits) return 0;
  let count = 0;
  for (let i = 0; i < kits.geodes.length; i++) if (!kits.geodes[i]!.done) count++;
  return count;
}

export function absorbHeroDamage(game: Game, _hero: HeroState, amount: number): number {
  const kits = game.kits;
  return kits ? kits.absorb(game, amount) : 0;
}

function absorbTidalDamage(game: Game, kits: KitState, amount: number): number {
  if (kits.tidal.length === 0 || amount <= 0) return 0;
  let left = amount;
  let absorbed = 0;
  for (let k = 0; k < kits.tidal.length && left > 0; k++) {
    const e = kits.tidal[k]!;
    if (e.done || e.remaining <= 0) continue;
    const take = Math.min(e.remaining, left);
    e.remaining -= take;
    left -= take;
    absorbed += take;
    e.hits++;
    e.flashSeq++;
    if (e.remaining <= 0) e.done = true;
    const v = e.visual;
    v.hits = e.hits;
    v.flashSeq = e.flashSeq;
    v.strength = clamp(e.remaining / e.full, 0, 1);
  }
  if (absorbed > 0) {
    let anyDone = false;
    for (let k = 0; k < kits.tidal.length; k++) {
      if (kits.tidal[k]!.done) {
        anyDone = true;
        break;
      }
    }
    if (anyDone) burstDoneTidal(game, kits);
  }
  return absorbed;
}

export function kitStepPre(game: Game, dt: number): void {
  const kits = game.kits;
  if (!hasActiveEffects(kits)) return;
  tickLocksPre(game, kits, dt);
  if (hasActiveGeodes(kits)) {
    detectGeodeHits(game, kits);
    syncEnemySnapshot(game, kits);
  }
}

export function kitStepPost(game: Game, dt: number): void {
  const kits = game.kits;
  if (hasActiveEffects(kits)) {
    if (hasActiveGeodes(kits)) {
      if (!consumeGeodeShardHits(game, kits)) detectGeodeHits(game, kits);
      syncEnemySnapshot(game, kits);
    }
    postTick(game, kits, dt);
  }
  refreshKitVisuals(game, kits);
}

function refreshKitVisuals(game: Game, kits: KitState): void {
  const list = kits.visuals as KitVisualFields[];
  let n = 0;
  const geodeCfg = CAVE_KITS.geode;
  for (let i = 0; i < kits.geodes.length; i++) {
    const g = kits.geodes[i]!;
    if (g.done) continue;
    const v = g.visual;
    v.x = g.x;
    v.z = g.z;
    v.radius = geodeCfg.visualRadius;
    v.remaining = clamp(1 - g.elapsed / geodeCfg.duration, 0, 1);
    v.hits = g.volleys;
    v.strength = g.elapsed > geodeCfg.duration - 0.9 ? clamp((g.elapsed - (geodeCfg.duration - 0.9)) / 0.9, 0, 1) : 0;
    v.flashSeq = g.flashSeq;
    list[n++] = v;
  }
  const shellCfg = CAVE_KITS.tidalShell;
  const anchor = game.heroes.length > 0 ? game.activeHero() : null;
  for (let i = 0; i < kits.tidal.length; i++) {
    const t = kits.tidal[i]!;
    if (t.done) continue;
    const v = t.visual;
    if (anchor) {
      v.x = anchor.x;
      v.z = anchor.z;
    }
    v.radius = shellCfg.bubbleRadius;
    v.remaining = clamp(t.timeLeft / shellCfg.duration, 0, 1);
    v.hits = t.hits;
    v.strength = clamp(t.remaining / t.full, 0, 1);
    v.flashSeq = t.flashSeq;
    list[n++] = v;
  }
  const heroes = game.heroes;
  if (heroes) {
    const burrowCfg = CAVE_KITS.burrow;
    const heroRecs = kits.burrowHeroVisuals;
    for (let i = 0; i < heroes.length; i++) {
      const h = heroes[i];
      if (!h || h.down || h.leapKind !== 'burrow') continue;
      let v = heroRecs[i];
      if (!v) {
        v = makeVisual('burrowHero', burrowCfg.radius);
        v.phase = i * 2.17 + 0.5;
        heroRecs[i] = v;
      }
      v.kind = 'burrowHero';
      v.x = h.x;
      v.z = h.z;
      v.radius = burrowCfg.radius;
      v.remaining = clamp(1 - h.leapT / burrowCfg.duration, 0, 1);
      v.hits = 0;
      v.strength = 1.0;
      v.flashSeq = 0;
      list[n++] = v;
    }
  }
  const enemies = game.enemies;
  if (enemies) {
    const enemyRecs = kits.burrowEnemyVisuals;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e || e.wild !== 'geodig' || e.state !== 'charge' || e.attackKind !== 'burrow') continue;
      let v: EnemyBurrowVisual | undefined;
      for (let j = 0; j < enemyRecs.length; j++) {
        if (enemyRecs[j]!.ownerId === e.id) {
          v = enemyRecs[j];
          break;
        }
      }
      if (!v) {
        v = { ...makeVisual('burrowEnemy', e.radius), ownerId: e.id };
        enemyRecs.push(v);
      }
      v.kind = 'burrowEnemy';
      v.x = e.x;
      v.z = e.z;
      v.radius = e.radius;
      v.remaining = clamp(1 - e.attackT / Math.max(0.001, e.attackDur), 0, 1);
      v.hits = 0;
      v.strength = 1.05;
      v.flashSeq = 0;
      v.phase = e.id * 1.37;
      list[n++] = v;
    }
  }
  const assists = game.assists;
  if (assists) {
    const allyRecs = kits.burrowAllyVisuals;
    const probe = kits.allyProbe;
    for (let i = 0; i < assists.length; i++) {
      const a = assists[i];
      if (!a || !readAllyErupt(a, probe)) continue;
      let v: AllyBurrowVisual | undefined;
      for (let j = 0; j < allyRecs.length; j++) {
        if (allyRecs[j]!.ownerId === a.id) {
          v = allyRecs[j];
          break;
        }
      }
      if (!v) {
        v = { ...makeVisual('burrowAlly', TUNING.assist.geodig.radius), ownerId: a.id };
        allyRecs.push(v);
      }
      v.kind = 'burrowAlly';
      v.x = probe.x;
      v.z = probe.z;
      v.radius = TUNING.assist.geodig.radius;
      v.remaining = 1 - clamp(probe.progress, 0, 1);
      v.hits = 0;
      v.strength = 1.35;
      v.flashSeq = 0;
      v.phase = Math.floor((probe.x + probe.z) * 0.5) * 0.7;
      list[n++] = v;
    }
  }
  list.length = n;
}

function makeBubbleView(game: Game, x: number, z: number): TelegraphView {
  const cfg = CAVE_KITS.tidalShell;
  const view = game.vfx.telegraph(
    { kind: 'circle', x, z, radius: cfg.bubbleRadius },
    false,
    game.elementColor('water')
  );
  view.setProgress(1);
  return view;
}

export function castTidalShell(game: Game, hero: HeroState): boolean {
  const cfg = CAVE_KITS.tidalShell;
  const kits = game.kits;
  game.beginCast(hero);
  hero.cooldowns.e = cfg.cooldown;
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
  setAnim(hero.anim, 'cast', cfg.castAnim);
  sfx(game, 'waterCast', hero.x, hero.z, 0.9);
  game.vfx.burst('waterBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.5, z: hero.z } as never, {
    radius: cfg.bubbleRadius,
  });
  const effect: TidalEffect = {
    casterIndex: hero.index,
    remaining: cfg.absorb * hero.arcaneMul,
    full: cfg.absorb * hero.arcaneMul,
    timeLeft: cfg.duration,
    view: makeBubbleView(game, hero.x, hero.z),
    viewT: cfg.viewRefresh,
    done: false,
    hits: 0,
    flashSeq: 0,
    visual: makeVisual('tidalShell', cfg.bubbleRadius),
  };
  kits.tidal.push(effect);
  game.abilityArea(hero.x, hero.z, cfg.bubbleRadius, 'water', hero.castId);
  return true;
}

function burstTidal(game: Game, effect: TidalEffect): void {
  const cfg = CAVE_KITS.tidalShell;
  effect.view?.destroy();
  effect.view = null;
  const anchor = game.activeHero();
  const cx = anchor ? anchor.x : 0;
  const cz = anchor ? anchor.z : 0;
  const py = game.world.heightAt(cx, cz);
  const base = effect.casterIndex * 0.7;
  for (let i = 0; i < cfg.puddleCount; i++) {
    const ang = base + (i / cfg.puddleCount) * Math.PI * 2;
    const px = cx + Math.sin(ang) * cfg.puddleSpread;
    const pz = cz + Math.cos(ang) * cfg.puddleSpread;
    game.addPuddle(px, pz, cfg.puddleRadius, cfg.puddleDuration, 'tidal');
    game.vfx.burst('waterBurst', { x: px, y: game.world.heightAt(px, pz) + 0.3, z: pz } as never, {
      radius: cfg.puddleRadius * 0.6,
    });
  }
  game.vfx.burst('waterBurst', { x: cx, y: py + 0.4, z: cz } as never, { radius: cfg.pushRadius * 0.7 });
  game.vfx.burst('windBurst', { x: cx, y: py + 0.5, z: cz } as never, { radius: cfg.pushRadius * 0.6 });
  sfx(game, 'waterBurst', cx, cz, 0.85);
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i];
    if (!e) continue;
    if (e.state === 'dead' || e.state === 'purified' || e.state === 'frozen' || e.graceT > 0) continue;
    const dx = e.x - cx;
    const dz = e.z - cz;
    const d = Math.hypot(dx, dz);
    if (d > cfg.pushRadius + e.radius) continue;
    const nx = d > 1e-4 ? dx / d : Math.sin(base);
    const nz = d > 1e-4 ? dz / d : Math.cos(base);
    const amount = cfg.pushDistance * (e.isBoss ? cfg.bossPushMul : 1);
    game.moveEntity(e.x, e.z, nx * amount, nz * amount, e.radius);
    e.x = game.moveResX;
    e.z = game.moveResZ;
  }
}

export function castShellSpin(game: Game, hero: HeroState, aimX: number, aimZ: number): boolean {
  const cfg = CAVE_KITS.shellSpin;
  let dx = aimX;
  let dz = aimZ;
  const l = Math.hypot(dx, dz);
  if (l < 1e-4) {
    dx = Math.sin(hero.yaw);
    dz = Math.cos(hero.yaw);
  } else {
    dx /= l;
    dz /= l;
  }
  const duration = cfg.distance / cfg.speed;
  game.beginCast(hero);
  hero.cooldowns.q = cfg.cooldown;
  hero.dashKind = 'shellSpin';
  hero.dashT = duration;
  hero.dashDirX = dx;
  hero.dashDirZ = dz;
  hero.dashIgniteT = 0;
  hero.dashHits.clear();
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
  hero.guardT = Math.max(hero.guardT, duration);
  hero.yaw = yawFromDir(dx, dz);
  setAnim(hero.anim, 'charge', duration);
  sfx(game, 'waterCast', hero.x, hero.z, 0.8);
  game.vfx.burst('waterBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.5, z: hero.z } as never, {
    radius: cfg.radius * 0.65,
  });
  return true;
}

export function updateShellSpin(game: Game, hero: HeroState, dt: number): void {
  const cfg = CAVE_KITS.shellSpin;
  const left = hero.dashT;
  const stepDist = Math.min(cfg.speed * dt, left * cfg.speed);
  hero.dashT = Math.max(0, left - dt);
  const ox = hero.x;
  const oz = hero.z;
  const ix = hero.dashDirX * stepDist;
  const iz = hero.dashDirZ * stepDist;
  game.moveEntity(ox, oz, ix, iz, hero.radius);
  const ax = game.moveResX - ox;
  const az = game.moveResZ - oz;
  hero.x = game.moveResX;
  hero.z = game.moveResZ;
  hero.y = 0;
  const residualX = ix - ax;
  const residualZ = iz - az;
  if (stepDist > 1e-5 && Math.hypot(residualX, residualZ) > stepDist * cfg.bounceThreshold) {
    let nx = residualX;
    let nz = residualZ;
    const nl = Math.hypot(nx, nz);
    if (nl < 1e-4) {
      nx = -hero.dashDirX;
      nz = -hero.dashDirZ;
    } else {
      nx /= nl;
      nz /= nl;
    }
    const dot = hero.dashDirX * nx + hero.dashDirZ * nz;
    hero.dashDirX -= 2 * dot * nx;
    hero.dashDirZ -= 2 * dot * nz;
    const dl = Math.hypot(hero.dashDirX, hero.dashDirZ) || 1;
    hero.dashDirX /= dl;
    hero.dashDirZ /= dl;
    hero.dashHits.clear();
    game.vfx.burst('dust', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.25, z: hero.z } as never, {
      radius: cfg.radius * 0.6,
    });
  }
  hero.yaw = yawFromDir(hero.dashDirX, hero.dashDirZ);
  game.abilityArea(hero.x, hero.z, cfg.radius, 'water', hero.castId);
  hero.guardT = Math.max(hero.guardT, hero.dashT);
  hero.dashIgniteT -= dt;
  if (hero.dashIgniteT <= 0) {
    hero.dashIgniteT = cfg.trailInterval;
    game.vfx.burst(
      'dashTrail',
      {
        x: hero.x,
        y: game.world.heightAt(hero.x, hero.z) + cfg.trailHeight,
        z: hero.z,
      } as never,
      { color: game.elementColor('water') }
    );
  }
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i];
    if (!e) continue;
    if (e.state === 'dead' || e.graceT > 0 || e.state === 'purified') continue;
    if (hero.dashHits.has(e.id)) continue;
    if (dist(e.x, e.z, hero.x, hero.z) > cfg.radius + e.radius) continue;
    hero.dashHits.add(e.id);
    const dx = e.x - hero.x;
    const dz = e.z - hero.z;
    const l = Math.hypot(dx, dz) || 1;
    damageEnemy(game, e, cfg.damage, 'water', 'ability', {
      heroHit: true,
      heavy: true,
      ability: true,
      castId: hero.castId,
      knockback: cfg.knockback,
      dirX: dx / l,
      dirZ: dz / l,
    });
  }
  game.damageCrystalsAt(hero.x, hero.z, cfg.radius + 0.25, cfg.damage * cfg.crystalFactor, {
    heroHit: true,
    heavy: true,
    ability: true,
    dirX: hero.dashDirX,
    dirZ: hero.dashDirZ,
    castId: hero.castId,
  });
  if (hero.dashT <= 0) {
    hero.dashT = 0;
    hero.dashKind = null;
    hero.y = 0;
    if (hero.anim.name === 'charge') {
      hero.anim.name = null;
      hero.anim.seq++;
    }
  }
}

export function castBurrow(game: Game, hero: HeroState): boolean {
  const cfg = CAVE_KITS.burrow;
  game.beginCast(hero);
  hero.cooldowns.q = cfg.cooldown;
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
  hero.leapKind = 'burrow';
  hero.leapT = 0;
  hero.leapDur = cfg.duration;
  hero.leapStartX = hero.x;
  hero.leapStartZ = hero.z;
  hero.leapTargetX = hero.x;
  hero.leapTargetZ = hero.z;
  hero.invuln = Math.max(hero.invuln, cfg.duration);
  hero.y = 0;
  game.buffers.attack = 0;
  game.buffers.swap = 0;
  setAnim(hero.anim, 'leap', cfg.duration);
  sfx(game, 'earthSlam', hero.x, hero.z, 0.7);
  game.vfx.burst('earthBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.25, z: hero.z } as never, {
    radius: cfg.radius * 0.55,
  });
  return true;
}

export function updateBurrow(game: Game, hero: HeroState, dt: number, frame?: InputFrame): void {
  const cfg = CAVE_KITS.burrow;
  const input = frame ?? game.frame;
  hero.leapT += dt;
  const left = cfg.duration - hero.leapT;
  const wantAttack = input.attackPressed || game.buffers.attack > 0;
  if (wantAttack || left <= 0) {
    eruptBurrow(game, hero);
    return;
  }
  let mx = input.moveX;
  let mz = input.moveZ;
  const ml = Math.hypot(mx, mz);
  if (ml > 1e-4) {
    mx /= ml;
    mz /= ml;
    const speed = hero.speed * cfg.speedMul;
    game.moveEntity(hero.x, hero.z, mx * speed * dt, mz * speed * dt, hero.radius);
    hero.x = game.moveResX;
    hero.z = game.moveResZ;
    hero.yaw = yawFromDir(mx, mz);
  }
  hero.vx = 0;
  hero.vz = 0;
  hero.invuln = Math.max(hero.invuln, dt + 0.02);
  hero.y = -hero.height * cfg.sinkFactor * clamp(hero.leapT / cfg.sinkTime, 0, 1);
}

function eruptBurrow(game: Game, hero: HeroState): void {
  const cfg = CAVE_KITS.burrow;
  const kits = game.kits;
  hero.leapDur = 0;
  hero.leapT = 0;
  hero.leapKind = null;
  hero.y = 0;
  hero.vx = 0;
  hero.vz = 0;
  hero.invuln = 0;
  hero.shieldTimer = 0;
  game.buffers.attack = 0;
  game.buffers.swap = 0;
  setAnim(hero.anim, 'leap', cfg.popTime);
  kits.vulnLocks[hero.index] = cfg.vulnDuration;
  const py = game.world.heightAt(hero.x, hero.z);
  game.vfx.burst('earthBurst', { x: hero.x, y: py + 0.2, z: hero.z } as never, { radius: cfg.radius });
  game.vfx.burst('lightBurst', { x: hero.x, y: py + 0.45, z: hero.z } as never, {
    radius: cfg.radius * 0.85,
    color: game.elementColor('light'),
  });
  sfx(game, 'earthSlam', hero.x, hero.z, 0.85);
  sfx(game, 'lightBurst', hero.x, hero.z, 0.75);
  game.shake(0.25);
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i];
    if (!e) continue;
    if (e.state === 'dead' || e.graceT > 0 || e.state === 'purified') continue;
    if (dist(e.x, e.z, hero.x, hero.z) > cfg.radius + e.radius) continue;
    const dx = e.x - hero.x;
    const dz = e.z - hero.z;
    const l = Math.hypot(dx, dz) || 1;
    damageEnemy(game, e, cfg.damage, 'light', 'ability', {
      heroHit: true,
      heavy: true,
      ability: true,
      castId: hero.castId,
      knockback: cfg.knockback,
      dirX: dx / l,
      dirZ: dz / l,
    });
  }
  game.electrifyAt(hero.x, hero.z, cfg.electrifyRadius, 3, hero.castId);
  game.damageCrystalsAt(hero.x, hero.z, cfg.radius, cfg.damage * cfg.crystalFactor, {
    heroHit: true,
    heavy: true,
    ability: true,
    dirX: 0,
    dirZ: 1,
    castId: hero.castId,
  });
  game.abilityArea(hero.x, hero.z, cfg.radius, 'light', hero.castId);
  game.rule?.onHeavySlam?.(game, hero.x, hero.z, true);
}

/** True while a familiar is fully below ground, so only its mound is drawn. */
export function heroUnderground(hero: HeroState): boolean {
  return hero.leapKind === 'burrow' && hero.leapT >= CAVE_KITS.burrow.sinkTime;
}

export function plantGeode(game: Game, hero: HeroState): boolean {
  const cfg = CAVE_KITS.geode;
  const kits = game.kits;
  const { x, z } = hero;
  if (!hasActiveGeodes(kits)) {
    kits.snapCount = 0;
    syncEnemySnapshot(game, kits);
  }
  game.beginCast(hero);
  hero.cooldowns.e = cfg.cooldown;
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
  setAnim(hero.anim, 'cast', cfg.castAnim);
  sfx(game, 'lightCast', x, z, 0.8);
  const py = game.world.heightAt(x, z);
  game.vfx.burst('lightBurst', { x, y: py + 0.4, z } as never, {
    radius: cfg.visualRadius * 1.4,
    color: game.elementColor('light'),
  });
  const view = game.vfx.telegraph(
    { kind: 'ring', x, z, inner: cfg.healRadius - 0.22, outer: cfg.healRadius },
    false,
    game.elementColor('light')
  );
  view.setProgress(1);
  game.abilityArea(x, z, cfg.visualRadius, 'light', hero.castId);
  kits.geodes.push({
    ownerIndex: hero.index,
    x,
    z,
    elapsed: 0,
    cd: 0,
    view,
    done: false,
    volleys: 0,
    healFxT: 0,
    flashSeq: 0,
    visual: makeVisual('geode', cfg.visualRadius),
    castId: hero.castId,
  });
  return true;
}

function syncEnemySnapshot(game: Game, kits: KitState): void {
  const list = game.enemies;
  while (kits.snapIds.length < list.length) {
    kits.snapIds.push(0);
    kits.snapHp.push(0);
    kits.snapX.push(0);
    kits.snapZ.push(0);
  }
  kits.snapCount = list.length;
  for (let i = 0; i < list.length; i++) {
    const e = list[i]!;
    kits.snapIds[i] = e.id;
    kits.snapHp[i] = e.hp;
    kits.snapX[i] = e.x;
    kits.snapZ[i] = e.z;
  }
}

function findSnapById(kits: KitState, id: number): number {
  for (let i = 0; i < kits.snapCount; i++) if (kits.snapIds[i] === id) return i;
  return -1;
}

function enemyStillExists(game: Game, id: number): boolean {
  for (let i = 0; i < game.enemies.length; i++) if (game.enemies[i]!.id === id) return true;
  return false;
}

function detectGeodeHits(game: Game, kits: KitState): void {
  if (!hasActiveGeodes(kits)) return;
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i];
    if (!e) continue;
    const idx = findSnapById(kits, e.id);
    if (idx >= 0 && e.hp < kits.snapHp[idx]! - 1e-6) {
      tryTriggerGeodes(game, kits, e.x, e.z);
    }
  }
  for (let i = 0; i < kits.snapCount; i++) {
    const id = kits.snapIds[i]!;
    if (!enemyStillExists(game, id)) {
      tryTriggerGeodes(game, kits, kits.snapX[i]!, kits.snapZ[i]!);
    }
  }
}

function consumeGeodeShardHits(game: Game, kits: KitState): boolean {
  if (kits.geodeShardIds.size === 0) return false;
  let impacted = false;
  for (const id of kits.geodeShardIds) {
    let alive = false;
    for (let i = 0; i < game.projectiles.length; i++) {
      const p = game.projectiles[i]!;
      if (p.id === id && !p.dead) {
        alive = true;
        break;
      }
    }
    if (!alive) {
      kits.geodeShardIds.delete(id);
      impacted = true;
    }
  }
  return impacted;
}

function tryTriggerGeodes(game: Game, kits: KitState, hitX: number, hitZ: number): void {
  const cfg = CAVE_KITS.geode;
  for (let i = 0; i < kits.geodes.length; i++) {
    const g = kits.geodes[i]!;
    if (g.done || g.cd > 0) continue;
    if (dist(g.x, g.z, hitX, hitZ) > cfg.triggerRadius) continue;
    fireGeodeShards(game, kits, g, hitX, hitZ);
    g.cd = cfg.shardInterval;
  }
}

function fireGeodeShards(game: Game, kits: KitState, g: GeodeEffect, tx: number, tz: number): void {
  const cfg = CAVE_KITS.geode;
  let baseYaw = Math.atan2(tx - g.x, tz - g.z);
  if (!Number.isFinite(baseYaw) || (Math.abs(tx - g.x) < 1e-4 && Math.abs(tz - g.z) < 1e-4)) baseYaw = 0;
  const y = game.world.heightAt(g.x, g.z) + cfg.shardHeight;
  for (let i = 0; i < cfg.shardCount; i++) {
    const offset = (i - (cfg.shardCount - 1) / 2) * cfg.shardSpread;
    const ang = baseYaw + offset;
    const dx = Math.sin(ang);
    const dz = Math.cos(ang);
    const spawned = game.spawnProjectile({
      kind: 'shard',
      element: 'light',
      owner: 'hero',
      source: 'ability',
      x: g.x + dx * cfg.shardRadius,
      y,
      z: g.z + dz * cfg.shardRadius,
      dirX: dx,
      dirZ: dz,
      speed: cfg.shardSpeed,
      radius: cfg.shardRadius,
      damage: cfg.shardDamage,
      maxT: cfg.shardRange / cfg.shardSpeed,
      homing: cfg.shardHoming,
      heavy: true,
      castId: g.castId,
      ability: true,
    });
    kits.geodeShardIds.add(spawned.id);
  }
  g.volleys++;
  g.flashSeq++;
  g.visual.hits = g.volleys;
  g.visual.flashSeq = g.flashSeq;
  game.vfx.burst('lightBurst', { x: g.x, y: y + 0.1, z: g.z } as never, {
    radius: cfg.visualRadius,
    color: game.elementColor('light'),
  });
  sfx(game, 'lightCast', g.x, g.z, 0.55, 1.2);
}

function shatterGeode(game: Game, g: GeodeEffect): void {
  const cfg = CAVE_KITS.geode;
  g.done = true;
  g.view?.destroy();
  g.view = null;
  const py = game.world.heightAt(g.x, g.z);
  game.vfx.burst('lightBurst', { x: g.x, y: py + 0.5, z: g.z } as never, {
    radius: cfg.shatterRadius,
    color: game.elementColor('light'),
  });
  sfx(game, 'lightBurst', g.x, g.z, 0.8);
  game.shake(0.18);
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i];
    if (!e) continue;
    if (e.state === 'dead' || e.graceT > 0 || e.state === 'purified') continue;
    if (dist(e.x, e.z, g.x, g.z) > cfg.shatterRadius + e.radius) continue;
    const dx = e.x - g.x;
    const dz = e.z - g.z;
    const l = Math.hypot(dx, dz) || 1;
    damageEnemy(game, e, cfg.shatterDamage, 'light', 'ability', {
      heroHit: true,
      heavy: true,
      ability: true,
      castId: g.castId,
      knockback: cfg.shatterKnockback,
      dirX: dx / l,
      dirZ: dz / l,
    });
  }
  game.electrifyAt(g.x, g.z, cfg.shatterRadius, 3, g.castId);
  game.damageCrystalsAt(g.x, g.z, cfg.shatterRadius, cfg.shatterDamage * cfg.crystalFactor, {
    heroHit: true,
    heavy: true,
    ability: true,
    dirX: 0,
    dirZ: 1,
    castId: g.castId,
  });
  game.abilityArea(g.x, g.z, cfg.shatterRadius, 'light', g.castId);
}

export function castSwoop(game: Game, hero: HeroState, aimX: number, aimZ: number): boolean {
  const cfg = CAVE_KITS.swoop;
  const kits = game.kits;
  let dx = aimX;
  let dz = aimZ;
  const l = Math.hypot(dx, dz);
  if (l < 1e-4) {
    dx = Math.sin(hero.yaw);
    dz = Math.cos(hero.yaw);
  } else {
    dx /= l;
    dz /= l;
  }
  const travelTime = cfg.distance / cfg.speed;
  game.beginCast(hero);
  hero.cooldowns.q = cfg.cooldown;
  hero.dashKind = 'swoop';
  hero.dashT = travelTime + cfg.hover;
  hero.dashDirX = dx;
  hero.dashDirZ = dz;
  hero.dashIgniteT = 0;
  hero.dashHits.clear();
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
  hero.y = 0;
  hero.yaw = yawFromDir(dx, dz);
  kits.swoopTravelLeft[hero.index] = cfg.distance;
  kits.swoopPhase[hero.index] = 0;
  setAnim(hero.anim, 'charge', travelTime);
  sfx(game, 'windCast', hero.x, hero.z, 0.85);
  game.vfx.burst('windBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.5, z: hero.z } as never, {
    radius: cfg.radius * 0.65,
  });
  return true;
}

export function updateSwoop(game: Game, hero: HeroState, dt: number): void {
  const cfg = CAVE_KITS.swoop;
  const kits = game.kits;
  const phase = kits.swoopPhase[hero.index] ?? 0;
  if (phase === 0) {
    const left = kits.swoopTravelLeft[hero.index] ?? 0;
    const stepDist = Math.min(cfg.speed * dt, left);
    const ox = hero.x;
    const oz = hero.z;
    game.moveEntity(ox, oz, hero.dashDirX * stepDist, hero.dashDirZ * stepDist, hero.radius);
    hero.x = game.moveResX;
    hero.z = game.moveResZ;
    const moved = Math.hypot(hero.x - ox, hero.z - oz);
    const remaining = moved < stepDist * cfg.bounceThreshold ? 0 : Math.max(0, left - stepDist);
    kits.swoopTravelLeft[hero.index] = remaining;
    hero.dashT = Math.max(0, hero.dashT - dt);
    const progress = clamp((cfg.distance - remaining) / cfg.distance, 0, 1);
    game.abilityArea(hero.x, hero.z, cfg.radius, 'wind', hero.castId);
    hero.y = Math.sin(progress * Math.PI * 0.5) * cfg.hoverHeight;
    hero.dashIgniteT -= dt;
    if (hero.dashIgniteT <= 0) {
      hero.dashIgniteT = cfg.trailInterval;
      game.vfx.burst(
        'dashTrail',
        {
          x: hero.x,
          y: game.world.heightAt(hero.x, hero.z) + cfg.trailHeight + hero.y,
          z: hero.z,
        } as never,
        { color: game.elementColor('wind') }
      );
    }
    for (let i = game.enemies.length - 1; i >= 0; i--) {
      const e = game.enemies[i];
      if (!e) continue;
      if (e.state === 'dead' || e.graceT > 0 || e.state === 'purified') continue;
      if (hero.dashHits.has(e.id)) continue;
      if (dist(e.x, e.z, hero.x, hero.z) > cfg.radius + e.radius) continue;
      hero.dashHits.add(e.id);
      const dx = e.x - hero.x;
      const dz = e.z - hero.z;
      const l = Math.hypot(dx, dz) || 1;
      damageEnemy(game, e, cfg.damage, 'wind', 'ability', {
        heroHit: true,
        hitHeavy: true,
        ability: true,
        castId: hero.castId,
        knockback: cfg.knockback,
        dirX: l > 1e-4 ? dx / l : hero.dashDirX,
        dirZ: l > 1e-4 ? dz / l : hero.dashDirZ,
      });
    }
    game.damageCrystalsAt(hero.x, hero.z, cfg.radius + 0.2, cfg.damage * cfg.crystalFactor, {
      heroHit: true,
      heavy: true,
      ability: true,
      dirX: hero.dashDirX,
      dirZ: hero.dashDirZ,
      castId: hero.castId,
    });
    if (remaining <= 0 || hero.dashT <= 0) {
      kits.swoopPhase[hero.index] = 1;
      hero.dashT = cfg.hover;
      if (hero.dashHits.size >= cfg.refundHits) {
        hero.cooldowns.q = Math.max(0, hero.cooldowns.q - cfg.refund);
      }
      setAnim(hero.anim, 'leap', cfg.hover);
    }
    return;
  }
  hero.dashT = Math.max(0, hero.dashT - dt);
  hero.y = cfg.hoverHeight * clamp(hero.dashT / cfg.hover, 0, 1);
  if (hero.dashT <= 0) {
    hero.dashT = 0;
    hero.dashKind = null;
    hero.y = 0;
    hero.vx = 0;
    hero.vz = 0;
    if (hero.anim.name === 'leap' || hero.anim.name === 'charge') {
      hero.anim.name = null;
      hero.anim.seq++;
    }
  }
}

export function castSonar(game: Game, hero: HeroState): boolean {
  const cfg = CAVE_KITS.sonar;
  const kits = game.kits;
  game.beginCast(hero);
  hero.cooldowns.e = cfg.cooldown;
  leaveAttack(hero);
  hero.vx = 0;
  hero.vz = 0;
  setAnim(hero.anim, 'cast', cfg.castAnim);
  sfx(game, 'windCast', hero.x, hero.z, 0.85);
  game.vfx.burst('windBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.45, z: hero.z } as never, {
    radius: cfg.radius * 0.35,
    color: game.elementColor('wind'),
  });
  const view = game.vfx.telegraph(
    { kind: 'ring', x: hero.x, z: hero.z, inner: cfg.radius - 0.5, outer: cfg.radius },
    false,
    game.elementColor('wind')
  );
  view.setProgress(0);
  game.abilityArea(hero.x, hero.z, cfg.radius, 'wind', hero.castId);
  kits.sonars.push({
    x: hero.x,
    z: hero.z,
    elapsed: 0,
    hitIds: new Set(),
    view,
    done: false,
    castId: hero.castId,
  });
  return true;
}

function postTick(game: Game, kits: KitState, dt: number): void {
  postTickTidal(game, kits, dt);
  postTickGeodes(game, kits, dt);
  postTickSonars(game, kits, dt);
  tickLocksPostHero(game, kits);
}

function postTickTidal(game: Game, kits: KitState, dt: number): void {
  if (kits.tidal.length === 0) return;
  const cfg = CAVE_KITS.tidalShell;
  const activeHero = game.activeHero();
  for (let i = kits.tidal.length - 1; i >= 0; i--) {
    const e = kits.tidal[i]!;
    if (e.done) {
      e.view?.destroy();
      e.view = null;
      kits.tidal.splice(i, 1);
      continue;
    }
    e.timeLeft -= dt;
    if (e.timeLeft <= 0) {
      e.done = true;
      burstTidal(game, e);
      kits.tidal.splice(i, 1);
      continue;
    }
    e.viewT -= dt;
    if (e.viewT <= 0 && activeHero) {
      e.viewT = cfg.viewRefresh;
      e.view?.destroy();
      e.view = makeBubbleView(game, activeHero.x, activeHero.z);
    }
  }
}

function postTickGeodes(game: Game, kits: KitState, dt: number): void {
  if (kits.geodes.length === 0) return;
  const cfg = CAVE_KITS.geode;
  for (let i = kits.geodes.length - 1; i >= 0; i--) {
    const g = kits.geodes[i]!;
    if (g.done) {
      kits.geodes.splice(i, 1);
      continue;
    }
    g.elapsed += dt;
    const nextCd = g.cd - dt;
    g.cd = nextCd <= 1e-6 ? 0 : nextCd;
    const hero = game.activeHero();
    if (!hero.down && dist(hero.x, hero.z, g.x, g.z) <= cfg.healRadius) {
      if (game.healHero(hero, cfg.healPerSec * dt * game.powerOf(g.castId)) > 0) {
        g.healFxT -= dt;
        if (g.healFxT <= 0) {
          g.healFxT = 1;
          game.vfx.burst('heal', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.6, z: hero.z } as never);
          sfx(game, 'heal', hero.x, hero.z, 0.45, 1.15);
        }
      }
    }
    if (g.elapsed >= cfg.duration) {
      shatterGeode(game, g);
      kits.geodes.splice(i, 1);
    }
  }
  if (kits.geodes.length === 0) {
    kits.snapCount = 0;
    kits.geodeShardIds.clear();
  }
}

function postTickSonars(game: Game, kits: KitState, dt: number): void {
  if (kits.sonars.length === 0) return;
  const cfg = CAVE_KITS.sonar;
  for (let i = kits.sonars.length - 1; i >= 0; i--) {
    const s = kits.sonars[i]!;
    if (s.done) {
      kits.sonars.splice(i, 1);
      continue;
    }
    s.elapsed += dt;
    const p = clamp(s.elapsed / cfg.expandTime, 0, 1);
    const radius = cfg.radius * p;
    s.view?.setProgress(p);
    for (let k = game.enemies.length - 1; k >= 0; k--) {
      const e = game.enemies[k];
      if (!e) continue;
      if (e.state === 'dead' || e.graceT > 0 || e.state === 'purified') continue;
      if (s.hitIds.has(e.id)) continue;
      if (dist(e.x, e.z, s.x, s.z) > radius + e.radius) continue;
      s.hitIds.add(e.id);
      const dx = e.x - s.x;
      const dz = e.z - s.z;
      const l = Math.hypot(dx, dz) || 1;
      damageEnemy(game, e, cfg.damage, 'wind', 'ability', {
        heroHit: true,
        hitHeavy: true,
        ability: true,
        castId: s.castId,
        knockback: 0,
        dirX: dx / l,
        dirZ: dz / l,
      });
      if ((e.state as string) !== 'dead' && (e.state as string) !== 'purified' && e.graceT <= 0) {
        e.slowT = Math.max(e.slowT, cfg.slowDuration);
        e.slowFactor = Math.min(e.slowFactor, 1 - cfg.slow);
      }
    }
    if (radius > 0) {
      game.damageCrystalsAt(s.x, s.z, radius, cfg.damage * cfg.crystalFactor, {
        heroHit: true,
        heavy: true,
        ability: true,
        dirX: 0,
        dirZ: 1,
        castId: s.castId,
      });
    }
    if (s.elapsed >= cfg.expandTime) {
      s.done = true;
      s.view?.destroy();
      s.view = null;
      kits.sonars.splice(i, 1);
    }
  }
}
