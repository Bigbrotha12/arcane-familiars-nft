import type { Element, TelegraphShape } from '../../core/contracts.ts';
import type { EnemyState, HeroState } from '../entities.ts';
import { onLine } from '../forest/enemies.ts';
import type { Game } from '../sim.ts';
import type { AbilityId } from '../tuning.ts';
import { PLAYABLES, TUNING } from '../tuning.ts';
import { angleDiff, dist, wrapAngle, yawFromDir } from '../util.ts';
import { PAPER_CHAPTERS } from './chapters.ts';
import { boardCell, foldBlades, glyphBoard, quillSignature } from './enemies.ts';
import type { ReaderBoss, SpokenWord } from './reader.ts';
import { readerClock } from './reader.ts';
import type { ArchiveRuleLike, LecternView } from './shared.ts';
import { getArchiveRule } from './shared.ts';
import { READER_TUNING as R } from './tuning-enemies.ts';

export interface ArchiveThreatOut {
  time: number;
  dirX: number;
  dirZ: number;
  sub: number;
}

export type ArchivePlanKind = 'none' | 'door' | 'lectern';

export interface ArchivePlanState {
  /** The plan walks the hero and holds the ordinary attacks back. */
  active: boolean;
  kind: ArchivePlanKind;
  moveX: number;
  moveZ: number;
  /** Whom to swap to now, or -1. */
  swapHero: number;
  /** Seconds until the next swap may follow. */
  swapHold: number;
  /** Cast this ability on the lectern at aim: 1 = Q, 2 = E, 0 = nothing. */
  castSlot: 0 | 1 | 2;
  aimX: number;
  aimZ: number;
  /** Water writes with every cast while the tide is in, so any ability will do. */
  anyCast: boolean;
}

export const archivePlan: ArchivePlanState = {
  active: false,
  kind: 'none',
  moveX: 0,
  moveZ: 0,
  swapHero: -1,
  swapHold: 0,
  castSlot: 0,
  aimX: 0,
  aimZ: 1,
  anyCast: false,
};

/** How a person plays the archive: what they notice, what they plan, what they let go. */
const HABITS = {
  noticeExtra: [0.15, 0.6],
  /** Leaves a warned place on foot instead of waiting to dodge; a board leaves time for it. */
  walkOut: 0.35,
  leaveBoard: 0.7,
  /** Runs for the gap in the wave, or ahead of the turning beams. */
  readWord: 0.7,
  /** Looks where they are going, and stops before a marked place. */
  watchStep: 0.4,
  /** Writes against a reading at all, and holds the swaps back for it. */
  answerReading: 0.9,
  saveSwaps: 0.6,
  saveTime: 4,
  readingHold: [0.7, 1.5],
  /** Thinks about which familiar should write the last word. */
  chooseSpell: 0.65,
  /** Goes to a lectern for a missing word; a team of one element knows it has no other way. */
  lectern: 0.35,
  lecternMono: 0.85,
  lecternReading: 0.75,
  lecternReach: 8,
  lecternGiveUp: 2.6,
  takeBook: 0.65,
  /** This long with one familiar, then its mark is worth another one that has to walk up first. */
  stay: [2, 4],
  stepIn: 9,
} as const;

/** These touch nothing outside the hero, or only creatures. */
const NEVER_WRITES: ReadonlySet<AbilityId> = new Set<AbilityId>([
  'snowDouble',
  'foxfireTrio',
  'cinderCloak',
  'basaltHide',
  'tabletToss',
  'nineLives',
  'geode',
  'glitterRun',
  'foldAway',
]);
const LECTERN_STAND = 2;

interface ArchiveBotHost {
  rng: () => number;
  reactionTime: number;
  strafeDir: number;
}

interface Memory {
  /** Yes or no, asked once per occasion. */
  answers: Map<string, boolean>;
  seen: Map<string, number>;
  roundSeq: number;
  readFrom: number;
  saves: boolean;
  pageSeq: number;
  wantsLectern: boolean;
  choosesSpell: boolean;
  lecternT: number;
  lecternOff: number;
  inkT: number;
  /** Who is out, and until when they stay when no swap strikes from here. */
  out: number;
  stayUntil: number;
}

const memories = new WeakMap<ArchiveBotHost, Memory>();
const threatScratch: ArchiveThreatOut = { time: Infinity, dirX: 0, dirZ: 1, sub: 0 };
const probe = { x: 0, z: 0, radius: 0.45 };

function memoryOf(bot: ArchiveBotHost): Memory {
  let m = memories.get(bot);
  if (!m) {
    m = {
      answers: new Map(),
      seen: new Map(),
      roundSeq: -1,
      readFrom: Infinity,
      saves: true,
      pageSeq: -1,
      wantsLectern: false,
      choosesSpell: true,
      lecternT: 0,
      lecternOff: 0,
      inkT: 0,
      out: -1,
      stayUntil: 0,
    };
    memories.set(bot, m);
  }
  return m;
}

function between(bot: ArchiveBotHost, range: readonly [number, number]): number {
  return range[0] + bot.rng() * (range[1] - range[0]);
}

function decide(bot: ArchiveBotHost, key: string, chance: number): boolean {
  const { answers } = memoryOf(bot);
  let yes = answers.get(key);
  if (yes === undefined) {
    if (answers.size > 300) answers.clear();
    yes = bot.rng() < chance;
    answers.set(key, yes);
  }
  return yes;
}

/** True once this has been in sight for the time a person needs to react. */
function reacted(game: Game, bot: ArchiveBotHost, key: string): boolean {
  const { seen } = memoryOf(bot);
  let at = seen.get(key);
  if (at === undefined) {
    if (seen.size > 300) seen.clear();
    at = game.time;
    seen.set(key, at);
  }
  return game.time - at >= bot.reactionTime;
}

type Body = Pick<HeroState, 'x' | 'z' | 'radius'>;

function reachOf(p: Body): number {
  return p.radius * 0.5 + 0.1;
}

function towards(out: ArchiveThreatOut, dx: number, dz: number): void {
  const l = Math.hypot(dx, dz);
  out.dirX = l > 0.05 ? dx / l : 1;
  out.dirZ = l > 0.05 ? dz / l : 0;
}

function aside(out: ArchiveThreatOut, p: Body, x: number, z: number, dir: number): void {
  const nx = Math.cos(dir);
  const nz = -Math.sin(dir);
  const side = (p.x - x) * nx + (p.z - z) * nz >= 0 ? 1 : -1;
  out.dirX = nx * side;
  out.dirZ = nz * side;
}

// ---------------------------------------------------------------- wild familiars

export function isArchiveWild(e: EnemyState): boolean {
  return e.wild === 'quillcoil' || e.wild === 'glyphstone' || e.wild === 'foldwing';
}

/** The way to the nearest square of the board that stays dark, or off the board. */
function darkSquare(out: ArchiveThreatOut, p: Body, e: EnemyState): boolean {
  const board = glyphBoard(e);
  if (!board) return false;
  const cell = boardCell(board, p.x, p.z);
  if (cell < 0 || !board.lit[cell]) return false;
  let best = Infinity;
  for (let i = -1; i <= 9; i++) {
    if (i >= 0 && i < 9 && board.lit[i]) continue;
    let x: number;
    let z: number;
    if (i < 0 || i > 8) {
      // Straight off the board, along x or z.
      const dx = p.x - board.x >= 0 ? 1 : -1;
      const dz = p.z - board.z >= 0 ? 1 : -1;
      x = i < 0 ? board.x + dx * board.cell * 1.8 : p.x;
      z = i < 0 ? p.z : board.z + dz * board.cell * 1.8;
    } else {
      x = board.x + ((i % 3) - 1) * board.cell;
      z = board.z + (Math.floor(i / 3) - 1) * board.cell;
    }
    const d = dist(p.x, p.z, x, z);
    if (d >= best) continue;
    best = d;
    towards(out, x - p.x, z - p.z);
  }
  return true;
}

/** The warned attack of a wild archive familiar that will reach this body, and the way out of it. */
export function archiveWildThreat(e: EnemyState, p: Body, out: ArchiveThreatOut): boolean {
  out.sub = 0;
  const hr = reachOf(p);
  if (e.wild === 'quillcoil') {
    const sign = quillSignature(e);
    if (!sign) return false;
    const T = TUNING.enemies.quillcoil;
    const t = e.state === 'telegraph' ? e.attackT : sign.t;
    for (let i = sign.landed; i < sign.x.length; i++) {
      if (dist(p.x, p.z, sign.x[i]!, sign.z[i]!) > sign.radius + hr) continue;
      out.time = Math.max(0, T.splashTelegraph + T.splashGap * i - t);
      out.sub = i + 1;
      towards(out, p.x - sign.x[i]!, p.z - sign.z[i]!);
      return true;
    }
    return false;
  }
  if (e.wild === 'glyphstone') {
    if (!darkSquare(out, p, e)) return false;
    out.time = Math.max(0, e.attackDur - e.attackT);
    return true;
  }
  const blades = foldBlades(e);
  if (!blades) return false;
  const F = TUNING.enemies.foldwing;
  const flying = e.state === 'charge';
  const wait = flying ? 0 : Math.max(0, e.attackDur - e.attackT);
  for (let i = 0; i < blades.dirs.length; i++) {
    const dir = blades.dirs[i]!;
    if (!onLine(p.x, p.z, hr, blades.x, blades.z, dir, 0, blades.length, blades.width / 2)) continue;
    const along = (p.x - blades.x) * Math.sin(dir) + (p.z - blades.z) * Math.cos(dir);
    if (!blades.back && along > blades.out) {
      out.time = wait + (along - blades.out) / F.bladeSpeed;
      out.sub = 1;
    } else if (!blades.back) {
      out.time = Math.max(0, F.returnDelay - blades.t) + Math.max(0, blades.length - along) / F.bladeSpeed;
      out.sub = 2;
    } else if (along < blades.out) {
      out.time = (blades.out - along) / F.bladeSpeed;
      out.sub = 2;
    } else continue;
    aside(out, p, blades.x, blades.z, dir);
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- the Reader

function reader(game: Game): ReaderBoss | null {
  const b = game.boss;
  return b && b.wild === 'reader' && b.state !== 'purified' && b.state !== 'dead' ? (b as ReaderBoss) : null;
}

/** Whether the shape covers this body, and the shortest way out of it. */
function insideShape(s: TelegraphShape, p: Body, out: ArchiveThreatOut): boolean {
  const hr = reachOf(p);
  if (s.kind === 'line') {
    if (!onLine(p.x, p.z, hr, s.x, s.z, s.dir, 0, s.length, s.width / 2)) return false;
    aside(out, p, s.x, s.z, s.dir);
    return true;
  }
  const d = dist(p.x, p.z, s.x, s.z);
  const away = s.kind !== 'ring' || d > (s.inner + s.outer) / 2 ? 1 : -1;
  if (s.kind === 'circle' && d > s.radius + hr) return false;
  if (s.kind === 'ring' && (d < s.inner - hr || d > s.outer + hr)) return false;
  if (s.kind === 'cone') {
    if (d > s.radius + hr) return false;
    if (Math.abs(angleDiff(yawFromDir(p.x - s.x, p.z - s.z), s.dir)) > s.angle / 2 + 0.1) return false;
  }
  towards(out, (p.x - s.x) * away, (p.z - s.z) * away);
  return true;
}

function newThreat(): ArchiveThreatOut {
  return { time: Infinity, dirX: 0, dirZ: 1, sub: 0 };
}

const readerThreats: ArchiveThreatOut[] = [];
let readerCount = 0;

function nextThreat(): ArchiveThreatOut {
  if (readerCount >= readerThreats.length) readerThreats.push(newThreat());
  return readerThreats[readerCount]!;
}

export function readerThreatAt(i: number): ArchiveThreatOut {
  return readerThreats[i]!;
}

/** The shapes of the story that is being told. Each blow aims once, when its warning begins. */
const told: { boss: ReaderBoss | null; shapes: (TelegraphShape | null)[] } = { boss: null, shapes: [] };

function chapterThreats(b: ReaderBoss, hero: Body): void {
  const f = b.chapter;
  if (!f || told.boss !== b) {
    told.boss = f ? b : null;
    told.shapes.length = 0;
    if (!f) return;
  }
  const chapter = PAPER_CHAPTERS.find((c) => c.figure === f.figure)!;
  for (let i = 0; i < chapter.beats.length; i++) {
    const beat = chapter.beats[i]!;
    const left = beat.at + beat.warn - f.t;
    if (f.t < beat.at || left <= 0) continue;
    const shape = (told.shapes[i] ??= beat.shape(b, hero));
    const out = nextThreat();
    if (!insideShape(shape, hero, out)) continue;
    out.time = left;
    out.sub = 20 + i;
    readerCount++;
  }
}

/** How far the hero is ahead of the beam that comes after them, and how far behind the next one, in metres along the turn. */
const beamGap = { after: 0, before: 0, tangentX: 0, tangentZ: 0 };

function readBeams(e: SpokenWord, p: Body): number {
  const dx = p.x - e.x;
  const dz = p.z - e.z;
  const d = Math.hypot(dx, dz) || 1;
  const step = (Math.PI * 2) / R.words.light.beams;
  let ahead = wrapAngle((yawFromDir(dx, dz) - e.dir) * e.spin) % step;
  if (ahead < 0) ahead += step;
  beamGap.after = ahead * d;
  beamGap.before = (step - ahead) * d;
  // A larger yaw turns from +z towards +x.
  beamGap.tangentX = (dz / d) * e.spin;
  beamGap.tangentZ = (-dx / d) * e.spin;
  return d;
}

function wordThreat(e: SpokenWord, p: Body, out: ArchiveThreatOut): boolean {
  const hr = reachOf(p);
  const wait = e.state === 'warn' ? Math.max(0, R.reading.warn - e.t) : 0;
  const { words: W } = R;
  if (e.word === 'fire' || e.word === 'earth') {
    const radius = e.word === 'fire' ? W.fire.radius : W.earth.radius;
    const since = e.state === 'warn' ? e.t - R.reading.warn : e.t;
    for (let i = 0; i < e.spotCount; i++) {
      const s = e.spots[i]!;
      if (s.struck || dist(p.x, p.z, s.x, s.z) > radius + hr) continue;
      out.time = Math.max(0, (e.word === 'earth' ? i * W.earth.gap : 0) - since);
      if (e.word === 'fire') towards(out, p.x - s.x, p.z - s.z);
      else aside(out, p, e.x, e.z, e.dir);
      return true;
    }
    return false;
  }
  if (e.word === 'water') {
    const ux = Math.sin(e.dir);
    const uz = Math.cos(e.dir);
    const along = (p.x - e.x) * ux + (p.z - e.z) * uz;
    const side = (p.x - e.x) * uz - (p.z - e.z) * ux;
    if (along <= e.front || along > e.reach + 1 || Math.abs(side - e.gap) <= W.water.gap / 2) return false;
    out.time = wait + (along - e.front) / W.water.speed;
    // Through the crest, a little towards the gap.
    const way = side < e.gap ? 1 : -1;
    towards(out, -ux + uz * way * 0.6, -uz - ux * way * 0.6);
    return true;
  }
  if (e.word === 'wind') {
    const d = dist(p.x, p.z, e.x, e.z);
    if (d <= e.front || d > e.reach) return false;
    out.time = wait + (d - e.front) / W.wind.speed;
    towards(out, e.x - p.x, e.z - p.z);
    return true;
  }
  const L = W.light;
  const d = readBeams(e, p);
  if (d > L.length) return false;
  const margin = L.width / 2 + hr;
  if (beamGap.before < margin) {
    out.time = wait;
    out.dirX = -beamGap.tangentX;
    out.dirZ = -beamGap.tangentZ;
    return true;
  }
  const time = wait + Math.max(0, beamGap.after - margin) / (L.turn * d);
  if (time > 0.6 + wait) return false;
  out.time = time;
  out.dirX = beamGap.tangentX;
  out.dirZ = beamGap.tangentZ;
  return true;
}

/** Everything of the Reader's that will reach this body. */
export function collectReaderThreats(b: ReaderBoss, hero: Body): number {
  readerCount = 0;
  for (let i = 0; i < b.spoken.length; i++) {
    const e = b.spoken[i]!;
    if (!e.active) continue;
    const out = nextThreat();
    if (!wordThreat(e, hero, out)) continue;
    out.sub = 1 + e.slot;
    readerCount++;
  }
  chapterThreats(b, hero);
  if (b.state !== 'telegraph') return readerCount;
  const { x, z, attackDir: dir } = b;
  const out = nextThreat();
  let hit = false;
  if (b.attackKind === 'slam') {
    hit = insideShape({ kind: 'circle', x: b.attackX, z: b.attackZ, radius: R.slam.radius }, hero, out);
  } else if (b.attackKind === 'fan') {
    hit = insideShape({ kind: 'cone', x, z, dir, radius: R.fan.radius, angle: R.fan.angle }, hero, out);
  } else if (b.attackKind === 'inkLine') {
    hit = insideShape({ kind: 'line', x, z, dir, length: R.inkLine.length, width: R.inkLine.width }, hero, out);
  }
  if (!hit) return readerCount;
  out.time = Math.max(0, b.attackDur - b.attackT);
  out.sub = 0;
  return ++readerCount;
}

/** Whether this person walks out of the warning rather than timing a dodge; asked once per warning. */
export function archiveWalksOut(game: Game, bot: ArchiveBotHost, key: string): boolean {
  const id = Number(key.slice(0, key.indexOf(':')));
  const board = game.enemies.some((e) => e.id === id && e.wild === 'glyphstone');
  return decide(bot, `walk:${key}`, board ? HABITS.leaveBoard : HABITS.walkOut);
}

// ---------------------------------------------------------------- words and spells

function present(e: EnemyState): boolean {
  return e.state !== 'dead' && e.state !== 'purified' && e.state !== 'spawn';
}

function canWrite(hero: HeroState): 0 | 1 | 2 {
  const def = PLAYABLES[hero.id];
  if (hero.cooldowns.q <= 0 && !NEVER_WRITES.has(def.qId)) return 1;
  if (hero.cooldowns.e <= 0 && !NEVER_WRITES.has(def.eId)) return 2;
  return 0;
}

function oneElement(game: Game): boolean {
  const first = game.heroes[0]!.element;
  return game.heroes.every((h) => h.down || h.element === first);
}

/** Which spell a sensible person wants right now: healing when hurt, light for the strong, roots or a storm for a crowd. */
export function archiveWish(game: Game, element: Element): number {
  let crowd = 0;
  let strong = false;
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i]!;
    if (!present(e) || e.wavering) continue;
    crowd++;
    if (e.isBoss || e.elite) strong = true;
  }
  let hp = 0;
  for (const h of game.heroes) hp += h.hp / h.maxHp;
  const hurt = hp / game.heroes.length < 0.6;
  if (element === 'water') return hurt ? 5 : 1;
  if (element === 'light') return strong || crowd <= 2 ? 4 : 2;
  if (element === 'fire') return crowd >= 3 ? 3 : 2;
  return crowd >= 3 ? 3.5 : 0.5;
}

/** Whom to swap to so that the swap, or their first hit, writes a word; -1 for nobody. */
function writer(game: Game, hero: HeroState, choosy: boolean, words: number, reach: number): number {
  let mark: Element | null = null;
  let best = Infinity;
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i]!;
    if (!present(e) || e.graceT > 0 || !e.mark || e.mark !== hero.element) continue;
    const d = dist(e.x, e.z, hero.x, hero.z);
    if (d > reach + e.radius || d >= best) continue;
    best = d;
    mark = e.mark;
  }
  if (!mark) return -1;
  let pick = -1;
  let score = -Infinity;
  for (const h of game.heroes) {
    if (h.down || h === hero || h.cooldowns.swap > 0 || h.element === mark) continue;
    const wish = archiveWish(game, h.element);
    // The familiar with the wanted spell is kept for the last word.
    const s = !choosy ? 0 : words === 2 ? wish : -wish;
    if (s <= score) continue;
    score = s;
    pick = h.index;
  }
  return pick;
}

/** Two familiars of one element take turns, or one of them would never come out. */
function twin(game: Game, hero: HeroState): number {
  let alt: HeroState | null = null;
  for (const h of game.heroes) {
    if (h.down || h === hero || h.cooldowns.swap > 0 || h.element !== hero.element) continue;
    if (!alt || h.hp / h.maxHp > alt.hp / alt.maxHp) alt = h;
  }
  if (!alt) return -1;
  const tired = hero.cooldowns.q > 0.2 && hero.cooldowns.e > 0.2;
  const weak = hero.hp < hero.maxHp * 0.62 || alt.hp / alt.maxHp > hero.hp / hero.maxHp + 0.18;
  return tired || weak ? alt.index : -1;
}

function nearestLectern(game: Game, rule: ArchiveRuleLike, hero: HeroState): LecternView | null {
  let best: LecternView | null = null;
  let bestD: number = HABITS.lecternReach;
  for (let i = 0; i < rule.lecterns.length; i++) {
    const l = rule.lecterns[i]!;
    if (l.islet !== game.islet || l.rest > 0) continue;
    const d = dist(l.x, l.z, hero.x, hero.z);
    if (d >= bestD) continue;
    best = l;
    bestD = d;
  }
  return best;
}

function walkTo(hero: HeroState, x: number, z: number, near: number): void {
  const d = dist(x, z, hero.x, hero.z);
  archivePlan.moveX = d > near ? (x - hero.x) / d : 0;
  archivePlan.moveZ = d > near ? (z - hero.z) / d : 0;
}

function lightPlates(rule: ArchiveRuleLike, hero: HeroState): void {
  if (rule.door.state !== 'closed') return;
  for (let i = 0; i < rule.plates.length; i++) {
    const p = rule.plates[i]!;
    if (p.lit) continue;
    archivePlan.active = true;
    archivePlan.kind = 'door';
    walkTo(hero, p.x, p.z, 0.4);
    return;
  }
}

/** Decides about words: whom to swap to, and whether to fetch one from a lectern. Runs before movement and attacks. */
export function archiveUpdatePlan(game: Game, hero: HeroState, bot: ArchiveBotHost, dt: number, taming: boolean): void {
  const p = archivePlan;
  p.active = false;
  p.kind = 'none';
  p.moveX = 0;
  p.moveZ = 0;
  p.swapHero = -1;
  p.swapHold = TUNING.bot.swapInterval;
  p.castSlot = 0;
  p.anyCast = false;
  const rule = getArchiveRule(game);
  if (!rule) return;
  if (game.islet === 0) {
    lightPlates(rule, hero);
    return;
  }
  const m = memoryOf(bot);
  const words = rule.page.words.length;
  if (hero.index !== m.out) {
    m.out = hero.index;
    m.stayUntil = game.time + between(bot, HABITS.stay);
  }
  if (rule.page.seq !== m.pageSeq) {
    if (words === 0) m.choosesSpell = bot.rng() < HABITS.chooseSpell;
    m.pageSeq = rule.page.seq;
    m.wantsLectern =
      bot.rng() < (oneElement(game) ? HABITS.lecternMono : words === 1 || words === 2 ? HABITS.lectern : 0);
  }

  const boss = reader(game);
  let reading = false;
  let saving = false;
  if (boss) {
    const open = boss.reading.state === 'open';
    if (open && boss.attackKind === 'reading' && m.roundSeq !== boss.attackSeq) {
      m.roundSeq = boss.attackSeq;
      const answers = bot.rng() < HABITS.answerReading;
      m.readFrom = answers ? game.time + bot.reactionTime + between(bot, HABITS.noticeExtra) : Infinity;
      m.saves = bot.rng() < HABITS.saveSwaps;
    }
    reading = open && game.time >= m.readFrom;
    const clock = readerClock(boss)?.clock ?? 0;
    const round = boss.phase === 3 ? R.reading.phase3Interval : R.reading.interval;
    saving = !open && m.saves && !boss.lost && clock > round - HABITS.saveTime;
  }

  if (!taming && !saving) {
    const reach = reading || game.time >= m.stayUntil ? HABITS.stepIn : TUNING.swap.radius;
    p.swapHero = writer(game, hero, m.choosesSpell, words, reach);
    if (p.swapHero < 0 && !reading) p.swapHero = twin(game, hero);
    if (reading) p.swapHold = between(bot, HABITS.readingHold);
  }
  p.anyCast = rule.tide.state === 'high' && hero.element === 'water' && (reading || !boss);

  m.lecternOff = Math.max(0, m.lecternOff - dt);
  const slot = canWrite(hero);
  const wants = reading
    ? p.swapHero < 0 && decide(bot, `lectern:${m.roundSeq}:${boss!.reading.index}`, HABITS.lecternReading)
    : !boss && m.wantsLectern;
  const fights = game.enemies.some((e) => present(e) && !e.wavering);
  const l = wants && slot && !taming && m.lecternOff <= 0 && fights ? nearestLectern(game, rule, hero) : null;
  if (!l) {
    m.lecternT = 0;
    return;
  }
  m.lecternT += dt;
  if (m.lecternT > HABITS.lecternGiveUp) {
    m.lecternT = 0;
    m.lecternOff = 3;
    return;
  }
  p.active = true;
  p.kind = 'lectern';
  walkTo(hero, l.x, l.z, LECTERN_STAND - 0.3);
  const d = dist(l.x, l.z, hero.x, hero.z) || 1;
  p.aimX = (l.x - hero.x) / d;
  p.aimZ = (l.z - hero.z) / d;
  if (d <= LECTERN_STAND) p.castSlot = slot;
}

// ---------------------------------------------------------------- feet

let steerX = 0;
let steerZ = 0;

export function archiveSteeredX(): number {
  return steerX;
}

export function archiveSteeredZ(): number {
  return steerZ;
}

/** Runs for the gap in the wave and ahead of the beams. True when a word decides where to go. */
function followWord(game: Game, b: ReaderBoss, hero: HeroState, bot: ArchiveBotHost): boolean {
  for (let i = 0; i < b.spoken.length; i++) {
    const e = b.spoken[i]!;
    if (!e.active || (e.word !== 'water' && e.word !== 'light')) continue;
    const key = `word:${b.id}:${memoryOf(bot).roundSeq}:${e.slot}`;
    if (!reacted(game, bot, key) || !decide(bot, key, HABITS.readWord)) continue;
    if (e.word === 'water') {
      const ux = Math.sin(e.dir);
      const uz = Math.cos(e.dir);
      const along = (hero.x - e.x) * ux + (hero.z - e.z) * uz;
      const off = e.gap - ((hero.x - e.x) * uz - (hero.z - e.z) * ux);
      if (along <= e.front || along > e.reach) continue;
      const way = Math.abs(off) < 0.8 ? 0 : Math.sign(off);
      steerX = uz * way;
      steerZ = -ux * way;
      return true;
    }
    if (readBeams(e, hero) > R.words.light.length) continue;
    if (beamGap.after >= 2.2 && beamGap.before >= 1.6) continue;
    const way = beamGap.before < 1.6 && beamGap.after > beamGap.before ? -1 : 1;
    steerX = beamGap.tangentX * way;
    steerZ = beamGap.tangentZ * way;
    return true;
  }
  return false;
}

/** A place that is about to be struck. */
function warned(game: Game, x: number, z: number, radius: number): boolean {
  probe.x = x;
  probe.z = z;
  probe.radius = radius;
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i]!;
    if (!present(e) || !isArchiveWild(e)) continue;
    if (archiveWildThreat(e, probe, threatScratch) && threatScratch.time < 0.7) return true;
  }
  const b = reader(game);
  if (!b) return false;
  const n = collectReaderThreats(b, probe);
  for (let i = 0; i < n; i++) if (readerThreats[i]!.time < 0.7) return true;
  return false;
}

/** The last word on where to walk: his words, ink underfoot, and no step into a warning. */
export function archiveSteer(
  game: Game,
  hero: HeroState,
  bot: ArchiveBotHost,
  dt: number,
  moveX: number,
  moveZ: number
): void {
  steerX = moveX;
  steerZ = moveZ;
  const rule = getArchiveRule(game);
  if (!rule) return;
  const m = memoryOf(bot);
  const b = reader(game);
  if (b && followWord(game, b, hero, bot)) return;
  for (let i = 0; i < rule.ink.length; i++) {
    const k = rule.ink[i]!;
    if (dist(hero.x, hero.z, k.x, k.z) > k.radius) continue;
    m.inkT += dt;
    if (m.inkT < bot.reactionTime) return;
    towards(threatScratch, hero.x - k.x, hero.z - k.z);
    steerX = threatScratch.dirX;
    steerZ = threatScratch.dirZ;
    return;
  }
  m.inkT = 0;
  if (moveX === 0 && moveZ === 0) return;
  if (!decide(bot, `step:${Math.floor(game.time / 3)}`, HABITS.watchStep)) return;
  if (!warned(game, hero.x + moveX * 0.8, hero.z + moveZ * 0.8, hero.radius)) return;
  if (warned(game, hero.x, hero.z, hero.radius)) return;
  steerX = 0;
  steerZ = 0;
}

/** The nook only when somebody is hurt; the book has a price, and not everybody pays it. */
export function archiveCurioAllowed(game: Game, bot: ArchiveBotHost, kind: string): boolean {
  if (kind === 'overdueBook') return decide(bot, 'overdueBook', HABITS.takeBook);
  return game.heroes.some((h) => !h.down && h.hp < h.maxHp * 0.95);
}
