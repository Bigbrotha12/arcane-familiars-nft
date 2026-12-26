import type { EnemyState, HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import { TUNING } from '../tuning.ts';
import { angleDiff, dist, yawFromDir } from '../util.ts';
import { forestHazards, markedLength, onLine } from './enemies.ts';
import type { MoonthiefBoss } from './moonthief.ts';
import { getForestRule } from './shared.ts';
import type { ForestRuleLike, Shade } from './shared.ts';
import { MOONTHIEF_TUNING as M, WILD_TUNING } from './tuning-enemies.ts';
import { RULE_TUNING } from './tuning-rule.ts';

export interface ForestThreatOut {
  time: number;
  dirX: number;
  dirZ: number;
  sub: number;
}

export type ForestPlanKind = 'none' | 'door' | 'hide' | 'wait' | 'strike';

export interface ForestPlanState {
  /** The plan walks the hero and holds every attack back. */
  active: boolean;
  kind: ForestPlanKind;
  moveX: number;
  moveZ: number;
  noSwap: boolean;
  /** A fresh press of the attack button: it strikes before the eyes are open. */
  press: boolean;
  /** Whom to strike out of the dark, before anybody nearer. */
  prey: EnemyState | null;
}

export const forestPlan: ForestPlanState = {
  active: false,
  kind: 'none',
  moveX: 0,
  moveZ: 0,
  noSwap: false,
  press: false,
  prey: null,
};

/** How a person plays the forest: what they notice, what they skip, how long they wait. */
const HABITS = {
  /** Shade further away is not worth the walk. */
  reach: 5,
  useShade: 2 / 3,
  /** The rest of the shades are thought about again after this long. */
  secondThought: 10,
  noticeExtra: [0.1, 0.45],
  waitForEyes: 0.85,
  earlyCharge: [0.35, 0.8],
  hastyCharge: [0.05, 0.4],
  strikeDelay: [0.05, 0.35],
  /** Hidden this long, they strike whoever is there before the shade sinks. */
  lastMoment: 2.5,
  giveUp: 2.4,
  /** Leaves a warned circle or line on foot instead of waiting to dodge. */
  walkOut: 0.35,
  /** Notices what the lifted head means and runs for the dark. */
  readSearch: 0.6,
  /** Has the nerve to wait for the eyes while the light comes round; the others strike too soon for the moon to fall. */
  searchNerve: 0.3,
} as const;

interface ForestBotHost {
  rng: () => number;
  reactionTime: number;
  strafeDir: number;
}

interface ShadeChoice {
  want: boolean;
  /** Earliest moment to start walking, then the moment to think again. */
  from: number;
  until: number;
}

interface Memory {
  shades: Map<number, ShadeChoice>;
  walks: Map<string, boolean>;
  goalId: number;
  goalT: number;
  hiddenId: number;
  strikeCharge: number;
  strikeDelay: number;
  readyT: number;
  pressT: number;
  searchSeq: number;
  searchFrom: number;
  nerve: boolean;
  hazardT: number;
}

const memories = new WeakMap<ForestBotHost, Memory>();
const probe = { x: 0, z: 0, radius: 0.45 };
const threatScratch: ForestThreatOut = { time: Infinity, dirX: 0, dirZ: 1, sub: 0 };

function memoryOf(bot: ForestBotHost): Memory {
  let m = memories.get(bot);
  if (!m) {
    m = {
      shades: new Map(),
      walks: new Map(),
      goalId: 0,
      goalT: 0,
      hiddenId: 0,
      strikeCharge: 1,
      strikeDelay: 0,
      readyT: 0,
      pressT: 0,
      searchSeq: -1,
      searchFrom: Infinity,
      nerve: true,
      hazardT: 0,
    };
    memories.set(bot, m);
  }
  return m;
}

function between(bot: ForestBotHost, range: readonly [number, number]): number {
  return range[0] + bot.rng() * (range[1] - range[0]);
}

function present(e: EnemyState): boolean {
  return e.state !== 'dead' && e.state !== 'purified' && e.state !== 'spawn';
}

type Body = Pick<HeroState, 'x' | 'z' | 'radius'>;

function awayFrom(out: ForestThreatOut, p: Body, x: number, z: number, side = 1): void {
  const dx = p.x - x;
  const dz = p.z - z;
  const l = Math.hypot(dx, dz);
  out.dirX = l > 0.15 ? dx / l : side;
  out.dirZ = l > 0.15 ? dz / l : 0;
}

function aside(out: ForestThreatOut, p: Body, x: number, z: number, dir: number): void {
  const nx = Math.cos(dir);
  const nz = -Math.sin(dir);
  const side = (p.x - x) * nx + (p.z - z) * nz >= 0 ? 1 : -1;
  out.dirX = nx * side;
  out.dirZ = nz * side;
}

export function isForestWild(e: EnemyState): boolean {
  return e.wild === 'duskpaw' || e.wild === 'lunadust' || e.wild === 'briarfang';
}

/** The warned attack of a wild forest familiar that will reach this body, and the way out of it. */
export function forestWildThreat(e: EnemyState, p: Body, out: ForestThreatOut): boolean {
  out.sub = 0;
  const wide = e.elite ? WILD_TUNING.eliteArea : 1;
  const hr = p.radius * 0.5 + 0.1;
  const left = Math.max(0, e.attackDur - e.attackT);
  if (e.wild === 'lunadust') {
    if (e.state !== 'telegraph' || e.attackKind !== 'dust') return false;
    if (dist(p.x, p.z, e.attackX, e.attackZ) > TUNING.enemies.lunadust.dustRadius * wide + hr) return false;
    out.time = left;
    awayFrom(out, p, e.attackX, e.attackZ);
    return true;
  }
  const paw = e.wild === 'duskpaw';
  if (e.attackKind !== (paw ? 'pounce' : 'briars') || (e.state !== 'telegraph' && e.state !== 'charge')) return false;
  if (e.state === 'charge' && e.chargeHit) return false;
  const T = TUNING.enemies;
  const width = (paw ? T.duskpaw.pounceWidth : T.briarfang.lineWidth) * wide;
  const speed = paw ? WILD_TUNING.duskpaw.pounceSpeed : T.briarfang.dashSpeed;
  const rest = markedLength(e) - (e.state === 'charge' ? e.chargeDist : 0);
  if (!onLine(p.x, p.z, hr, e.x, e.z, e.attackDir, 0, rest, width / 2)) return false;
  const along = (p.x - e.x) * Math.sin(e.attackDir) + (p.z - e.z) * Math.cos(e.attackDir);
  out.time = (e.state === 'telegraph' ? left : 0) + Math.max(0, along) / speed;
  aside(out, p, e.x, e.z, e.attackDir);
  return true;
}

export function moonthiefThreat(b: MoonthiefBoss, p: Body, out: ForestThreatOut): boolean {
  out.sub = 0;
  const hr = p.radius * 0.5 + 0.1;
  if (b.dive.state === 'rise') {
    if (dist(p.x, p.z, b.dive.x, b.dive.z) > b.dive.radius + hr) return false;
    out.time = Math.max(0, M.sink.showTime - b.dive.t);
    out.sub = 1;
    awayFrom(out, p, b.dive.x, b.dive.z);
    return true;
  }
  if (b.state !== 'telegraph') return false;
  out.time = Math.max(0, b.attackDur - b.attackT);
  if (b.attackKind === 'swipe') {
    const dx = p.x - b.x;
    const dz = p.z - b.z;
    if (Math.hypot(dx, dz) > M.swipe.radius + hr) return false;
    if (Math.abs(angleDiff(yawFromDir(dx, dz), b.attackDir)) > M.swipe.angle / 2 + 0.1) return false;
    awayFrom(out, p, b.x, b.z);
    return true;
  }
  if (b.attackKind !== 'briarLine') return false;
  if (!onLine(p.x, p.z, hr, b.x, b.z, b.attackDir, 0, M.briarLine.length, M.briarLine.width / 2)) return false;
  aside(out, p, b.x, b.z, b.attackDir);
  return true;
}

/** Briars about to burst out of the gaze's ring or after the search has found the hero. */
export function forestBriarThreat(game: Game, p: Body, out: ForestThreatOut): boolean {
  const rule = getForestRule(game);
  if (!rule) return false;
  let found = false;
  out.time = Infinity;
  for (let i = 0; i < rule.briars.length; i++) {
    const b = rule.briars[i]!;
    if (b.state !== 'warn' || dist(p.x, p.z, b.x, b.z) > b.radius + p.radius * 0.5 + 0.1) continue;
    const left = Math.max(0, b.warn - b.t);
    if (left >= out.time) continue;
    out.time = left;
    out.sub = b.id;
    awayFrom(out, p, b.x, b.z, b.id % 2 === 0 ? 1 : -1);
    found = true;
  }
  return found;
}

/** Any warning that covers this place. */
function placeWarned(game: Game, x: number, z: number, radius: number): boolean {
  probe.x = x;
  probe.z = z;
  probe.radius = radius * 2;
  if (forestBriarThreat(game, probe, threatScratch)) return true;
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i]!;
    if (!present(e)) continue;
    if (e.wild === 'moonthief') {
      if (moonthiefThreat(e as MoonthiefBoss, probe, threatScratch)) return true;
    } else if (isForestWild(e)) {
      if (forestWildThreat(e, probe, threatScratch)) return true;
    } else if (e.state === 'telegraph' && e.attackKind === 'pounce') {
      if (dist(x, z, e.attackX, e.attackZ) <= TUNING.enemies.fernhop.pounceRadius + radius) return true;
    }
  }
  return false;
}

/** Whether this person walks out of the warning rather than timing a dodge; asked once per warning. */
export function forestWalksOut(bot: ForestBotHost, key: string): boolean {
  const m = memoryOf(bot);
  let walk = m.walks.get(key);
  if (walk === undefined) {
    if (m.walks.size > 300) m.walks.clear();
    walk = bot.rng() < HABITS.walkOut;
    m.walks.set(key, walk);
  }
  return walk;
}

function moonthief(game: Game): MoonthiefBoss | null {
  const b = game.boss;
  return b && b.wild === 'moonthief' && b.state !== 'purified' && b.state !== 'dead' ? (b as MoonthiefBoss) : null;
}

function walkTo(hero: HeroState, x: number, z: number, near: number): void {
  const dx = x - hero.x;
  const dz = z - hero.z;
  const d = Math.hypot(dx, dz);
  forestPlan.moveX = d > near ? dx / d : 0;
  forestPlan.moveZ = d > near ? dz / d : 0;
}

/** The dark spot nearest to the hero, of one kind or any. */
function nearestShade(rule: ForestRuleLike, hero: HeroState, search: boolean): Shade | null {
  let best: Shade | null = null;
  let bestD = Infinity;
  for (let i = 0; i < rule.shades.length; i++) {
    const s = rule.shades[i]!;
    if (s.state !== 'open' || (search && s.kind !== 'search')) continue;
    const d = dist(s.x, s.z, hero.x, hero.z);
    if (d < bestD) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

function choiceFor(game: Game, bot: ForestBotHost, m: Memory, s: Shade): ShadeChoice {
  let c = m.shades.get(s.id);
  if (!c || game.time > c.until) {
    c = {
      want: bot.rng() < HABITS.useShade,
      from: game.time + bot.reactionTime + between(bot, HABITS.noticeExtra),
      until: game.time + HABITS.secondThought,
    };
    m.shades.set(s.id, c);
  }
  return c;
}

function somebodyNear(game: Game, x: number, z: number, range: number): boolean {
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i]!;
    if (present(e) && !e.wavering && dist(e.x, e.z, x, z) <= range + e.radius) return true;
  }
  return false;
}

function pickShade(game: Game, bot: ForestBotHost, m: Memory, rule: ForestRuleLike, hero: HeroState): Shade | null {
  let best: Shade | null = null;
  let bestD: number = HABITS.reach;
  for (let i = 0; i < rule.shades.length; i++) {
    const s = rule.shades[i]!;
    if (s.state !== 'open') {
      m.shades.delete(s.id);
      continue;
    }
    if (s.kind === 'search') continue;
    const d = dist(s.x, s.z, hero.x, hero.z);
    if (d > bestD) continue;
    const c = choiceFor(game, bot, m, s);
    if (!c.want || game.time < c.from || !somebodyNear(game, s.x, s.z, 9)) continue;
    if (s.kind !== 'old' && s.left * RULE_TUNING.shade.duration < d / hero.speed + 0.5) continue;
    if (placeWarned(game, s.x, s.z, s.radius * 0.6)) continue;
    best = s;
    bestD = d;
  }
  return best;
}

function setPlan(kind: ForestPlanKind, active: boolean): void {
  forestPlan.kind = kind;
  forestPlan.active = active;
  forestPlan.noSwap = kind === 'wait' || kind === 'strike' || kind === 'hide';
}

function beginHiding(bot: ForestBotHost, m: Memory, shadeId: number, searching: boolean): void {
  m.hiddenId = shadeId;
  m.goalId = 0;
  const patient = searching ? m.nerve : bot.rng() < HABITS.waitForEyes;
  m.strikeCharge = patient ? 1 : between(bot, searching ? HABITS.hastyCharge : HABITS.earlyCharge);
  m.strikeDelay = patient ? between(bot, HABITS.strikeDelay) : 0;
  m.readyT = 0;
  m.pressT = 0;
}

/** Decides what the shade is good for right now. Runs before the ordinary movement and attacks. */
export function forestUpdatePlan(game: Game, hero: HeroState, bot: ForestBotHost, dt: number, taming: boolean): void {
  const p = forestPlan;
  setPlan('none', false);
  p.moveX = 0;
  p.moveZ = 0;
  p.press = false;
  p.prey = null;
  const rule = getForestRule(game);
  if (!rule) return;
  const m = memoryOf(bot);
  m.pressT = Math.max(0, m.pressT - dt);
  const hide = rule.hide;

  if (game.islet === 0) {
    if (rule.door.state === 'open') return;
    const s = nearestShade(rule, hero, false);
    if (!s) return;
    setPlan('door', true);
    walkTo(hero, s.x, s.z, 0.5);
    return;
  }

  const boss = moonthief(game);
  const searching = !!boss && boss.search.state !== 'none';
  if (searching && boss.attackSeq !== m.searchSeq) {
    m.searchSeq = boss.attackSeq;
    const notices = bot.rng() < HABITS.readSearch;
    m.nerve = bot.rng() < HABITS.searchNerve;
    m.searchFrom = notices ? game.time + bot.reactionTime + between(bot, HABITS.noticeExtra) : Infinity;
  }

  if (hide.state === 'hidden') {
    const shade = rule.shades.find((s) => s.id === hide.shadeId);
    if (!shade) return;
    if (m.hiddenId !== shade.id || hide.t < dt * 1.5) beginHiding(bot, m, shade.id, searching);
    if (searching) p.prey = boss;
    const seenEnough = hide.charge >= m.strikeCharge;
    if (seenEnough) m.readyT += dt;
    const reach = searching ? Infinity : 6;
    const ready = seenEnough && m.readyT >= m.strikeDelay && somebodyNear(game, hero.x, hero.z, reach);
    if (ready || (!searching && hide.t >= HABITS.lastMoment)) {
      setPlan('strike', false);
      if (hide.charge < 1 && m.pressT <= 0) {
        p.press = true;
        m.pressT = 0.25;
      }
      return;
    }
    // Away from the spot where they all look, but not out of the dark.
    setPlan('wait', true);
    const dx = shade.x - hide.x;
    const dz = shade.z - hide.z;
    const l = Math.hypot(dx, dz) || 1;
    const edge = shade.radius - 0.5;
    walkTo(hero, shade.x + (dx / l) * edge, shade.z + (dz / l) * edge, 0.3);
    return;
  }
  if (hide.state === 'grace') {
    if (hide.charge > 0) setPlan('strike', false);
    if (searching) p.prey = boss;
    return;
  }

  if (searching) {
    if (game.time < m.searchFrom) return;
    const s = nearestShade(rule, hero, true);
    if (!s) return;
    setPlan('hide', true);
    walkTo(hero, s.x, s.z, 0.4);
    return;
  }
  if (taming || hide.state === 'lockout') {
    m.goalId = 0;
    return;
  }

  let goal = m.goalId ? (rule.shades.find((s) => s.id === m.goalId && s.state === 'open') ?? null) : null;
  if (goal) {
    m.goalT += dt;
    if (m.goalT > HABITS.giveUp || placeWarned(game, goal.x, goal.z, goal.radius * 0.6)) {
      m.shades.set(goal.id, { want: false, from: 0, until: game.time + 3 });
      goal = null;
    }
  } else {
    goal = pickShade(game, bot, m, rule, hero);
    m.goalT = 0;
  }
  m.goalId = goal ? goal.id : 0;
  if (!goal) return;
  setPlan('hide', true);
  walkTo(hero, goal.x, goal.z, 0.4);
}

let steerX = 0;
let steerZ = 0;

export function forestSteeredX(): number {
  return steerX;
}

export function forestSteeredZ(): number {
  return steerZ;
}

function burningAt(game: Game, x: number, z: number): boolean {
  return game.world.sampleSurface(x, z).burning > TUNING.surface.burningThreshold;
}

/** The nearest unburnt ground, as close as it gets to where they wanted to go. */
function wayOutOfFire(game: Game, hero: HeroState, moveX: number, moveZ: number): void {
  const want = moveX === 0 && moveZ === 0 ? hero.yaw : yawFromDir(moveX, moveZ);
  threatScratch.dirX = moveX;
  threatScratch.dirZ = moveZ;
  for (let r = 0.8; r <= 2.4; r += 0.8) {
    for (let k = 0; k < 8; k++) {
      const a = want + Math.ceil(k / 2) * (Math.PI / 4) * (k % 2 === 0 ? 1 : -1);
      const x = hero.x + Math.sin(a) * r;
      const z = hero.z + Math.cos(a) * r;
      if (!game.world.isWalkable(x, z) || burningAt(game, x, z)) continue;
      threatScratch.dirX = Math.sin(a);
      threatScratch.dirZ = Math.cos(a);
      return;
    }
  }
}

/** Walks out of moon dust, fire and lying briars after a moment, and round the ones ahead. */
export function forestSteer(
  game: Game,
  hero: HeroState,
  bot: ForestBotHost,
  dt: number,
  moveX: number,
  moveZ: number
): void {
  steerX = moveX;
  steerZ = moveZ;
  const m = memoryOf(bot);
  const hz = forestHazards(game);
  const hr = hero.radius * 0.5;
  let inside = false;
  for (let i = 0; i < hz.dust.length && !inside; i++) {
    const d = hz.dust[i]!;
    if (!d.active || dist(hero.x, hero.z, d.x, d.z) > d.radius) continue;
    inside = true;
    awayFrom(threatScratch, hero, d.x, d.z, bot.strafeDir);
  }
  for (let i = 0; i < hz.briars.length; i++) {
    const b = hz.briars[i]!;
    if (!b.active || !onLine(hero.x, hero.z, hr, b.x, b.z, b.dir, 0, b.length, b.width / 2)) continue;
    inside = true;
    aside(threatScratch, hero, b.x, b.z, b.dir);
    break;
  }
  if (!inside && burningAt(game, hero.x, hero.z)) {
    inside = true;
    wayOutOfFire(game, hero, moveX, moveZ);
  }
  if (inside) {
    m.hazardT += dt;
    if (m.hazardT < bot.reactionTime) return;
    steerX = threatScratch.dirX;
    steerZ = threatScratch.dirZ;
    return;
  }
  m.hazardT = 0;
  if (moveX === 0 && moveZ === 0) return;
  const ax = hero.x + moveX * 0.8;
  const az = hero.z + moveZ * 0.8;
  for (let i = 0; i < hz.briars.length; i++) {
    const b = hz.briars[i]!;
    if (!b.active || !onLine(ax, az, hr, b.x, b.z, b.dir, 0, b.length, b.width / 2)) continue;
    // Along the line instead of over it.
    const along = moveX * Math.sin(b.dir) + moveZ * Math.cos(b.dir) >= 0 ? 1 : -1;
    steerX = Math.sin(b.dir) * along;
    steerZ = Math.cos(b.dir) * along;
    return;
  }
  if (!burningAt(game, ax, az)) return;
  wayOutOfFire(game, hero, moveX, moveZ);
  steerX = threatScratch.dirX;
  steerZ = threatScratch.dirZ;
}

/** Every curio of the forest is worth taking; the well only when somebody is hurt. */
export function forestCurioAllowed(game: Game, kind: string): boolean {
  return kind !== 'moonWell' || game.heroes.some((h) => !h.down && h.hp < h.maxHp * 0.95);
}
