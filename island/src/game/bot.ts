import { nextAttackStep } from './attack-chain.ts';
import type { Game } from './sim.ts';
import type { EnemyState, HeroState, InputFrame } from './entities.ts';
import { PLAYABLES, TUNING } from './tuning.ts';
import { ABILITY_DEFS } from './abilities.ts';
import { angleDiff, dist, mulberry32, randRange, yawFromDir } from './util.ts';
import { caveCrystalTarget, caveThreatForEnemy } from './caves/bot-caves.ts';
import type { CaveThreatOut, CrystalTargetOut } from './caves/bot-caves.ts';
import { isCaveEnemy } from './caves/enemies.ts';
import { emberThreatForEnemy } from './ember/bot-kits.ts';
import type { EmberThreatOut } from './ember/bot-kits.ts';
import type { FrostThreatOut } from './frost/bot-kits.ts';
import {
  collectFrostQueenThreats,
  frostCurioAllowed,
  frostFrozenNear,
  frostHasWorthwhileFrozen,
  frostPlan,
  frostQueenThreatAt,
  frostUpdatePlan,
  frostWildThreat,
  frostWouldWaverFrozen,
  isFrostWild,
} from './frost/bot-frost.ts';
import {
  forestBriarThreat,
  forestCurioAllowed,
  forestPlan,
  forestSteer,
  forestSteeredX,
  forestSteeredZ,
  forestUpdatePlan,
  forestWalksOut,
  forestWildThreat,
  isForestWild,
  moonthiefThreat,
} from './forest/bot-forest.ts';
import type { ForestThreatOut } from './forest/bot-forest.ts';
import type { MoonthiefBoss } from './forest/moonthief.ts';
import {
  archiveCurioAllowed,
  archivePlan,
  archiveSteer,
  archiveSteeredX,
  archiveSteeredZ,
  archiveUpdatePlan,
  archiveWalksOut,
  archiveWildThreat,
  collectReaderThreats,
  isArchiveWild,
  readerThreatAt,
} from './archive/bot-archive.ts';
import type { ReaderBoss } from './archive/reader.ts';
import { lanternSteer, lanternX, lanternZ } from './second/bot-dark.ts';
import { tideSteer, tideX, tideZ } from './second/bot-tide.ts';
import { penSteer, penSwap, penThreat, penX, penZ } from './second/bot-pen.ts';
import { huntThreat, looksForMoon } from './second/bot-hunt.ts';
import { blizzardSteer, blizzardX, blizzardZ, shakeOffIce } from './second/bot-blizzard.ts';
import { blightSteer, blightSteeredX, blightSteeredZ } from './second/bot-blight.ts';
import { nextHitHeavy } from './frost/blocks.ts';
import {
  emberBlocksRegularAbility,
  emberCurioAllowed,
  emberHoldForDrink,
  emberMonoElement,
  emberNearPool,
  emberTeamHasWater,
  emberPlan,
  emberPrepareCast,
  emberSafeDodge,
  emberSafeDodgeX,
  emberSafeDodgeZ,
  emberSteerMovement,
  emberSteeredMoveX,
  emberSteeredMoveZ,
  emberTitanThreat,
  emberUpdatePlan,
} from './ember/bot-ember.ts';

const caveThreatScratch: CaveThreatOut = { time: Infinity, dirX: 0, dirZ: 1, sub: 0 };
const emberThreatScratch: EmberThreatOut = { time: Infinity, dirX: 0, dirZ: 1, sub: 0 };
const frostThreatScratch: FrostThreatOut = { time: Infinity, dirX: 0, dirZ: 1, sub: 0 };
const forestThreatScratch: ForestThreatOut = { time: Infinity, dirX: 0, dirZ: 1, sub: 0 };
const crystalScratch: CrystalTargetOut = { x: 0, z: 0 };

const CURIO_USE_RANGE = 2.0;
const CURIO_POOL_MIN_HP = 60;

interface CurioState {
  kind: 'pool' | 'nest' | null;
  x: number;
  z: number;
  islet: number;
  used: boolean;
}

interface Threat {
  time: number;
  dirX: number;
  dirZ: number;
  key: string;
}

export interface BotState {
  autoAim: boolean;
  rng: () => number;
  dodgeSkill: number;
  dodgeChance: number;
  dodgeLead: number;
  reactionTime: number;
  aimError: number;
  aimErrorT: number;
  swapHoldT: number;
  decisions: Map<string, 'dodge' | 'ignore' | 'done'>;
  threatSeen: Map<string, number>;
  strafeDir: number;
  strafeT: number;
  stuckT: number;
  lastX: number;
  lastZ: number;
  moveBlockT: number;
  blockDir: number;
  tempThreat: Threat;
  wantsBoon: string[];
  orbitT: number;
  emberSeen: Map<number, number>;
  frostSeen: Map<number, number>;
  frostImmune: Map<number, number>;
  frostWasFrozen: Set<number>;
}

export function createBot(seed: number, autoAim = false): BotState {
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const dodgeSkill = rng();
  const cfg = TUNING.bot;
  const deg = Math.PI / 180;
  return {
    autoAim,
    rng,
    dodgeSkill,
    dodgeChance: cfg.dodgeChance,
    dodgeLead: cfg.dodgeLead,
    reactionTime: cfg.reactionBase + (rng() * 2 - 1) * cfg.reactionVar,
    aimError: (rng() * 2 - 1) * cfg.aimErrorDeg * deg,
    aimErrorT: randRange(rng, cfg.aimErrorRefresh[0], cfg.aimErrorRefresh[1]),
    swapHoldT: 0,
    decisions: new Map(),
    threatSeen: new Map(),
    strafeDir: rng() < 0.5 ? -1 : 1,
    strafeT: 0,
    stuckT: 0,
    lastX: 0,
    lastZ: 0,
    moveBlockT: 0,
    blockDir: 0,
    tempThreat: { time: Infinity, dirX: 0, dirZ: 1, key: '' },
    wantsBoon: [],
    orbitT: 0,
    emberSeen: new Map(),
    frostSeen: new Map(),
    frostImmune: new Map(),
    frostWasFrozen: new Set(),
  };
}

function canDodge(hero: HeroState): boolean {
  if (hero.dodgeCharges <= 0 || hero.dodgeActive) return false;
  // a dodge cuts through any attack phase, the same rule the player gets
  if (hero.leapDur > 0 || hero.dashT > 0 || hero.castKind !== null) return false;
  return true;
}

function addThreat(bot: BotState, time: number, dx: number, dz: number, key: string): void {
  const t = bot.tempThreat;
  if (time < t.time) {
    t.time = time;
    t.dirX = dx;
    t.dirZ = dz;
    t.key = key;
  }
}

function perpAway(px: number, pz: number, heroX: number, heroZ: number): { x: number; z: number } {
  // perpendicular to direction (px,pz), on the side the hero is already on
  const nx = -pz;
  const nz = px;
  const side = heroX * nx + heroZ * nz >= 0 ? 1 : -1;
  return { x: nx * side, z: nz * side };
}

function norm(x: number, z: number): { x: number; z: number } {
  const l = Math.hypot(x, z) || 1;
  return { x: x / l, z: z / l };
}

function evaluateThreats(game: Game, hero: HeroState, bot: BotState): void {
  const t = bot.tempThreat;
  t.time = Infinity;
  t.key = '';
  t.dirX = 0;
  t.dirZ = 1;

  for (const e of game.enemies) {
    if (e.state === 'dead' || e.state === 'purified') continue;
    const keyBase = `${e.id}:${e.attackSeq}`;
    if (e.isBoss && e.wild === 'emberTitan') {
      if (emberTitanThreat(game, e as import('./entities.ts').BossState, hero, emberThreatScratch)) {
        const key = emberThreatScratch.sub ? `${keyBase}:${emberThreatScratch.sub}` : keyBase;
        addThreat(bot, emberThreatScratch.time, emberThreatScratch.dirX, emberThreatScratch.dirZ, key);
      }
      continue;
    }
    if (e.isBoss && e.wild === 'frostQueen') {
      const n = collectFrostQueenThreats(game, e as import('./entities.ts').BossState, hero);
      for (let i = 0; i < n; i++) {
        const fq = frostQueenThreatAt(i);
        addThreat(bot, fq.time, fq.dirX, fq.dirZ, `${keyBase}:q${fq.sub}`);
      }
      continue;
    }
    if (e.wild === 'moonthief' || isForestWild(e)) {
      const hit =
        e.wild === 'moonthief'
          ? moonthiefThreat(e as MoonthiefBoss, hero, forestThreatScratch)
          : forestWildThreat(e, hero, forestThreatScratch);
      const f = forestThreatScratch;
      if (hit) addThreat(bot, f.time, f.dirX, f.dirZ, f.sub ? `${keyBase}:${f.sub}` : keyBase);
      continue;
    }
    if (e.wild === 'reader') {
      const n = collectReaderThreats(e as ReaderBoss, hero);
      for (let i = 0; i < n; i++) {
        const r = readerThreatAt(i);
        addThreat(bot, r.time, r.dirX, r.dirZ, `${keyBase}:${r.sub}`);
      }
      continue;
    }
    if (isArchiveWild(e)) {
      const a = forestThreatScratch;
      if (archiveWildThreat(e, hero, a)) addThreat(bot, a.time, a.dirX, a.dirZ, `${keyBase}:${a.sub}`);
      continue;
    }
    if (isCaveEnemy(e)) {
      if (caveThreatForEnemy(game, e, hero, caveThreatScratch)) {
        const key = caveThreatScratch.sub ? `${keyBase}:${caveThreatScratch.sub}` : keyBase;
        addThreat(bot, caveThreatScratch.time, caveThreatScratch.dirX, caveThreatScratch.dirZ, key);
      }
      continue;
    }
    if (emberThreatForEnemy(game, e, hero, emberThreatScratch)) {
      const key = emberThreatScratch.sub ? `${keyBase}:${emberThreatScratch.sub}` : keyBase;
      addThreat(bot, emberThreatScratch.time, emberThreatScratch.dirX, emberThreatScratch.dirZ, key);
      continue;
    }
    if (isFrostWild(e)) {
      if (!frostWildThreat(game, e, hero, frostThreatScratch)) continue;
      const key = frostThreatScratch.sub ? `${keyBase}:${frostThreatScratch.sub}` : keyBase;
      addThreat(bot, frostThreatScratch.time, frostThreatScratch.dirX, frostThreatScratch.dirZ, key);
      continue;
    }
    if (e.state === 'telegraph') {
      const left = Math.max(0, e.attackDur - e.attackT);
      if (e.wild === 'fernhop' && e.attackKind === 'pounce') {
        const dx = hero.x - e.attackX;
        const dz = hero.z - e.attackZ;
        if (Math.hypot(dx, dz) <= TUNING.enemies.fernhop.pounceRadius + 0.15) {
          const away = norm(dx || hero.x - e.x, dz || hero.z - e.z);
          addThreat(bot, left, away.x, away.z, keyBase);
        }
      } else if (e.wild === 'zephyrPip' && e.attackKind === 'darts') {
        const dirX = Math.sin(e.attackDir);
        const dirZ = Math.cos(e.attackDir);
        const rx = hero.x - e.x;
        const rz = hero.z - e.z;
        const along = rx * dirX + rz * dirZ;
        const lateral = Math.abs(rx * dirZ - rz * dirX);
        if (along > -0.3 && along < 9.5 + 1 && lateral <= along * 0.3 + 0.75) {
          const p = perpAway(dirX, dirZ, rx, rz);
          const travel = Math.max(0, along) / TUNING.enemies.zephyrPip.dartSpeed;
          addThreat(bot, left + travel, p.x, p.z, keyBase);
        }
      } else if (e.wild === 'honeyguard' && e.attackKind === 'slam') {
        const dx = hero.x - e.x;
        const dz = hero.z - e.z;
        const d = Math.hypot(dx, dz);
        const ang = Math.abs(angleDiff(yawFromDir(dx, dz), e.attackDir));
        if (d <= TUNING.enemies.honeyguard.slamRange + 0.2 && ang <= TUNING.enemies.honeyguard.slamAngle / 2 + 0.08) {
          const away = norm(dx, dz);
          addThreat(bot, left, away.x, away.z, keyBase);
        }
      } else if (e.wild === 'honeyguard' && e.attackKind === 'charge') {
        const dirX = Math.sin(e.attackDir);
        const dirZ = Math.cos(e.attackDir);
        const rx = hero.x - e.x;
        const rz = hero.z - e.z;
        const along = rx * dirX + rz * dirZ;
        const lateral = Math.abs(rx * dirZ - rz * dirX);
        if (
          along > -0.3 &&
          along < TUNING.enemies.honeyguard.chargeRange + 1 &&
          lateral <= TUNING.enemies.honeyguard.chargeWidth / 2 + 0.55
        ) {
          const p = perpAway(dirX, dirZ, rx, rz);
          addThreat(bot, left, p.x, p.z, keyBase);
        }
      } else if (e.isBoss) {
        const b = e as import('./entities.ts').BossState;
        if (e.attackKind === 'charge') {
          const dirX = Math.sin(e.attackDir);
          const dirZ = Math.cos(e.attackDir);
          const rx = hero.x - b.x;
          const rz = hero.z - b.z;
          const along = rx * dirX + rz * dirZ;
          const lateral = Math.abs(rx * dirZ - rz * dirX);
          if (along > -0.5 && along < b.chargeMax + 1 && lateral <= TUNING.boss.chargeWidth / 2 + 0.55) {
            const p = perpAway(dirX, dirZ, rx, rz);
            addThreat(bot, left, p.x, p.z, keyBase);
          }
        } else if (e.attackKind === 'stomp') {
          const dx = hero.x - b.x;
          const dz = hero.z - b.z;
          if (Math.hypot(dx, dz) <= TUNING.boss.stompRadius + 0.2) {
            const away = norm(dx, dz);
            addThreat(bot, left, away.x, away.z, keyBase);
          }
        } else if (e.attackKind === 'roots' || e.attackKind === 'seeds') {
          for (const r of b.roots) {
            const dx = hero.x - r.x;
            const dz = hero.z - r.z;
            if (Math.hypot(dx, dz) <= r.radius + 0.15) {
              const away = norm(dx, dz);
              addThreat(bot, left, away.x, away.z, keyBase);
              break;
            }
          }
        } else if (e.attackKind === 'storm') {
          // storm windup: move away from the boss centre
          const dx = hero.x - b.x;
          const dz = hero.z - b.z;
          if (Math.hypot(dx, dz) <= 4.0) {
            const away = norm(dx, dz);
            addThreat(bot, left, away.x, away.z, keyBase);
          }
        }
      }
    } else if (e.state === 'phase' && e.isBoss) {
      const b = e as import('./entities.ts').BossState;
      if (!b.phaseShockDone) {
        const dx = hero.x - b.x;
        const dz = hero.z - b.z;
        if (Math.hypot(dx, dz) <= TUNING.boss.transitionShockRadius + 0.2) {
          const left = Math.max(0, b.attackDur - b.attackT);
          const away = norm(dx, dz);
          addThreat(bot, left, away.x, away.z, keyBase);
        }
      }
    } else if (e.state === 'charge') {
      const dirX = Math.sin(e.attackDir);
      const dirZ = Math.cos(e.attackDir);
      const rx = hero.x - e.x;
      const rz = hero.z - e.z;
      const along = rx * dirX + rz * dirZ;
      const lateral = Math.abs(rx * dirZ - rz * dirX);
      const width = e.isBoss ? TUNING.boss.chargeWidth : TUNING.enemies.honeyguard.chargeWidth;
      const speed = e.isBoss ? TUNING.boss.chargeSpeed : TUNING.enemies.honeyguard.chargeSpeed;
      if (along > -0.6 && along < 12 && lateral <= width / 2 + 0.55) {
        const p = perpAway(dirX, dirZ, rx, rz);
        const time = Math.max(0, along / speed);
        addThreat(bot, time + 0.01, p.x, p.z, keyBase);
      }
    }
  }
  if (game.stageDef.id === 'forest' && forestBriarThreat(game, hero, forestThreatScratch)) {
    const f = forestThreatScratch;
    addThreat(bot, f.time, f.dirX, f.dirZ, `briar:${f.sub}`);
  }
  if (game.stageDef.second && huntThreat(game, hero, forestThreatScratch)) {
    const f = forestThreatScratch;
    addThreat(bot, f.time, f.dirX, f.dirZ, `hunter:${f.sub}`);
  }
  if (game.stageDef.second && penThreat(game, hero, forestThreatScratch)) {
    const a = forestThreatScratch;
    addThreat(bot, a.time, a.dirX, a.dirZ, `pen:${a.sub}`);
  }
  // incoming enemy projectiles
  for (const p of game.projectiles) {
    if (p.owner !== 'enemy' || p.dead) continue;
    const rx = hero.x - p.x;
    const rz = hero.z - p.z;
    const v2 = p.vx * p.vx + p.vz * p.vz;
    if (v2 < 0.01) continue;
    const tClose = -(rx * p.vx + rz * p.vz) / v2;
    if (tClose < -0.05 || tClose > 0.4) continue;
    const cx = rx + p.vx * tClose;
    const cz = rz + p.vz * tClose;
    const cd = Math.hypot(cx, cz);
    if (cd <= p.radius + hero.radius + 0.45) {
      let dx = cx;
      let dz = cz;
      if (cd < 0.05) {
        dx = p.vz;
        dz = -p.vx;
      }
      const n = norm(dx, dz);
      addThreat(bot, Math.max(0, tClose), n.x, n.z, `proj:${p.id}`);
    }
  }
}

export function botThink(game: Game, bot: BotState, frame: InputFrame, dt = 1 / 60): void {
  frame.autoAim = bot.autoAim;
  frame.moveX = 0;
  frame.moveZ = 0;
  frame.attackHeld = false;
  frame.attackPressed = false;
  frame.hold = 'chain';
  frame.dodgePressed = false;
  frame.qPressed = false;
  frame.ePressed = false;
  frame.swapPressed = false;
  frame.pickHero = -1;
  frame.tameHeld = false;
  frame.pausePressed = false;
  if (game.mode !== 'playing') return;
  const hero = game.activeHero();
  if (hero.down) return;
  const ember = game.stageDef.id === 'ember';
  const frost = game.stageDef.id === 'frost';
  const forest = game.stageDef.id === 'forest';
  const archive = game.stageDef.id === 'archive';
  bot.swapHoldT = Math.max(0, bot.swapHoldT - dt);
  bot.aimErrorT -= dt;
  if (bot.aimErrorT <= 0) {
    const deg = Math.PI / 180;
    bot.aimError = (bot.rng() * 2 - 1) * TUNING.bot.aimErrorDeg * deg;
    bot.aimErrorT = randRange(bot.rng, TUNING.bot.aimErrorRefresh[0], TUNING.bot.aimErrorRefresh[1]);
  }

  // target selection
  let combatTarget: EnemyState | null = null;
  let bestD = Infinity;
  let nearestEnemyD = Infinity;
  for (const e of game.enemies) {
    if (e.state === 'dead' || e.state === 'purified') continue;
    const d = dist(e.x, e.z, hero.x, hero.z);
    if (d < nearestEnemyD) nearestEnemyD = d;
    if (e.wavering) continue;
    if (frost && e.state === 'frozen') continue;
    if (d < bestD) {
      bestD = d;
      combatTarget = e;
    }
  }
  if (frost && !combatTarget) {
    for (const e of game.enemies) {
      if (e.state !== 'frozen') continue;
      const d = dist(e.x, e.z, hero.x, hero.z);
      if (d < bestD) {
        bestD = d;
        combatTarget = e;
      }
    }
  }
  // tame target candidate (bot skill affects how eagerly it goes for tames)
  let tameTarget: EnemyState | null = null;
  let tameD = Infinity;
  const frostFrozen = frost && frostHasWorthwhileFrozen(game);
  for (const e of game.enemies) {
    if (frostFrozen) break;
    if (!e.wavering || e.state === 'dead' || e.state === 'purified') continue;
    const d = dist(e.x, e.z, hero.x, hero.z);
    if (d > 10.5) continue;
    const remain = (1 - e.tameProgress) * TUNING.enemies.tameTime;
    if (e.waverT < remain + d / hero.speed + 0.22) continue;
    if (d < tameD) {
      tameD = d;
      tameTarget = e;
    }
  }
  if (tameTarget) {
    const key = `tame:${tameTarget.id}`;
    let want = bot.decisions.get(key);
    if (!want) {
      want = bot.rng() < TUNING.bot.tameChance ? 'dodge' : 'ignore';
      bot.decisions.set(key, want);
    }
    if (want !== 'dodge') tameTarget = null;
  } else {
    // ok
  }
  // attack wavering enemies only if we are not going to tame in time
  if (!combatTarget) {
    // only wavering enemies remain; if not tameable, finish them
    for (const e of game.enemies) {
      if (e.state === 'dead' || e.state === 'purified') continue;
      if (tameTarget === e) continue;
      const d = dist(e.x, e.z, hero.x, hero.z);
      if (d < bestD) {
        bestD = d;
        combatTarget = e;
      }
    }
  }
  let target: EnemyState | null;
  if (tameTarget && hero.hp > hero.maxHp * 0.18) {
    target = tameTarget;
  } else {
    // attack any remaining wavering enemy we decided not to tame
    for (const e of game.enemies) {
      if (e.state === 'dead' || e.state === 'purified') continue;
      if (frost && e.state === 'frozen') continue;
      const d = dist(e.x, e.z, hero.x, hero.z);
      if (d < bestD) {
        bestD = d;
        combatTarget = e;
      }
    }
    target = combatTarget;
  }
  const taming = !!(tameTarget && target === tameTarget && hero.hp > hero.maxHp * 0.18);

  // explicit-aim mode aims with a human 8-degree wobble; auto mode leaves it to the lock
  let aimX = Math.sin(hero.yaw);
  let aimZ = Math.cos(hero.yaw);
  if (!bot.autoAim) {
    if (target) {
      const dx = target.x - hero.x;
      const dz = target.z - hero.z;
      const d = Math.hypot(dx, dz) || 1;
      const yaw = Math.atan2(dx, dz) + bot.aimError;
      aimX = Math.sin(yaw);
      aimZ = Math.cos(yaw);
      frame.cursorX = hero.x + aimX * d;
      frame.cursorZ = hero.z + aimZ * d;
    } else {
      frame.cursorX = hero.x + aimX * 5;
      frame.cursorZ = hero.z + aimZ * 5;
    }
    frame.aimX = aimX;
    frame.aimZ = aimZ;
  }

  // threat evaluation with human reaction time
  evaluateThreats(game, hero, bot);
  const threat = bot.tempThreat;
  let dodgingNow = false;
  let braceForDodge = false;
  let walkOut = false;
  if (threat.time < Infinity) {
    const key = threat.key;
    let decision = bot.decisions.get(key);
    if (!decision) {
      decision = bot.rng() < bot.dodgeChance ? 'dodge' : 'ignore';
      bot.decisions.set(key, decision);
      bot.dodgeLead = 0.09 + bot.rng() * 0.09;
      if (bot.decisions.size > 400) bot.decisions.clear();
    }
    let seen = bot.threatSeen.get(key);
    if (seen === undefined) {
      seen = game.time;
      bot.threatSeen.set(key, seen);
      if (bot.threatSeen.size > 400) bot.threatSeen.clear();
    }
    const sinceSeen = game.time - seen;
    const reacting = sinceSeen >= bot.reactionTime;
    if (threat.time <= 0.8) braceForDodge = true;
    if (forest && decision === 'dodge' && reacting && !key.startsWith('proj')) walkOut = forestWalksOut(bot, key);
    if (archive && decision === 'dodge' && reacting && !key.startsWith('proj')) {
      walkOut = archiveWalksOut(game, bot, key);
    }
    if (decision === 'dodge' && reacting) {
      if (threat.time <= bot.dodgeLead) {
        if (canDodge(hero)) {
          if (ember) {
            bot.decisions.set(key, 'done');
            if (emberSafeDodge(game, hero, threat.dirX, threat.dirZ)) {
              frame.dodgePressed = true;
              frame.moveX = emberSafeDodgeX();
              frame.moveZ = emberSafeDodgeZ();
              dodgingNow = true;
            }
          } else {
            bot.decisions.set(key, 'done');
            frame.dodgePressed = true;
            frame.moveX = threat.dirX;
            frame.moveZ = threat.dirZ;
            dodgingNow = true;
          }
        }
      }
    }
  }

  if (ember) {
    emberUpdatePlan(game, hero, bot, frame, dt, !braceForDodge && !dodgingNow);
  }
  if (frost) {
    frostUpdatePlan(game, hero, bot, bot.autoAim, !dodgingNow, taming);
  }

  if (forest) {
    forestUpdatePlan(game, hero, bot, dt, taming);
    if (forestPlan.prey && !taming) target = forestPlan.prey;
  }

  if (archive) {
    archiveUpdatePlan(game, hero, bot, dt, taming);
    if (game.stageDef.second) archivePlan.swapHero = penSwap(game, hero, archivePlan.swapHero);
  }

  // swap logic
  let desiredSwap = -1;
  const canSwapNow = !hero.dodgeActive && hero.leapDur <= 0 && hero.dashT <= 0 && hero.castKind === null;
  if (archive) {
    if (canSwapNow && !dodgingNow && !taming && archivePlan.swapHero >= 0 && bot.swapHoldT <= 0) {
      frame.pickHero = archivePlan.swapHero;
      bot.swapHoldT = archivePlan.swapHold;
    }
  } else if (canSwapNow && !dodgingNow) {
    if (
      ember &&
      emberPlan.active &&
      emberPlan.swapHero >= 0 &&
      emberPlan.swapHero !== hero.index &&
      !taming &&
      (bot.swapHoldT <= 0 || (emberPlan.kind === 'titan' && !emberTeamHasWater(game)))
    ) {
      frame.pickHero = emberPlan.swapHero;
      frame.attackHeld = false;
      bot.swapHoldT = TUNING.bot.swapInterval;
    } else if (
      !(frost && frostPlan.active && frostPlan.noSwap) &&
      !(forest && forestPlan.noSwap) &&
      !(
        ember &&
        (emberPlan.active ||
          (!emberMonoElement(game) && game.islet > 0 && game.islet < 4 && emberNearPool(game, hero, target)))
      )
    ) {
      // reaction swap: enemy marked with the active element -> swap to a different element to detonate it
      let reactTarget: EnemyState | null = null;
      let reactD = Infinity;
      let reactHp = -Infinity;
      for (const e of game.enemies) {
        if (e.state === 'dead' || e.state === 'purified' || e.graceT > 0) continue;
        if (!e.mark || e.mark !== hero.element) continue;
        if (frost) {
          if (e.state === 'frozen' || e.wavering) continue;
          if (!e.isBoss) {
            const immune = bot.frostImmune.get(e.id);
            if (immune !== undefined && immune > game.time) continue;
          }
        }
        const d = dist(e.x, e.z, hero.x, hero.z);
        if (d > 3.0 + e.radius) continue;
        if (frost) {
          // Freezing needs the swap hit to land without killing or wavering the target, so pick the healthiest marked foe.
          const surplus = e.hp - e.maxHp * TUNING.enemies.tameThreshold;
          if (surplus > reactHp) {
            reactHp = surplus;
            reactTarget = e;
          }
        } else if (d < reactD) {
          reactD = d;
          reactTarget = e;
        }
      }
      if (reactTarget && frost && frostHasWorthwhileFrozen(game)) reactTarget = null;
      if (reactTarget) {
        let bestCand = -1;
        let heavyCand = -1;
        for (const h of game.heroes) {
          if (h.down || h.index === hero.index || h.cooldowns.swap > 0) continue;
          if (h.element === reactTarget.mark) continue;
          if (bestCand < 0) bestCand = h.index;
          if (frost && heavyCand < 0) {
            const hp = PLAYABLES[h.id];
            const heavyNext = hp.melee && nextAttackStep(h) === hp.combo.length - 1;
            if (heavyNext) heavyCand = h.index;
          }
        }
        if (heavyCand >= 0) bestCand = heavyCand;
        if (bestCand >= 0) desiredSwap = bestCand;
      }
      if (desiredSwap < 0 && !taming) {
        // Teams with two familiars of one element (the two earth wilds) would otherwise leave one benched forever.
        const hasDuplicate = game.heroes.some((a, i) => game.heroes.some((b, j) => j > i && a.element === b.element));
        if (hasDuplicate) {
          let alt: HeroState | null = null;
          for (const h of game.heroes) {
            if (h.down || h.index === hero.index || h.cooldowns.swap > 0 || h.element !== hero.element) continue;
            if (!alt || h.hp / h.maxHp > alt.hp / alt.maxHp) alt = h;
          }
          const bothCooling = hero.cooldowns.q > 0.2 && hero.cooldowns.e > 0.2;
          const lowHp = hero.hp < hero.maxHp * 0.62;
          if (alt) {
            const dupWant = frost
              ? bothCooling && hero.hp < hero.maxHp * 0.35
              : lowHp || bothCooling || alt.hp / alt.maxHp > hero.hp / hero.maxHp + 0.18;
            if (dupWant) desiredSwap = alt.index;
          }
        }
      }
      if (desiredSwap >= 0 && bot.swapHoldT <= 0) {
        // don't swap into a wavering tame target
        if (!taming) {
          frame.pickHero = desiredSwap;
          frame.attackHeld = false;
          bot.swapHoldT = TUNING.bot.swapInterval;
        }
      }
    }
  }

  // movement and attacks
  let moveX = 0;
  let moveZ = 0;
  let crystalWalking = false;
  let curioWalking = false;
  let curioHold = false;
  let emberPlanCast = false;
  const curio = (game.rule as unknown as { curio?: CurioState } | null)?.curio;
  if (
    !dodgingNow &&
    !taming &&
    !target &&
    !(ember && emberPlan.active) &&
    curio &&
    curio.kind &&
    !curio.used &&
    curio.islet === game.islet
  ) {
    const allowed = ember
      ? emberCurioAllowed(game, curio.kind)
      : frost
        ? frostCurioAllowed(game, curio.kind)
        : forest
          ? forestCurioAllowed(game, curio.kind)
          : archive
            ? archiveCurioAllowed(game, bot, curio.kind)
            : curio.kind === 'nest' || game.heroes.every((h) => !h.down && h.hp > CURIO_POOL_MIN_HP);
    if (allowed) {
      const dx = curio.x - hero.x;
      const dz = curio.z - hero.z;
      const cd = Math.hypot(dx, dz);
      if (cd <= CURIO_USE_RANGE) {
        curioHold = true;
      } else {
        curioWalking = true;
        moveX = dx / cd;
        moveZ = dz / cd;
        frame.cursorX = hero.x + moveX * 5;
        frame.cursorZ = hero.z + moveZ * 5;
      }
    }
  }
  if (
    !dodgingNow &&
    !taming &&
    !curioWalking &&
    !curioHold &&
    !(ember && emberPlan.active) &&
    game.stageDef.id === 'caves' &&
    nearestEnemyD > 10
  ) {
    if (caveCrystalTarget(game, hero, 14, crystalScratch)) {
      const cdx = crystalScratch.x - hero.x;
      const cdz = crystalScratch.z - hero.z;
      const cd = Math.hypot(cdx, cdz);
      crystalWalking = true;
      if (cd > 0.35) {
        moveX = cdx / cd;
        moveZ = cdz / cd;
        frame.cursorX = hero.x + moveX * 5;
        frame.cursorZ = hero.z + moveZ * 5;
      }
    }
  }
  if (dodgingNow) {
    // already set from threat dir
    moveX = frame.moveX;
    moveZ = frame.moveZ;
  } else if (ember && emberPlan.active) {
    moveX = emberPlan.moveX;
    moveZ = emberPlan.moveZ;
  } else if (frost && frostPlan.active) {
    moveX = frostPlan.moveX;
    moveZ = frostPlan.moveZ;
  } else if (forest && forestPlan.active) {
    moveX = forestPlan.moveX;
    moveZ = forestPlan.moveZ;
  } else if (archive && archivePlan.active) {
    moveX = archivePlan.moveX;
    moveZ = archivePlan.moveZ;
  } else if (curioWalking || curioHold) {
    // walking to a curio, or holding the tame button on it
  } else if (crystalWalking) {
    // walking to an unlit crystal; moveX/moveZ already set
  } else if (target) {
    const dx = target.x - hero.x;
    const dz = target.z - hero.z;
    const d = Math.hypot(dx, dz) || 1;
    const nx = dx / d;
    const nz = dz / d;
    const pdef = PLAYABLES[hero.id];
    const isRanged = !!pdef.bolt || !!pdef.darts;
    const desired = taming ? 1.9 : target.isBoss && !isRanged ? (ember ? 3.05 : 2.7) : pdef.preferredRange;
    bot.strafeT -= 1 / 60;
    if (bot.strafeT <= 0) {
      bot.strafeT = 1.2 + bot.rng() * 1.4;
      bot.strafeDir = bot.rng() < 0.5 ? -1 : 1;
    }
    if (taming) {
      if (d > 2.2) {
        moveX = nx;
        moveZ = nz;
      } else if (d < 1.1) {
        moveX = -nx * 0.6;
        moveZ = -nz * 0.6;
      }
      if (d <= TUNING.enemies.tameRange + target.radius * 0.25 - 0.15) frame.tameHeld = true;
    } else {
      if (d > desired + 0.35) {
        moveX = nx;
        moveZ = nz;
      } else if (d < desired - 0.6) {
        moveX = -nx;
        moveZ = -nz;
      } else {
        // orbit target
        moveX = -nz * bot.strafeDir;
        moveZ = nx * bot.strafeDir;
      }
      frame.cursorX = target.x;
      frame.cursorZ = target.z;
      // attacks
      const atkRange = pdef.bolt
        ? Math.min(11, pdef.bolt.range)
        : pdef.darts
          ? pdef.darts.range
          : target.isBoss
            ? 3.3
            : pdef.preferredRange + 0.45;
      const inMeleeRange = d <= atkRange + target.radius * 0.5;
      const aggro = hero.hp > hero.maxHp * 0.12;
      if (inMeleeRange && aggro && frame.pickHero < 0 && !braceForDodge) {
        frame.attackHeld = true;
        if (forest && forestPlan.press) frame.attackPressed = true;
      }
      // abilities read their own useful triggers from the ability definitions
      const cdQ = hero.cooldowns.q;
      const cdE = hero.cooldowns.e;
      // abilities pressed mid-swing sit in the input buffer until the recovery starts
      const canActBase = !hero.dodgeActive && hero.leapDur <= 0 && hero.dashT <= 0 && hero.castKind === null;
      if (canActBase) {
        const bossThreat = !!(game.boss && game.boss.state !== 'purified' && game.boss.state !== 'stunned');
        const many = game.enemies.length >= 2;
        const botCtx = { game, hero, target, d, bossThreat, many };
        const qDef = ABILITY_DEFS[pdef.qId];
        const eDef = ABILITY_DEFS[pdef.eId];
        const grasp =
          ember &&
          hero.element !== 'water' &&
          ((!emberMonoElement(game) && emberBlocksRegularAbility(game, hero, target)) || emberHoldForDrink(game));
        const poolHoldQ = grasp;
        const poolHoldE = grasp;
        const frostNoCast = frost && frostFrozenNear(game, hero, 4.5);
        const qUse = !poolHoldQ && !frostNoCast && !!qDef.botUse?.(botCtx);
        const eUse =
          !poolHoldE &&
          !frostNoCast &&
          (ember
            ? eDef.id === 'healingSpring'
              ? hero.hp < hero.maxHp * 0.12
              : !!eDef.botUse?.(botCtx)
            : frost && eDef.id === 'healingSpring'
              ? hero.hp < hero.maxHp * 0.75
              : !!eDef.botUse?.(botCtx));
        const qGuard = ember && qDef.id === 'cinderCloak';
        const eGuard =
          eDef.id === 'nineLives' ||
          eDef.id === 'foldAway' ||
          ((ember || frost) && (eDef.id === 'basaltHide' || eDef.id === 'royalGuard' || eDef.id === 'starGuard'));
        const anyCast = archive && archivePlan.anyCast && d <= 8;
        if (cdQ <= 0 && (qUse || anyCast) && (!braceForDodge || qGuard)) frame.qPressed = true;
        if (cdE <= 0 && (eUse || (anyCast && cdQ > 0)) && (!braceForDodge || eGuard)) frame.ePressed = true;
      }
    }
  } else {
    // no target: travel to the next islet by finding the bridge head first
    const nextIslet = game.islet + 1;
    if (nextIslet <= 4 && game.mode === 'playing') {
      const isl = game.isletCenter(nextIslet);
      const cur = game.isletCenter(game.islet);
      const dx = isl.x - cur.x;
      const dz = isl.z - cur.z;
      const l = Math.hypot(dx, dz) || 1;
      const ux = dx / l;
      const uz = dz / l;
      const rx = hero.x - cur.x;
      const rz = hero.z - cur.z;
      const s = rx * ux + rz * uz; // distance along centre line
      const lateral = rx * -uz + rz * ux;
      const entryS = cur.radius - 1.6;
      const insideCur = Math.hypot(rx, rz) <= cur.radius + 0.4;
      let tx = isl.x;
      let tz = isl.z;
      if (insideCur) {
        if (Math.abs(lateral) > 1.15) {
          // step onto the centre line just inside the rim
          const sIn = Math.min(s, entryS - 1.2);
          tx = cur.x + ux * sIn;
          tz = cur.z + uz * sIn;
        } else if (s < entryS + 0.7) {
          // walk straight along the line through the bridge head
          tx = cur.x + ux * (entryS + 1.4);
          tz = cur.z + uz * (entryS + 1.4);
        }
      }
      const mdx = tx - hero.x;
      const mdz = tz - hero.z;
      const d = Math.hypot(mdx, mdz);
      if (d > 0.35) {
        moveX = mdx / d;
        moveZ = mdz / d;
        frame.cursorX = hero.x + moveX * 5;
        frame.cursorZ = hero.z + moveZ * 5;
      }
    }
  }

  if (frost && frostPlan.active && frostPlan.kind === 'launch' && frostPlan.attack && !dodgingNow) {
    const canActBase = !hero.dodgeActive && hero.leapDur <= 0 && hero.dashT <= 0 && hero.castKind === null;
    if (canActBase) {
      const pdef = PLAYABLES[hero.id];
      const qDef = ABILITY_DEFS[pdef.qId];
      const eDef = ABILITY_DEFS[pdef.eId];
      const td = target ? dist(target.x, target.z, hero.x, hero.z) : 99;
      const bossThreat = !!(game.boss && game.boss.state !== 'purified' && game.boss.state !== 'stunned');
      const many = game.enemies.length >= 2;
      const botCtx = { game, hero, target, d: td, bossThreat, many };
      const planCastOk = (id: string): boolean =>
        id === 'blazeRing' ||
        id === 'starGuard' ||
        id === 'healingSpring' ||
        id === 'tidalShell' ||
        id === 'royalGuard' ||
        id === 'basaltHide' ||
        id === 'cinderCloak' ||
        id === 'blizzardWings' ||
        id === 'snowball' ||
        id === 'woollyHuddle';
      const qUse = planCastOk(qDef.id) && !!qDef.botUse?.(botCtx);
      const eUse =
        planCastOk(eDef.id) && (eDef.id === 'healingSpring' ? hero.hp < hero.maxHp * 0.75 : !!eDef.botUse?.(botCtx));
      if (hero.cooldowns.q <= 0 && qUse) frame.qPressed = true;
      if (hero.cooldowns.e <= 0 && eUse) frame.ePressed = true;
    }
  }
  if (frost && frostPlan.active && !dodgingNow) {
    if (frostPlan.attack && hero.hp > hero.maxHp * 0.12 && frame.pickHero < 0) {
      frame.attackHeld = true;
    }
    if (!bot.autoAim) {
      frame.aimX = frostPlan.aimX;
      frame.aimZ = frostPlan.aimZ;
      frame.cursorX = hero.x + frostPlan.aimX * 5;
      frame.cursorZ = hero.z + frostPlan.aimZ * 5;
    }
  }

  // stuck detection while trying to travel
  if (moveX !== 0 || moveZ !== 0) {
    if (bot.moveBlockT > 0) {
      bot.moveBlockT -= 1 / 60;
      const ox = moveX;
      const oz = moveZ;
      moveX = ox * Math.cos(0.9) - oz * Math.sin(0.9);
      moveZ = ox * Math.sin(0.9) + oz * Math.cos(0.9);
    }
  }
  if (ember && !dodgingNow && game.boss && game.boss.state === 'telegraph' && game.boss.attackKind === 'slam') {
    // The Titan's facing is fixed during the slam windup; standing still keeps a front-lined hero between the fists.
    moveX = 0;
    moveZ = 0;
  }
  if (ember && !dodgingNow && (moveX !== 0 || moveZ !== 0)) {
    let ahead = 1.4;
    if (emberPlan.active) {
      ahead = Math.min(1.4, Math.hypot(emberPlan.standX - hero.x, emberPlan.standZ - hero.z) + 0.02);
    }
    emberSteerMovement(game, hero, bot, moveX, moveZ, ahead);
    moveX = emberSteeredMoveX();
    moveZ = emberSteeredMoveZ();
    if (moveX === 0 && moveZ === 0) {
      // stand point reached: nothing to walk this frame
    }
  }
  const launching = frost && frostPlan.active && frostPlan.kind === 'launch';
  if (
    frost &&
    !launching &&
    frame.attackHeld &&
    !nextHitHeavy(game) &&
    frostWouldWaverFrozen(game, hero, moveX, moveZ)
  ) {
    frame.attackHeld = false;
  }
  if (frost && !dodgingNow) {
    // Lean against the Queen's wind so it does not carry the hero off.
    const wind = game.rule?.heroDrift?.(game);
    if (wind && (wind.vx !== 0 || wind.vz !== 0)) {
      moveX -= wind.vx / hero.speed;
      moveZ -= wind.vz / hero.speed;
      const l = Math.hypot(moveX, moveZ);
      if (l > 1) {
        moveX /= l;
        moveZ /= l;
      }
    }
  }
  if (forest && !dodgingNow) {
    if (walkOut) {
      moveX = threat.dirX;
      moveZ = threat.dirZ;
    } else if (game.islet > 0) {
      forestSteer(game, hero, bot, dt, moveX, moveZ);
      moveX = forestSteeredX();
      moveZ = forestSteeredZ();
    }
  }
  if (archive && !dodgingNow && game.islet > 0) {
    if (walkOut) {
      moveX = threat.dirX;
      moveZ = threat.dirZ;
    } else {
      archiveSteer(game, hero, bot, dt, moveX, moveZ);
      moveX = archiveSteeredX();
      moveZ = archiveSteeredZ();
    }
  }
  if (game.stageDef.second && !dodgingNow && blightSteer(game, hero, moveX, moveZ)) {
    moveX = blightSteeredX();
    moveZ = blightSteeredZ();
  }
  if (game.stageDef.second && !dodgingNow && !taming && lanternSteer(game, hero)) {
    moveX = lanternX();
    moveZ = lanternZ();
  }
  if (game.stageDef.second && !dodgingNow && tideSteer(game, hero, moveX, moveZ)) {
    moveX = tideX();
    moveZ = tideZ();
  }
  if (game.stageDef.second && !dodgingNow && !taming && blizzardSteer(game, hero, moveX, moveZ, bot.strafeDir)) {
    moveX = blizzardX();
    moveZ = blizzardZ();
  }
  if (game.stageDef.second && !dodgingNow && penSteer(game, hero)) {
    moveX = penX();
    moveZ = penZ();
  }
  if (game.stageDef.second) shakeOffIce(game, frame);
  if (game.stageDef.second && !dodgingNow && looksForMoon(game)) {
    moveX = moveZ = 0;
    frame.attackPressed = frame.attackHeld = false;
  }
  frame.moveX = moveX;
  frame.moveZ = moveZ;
  let archiveCast = false;
  if (archive && !dodgingNow && !braceForDodge && archivePlan.castSlot !== 0 && frame.pickHero < 0) {
    archiveCast = true;
    frame.autoAim = false;
    frame.aimX = archivePlan.aimX;
    frame.aimZ = archivePlan.aimZ;
    frame.cursorX = hero.x + archivePlan.aimX * 2;
    frame.cursorZ = hero.z + archivePlan.aimZ * 2;
    if (archivePlan.castSlot === 1) frame.qPressed = true;
    else frame.ePressed = true;
  }
  if (curioHold) frame.tameHeld = true;
  if (ember && !dodgingNow && emberPlan.castSlot !== 0) {
    emberPrepareCast(game, hero, frame, emberPlan.poolIndex, emberPlan.castSlot);
    if (emberPlan.castSlot === 1) frame.qPressed = true;
    else frame.ePressed = true;
    emberPlanCast = true;
  }

  // apply stuck check on movement toward objective
  const moved = Math.hypot(hero.x - bot.lastX, hero.z - bot.lastZ);
  if ((moveX !== 0 || moveZ !== 0) && !hero.dodgeActive && moved < 0.005) {
    bot.stuckT += 1 / 60;
    if (bot.stuckT > 0.5) {
      bot.stuckT = 0;
      bot.moveBlockT = 0.7;
      bot.strafeDir *= -1;
    }
  } else if (moved > 0.02) {
    bot.stuckT = 0;
  }
  bot.lastX = hero.x;
  bot.lastZ = hero.z;
  if (bot.autoAim && !emberPlanCast && !archiveCast) {
    frame.cursorX = hero.x;
    frame.cursorZ = hero.z;
    frame.aimX = 0;
    frame.aimZ = -1;
  }
}

export function pickBotBoon(choices: { id: string }[], prefs: string[]): string {
  for (const pref of prefs) {
    const found = choices.find((c) => c.id === pref);
    if (found) return found.id;
  }
  return choices[0]?.id ?? '';
}
