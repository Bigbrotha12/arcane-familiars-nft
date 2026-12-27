import { dropCharge, keepsCharge } from './attack-chain.ts';
import { Vector3 } from 'three';
import type { Element, SfxName, WildId } from '../core/contracts.ts';
import { AFFINITY_FACTOR, affinityOf } from '../core/affinity.ts';
import type { Game } from './sim.ts';
import type { EnemyState } from './entities.ts';
import type { HitInfo } from './stages/types.ts';
import { COMBO_NAMES, TUNING, comboId, reactionKind, COMBO_EXTRAS } from './tuning.ts';
import type { ComboId, ReactionKind } from './tuning.ts';
import { angleDiff, clamp, dist, dist2, yawFromDir } from './util.ts';
import { EMBER_KITS, emberApplyCloakBurn, emberConsumeCloakHit } from './ember/kits.ts';
import { frostAbsorbHit, frostHuddleActive } from './frost/kits.ts';
import { forestHitFactor, forestNineLives } from './forest/kits.ts';
import { archiveGuardFactor } from './archive/kits.ts';

export interface DamageOpts {
  heroHit?: boolean;
  crit?: boolean;
  knockback?: number;
  dirX?: number;
  dirZ?: number;
  stagger?: number;
  silentNumber?: boolean;
  silentSound?: boolean;
  reaction?: boolean;
  elementForNumber?: boolean;
  heavy?: boolean;
  noImpact?: boolean;
  leaveAtOne?: boolean;
  silentDeath?: boolean;
  suppressBoon?: boolean;
  /** Never takes the enemy below this part of its health, nor below one point above the taming threshold. */
  floorFrac?: number;
  castId?: number;
  ability?: boolean;
  /** Override for the hook's heroHit flag when legacy behaviour keeps heroHit on. */
  hitHeroHit?: boolean;
  /** Override for the hook's heavy flag when a blow counts as heavy but sounds and feels light. */
  hitHeavy?: boolean;
}

export function sfx(game: Game, name: SfxName, x?: number, z?: number, gain = 1, pitch?: number): void {
  const p = pitch ?? 1 + (game.rng() - 0.5) * 0.08;
  game.audio.play(name, x !== undefined ? { x, z, gain, pitch: p } : { gain, pitch: p });
}

// Custom VFX text styles (ally colours, crystal notes) travel past the public style union.
export function showDamageNumber(game: Game, position: Vector3, text: string, style: string): void {
  (game.vfx.damageNumber as unknown as (p: Vector3, t: string, s: string) => void)(position, text, style);
}

export function addDamageStat(game: Game, source: string, amount: number): void {
  game.stats.damageBySource[source] = (game.stats.damageBySource[source] ?? 0) + amount;
  if (game.assists.length > 0) {
    game.stats.damageBySourceWhileAlly[source] = (game.stats.damageBySourceWhileAlly[source] ?? 0) + amount;
  }
}

export function flashEnemy(e: EnemyState, color: number): void {
  e.flashSeq++;
  e.flashColor = color;
}

export function enemyHitPos(game: Game, e: EnemyState, out?: Vector3): Vector3 {
  const v = out ?? new Vector3();
  return v.set(e.x, e.y + e.height * 0.65, e.z);
}

/** The combos that look and sound like themselves instead of the Gale or Bloom they grow from. */
const COMBO_LOOKS: Partial<Record<ComboId, 'firestorm' | 'maelstrom' | 'aurora' | 'magmaBurst' | 'crystalBloom'>> = {
  firestorm: 'firestorm',
  maelstrom: 'maelstrom',
  aurora: 'aurora',
  magma: 'magmaBurst',
  crystalBloom: 'crystalBloom',
};

const comboLabelT = new WeakMap<Game, Partial<Record<ComboId, number>>>();

function comboLabel(game: Game, combo: ComboId, kind: ReactionKind, position: Vector3): void {
  if (combo === kind) {
    game.reactionLabel(kind, position);
    return;
  }
  let map = comboLabelT.get(game);
  if (!map) {
    map = {};
    comboLabelT.set(game, map);
  }
  if (game.realTime - (map[combo] ?? -99) < TUNING.reactionLabelGap) return;
  map[combo] = game.realTime;
  game.vfx.damageNumber(position, COMBO_NAMES[combo], 'reaction');
}

function emitCombo(game: Game, id: ComboId): void {
  game.events.push({ type: 'combo', id });
}

function beamFixed(
  game: Game,
  ax: number,
  az: number,
  ay: number,
  bx: number,
  bz: number,
  by: number,
  color: number,
  seconds: number
): void {
  const from = new Vector3(ax, game.world.heightAt(ax, az) + ay, az);
  const to = new Vector3(bx, game.world.heightAt(bx, bz) + by, bz);
  game.vfx.beam(
    () => from,
    () => to,
    color,
    seconds
  );
}

/** Burns enemies themselves; lighting the grass here would mostly hurt the player standing in it. */
function burnEnemy(e: EnemyState): void {
  e.burnT = Math.max(e.burnT, COMBO_EXTRAS.burnSeconds);
  e.burnDps = Math.max(e.burnDps, COMBO_EXTRAS.burnDps);
}

function spawnCrystalBloomShards(game: Game, target: EnemyState): void {
  const { x, z } = target;
  game.damageCrystalsAt(x, z, 0.9, 8);
  const y = game.world.heightAt(x, z) + 0.9;
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2 + 0.3;
    const shard = game.spawnProjectile({
      kind: 'shard',
      element: 'light',
      owner: 'hero',
      source: 'crystalBloom',
      x,
      y,
      z,
      dirX: Math.sin(ang),
      dirZ: Math.cos(ang),
      speed: 14,
      radius: 0.34,
      damage: COMBO_EXTRAS.shardDamage,
      maxT: 6 / 14,
      homing: 0,
    });
    shard.hitIds.add(target.id);
  }
}

export function damageEnemy(
  game: Game,
  e: EnemyState,
  amount: number,
  element: Element | null,
  source: string,
  opts: DamageOpts = {}
): number {
  if (e.state === 'dead' || e.state === 'purified') return 0;
  if (e.graceT > 0) return 0;
  if (opts.heroHit && (source === 'melee' || source === 'bolt' || source === 'shard'))
    game.noteStrike(opts.castId ?? 0);
  if (e.isBoss) {
    const b = e as import('./entities.ts').BossState;
    if (b.invulnT > 0 || game.mode !== 'playing') return 0;
  }
  if (game.mode !== 'playing') return 0;
  if (amount <= 0) return 0;

  const heroHit = opts.heroHit ?? false;
  const heavy = opts.heavy ?? false;
  const ability = opts.ability ?? false;
  const castId = opts.castId ?? 0;
  if (element) element = game.castElement.get(castId) ?? element;
  const hitHeroHit = opts.hitHeroHit ?? heroHit;
  // An ambush comes out of the rule itself, so the rule never hears of it.
  const rule = source === 'ambush' ? null : game.rule;
  let dmg = amount * game.powerOf(castId);
  // Combos carry no element here, so they always land in full.
  const own = heroHit ? game.rule?.elementFactor?.(game, element) : undefined;
  const affinity =
    own !== undefined
      ? own === 1
        ? null
        : own > 1
          ? 'strong'
          : 'soft'
      : heroHit
        ? affinityOf(game.stageDef.id, element)
        : null;
  if (affinity) dmg *= own ?? AFFINITY_FACTOR[affinity];
  let cloakHit = false;
  if (heroHit && game.emberKits) {
    cloakHit = emberConsumeCloakHit(game);
    if (cloakHit) dmg *= EMBER_KITS.cinderCloak.hitMul;
  }
  dmg *= forestHitFactor(game, e, source, opts);
  const ruleDamage = rule?.damageFactor?.(game, e.x, e.z) ?? 1;
  if (ruleDamage !== 1) dmg *= ruleDamage;

  if (heroHit && game.nextCrit) {
    dmg *= TUNING.critMultiplier;
    game.nextCrit = false;
    opts.crit = true;
  }
  if (game.bondedT > 0 && (heroHit || opts.reaction)) {
    dmg *= TUNING.enemies.bondedDamageMul;
  }
  if (e.isBoss) {
    const factor = game.stageDef.boss.damageFactor?.(game, e as import('./entities.ts').BossState) ?? 1;
    if (factor !== 1) dmg *= factor;
  }

  let frontArmored = false;
  if (!e.isBoss && e.armorFactor < 1 && (heroHit || opts.dirX !== undefined || opts.dirZ !== undefined)) {
    const h = game.activeHero();
    let ax = h.x;
    let az = h.z;
    if (opts.dirX !== undefined && opts.dirZ !== undefined) {
      ax = e.x - opts.dirX;
      az = e.z - opts.dirZ;
    }
    const tx = ax - e.x;
    const tz = az - e.z;
    const len = Math.hypot(tx, tz);
    if (len > 1e-4) {
      const fx = Math.sin(e.yaw);
      const fz = Math.cos(e.yaw);
      const dot = (tx / len) * fx + (tz / len) * fz;
      if (dot >= e.frontalDot) {
        dmg *= e.armorFactor;
        frontArmored = true;
      }
    }
  }

  const training = game.trainingEnemy === e;
  const floorOne = training || !!opts.leaveAtOne;
  // Ice protects the one chance to be tamed: only the first hit after it can start wavering.
  const floored = opts.floorFrac !== undefined || e.state === 'frozen';
  let actual: number;
  if (floored) {
    const floor = Math.max(opts.floorFrac ?? 0, TUNING.enemies.tameThreshold) * e.maxHp + 1;
    let allowed = Math.max(0, e.hp - floor);
    if (floorOne) allowed = Math.min(allowed, Math.max(0, e.hp - 1));
    actual = Math.min(dmg, allowed);
    e.hp -= actual;
  } else if (floorOne) {
    actual = Math.min(Math.max(0, e.hp - 1), dmg);
    e.hp -= actual;
  } else {
    actual = Math.min(e.hp, dmg);
    e.hp -= dmg;
  }
  addDamageStat(game, source, actual);
  if (actual > 0 && (heroHit || opts.reaction)) {
    game.combo++;
    game.comboTimer = TUNING.comboResetTime;
    if (game.combo > game.bestCombo) game.bestCombo = game.combo;
  }
  if (heroHit) game.onHeroHitEnemy?.(e, actual, heavy, source);

  // Direction runs from attacker toward target; pushback eases out through e.vx/vz.
  let kx = opts.dirX ?? 0;
  let kz = opts.dirZ ?? 0;
  if (Math.hypot(kx, kz) < 1e-4) {
    const h = game.activeHero();
    const dx = e.x - h.x;
    const dz = e.z - h.z;
    const l = Math.hypot(dx, dz);
    if (l > 1e-4) {
      kx = dx / l;
      kz = dz / l;
    } else {
      kx = Math.sin(e.yaw);
      kz = Math.cos(e.yaw);
    }
  } else {
    const l = Math.hypot(kx, kz);
    kx /= l;
    kz /= l;
  }
  const pos = enemyHitPos(game, e, game.tmpVec);
  const crit = !!opts.crit;

  const kb = opts.knockback ?? 0;
  if (kb > 0 && e.state !== 'frozen') {
    const terrain = rule?.knockbackFactor?.(game, e.x, e.z) ?? 1;
    const mul = (e.isBoss ? TUNING.impact.knockbackBossMul : frontArmored ? 0.5 : 1) * terrain;
    const speed = (kb * mul) / TUNING.impact.knockbackTau;
    e.vx += kx * speed;
    e.vz += kz * speed;
  }

  if (opts.stagger && opts.stagger > 0) staggerEnemy(game, e, opts.stagger);

  flashEnemy(e, crit ? 0xfff3c4 : 0xffffff);
  if ((heroHit || opts.reaction) && !opts.noImpact) {
    e.hitSeq++;
    e.hitDirX = kx;
    e.hitDirZ = kz;
    e.hitStrength = opts.reaction ? 1.2 : heavy ? 1.25 : 0.55;
  }
  if (
    !e.isBoss &&
    e.state !== 'charge' &&
    e.state !== 'stunned' &&
    e.state !== 'waver' &&
    e.state !== 'phase' &&
    e.state !== 'frozen'
  ) {
    if (e.state !== 'telegraph' && actual > 0) {
      e.anim.name = 'hurt';
      e.anim.duration = 0.2;
      e.anim.seq++;
    }
  }

  if (!opts.silentNumber && actual > 0) {
    const txt = crit ? `${Math.round(dmg)}!` : `${Math.round(dmg)}`;
    const arrow = affinity === 'strong' ? '^' : affinity === 'soft' ? '_' : '';
    game.vfx.damageNumber(pos, txt + arrow, source === 'ambush' ? 'ambush' : crit ? 'crit' : (affinity ?? 'normal'));
  }
  if (affinity && actual > 0) game.affinitySeen = true;
  if (!opts.silentSound && (actual > 0 || opts.reaction)) {
    const sname = crit ? 'critHit' : heavy ? 'hitHeavy' : 'hit';
    sfx(game, sname, e.x, e.z, crit ? 0.9 : heavy ? 0.85 : 0.65);
    if (heroHit || opts.reaction) {
      const col = element ? game.elementColor(element) : game.elementColor(game.activeHero().element);
      game.vfx.burst(crit ? 'critHit' : 'hit', pos, {
        scale: opts.reaction ? 1.45 : heavy ? 1.3 : 0.85,
        color: col,
        dir: Math.atan2(kx, kz),
      });
    }
  }
  if ((heroHit || opts.reaction) && !opts.noImpact) {
    const I = TUNING.impact;
    const kick = opts.reaction ? I.kickReaction : heavy ? I.kickHeavy : I.kickLight;
    const shake = opts.reaction ? I.shakeReaction : heavy ? I.shakeHeavy : I.shakeLight;
    const stop = opts.reaction ? I.hitStopReaction : heavy ? I.hitStopHeavy : I.hitStopLight;
    game.queueImpact(kx, kz, kick, shake, stop);
  }

  if (element && heroHit && e.hp > 0) {
    const cur = e.markT > 0 ? e.mark : null;
    if (cur && cur !== element) {
      const kind = reactionKind(cur, element);
      if (kind) {
        e.mark = null;
        e.markT = 0;
        triggerReaction(game, e, kind, cur, element, castId);
      }
    }
    if (e.hp > 0) {
      e.mark = element;
      e.markT = TUNING.markDuration;
    }
  }
  if (cloakHit && e.hp > 0) emberApplyCloakBurn(game, e);

  if (!isGone(e) && e.isBoss && e.hp > 0) damageBossCheck(game, e);
  if (isGone(e)) {
    // A reaction or the boss's own end already took care of it.
  } else if (e.hp <= 0 && !training) {
    handleEnemyDeath(game, e, source, !!opts.silentDeath, !!opts.suppressBoon);
  } else if (
    !floored &&
    e.state !== 'frozen' &&
    !e.isBoss &&
    !training &&
    !e.waverUsed &&
    e.hp / e.maxHp <= TUNING.enemies.tameThreshold &&
    e.graceT <= 0 &&
    e.hp > 0
  ) {
    startWaver(game, e);
  }
  if (rule?.onEnemyHit || (rule?.onHeroHit && hitHeroHit)) {
    let hdx = opts.dirX ?? 0;
    let hdz = opts.dirZ ?? 0;
    const hl = Math.hypot(hdx, hdz);
    if (hl > 1e-4) {
      hdx /= hl;
      hdz /= hl;
    } else {
      hdx = 0;
      hdz = 0;
    }
    const hit: HitInfo = {
      heroHit: hitHeroHit,
      heavy: opts.hitHeavy ?? heavy,
      ability,
      dirX: hdx,
      dirZ: hdz,
      castId,
    };
    if (e.hp > 0 && !isGone(e)) rule.onEnemyHit?.(game, e, hit);
    if (hitHeroHit) rule.onHeroHit?.(game, e, hit, e.hp <= 0 || isGone(e));
  }
  return actual;
}

function isGone(e: EnemyState): boolean {
  return e.state === 'dead' || e.state === 'purified';
}

export function triggerReaction(
  game: Game,
  target: EnemyState,
  kind: ReactionKind,
  prevElement: Element | null = null,
  nextElement: Element | null = null,
  castId = 0
): void {
  game.stats.reactions++;
  game.tutorialFlags.reacted = true;
  if (target.isBoss) game.stageDef.boss.onReaction?.(game, target as import('./entities.ts').BossState);
  const comboElement = nextElement ?? prevElement;
  const combo: ComboId = prevElement && nextElement ? (comboId(prevElement, nextElement) ?? kind) : kind;
  game.onReaction?.(target, combo);
  emitCombo(game, combo);
  if (comboElement) {
    game.rule?.onReaction?.(game, target.x, target.z, comboElement, target, { prev: prevElement, castId });
  }
  const center = enemyHitPos(game, target, new Vector3());
  const r = TUNING.react;
  const power = game.comboPowerOf(castId);
  if (kind === 'steam') {
    game.vfx.burst('steam', center, { radius: r.steam.radius });
    sfx(game, 'steam', target.x, target.z, 0.9);
    comboLabel(game, combo, kind, center);
    const list = game.enemies.slice();
    for (const other of list) {
      if (other.state === 'dead' || other.graceT > 0) continue;
      if (dist(other.x, other.z, target.x, target.z) <= r.steam.radius + other.radius) {
        const odx = other.x - target.x;
        const odz = other.z - target.z;
        const ol = Math.hypot(odx, odz) || 1;
        damageEnemy(game, other, r.steam.damage * power, null, 'reaction', {
          reaction: true,
          silentNumber: true,
          silentSound: true,
          elementForNumber: true,
          knockback: 1.0,
          dirX: odx / ol,
          dirZ: odz / ol,
          heavy: true,
        });
        if ((other.state as string) !== 'dead') {
          other.slowT = Math.max(other.slowT, r.steam.slowDur);
          other.slowFactor = Math.min(other.slowFactor, r.steam.slow);
          other.missT = Math.max(other.missT, r.steam.missDur);
        }
      }
    }
    if (game.boons.has('steamEngine')) {
      healTeam(game, TUNING.boons.steamEngineHeal * (game.stageDef.steamEngineMul ?? 1));
      game.boonProc('steamEngine');
    }
  } else if (kind === 'prism') {
    game.vfx.burst('prism', center);
    sfx(game, 'prism', target.x, target.z, 0.95);
    comboLabel(game, combo, kind, center);
    game.electrifyAt(target.x, target.z, 4.2, 3);
    const hit = new Set<number>([target.id]);
    let prevX = target.x;
    let prevZ = target.z;
    const primary = damageEnemy(game, target, r.prism.damage * power, null, 'reaction', {
      reaction: true,
      silentNumber: true,
      silentSound: true,
      elementForNumber: true,
    });
    void primary;
    // chain to up to 3 other enemies (4 total)
    const chainFrom = (fromX: number, fromZ: number, maxTargets: number, exclude: Set<number>): EnemyState[] => {
      const picked: EnemyState[] = [];
      let fx = fromX;
      let fz = fromZ;
      for (let n = 0; n < maxTargets; n++) {
        let best: EnemyState | null = null;
        let bestD = Infinity;
        for (const cand of game.enemies) {
          if (cand.state === 'dead' || cand.graceT > 0 || exclude.has(cand.id)) continue;
          const d = dist2(cand.x, cand.z, fx, fz);
          if (d < bestD && d <= r.prism.chainRange * r.prism.chainRange) {
            bestD = d;
            best = cand;
          }
        }
        if (!best) break;
        exclude.add(best.id);
        picked.push(best);
        fx = best.x;
        fz = best.z;
      }
      return picked;
    };
    const baseTargets = chainFrom(prevX, prevZ, r.prism.chains - 1, hit);
    for (const t of baseTargets) {
      beamFixed(game, prevX, prevZ, 0.8, t.x, t.z, 0.8, 0xfff0a8, 0.35);
      prevX = t.x;
      prevZ = t.z;
      damageEnemy(game, t, r.prism.damage * power, null, 'reaction', {
        reaction: true,
        silentNumber: true,
        silentSound: true,
        elementForNumber: true,
      });
    }
    if (game.boons.has('supercell')) {
      let fx = prevX;
      let fz = prevZ;
      let supercellChained = false;
      for (let c = 0; c < r.prism.supercellExtraChains; c++) {
        const extra: EnemyState[] = [];
        for (let n = 0; n < r.prism.supercellPerChain; n++) {
          let best: EnemyState | null = null;
          let bestD = Infinity;
          for (let pass = 0; pass < 2 && !best; pass++) {
            for (const cand of game.enemies) {
              if (cand.state === 'dead' || cand.graceT > 0) continue;
              if (extra.includes(cand)) continue;
              if (pass === 0 && hit.has(cand.id)) continue;
              const d = dist2(cand.x, cand.z, fx, fz);
              if (d < bestD && d <= r.prism.chainRange * r.prism.chainRange) {
                bestD = d;
                best = cand;
              }
            }
          }
          if (!best) break;
          hit.add(best.id);
          extra.push(best);
          fx = best.x;
          fz = best.z;
        }
        if (extra.length === 0) break;
        supercellChained = true;
        for (const t of extra) {
          beamFixed(game, prevX, prevZ, 0.8, t.x, t.z, 0.8, 0xffe066, 0.3);
          prevX = t.x;
          prevZ = t.z;
          damageEnemy(game, t, r.prism.supercellDamage * power, null, 'reaction', {
            reaction: true,
            silentNumber: true,
            silentSound: true,
            elementForNumber: true,
          });
        }
      }
      if (supercellChained) game.boonProc('supercell');
    }
  } else if (kind === 'solar') {
    game.vfx.burst('solarFlare', center);
    sfx(game, 'solarFlare', target.x, target.z, 1);
    comboLabel(game, combo, kind, center);
    const list = game.enemies.slice();
    // primary heavy hit + stagger
    damageEnemy(game, target, r.solar.damage * power, null, 'reaction', {
      reaction: true,
      silentNumber: true,
      silentSound: true,
      stagger: r.solar.stagger,
      knockback: 0.8,
      heavy: true,
    });
    for (const other of list) {
      if (other === target || other.state === 'dead' || other.graceT > 0) continue;
      if (dist(other.x, other.z, target.x, target.z) <= r.solar.radius + other.radius) {
        const odx = other.x - target.x;
        const odz = other.z - target.z;
        const ol = Math.hypot(odx, odz) || 1;
        damageEnemy(game, other, r.solar.damage * 0.45 * power, null, 'reaction', {
          reaction: true,
          silentNumber: true,
          silentSound: true,
          elementForNumber: true,
          knockback: 1.2,
          dirX: odx / ol,
          dirZ: odz / ol,
          heavy: true,
        });
      }
    }
  } else if (kind === 'gale') {
    const g = r.gale;
    const spread: Element =
      prevElement && prevElement !== 'wind'
        ? prevElement
        : nextElement && nextElement !== 'wind'
          ? nextElement
          : 'wind';
    const color = game.elementColor(spread);
    const look = COMBO_LOOKS[combo];
    if (look) game.vfx.burst(look, center, { radius: g.radius * 0.72 });
    else game.vfx.burst('windBurst', center, { radius: g.radius * 0.65, color });
    sfx(game, look ?? 'gale', target.x, target.z, 0.95);
    comboLabel(game, combo, kind, center);
    const view = game.vfx.telegraph(
      { kind: 'ring', x: target.x, z: target.z, inner: g.radius * 0.25, outer: g.radius },
      false,
      color
    );
    view.setProgress(0.15);
    game.reactionFx.push({
      kind: 'gale',
      x: target.x,
      z: target.z,
      t: 0,
      dur: 0.36,
      radius: g.radius,
      element: spread,
      color,
      view,
      burstDone: look !== undefined,
    });
    const nearby = game.enemies.slice();
    for (const other of nearby) {
      if (other.state === 'dead' || other.graceT > 0 || other.state === 'purified') continue;
      if (dist(other.x, other.z, target.x, target.z) > g.radius + other.radius) continue;
      const odx = target.x - other.x;
      const odz = target.z - other.z;
      const ol = Math.hypot(odx, odz) || 1;
      if (other !== target) {
        const src = other;
        const dst = target;
        game.vfx.beam(
          () => new Vector3(src.x, game.world.heightAt(src.x, src.z) + 0.7, src.z),
          () => new Vector3(dst.x, game.world.heightAt(dst.x, dst.z) + 0.9, dst.z),
          color,
          0.3
        );
        if (other.state !== 'frozen') {
          const pull = g.pullSpeed * (other.isBoss ? g.bossPullMul : 1);
          other.vx += (odx / ol) * pull;
          other.vz += (odz / ol) * pull;
        }
      }
      damageEnemy(game, other, g.damage * power, null, 'reaction', {
        reaction: true,
        silentNumber: true,
        silentSound: true,
        elementForNumber: true,
        noImpact: false,
        dirX: odx / ol,
        dirZ: odz / ol,
      });
      if (
        other !== target &&
        (other.state as string) !== 'dead' &&
        (other.state as string) !== 'purified' &&
        other.graceT <= 0
      ) {
        other.mark = spread;
        other.markT = TUNING.markDuration;
      }
    }
    if (combo === 'firestorm') {
      for (const other of game.enemies) {
        if (other.state === 'dead' || other.state === 'purified' || other.graceT > 0) continue;
        if (dist(other.x, other.z, target.x, target.z) <= COMBO_EXTRAS.firestormRadius + other.radius) burnEnemy(other);
      }
    } else if (combo === 'maelstrom') {
      game.addPuddle(target.x, target.z, 3);
    } else if (combo === 'aurora') {
      game.auroraT = Math.max(game.auroraT, COMBO_EXTRAS.auroraSeconds);
    }
  } else if (kind === 'bloom') {
    const b = r.bloom;
    const color = 0x10b981;
    const look = COMBO_LOOKS[combo];
    if (look) game.vfx.burst(look, center, { radius: b.radius });
    else game.vfx.burst('earthBurst', center, { radius: b.radius * 0.65, color });
    sfx(game, look ?? 'bloom', target.x, target.z, 0.95);
    comboLabel(game, combo, kind, center);
    const view = game.vfx.telegraph(
      { kind: 'ring', x: target.x, z: target.z, inner: b.radius * 0.28, outer: b.radius },
      false,
      color
    );
    view.setProgress(0.15);
    game.reactionFx.push({
      kind: 'bloom',
      x: target.x,
      z: target.z,
      t: 0,
      dur: 0.5,
      radius: b.radius,
      element: 'earth',
      color,
      view,
      burstDone: look !== undefined,
    });
    const nearby = game.enemies.slice();
    const rooted: EnemyState[] = [];
    for (const other of nearby) {
      if (other.state === 'dead' || other.graceT > 0 || other.state === 'purified') continue;
      if (dist(other.x, other.z, target.x, target.z) > b.radius + other.radius) continue;
      damageEnemy(game, other, b.damage * power, null, 'reaction', {
        reaction: true,
        silentNumber: true,
        silentSound: true,
        elementForNumber: true,
        stagger: b.hold,
      });
      if (
        !other.wavering &&
        (other.state as string) !== 'dead' &&
        (other.state as string) !== 'purified' &&
        other.graceT <= 0
      ) {
        rooted.push(other);
      }
    }
    if (combo === 'magma') {
      for (const other of rooted) burnEnemy(other);
    } else if (combo === 'crystalBloom') {
      spawnCrystalBloomShards(game, target);
    }
    const active = game.activeHero();
    if (!active.down) healHero(active, b.heal * power);
  }
  // Prism Heart boon: every reaction arcs at two nearby enemies
  if (game.boons.has('prismHeart')) {
    const exclude = new Set<number>([target.id]);
    const chainRange = TUNING.react.prism.chainRange;
    let fx = target.x;
    let fz = target.z;
    let prismProcced = false;
    for (let i = 0; i < TUNING.boons.prismHeartChains; i++) {
      let best: EnemyState | null = null;
      let bestD = Infinity;
      for (const cand of game.enemies) {
        if (cand.state === 'dead' || cand.graceT > 0 || exclude.has(cand.id)) continue;
        const d = dist2(cand.x, cand.z, fx, fz);
        if (d < bestD && d <= chainRange * chainRange) {
          bestD = d;
          best = cand;
        }
      }
      if (!best) break;
      prismProcced = true;
      exclude.add(best.id);
      beamFixed(game, fx, fz, 0.8, best.x, best.z, 0.8, 0xfff0a8, 0.3);
      fx = best.x;
      fz = best.z;
      damageEnemy(game, best, TUNING.boons.prismHeartDamage, null, 'reaction', {
        reaction: true,
        silentNumber: true,
        silentSound: true,
        elementForNumber: true,
      });
    }
    if (prismProcced) game.boonProc('prismHeart');
  }
  if (game.boons.has('chainSpark')) {
    const h = game.activeHero();
    h.cooldowns.q *= 1 - TUNING.boons.chainSparkRefund;
    h.cooldowns.e *= 1 - TUNING.boons.chainSparkRefund;
    game.boonProc('chainSpark');
  }
  game.rule?.onReactionEnd?.(game, target);
}

export function triggerSteamAt(game: Game, x: number, z: number, radius: number, quiet = false): void {
  const center = new Vector3(x, game.world.heightAt(x, z) + 0.6, z);
  game.vfx.burst('steam', center, { radius });
  if (!quiet) {
    sfx(game, 'steam', x, z, 0.85);
  }
  game.stats.reactions++;
  game.tutorialFlags.reacted = true;
  emitCombo(game, 'steam');
  const r = TUNING.react.steam;
  game.reactionLabel('steam', center);
  const list = game.enemies.slice();
  const hitTargets: EnemyState[] = [];
  for (const e of list) {
    if (e.state === 'dead' || e.graceT > 0) continue;
    if (dist(e.x, e.z, x, z) <= radius + e.radius) {
      const odx = e.x - x;
      const odz = e.z - z;
      const ol = Math.hypot(odx, odz) || 1;
      damageEnemy(game, e, r.damage, null, 'reaction', {
        reaction: true,
        silentNumber: true,
        silentSound: true,
        knockback: 1.0,
        dirX: odx / ol,
        dirZ: odz / ol,
        heavy: true,
      });
      hitTargets.push(e);
      if ((e.state as string) !== 'dead') {
        e.slowT = Math.max(e.slowT, r.slowDur);
        e.slowFactor = Math.min(e.slowFactor, r.slow);
        e.missT = Math.max(e.missT, r.missDur);
      }
    }
  }
  if (game.boons.has('steamEngine')) {
    healTeam(game, TUNING.boons.steamEngineHeal * (game.stageDef.steamEngineMul ?? 1));
    game.boonProc('steamEngine');
  }
  if (game.rule?.onReactionEnd) {
    // Closest first, so a rule freezing only the nearest of a steam cloud sees it first.
    hitTargets.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    for (const target of hitTargets) game.rule.onReactionEnd(game, target);
  }
}

export function staggerEnemy(game: Game, e: EnemyState, seconds: number): void {
  if (e.state === 'frozen') return;
  if (e.isBoss) {
    const b = e as import('./entities.ts').BossState;
    if (b.state === 'purified' || b.state === 'dead') return;
    if (game.stageDef.boss.steadfast) return;
  }
  if (e.state === 'dead' || e.state === 'purified') return;
  cancelEnemyAttack(game, e);
  if (e.wavering) return;
  e.state = 'stunned';
  e.stateT = 0;
  e.stunT = Math.max(e.stunT, seconds);
  e.anim.name = 'stun';
  e.anim.duration = 0.4;
  e.anim.seq++;
}

export function cancelEnemyAttack(game: Game, e: EnemyState): void {
  if (e.telegraph) {
    e.telegraph.destroy();
    e.telegraph = null;
  }
  if (e.isBoss) {
    const b = e as import('./entities.ts').BossState;
    for (const rc of b.roots) {
      if (rc.telegraph) {
        rc.telegraph.destroy();
        rc.telegraph = null;
      }
    }
    b.roots.length = 0;
  }
  if (e.tokenHeld) releaseToken(game, e);
  e.attackKind = null;
  e.attackDone = false;
  e.chargeDist = 0;
}

export function releaseToken(game: Game, e: EnemyState): void {
  if (!e.tokenHeld) return;
  e.tokenHeld = false;
  game.tokenHolders.delete(e.id);
}

export function handleEnemyDeath(
  game: Game,
  e: EnemyState,
  source: string,
  silentDeath = false,
  suppressBoon = false
): void {
  if (e.isBoss) {
    purifyBoss(game, e as import('./entities.ts').BossState);
    return;
  }
  cancelEnemyAttack(game, e);
  e.state = 'dead';
  const h = game.activeHero();
  void h;
  const idx = game.enemies.indexOf(e);
  if (idx >= 0) game.enemies.splice(idx, 1);
  game.stats.defeated++;
  game.gone.push({ id: e.id, wild: e.wild as WildId, kind: 'dead', x: e.x, z: e.z, yaw: e.yaw, t: 1.6 });
  const pos = new Vector3(e.x, game.world.heightAt(e.x, e.z) + 0.6, e.z);
  game.vfx.burst('dust', pos, { radius: Math.max(1.2, e.radius * 2) });
  const hd = Math.hypot(e.hitDirX, e.hitDirZ);
  game.queueImpact(
    hd > 1e-4 ? e.hitDirX : 0,
    hd > 1e-4 ? e.hitDirZ : 1,
    TUNING.impact.kickKillPop,
    TUNING.impact.shakeLight,
    0
  );
  game.vfx.burst('hit', pos, { scale: 1.35, color: game.elementColor(game.activeHero().element) });
  if (!silentDeath) sfx(game, 'enemyFaint', e.x, e.z, 0.7);
  void source;
  if (!suppressBoon && game.boons.has('wildfire') && e.burnT > 0) {
    game.addFire(e.x, e.z, TUNING.boons.wildfireRadius, TUNING.boons.wildfireDuration, 8, 'burn');
    for (const other of game.enemies) {
      if (other.state === 'dead' || other.graceT > 0) continue;
      if (dist(other.x, other.z, e.x, e.z) <= TUNING.boons.wildfireRadius + other.radius) {
        other.burnT = Math.max(other.burnT, 3);
        other.burnDps = Math.max(other.burnDps, 7);
      }
    }
    game.boonProc('wildfire');
  }
}

export function startWaver(game: Game, e: EnemyState): void {
  if (e.waverUsed) return;
  e.waverUsed = true;
  e.wavering = true;
  e.waverT = TUNING.enemies.waverDuration;
  e.tameProgress = 0;
  cancelEnemyAttack(game, e);
  e.state = 'waver';
  e.stateT = 0;
  e.anim.name = 'stun';
  e.anim.duration = 0.5;
  e.anim.seq++;
  game.vfx.burst('tameHearts', new Vector3(e.x, game.world.heightAt(e.x, e.z) + 1.2, e.z));
  sfx(game, 'warn', e.x, e.z, 0.55, 1.1);
}

export interface HeroDamageOpts {
  dirX?: number;
  dirZ?: number;
  knockback?: number;
  attackerId?: number | null;
  silentSound?: boolean;
}

export type HeroDamageResult = 'hit' | 'dodged' | 'perfect' | 'immune' | 'stoneheart' | 'down';

export function damageHero(
  game: Game,
  hero: import('./entities.ts').HeroState,
  amount: number,
  source: string,
  opts: HeroDamageOpts = {}
): HeroDamageResult {
  if (game.mode !== 'playing' || hero.down) return 'immune';
  if (game.god || game.noHeroDown) return 'immune';
  if (hero.invuln > 0) return 'immune';
  if (hero.dodgeActive && hero.dodgeT < TUNING.dodge.invuln) {
    if (hero.dodgeT <= TUNING.dodge.perfectWindow && !hero.dodgePerfectDone) {
      perfectDodge(game, hero, opts.attackerId ?? null);
      return 'perfect';
    }
    return 'dodged';
  }
  if (forestNineLives(game, hero)) return 'dodged';
  amount *= hero.takenMul;
  if (opts.attackerId != null) amount *= game.rule?.strikeFactor?.(game, opts.attackerId) ?? 1;
  if (hero.guardT > 0) amount *= TUNING.abilities.royalGuard.damageMul;
  const ward = archiveGuardFactor(game, hero);
  amount *= ward;
  const alive = game.heroes.reduce((n, h) => n + (h.down ? 0 : 1), 0);
  if (alive <= 1 && hero.hp < hero.maxHp * TUNING.lastStandingThreshold) {
    amount *= TUNING.lastStandingDamageMul;
  }
  const caveAbsorbed = game.kits ? game.kits.absorb(game, amount) : 0;
  const shieldAbsorbed = frostAbsorbHit(game, hero, amount - caveAbsorbed);
  const absorbed = caveAbsorbed + shieldAbsorbed;
  const taken = amount - absorbed;
  game.stats.damageTakenBySource[source] = (game.stats.damageTakenBySource[source] ?? 0) + amount;
  if (absorbed > 0 && taken <= 0) return 'hit';
  if (hero.hp - taken <= 0 && game.boons.has('stoneheart') && !game.stoneheartUsed) {
    game.stoneheartUsed = true;
    hero.hp = 1;
    hero.invuln = TUNING.boons.stoneheartInvuln;
    game.vfx.burst('earthBurst', new Vector3(hero.x, hero.y + 0.5, hero.z), { radius: TUNING.boons.stoneheartRadius });
    sfx(game, 'earthSlam', hero.x, hero.z, 0.9);
    game.shake(0.5);
    game.boonProc('stoneheart');
    for (const e of game.enemies.slice()) {
      if (e.state === 'dead' || e.graceT > 0) continue;
      if (dist(e.x, e.z, hero.x, hero.z) <= TUNING.boons.stoneheartRadius + e.radius) {
        const dx = e.x - hero.x;
        const dz = e.z - hero.z;
        const l = Math.hypot(dx, dz) || 1;
        damageEnemy(game, e, TUNING.boons.stoneheartDamage, null, 'ability', {
          heroHit: true,
          hitHeroHit: false,
          heavy: true,
          ability: false,
          castId: 0,
          knockback: 2.2,
          dirX: dx / l,
          dirZ: dz / l,
          silentNumber: false,
        });
      }
    }
    return 'stoneheart';
  }
  hero.hp -= taken;
  const guarded = hero.shieldTimer > 0 || hero.guardT > 0 || ward < 1 || absorbed > 0 || frostHuddleActive(game, hero);
  const steady = keepsCharge(hero, guarded);
  if (steady && guarded) game.addFxRing(hero.x, hero.z, 0xfff3c4, 0.5, 1.3, 0.3);
  game.stats.hurtCount++;
  hero.invuln = TUNING.mercyInvuln;
  hero.hurtTimer = TUNING.hurtStagger;
  hero.flashSeq++;
  hero.flashColor = 0xff6b7a;
  hero.flashDur = 0.16;
  if (!steady) {
    hero.anim.name = 'hurt';
    hero.anim.duration = 0.28;
    hero.anim.seq++;
  }
  game.vignette = Math.max(game.vignette, clamp(0.45 + taken / 45, 0.45, 1));
  if (opts.knockback && !frostHuddleActive(game, hero)) {
    const dx = opts.dirX ?? 0;
    const dz = opts.dirZ ?? 0;
    hero.vx += dx * opts.knockback * 4;
    hero.vz += dz * opts.knockback * 4;
  }
  if (!opts.silentSound) sfx(game, 'hurt', hero.x, hero.z, 0.8);
  game.shake(0.3);
  if (hero.hp <= 0) {
    if (game.noHeroDown) {
      hero.hp = 1;
      return 'hit';
    }
    hero.hp = 0;
    downHero(game, hero);
    return 'down';
  }
  return 'hit';
}

export function perfectDodge(
  game: Game,
  hero: import('./entities.ts').HeroState,
  attackerId: number | null = null
): void {
  hero.dodgePerfectDone = true;
  hero.flashSeq++;
  hero.flashColor = 0xfff3c4;
  hero.flashDur = 0.06;
  game.slowmoT = TUNING.dodge.perfectSlowmo;
  game.slowmoFactor = TUNING.dodge.perfectSlowFactor;
  game.slowmoReturn = 0;
  game.nextCrit = true;
  game.perfectDodges++;
  game.rule?.onPerfectDodge?.(game, attackerId);
  const py = game.world.heightAt(hero.x, hero.z);
  game.addFxRing(hero.x, hero.z, game.elementColor(hero.element), 0.55, 1.5, 0.32);
  showDamageNumber(game, new Vector3(hero.x, py + 2.2, hero.z), 'PERFECT', 'perfect');
  sfx(game, 'swap', hero.x, hero.z, 0.55, 1.35);
  game.stage?.punchZoom(TUNING.dodge.perfectPunch);
  if (game.boons.has('galeStep')) {
    game.boonProc('galeStep');
    game.vfx.burst('windBurst', new Vector3(hero.x, hero.y + 0.4, hero.z), { radius: TUNING.boons.galeRadius });
    sfx(game, 'windCast', hero.x, hero.z, 0.8);
    for (const e of game.enemies.slice()) {
      if (e.state === 'dead' || e.graceT > 0) continue;
      if (dist(e.x, e.z, hero.x, hero.z) <= TUNING.boons.galeRadius + e.radius) {
        const dx = e.x - hero.x;
        const dz = e.z - hero.z;
        const l = Math.hypot(dx, dz) || 1;
        damageEnemy(game, e, TUNING.boons.galeDamage, null, 'ability', {
          heroHit: true,
          hitHeroHit: false,
          heavy: true,
          ability: false,
          castId: 0,
          knockback: 2.2,
          dirX: dx / l,
          dirZ: dz / l,
        });
      }
    }
  }
}

function reviveHeroState(game: Game, hero: import('./entities.ts').HeroState, fraction: number): void {
  const pos = new Vector3(hero.x, game.world.heightAt(hero.x, hero.z) + 0.7, hero.z);
  hero.down = false;
  hero.downAt = 0;
  hero.hp = Math.max(1, hero.maxHp * fraction);
  hero.active = false;
  hero.cooldowns.q = 0;
  hero.cooldowns.e = 0;
  hero.cooldowns.swap = 0;
  hero.invuln = 0;
  hero.hurtTimer = 0;
  hero.shieldTimer = 0;
  hero.burnFlash = 0;
  hero.dodgeCharges = TUNING.dodge.charges;
  hero.dodgeCd = 0;
  hero.dodgeActive = false;
  hero.dodgeT = 0;
  hero.dodgePerfectDone = false;
  hero.dodgeTrailT = 0;
  hero.attacking = false;
  hero.attackStep = 0;
  hero.attackPhase = 'windup';
  hero.attackTimer = 0;
  hero.attackHitDone = false;
  hero.attackHits = 0;
  hero.landedCast = 0;
  hero.chainCast = 0;
  hero.chainAimed = false;
  hero.chainT = 0;
  hero.dashLeft = 0;
  hero.attackCastId = 0;
  hero.attackHeavy = false;
  hero.charging = false;
  hero.charged = false;
  hero.chargeT = 0;
  hero.restT = 0;
  hero.volleySeq = 0;
  hero.castId = 0;
  hero.dashT = 0;
  hero.dashKind = null;
  hero.dashHits.clear();
  hero.carryIds.clear();
  hero.guardT = 0;
  hero.leapKind = null;
  hero.leapT = 0;
  hero.leapDur = 0;
  hero.castKind = null;
  hero.castT = 0;
  hero.targetId = -1;
  hero.vx = 0;
  hero.vz = 0;
  hero.y = 0;
  hero.prevX = hero.x;
  hero.prevY = 0;
  hero.prevZ = hero.z;
  hero.prevYaw = hero.yaw;
  hero.anim.name = null;
  hero.anim.duration = 0;
  hero.anim.seq++;
  game.vfx.burst('lightBurst', pos, { radius: 1.4, color: game.elementColor(hero.element) });
  game.vfx.burst('heal', pos);
}

export type ReviveSource = 'tame' | 'clear';

export function reviveHero(
  game: Game,
  hero: import('./entities.ts').HeroState,
  fraction: number,
  source: ReviveSource = 'clear'
): boolean {
  if (!hero.down || game.mode !== 'playing') return false;
  reviveHeroState(game, hero, fraction);
  sfx(game, source === 'tame' ? 'tameSuccess' : 'heal', hero.x, hero.z, 0.8);
  game.events.push({ type: 'revived', heroId: hero.id, name: hero.name });
  return true;
}

export function reviveLongestDown(
  game: Game,
  fraction: number = TUNING.reviveOnTame,
  source: ReviveSource = 'tame'
): import('./entities.ts').HeroState | null {
  if (game.mode !== 'playing') return null;
  let best: import('./entities.ts').HeroState | null = null;
  for (const h of game.heroes) {
    if (!h.down) continue;
    if (!best || h.downAt < best.downAt || (h.downAt === best.downAt && h.index < best.index)) best = h;
  }
  if (!best) return null;
  return reviveHero(game, best, fraction, source) ? best : null;
}

export function reviveAllDown(
  game: Game,
  fraction: number = TUNING.reviveOnClear,
  source: ReviveSource = 'clear'
): import('./entities.ts').HeroState[] {
  if (game.mode !== 'playing') return [];
  const out: import('./entities.ts').HeroState[] = [];
  for (const h of game.heroes) {
    if (h.down && reviveHero(game, h, fraction, source)) out.push(h);
  }
  return out;
}

/** A rewritten cast is cut short: nothing else ends what it left, since that hangs on familiars by id. */
function clearRewritten(hero: import('./entities.ts').HeroState): void {
  hero.dashKind = null;
  hero.leapKind = null;
  hero.carryIds.clear();
  hero.guardT = 0;
  hero.y = 0;
}

export function downHero(game: Game, hero: import('./entities.ts').HeroState): void {
  if (hero.down) return;
  hero.down = true;
  hero.downAt = game.time;
  hero.active = false;
  game.events.push({ type: 'heroDown', heroId: hero.id, name: hero.name });
  game.stats.deathsByIslet[game.islet] = (game.stats.deathsByIslet[game.islet] ?? 0) + 1;
  hero.attacking = false;
  dropCharge(hero);
  if (hero.castKind) game.endAbilityTelegraph();
  if (game.castElement.has(hero.castId)) clearRewritten(hero);
  hero.dashT = 0;
  hero.leapDur = 0;
  hero.castKind = null;
  hero.dodgeActive = false;
  hero.anim.name = 'faint';
  hero.anim.duration = 0.6;
  hero.anim.seq++;
  game.vfx.burst('dust', new Vector3(hero.x, hero.y + 0.4, hero.z));
  sfx(game, 'heroFaint', hero.x, hero.z, 0.9);
  if (game.tameLoopActive) {
    game.audio.stop('tameLoop');
    game.tameLoopActive = false;
  }
  const next = game.heroes.find((h) => !h.down);
  if (next) {
    next.x = hero.x;
    next.z = hero.z;
    next.prevX = hero.x;
    next.prevZ = hero.z;
    next.prevY = 0;
    next.y = 0;
    next.yaw = hero.yaw;
    next.prevYaw = hero.yaw;
    next.vx = 0;
    next.vz = 0;
    game.setActiveHero(next.index, false, true);
    next.invuln = Math.max(next.invuln, 0.9);
  } else {
    game.mode = 'defeat';
    game.events.push({ type: 'defeat' });
    game.audio.play('defeat', { gain: 0.9, pitch: 1 });
    game.audio.setMusic('defeat');
    game.finishT = 0;
  }
}

export function healHero(hero: import('./entities.ts').HeroState, amount: number): number {
  if (hero.down) return 0;
  const before = hero.hp;
  hero.hp = Math.min(hero.maxHp, hero.hp + amount);
  return hero.hp - before;
}

export function healTeam(game: Game, amount: number, showFx = true): void {
  let healed = 0;
  for (const h of game.heroes) {
    if (!h.down) healed += healHero(h, amount);
  }
  if (showFx && healed > 0) {
    const h = game.activeHero();
    game.vfx.burst('heal', new Vector3(h.x, h.y + 0.8, h.z));
    if (game.healSfxCd <= 0) {
      sfx(game, 'heal', h.x, h.z, 0.7);
      game.healSfxCd = 0.35;
    }
  }
}

export function purifyBoss(game: Game, b: import('./entities.ts').BossState): void {
  if (b.state === 'purified') return;
  game.clearVineTelegraph();
  cancelEnemyAttack(game, b);
  b.hp = 0;
  b.state = 'purified';
  b.stateT = 0;
  b.anim.name = 'happy';
  b.anim.duration = 0.8;
  b.anim.seq++;
  // Clear remaining adds peacefully
  for (const e of game.enemies.slice()) {
    if (e.isBoss) continue;
    cancelEnemyAttack(game, e);
    e.state = 'dead';
    game.vfx.burst('purify', new Vector3(e.x, game.world.heightAt(e.x, e.z) + 0.6, e.z));
    game.gone.push({ id: e.id, wild: e.wild as WildId, kind: 'tamed', x: e.x, z: e.z, yaw: e.yaw, t: 1.8 });
    const idx = game.enemies.indexOf(e);
    if (idx >= 0) game.enemies.splice(idx, 1);
  }
  for (const p of game.projectiles) {
    if (p.owner === 'enemy') {
      p.dead = true;
      p.view?.destroy(true);
    }
  }
  const pos = new Vector3(b.x, game.world.heightAt(b.x, b.z) + 2.5, b.z);
  game.vfx.burst('purify', pos, { radius: 12 });
  game.vfx.burst('petals', pos, { radius: 10 });
  game.vfx.burst('levelUp', pos, { radius: 8 });
  sfx(game, 'victory', b.x, b.z, 1, 1);
  game.shake(0.6);
  game.stage?.hitStop(200);
  reviveAllDown(game, TUNING.reviveOnClear, 'clear');
  game.stageDef.boss.onFreed?.(game, b);
  game.rule?.onBossFreed?.(game);
  game.events.push({ type: 'bossPurified' });
  game.mode = 'victory';
  game.finishT = 0;
  game.audio.setMusic('victory');
}

export function damageBossCheck(game: Game, e: EnemyState): void {
  if (!e.isBoss) return;
  const b = e as import('./entities.ts').BossState;
  if (b.state === 'purified' || b.state === 'phase') return;
  const ratio = b.hp / b.maxHp;
  if (b.phase === 1 && ratio <= TUNING.boss.phase2At) {
    game.startBossPhase(b, 2);
  } else if (b.phase === 2 && ratio <= TUNING.boss.phase3At) {
    game.startBossPhase(b, 3);
  }
}

export function angleToEnemy(hero: { x: number; z: number; yaw: number }, e: EnemyState): number {
  const dx = e.x - hero.x;
  const dz = e.z - hero.z;
  const yaw = yawFromDir(dx, dz);
  return Math.abs(angleDiff(yaw, hero.yaw));
}
