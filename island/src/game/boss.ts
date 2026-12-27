import type { Game } from './sim.ts';
import type { BossState, RootCircle } from './entities.ts';
import { makeAnim, setAnim } from './entities.ts';
import { TUNING } from './tuning.ts';
import type { BossDef } from './stages/types.ts';
import { approachAngle, clamp, dist, randRange, wrapAngle, yawFromDir } from './util.ts';
import { cancelEnemyAttack, damageHero, releaseToken, sfx } from './combat.ts';
import { getBlightRule } from './second/blight-rule.ts';
import { SECOND_GUARDIAN } from './second/tuning.ts';

export function createBossState(game: Game, x: number, z: number): BossState {
  const cfg = TUNING.boss;
  const h = game.activeHero();
  const yaw = yawFromDir(h.x - x, h.z - z);
  return {
    id: game.nextId++,
    wild: 'meadowGuardian',
    name: 'Meadow Guardian',
    hp: cfg.hp,
    maxHp: cfg.hp,
    radius: cfg.radius * TUNING.visual.enemyScale,
    height: cfg.height * TUNING.visual.enemyScale,
    speed: cfg.speed,
    armorFactor: 1,
    frontalDot: 0,
    rootImmune: true,
    carryImmune: true,
    x,
    y: 0,
    z,
    prevX: x,
    prevY: 0,
    prevZ: z,
    vx: 0,
    vz: 0,
    yaw,
    prevYaw: yaw,
    mark: null,
    markT: 0,
    burnT: 0,
    burnDps: 0,
    burnTick: 0,
    slowT: 0,
    slowFactor: 1,
    missT: 0,
    stunT: 0,
    wavering: false,
    waverUsed: true,
    waverT: 0,
    tameProgress: 0,
    graceT: cfg.introTime,
    state: 'spawn',
    stateT: 0,
    attackKind: null,
    attackDir: yaw,
    attackX: x,
    attackZ: z,
    attackDone: false,
    telegraph: null,
    attackT: 0,
    attackDur: 0,
    attackSeq: 0,
    tokenHeld: false,
    aiT: 0,
    heroTauntT: 0,
    attackCd: 1.0,
    blinkCd: 0,
    hopPhase: 0,
    hopOffset: 0,
    chargeDist: 0,
    chargeHit: false,
    chargeMax: 0,
    applyStaggerT: 0,
    elite: false,
    pounceLeft: 0,
    anim: makeAnim(),
    flashSeq: 0,
    flashColor: 0xffffff,
    hitSeq: 0,
    hitDirX: 0,
    hitDirZ: 0,
    hitStrength: 0,
    isBoss: true,
    phase: 1,
    invulnT: cfg.introTime,
    phaseShockDone: false,
    doubleLeft: 0,
    vineRadius: game.arenaRadius,
    vineTarget: TUNING.boss.vineTargetRadius,
    stormT: 0,
    stormSpawnT: 0,
    stormAngle: 0,
    stormHitDone: false,
    attackCount: 0,
    lastAttack: null,
    roots: [],
    stunnedFromWall: false,
    introT: 0,
  };
}

function tf(b: BossState): number {
  return b.phase === 3 ? TUNING.boss.phase3TimeFactor : 1;
}

function speedMul(b: BossState): number {
  return b.phase === 3 ? TUNING.boss.phase3SpeedFactor : 1;
}

export function startBossPhase(game: Game, b: BossState, nextPhase: 2 | 3): void {
  const cfg = TUNING.boss;
  cancelEnemyAttack(game, b);
  b.phase = nextPhase;
  b.state = 'phase';
  b.stateT = cfg.transitionTime;
  b.invulnT = cfg.transitionTime + 0.2;
  b.phaseShockDone = false;
  b.doubleLeft = 0;
  b.stormT = 0;
  b.attackT = 0;
  b.attackDur = 0.55;
  b.attackKind = 'phaseShock';
  b.attackSeq++;
  b.telegraph = game.vfx.telegraph(
    { kind: 'ring', x: b.x, z: b.z, inner: 0.8, outer: cfg.transitionShockRadius },
    true
  );
  b.telegraph.setProgress(0);
  setAnim(b.anim, 'windup', 0.55);
  sfx(game, 'bossPhase', b.x, b.z, 1);
  sfx(game, 'bossRoar', b.x, b.z, 1);
  game.shake(0.55);
  // phase break beat: brief slow motion, the stag flashes white, the camera punches in
  game.slowmoT = Math.max(game.slowmoT, cfg.phaseSlowmo);
  b.flashSeq++;
  b.flashColor = 0xffffff;
  game.stage?.punchZoom(0.2);
  game.vfx.burst('lightBurst', { x: b.x, y: game.world.heightAt(b.x, b.z) + 2.4, z: b.z } as never, {
    radius: 7,
    color: 0xffffff,
  });
  game.vfx.burst('windBurst', { x: b.x, y: game.world.heightAt(b.x, b.z) + 1.5, z: b.z } as never, { radius: 6 });
  game.vfx.burst('solarFlare', { x: b.x, y: game.world.heightAt(b.x, b.z) + 2.2, z: b.z } as never, { radius: 5 });
  if (nextPhase === 2) {
    // At midnight the blight is what closes in, so there is no ring of vines.
    if (!game.vineTelegraph && !game.stageDef.second) {
      const r = TUNING.boss.vineTargetRadius;
      game.vineTelegraph = game.vfx.telegraph(
        { kind: 'ring', x: game.arenaCenterX, z: game.arenaCenterZ, inner: r - 0.4, outer: r + 0.4 },
        false,
        0x10b981
      );
      game.vineTelegraph.setProgress(1);
    }
    b.vineTarget = cfg.vineTargetRadius;
    for (let i = 0; i < 2; i++) {
      const a = (i / 2) * Math.PI * 2 + 0.6;
      const sx = b.x + Math.sin(a) * 5;
      const sz = b.z + Math.cos(a) * 5;
      game.moveEntity(b.x, b.z, sx - b.x, sz - b.z, 0.6);
      game.spawnEnemy('fernhop', game.moveResX, game.moveResZ);
    }
  } else {
    // phase 3 calls two Zephyr Pips so the petal storm has crossfire
    for (let i = 0; i < 2; i++) {
      const a = (i / 2) * Math.PI * 2 + 2.2;
      const sx = b.x + Math.sin(a) * 7;
      const sz = b.z + Math.cos(a) * 7;
      game.moveEntity(b.x, b.z, sx - b.x, sz - b.z, 0.6);
      game.spawnEnemy('zephyrPip', game.moveResX, game.moveResZ);
    }
  }
}

function updateBossVine(game: Game, b: BossState, dt: number): void {
  if (game.stageDef.second) return;
  if (b.phase >= 2 && b.vineRadius > b.vineTarget) {
    const rate = Math.max(0.5, (game.arenaBaseRadius - TUNING.boss.vineTargetRadius) / TUNING.boss.vineShrinkTime);
    b.vineRadius = Math.max(b.vineTarget, b.vineRadius - rate * dt);
  }
  if (b.phase >= 2) game.arenaRadius = Math.min(game.arenaRadius, b.vineRadius);
}

export function updateBoss(game: Game, b: BossState, dt: number): void {
  if (b.state === 'purified') return;
  if (b.invulnT > 0) b.invulnT = Math.max(0, b.invulnT - dt);
  updateBossVine(game, b, dt);

  if (b.state === 'spawn') {
    if (b.graceT <= 0) {
      b.state = 'idle';
      b.anim.name = null;
      b.anim.seq++;
    }
    faceHero(game, b, dt, 2.5);
    moveEnemyNoop(game, b, dt);
    return;
  }

  if (b.state === 'phase') {
    b.stateT -= dt;
    if (!b.phaseShockDone) {
      b.attackT += dt;
      b.telegraph?.setProgress(Math.min(1, b.attackT / b.attackDur));
      if (b.attackT >= b.attackDur) {
        b.phaseShockDone = true;
        if (b.telegraph) {
          b.telegraph.destroy();
          b.telegraph = null;
        }
        const cfg = TUNING.boss;
        const h = game.activeHero();
        if (dist(h.x, h.z, b.x, b.z) <= cfg.transitionShockRadius + h.radius * 0.5) {
          const dx = h.x - b.x;
          const dz = h.z - b.z;
          const l = Math.hypot(dx, dz) || 1;
          damageHero(game, h, cfg.transitionShockDamage, 'shockwave', {
            dirX: dx / l,
            dirZ: dz / l,
            knockback: 4,
            attackerId: b.id,
          });
        }
        game.vfx.burst('earthBurst', { x: b.x, y: game.world.heightAt(b.x, b.z) + 0.4, z: b.z } as never, {
          radius: cfg.transitionShockRadius,
        });
        sfx(game, 'earthSlam', b.x, b.z, 0.8);
        game.shake(0.45);
      }
    }
    moveEnemyNoop(game, b, dt);
    if (b.stateT <= 0) {
      b.state = 'idle';
      b.attackKind = null;
      b.attackCd = TUNING.boss.attackCooldown[b.phase] * tf(b);
      if (b.anim.name) {
        b.anim.name = null;
        b.anim.seq++;
      }
    }
    return;
  }

  if (b.state === 'stunned') {
    b.stunT -= dt;
    moveEnemyNoop(game, b, dt);
    if (b.stunT <= 0) {
      b.stunT = 0;
      releaseToken(game, b);
      b.state = 'idle';
      b.stunnedFromWall = false;
      b.attackKind = null;
      b.attackCd = 0.4;
      if (b.anim.name) {
        b.anim.name = null;
        b.anim.seq++;
      }
    }
    return;
  }

  if (b.state === 'recovery') {
    b.stateT -= dt;
    moveEnemyNoop(game, b, dt);
    if (b.stateT <= 0) {
      if (b.doubleLeft > 0) {
        b.doubleLeft--;
        startBossAttack(game, b, 'charge', true);
      } else {
        releaseToken(game, b);
        b.state = 'idle';
        b.attackKind = null;
        if (b.anim.name) {
          b.anim.name = null;
          b.anim.seq++;
        }
        b.attackCd = TUNING.boss.attackCooldown[b.phase] * tf(b) * randRange(game.rng, 0.85, 1.15);
      }
    }
    return;
  }

  if (b.state === 'storm') {
    updateStorm(game, b, dt);
    return;
  }

  if (b.state === 'charge') {
    updateBossCharge(game, b, dt);
    return;
  }

  if (b.state === 'telegraph') {
    b.attackT += dt;
    const prog = Math.min(1, b.attackT / b.attackDur);
    b.telegraph?.setProgress(prog);
    if (b.attackKind === 'roots') updateRootsChase(game, b, dt, prog);
    else if (b.attackKind === 'seeds') for (const s of b.roots) s.telegraph?.setProgress(prog);
    moveEnemyNoop(game, b, dt);
    if (b.attackT >= b.attackDur) {
      resolveBossAttack(game, b);
    }
    return;
  }

  // idle
  const h = game.activeHero();
  const dx = h.x - b.x;
  const dz = h.z - b.z;
  const d = Math.hypot(dx, dz) || 1;
  faceHero(game, b, dt, 3 + speedMul(b));
  if (b.attackCd > 0) b.attackCd -= dt;
  if (d > 6.2) {
    const sp = b.speed * speedMul(b) * (b.slowT > 0 ? b.slowFactor : 1);
    game.moveEntity(b.x, b.z, (dx / d) * sp * dt, (dz / d) * sp * dt, b.radius);
    b.x = game.moveResX;
    b.z = game.moveResZ;
  }
  moveEnemyNoop(game, b, dt);
  if (b.attackCd <= 0) {
    if (!b.tokenHeld) {
      if (!game.requestToken(b)) {
        b.attackCd = 0.12;
        return;
      }
    }
    const kind = chooseBossAttack(game, b, d);
    startBossAttack(game, b, kind, false);
  }
}

function faceHero(game: Game, b: BossState, dt: number, rate: number): void {
  if (b.state === 'telegraph' || b.state === 'charge') return;
  const h = game.activeHero();
  const want = yawFromDir(h.x - b.x, h.z - b.z);
  b.yaw = approachAngle(b.yaw, want, rate * dt);
}

function moveEnemyNoop(game: Game, b: BossState, dt: number): void {
  // integrate knockback / small pushes (boss is mostly immovable)
  if (b.vx !== 0 || b.vz !== 0) {
    game.moveEntity(b.x, b.z, b.vx * dt, b.vz * dt, b.radius);
    b.x = game.moveResX;
    b.z = game.moveResZ;
    b.vx *= Math.exp(-dt / 0.12);
    b.vz *= Math.exp(-dt / 0.12);
    if (Math.abs(b.vx) < 0.02) b.vx = 0;
    if (Math.abs(b.vz) < 0.02) b.vz = 0;
  }
}

function chooseBossAttack(game: Game, b: BossState, d: number): string {
  const opts: string[] = [];
  if (b.phase === 1) {
    opts.push('charge', 'stomp', 'roots');
  } else if (b.phase === 2) {
    opts.push('doubleCharge', 'stomp', 'roots', 'charge');
  } else {
    opts.push('storm', 'doubleCharge', 'charge', 'stomp', 'roots');
  }
  if (game.stageDef.second) opts.push('seeds', 'seeds');
  if (d > 12) {
    // favour gap-closers at range
    opts.push('charge', 'charge', 'doubleCharge');
  }
  let pick = opts[Math.floor(game.rng() * opts.length) % opts.length];
  if (pick === b.lastAttack) {
    const alt = opts[Math.floor(game.rng() * opts.length) % opts.length];
    if (alt) pick = alt;
  }
  b.lastAttack = pick;
  b.attackCount++;
  return pick;
}

function startBossAttack(game: Game, b: BossState, kind: string, secondCharge: boolean): void {
  const cfg = TUNING.boss;
  const h = game.activeHero();
  const yaw = yawFromDir(h.x - b.x, h.z - b.z);
  if (b.telegraph) {
    b.telegraph.destroy();
    b.telegraph = null;
  }
  b.attackDir = yaw;
  b.yaw = yaw;
  b.attackT = 0;
  b.attackSeq++;
  b.attackDone = false;
  if (kind === 'doubleCharge') {
    b.doubleLeft = 1;
    kind = 'charge';
  }
  b.attackKind = kind;
  const t = tf(b);
  if (kind === 'charge') {
    const maxDist = secondCharge || b.doubleLeft > 0 ? cfg.doubleChargeMaxDist : cfg.chargeDistance;
    b.chargeMax = maxDist;
    b.attackDur = Math.max(0.45, cfg.chargeTelegraph * t);
    b.state = 'telegraph';
    b.telegraph = game.vfx.telegraph(
      { kind: 'line', x: b.x, z: b.z, dir: yaw, length: maxDist, width: cfg.chargeWidth },
      true
    );
    b.telegraph.setProgress(0);
    setAnim(b.anim, 'windup', b.attackDur);
    sfx(game, 'bossCharge', b.x, b.z, 0.9);
  } else if (kind === 'stomp') {
    b.attackDur = Math.max(0.45, cfg.stompTelegraph * t);
    b.state = 'telegraph';
    b.telegraph = game.vfx.telegraph({ kind: 'ring', x: b.x, z: b.z, inner: 0.8, outer: cfg.stompRadius }, true);
    b.telegraph.setProgress(0);
    setAnim(b.anim, 'windup', b.attackDur);
    sfx(game, 'warn', b.x, b.z, 0.7);
  } else if (kind === 'roots') {
    b.attackDur = Math.max(0.45, cfg.rootsTelegraph * t);
    b.state = 'telegraph';
    b.roots.length = 0;
    for (let i = 0; i < cfg.rootsCount; i++) {
      const ang = (i / cfg.rootsCount) * Math.PI * 2 + 0.5;
      const ox = Math.sin(ang) * cfg.rootsOffset;
      const oz = Math.cos(ang) * cfg.rootsOffset;
      const rx = h.x + ox;
      const rz = h.z + oz;
      const root: RootCircle = {
        x: rx,
        z: rz,
        radius: cfg.rootsRadius,
        offsetX: ox,
        offsetZ: oz,
        telegraph: null,
        recreateT: 0.1,
        struck: false,
      };
      root.telegraph = game.vfx.telegraph({ kind: 'circle', x: rx, z: rz, radius: cfg.rootsRadius }, true);
      root.telegraph.setProgress(0);
      b.roots.push(root);
    }
    setAnim(b.anim, 'cast', b.attackDur);
    sfx(game, 'bossRoar', b.x, b.z, 0.5, 1.2);
  } else if (kind === 'seeds') {
    const S = SECOND_GUARDIAN.seeds;
    b.attackDur = Math.max(0.6, S.telegraph * t);
    b.state = 'telegraph';
    b.roots.length = 0;
    const turn = game.rng() * Math.PI * 2;
    for (let i = 0; i < S.count; i++) {
      // The first one lands on the hero, the others around it.
      const ang = turn + (i / (S.count - 1)) * Math.PI * 2;
      const far = i === 0 ? 0 : S.spread * randRange(game.rng, 0.65, 1);
      game.moveEntity(h.x, h.z, Math.sin(ang) * far, Math.cos(ang) * far, 0.6);
      const x = game.moveResX;
      const z = game.moveResZ;
      const telegraph = game.vfx.telegraph({ kind: 'circle', x, z, radius: S.radius }, true, 0x9a62d8);
      telegraph.setProgress(0);
      b.roots.push({ x, z, radius: S.radius, offsetX: 0, offsetZ: 0, telegraph, recreateT: 0, struck: false });
    }
    setAnim(b.anim, 'cast', b.attackDur);
    sfx(game, 'bossRoar', b.x, b.z, 0.6, 0.8);
  } else if (kind === 'storm') {
    b.attackDur = Math.max(0.45, cfg.stormTelegraph * t);
    b.state = 'telegraph';
    b.telegraph = game.vfx.telegraph({ kind: 'circle', x: b.x, z: b.z, radius: 3.2 }, true);
    b.telegraph.setProgress(0);
    setAnim(b.anim, 'cast', b.attackDur);
    sfx(game, 'bossRoar', b.x, b.z, 0.75, 1.1);
  }
}

function updateRootsChase(game: Game, b: BossState, dt: number, prog: number): void {
  const cfg = TUNING.boss;
  const h = game.activeHero();
  const chase = b.attackT <= cfg.rootsChaseTime * tf(b);
  for (let i = 0; i < b.roots.length; i++) {
    const r = b.roots[i];
    if (chase) {
      const ang = (i / b.roots.length) * Math.PI * 2 + 0.5 + b.attackT * 1.6;
      const tx = h.x + Math.sin(ang) * cfg.rootsOffset;
      const tz = h.z + Math.cos(ang) * cfg.rootsOffset;
      const dx = tx - r.x;
      const dz = tz - r.z;
      const d = Math.hypot(dx, dz);
      const stepMax = cfg.rootsChaseSpeed * dt * tf(b);
      if (d > 1e-4) {
        const step = Math.min(stepMax, d);
        game.moveEntity(r.x, r.z, (dx / d) * step, (dz / d) * step, r.radius * 0.3);
        r.x = game.moveResX;
        r.z = game.moveResZ;
      }
      r.recreateT -= dt;
      if (r.recreateT <= 0) {
        r.recreateT = 0.1;
        if (r.telegraph) r.telegraph.destroy();
        r.telegraph = game.vfx.telegraph({ kind: 'circle', x: r.x, z: r.z, radius: r.radius }, true);
        r.telegraph.setProgress(prog);
      } else {
        r.telegraph?.setProgress(prog);
      }
    } else {
      r.telegraph?.setProgress(prog);
    }
  }
}

function resolveBossAttack(game: Game, b: BossState): void {
  const cfg = TUNING.boss;
  const kind = b.attackKind;
  if (kind === 'charge') {
    if (b.telegraph) {
      b.telegraph.destroy();
      b.telegraph = null;
    }
    b.state = 'charge';
    b.chargeDist = 0;
    b.chargeHit = false;
    b.stateT = 0;
    setAnim(b.anim, 'charge', 1);
    sfx(game, 'bossCharge', b.x, b.z, 1);
    return;
  }
  if (kind === 'stomp') {
    if (b.telegraph) {
      b.telegraph.destroy();
      b.telegraph = null;
    }
    const h = game.activeHero();
    if (dist(h.x, h.z, b.x, b.z) <= cfg.stompRadius + h.radius * 0.5) {
      const dx = h.x - b.x;
      const dz = h.z - b.z;
      const l = Math.hypot(dx, dz) || 1;
      damageHero(game, h, cfg.stompDamage, 'stomp', {
        dirX: dx / l,
        dirZ: dz / l,
        knockback: 4.2,
        attackerId: b.id,
      });
    }
    game.vfx.burst('earthBurst', { x: b.x, y: game.world.heightAt(b.x, b.z) + 0.3, z: b.z } as never, {
      radius: cfg.stompRadius,
    });
    game.vfx.burst('dust', { x: b.x, y: game.world.heightAt(b.x, b.z) + 0.2, z: b.z } as never, {
      radius: cfg.stompRadius,
    });
    sfx(game, 'earthSlam', b.x, b.z, 1);
    game.shake(0.5);
    game.rule?.onHeavySlam?.(game, b.x, b.z, false);
    b.state = 'recovery';
    b.stateT = cfg.stompRecovery * tf(b) * (b.phase === 3 ? cfg.recoveryPhase3 : 1);
    b.attackKind = null;
    b.anim.name = null;
    b.anim.seq++;
    return;
  }
  if (kind === 'roots') {
    const h = game.activeHero();
    for (const r of b.roots) {
      if (r.telegraph) {
        r.telegraph.destroy();
        r.telegraph = null;
      }
      if (r.struck) continue;
      r.struck = true;
      const py = game.world.heightAt(r.x, r.z);
      game.vfx.burst('earthBurst', { x: r.x, y: py + 0.3, z: r.z } as never, { radius: r.radius });
      game.vfx.burst('earthBurst', { x: r.x, y: py + 1.2, z: r.z } as never, { radius: r.radius * 0.5 });
      if (dist(h.x, h.z, r.x, r.z) <= r.radius + h.radius * 0.5) {
        const dx = h.x - r.x;
        const dz = h.z - r.z;
        const l = Math.hypot(dx, dz) || 1;
        damageHero(game, h, cfg.rootsDamage, 'roots', {
          dirX: dx / l,
          dirZ: dz / l,
          knockback: 1.8,
          attackerId: b.id,
        });
      }
    }
    b.roots.length = 0;
    sfx(game, 'earthSlam', b.x, b.z, 0.85);
    game.shake(0.35);
    b.state = 'recovery';
    b.stateT = cfg.rootsRecovery * tf(b) * (b.phase === 3 ? cfg.recoveryPhase3 : 1);
    b.attackKind = null;
    if (b.anim.name) {
      b.anim.name = null;
      b.anim.seq++;
    }
    return;
  }
  if (kind === 'seeds') {
    const S = SECOND_GUARDIAN.seeds;
    const h = game.activeHero();
    const blight = getBlightRule(game);
    let hit = false;
    for (const s of b.roots) {
      s.telegraph?.destroy();
      s.telegraph = null;
      blight?.plant(s.x, s.z, S.patchRadius, S.patchTime);
      const py = game.world.heightAt(s.x, s.z);
      game.vfx.burst('dust', { x: s.x, y: py + 0.2, z: s.z } as never, { radius: s.radius, color: 0x9a62d8 });
      const dx = h.x - s.x;
      const dz = h.z - s.z;
      const d = Math.hypot(dx, dz);
      if (hit || d > s.radius + h.radius * 0.5) continue;
      hit = true;
      damageHero(game, h, S.damage, 'seeds', {
        dirX: dx / (d || 1),
        dirZ: dz / (d || 1),
        knockback: 1.8,
        attackerId: b.id,
      });
    }
    b.roots.length = 0;
    sfx(game, 'earthSlam', b.x, b.z, 0.6, 1.2);
    game.shake(0.25);
    b.state = 'recovery';
    b.stateT = S.recovery * tf(b);
    b.attackKind = null;
    if (b.anim.name) {
      b.anim.name = null;
      b.anim.seq++;
    }
    return;
  }
  if (kind === 'storm') {
    if (b.telegraph) {
      b.telegraph.destroy();
      b.telegraph = null;
    }
    b.state = 'storm';
    b.stormT = cfg.stormDuration;
    b.stormSpawnT = 0;
    b.stormAngle = game.rng() * Math.PI * 2;
    b.stormHitDone = false;
    setAnim(b.anim, 'windup', cfg.stormDuration);
    sfx(game, 'windCast', b.x, b.z, 0.9);
  }
}

function updateStorm(game: Game, b: BossState, dt: number): void {
  const cfg = TUNING.boss;
  b.stormT -= dt;
  b.yaw = wrapAngle(b.yaw + dt * 3.2);
  b.stormSpawnT -= dt;
  while (b.stormSpawnT <= 0 && b.stormT > 0) {
    b.stormSpawnT += cfg.stormSpawnInterval;
    for (let i = 0; i < 2; i++) {
      const ang = b.stormAngle + i * Math.PI;
      const dx = Math.sin(ang);
      const dz = Math.cos(ang);
      game.spawnProjectile({
        kind: 'bossPetal',
        element: 'wind',
        owner: 'enemy',
        source: 'storm',
        x: b.x + dx * 1.3,
        y: game.world.heightAt(b.x, b.z) + 1.2,
        z: b.z + dz * 1.3,
        dirX: dx,
        dirZ: dz,
        speed: cfg.stormSpeed,
        radius: 0.4,
        damage: cfg.stormDamage,
        maxT: cfg.stormLife,
        homing: 0,
      });
    }
    b.stormAngle += cfg.stormSpin;
  }
  if (b.stormT <= 0) {
    b.stormT = 0;
    b.state = 'recovery';
    b.stateT = cfg.stompRecovery * tf(b) * (b.phase === 3 ? cfg.recoveryPhase3 : 1);
    b.attackKind = null;
    if (b.anim.name) {
      b.anim.name = null;
      b.anim.seq++;
    }
  }
}

function updateBossCharge(game: Game, b: BossState, dt: number): void {
  const cfg = TUNING.boss;
  const sp = cfg.chargeSpeed * (b.phase === 3 ? 1.12 : 1);
  const step = sp * dt;
  const dx = Math.sin(b.attackDir) * step;
  const dz = Math.cos(b.attackDir) * step;
  const nx = b.x + dx;
  const nz = b.z + dz;
  const okWalk = game.world.isWalkable(nx, nz) && game.withinArena(nx, nz, b.radius);
  game.moveEntity(b.x, b.z, dx, dz, b.radius);
  const moved = Math.hypot(game.moveResX - b.x, game.moveResZ - b.z);
  b.x = game.moveResX;
  b.z = game.moveResZ;
  b.chargeDist += moved;
  if (moved > 0.1) {
    game.vfx.burst('dust', { x: b.x, y: game.world.heightAt(b.x, b.z) + 0.2, z: b.z } as never, {
      scale: 0.6,
      color: 0x8e86b5,
    });
  }
  const h = game.activeHero();
  if (!b.chargeHit && dist(h.x, h.z, b.x, b.z) <= b.radius + h.radius + 0.55) {
    b.chargeHit = true;
    const hx = h.x - b.x;
    const hz = h.z - b.z;
    const l = Math.hypot(hx, hz) || 1;
    damageHero(game, h, cfg.chargeDamage, 'charge', {
      dirX: b.chargeHit ? Math.sin(b.attackDir) : hx / l,
      dirZ: b.chargeHit ? Math.cos(b.attackDir) : hz / l,
      knockback: 4.5,
      attackerId: b.id,
    });
    endBossCharge(game, b, cfg.chargeRecovery);
    return;
  }
  if (!okWalk || moved < step * 0.35) {
    // barrier or edge stuns the boss for 3 seconds
    releaseToken(game, b);
    b.state = 'stunned';
    b.stunT = cfg.chargeWallStun;
    b.stunnedFromWall = true;
    b.attackKind = null;
    setAnim(b.anim, 'stun', cfg.chargeWallStun);
    game.vfx.burst('earthBurst', { x: b.x, y: game.world.heightAt(b.x, b.z) + 0.4, z: b.z } as never, { radius: 3.2 });
    sfx(game, 'critHit', b.x, b.z, 1, 0.7);
    sfx(game, 'earthSlam', b.x, b.z, 0.9, 0.8);
    game.shake(0.5);
    game.vfx.damageNumber({ x: b.x, y: game.world.heightAt(b.x, b.z) + 3.2, z: b.z } as never, 'STUNNED', 'crit');
    return;
  }
  if (b.chargeDist >= b.chargeMax) {
    endBossCharge(game, b, cfg.chargeRecovery);
  }
}

function endBossCharge(game: Game, b: BossState, recovery: number): void {
  b.state = 'recovery';
  b.stateT =
    (b.doubleLeft > 0 ? TUNING.boss.doubleChargeGap : recovery) *
    tf(b) *
    (b.phase === 3 ? TUNING.boss.recoveryPhase3 : 1);
  b.attackKind = null;
  if (b.anim.name) {
    b.anim.name = null;
    b.anim.seq++;
  }
}

export function purifyBossState(b: BossState): void {
  b.state = 'purified';
  b.attackKind = null;
}

export function bossTelegraphShapeInfo(): void {
  void clamp;
  void cancelEnemyAttack;
  void setAnim;
}

export const MEADOW_GUARDIAN: BossDef = {
  id: 'meadowGuardian',
  name: 'Meadow Guardian',
  subtitle: 'Free the blighted stag',
  portrait: './ui/meadowGuardian.webp',
  create: createBossState,
  update: updateBoss,
  startPhase: startBossPhase,
};

export const SECOND_MEADOW_GUARDIAN: BossDef = {
  ...MEADOW_GUARDIAN,
  subtitle: 'He dreams of the blight',
  create(game, x, z) {
    const b = createBossState(game, x, z);
    b.maxHp = b.hp = Math.round(b.maxHp * SECOND_GUARDIAN.hpMul);
    return b;
  },
};
