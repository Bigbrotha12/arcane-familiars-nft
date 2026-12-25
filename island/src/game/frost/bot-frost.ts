import { nextAttackStep } from '../attack-chain.ts';
import type { BossState, EnemyState, HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import { PLAYABLES, TUNING } from '../tuning.ts';
import { pickSoftLockTarget, attackUsefulRange } from '../targeting.ts';
import type { Targetable } from '../targeting.ts';
import type { AimProp } from '../stages/types.ts';
import { clamp, dist, wrapAngle, yawFromDir } from '../util.ts';
import { distToSegment } from '../../world/noise.ts';
import { nextHitHeavy } from './blocks.ts';
import { queenStateOf } from './queen.ts';
import type { QueenBoss } from './queen.ts';
import { getFrostRule } from './shared.ts';
import type { BlockView } from './shared.ts';
import { RULE_TUNING } from './tuning-rule.ts';
import { QUEEN_TUNING } from './tuning-enemies.ts';
import { glinthareBound, mammossBallView } from './enemies.ts';
import { frostThreatForEnemy } from './bot-kits.ts';
import type { FrostThreatOut } from './bot-kits.ts';

export type FrostPlanKind = 'none' | 'snowman' | 'launch' | 'sentinel' | 'winter' | 'mark' | 'charge' | 'heal';

export interface FrostPlanState {
  active: boolean;
  kind: FrostPlanKind;
  moveX: number;
  moveZ: number;
  attack: boolean;
  noSwap: boolean;
  aimX: number;
  aimZ: number;
  standX: number;
  standZ: number;
}

export const frostPlan: FrostPlanState = {
  active: false,
  kind: 'none',
  moveX: 0,
  moveZ: 0,
  attack: false,
  noSwap: false,
  aimX: 0,
  aimZ: 1,
  standX: 0,
  standZ: 0,
};

interface FrostBotMemory {
  reactionTime: number;
  frostSeen: Map<number, number>;
  frostImmune: Map<number, number>;
  frostWasFrozen: Set<number>;
}

const DEG = Math.PI / 180;
const MAX_QUEEN_THREATS = 16;

export interface FrostQueenThreat {
  time: number;
  dirX: number;
  dirZ: number;
  sub: number;
}

const queenThreats: FrostQueenThreat[] = [];
for (let i = 0; i < MAX_QUEEN_THREATS; i++) {
  queenThreats.push({ time: Infinity, dirX: 0, dirZ: 0, sub: 0 });
}

export function frostQueenThreatAt(i: number): FrostQueenThreat {
  return queenThreats[i]!;
}

function lineThreat(
  hx: number,
  hz: number,
  hr: number,
  ox: number,
  oz: number,
  yaw: number,
  length: number,
  halfWidth: number
): { inside: boolean; dirX: number; dirZ: number } {
  const dx = Math.sin(yaw);
  const dz = Math.cos(yaw);
  const ex = ox + dx * length;
  const ez = oz + dz * length;
  const seg = distToSegment(hx, hz, ox, oz, ex, ez);
  if (seg.dist > halfWidth + hr) return { inside: false, dirX: 0, dirZ: 0 };
  const nx = -dz;
  const nz = dx;
  const side = (hx - ox) * nx + (hz - oz) * nz >= 0 ? 1 : -1;
  return { inside: true, dirX: nx * side, dirZ: nz * side };
}

/** Fills the shared threat list with every Queen attack, sentinel wake lance and Long Winter that can hit the hero. */
export function collectFrostQueenThreats(game: Game, b: BossState, hero: HeroState): number {
  let n = 0;
  if (b.state === 'purified' || b.state === 'dead') return 0;
  const st = queenStateOf(b);
  const hx = hero.x;
  const hz = hero.z;
  const hr = hero.radius * 0.5;
  const pushThreat = (time: number, dirX: number, dirZ: number, sub: number): void => {
    if (n >= MAX_QUEEN_THREATS) return;
    const t = queenThreats[n]!;
    t.time = time;
    t.dirX = dirX;
    t.dirZ = dirZ;
    t.sub = sub;
    n++;
  };
  const Q = QUEEN_TUNING;
  if (b.state === 'telegraph' && st) {
    const left = Math.max(0, b.attackDur - b.attackT);
    if (b.attackKind === 'lances') {
      const L = Q.lances;
      for (let i = 0; i < L.count; i++) {
        const yaw = b.attackDir + (i - (L.count - 1) / 2) * L.spread;
        const hit = lineThreat(hx, hz, hr, st.ox, st.oz, yaw, L.length, L.width * 0.5);
        if (hit.inside) {
          pushThreat(left, hit.dirX, hit.dirZ, 1 + i);
          break;
        }
      }
    } else if (b.attackKind === 'snowflake') {
      const S = Q.snowflake;
      for (let i = 0; i < S.arms; i++) {
        const yaw = st.snowTurn + (i / S.arms) * Math.PI * 2;
        const hit = lineThreat(hx, hz, hr, st.ox, st.oz, yaw, S.length, S.width * 0.5);
        if (hit.inside) {
          pushThreat(left, hit.dirX, hit.dirZ, 10 + i);
          break;
        }
      }
    } else if (b.attackKind === 'spin') {
      const P = Q.spin;
      const dx = hx - st.ox;
      const dz = hz - st.oz;
      const d = Math.hypot(dx, dz);
      if (d <= P.radius + hr) {
        const l = d || 1;
        pushThreat(left, d > 1e-4 ? dx / l : Math.sin(b.attackDir), d > 1e-4 ? dz / l : Math.cos(b.attackDir), 20);
      }
    }
  }
  if (st) {
    const Wk = Q.wake;
    for (let i = 0; i < st.wakeCasts.length; i++) {
      const c = st.wakeCasts[i]!;
      if (!c.active) continue;
      for (let k = 0; k < Wk.directions; k++) {
        const yaw = c.dir + (k / Wk.directions) * Math.PI * 2;
        const hit = lineThreat(hx, hz, hr, c.x, c.z, yaw, Wk.length, Wk.width * 0.5);
        if (hit.inside) {
          pushThreat(Math.max(0, c.dur - c.t), hit.dirX, hit.dirZ, 30 + i);
          break;
        }
      }
    }
  }
  return n;
}

export function isFrostWild(e: EnemyState): boolean {
  return e.wild === 'glinthare' || e.wild === 'hushowl' || e.wild === 'mammoss';
}

const boundScratch = { x: 0, z: 0, time: 0 };

/** What the bot has to dodge from a frost wild familiar, following the hare's bounds and snowballs a hero has turned. */
export function frostWildThreat(game: Game, e: EnemyState, hero: HeroState, out: FrostThreatOut): boolean {
  if (e.wild === 'mammoss' && mammossBallView(e)?.turned) return false;
  if (e.wild === 'glinthare' && e.state === 'charge') {
    const reach = TUNING.enemies.glinthare.boundRadius + hero.radius * 0.5 + 0.1;
    for (let i = 0; i < 3; i++) {
      if (!glinthareBound(e, i, boundScratch)) continue;
      const dx = hero.x - boundScratch.x;
      const dz = hero.z - boundScratch.z;
      const d = Math.hypot(dx, dz);
      if (d > reach) continue;
      out.dirX = d > 1e-4 ? dx / d : Math.cos(e.attackDir);
      out.dirZ = d > 1e-4 ? dz / d : -Math.sin(e.attackDir);
      out.time = boundScratch.time;
      out.sub = 1 + i;
      return true;
    }
    return false;
  }
  return frostThreatForEnemy(game, e, hero, out);
}

let lockGame: Game | null = null;
const NO_PROPS: readonly AimProp[] = [];

function frostAimBias(e: Targetable): number {
  if (!lockGame) return 0;
  const rule = getFrostRule(lockGame) as { aimBias?: (g: Game, en: EnemyState) => number } | null;
  return rule?.aimBias ? rule.aimBias(lockGame, e as EnemyState) : 0;
}

let lockTargetId = -1;
let lockTargetState = '';
let lockX = 0;
let lockZ = 0;
let lockHasPos = false;

function predictAutoTarget(game: Game, hero: HeroState, moveX: number, moveZ: number): void {
  const rule = getFrostRule(game) as {
    aimProps?: (g: Game) => readonly AimProp[];
  } | null;
  const props = rule?.aimProps ? rule.aimProps(game) : NO_PROPS;
  const moving = Math.hypot(moveX, moveZ) > 1e-4;
  const preferredYaw = moving ? yawFromDir(moveX, moveZ) : hero.yaw;
  lockGame = game;
  const target = pickSoftLockTarget(
    game.enemies,
    {
      heroX: hero.x,
      heroZ: hero.z,
      preferredYaw,
      moving,
      range: attackUsefulRange(hero.id, nextAttackStep(hero)),
      currentId: hero.targetId,
      enemyBias: frostAimBias,
    },
    props
  );
  lockGame = null;
  const st = target ? (target as { state?: string }).state : undefined;
  if (target) {
    lockTargetId = target.id;
    lockX = target.x;
    lockZ = target.z;
    lockHasPos = true;
  } else {
    lockTargetId = -1;
    lockHasPos = false;
  }
  lockTargetState = target && st !== undefined ? st : target ? 'prop' : '';
}

/** True when auto-aim would send the next light attack into a frozen enemy (damaging or wavering it instead of launching). */
export function frostAutoTargetsFrozen(game: Game, hero: HeroState, moveX: number, moveZ: number): boolean {
  predictAutoTarget(game, hero, moveX, moveZ);
  if (lockTargetState !== 'frozen') return false;
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i]!;
    if (e.id !== lockTargetId) continue;
    return !e.wavering && e.graceT <= 0 && e.hp > 0;
  }
  return false;
}

function frozenWorthwhile(game: Game, e: EnemyState): boolean {
  if (e.isBoss || e.state !== 'frozen' || e.wavering || e.graceT > 0 || e.hp <= 0) return false;
  const boss = game.boss;
  if (boss && boss.state !== 'dead' && boss.state !== 'purified' && boss.state !== 'spawn' && boss.graceT <= 0) {
    if (dist(e.x, e.z, boss.x, boss.z) <= RULE_TUNING.block.maxDistance + 4) return true;
  }
  for (let i = 0; i < game.enemies.length; i++) {
    const o = game.enemies[i]!;
    if (o === e || o.isBoss) continue;
    if (o.state === 'dead' || o.state === 'purified' || o.state === 'spawn' || o.state === 'frozen') continue;
    if (o.wavering || o.graceT > 0 || o.hp <= 0) continue;
    if (dist(e.x, e.z, o.x, o.z) <= RULE_TUNING.block.maxDistance + 3) return true;
  }
  return false;
}

/** True when at least one frozen enemy is still worth launching into another enemy. */
export function frostHasWorthwhileFrozen(game: Game): boolean {
  for (let i = 0; i < game.enemies.length; i++) {
    if (frozenWorthwhile(game, game.enemies[i]!)) return true;
  }
  return false;
}

/** True when the next light hit would damage or waver a frozen block that still has someone to bowl over. */
export function frostWouldWaverFrozen(game: Game, hero: HeroState, moveX: number, moveZ: number): boolean {
  let any = false;
  for (let i = 0; i < game.enemies.length; i++) {
    if (frozenWorthwhile(game, game.enemies[i]!)) {
      any = true;
      break;
    }
  }
  if (!any) return false;
  predictAutoTarget(game, hero, moveX, moveZ);
  if (lockTargetState === 'frozen') {
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i]!;
      if (e.id === lockTargetId) return frozenWorthwhile(game, e);
    }
    return true;
  }
  const p = PLAYABLES[hero.id];
  if (!p.melee) return false;
  let attackYaw: number;
  if (lockHasPos) {
    attackYaw = yawFromDir(lockX - hero.x, lockZ - hero.z);
  } else if (Math.hypot(moveX, moveZ) > 1e-4) {
    attackYaw = yawFromDir(moveX, moveZ);
  } else {
    attackYaw = hero.yaw;
  }
  return swingHitsFrozen(game, hero, attackYaw);
}

function swingHitsFrozen(game: Game, hero: HeroState, attackYaw: number): boolean {
  const p = PLAYABLES[hero.id];
  if (!p.melee) return false;
  const c = p.combo[nextAttackStep(hero)]!;
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i]!;
    if (!frozenWorthwhile(game, e)) continue;
    const dx = e.x - hero.x;
    const dz = e.z - hero.z;
    const d = Math.hypot(dx, dz);
    if (d > c.range + e.radius * 0.6 + 0.1) continue;
    const ang = Math.abs(wrapAngle(yawFromDir(dx, dz) - attackYaw));
    if (ang <= c.arc || d <= e.radius + hero.radius + 0.3) return true;
  }
  return false;
}

/** True when a frozen enemy block sits close enough that an area ability could kill it before it slides. */
export function frostFrozenNear(game: Game, hero: HeroState, radius: number): boolean {
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i]!;
    if (e.isBoss || e.state !== 'frozen' || e.wavering || e.graceT > 0 || e.hp <= 0) continue;
    if (dist(hero.x, hero.z, e.x, e.z) <= radius) return true;
  }
  return false;
}

export function frostCurioAllowed(game: Game, kind: string): boolean {
  if (kind === 'woolTent') return game.heroes.some((h) => !h.down && h.hp < h.maxHp - 1);
  return kind === 'fishingHole' || kind === 'nest';
}

function resetPlan(): void {
  const p = frostPlan;
  p.active = false;
  p.kind = 'none';
  p.moveX = 0;
  p.moveZ = 0;
  p.attack = false;
  p.noSwap = false;
  p.aimX = 0;
  p.aimZ = 1;
  p.standX = 0;
  p.standZ = 0;
}

function isRanged(hero: HeroState): boolean {
  const p = PLAYABLES[hero.id];
  return !!(p.bolt || p.darts);
}

function heavyReach(hero: HeroState): number {
  const p = PLAYABLES[hero.id];
  if (p.bolt) return p.bolt.range;
  if (p.darts) return p.darts.range + 0.9;
  const c = p.combo[p.combo.length - 1]!;
  return c.range + c.lunge + 0.9;
}

function stepReach(hero: HeroState): number {
  const p = PLAYABLES[hero.id];
  if (p.bolt) return p.bolt.range;
  if (p.darts) return p.darts.range + 0.9;
  const c = p.combo[nextAttackStep(hero)]!;
  return c.range + c.lunge + 0.9;
}

function airborne(e: EnemyState): boolean {
  if (e.y <= RULE_TUNING.block.airborneY) return false;
  const s = e.state as string;
  return s !== 'stunned' && s !== 'waver' && s !== 'frozen' && s !== 'recovery';
}

function corridorTarget(e: EnemyState): boolean {
  if (e.state === 'dead' || e.state === 'purified' || e.state === 'spawn' || e.state === 'frozen') return false;
  if (e.graceT > 0 || e.wavering || e.hp <= 0) return false;
  if (airborne(e)) return false;
  return true;
}

function aimTarget(e: EnemyState, boss: QueenBoss | null): boolean {
  if (e.state === 'dead' || e.state === 'purified' || e.state === 'spawn' || e.state === 'frozen') return false;
  if (e.graceT > 0 || e.wavering || e.hp <= 0) return false;
  if (e === boss) return boss.state !== 'phase';
  if (airborne(e)) return false;
  return true;
}

function queenCrownReady(game: Game, boss: QueenBoss | null): boolean {
  if (!boss || (boss.wild as string) !== 'frostQueen') return false;
  if (boss.state === 'dead' || boss.state === 'purified' || boss.state === 'phase' || boss.state === 'spawn')
    return false;
  if (boss.graceT > 0 || boss.invulnT > 0.05) return false;
  const st = queenStateOf(boss);
  if (!st) return false;
  if (st.crown <= 0 || st.crownBreakT > 0.45) return false;
  return true;
}

/** Launch yaw of an enemy block after the rule bends it up to the allowed angle toward the best enemy in the scan cone. */
function bentEnemyYaw(game: Game, block: BlockView, dx: number, dz: number, maxDeg: number): number {
  const l = Math.hypot(dx, dz) || 1;
  const yaw = Math.atan2(dx / l, dz / l);
  const scan = RULE_TUNING.block.bendScanDegrees * DEG;
  const range = RULE_TUNING.block.maxDistance + 2;
  let bestScore = Infinity;
  let targetYaw = yaw;
  let found = false;
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i]!;
    if (e.id === block.enemyId || e === game.boss) continue;
    if (e.state === 'dead' || e.state === 'purified' || e.state === 'frozen' || e.state === 'spawn') continue;
    if (e.wavering || e.graceT > 0) continue;
    if (airborne(e)) continue;
    const ex = e.x - block.x;
    const ez = e.z - block.z;
    const d = Math.hypot(ex, ez);
    if (d < 1e-4 || d > range + e.radius) continue;
    const diff = wrapAngle(yawFromDir(ex, ez) - yaw);
    if (Math.abs(diff) > scan) continue;
    const score = Math.abs(diff) * 4 + d * 0.05;
    if (score < bestScore) {
      bestScore = score;
      targetYaw = yawFromDir(ex, ez);
      found = true;
    }
  }
  if (!found || maxDeg <= 0) return yaw;
  const lim = maxDeg * DEG;
  return yaw + clamp(wrapAngle(targetYaw - yaw), -lim, lim);
}

let corHits = 0;
let corQueen = false;

function evalCorridor(game: Game, block: BlockView, yaw: number, maxDist: number, crownReady: boolean): void {
  corHits = 0;
  corQueen = false;
  const dx = Math.sin(yaw);
  const dz = Math.cos(yaw);
  const bx = block.x;
  const bz = block.z;
  const br = block.radius;
  const boss = game.boss;
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i]!;
    if (e === boss) continue;
    if (e.id === block.enemyId) continue;
    if (!corridorTarget(e)) continue;
    const ex = e.x - bx;
    const ez = e.z - bz;
    const along = ex * dx + ez * dz;
    const lat = Math.abs(ex * dz - ez * dx);
    if (along < -0.15 || along > maxDist + br + e.radius) continue;
    if (lat > br + e.radius - 0.12) continue;
    corHits++;
  }
  if (crownReady && boss && boss.graceT <= 0) {
    const ex = boss.x - bx;
    const ez = boss.z - bz;
    const along = ex * dx + ez * dz;
    const lat = Math.abs(ex * dz - ez * dx);
    if (along >= -0.2 && along <= maxDist + br + boss.radius && lat <= br + boss.radius + 0.35) corQueen = true;
  }
}

function standOk(game: Game, hero: HeroState, x: number, z: number, blockId: number): boolean {
  if (!game.world.isWalkable(x, z)) return false;
  if (game.arenaLocked && !game.withinArena(x, z, hero.radius + 0.05)) return false;
  const rule = getFrostRule(game);
  const blocks = rule?.blocks;
  if (blocks) {
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i]!;
      if (b.id === blockId || b.state === 'slide') continue;
      if (dist(x, z, b.x, b.z) < b.radius + hero.radius + 0.12) return false;
    }
  }
  return true;
}

function blockById(game: Game, id: number): BlockView | null {
  const blocks = getFrostRule(game)?.blocks;
  if (!blocks) return null;
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i]!.id === id) return blocks[i]!;
  }
  return null;
}

function frozenInReach(game: Game, hero: HeroState, reach: number): boolean {
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i]!;
    if (e.isBoss || e.state !== 'frozen' || e.wavering || e.graceT > 0 || e.hp <= 0) continue;
    if (dist(hero.x, hero.z, e.x, e.z) <= reach + e.radius + 0.05) return true;
  }
  return false;
}

function railwayWalkable(game: Game, x: number, z: number, dirX: number, dirZ: number, length: number): boolean {
  for (let s = 0.8; s < length - 0.2; s += 0.7) {
    if (!game.world.isWalkable(x + dirX * s, z + dirZ * s)) return false;
  }
  return true;
}

/** Works the combo up on someone else while a frozen enemy waits out of reach. */
function planCharge(game: Game, hero: HeroState): void {
  const p = frostPlan;
  let ct: EnemyState | null = null;
  let cd = 13;
  const chargeDef = PLAYABLES[hero.id];
  const chargeStep = chargeDef.melee ? chargeDef.combo[nextAttackStep(hero)]! : null;
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i]!;
    if (e.state === 'dead' || e.state === 'purified' || e.state === 'spawn' || e.state === 'frozen') continue;
    if (e.wavering || e.graceT > 0 || e.hp <= 0) continue;
    const d = dist(hero.x, hero.z, e.x, e.z);
    if (d >= cd) continue;
    let unsafe = false;
    const yawTo = yawFromDir(e.x - hero.x, e.z - hero.z);
    for (let k = 0; k < game.enemies.length; k++) {
      const f = game.enemies[k]!;
      if (!frozenWorthwhile(game, f)) continue;
      const fx = f.x - hero.x;
      const fz = f.z - hero.z;
      const fd = Math.hypot(fx, fz);
      const fang = Math.abs(wrapAngle(yawFromDir(fx, fz) - yawTo));
      if (chargeStep && fd <= chargeStep.range + f.radius * 0.6 + 0.15) {
        if (fang <= chargeStep.arc || fd <= f.radius + hero.radius + 0.3) {
          unsafe = true;
          break;
        }
      }
      // A fragile frozen block in front and closer than the target would steal auto-aim from it.
      if (fd < d + 0.6 && fang < 0.85) {
        unsafe = true;
        break;
      }
    }
    if (unsafe) continue;
    cd = d;
    ct = e;
  }
  if (!ct) return;
  const cdx = ct.x - hero.x;
  const cdz = ct.z - hero.z;
  const cl = Math.hypot(cdx, cdz) || 1;
  p.active = true;
  p.kind = 'charge';
  p.moveX = cdx / cl;
  p.moveZ = cdz / cl;
  p.aimX = p.moveX;
  p.aimZ = p.moveZ;
  if (cl <= stepReach(hero) - 0.35) {
    predictAutoTarget(game, hero, p.moveX, p.moveZ);
    if (lockHasPos && lockTargetState !== 'frozen' && lockTargetState !== '') p.attack = true;
  }
}

/** Chooses what the bot does on Frostpeak this frame: snowman, Long Winter circles, block launches, sentinel launches. */
export function frostUpdatePlan(
  game: Game,
  hero: HeroState,
  bot: FrostBotMemory,
  autoAim: boolean,
  canAct: boolean,
  taming: boolean
): void {
  resetPlan();
  if (game.mode !== 'playing' || hero.down) return;
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i]!;
    if (e.state === 'frozen') {
      bot.frostWasFrozen.add(e.id);
    } else if (bot.frostWasFrozen.has(e.id)) {
      bot.frostWasFrozen.delete(e.id);
      bot.frostImmune.set(e.id, game.time + RULE_TUNING.freeze.immunityTime);
    }
  }
  if (bot.frostImmune.size > 240) {
    for (const [id, until] of bot.frostImmune) {
      if (until <= game.time) bot.frostImmune.delete(id);
    }
  }
  const rule = getFrostRule(game);
  const blocks = rule?.blocks;
  if (!blocks || !rule.snowman || !rule.wall) return;
  const p = frostPlan;

  if (rule.wall.state === 'whole' && game.islet === 0) {
    let sm: BlockView | null = null;
    for (let i = 0; i < blocks.length; i++) {
      if (blocks[i]!.kind === 'snowman') {
        sm = blocks[i]!;
        break;
      }
    }
    if (!sm || sm.state !== 'rest') return;
    const dx = sm.x - hero.x;
    const dz = sm.z - hero.z;
    const d = Math.hypot(dx, dz) || 1;
    const reach = stepReach(hero);
    const ranged = isRanged(hero);
    const stopD = ranged ? Math.min(4.6, reach - 1.5) : 1.7;
    p.active = true;
    p.kind = 'snowman';
    p.aimX = dx / d;
    p.aimZ = dz / d;
    if (d > stopD) {
      p.moveX = p.aimX;
      p.moveZ = p.aimZ;
      p.attack = d <= reach - 0.15;
    } else {
      p.attack = true;
    }
    return;
  }

  const boss = game.boss as QueenBoss | null;

  if (
    boss &&
    (boss.wild as string) === 'frostQueen' &&
    boss.state === 'storm' &&
    boss.winter &&
    boss.winter.phase > 0
  ) {
    const spots = boss.winter.spots;
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i]!;
      if (s.r <= 0) continue;
      const dd = dist(hero.x, hero.z, s.x, s.z);
      if (dd < bestD) {
        bestD = dd;
        best = i;
      }
    }
    if (best >= 0) {
      const s = spots[best]!;
      p.active = true;
      p.kind = 'winter';
      p.noSwap = true;
      p.standX = s.x;
      p.standZ = s.z;
      const ex = boss.x - hero.x;
      const ez = boss.z - hero.z;
      const el = Math.hypot(ex, ez) || 1;
      p.aimX = ex / el;
      p.aimZ = ez / el;
      if (bestD > s.r - 0.5) {
        const dx = s.x - hero.x;
        const dz = s.z - hero.z;
        const l = Math.hypot(dx, dz) || 1;
        p.moveX = dx / l;
        p.moveZ = dz / l;
        p.attack = false;
      } else {
        p.attack = true;
      }
      return;
    }
  }

  if (hero.hp < hero.maxHp * 0.92) {
    for (let i = 0; i < game.pools.length; i++) {
      const pool = game.pools[i]!;
      if (pool.healPerSec <= 0 || pool.dur <= 0 || pool.t >= pool.dur - 0.2) continue;
      const d = dist(hero.x, hero.z, pool.x, pool.z);
      if (d > pool.r + 4.5) continue;
      p.active = true;
      p.kind = 'heal';
      const ex = (boss ? boss.x : pool.x) - hero.x;
      const ez = (boss ? boss.z : pool.z) - hero.z;
      const el = Math.hypot(ex, ez) || 1;
      p.aimX = ex / el;
      p.aimZ = ez / el;
      if (d > pool.r - 0.35) {
        const dx = pool.x - hero.x;
        const dz = pool.z - hero.z;
        const l = Math.hypot(dx, dz) || 1;
        p.moveX = dx / l;
        p.moveZ = dz / l;
        p.attack = false;
      } else {
        p.attack = true;
      }
      return;
    }
  }

  if (!canAct || taming) return;
  const heavy = nextHitHeavy(game);
  if (!heavy && !frostHasWorthwhileFrozen(game)) return;

  const reach = heavy ? heavyReach(hero) : stepReach(hero);
  const ranged = isRanged(hero);
  const heroSpeed = hero.speed;
  const maxDist =
    RULE_TUNING.block.maxDistance * (game.boons.has('curlingStone') ? RULE_TUNING.boon.curlingDistanceMul : 1);
  const crownReady = queenCrownReady(game, boss);
  const man = game.frame ? game.frame.facingCone > 0 : false;
  const bendDeg = man ? RULE_TUNING.block.bendDegreesManual : RULE_TUNING.block.bendDegrees;
  // Stand just behind the block so homing shots pick it over the enemies beyond.
  const minSd = ranged ? 1.25 : 1.3;
  const maxSd = Math.min(reach - 0.6, ranged ? 2.3 : 2.35);
  const fallbackSd = ranged ? 1.9 : clamp(reach - 1.0, 1.6, 2.1);

  let bestType = 0;
  let bestScore = -Infinity;
  let bStandX = 0;
  let bStandZ = 0;
  let bAimX = 0;
  let bAimZ = 0;
  let bBlockId = 0;
  let bDirX = 0;
  let bDirZ = 0;

  for (let bi = 0; bi < blocks.length; bi++) {
    const b = blocks[bi]!;
    if (b.kind !== 'enemy' || b.state !== 'rest') continue;
    if (b.t < RULE_TUNING.block.ageToLaunch - 0.12) continue;
    if (b.left <= 0.02) continue;
    let inside: EnemyState | null = null;
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i]!;
      if (e.id === b.enemyId) {
        inside = e;
        break;
      }
    }
    let dur: number = game.boons.has('deepFreeze') ? RULE_TUNING.boon.deepFreezeTime : RULE_TUNING.freeze.enemyTime;
    if (inside && inside.elite && !game.boons.has('deepFreeze')) dur = RULE_TUNING.freeze.eliteTime;
    const rem = b.left * dur;
    if (rem < 0.45) continue;
    for (let ti = 0; ti < game.enemies.length; ti++) {
      const t = game.enemies[ti]!;
      if (t === inside) continue;
      if (!aimTarget(t, boss)) continue;
      const tdx = t.x - b.x;
      const tdz = t.z - b.z;
      const tl = Math.hypot(tdx, tdz);
      if (tl < 0.7) continue;
      const dirX = tdx / tl;
      const dirZ = tdz / tl;
      const yaw = bentEnemyYaw(game, b, dirX, dirZ, bendDeg);
      evalCorridor(game, b, yaw, maxDist, crownReady);
      const hits = corHits;
      const q = corQueen;
      if (hits < 1 && !q) continue;
      let sProj = (b.x - hero.x) * dirX + (b.z - hero.z) * dirZ;
      if (sProj < 0.25) sProj = fallbackSd;
      sProj = clamp(sProj, minSd, maxSd);
      const sx = b.x - dirX * sProj;
      const sz = b.z - dirZ * sProj;
      if (!standOk(game, hero, sx, sz, b.id)) continue;
      if (!railwayWalkable(game, sx, sz, dirX, dirZ, Math.min(maxDist, tl))) continue;
      const travel = Math.max(0, dist(hero.x, hero.z, sx, sz) - 0.2);
      const arrive = travel / heroSpeed + 0.22;
      if (rem < arrive + 0.42) continue;
      if (b.t + arrive < RULE_TUNING.block.ageToLaunch - 0.06) continue;
      const score =
        hits * 12 + (hits >= RULE_TUNING.block.sweepCount ? 10 : 0) + (q ? 30 : 0) - travel * 0.55 + rem * 0.4;
      if (score > bestScore) {
        bestScore = score;
        bestType = 1;
        bStandX = sx;
        bStandZ = sz;
        bAimX = b.x;
        bAimZ = b.z;
        bBlockId = b.id;
        bDirX = dirX;
        bDirZ = dirZ;
      }
    }
  }

  if (heavy && boss && crownReady) {
    const S = RULE_TUNING.sentinel;
    const qx = boss.x;
    const qz = boss.z;
    for (let bi = 0; bi < blocks.length; bi++) {
      const b = blocks[bi]!;
      if (b.kind !== 'sentinel' || b.state !== 'rest') continue;
      const wakeLeft = b.left * S.wakeTime;
      if (wakeLeft < 0.7) continue;
      const sx = b.x - qx;
      const sz = b.z - qz;
      const sdq = Math.hypot(sx, sz);
      if (sdq > S.autoDetectRange - 0.3 || sdq < 2.6) continue;
      const ux = sx / sdq;
      const uz = sz / sdq;
      const minS = b.radius + hero.radius + 0.3;
      const maxS = Math.min(ranged ? reach - 0.7 : reach - 0.6, ranged ? 4.2 : 2.4, sdq - 0.8);
      if (maxS < minS + 0.1) continue;
      let sProj = (hero.x - b.x) * ux + (hero.z - b.z) * uz;
      if (sProj < minS) sProj = clamp(minS + 0.25, minS, maxS);
      sProj = clamp(sProj, minS, maxS);
      const stx = b.x + ux * sProj;
      const stz = b.z + uz * sProj;
      if (!standOk(game, hero, stx, stz, b.id)) continue;
      if (!railwayWalkable(game, b.x, b.z, -ux, -uz, sdq)) continue;
      const travel = Math.max(0, dist(hero.x, hero.z, stx, stz) - 0.15);
      const arrive = travel / heroSpeed + 0.22;
      if (wakeLeft < arrive + 0.45) continue;
      const score = 96 - travel * 1.3 - Math.max(0, 1.5 - wakeLeft) * 6;
      if (score > bestScore) {
        bestScore = score;
        bestType = 2;
        bStandX = stx;
        bStandZ = stz;
        bAimX = b.x;
        bAimZ = b.z;
        bBlockId = b.id;
        bDirX = -ux;
        bDirZ = -uz;
      }
    }
  }

  if (bestType === 0) {
    for (let bi = 0; bi < blocks.length; bi++) {
      const b = blocks[bi]!;
      if (b.kind !== 'enemy' || b.state !== 'rest') continue;
      if (b.t < RULE_TUNING.block.ageToLaunch - 0.12) continue;
      if (b.left <= 0.02) continue;
      let inside: EnemyState | null = null;
      for (let i = 0; i < game.enemies.length; i++) {
        const e = game.enemies[i]!;
        if (e.id === b.enemyId) {
          inside = e;
          break;
        }
      }
      let dur: number = game.boons.has('deepFreeze') ? RULE_TUNING.boon.deepFreezeTime : RULE_TUNING.freeze.enemyTime;
      if (inside && inside.elite && !game.boons.has('deepFreeze')) dur = RULE_TUNING.freeze.eliteTime;
      const rem = b.left * dur;
      if (rem < 0.45) continue;
      let t: EnemyState | null = null;
      let td = 14;
      for (let i = 0; i < game.enemies.length; i++) {
        const e = game.enemies[i]!;
        if (e === inside || e.isBoss) continue;
        if (e.state === 'dead' || e.state === 'purified' || e.state === 'spawn' || e.state === 'frozen') continue;
        if (e.graceT > 0 || e.hp <= 0) continue;
        const d = dist(hero.x, hero.z, e.x, e.z);
        if (d < td) {
          td = d;
          t = e;
        }
      }
      let dirX: number;
      let dirZ: number;
      if (t && dist(b.x, b.z, t.x, t.z) > 0.7) {
        const dx = t.x - b.x;
        const dz = t.z - b.z;
        const l = Math.hypot(dx, dz) || 1;
        dirX = dx / l;
        dirZ = dz / l;
      } else {
        const dx = game.arenaCenterX - b.x;
        const dz = game.arenaCenterZ - b.z;
        const l = Math.hypot(dx, dz) || 1;
        dirX = dx / l;
        dirZ = dz / l;
      }
      let sProj = (b.x - hero.x) * dirX + (b.z - hero.z) * dirZ;
      if (sProj < 0.25) sProj = fallbackSd;
      sProj = clamp(sProj, minSd, maxSd);
      const sx = b.x - dirX * sProj;
      const sz = b.z - dirZ * sProj;
      if (!standOk(game, hero, sx, sz, b.id)) continue;
      const travel = Math.max(0, dist(hero.x, hero.z, sx, sz) - 0.2);
      const arrive = travel / heroSpeed + 0.22;
      if (rem < arrive + 0.42) continue;
      if (b.t + arrive < RULE_TUNING.block.ageToLaunch - 0.06) continue;
      const score = 2 - travel * 0.4 + rem * 0.2;
      if (score > bestScore) {
        bestScore = score;
        bestType = 1;
        bStandX = sx;
        bStandZ = sz;
        bAimX = b.x;
        bAimZ = b.z;
        bBlockId = b.id;
        bDirX = dirX;
        bDirZ = dirZ;
      }
    }
  }

  if (bestType === 0 && !heavy) {
    planCharge(game, hero);
    return;
  }
  if (bestType === 0) {
    let markT: EnemyState | null = null;
    let markD = 13;
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i]!;
      if (e.isBoss || (e.frost ?? 0) < RULE_TUNING.freeze.marks - 1) continue;
      if (e.state === 'dead' || e.state === 'purified' || e.state === 'spawn' || e.state === 'frozen') continue;
      if (e.wavering || e.graceT > 0 || e.hp <= 0) continue;
      const d = dist(hero.x, hero.z, e.x, e.z);
      if (d < markD) {
        markD = d;
        markT = e;
      }
    }
    if (!markT) return;
    const mdx = markT.x - hero.x;
    const mdz = markT.z - hero.z;
    const ml = Math.hypot(mdx, mdz) || 1;
    p.active = true;
    p.kind = 'mark';
    p.aimX = mdx / ml;
    p.aimZ = mdz / ml;
    const stopD = ranged ? Math.min(reach - 1.0, 5.0) : Math.min(reach - 0.8, 2.1);
    p.moveX = mdx / ml;
    p.moveZ = mdz / ml;
    if (ml <= stopD) {
      predictAutoTarget(game, hero, p.moveX, p.moveZ);
      p.attack = !autoAim || (lockTargetId === markT.id && lockTargetState !== 'frozen');
    }
    return;
  }
  p.active = true;
  p.noSwap = true;
  p.standX = bStandX;
  p.standZ = bStandZ;
  const aimDx = bAimX - hero.x;
  const aimDz = bAimZ - hero.z;
  const aimL = Math.hypot(aimDx, aimDz) || 1;
  p.aimX = aimDx / aimL;
  p.aimZ = aimDz / aimL;

  if (bestType === 2) {
    p.kind = 'sentinel';
    const b = blockById(game, bBlockId);
    if (!b || b.kind !== 'sentinel' || b.state !== 'rest' || !boss) return;
    const ds = Math.hypot(hero.x - bStandX, hero.z - bStandZ);
    const S = RULE_TUNING.sentinel;
    const sbx = b.x - hero.x;
    const sbz = b.z - hero.z;
    const sdh = Math.hypot(sbx, sbz);
    const qxh = boss.x - hero.x;
    const qzh = boss.z - hero.z;
    const qdh = Math.hypot(qxh, qzh);
    const ang = Math.abs(wrapAngle(yawFromDir(qxh, qzh) - yawFromDir(sbx, sbz)));
    const sdq = dist(b.x, b.z, boss.x, boss.z);
    const geoOk =
      qdh > sdh + 0.05 &&
      ang <= (S.autoDetectDegrees - 0.6) * DEG &&
      sdq <= S.autoDetectRange - 0.05 &&
      sdh <= stepReach(hero) + b.radius - 0.1;
    if (ds <= 0.45 && geoOk && b.t >= 0.22 && !frozenInReach(game, hero, stepReach(hero))) {
      p.attack = true;
      p.moveX = 0;
      p.moveZ = 0;
      p.standX = hero.x;
      p.standZ = hero.z;
    } else if (ds > 0.05) {
      p.moveX = (bStandX - hero.x) / ds;
      p.moveZ = (bStandZ - hero.z) / ds;
      p.attack = false;
    }
    return;
  }

  p.kind = 'launch';
  const b = blockById(game, bBlockId);
  if (!b || b.kind !== 'enemy' || b.state !== 'rest') return;
  let sAlong = (bAimX - hero.x) * bDirX + (bAimZ - hero.z) * bDirZ;
  if (sAlong < 0.25) sAlong = fallbackSd;
  sAlong = clamp(sAlong, minSd, maxSd);
  const tx = bAimX - bDirX * sAlong;
  const tz = bAimZ - bDirZ * sAlong;
  p.standX = tx;
  p.standZ = tz;
  const sdx = tx - hero.x;
  const sdz = tz - hero.z;
  const sd = Math.hypot(sdx, sdz);
  const aimingX = bAimX - hero.x;
  const aimingZ = bAimZ - hero.z;
  const aimLen = Math.hypot(aimingX, aimingZ) || 1;
  p.aimX = aimingX / aimLen;
  p.aimZ = aimingZ / aimLen;
  if (sd > 0.6) {
    p.moveX = sdx / sd;
    p.moveZ = sdz / sd;
    p.attack = false;
    p.aimX = sdx / sd;
    p.aimZ = sdz / sd;
    return;
  }
  evalCorridor(game, b, bentEnemyYaw(game, b, aimingX, aimingZ, bendDeg), maxDist, crownReady);
  const aligned = corHits >= 1 || corQueen || sd < 0.13;
  const oldEnough = b.t >= RULE_TUNING.block.ageToLaunch - 0.1 && b.left > 0.09;
  if (aligned && oldEnough && sd <= 0.42) {
    p.attack = true;
    p.moveX = 0;
    p.moveZ = 0;
  } else if (sd > 0.06) {
    p.moveX = sdx / sd;
    p.moveZ = sdz / sd;
    p.attack = false;
  }
}
