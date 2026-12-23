import type { TelegraphView } from '../../core/contracts.ts';
import type { HeroState, InputFrame } from '../entities.ts';
import { setAnim } from '../entities.ts';
import { damageEnemy, sfx } from '../combat.ts';
import type { Game } from '../sim.ts';
import { clamp, dist, yawFromDir } from '../util.ts';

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
    sinkFactor: 0.55,
    castAnim: 0.9,
    botMin: 0.8,
    botMax: 6.2,
  },
  geode: {
    cooldown: 12,
    usefulRange: 6,
    range: 6,
    castAhead: 3.5,
    duration: 8,
    triggerRadius: 2.4,
    shardCount: 3,
    shardDamage: 9,
    shardInterval: 0.6,
    shardSpeed: 15,
    shardRange: 5,
    shardRadius: 0.22,
    shardSpread: 0.34,
    shardHoming: 0.4,
    shardHeight: 0.9,
    shatterDamage: 20,
    shatterRadius: 2.8,
    shatterKnockback: 1.3,
    crystalFactor: 0.5,
    visualRadius: 0.9,
    castAnim: 0.3,
    botMax: 5.8,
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

interface GeodeEffect {
  ownerIndex: number;
  x: number;
  z: number;
  elapsed: number;
  cd: number;
  view: TelegraphView | null;
  done: boolean;
}

interface TidalEffect {
  casterIndex: number;
  remaining: number;
  timeLeft: number;
  view: TelegraphView | null;
  viewT: number;
  done: boolean;
}

interface SonarEffect {
  x: number;
  z: number;
  elapsed: number;
  hitIds: Set<number>;
  view: TelegraphView | null;
  done: boolean;
}

interface HpBinding {
  hero: HeroState;
  value: number;
}

interface KitRuntime {
  lastTime: number;
  tidal: TidalEffect[];
  geodes: GeodeEffect[];
  sonars: SonarEffect[];
  vulnLocks: number[];
  hpBindings: (HpBinding | null)[];
  absorbedFull: boolean[];
  swoopTravelLeft: number[];
  swoopPhase: number[];
  geodeShardIds: Set<number>;
  snapIds: number[];
  snapHp: number[];
  snapX: number[];
  snapZ: number[];
  snapCount: number;
}

const runtimes = new WeakMap<Game, KitRuntime>();

function createRuntime(game: Game): KitRuntime {
  const heroCount = game.heroes.length;
  return {
    lastTime: game.time,
    tidal: [],
    geodes: [],
    sonars: [],
    vulnLocks: new Array<number>(heroCount).fill(0),
    hpBindings: new Array<HpBinding | null>(heroCount).fill(null),
    absorbedFull: new Array<boolean>(heroCount).fill(false),
    swoopTravelLeft: new Array<number>(heroCount).fill(0),
    swoopPhase: new Array<number>(heroCount).fill(0),
    geodeShardIds: new Set(),
    snapIds: [],
    snapHp: [],
    snapX: [],
    snapZ: [],
    snapCount: 0,
  };
}

export function ensureKitRuntime(game: Game): KitRuntime {
  let rt = runtimes.get(game);
  if (rt) return rt;
  rt = createRuntime(game);
  runtimes.set(game, rt);
  const original = game.stepFixed;
  const runtime = rt;
  game.stepFixed = (dt: number): void => {
    kitStep(game, runtime, dt, original);
  };
  return rt;
}

function kitStep(game: Game, rt: KitRuntime, dt: number, run: (this: Game, dt: number) => void): void {
  if (game.time + 1e-6 < rt.lastTime) clearRuntime(game, rt);
  if (game.mode !== 'playing') {
    if (hasActiveEffects(rt)) clearRuntime(game, rt);
    run.call(game, dt);
    rt.lastTime = game.time;
    return;
  }
  tickLocksPre(game, rt, dt);
  const geodesActive = hasActiveGeodes(rt);
  if (geodesActive) {
    detectGeodeHits(game, rt);
    syncEnemySnapshot(game, rt);
  }
  run.call(game, dt);
  if (game.mode !== 'playing') {
    if (hasActiveEffects(rt)) clearRuntime(game, rt);
    rt.lastTime = game.time;
    return;
  }
  clearAbsorbedHitState(game, rt);
  if (geodesActive || hasActiveGeodes(rt)) {
    if (hasActiveGeodes(rt) && !consumeGeodeShardHits(game, rt)) detectGeodeHits(game, rt);
    syncEnemySnapshot(game, rt);
  }
  postTick(game, rt, dt);
  rt.lastTime = game.time;
}

function hasActiveEffects(rt: KitRuntime): boolean {
  return rt.tidal.length > 0 || rt.geodes.length > 0 || rt.sonars.length > 0 || rt.hpBindings.some((b) => b !== null);
}

function hasActiveGeodes(rt: KitRuntime): boolean {
  for (let i = 0; i < rt.geodes.length; i++) if (!rt.geodes[i]!.done) return true;
  return false;
}

function clearRuntime(game: Game, rt: KitRuntime): void {
  for (const e of rt.tidal) {
    e.done = true;
    e.view?.destroy();
    e.view = null;
  }
  for (const g of rt.geodes) {
    g.done = true;
    g.view?.destroy();
    g.view = null;
  }
  for (const s of rt.sonars) {
    s.done = true;
    s.view?.destroy();
    s.view = null;
  }
  rt.tidal.length = 0;
  rt.geodes.length = 0;
  rt.sonars.length = 0;
  rt.snapCount = 0;
  rt.geodeShardIds.clear();
  for (let i = 0; i < rt.vulnLocks.length; i++) rt.vulnLocks[i] = 0;
  for (let i = 0; i < rt.absorbedFull.length; i++) rt.absorbedFull[i] = false;
  restoreHpBindings(rt);
  void game;
}

function clearAbsorbedHitState(game: Game, rt: KitRuntime): void {
  for (let i = 0; i < game.heroes.length; i++) {
    if (!rt.absorbedFull[i]) continue;
    rt.absorbedFull[i] = false;
    const h = game.heroes[i]!;
    if (h.down) continue;
    h.invuln = 0;
    h.hurtTimer = 0;
    if (h.anim.name === 'hurt') {
      h.anim.name = null;
      h.anim.seq++;
    }
  }
}

function tickLocksPre(game: Game, rt: KitRuntime, dt: number): void {
  let locked = false;
  for (let i = 0; i < rt.vulnLocks.length; i++) {
    const v = rt.vulnLocks[i]!;
    if (v > 0) {
      const next = Math.max(0, v - dt);
      rt.vulnLocks[i] = next;
      if (next > 0) locked = true;
    }
  }
  if (!locked) return;
  const hero = game.activeHero();
  if (hero.down) return;
  const lock = rt.vulnLocks[game.activeIndex] ?? 0;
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

function tickLocksPostHero(game: Game, rt: KitRuntime): void {
  for (let i = 0; i < game.heroes.length; i++) {
    if ((rt.vulnLocks[i] ?? 0) <= 0) continue;
    const h = game.heroes[i]!;
    h.invuln = 0;
    h.shieldTimer = 0;
  }
}

export function isBurrowLocked(game: Game, hero: HeroState): boolean {
  const rt = runtimes.get(game);
  if (!rt) return false;
  return (rt.vulnLocks[hero.index] ?? 0) > 0;
}

function restoreHpBindings(rt: KitRuntime): void {
  for (let i = 0; i < rt.hpBindings.length; i++) {
    const b = rt.hpBindings[i];
    if (!b) continue;
    Object.defineProperty(b.hero, 'hp', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: b.value,
    });
    rt.hpBindings[i] = null;
  }
}

function installHpBindings(game: Game, rt: KitRuntime): void {
  if (rt.hpBindings.length < game.heroes.length) {
    while (rt.hpBindings.length < game.heroes.length) rt.hpBindings.push(null);
  }
  for (let i = 0; i < game.heroes.length; i++) {
    if (rt.hpBindings[i]) continue;
    const hero = game.heroes[i]!;
    const binding: HpBinding = { hero, value: hero.hp };
    rt.hpBindings[i] = binding;
    Object.defineProperty(hero, 'hp', {
      configurable: true,
      enumerable: true,
      get(): number {
        return binding.value;
      },
      set(next: number): void {
        if (!(next < binding.value)) {
          binding.value = next;
          return;
        }
        let dmg = binding.value - next;
        let absorbed = 0;
        for (let k = 0; k < rt.tidal.length; k++) {
          const e = rt.tidal[k]!;
          if (e.done || e.remaining <= 0) continue;
          const take = Math.min(e.remaining, dmg);
          e.remaining -= take;
          dmg -= take;
          absorbed += take;
          if (e.remaining <= 0) e.done = true;
          if (dmg <= 0) break;
        }
        const depleted = rt.tidal.some((e) => e.done);
        binding.value = Math.max(0, binding.value - dmg);
        if (absorbed > 0 && dmg <= 0) rt.absorbedFull[binding.hero.index] = true;
        if (depleted) burstDoneTidal(game, rt);
      },
    });
  }
}

function burstDoneTidal(game: Game, rt: KitRuntime): void {
  for (let i = rt.tidal.length - 1; i >= 0; i--) {
    const e = rt.tidal[i]!;
    if (e.done) {
      burstTidal(game, e);
      rt.tidal.splice(i, 1);
    }
  }
  if (rt.tidal.length === 0) restoreHpBindings(rt);
}

export function hasActiveTidalShell(game: Game): boolean {
  const rt = runtimes.get(game);
  if (!rt) return false;
  for (let i = 0; i < rt.tidal.length; i++) if (!rt.tidal[i]!.done) return true;
  return false;
}

export function activeGeodeCount(game: Game): number {
  const rt = runtimes.get(game);
  if (!rt) return 0;
  let count = 0;
  for (let i = 0; i < rt.geodes.length; i++) if (!rt.geodes[i]!.done) count++;
  return count;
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
  const rt = ensureKitRuntime(game);
  hero.cooldowns.e = cfg.cooldown;
  hero.attacking = false;
  hero.vx = 0;
  hero.vz = 0;
  setAnim(hero.anim, 'cast', cfg.castAnim);
  sfx(game, 'waterCast', hero.x, hero.z, 0.9);
  game.vfx.burst('waterBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.5, z: hero.z } as never, {
    radius: cfg.bubbleRadius,
  });
  const effect: TidalEffect = {
    casterIndex: hero.index,
    remaining: cfg.absorb,
    timeLeft: cfg.duration,
    view: makeBubbleView(game, hero.x, hero.z),
    viewT: cfg.viewRefresh,
    done: false,
  };
  rt.tidal.push(effect);
  installHpBindings(game, rt);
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
    if (e.state === 'dead' || e.state === 'purified' || e.graceT > 0) continue;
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
  ensureKitRuntime(game);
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
  hero.cooldowns.q = cfg.cooldown;
  hero.dashKind = 'shellSpin' as never;
  hero.dashT = duration;
  hero.dashDirX = dx;
  hero.dashDirZ = dz;
  hero.dashIgniteT = 0;
  hero.dashHits.clear();
  hero.attacking = false;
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
      knockback: cfg.knockback,
      dirX: dx / l,
      dirZ: dz / l,
    });
  }
  game.damageCrystalsAt(hero.x, hero.z, cfg.radius + 0.25, cfg.damage * cfg.crystalFactor);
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
  ensureKitRuntime(game);
  hero.cooldowns.q = cfg.cooldown;
  hero.attacking = false;
  hero.vx = 0;
  hero.vz = 0;
  hero.leapKind = 'burrow' as never;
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
  hero.y = -hero.height * cfg.sinkFactor * clamp(hero.leapT / cfg.duration, 0, 1);
}

function eruptBurrow(game: Game, hero: HeroState): void {
  const cfg = CAVE_KITS.burrow;
  const rt = ensureKitRuntime(game);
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
  if (hero.anim.name === 'leap') {
    hero.anim.name = null;
    hero.anim.seq++;
  }
  rt.vulnLocks[hero.index] = cfg.vulnDuration;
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
      knockback: cfg.knockback,
      dirX: dx / l,
      dirZ: dz / l,
    });
  }
  game.electrifyAt(hero.x, hero.z, cfg.electrifyRadius);
  game.damageCrystalsAt(hero.x, hero.z, cfg.radius, cfg.damage * cfg.crystalFactor);
  game.rule?.onHeavySlam?.(game, hero.x, hero.z);
}

export function plantGeode(game: Game, hero: HeroState, x: number, z: number): boolean {
  const cfg = CAVE_KITS.geode;
  const rt = ensureKitRuntime(game);
  if (!hasActiveGeodes(rt)) {
    rt.snapCount = 0;
    syncEnemySnapshot(game, rt);
  }
  hero.cooldowns.e = cfg.cooldown;
  hero.attacking = false;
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
    { kind: 'circle', x, z, radius: cfg.visualRadius },
    false,
    game.elementColor('light')
  );
  view.setProgress(1);
  rt.geodes.push({
    ownerIndex: hero.index,
    x,
    z,
    elapsed: 0,
    cd: 0,
    view,
    done: false,
  });
  return true;
}

function syncEnemySnapshot(game: Game, rt: KitRuntime): void {
  const list = game.enemies;
  while (rt.snapIds.length < list.length) {
    rt.snapIds.push(0);
    rt.snapHp.push(0);
    rt.snapX.push(0);
    rt.snapZ.push(0);
  }
  rt.snapCount = list.length;
  for (let i = 0; i < list.length; i++) {
    const e = list[i]!;
    rt.snapIds[i] = e.id;
    rt.snapHp[i] = e.hp;
    rt.snapX[i] = e.x;
    rt.snapZ[i] = e.z;
  }
}

function findSnapById(rt: KitRuntime, id: number): number {
  for (let i = 0; i < rt.snapCount; i++) if (rt.snapIds[i] === id) return i;
  return -1;
}

function enemyStillExists(game: Game, id: number): boolean {
  for (let i = 0; i < game.enemies.length; i++) if (game.enemies[i]!.id === id) return true;
  return false;
}

function detectGeodeHits(game: Game, rt: KitRuntime): void {
  if (!hasActiveGeodes(rt)) return;
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i];
    if (!e) continue;
    const idx = findSnapById(rt, e.id);
    if (idx >= 0 && e.hp < rt.snapHp[idx]! - 1e-6) {
      tryTriggerGeodes(game, rt, e.x, e.z);
    }
  }
  for (let i = 0; i < rt.snapCount; i++) {
    const id = rt.snapIds[i]!;
    if (!enemyStillExists(game, id)) {
      tryTriggerGeodes(game, rt, rt.snapX[i]!, rt.snapZ[i]!);
    }
  }
}

function consumeGeodeShardHits(game: Game, rt: KitRuntime): boolean {
  if (rt.geodeShardIds.size === 0) return false;
  let impacted = false;
  for (const id of rt.geodeShardIds) {
    let alive = false;
    for (let i = 0; i < game.projectiles.length; i++) {
      const p = game.projectiles[i]!;
      if (p.id === id && !p.dead) {
        alive = true;
        break;
      }
    }
    if (!alive) {
      rt.geodeShardIds.delete(id);
      impacted = true;
    }
  }
  return impacted;
}

function tryTriggerGeodes(game: Game, rt: KitRuntime, hitX: number, hitZ: number): void {
  const cfg = CAVE_KITS.geode;
  for (let i = 0; i < rt.geodes.length; i++) {
    const g = rt.geodes[i]!;
    if (g.done || g.cd > 0) continue;
    if (dist(g.x, g.z, hitX, hitZ) > cfg.triggerRadius) continue;
    fireGeodeShards(game, g, hitX, hitZ);
    g.cd = cfg.shardInterval;
  }
}

function fireGeodeShards(game: Game, g: GeodeEffect, tx: number, tz: number): void {
  const rt = runtimes.get(game);
  if (!rt) return;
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
    });
    rt.geodeShardIds.add(spawned.id);
  }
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
      knockback: cfg.shatterKnockback,
      dirX: dx / l,
      dirZ: dz / l,
    });
  }
  game.electrifyAt(g.x, g.z, cfg.shatterRadius);
  game.damageCrystalsAt(g.x, g.z, cfg.shatterRadius, cfg.shatterDamage * cfg.crystalFactor);
}

export function castSwoop(game: Game, hero: HeroState, aimX: number, aimZ: number): boolean {
  const cfg = CAVE_KITS.swoop;
  const rt = ensureKitRuntime(game);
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
  hero.cooldowns.q = cfg.cooldown;
  hero.dashKind = 'swoop' as never;
  hero.dashT = travelTime + cfg.hover;
  hero.dashDirX = dx;
  hero.dashDirZ = dz;
  hero.dashIgniteT = 0;
  hero.dashHits.clear();
  hero.attacking = false;
  hero.vx = 0;
  hero.vz = 0;
  hero.y = 0;
  hero.yaw = yawFromDir(dx, dz);
  rt.swoopTravelLeft[hero.index] = cfg.distance;
  rt.swoopPhase[hero.index] = 0;
  setAnim(hero.anim, 'charge', travelTime);
  sfx(game, 'windCast', hero.x, hero.z, 0.85);
  game.vfx.burst('windBurst', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.5, z: hero.z } as never, {
    radius: cfg.radius * 0.65,
  });
  return true;
}

export function updateSwoop(game: Game, hero: HeroState, dt: number): void {
  const cfg = CAVE_KITS.swoop;
  const rt = ensureKitRuntime(game);
  const phase = rt.swoopPhase[hero.index] ?? 0;
  if (phase === 0) {
    const left = rt.swoopTravelLeft[hero.index] ?? 0;
    const stepDist = Math.min(cfg.speed * dt, left);
    const ox = hero.x;
    const oz = hero.z;
    game.moveEntity(ox, oz, hero.dashDirX * stepDist, hero.dashDirZ * stepDist, hero.radius);
    hero.x = game.moveResX;
    hero.z = game.moveResZ;
    const moved = Math.hypot(hero.x - ox, hero.z - oz);
    const remaining = moved < stepDist * cfg.bounceThreshold ? 0 : Math.max(0, left - stepDist);
    rt.swoopTravelLeft[hero.index] = remaining;
    hero.dashT = Math.max(0, hero.dashT - dt);
    const progress = clamp((cfg.distance - remaining) / cfg.distance, 0, 1);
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
        heavy: false,
        knockback: cfg.knockback,
        dirX: l > 1e-4 ? dx / l : hero.dashDirX,
        dirZ: l > 1e-4 ? dz / l : hero.dashDirZ,
      });
    }
    game.damageCrystalsAt(hero.x, hero.z, cfg.radius + 0.2, cfg.damage * cfg.crystalFactor);
    if (remaining <= 0 || hero.dashT <= 0) {
      rt.swoopPhase[hero.index] = 1;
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
  const rt = ensureKitRuntime(game);
  hero.cooldowns.e = cfg.cooldown;
  hero.attacking = false;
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
  rt.sonars.push({
    x: hero.x,
    z: hero.z,
    elapsed: 0,
    hitIds: new Set(),
    view,
    done: false,
  });
  return true;
}

function postTick(game: Game, rt: KitRuntime, dt: number): void {
  postTickTidal(game, rt, dt);
  postTickGeodes(game, rt, dt);
  postTickSonars(game, rt, dt);
  tickLocksPostHero(game, rt);
}

function postTickTidal(game: Game, rt: KitRuntime, dt: number): void {
  if (rt.tidal.length === 0) return;
  const cfg = CAVE_KITS.tidalShell;
  const activeHero = game.activeHero();
  for (let i = rt.tidal.length - 1; i >= 0; i--) {
    const e = rt.tidal[i]!;
    if (e.done) {
      e.view?.destroy();
      e.view = null;
      rt.tidal.splice(i, 1);
      continue;
    }
    e.timeLeft -= dt;
    if (e.timeLeft <= 0) {
      e.done = true;
      burstTidal(game, e);
      rt.tidal.splice(i, 1);
      continue;
    }
    e.viewT -= dt;
    if (e.viewT <= 0 && activeHero) {
      e.viewT = cfg.viewRefresh;
      e.view?.destroy();
      e.view = makeBubbleView(game, activeHero.x, activeHero.z);
    }
  }
  if (rt.tidal.length === 0) restoreHpBindings(rt);
}

function postTickGeodes(game: Game, rt: KitRuntime, dt: number): void {
  if (rt.geodes.length === 0) return;
  const cfg = CAVE_KITS.geode;
  for (let i = rt.geodes.length - 1; i >= 0; i--) {
    const g = rt.geodes[i]!;
    if (g.done) {
      rt.geodes.splice(i, 1);
      continue;
    }
    g.elapsed += dt;
    const nextCd = g.cd - dt;
    g.cd = nextCd <= 1e-6 ? 0 : nextCd;
    if (g.elapsed >= cfg.duration) {
      shatterGeode(game, g);
      rt.geodes.splice(i, 1);
    }
  }
  if (rt.geodes.length === 0) {
    rt.snapCount = 0;
    rt.geodeShardIds.clear();
  }
}

function postTickSonars(game: Game, rt: KitRuntime, dt: number): void {
  if (rt.sonars.length === 0) return;
  const cfg = CAVE_KITS.sonar;
  for (let i = rt.sonars.length - 1; i >= 0; i--) {
    const s = rt.sonars[i]!;
    if (s.done) {
      rt.sonars.splice(i, 1);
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
        heavy: false,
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
      game.damageCrystalsAt(s.x, s.z, radius, cfg.damage * cfg.crystalFactor);
    }
    if (s.elapsed >= cfg.expandTime) {
      s.done = true;
      s.view?.destroy();
      s.view = null;
      rt.sonars.splice(i, 1);
    }
  }
}
