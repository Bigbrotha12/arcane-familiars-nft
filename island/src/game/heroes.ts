import type { Bond, Bonds, PlayableId } from '../core/contracts.ts';
import { noPoints, pointBoost, pointGuard } from './bond.ts';
import type { AbilityId } from './tuning.ts';
import type { Game } from './sim.ts';
import { chosenCharged } from './second-charged.ts';
import type { EnemyState, HeroState, InputFrame } from './entities.ts';
import { makeAnim, setAnim } from './entities.ts';
import { PLAYABLES, TUNING, HERO_ORDER, dodgeRecharge } from './tuning.ts';
import { leaveAttack, nextAttackStep, strikeLanded, dropCharge } from './attack-chain.ts';
import { chargeMayStart, hushCharge, releaseCharge, startCharge, updateCharge } from './charge.ts';
import { updateChargedLeap } from './blows.ts';
import { angleDiff, damp, dist, elementBurst, yawFromDir } from './util.ts';
import { damageEnemy, healHero, healTeam, reviveLongestDown, sfx, startWaver } from './combat.ts';
import { ABILITY_DEFS, aimRange } from './abilities.ts';
import type { AbilityCastCtx } from './abilities.ts';
import type { AimProp } from './stages/types.ts';
import {
  attackUsefulRange,
  autoDodgeDirection,
  dirTowardTarget,
  pickFacingTarget,
  pickSoftLockTarget,
} from './targeting.ts';
import type { Targetable } from './targeting.ts';
import { emberOnHeroSwap, emberTonguePull } from './ember/kits.ts';
import { frostHuddleActive, frostOnHeroSwap, frostSpeedMul } from './frost/kits.ts';
import { forestOnHeroSwap } from './forest/kits.ts';
import { archiveOnHeroSwap, archiveSpeedMul } from './archive/kits.ts';

export function createHeroState(index: number, id: PlayableId, bond?: Bond): HeroState {
  const def = PLAYABLES[id];
  const points = bond?.points ?? noPoints();
  const arcane = pointBoost(points.arcane);
  return {
    index,
    id,
    name: def.name,
    element: def.element,
    hp: def.hp,
    maxHp: def.hp,
    takenMul: (1 - def.defense / 100) * pointGuard(points.defense),
    comboMul: (def.arcane / 100) * arcane,
    attackMul: pointBoost(points.attack),
    arcaneMul: arcane,
    speed: def.speed * pointBoost(points.speed),
    radius: def.radius * TUNING.visual.heroScale,
    height: def.height,
    x: 0,
    y: 0,
    z: 0,
    prevX: 0,
    prevY: 0,
    prevZ: 0,
    vx: 0,
    vz: 0,
    yaw: 0,
    prevYaw: 0,
    active: index === 0,
    down: false,
    downAt: 0,
    cooldowns: { q: 0, e: 0, swap: 0 },
    invuln: 0,
    hurtTimer: 0,
    shieldTimer: 0,
    burnFlash: 0,
    dodgeCharges: TUNING.dodge.charges,
    dodgeCd: 0,
    dodgeActive: false,
    dodgeT: 0,
    dodgeDirX: 0,
    dodgeDirZ: -1,
    dodgePerfectDone: false,
    dodgeTrailT: 0,
    attacking: false,
    attackStep: 0,
    attackPhase: 'windup',
    attackTimer: 0,
    attackDirX: 0,
    attackDirZ: -1,
    attackHitDone: false,
    attackHits: 0,
    landedCast: 0,
    chainCast: 0,
    chainAimed: false,
    chainT: 0,
    dashLeft: 0,
    dashX: 0,
    dashZ: 0,
    attackCastId: 0,
    attackHeavy: false,
    charging: false,
    chargeT: 0,
    charged: false,
    chargeMoteT: 0,
    chargeHits: 0,
    restT: 0,
    volleySeq: 0,
    castId: 0,
    dashKind: null,
    dashT: 0,
    dashDirX: 0,
    dashDirZ: -1,
    dashIgniteT: 0,
    dashHits: new Set(),
    carryIds: new Set(),
    guardT: 0,
    castKind: null,
    castT: 0,
    chargedAttack: chosenCharged(id, bond),
    leapKind: null,
    leapT: 0,
    leapDur: 0,
    leapStartX: 0,
    leapStartZ: 0,
    leapTargetX: 0,
    leapTargetZ: 0,
    leapHeight: 0,
    leapLand: null,
    anim: makeAnim(),
    flashSeq: 0,
    flashColor: 0xffffff,
    flashDur: 0.16,
    hitAnimT: 0,
    stepDist: 0,
    targetId: -1,
  };
}

const NO_AIM_PROPS: readonly AimProp[] = [];

function aimPropsOf(game: Game, ability = false): readonly AimProp[] {
  return game.rule?.aimProps?.(game, ability) ?? NO_AIM_PROPS;
}

type AimBias = (e: Targetable) => number;
const aimBiases = new WeakMap<Game, { basic: AimBias; ability: AimBias }>();

function aimBiasOf(game: Game, ability = false): AimBias | undefined {
  if (!game.rule?.aimBias) return undefined;
  let pair = aimBiases.get(game);
  if (!pair) {
    const bias = (e: Targetable, forAbility: boolean): number =>
      game.rule?.aimBias?.(game, e as EnemyState, forAbility) ?? 0;
    pair = { basic: (e) => bias(e, false), ability: (e) => bias(e, true) };
    aimBiases.set(game, pair);
  }
  return ability ? pair.ability : pair.basic;
}

export function createHeroStates(team: readonly PlayableId[] = HERO_ORDER, bonds: Bonds = {}): HeroState[] {
  return team.slice(0, 3).map((id, i) => createHeroState(i, id, bonds[id]));
}

export function placeHeroes(game: Game, x: number, z: number, yaw: number): void {
  for (let i = 0; i < game.heroes.length; i++) {
    const h = game.heroes[i];
    const a = yaw + i * 2.1;
    h.x = x + Math.sin(a) * 0.9;
    h.z = z + Math.cos(a) * 0.9;
    h.prevX = h.x;
    h.prevZ = h.z;
    h.prevY = 0;
    h.y = 0;
    h.vx = 0;
    h.vz = 0;
    h.yaw = yaw;
    h.prevYaw = yaw;
  }
  game.setActiveHero(0, true, true);
}

export function tickHeroTimers(game: Game, dt: number): void {
  game.swapLockT = Math.max(0, game.swapLockT - dt);
  const cdRate = game.bondedT > 0 ? TUNING.enemies.bondedCooldownRate : 1;
  const cdDt = dt * cdRate;
  for (const h of game.heroes) {
    h.cooldowns.q = Math.max(0, h.cooldowns.q - cdDt);
    h.cooldowns.e = Math.max(0, h.cooldowns.e - cdDt);
    h.cooldowns.swap = Math.max(0, h.cooldowns.swap - cdDt);
    h.invuln = Math.max(0, h.invuln - dt);
    h.hurtTimer = Math.max(0, h.hurtTimer - dt);
    h.shieldTimer = Math.max(0, h.shieldTimer - dt);
    h.guardT = Math.max(0, h.guardT - dt);
    h.restT = Math.max(0, h.restT - dt);
    if (h.chainT > 0 && !h.attacking) {
      h.chainT -= dt;
      if (h.chainT <= 0) h.attackStep = 0;
    }
    if (h.dodgeCd > 0 && h.dodgeCharges < TUNING.dodge.charges) {
      h.dodgeCd -= dt;
      if (h.dodgeCd <= 0) {
        h.dodgeCharges = Math.min(TUNING.dodge.charges, h.dodgeCharges + 1);
        h.dodgeCd = h.dodgeCharges < TUNING.dodge.charges ? dodgeRecharge(h.speed) : 0;
      }
    } else if (h.dodgeCharges >= TUNING.dodge.charges) {
      h.dodgeCd = 0;
    }
    if (!h.active && !h.down) {
      h.hp = Math.min(h.maxHp, h.hp + TUNING.benchedRegen * (game.stageDef.benchRegenMul ?? 1) * dt);
    }
  }
}

export interface Buffers {
  attack: number;
  dodge: number;
  q: number;
  e: number;
  swap: number;
  pick: number;
  pickT: number;
}

/** One-shot presses waiting for the next fixed step. */
export interface PressLatch {
  attack: boolean;
  dodge: boolean;
  q: boolean;
  e: boolean;
  swap: boolean;
  pick: number;
}

export function createLatch(): PressLatch {
  return { attack: false, dodge: false, q: false, e: false, swap: false, pick: -1 };
}

export function clearLatch(l: PressLatch): void {
  l.attack = false;
  l.dodge = false;
  l.q = false;
  l.e = false;
  l.swap = false;
  l.pick = -1;
}

export function latchFrame(l: PressLatch, frame: InputFrame): void {
  if (frame.attackPressed) l.attack = true;
  if (frame.dodgePressed) l.dodge = true;
  if (frame.qPressed) l.q = true;
  if (frame.ePressed) l.e = true;
  if (frame.swapPressed) l.swap = true;
  if (frame.pickHero >= 0) l.pick = frame.pickHero;
}

export function createBuffers(): Buffers {
  return { attack: 0, dodge: 0, q: 0, e: 0, swap: 0, pick: -1, pickT: 0 };
}

export function updateActiveHero(game: Game, frame: InputFrame, dt: number): void {
  const hero = game.activeHero();
  hushCharge(game, hero);
  if (hero.down) return;
  const buf = game.buffers;
  const bTime = TUNING.inputBuffer;
  const latch = game.latch;
  const pAttack = frame.attackPressed || latch.attack;
  const pDodge = frame.dodgePressed || latch.dodge;
  const pQ = frame.qPressed || latch.q;
  const pE = frame.ePressed || latch.e;
  const pSwap = (frame.swapPressed || latch.swap) && game.swapLockT <= 0;
  const pick = frame.pickHero >= 0 ? frame.pickHero : latch.pick;
  clearLatch(latch);

  const press = (key: 'dodge' | 'q' | 'e' | 'swap', flag: boolean) => {
    if (!flag) return;
    if (buf[key] > 0 && game.denyPending[key]) game.denyAction(key);
    buf[key] = bTime;
    game.denyPending[key] = true;
  };
  if (pAttack) buf.attack = bTime;
  game.attackHoldT = frame.attackHeld && !pAttack ? game.attackHoldT + dt : 0;
  press('dodge', pDodge);
  press('q', pQ);
  press('e', pE);
  press('swap', pSwap || pick >= 0);
  if (pick >= 0) {
    buf.pick = pick;
    buf.pickT = bTime;
  }

  buf.attack = Math.max(0, buf.attack - dt);
  buf.dodge = Math.max(0, buf.dodge - dt);
  buf.q = Math.max(0, buf.q - dt);
  buf.e = Math.max(0, buf.e - dt);
  buf.swap = Math.max(0, buf.swap - dt);
  buf.pickT = Math.max(0, buf.pickT - dt);
  if (buf.pickT <= 0) buf.pick = -1;
  for (const key of ['dodge', 'q', 'e', 'swap'] as const) {
    if (buf[key] <= 0 && game.denyPending[key]) {
      buf[key] = 0;
      game.denyPending[key] = false;
      game.denyAction(key);
    }
  }

  const auto = !!frame.autoAim;
  let aimX = frame.aimX;
  let aimZ = frame.aimZ;
  let prefYaw = hero.yaw;
  let moving = false;
  if (auto) {
    if (Math.hypot(frame.moveX, frame.moveZ) > 1e-4) {
      moving = true;
      prefYaw = yawFromDir(frame.moveX, frame.moveZ);
    }
    aimX = Math.sin(prefYaw);
    aimZ = Math.cos(prefYaw);
    const lock = pickSoftLockTarget(
      game.enemies,
      {
        heroX: hero.x,
        heroZ: hero.z,
        preferredYaw: prefYaw,
        moving,
        range: attackUsefulRange(hero.id, nextAttackStep(hero)),
        currentId: hero.targetId,
        clearShot: clearShotFor(game, hero),
        enemyBias: aimBiasOf(game),
      },
      aimPropsOf(game)
    );
    hero.targetId = lock ? lock.id : -1;
  } else {
    hero.targetId = -1;
    const aimLen = Math.hypot(aimX, aimZ);
    if (aimLen < 1e-4) {
      aimX = Math.sin(hero.yaw);
      aimZ = Math.cos(hero.yaw);
    } else {
      aimX /= aimLen;
      aimZ /= aimLen;
    }
  }
  const cone = auto ? 0 : frame.facingCone;
  const facingTarget = (range: number, ability = false): EnemyState | AimProp | null =>
    cone > 0
      ? pickFacingTarget(
          game.enemies,
          hero.x,
          hero.z,
          yawFromDir(aimX, aimZ),
          cone,
          range,
          aimPropsOf(game, ability),
          aimBiasOf(game, ability)
        )
      : null;
  const strikeTarget = facingTarget(attackUsefulRange(hero.id, nextAttackStep(hero)));
  if (strikeTarget) hero.targetId = strikeTarget.id;
  const strike = dirTowardTarget(hero.x, hero.z, strikeTarget, yawFromDir(aimX, aimZ));
  const chargeDef = frame.hold === 'chain' ? undefined : hero.chargedAttack;
  const holdRepeats = frame.hold !== 'charge';
  const wantAttack = buf.attack > 0 || (frame.attackHeld && holdRepeats && !game.rule?.holdAttack?.(game, hero));

  if (game.rule?.holdHero?.(game, hero, pAttack || pDodge || pQ || pE)) {
    leaveAttack(hero);
    buf.attack = buf.dodge = buf.q = buf.e = 0;
    game.denyPending.dodge = game.denyPending.q = game.denyPending.e = false;
    game.attackHoldT = 0;
    hero.vx = hero.vz = 0;
    if ((buf.swap > 0 || buf.pick >= 0) && trySwap(game, hero, buf.pick, buf.swap > 0)) {
      buf.swap = 0;
      buf.pick = -1;
      buf.pickT = 0;
      game.denyPending.swap = false;
    }
    updateTame(game, game.activeHero(), { ...frame, tameHeld: false }, dt);
    return;
  }

  // 1. ongoing locked states
  if (hero.leapDur > 0) {
    const id = hero.leapKind ?? PLAYABLES[hero.id].qId;
    if (id === 'charged') updateChargedLeap(game, hero, dt);
    else ABILITY_DEFS[id].update?.(game, hero, dt, frame);
    updateTame(game, hero, frame, dt);
    return;
  }
  if (hero.dashT > 0) {
    const id = hero.dashKind ?? PLAYABLES[hero.id].qId;
    ABILITY_DEFS[id].update?.(game, hero, dt, frame);
    updateTame(game, hero, frame, dt);
    return;
  }
  if (hero.dodgeActive) {
    updateDodge(game, hero, dt);
    updateTame(game, hero, frame, dt);
    return;
  }
  if (hero.castKind === 'blazeRing') {
    ABILITY_DEFS.blazeRing.update?.(game, hero, dt);
    updateTame(game, hero, frame, dt);
    moveHero(game, hero, frame, dt, 0.25);
    return;
  }

  const canCast = !hero.attacking || hero.attackPhase === 'recovery';

  // 2. swap
  if (buf.swap > 0 || buf.pick >= 0) {
    if (trySwap(game, hero, buf.pick, buf.swap > 0)) {
      buf.swap = 0;
      buf.pick = -1;
      buf.pickT = 0;
      game.denyPending.swap = false;
      updateTame(game, game.activeHero(), frame, dt);
      return;
    }
  }

  // 3. dodge
  if (buf.dodge > 0 && hero.dodgeCharges > 0) {
    buf.dodge = 0;
    game.denyPending.dodge = false;
    startDodge(game, hero, frame, auto);
    updateDodge(game, hero, dt);
    updateTame(game, hero, frame, dt);
    return;
  }

  // 4. abilities: each definition owns its cast, update and useful range
  const pdef = PLAYABLES[hero.id];
  const castCtx: AbilityCastCtx = {
    frame,
    aimX,
    aimZ,
    target: null,
    auto,
    prefYaw,
  };
  if (buf.q > 0 && canCast && hero.cooldowns.q <= 0) {
    const qDef = ABILITY_DEFS[pdef.qId];
    let qx = aimX;
    let qz = aimZ;
    let qTarget: EnemyState | AimProp | null = null;
    if (auto && qDef.usefulRange > 0) {
      qTarget = pickSoftLockTarget(
        game.enemies,
        {
          heroX: hero.x,
          heroZ: hero.z,
          preferredYaw: prefYaw,
          moving,
          range: qDef.usefulRange,
          currentId: hero.targetId,
          enemyBias: aimBiasOf(game, true),
        },
        aimPropsOf(game, true)
      );
      if (qTarget) hero.targetId = qTarget.id;
      const d = dirTowardTarget(hero.x, hero.z, qTarget, prefYaw);
      qx = d.x;
      qz = d.z;
    } else if (cone > 0) {
      qTarget = facingTarget(qDef.usefulRange, true);
      const d = dirTowardTarget(hero.x, hero.z, qTarget, yawFromDir(aimX, aimZ));
      qx = d.x;
      qz = d.z;
      castCtx.frame = facingCastFrame(frame, hero, qTarget, d);
    }
    castCtx.aimX = qx;
    castCtx.aimZ = qz;
    castCtx.target = qTarget;
    if (qDef.cast(game, hero, castCtx)) {
      buf.q = 0;
      game.denyPending.q = false;
      noteAbility(game, hero, qDef.id);
      game.onAbilityUsed?.(hero, 'q');
      updateTame(game, hero, frame, dt);
      return;
    }
  }
  if (buf.e > 0 && canCast && hero.cooldowns.e <= 0) {
    const eDef = ABILITY_DEFS[pdef.eId];
    const eRange = aimRange(game, eDef);
    let ex = aimX;
    let ez = aimZ;
    let eTarget: EnemyState | AimProp | null = null;
    if (auto) {
      if (eRange > 0) {
        eTarget = pickSoftLockTarget(
          game.enemies,
          {
            heroX: hero.x,
            heroZ: hero.z,
            preferredYaw: prefYaw,
            moving,
            range: eRange,
            currentId: hero.targetId,
            enemyBias: aimBiasOf(game, true),
          },
          aimPropsOf(game, true)
        );
        if (eTarget) hero.targetId = eTarget.id;
        const d = dirTowardTarget(hero.x, hero.z, eTarget, prefYaw);
        ex = d.x;
        ez = d.z;
      } else {
        ex = Math.sin(prefYaw);
        ez = Math.cos(prefYaw);
      }
    } else if (cone > 0) {
      eTarget = facingTarget(eRange, true);
      const d = dirTowardTarget(hero.x, hero.z, eTarget, yawFromDir(aimX, aimZ));
      ex = d.x;
      ez = d.z;
      castCtx.frame = facingCastFrame(frame, hero, eTarget, d);
    }
    castCtx.aimX = ex;
    castCtx.aimZ = ez;
    castCtx.target = eTarget;
    if (eDef.cast(game, hero, frame ? castCtx : castCtx)) {
      buf.e = 0;
      game.denyPending.e = false;
      noteAbility(game, hero, eDef.id);
      game.onAbilityUsed?.(hero, 'e');
      updateTame(game, hero, frame, dt);
      return;
    }
  }

  // 5. charged attack
  if (chargeDef && !hero.charging && chargeMayStart(game, hero, frame)) startCharge(game, hero);
  if (hero.charging && !chargeDef) dropCharge(hero);
  if (hero.charging && chargeDef) {
    let target: EnemyState | AimProp | null;
    if (auto) {
      target = pickSoftLockTarget(
        game.enemies,
        {
          heroX: hero.x,
          heroZ: hero.z,
          preferredYaw: prefYaw,
          moving,
          range: chargeDef.reach,
          currentId: hero.targetId,
          enemyBias: aimBiasOf(game),
        },
        aimPropsOf(game)
      );
      if (target) hero.targetId = target.id;
    } else {
      target = facingTarget(chargeDef.reach);
    }
    const dir = dirTowardTarget(hero.x, hero.z, target, auto ? prefYaw : yawFromDir(aimX, aimZ));
    hero.yaw = yawFromDir(dir.x, dir.z);
    moveHero(game, hero, frame, dt, TUNING.charge.move);
    // A new press while charging means the button came up in between.
    const letGo = !frame.attackHeld || pAttack;
    if (updateCharge(game, hero, chargeDef, dt, letGo, frame.hold === 'repeat')) {
      buf.attack = 0;
      const ahead = auto || cone > 0 ? undefined : Math.hypot(frame.cursorX - hero.x, frame.cursorZ - hero.z);
      releaseCharge(game, hero, chargeDef, dir.x, dir.z, target, ahead);
    }
    updateTame(game, hero, frame, dt);
    return;
  }

  // 6. attack state machine
  if (hero.attacking) {
    updateAttack(game, hero, dt, wantAttack, auto, prefYaw, moving, strike.x, strike.z);
  } else if (wantAttack && !hero.dodgeActive && hero.restT <= 0) {
    let dx = strike.x;
    let dz = strike.z;
    if (auto) {
      const d = autoAttackDir(game, hero, hero.attackStep, prefYaw, moving);
      dx = d.x;
      dz = d.z;
    }
    startAttack(game, hero, dx, dz);
    buf.attack = 0;
  }

  // 7. movement / facing
  if (hero.attacking) {
    const recovering = hero.attackPhase === 'recovery';
    if (auto) {
      hero.yaw = recovering ? (moving ? prefYaw : hero.yaw) : yawFromDir(hero.attackDirX, hero.attackDirZ);
    } else {
      hero.yaw = recovering ? yawFromDir(aimX, aimZ) : yawFromDir(hero.attackDirX, hero.attackDirZ);
    }
    moveHero(game, hero, frame, dt, recovering ? TUNING.attackMoveRecovery : TUNING.attackMoveWindup);
  } else {
    if (auto) {
      if (moving) hero.yaw = prefYaw;
    } else {
      hero.yaw = yawFromDir(aimX, aimZ);
    }
    moveHero(game, hero, frame, dt, hero.restT > 0 ? TUNING.attackMoveRecovery : 1);
  }

  // 8. taming
  updateTame(game, hero, frame, dt);
}

function noteAbility(game: Game, hero: HeroState, id: AbilityId): void {
  // Whoever can rewrite repeats the others, never itself, and keeps the last one that can be repeated.
  if (PLAYABLES[hero.id].eId !== 'rewrite' && ABILITY_DEFS[id].rewritable)
    game.lastAbility = { heroIndex: hero.index, id };
}

/** Manual aim has no cursor, so leaps land on the foe being faced, or a set distance ahead. */
function facingCastFrame(
  frame: InputFrame,
  hero: HeroState,
  target: { x: number; z: number } | null,
  dir: { x: number; z: number }
): InputFrame {
  return {
    ...frame,
    cursorX: target ? target.x : hero.x + dir.x * TUNING.manualCastAhead,
    cursorZ: target ? target.z : hero.z + dir.z * TUNING.manualCastAhead,
  };
}

/** Bolts and darts stop at rocks, so ranged familiars should not lock onto a foe behind one. */
function clearShotFor(
  game: Game,
  hero: HeroState
): ((e: { x: number; z: number; radius: number }) => boolean) | undefined {
  const def = PLAYABLES[hero.id];
  if (!def.bolt && !def.darts) return undefined;
  return (e) => {
    const dx = e.x - hero.x;
    const dz = e.z - hero.z;
    const d = Math.hypot(dx, dz);
    for (let t = 0.7; t < d - e.radius; t += 0.35) {
      if (!game.world.isWalkable(hero.x + (dx / d) * t, hero.z + (dz / d) * t)) return false;
    }
    return true;
  };
}

function autoAttackDir(
  game: Game,
  hero: HeroState,
  stepIdx: number,
  prefYaw: number,
  moving: boolean
): { x: number; z: number } {
  const target = pickSoftLockTarget(
    game.enemies,
    {
      heroX: hero.x,
      heroZ: hero.z,
      preferredYaw: prefYaw,
      moving,
      range: attackUsefulRange(hero.id, stepIdx),
      currentId: hero.targetId,
      clearShot: clearShotFor(game, hero),
      enemyBias: aimBiasOf(game),
    },
    aimPropsOf(game)
  );
  if (target) {
    hero.targetId = target.id;
    return dirTowardTarget(hero.x, hero.z, target, prefYaw);
  }
  return { x: Math.sin(prefYaw), z: Math.cos(prefYaw) };
}

function moveHero(game: Game, hero: HeroState, frame: InputFrame, dt: number, factor: number): void {
  let mx = frame.moveX;
  let mz = frame.moveZ;
  const ml = Math.hypot(mx, mz);
  if (ml > 1e-4) {
    mx /= ml;
    mz /= ml;
  } else {
    mx = 0;
    mz = 0;
  }
  const rawDrift = game.rule?.heroDrift?.(game) ?? null;
  const drift = rawDrift && !frostHuddleActive(game, hero) ? rawDrift : null;
  const speedMul = (drift ? drift.speedMul : 1) * frostSpeedMul(game, hero) * archiveSpeedMul(game, hero);
  const targetVx = mx * hero.speed * factor * speedMul;
  const targetVz = mz * hero.speed * factor * speedMul;
  const accel = drift?.slip ? drift.slip : factor > 0 ? TUNING.moveAccelTime : 0.05;
  hero.vx = damp(hero.vx, targetVx, accel, dt);
  hero.vz = damp(hero.vz, targetVz, accel, dt);
  if (Math.abs(hero.vx) < 0.01) hero.vx = 0;
  if (Math.abs(hero.vz) < 0.01) hero.vz = 0;
  const driftVx = drift ? drift.vx : 0;
  const driftVz = drift ? drift.vz : 0;
  if (hero.vx !== 0 || hero.vz !== 0 || driftVx !== 0 || driftVz !== 0) {
    game.moveHeroWalk(hero.x, hero.z, (hero.vx + driftVx) * dt, (hero.vz + driftVz) * dt, hero.radius, dt);
    const movedX = game.moveResX - hero.x;
    const movedZ = game.moveResZ - hero.z;
    hero.x = game.moveResX;
    hero.z = game.moveResZ;
    hero.stepDist += Math.hypot(movedX, movedZ);
    if (hero.stepDist > 1.3) {
      hero.stepDist = 0;
    }
  }
  hero.y = 0;
}

function startAttack(game: Game, hero: HeroState, aimX: number, aimZ: number): void {
  hero.attackStep = hero.attackStep % PLAYABLES[hero.id].combo.length;
  startAttackWithDir(game, hero, aimX, aimZ);
}

function findLungeTarget(
  game: Game,
  x: number,
  z: number,
  yaw: number,
  cone: number,
  range: number
): EnemyState | AimProp | null {
  let best: EnemyState | AimProp | null = null;
  let bestD = Infinity;
  for (const e of game.enemies) {
    if (e.state === 'dead' || e.graceT > 0) continue;
    const dx = e.x - x;
    const dz = e.z - z;
    const d = Math.hypot(dx, dz);
    if (d > range + e.radius) continue;
    const ang = Math.abs(angleDiff(yaw, Math.atan2(dx, dz)));
    if (ang <= cone && d < bestD) {
      bestD = d;
      best = e;
    }
  }
  for (const p of aimPropsOf(game)) {
    const dx = p.x - x;
    const dz = p.z - z;
    const d = Math.hypot(dx, dz);
    if (d > range + p.radius) continue;
    const ang = Math.abs(angleDiff(yaw, Math.atan2(dx, dz)));
    if (ang <= cone && d + p.reluctance < bestD) {
      bestD = d + p.reluctance;
      best = p;
    }
  }
  return best;
}

function updateAttack(
  game: Game,
  hero: HeroState,
  dt: number,
  wantAttack: boolean,
  auto: boolean,
  prefYaw: number,
  moving: boolean,
  aimX: number,
  aimZ: number
): void {
  const def = PLAYABLES[hero.id];
  const stepIdx = hero.attackStep % def.combo.length;
  const cfg = def.combo[stepIdx];
  hero.attackTimer -= dt;
  if (hero.attackPhase === 'windup') {
    if (hero.dashLeft > 0) {
      const step = Math.min(hero.dashLeft, dt);
      hero.dashLeft -= step;
      game.moveEntity(hero.x, hero.z, hero.dashX * step, hero.dashZ * step, hero.radius);
      hero.x = game.moveResX;
      hero.z = game.moveResZ;
    }
    if (hero.attackTimer <= 0) {
      hero.attackPhase = 'active';
      hero.attackTimer = cfg.active;
      hero.attackHitDone = false;
      doAttackHit(game, hero, def.melee, stepIdx, cfg);
    }
  } else if (hero.attackPhase === 'active') {
    if (hero.attackTimer <= 0) {
      hero.attackPhase = 'recovery';
      hero.attackTimer = cfg.recovery;
    }
  } else {
    const remaining = hero.attackTimer;
    const quick = cfg.chain !== undefined && cfg.recovery - remaining >= cfg.chain && strikeLanded(hero);
    if (wantAttack && (quick || remaining <= cfg.recovery * TUNING.attackChainFrac)) {
      hero.attackStep = nextAttackStep(hero);
      game.buffers.attack = 0;
      let dx = aimX;
      let dz = aimZ;
      if (auto) {
        const d = autoAttackDir(game, hero, hero.attackStep, prefYaw, moving);
        dx = d.x;
        dz = d.z;
      }
      startAttackWithDir(game, hero, dx, dz);
      return;
    }
    if (remaining <= 0) {
      leaveAttack(hero);
      if (hero.anim.name && hero.anim.name.startsWith('attack')) {
        hero.anim.name = null;
        hero.anim.seq++;
      }
    }
  }
}

function startAttackWithDir(game: Game, hero: HeroState, dirX: number, dirZ: number): void {
  // Continue combo from the already incremented step
  const def = PLAYABLES[hero.id];
  const stepIdx = hero.attackStep % def.combo.length;
  const cfg = def.combo[stepIdx];
  hero.volleySeq++;
  hero.attackCastId = game.newCast(hero, 'attack');
  hero.attackHeavy = stepIdx === def.combo.length - 1;
  if (stepIdx === 0) {
    hero.chainCast = hero.attackCastId;
    hero.chainAimed = false;
  }
  hero.chainT = TUNING.attackChainWindow;
  hero.dashLeft = 0;
  hero.attacking = true;
  hero.attackPhase = 'windup';
  hero.attackTimer = cfg.windup;
  hero.attackDirX = dirX;
  hero.attackDirZ = dirZ;
  hero.attackHitDone = false;
  hero.attackHits = 0;
  hero.yaw = yawFromDir(dirX, dirZ);
  if (def.melee) {
    setAnim(
      hero.anim,
      `attack${Math.min(3, stepIdx + 1)}` as 'attack1' | 'attack2' | 'attack3',
      cfg.windup / TUNING.attackAnimImpact
    );
  } else {
    setAnim(hero.anim, 'cast', cfg.windup / TUNING.castAnimRelease);
  }
  if (def.melee) {
    const yaw = Math.atan2(dirX, dirZ);
    const enemy = findLungeTarget(
      game,
      hero.x,
      hero.z,
      yaw,
      TUNING.lungeAngle,
      Math.max(TUNING.lungeSearchRange, cfg.range + cfg.lunge)
    );
    if (enemy && cfg.lunge > 0) {
      const dx = enemy.x - hero.x;
      const dz = enemy.z - hero.z;
      const d = Math.hypot(dx, dz);
      const amount = Math.min(cfg.lunge, Math.max(0, d - (enemy.radius + hero.radius + 0.35)));
      if (amount > 0.05 && cfg.dash) {
        hero.dashLeft = cfg.windup;
        hero.dashX = ((dx / d) * amount) / cfg.windup;
        hero.dashZ = ((dz / d) * amount) / cfg.windup;
        const ground = game.world.heightAt(hero.x, hero.z);
        game.vfx.burst('dashTrail', { x: hero.x, y: ground + 0.3, z: hero.z } as never, {
          color: game.elementColor(hero.element),
          dir: yaw,
        });
        game.vfx.burst('dust', { x: hero.x, y: ground + 0.15, z: hero.z } as never, { radius: 0.9 });
      } else if (amount > 0.05) {
        game.moveEntity(hero.x, hero.z, (dx / d) * amount, (dz / d) * amount, hero.radius);
        hero.x = game.moveResX;
        hero.z = game.moveResZ;
      }
    }
    const swing = stepIdx === 0 ? 'swing1' : stepIdx === 1 ? 'swing2' : 'swing3';
    sfx(game, swing, hero.x, hero.z, 0.55);
  } else {
    if (stepIdx === 0) {
      const reach = def.bolt?.range ?? def.darts?.range ?? 0;
      const yaw = Math.atan2(dirX, dirZ);
      hero.chainAimed = findLungeTarget(game, hero.x, hero.z, yaw, TUNING.lungeAngle, reach) !== null;
    }
    sfx(
      game,
      def.element === 'wind'
        ? 'windCast'
        : def.element === 'light'
          ? 'lightCast'
          : def.element === 'fire'
            ? 'fireCast'
            : def.element === 'earth'
              ? 'earthSlam'
              : 'waterCast',
      hero.x,
      hero.z,
      hero.attackHeavy ? 0.55 : 0.35,
      hero.attackHeavy ? 0.9 : 1.15 + stepIdx * 0.1
    );
  }
}

function doAttackHit(
  game: Game,
  hero: HeroState,
  melee: boolean,
  stepIdx: number,
  cfg: { damage: number; range: number; arc: number }
): void {
  if (hero.attackHitDone) return;
  hero.attackHitDone = true;
  const def = PLAYABLES[hero.id];
  if (melee) {
    const yaw = Math.atan2(hero.attackDirX, hero.attackDirZ);
    const hitPos = new Vector3Like(
      hero.x + hero.attackDirX * 1.1,
      game.world.heightAt(hero.x, hero.z) + 0.9,
      hero.z + hero.attackDirZ * 1.1
    );
    game.vfx.burst('slash', hitPos as never, { dir: yaw, radius: cfg.range, color: game.elementColor(hero.element) });
    const finisher = hero.attackHeavy;
    game.vfx.burst(elementBurst(hero.element), hitPos as never, { scale: finisher ? 0.95 : 0.35, color: undefined });
    const list = game.enemies.slice();
    for (const e of list) {
      if (e.state === 'dead' || e.graceT > 0) continue;
      const dx = e.x - hero.x;
      const dz = e.z - hero.z;
      const d = Math.hypot(dx, dz);
      if (d > cfg.range + e.radius * 0.6) continue;
      const ang = Math.abs(angleDiff(yaw, Math.atan2(dx, dz)));
      if (ang > cfg.arc && d > e.radius + hero.radius + 0.3) continue;
      const nx = d > 1e-4 ? dx / d : hero.attackDirX;
      const nz = d > 1e-4 ? dz / d : hero.attackDirZ;
      damageEnemy(game, e, cfg.damage, def.element, 'melee', {
        heroHit: true,
        heavy: hero.attackHeavy,
        ability: false,
        castId: hero.attackCastId,
        knockback: hero.attackHeavy ? TUNING.impact.knockbackFinisher : TUNING.impact.knockbackLight,
        dirX: nx,
        dirZ: nz,
      });
      if (hero.id === 'kettletoad' && stepIdx === def.combo.length - 1) emberTonguePull(game, hero, e);
      hero.attackHits++;
      if (e.isBoss) break;
    }
    if (finisher && hero.attackHits > 0) {
      game.addFxRing(hitPos.x, hitPos.z, game.elementColor(hero.element), 0.5, cfg.range * 0.8, 0.26);
      game.stage?.punchZoom(TUNING.dodge.punch);
    }
    if (def.shard && hero.attackHits >= 0) {
      spawnHeroShard(game, hero, cfg);
    }
    const struck = game.damageCrystalsAt(
      hero.x + hero.attackDirX * cfg.range * 0.5,
      hero.z + hero.attackDirZ * cfg.range * 0.5,
      cfg.range * 0.65 + 0.45,
      cfg.damage,
      {
        heroHit: true,
        heavy: hero.attackHeavy,
        ability: false,
        dirX: hero.attackDirX,
        dirZ: hero.attackDirZ,
        castId: hero.attackCastId,
      }
    );
    if (struck) game.noteStrike(hero.attackCastId);
  } else if (def.bolt) {
    const mods = game.boons.has('riptide') && def.element === 'water';
    if (mods) game.boonProc('riptide');
    const count = 1 + (mods ? TUNING.boons.riptideExtraBolts : 0);
    const stepBonus = def.combo[hero.attackStep % def.combo.length]!.boltMul ?? 1;
    const dmg = def.bolt.damage * stepBonus * (mods ? TUNING.boons.riptideDamageMul : 1);
    for (let i = 0; i < count; i++) {
      const offset = count === 1 ? 0 : (i - (count - 1) / 2) * TUNING.boons.riptideSpread;
      const ang = Math.atan2(hero.attackDirX, hero.attackDirZ) + offset;
      const dx = Math.sin(ang);
      const dz = Math.cos(ang);
      game.spawnProjectile({
        kind: 'heroBolt',
        element: def.element,
        owner: 'hero',
        source: 'bolt',
        x: hero.x + dx * 0.7,
        y: game.world.heightAt(hero.x, hero.z) + 0.95,
        z: hero.z + dz * 0.7,
        dirX: dx,
        dirZ: dz,
        speed: def.bolt.speed,
        radius: def.bolt.radius * (hero.attackHeavy ? 1.6 : 1),
        damage: dmg,
        maxT: def.bolt.range / def.bolt.speed,
        homing: def.bolt.homing,
        heavy: hero.attackHeavy,
        castId: hero.attackCastId,
        ability: false,
        returns: def.bolt.returns,
      });
    }
  } else if (def.darts) {
    const cfgD = def.darts;
    const step = def.combo[stepIdx]!;
    const count = step.darts ?? cfgD.count;
    for (let i = 0; i < count; i++) {
      const offset = (i - (count - 1) / 2) * cfgD.spread;
      const ang = Math.atan2(hero.attackDirX, hero.attackDirZ) + offset;
      const dx = Math.sin(ang);
      const dz = Math.cos(ang);
      game.spawnProjectile({
        kind: 'heroBolt',
        element: def.element,
        owner: 'hero',
        source: 'bolt',
        x: hero.x + dx * 0.6,
        y: game.world.heightAt(hero.x, hero.z) + 0.9,
        z: hero.z + dz * 0.6,
        dirX: dx,
        dirZ: dz,
        speed: cfgD.speed,
        radius: cfgD.radius,
        damage: cfgD.damage * (step.boltMul ?? 1),
        maxT: cfgD.range / cfgD.speed,
        homing: cfgD.homing,
        heavy: hero.attackHeavy,
        castId: hero.attackCastId,
        ability: false,
      });
    }
  }
}

class Vector3Like {
  x: number;
  y: number;
  z: number;
  constructor(x: number, y: number, z: number) {
    this.x = x;
    this.y = y;
    this.z = z;
  }
}

function spawnHeroShard(game: Game, hero: HeroState, cfg: { range: number }): void {
  const def = PLAYABLES[hero.id];
  const shard = def.shard!;
  if (!shard) return;
  const dx = hero.attackDirX;
  const dz = hero.attackDirZ;
  game.spawnProjectile({
    kind: 'shard',
    element: 'light',
    owner: 'hero',
    source: 'shard',
    x: hero.x + dx * 0.8,
    y: game.world.heightAt(hero.x, hero.z) + 0.85,
    z: hero.z + dz * 0.8,
    dirX: dx,
    dirZ: dz,
    speed: shard.speed,
    radius: shard.radius,
    damage: shard.damage,
    maxT: shard.range / shard.speed,
    homing: 0,
    heavy: hero.attackHeavy,
    castId: hero.attackCastId,
    ability: false,
  });
  void cfg;
}

function startDodge(game: Game, hero: HeroState, frame: InputFrame, auto = false): void {
  let dx = frame.moveX;
  let dz = frame.moveZ;
  const l = Math.hypot(dx, dz);
  if (auto) {
    let target: EnemyState | AimProp | null = null;
    if (l <= 1e-4) {
      target = pickSoftLockTarget(
        game.enemies,
        {
          heroX: hero.x,
          heroZ: hero.z,
          preferredYaw: hero.yaw,
          moving: false,
          range: attackUsefulRange(hero.id, nextAttackStep(hero)),
          currentId: hero.targetId,
          enemyBias: aimBiasOf(game),
        },
        aimPropsOf(game)
      );
    }
    const dir = autoDodgeDirection(hero.x, hero.z, target, hero.yaw, frame.moveX, frame.moveZ);
    dx = dir.x;
    dz = dir.z;
  } else if (l > 1e-3) {
    dx /= l;
    dz /= l;
  } else {
    dx = hero.attacking ? hero.attackDirX : frame.aimX;
    dz = hero.attacking ? hero.attackDirZ : frame.aimZ;
    const al = Math.hypot(dx, dz);
    dx = al > 1e-4 ? dx / al : Math.sin(hero.yaw);
    dz = al > 1e-4 ? dz / al : Math.cos(hero.yaw);
  }
  leaveAttack(hero);
  hero.castKind = null;
  hero.dodgeActive = true;
  hero.dodgeT = 0;
  hero.dodgeDirX = dx;
  hero.dodgeDirZ = dz;
  hero.dodgePerfectDone = false;
  hero.dodgeTrailT = TUNING.dodge.trailInterval;
  hero.dodgeCharges = Math.max(0, hero.dodgeCharges - 1);
  if (hero.dodgeCd <= 0) hero.dodgeCd = dodgeRecharge(hero.speed);
  hero.yaw = yawFromDir(dx, dz);
  hero.vx = 0;
  hero.vz = 0;
  setAnim(hero.anim, 'dodge', TUNING.dodge.duration);
  game.tutorialFlags.dodged = true;
  sfx(game, 'dodge', hero.x, hero.z, 0.55);
  const groundY = game.world.heightAt(hero.x, hero.z);
  const tint = game.elementColor(hero.element);
  game.vfx.burst('dashTrail', { x: hero.x, y: groundY + 0.3, z: hero.z } as never, {
    color: tint,
    dir: yawFromDir(dx, dz),
  });
  game.vfx.burst('dust', { x: hero.x, y: groundY + 0.15, z: hero.z } as never, { radius: 1.1 });
  game.vfx.burst('swapIn', { x: hero.x, y: groundY + 0.7, z: hero.z } as never, { color: tint, scale: 0.6 });
  hero.flashSeq++;
  hero.flashColor = tint;
  hero.flashDur = 0.16;
  game.stage?.punchZoom(TUNING.dodge.punch);
  if (game.boons.has('afterimage')) {
    game.boonProc('afterimage');
    game.decoys.push({
      x: hero.x,
      z: hero.z,
      t: 0,
      delay: TUNING.boons.afterimageDelay,
      element: hero.element,
      radius: TUNING.boons.afterimageRadius,
      damage: TUNING.boons.afterimageDamage,
      done: false,
      castId: 0,
      ability: false,
    });
    game.vfx.burst('swapIn', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.7, z: hero.z } as never, {
      color: game.elementColor(hero.element),
    });
  }
}

function updateDodge(game: Game, hero: HeroState, dt: number): void {
  hero.dodgeT += dt;
  const rawDrift = game.rule?.heroDrift?.(game) ?? null;
  const drift = rawDrift && !frostHuddleActive(game, hero) ? rawDrift : null;
  const speed = (TUNING.dodge.distance / TUNING.dodge.duration) * (drift ? drift.speedMul : 1);
  const driftVx = drift ? drift.vx : 0;
  const driftVz = drift ? drift.vz : 0;
  game.moveEntity(
    hero.x,
    hero.z,
    (hero.dodgeDirX * speed + driftVx) * dt,
    (hero.dodgeDirZ * speed + driftVz) * dt,
    hero.radius
  );
  hero.x = game.moveResX;
  hero.z = game.moveResZ;
  hero.y = 0;
  hero.dodgeTrailT -= dt;
  if (hero.dodgeTrailT <= 0) {
    hero.dodgeTrailT += TUNING.dodge.trailInterval;
    game.vfx.burst('dashTrail', { x: hero.x, y: game.world.heightAt(hero.x, hero.z) + 0.35, z: hero.z } as never, {
      color: game.elementColor(hero.element),
      dir: yawFromDir(hero.dodgeDirX, hero.dodgeDirZ),
    });
  }
  if (hero.dodgeT >= TUNING.dodge.duration) {
    hero.dodgeActive = false;
    hero.vx = hero.dodgeDirX * hero.speed * 0.3;
    hero.vz = hero.dodgeDirZ * hero.speed * 0.3;
    if (hero.anim.name === 'dodge') {
      hero.anim.name = null;
      hero.anim.seq++;
    }
  }
}

export function trySwap(game: Game, hero: HeroState, pick: number, swapEdge: boolean): boolean {
  if (hero.dodgeActive || hero.leapDur > 0 || hero.dashT > 0 || hero.castKind !== null) return false;
  let target: HeroState | null = null;
  if (pick >= 0 && pick < game.heroes.length) {
    const cand = game.heroes[pick];
    if (cand !== hero && !cand.down && cand.cooldowns.swap <= 0) target = cand;
    else return false;
  } else if (swapEdge) {
    for (let i = 1; i < game.heroes.length; i++) {
      const cand = game.heroes[(hero.index + i) % game.heroes.length];
      if (cand !== hero && !cand.down && cand.cooldowns.swap <= 0) {
        target = cand;
        break;
      }
    }
  }
  if (!target) return false;
  emberOnHeroSwap(game, hero);
  frostOnHeroSwap(game, hero);
  forestOnHeroSwap(game, hero);
  archiveOnHeroSwap(game, hero);
  const swapCd = TUNING.swap.cooldown * (game.boons.has('relayRunner') ? TUNING.boons.relayRunnerCooldownMul : 1);
  leaveAttack(hero);
  hero.castKind = null;
  if (hero.anim.name) {
    hero.anim.name = null;
    hero.anim.seq++;
  }
  game.swapLockT = TUNING.swap.doublePress;
  hero.cooldowns.swap = swapCd;
  target.cooldowns.swap = swapCd;
  target.attacking = false;
  target.dashT = 0;
  target.dashKind = null;
  target.leapDur = 0;
  target.leapKind = null;
  target.dodgeActive = false;
  target.castKind = null;
  target.guardT = 0;
  target.carryIds.clear();
  target.y = 0;
  target.vx = 0;
  target.vz = 0;
  target.x = hero.x;
  target.z = hero.z;
  target.prevX = hero.x;
  target.prevZ = hero.z;
  target.prevY = 0;
  target.yaw = hero.yaw;
  target.prevYaw = hero.yaw;
  game.setActiveHero(target.index, true, false);
  target.targetId = -1;
  target.invuln = Math.max(target.invuln, TUNING.swap.invuln);
  target.yaw = yawFromDir(hero.attackDirX, hero.attackDirZ);
  if (game.boons.has('relayRunner')) {
    target.dodgeCharges = TUNING.dodge.charges;
    target.dodgeCd = 0;
    game.boonProc('relayRunner');
  }
  game.tutorialFlags.swapped = true;
  const cheb = { x: target.x, y: game.world.heightAt(target.x, target.z) + 0.8, z: target.z };
  game.vfx.burst('swapIn', cheb as never, { color: game.elementColor(target.element) });
  game.vfx.burst(
    elementBurst(target.element),
    { x: target.x, y: game.world.heightAt(target.x, target.z) + 0.4, z: target.z } as never,
    { radius: TUNING.swap.radius, color: game.elementColor(target.element) }
  );
  sfx(game, 'swap', target.x, target.z, 0.75);
  game.shake(0.15);
  const swapCastId = game.newCast(target, 'swap');
  const list = game.enemies.slice();
  for (const e of list) {
    if (e.state === 'dead' || e.graceT > 0) continue;
    if (dist(e.x, e.z, target.x, target.z) <= TUNING.swap.radius + e.radius) {
      const dx = e.x - target.x;
      const dz = e.z - target.z;
      const l = Math.hypot(dx, dz) || 1;
      damageEnemy(game, e, TUNING.swap.damage, target.element, 'swap', {
        heroHit: true,
        heavy: false,
        ability: false,
        castId: swapCastId,
        knockback: TUNING.swap.knockback,
        dirX: dx / l,
        dirZ: dz / l,
      });
    }
  }
  return true;
}

function updateTame(game: Game, hero: HeroState, frame: InputFrame, dt: number): void {
  const t = TUNING.enemies;
  let best: EnemyState | null = null;
  let bestD = Infinity;
  for (const e of game.enemies) {
    if (!e.wavering || e.state === 'dead' || e.state === 'purified') continue;
    const d = dist(e.x, e.z, hero.x, hero.z);
    if (d <= t.tameRange + e.radius * 0.25 && d < bestD) {
      bestD = d;
      best = e;
    }
  }
  game.tameTarget = best;
  if (best && frame.tameHeld && !hero.down) {
    best.tameProgress += dt / t.tameTime;
    if (!game.tameLoopActive) {
      game.tameLoopActive = true;
      game.audio.play('tameLoop', { x: best.x, z: best.z, gain: 0.5 });
    }
    if (best.tameProgress >= 1) {
      purifyEnemy(game, best);
    }
  } else if (best) {
    best.tameProgress = Math.max(0, best.tameProgress - dt * 2.5);
    if (game.tameLoopActive) {
      game.audio.stop('tameLoop');
      game.tameLoopActive = false;
    }
  } else if (game.tameLoopActive) {
    game.audio.stop('tameLoop');
    game.tameLoopActive = false;
  }
  game.updateCurio(hero, !best && frame.tameHeld && !hero.down, dt);
  // reset progress on non-target wavering enemies (and when out of range)
  for (const e of game.enemies) {
    if (e.wavering && e !== best && e.tameProgress > 0) e.tameProgress = 0;
  }
}

export function purifyEnemy(game: Game, e: EnemyState): void {
  if (e.state === 'dead' || e.state === 'purified') return;
  const idx = game.enemies.indexOf(e);
  if (idx < 0) return;
  cancelEnemyAttackHelper(game, e);
  e.state = 'dead';
  e.wavering = false;
  e.tameProgress = 0;
  game.enemies.splice(idx, 1);
  const wild = e.wild as import('../core/contracts.ts').WildId;
  game.gone.push({ id: e.id, wild, kind: 'tamed', x: e.x, z: e.z, yaw: e.yaw, t: 1.8 });
  const pos = { x: e.x, y: game.world.heightAt(e.x, e.z) + 0.8, z: e.z };
  game.vfx.burst('purify', pos as never, { radius: 2.2 });
  game.vfx.burst('tameHearts', pos as never);
  game.vfx.burst('tameBurst', pos as never);
  sfx(game, 'tameSuccess', e.x, e.z, 0.9);
  const brambleBonus = game.boons.has('bramblePact') ? TUNING.boons.brambleHealBonus : 0;
  if (brambleBonus > 0) game.boonProc('bramblePact');
  const heal = TUNING.enemies.tameHeal + brambleBonus;
  healTeam(game, heal, true);
  for (const h of game.heroes) {
    if (!h.down) h.invuln = Math.max(h.invuln, TUNING.enemies.tameInvuln);
  }
  game.bondedT = TUNING.enemies.bondedDuration;
  game.vfx.burst('levelUp', pos as never, { radius: 2.4 });
  game.stats.tamed.push(wild);
  game.tutorialFlags.tamed = true;
  game.events.push({ type: 'tamed', wild, name: e.name });
  if (game.tameLoopActive) {
    game.audio.stop('tameLoop');
    game.tameLoopActive = false;
  }
  if (game.tameTarget === e) game.tameTarget = null;
  game.addAssist(wild);
  reviveLongestDown(game, TUNING.reviveOnTame, 'tame');
  game.onTame?.(e);
  if (game.trainingEnemy === e) game.trainingEnemy = null;
  game.shake(0.15);
}

function cancelEnemyAttackHelper(game: Game, e: EnemyState): void {
  if (e.telegraph) {
    e.telegraph.destroy();
    e.telegraph = null;
  }
  if (e.tokenHeld) {
    e.tokenHeld = false;
    game.tokenHolders.delete(e.id);
  }
  e.attackKind = null;
}

export function healHeroById(game: Game, id: PlayableId, amount: number): void {
  const h = game.heroes.find((x) => x.id === id);
  if (h) healHero(h, amount);
}

export { startWaver };
