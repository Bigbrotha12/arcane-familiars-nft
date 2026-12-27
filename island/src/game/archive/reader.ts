import type {
  BossId,
  Element,
  HudState,
  SfxName,
  TelegraphShape,
  TelegraphView,
  VfxName,
} from '../../core/contracts.ts';
import { createBossState } from '../boss.ts';
import {
  addDamageStat,
  cancelEnemyAttack,
  damageHero,
  flashEnemy,
  releaseToken,
  sfx,
  showDamageNumber,
} from '../combat.ts';
import type { HeroDamageResult } from '../combat.ts';
import type { BossState, HeroState } from '../entities.ts';
import { setAnim } from '../entities.ts';
import { onLine } from '../forest/enemies.ts';
import type { Game } from '../sim.ts';
import type { BossDef } from '../stages/types.ts';
import { TUNING, tokensForStage } from '../tuning.ts';
import { angleDiff, approachAngle, clamp, dist, mulberry32, yawFromDir } from '../util.ts';
import type { Rng } from '../util.ts';
import { PAPER_CHAPTERS } from './chapters.ts';
import type { PaperBeat, PaperChapter } from './chapters.ts';
import { setBladeDamage } from './enemies.ts';
import { endTide, onSpell, onWord, startTide, wipeWord } from './shared.ts';
import type { PenRule } from '../second/pen-rule.ts';
import { SECOND_READER_TUNING } from '../second/tuning.ts';
import { READER_TUNING as R } from './tuning-enemies.ts';
import { RULE_TUNING } from './tuning-rule.ts';

export interface ReaderWord {
  word: Element;
  struck: boolean;
  spoken: boolean;
}

export interface ReaderReading {
  /** 'open': words hang above the book. 'read': all are settled, the last one is still coming true. */
  state: 'none' | 'open' | 'read';
  words: ReaderWord[];
  /** The next word that is neither struck out nor spoken. */
  index: number;
  /** Seconds since the words appeared. */
  t: number;
}

/** A word coming true. Which fields count depends on the word. */
export interface SpokenWord {
  active: boolean;
  word: Element;
  /** Its place in the reading. */
  slot: number;
  state: 'warn' | 'live';
  /** Seconds in the current state. */
  t: number;
  /** Where it starts: the middle of the ring and of the beams, the near edge of the wave. */
  x: number;
  z: number;
  /** Way of the wave and the columns; the first beam. */
  dir: number;
  /** Which way the beams turn. */
  spin: number;
  /** Metres the wave or the ring has come. */
  front: number;
  /** Metres the wave or the ring will come. */
  reach: number;
  /** The gap in the wave, in metres to the side of its middle: along (cos dir, -sin dir). */
  gap: number;
  /** Circles of fire, columns of earth. */
  readonly spots: readonly { x: number; z: number; struck: boolean }[];
  spotCount: number;
}

export interface ReaderChapter {
  figure: BossId;
  x: number;
  z: number;
  dir: number;
  t: number;
  dur: number;
}

export interface ReaderAnswer {
  figure: BossId;
  x: number;
  z: number;
  t: number;
}

export interface ReaderBoss extends BossState {
  reading: ReaderReading;
  spoken: readonly SpokenWord[];
  chapter: ReaderChapter | null;
  answer: ReaderAnswer[];
  /** He has lost his place: every hit does more, and a spell tears at the book. */
  lost: boolean;
  /** 0 asleep, 1 awake. */
  eyes01: number;
  /** 0 open, 1 closed. */
  book01: number;
  hall: { x: number; z: number; radius: number };
}

type AttackKind = 'slam' | 'fan' | 'inkLine';

interface WordState extends SpokenWord {
  spots: { x: number; z: number; struck: boolean }[];
  views: (TelegraphView | null)[];
  /** It can still hurt. */
  busy: boolean;
  /** It has struck, or passed the hero by. */
  done: boolean;
  /** The hero is still ahead of the wave or outside the ring. */
  ahead: boolean;
  hitCd: number;
  /** Bits of the heroes the last word may not finish. */
  spares: number;
}

interface BeatState {
  shape: TelegraphShape | null;
  view: TelegraphView | null;
  done: boolean;
}

interface ReaderState {
  rng: Rng;
  /** Seconds into the round. */
  clock: number;
  /** Chapters told or skipped this round. */
  chapters: number;
  /** Seconds until he may announce something new. */
  quietT: number;
  lastAttack: AttackKind | null;
  /** Blows since his last long breath. */
  blows: number;
  /** Blows since he last crossed out a whole page. */
  sincePage: number;
  attackShape: TelegraphShape | null;
  bonusT: number;
  drift: number;
  words: WordState[];
  slots: ReaderWord[];
  wordGuard: number;
  figure: ReaderChapter;
  chapter: PaperChapter | null;
  lastFigure: BossId | null;
  beats: BeatState[];
  answers: ReaderAnswer[];
  answersLeft: number;
  answerT: number;
  answerSide: number;
  summoned: number[];
  unsubscribe: (() => void)[];
}

const states = new WeakMap<BossState, ReaderState>();
const ELEMENTS: readonly Element[] = ['fire', 'water', 'light', 'wind', 'earth'];
const SOURCES: Record<Element, string> = {
  fire: 'wordFire',
  water: 'wordWater',
  light: 'wordLight',
  wind: 'wordWind',
  earth: 'wordEarth',
};
/** The page takes no two words closer than 0.6 s; two calls closer than this are one blow. */
const SAME_BLOW = 0.3;
const MAX_SPOTS = 6;
/** The strength of a spell of three equal words. */
const CHANT = 1 + (RULE_TUNING.page.words - 1) * RULE_TUNING.page.echoBonus;

function readerOf(game: Game): ReaderBoss | null {
  const b = game.boss;
  return b && states.has(b) ? (b as ReaderBoss) : null;
}

/** The clock of the fight, for the tests and the bot. */
export function readerClock(b: BossState): Pick<ReaderState, 'clock' | 'quietT' | 'chapters' | 'summoned'> | null {
  return states.get(b) ?? null;
}

/** His words for the HUD, or null while he reads nothing. */
export function readerHud(b: BossState): NonNullable<HudState['boss']>['reading'] {
  if (!states.has(b)) return null;
  const { reading } = b as ReaderBoss;
  if (reading.state === 'none') return null;
  if (reading.state !== 'open') return { words: reading.words, next01: 1 };
  let i = 0;
  while (i < reading.words.length - 1 && reading.t >= wordDue(b.phase, i)) i++;
  const from = i > 0 ? wordDue(b.phase, i - 1) : 0;
  return { words: reading.words, next01: clamp((reading.t - from) / (wordDue(b.phase, i) - from), 0, 1) };
}

/** Seconds into a reading at which its word i comes true. */
export function wordDue(phase: number, i: number): number {
  const { wordTime, pairGap } = R.reading;
  return phase === 3 ? wordTime * (Math.floor(i / 2) + 1) + pairGap * (i % 2) : wordTime * (i + 1);
}

/** Quiet he leaves between two things of his. */
function gapOf(b: BossState): number {
  return b.phase === 3 ? R.phase3Cooldown : R.attackCooldown;
}

function newWord(): WordState {
  return {
    active: false,
    word: 'fire',
    slot: 0,
    state: 'warn',
    t: 0,
    x: 0,
    z: 0,
    dir: 0,
    spin: 1,
    front: 0,
    reach: 0,
    gap: 0,
    spots: Array.from({ length: MAX_SPOTS }, () => ({ x: 0, z: 0, struck: false })),
    spotCount: 0,
    views: [],
    busy: false,
    done: false,
    ahead: false,
    hitCd: 0,
    spares: 0,
  };
}

function create(game: Game, x: number, z: number): BossState {
  const scale = TUNING.visual.enemyScale;
  const words = Array.from({ length: R.reading.phase3Words }, newWord);
  const b: ReaderBoss = {
    ...createBossState(game, x, z),
    wild: 'reader',
    name: 'Reader',
    hp: R.hp,
    maxHp: R.hp,
    radius: R.radius * scale,
    height: R.height * scale,
    speed: R.speed,
    graceT: R.introTime,
    invulnT: R.introTime,
    phaseShockDone: true,
    vineTarget: game.arenaRadius,
    reading: { state: 'none', words: [], index: 0, t: 0 },
    spoken: words,
    chapter: null,
    answer: [],
    lost: false,
    eyes01: 0,
    book01: 0,
    hall: { x: game.arenaCenterX, z: game.arenaCenterZ, radius: game.arenaRadius },
  };
  const rng = mulberry32(((game.seed + b.id * 6151) ^ 0x5ea7b00c) >>> 0);
  const st: ReaderState = {
    rng,
    clock: R.reading.interval - R.firstReading,
    chapters: 0,
    quietT: R.attackCooldown,
    lastAttack: null,
    blows: 0,
    sincePage: 0,
    attackShape: null,
    bonusT: 0,
    drift: rng() < 0.5 ? 1 : -1,
    words,
    slots: words.map(() => ({ word: 'fire', struck: false, spoken: false })),
    wordGuard: 0,
    figure: { figure: 'meadowGuardian', x: 0, z: 0, dir: 0, t: 0, dur: 0 },
    chapter: null,
    lastFigure: null,
    beats: Array.from({ length: Math.max(...PAPER_CHAPTERS.map((c) => c.beats.length)) }, () => ({
      shape: null,
      view: null,
      done: false,
    })),
    answers: PAPER_CHAPTERS.map((c) => ({ figure: c.figure, x: 0, z: 0, t: 0 })),
    answersLeft: 0,
    answerT: 0,
    answerSide: 1,
    summoned: [],
    unsubscribe: [],
  };
  states.set(b, st);
  st.unsubscribe.push(
    onWord(game, (g) => {
      if (g.boss === b) strikeOut(g, b, st);
    }),
    onSpell(game, (g, _word, strength) => {
      if (g.boss !== b || !awake(g, b)) return;
      if (st.bonusT > 0) tear(g, b, R.lost.spellFrac * b.maxHp, 1, 'lostPlace');
      if (strength >= CHANT) tear(g, b, (oneVoice(g) ? R.chant.alone : R.chant.frac) * b.maxHp, 1, 'chant');
    })
  );
  return b;
}

// ---------------------------------------------------------------- small helpers

function oneVoice(game: Game): boolean {
  const { heroes } = game;
  for (let i = 1; i < heroes.length; i++) if (heroes[i]!.element !== heroes[0]!.element) return false;
  return true;
}

function awake(game: Game, b: BossState): boolean {
  return game.mode === 'playing' && b.state !== 'purified' && b.state !== 'dead';
}

function say(game: Game, b: BossState, name: SfxName, gain: number, pitch: number): void {
  sfx(game, name, b.x, b.z, gain, pitch);
}

function burstAt(game: Game, name: VfxName, x: number, z: number, up: number, radius: number, color?: number): void {
  game.vfx.burst(name, game.tmpVec.set(x, game.world.heightAt(x, z) + up, z), { radius, color });
}

function restAnim(b: BossState): void {
  b.anim.name = null;
  b.anim.seq++;
}

function warn(game: Game, shape: TelegraphShape): TelegraphView {
  const v = game.vfx.telegraph(shape, true);
  v.setProgress(0);
  return v;
}

/** Health he loses to his own story: exact, and never the last of it. */
function tear(game: Game, b: ReaderBoss, amount: number, floor: number, source: string): void {
  const actual = Math.min(amount, b.hp - floor);
  if (actual <= 0) return;
  b.hp -= actual;
  addDamageStat(game, source, actual);
  flashEnemy(b, 0xfff3c4);
  game.tmpVec.set(b.x, game.world.heightAt(b.x, b.z) + b.height * 0.8, b.z);
  showDamageNumber(game, game.tmpVec, `${Math.round(actual)}`, 'crit');
}

function touches(h: HeroState, s: TelegraphShape): boolean {
  const hr = h.radius * 0.5;
  if (s.kind === 'line') return onLine(h.x, h.z, hr, s.x, s.z, s.dir, 0, s.length, s.width / 2);
  const d = dist(h.x, h.z, s.x, s.z);
  if (s.kind === 'circle') return d <= s.radius + hr;
  if (s.kind === 'ring') return d >= s.inner - hr && d <= s.outer + hr;
  const slack = d > hr ? Math.asin(Math.min(1, hr / d)) : Math.PI;
  return d <= s.radius + hr && Math.abs(angleDiff(yawFromDir(h.x - s.x, h.z - s.z), s.dir)) <= s.angle / 2 + slack;
}

function hurt(
  game: Game,
  b: BossState,
  damage: number,
  source: string,
  knockback: number,
  dirX: number,
  dirZ: number
): HeroDamageResult {
  const l = Math.hypot(dirX, dirZ) || 1;
  return damageHero(game, game.activeHero(), damage, source, {
    dirX: dirX / l,
    dirZ: dirZ / l,
    knockback,
    attackerId: b.id,
  });
}

function anyBusy(st: ReaderState): boolean {
  for (let i = 0; i < st.words.length; i++) if (st.words[i]!.active && st.words[i]!.busy) return true;
  return false;
}

/** Nothing of his is announced or under way. */
function atRest(b: ReaderBoss, st: ReaderState): boolean {
  return b.state === 'idle' && b.reading.state === 'none' && !b.chapter && !anyBusy(st) && st.quietT <= 0;
}

// ---------------------------------------------------------------- floating

const DETOURS = [0, 0.7, -0.7, 1.4, -1.4, 2.2, -2.2, Math.PI];

/** Floats one step towards mx, mz, or the nearest way round what blocks it. */
function glide(game: Game, b: BossState, st: ReaderState, mx: number, mz: number, step: number): void {
  if (Math.hypot(mx, mz) < 1e-4) return;
  const want = Math.atan2(mx, mz);
  for (let i = 0; i < DETOURS.length; i++) {
    const a = want + DETOURS[i]! * st.drift;
    game.moveEntity(b.x, b.z, Math.sin(a) * step, Math.cos(a) * step, b.radius);
    if (dist(game.moveResX, game.moveResZ, b.x, b.z) < step * 0.5) continue;
    b.x = game.moveResX;
    b.z = game.moveResZ;
    // Keeps going round the same side instead of turning back and forth.
    if (i > 2) st.drift *= -1;
    return;
  }
}

function float(game: Game, b: ReaderBoss, st: ReaderState, dt: number): void {
  const h = game.activeHero();
  const dx = h.x - b.x;
  const dz = h.z - b.z;
  const d = Math.hypot(dx, dz) || 1;
  b.yaw = approachAngle(b.yaw, yawFromDir(dx, dz), 2 * dt);
  let mx = (-dz / d) * st.drift;
  let mz = (dx / d) * st.drift;
  let speed = b.speed * 0.6;
  if (d > R.keepMax || d < R.keepMin) {
    const way = d > R.keepMax ? 1 : -1;
    mx = (dx / d) * way + mx * 0.25;
    mz = (dz / d) * way + mz * 0.25;
    speed = b.speed * clamp(1 + (d - R.keepMax) / R.catchUp, 1, 1.5);
  }
  const cx = b.hall.x - b.x;
  const cz = b.hall.z - b.z;
  const c = Math.hypot(cx, cz);
  if (c > b.hall.radius - R.rimMargin) {
    const pull = Math.max(0, -(mx * cx + mz * cz) / c) + 0.4;
    mx += (cx / c) * pull;
    mz += (cz / c) * pull;
  }
  glide(game, b, st, mx, mz, speed * dt);
}

// ---------------------------------------------------------------- the reading

function startReading(game: Game, b: ReaderBoss, st: ReaderState): void {
  const { reading } = b;
  const count = b.phase === 3 ? R.reading.phase3Words : R.reading.words;
  st.clock = 0;
  st.chapters = 0;
  reading.state = 'open';
  reading.index = 0;
  reading.t = 0;
  reading.words.length = 0;
  let last = -1;
  for (let i = 0; i < count; i++) {
    const slot = st.slots[i]!;
    // Stepping past the last one draws evenly from the other four.
    const pick = last < 0 ? Math.floor(st.rng() * 5) : (last + 1 + Math.floor(st.rng() * 4)) % 5;
    last = pick;
    slot.word = ELEMENTS[pick]!;
    slot.struck = false;
    slot.spoken = false;
    reading.words.push(slot);
  }
  // One element alone sets off nothing: only the tide and the lecterns let such a team write.
  if (b.phase >= 2 || oneVoice(game)) startTide(game);
  b.attackKind = 'reading';
  b.attackSeq++;
  setAnim(b.anim, 'windup', 0.8);
  burstAt(game, 'pageBurst', b.x, b.z, 2.4, 2);
  say(game, b, 'wordRead', 0.6, 1);
}

function nextWord(reading: ReaderReading): number {
  for (let i = 0; i < reading.words.length; i++) {
    if (!reading.words[i]!.struck && !reading.words[i]!.spoken) return i;
  }
  return reading.words.length;
}

function updateReading(game: Game, b: ReaderBoss, st: ReaderState, dt: number): void {
  const { reading } = b;
  if (reading.state === 'none') return;
  const before = reading.t;
  reading.t += dt;
  if (reading.state === 'open') {
    for (let i = 0; i < reading.words.length; i++) {
      const w = reading.words[i]!;
      const at = wordDue(b.phase, i) - R.reading.warn - 1e-6;
      if (!w.struck && !w.spoken && before < at && reading.t >= at) announce(game, b, st, i);
    }
    return;
  }
  if (!anyBusy(st)) closeReading(b);
}

function closeReading(b: ReaderBoss): void {
  b.reading.state = 'none';
  b.reading.words.length = 0;
  b.reading.index = 0;
  if (b.attackKind === 'reading') b.attackKind = null;
}

/** One of his words is settled. When none is left he either lost his place or has read to the end. */
function settle(game: Game, b: ReaderBoss, st: ReaderState): void {
  const { reading } = b;
  reading.index = nextWord(reading);
  if (reading.index < reading.words.length) return;
  let spoken = false;
  for (let i = 0; i < reading.words.length; i++) spoken ||= reading.words[i]!.spoken;
  if (spoken) reading.state = 'read';
  else losePlace(game, b, st);
}

function strikeOut(game: Game, b: ReaderBoss, st: ReaderState): void {
  const { reading } = b;
  if (reading.state !== 'open' || st.wordGuard > 0 || !awake(game, b)) return;
  st.wordGuard = SAME_BLOW;
  const i = reading.index;
  reading.words[i]!.struck = true;
  for (let k = 0; k < st.words.length; k++) {
    const e = st.words[k]!;
    if (e.active && e.state === 'warn' && e.slot === i) endWord(e);
  }
  say(game, b, 'strikeOut', 0.8, 0.9 + i * 0.12);
  settle(game, b, st);
}

function losePlace(game: Game, b: ReaderBoss, st: ReaderState): void {
  clearAttack(game, b, st);
  closeReading(b);
  b.lost = true;
  b.eyes01 = 0.35;
  st.bonusT = R.lost.bonusTime;
  b.state = 'stunned';
  b.stunT = R.lost.stun;
  b.stateT = 0;
  setAnim(b.anim, 'stun', R.lost.stun);
  burstAt(game, 'pageBurst', b.x, b.z, 2, 4.5);
  burstAt(game, 'lightBurst', b.x, b.z, 2.6, 4, 0xfff3c4);
  say(game, b, 'bossRoar', 0.4, 1.5);
  game.shake(0.4);
  game.stage?.punchZoom(0.14);
  game.tmpVec.set(b.x, game.world.heightAt(b.x, b.z) + b.height * 0.85, b.z);
  showDamageNumber(game, game.tmpVec, 'LOST HIS PLACE', 'crit');
  if (b.phase < 3) return;
  st.answersLeft = st.answers.length;
  st.answerT = R.answer.gap;
}

// ---------------------------------------------------------------- words coming true

function endWord(e: WordState): void {
  for (let i = 0; i < e.views.length; i++) e.views[i]?.destroy();
  e.views.length = 0;
  e.active = false;
  e.busy = false;
}

function dropView(e: WordState, i: number): void {
  e.views[i]?.destroy();
  e.views[i] = null;
}

function announce(game: Game, b: ReaderBoss, st: ReaderState, slot: number): void {
  const e = st.words[slot]!;
  const h = game.activeHero();
  endWord(e);
  e.active = true;
  e.busy = true;
  e.done = false;
  e.word = b.reading.words[slot]!.word;
  e.slot = slot;
  e.state = 'warn';
  e.t = 0;
  e.x = b.x;
  e.z = b.z;
  e.front = 0;
  e.reach = 0;
  e.gap = 0;
  e.hitCd = 0;
  e.spares = 0;
  e.spotCount = 0;
  e.dir = yawFromDir(h.x - b.x, h.z - b.z);
  PLACE[e.word](game, b, st, e, h);
  setAnim(b.anim, 'cast', R.reading.warn);
  say(game, b, 'wordRead', 0.8, 0.9 + slot * 0.06);
}

function placeFire(game: Game, _b: ReaderBoss, st: ReaderState, e: WordState, h: HeroState): void {
  const F = R.words.fire;
  const turn = st.rng() * Math.PI * 2;
  e.spotCount = F.circles;
  for (let i = 0; i < F.circles; i++) {
    const spot = e.spots[i]!;
    spot.struck = false;
    if (i === 0) {
      spot.x = h.x;
      spot.z = h.z;
    } else {
      const a = turn + (i / (F.circles - 1)) * Math.PI * 2;
      const r = F.near + (F.far - F.near) * st.rng();
      game.moveEntity(h.x, h.z, Math.sin(a) * r, Math.cos(a) * r, 0.3);
      spot.x = game.moveResX;
      spot.z = game.moveResZ;
    }
    e.views.push(warn(game, { kind: 'circle', x: spot.x, z: spot.z, radius: F.radius }));
  }
}

function placeWater(game: Game, b: ReaderBoss, st: ReaderState, e: WordState, h: HeroState): void {
  const W = R.words.water;
  const { hall } = b;
  const ux = Math.sin(e.dir);
  const uz = Math.cos(e.dir);
  const along = (h.x - hall.x) * ux + (h.z - hall.z) * uz;
  const side = (h.x - hall.x) * uz - (h.z - hall.z) * ux;
  const from = Math.max(-hall.radius, along - W.startBack);
  e.x = hall.x + ux * from;
  e.z = hall.z + uz * from;
  e.reach = hall.radius - from;
  // The gap must be inside the hall where the wave meets the hero.
  const room = Math.max(0, Math.sqrt(Math.max(0, hall.radius * hall.radius - along * along)) - W.gap / 2);
  const off = W.gapMin + (W.gapMax - W.gapMin) * st.rng();
  const sign = st.rng() < 0.5 ? 1 : -1;
  e.gap = clamp(Math.abs(side + off * sign) <= room ? side + off * sign : side - off * sign, -room, room);
  for (let k = -1; k <= 1; k += 2) {
    const edge = e.gap + (k * W.gap) / 2;
    const width = hall.radius - k * edge;
    if (width < 0.2) continue;
    const mid = edge + (k * width) / 2;
    e.views.push(
      warn(game, { kind: 'line', x: e.x + uz * mid, z: e.z - ux * mid, dir: e.dir, length: e.reach, width })
    );
  }
}

function placeWind(game: Game, b: ReaderBoss, _st: ReaderState, e: WordState): void {
  const W = R.words.wind;
  e.reach = W.reach;
  e.front = W.from;
  e.views.push(warn(game, { kind: 'ring', x: b.x, z: b.z, inner: W.from, outer: W.reach }));
}

function placeLight(game: Game, b: ReaderBoss, st: ReaderState, e: WordState): void {
  const L = R.words.light;
  e.spin = st.rng() < 0.5 ? 1 : -1;
  e.dir -= L.behind * e.spin;
  for (let i = 0; i < L.beams; i++) {
    const dir = e.dir + (i / L.beams) * Math.PI * 2;
    e.views.push(warn(game, { kind: 'line', x: b.x, z: b.z, dir, length: L.length, width: L.width }));
  }
}

function placeEarth(game: Game, b: ReaderBoss, _st: ReaderState, e: WordState, h: HeroState): void {
  const E = R.words.earth;
  const first = Math.max(E.radius, dist(h.x, h.z, b.x, b.z) - ((E.columns - 1) / 2) * E.step);
  e.spotCount = E.columns;
  for (let i = 0; i < E.columns; i++) {
    const spot = e.spots[i]!;
    spot.struck = false;
    spot.x = b.x + Math.sin(e.dir) * (first + i * E.step);
    spot.z = b.z + Math.cos(e.dir) * (first + i * E.step);
    e.views.push(warn(game, { kind: 'circle', x: spot.x, z: spot.z, radius: E.radius }));
  }
}

const PLACE: Record<Element, (game: Game, b: ReaderBoss, st: ReaderState, e: WordState, h: HeroState) => void> = {
  fire: placeFire,
  water: placeWater,
  wind: placeWind,
  light: placeLight,
  earth: placeEarth,
};

/** A word hits the hero; the last one of a reading leaves a familiar that stood well on its feet. */
function wordHurt(
  game: Game,
  b: ReaderBoss,
  e: WordState,
  damage: number,
  knockback: number,
  dirX: number,
  dirZ: number
): HeroDamageResult {
  const h = game.activeHero();
  const spared = (e.spares & (1 << game.activeIndex)) !== 0;
  const amount = spared ? Math.min(damage, Math.max(0.01, h.hp - 1)) : damage;
  return hurt(game, b, amount, SOURCES[e.word], knockback, dirX, dirZ);
}

function comeTrue(game: Game, b: ReaderBoss, st: ReaderState, e: WordState): void {
  const h = game.activeHero();
  e.state = 'live';
  e.t = 0;
  if (e.slot === b.reading.words.length - 1) {
    for (let i = 0; i < game.heroes.length; i++) {
      const hero = game.heroes[i]!;
      if (hero.hp > hero.maxHp * R.reading.mercyFrac) e.spares |= 1 << i;
    }
  }
  b.reading.words[e.slot]!.spoken = true;
  settle(game, b, st);
  // Columns are still coming; everything else has shown its place.
  if (e.word !== 'earth') for (let i = 0; i < e.views.length; i++) dropView(e, i);
  if (e.word === 'water') {
    e.ahead = (h.x - e.x) * Math.sin(e.dir) + (h.z - e.z) * Math.cos(e.dir) > 0;
    say(game, b, 'waterBurst', 0.9, 0.7);
  } else if (e.word === 'wind') {
    e.ahead = dist(h.x, h.z, e.x, e.z) > e.front;
    burstAt(game, 'windBurst', e.x, e.z, 0.6, 5);
    say(game, b, 'windCast', 0.9, 0.8);
  } else if (e.word === 'light') {
    say(game, b, 'lightBurst', 0.8, 0.8);
  }
}

function burn(game: Game, b: ReaderBoss, e: WordState): void {
  const F = R.words.fire;
  const h = game.activeHero();
  for (let i = 0; i < e.spotCount; i++) {
    const spot = e.spots[i]!;
    spot.struck = true;
    burstAt(game, 'fireBurst', spot.x, spot.z, 0.2, F.radius);
    if (e.done || h.down || dist(h.x, h.z, spot.x, spot.z) > F.radius + h.radius * 0.5) continue;
    e.done = true;
    wordHurt(game, b, e, F.damage, F.knockback, h.x - spot.x, h.z - spot.z);
  }
  sfx(game, 'fireBurst', e.spots[0]!.x, e.spots[0]!.z, 0.8, 0.85);
  game.shake(0.25);
  e.busy = false;
}

function roll(game: Game, b: ReaderBoss, e: WordState, dt: number): void {
  const W = R.words.water;
  const h = game.activeHero();
  const ux = Math.sin(e.dir);
  const uz = Math.cos(e.dir);
  e.front = Math.min(e.reach, e.front + W.speed * dt);
  const along = (h.x - e.x) * ux + (h.z - e.z) * uz;
  const side = (h.x - e.x) * uz - (h.z - e.z) * ux;
  if (e.ahead && along <= e.front) {
    e.ahead = false;
    if (!h.down && Math.abs(side - e.gap) > W.gap / 2) wordHurt(game, b, e, W.damage, W.knockback, ux, uz);
  }
  e.busy = e.ahead && e.front < e.reach;
  if (e.front >= e.reach) endWord(e);
}

function blow(game: Game, b: ReaderBoss, e: WordState, dt: number): void {
  const W = R.words.wind;
  const h = game.activeHero();
  const dx = h.x - e.x;
  const dz = h.z - e.z;
  e.front = Math.min(e.reach, e.front + W.speed * dt);
  if (e.ahead && Math.hypot(dx, dz) <= e.front) {
    e.ahead = false;
    if (!h.down) wordHurt(game, b, e, W.damage, W.knockback, dx, dz);
  }
  if (e.t < W.pushTime) {
    const ox = h.x - b.hall.x;
    const oz = h.z - b.hall.z;
    const l = Math.hypot(ox, oz);
    if (!h.down && l > 1e-3) {
      const step = W.push * dt;
      game.moveEntity(h.x, h.z, (ox / l) * step, (oz / l) * step, h.radius);
      h.x = game.moveResX;
      h.z = game.moveResZ;
    }
    return;
  }
  endWord(e);
}

function shine(game: Game, b: ReaderBoss, e: WordState, dt: number): void {
  const L = R.words.light;
  const h = game.activeHero();
  e.dir += L.turn * e.spin * dt;
  if (e.hitCd > 0) e.hitCd -= dt;
  if (e.t >= L.time) {
    endWord(e);
    return;
  }
  if (e.hitCd > 1e-6 || h.down) return;
  for (let i = 0; i < L.beams; i++) {
    const dir = e.dir + (i / L.beams) * Math.PI * 2;
    if (!onLine(h.x, h.z, h.radius * 0.5, e.x, e.z, dir, 0, L.length, L.width / 2)) continue;
    const result = wordHurt(game, b, e, L.damage, 0, Math.sin(dir), Math.cos(dir));
    // Who dodges through a beam is through it; who is still safe from the last blow is not.
    if (result !== 'immune') e.hitCd = L.hitEvery;
    return;
  }
}

function raise(game: Game, b: ReaderBoss, e: WordState): void {
  const E = R.words.earth;
  const h = game.activeHero();
  for (let i = 0; i < e.spotCount; i++) {
    const spot = e.spots[i]!;
    if (spot.struck || e.t + 1e-6 < i * E.gap) continue;
    spot.struck = true;
    dropView(e, i);
    burstAt(game, 'earthBurst', spot.x, spot.z, 0.3, E.radius);
    sfx(game, 'earthSlam', spot.x, spot.z, 0.5, 0.9 + i * 0.06);
    if (e.done || h.down || dist(h.x, h.z, spot.x, spot.z) > E.radius + h.radius * 0.5) continue;
    e.done = true;
    wordHurt(game, b, e, E.damage, E.knockback, h.x - spot.x, h.z - spot.z);
  }
  e.busy = e.t + 1e-6 < (e.spotCount - 1) * E.gap;
}

/** Burnt spots and columns stay to be seen a moment longer. */
const AFTERGLOW = 1.2;

function updateWords(game: Game, b: ReaderBoss, st: ReaderState, dt: number): void {
  const wasBusy = anyBusy(st);
  for (let k = 0; k < st.words.length; k++) {
    const e = st.words[k]!;
    if (!e.active) continue;
    e.t += dt;
    if (e.state === 'warn') {
      const gap = e.word === 'earth' ? R.words.earth.gap : 0;
      for (let i = 0; i < e.views.length; i++) {
        e.views[i]?.setProgress(clamp(e.t / (R.reading.warn + i * gap), 0, 1));
      }
      if (e.t + 1e-6 < R.reading.warn) continue;
      comeTrue(game, b, st, e);
      if (e.word === 'fire') burn(game, b, e);
      else if (e.word === 'earth') raise(game, b, e);
      continue;
    }
    if (e.word === 'water') roll(game, b, e, dt);
    else if (e.word === 'wind') blow(game, b, e, dt);
    else if (e.word === 'light') shine(game, b, e, dt);
    else {
      if (e.word === 'earth' && e.busy) {
        const { gap } = R.words.earth;
        for (let i = 1; i < e.views.length; i++) {
          e.views[i]?.setProgress(clamp((R.reading.warn + e.t) / (R.reading.warn + i * gap), 0, 1));
        }
        raise(game, b, e);
      }
      if (e.t >= AFTERGLOW) endWord(e);
    }
  }
  if (wasBusy && !anyBusy(st)) st.quietT = Math.max(st.quietT, gapOf(b));
}

/** He keeps his place while a word is about to come true and while his beams turn around him. */
function rooted(st: ReaderState): boolean {
  for (let i = 0; i < st.words.length; i++) {
    const e = st.words[i]!;
    if (e.active && (e.state === 'warn' || e.word === 'light')) return true;
  }
  return false;
}

// ---------------------------------------------------------------- his own blows

const ATTACKS: readonly AttackKind[] = ['fan', 'slam', 'inkLine'];

/** By weight, and never the same one twice in a row. */
function chooseAttack(st: ReaderState, d: number): AttackKind {
  const odds = d <= R.fan.radius ? R.odds.near : R.odds.far;
  let sum = 0;
  for (let i = 0; i < ATTACKS.length; i++) if (ATTACKS[i] !== st.lastAttack) sum += odds[ATTACKS[i]!];
  let roll = st.rng() * sum;
  let pick: AttackKind = st.lastAttack === 'slam' ? 'inkLine' : 'slam';
  for (let i = 0; i < ATTACKS.length; i++) {
    const kind = ATTACKS[i]!;
    if (kind === st.lastAttack || odds[kind] <= 0) continue;
    pick = kind;
    roll -= odds[kind];
    if (roll < 0) break;
  }
  st.lastAttack = pick;
  return pick;
}

function startAttack(game: Game, b: ReaderBoss, st: ReaderState): void {
  const h = game.activeHero();
  const d = dist(h.x, h.z, b.x, b.z);
  const kind = chooseAttack(st, d);
  const dir = yawFromDir(h.x - b.x, h.z - b.z);
  const { x, z } = b;
  clearAttack(game, b, st);
  b.state = 'telegraph';
  b.attackKind = kind;
  b.attackT = 0;
  b.attackSeq++;
  b.attackCount++;
  b.attackDir = dir;
  b.yaw = dir;
  b.attackDur = R[kind].telegraph;
  if (kind === 'slam') {
    const reach = Math.min(d, R.slam.reach);
    b.attackX = x + Math.sin(dir) * reach;
    b.attackZ = z + Math.cos(dir) * reach;
    st.attackShape = { kind: 'circle', x: b.attackX, z: b.attackZ, radius: R.slam.radius };
    setAnim(b.anim, 'attack1', b.attackDur);
  } else if (kind === 'fan') {
    st.attackShape = { kind: 'cone', x, z, dir, radius: R.fan.radius, angle: R.fan.angle };
    setAnim(b.anim, 'attack2', b.attackDur);
  } else {
    st.attackShape = { kind: 'line', x, z, dir, length: R.inkLine.length, width: R.inkLine.width };
    setAnim(b.anim, 'attack3', b.attackDur);
  }
  b.telegraph = warn(game, st.attackShape);
  say(game, b, 'warn', 0.6, 0.9);
}

/** Takes the red pen and crosses out the whole hall but for one line. */
function startPage(game: Game, b: ReaderBoss, st: ReaderState, pen: PenRule): void {
  clearAttack(game, b, st);
  st.sincePage = 0;
  b.state = 'telegraph';
  b.attackKind = 'redPage';
  b.attackT = 0;
  b.attackSeq++;
  b.attackCount++;
  b.attackDur = SECOND_READER_TUNING.page.time;
  setAnim(b.anim, 'cast', b.attackDur);
  burstAt(game, 'pageBurst', b.x, b.z, 2.4, 3);
  say(game, b, 'wordRead', 0.9, 0.7);
  pen.openPage(game, b);
}

function updatePage(game: Game, b: ReaderBoss, st: ReaderState, dt: number): void {
  const result = penOf(game)?.runPage(game, b, dt);
  if (result === null) return;
  b.attackKind = null;
  restAnim(b);
  if (result !== 'turned' || !awake(game, b)) {
    b.state = 'recovery';
    b.stateT = R.slam.recovery;
    return;
  }
  const { stun, bonus } = SECOND_READER_TUNING.page;
  b.lost = true;
  b.eyes01 = 0.35;
  st.bonusT = Math.max(st.bonusT, bonus);
  b.state = 'stunned';
  b.stunT = stun;
  b.stateT = 0;
  setAnim(b.anim, 'stun', stun);
  burstAt(game, 'lightBurst', b.x, b.z, 2.6, 4, 0xfff3c4);
  say(game, b, 'bossRoar', 0.4, 1.5);
  game.stage?.punchZoom(0.12);
  game.tmpVec.set(b.x, game.world.heightAt(b.x, b.z) + b.height * 0.85, b.z);
  showDamageNumber(game, game.tmpVec, 'WELL READ', 'crit');
}

function blowDamage(b: BossState, kind: AttackKind): number {
  return b.phase === 3 ? R[kind].phase3Damage : R[kind].damage;
}

function resolveAttack(game: Game, b: ReaderBoss, st: ReaderState): void {
  const kind = b.attackKind as AttackKind;
  const shape = st.attackShape!;
  const h = game.activeHero();
  clearAttack(game, b, st);
  if (!h.down && touches(h, shape)) {
    const line = kind === 'inkLine';
    const dirX = line ? Math.sin(b.attackDir) : h.x - shape.x;
    const dirZ = line ? Math.cos(b.attackDir) : h.z - shape.z;
    if (hurt(game, b, blowDamage(b, kind), READER_SOURCES[kind], R[kind].knockback, dirX, dirZ) === 'hit' && line) {
      wipeWord(game);
    }
  }
  const ux = Math.sin(b.attackDir);
  const uz = Math.cos(b.attackDir);
  if (kind === 'slam') {
    burstAt(game, 'pageBurst', shape.x, shape.z, 0.3, R.slam.radius);
    burstAt(game, 'dust', shape.x, shape.z, 0.2, R.slam.radius);
    say(game, b, 'earthSlam', 0.9, 0.85);
    game.shake(0.35);
    game.rule?.onHeavySlam?.(game, shape.x, shape.z, false);
  } else if (kind === 'fan') {
    burstAt(game, 'pageBurst', b.x + ux * 3.5, b.z + uz * 3.5, 1, 3.5);
    say(game, b, 'paperFold', 0.9, 0.8);
  } else {
    for (let at = 1; at < R.inkLine.length; at += 2.2) {
      burstAt(game, 'inkSplash', b.x + ux * at, b.z + uz * at, 0.1, R.inkLine.width / 2);
    }
    say(game, b, 'waterBurst', 0.7, 0.75);
  }
  b.state = 'recovery';
  b.stateT = R[kind].recovery;
  st.sincePage++;
  if (++st.blows >= R.breath.every) {
    st.blows = 0;
    st.quietT = b.stateT + R.breath.time;
  }
  b.attackKind = null;
  restAnim(b);
}

const READER_SOURCES: Record<AttackKind, string> = { slam: 'bookSlam', fan: 'pageFan', inkLine: 'inkLine' };

/** The rule with the red pen, which only the second journey has. */
function penOf(game: Game): PenRule | null {
  return game.rule && 'redPage' in game.rule ? (game.rule as PenRule) : null;
}

function clearAttack(game: Game, b: ReaderBoss, st: ReaderState): void {
  penOf(game)?.dropPage();
  cancelEnemyAttack(game, b);
  st.attackShape = null;
}

// ---------------------------------------------------------------- old chapters

/** The camera looks towards -z: this close to his x and at a smaller z, a figure stands behind him on the screen. */
const HIDES_WITHIN = 3;

function hiddenBy(b: BossState, x: number, z: number): boolean {
  return z < b.z && Math.abs(x - b.x) < HIDES_WITHIN;
}

/** On either side of the way to him, whichever his body does not cover. */
function placeFigure(game: Game, b: ReaderBoss, h: HeroState, f: ReaderChapter, stand: PaperChapter['stand']): void {
  const back = stand.from === 'back';
  const way = back ? h.yaw + Math.PI : yawFromDir(b.x - h.x, b.z - h.z);
  const a = way + stand.angle;
  game.moveEntity(h.x, h.z, Math.sin(a) * stand.dist, Math.cos(a) * stand.dist, 0.6);
  f.x = game.moveResX;
  f.z = game.moveResZ;
  if (back) return;
  const other = way - stand.angle;
  game.moveEntity(h.x, h.z, Math.sin(other) * stand.dist, Math.cos(other) * stand.dist, 0.6);
  const x = game.moveResX;
  const z = game.moveResZ;
  const hidden = hiddenBy(b, f.x, f.z);
  const wider = Math.abs(x - b.x) > Math.abs(f.x - b.x);
  if (hidden === hiddenBy(b, x, z) ? !wider : !hidden) return;
  f.x = x;
  f.z = z;
}

function openChapter(game: Game, b: ReaderBoss, st: ReaderState): boolean {
  const last = PAPER_CHAPTERS.findIndex((c) => c.figure === st.lastFigure);
  const n = PAPER_CHAPTERS.length;
  const pick = last < 0 ? Math.floor(st.rng() * n) : (last + 1 + Math.floor(st.rng() * (n - 1))) % n;
  const chapter = PAPER_CHAPTERS[pick]!;
  let dur = 0;
  for (const beat of chapter.beats) dur = Math.max(dur, beat.at + beat.warn);
  dur += R.oldChapter.fold;
  st.chapters++;
  // A late word may have eaten the time for it: then he skips the page rather than read over it.
  if (st.clock + dur > roundTime(b)) return false;
  const h = game.activeHero();
  const f = st.figure;
  f.figure = chapter.figure;
  placeFigure(game, b, h, f, chapter.stand);
  f.dir = yawFromDir(h.x - f.x, h.z - f.z);
  f.t = 0;
  f.dur = dur;
  st.chapter = chapter;
  st.lastFigure = chapter.figure;
  b.chapter = f;
  for (const beat of st.beats) beat.done = false;
  setAnim(b.anim, 'windup', 0.8);
  burstAt(game, 'pageBurst', f.x, f.z, 1, 2.6);
  sfx(game, 'paperFold', f.x, f.z, 0.9, 0.7);
  return true;
}

function landBeat(game: Game, b: ReaderBoss, beat: PaperBeat, shape: TelegraphShape): void {
  const h = game.activeHero();
  burstAt(game, 'pageBurst', shape.x, shape.z, 0.3, shape.kind === 'circle' ? shape.radius : 2.4);
  sfx(game, 'earthSlam', shape.x, shape.z, 0.6, 1.2);
  if (h.down || !touches(h, shape)) return;
  const line = shape.kind === 'line';
  hurt(
    game,
    b,
    beat.damage,
    'oldChapter',
    R.oldChapter.knockback,
    line ? Math.sin(shape.dir) : h.x - shape.x,
    line ? Math.cos(shape.dir) : h.z - shape.z
  );
}

function updateChapter(game: Game, b: ReaderBoss, st: ReaderState, dt: number): void {
  if (!b.chapter || !st.chapter) return;
  const f = b.chapter;
  f.t += dt;
  const { beats } = st.chapter;
  for (let i = 0; i < beats.length; i++) {
    const beat = beats[i]!;
    const s = st.beats[i]!;
    if (s.done || f.t + 1e-6 < beat.at) continue;
    if (!s.shape) {
      s.shape = beat.shape(b, game.activeHero());
      s.view = warn(game, s.shape);
    }
    s.view?.setProgress(clamp((f.t - beat.at) / beat.warn, 0, 1));
    if (f.t + 1e-6 < beat.at + beat.warn) continue;
    const { shape } = s;
    endBeat(s);
    landBeat(game, b, beat, shape);
  }
  if (f.t < f.dur) return;
  closeChapter(b, st);
  st.quietT = Math.max(st.quietT, gapOf(b));
}

function endBeat(s: BeatState): void {
  s.view?.destroy();
  s.view = null;
  s.shape = null;
  s.done = true;
}

function closeChapter(b: ReaderBoss, st: ReaderState): void {
  for (let i = 0; i < st.beats.length; i++) endBeat(st.beats[i]!);
  st.chapter = null;
  b.chapter = null;
}

// ---------------------------------------------------------------- the guardians answer

function updateAnswers(game: Game, b: ReaderBoss, st: ReaderState, dt: number): void {
  const A = R.answer;
  const { answer } = b;
  for (let i = 0; i < answer.length; i++) {
    const a = answer[i]!;
    const before = a.t;
    a.t += dt;
    if (before >= A.strikeAt || a.t < A.strikeAt) continue;
    tear(game, b, A.damageFrac * b.maxHp, A.floorFrac * b.maxHp, 'answer');
    burstAt(game, 'lightBurst', b.x, b.z, 2.4, 3, 0xffe2a0);
    say(game, b, 'hitHeavy', 0.8, 0.9);
    game.shake(0.2);
  }
  while (answer.length > 0 && answer[0]!.t >= A.stay) answer.shift();
  if (st.answersLeft <= 0) return;
  st.answerT += dt;
  if (st.answerT + 1e-6 < A.gap) return;
  st.answerT = Math.max(0, st.answerT - A.gap);
  const next = st.answers[st.answers.length - st.answersLeft]!;
  st.answersLeft--;
  const h = game.activeHero();
  // Left and right of the hero in turn, each a little further back.
  st.answerSide *= -1;
  const to = yawFromDir(b.x - h.x, b.z - h.z) + st.answerSide * (1.1 + answer.length * 0.35);
  game.moveEntity(h.x, h.z, Math.sin(to) * A.beside, Math.cos(to) * A.beside, 0.6);
  next.x = game.moveResX;
  next.z = game.moveResZ;
  next.t = 0;
  answer.push(next);
  burstAt(game, 'lightBurst', next.x, next.z, 1.2, 2, 0xffe2a0);
  sfx(game, 'guardianAnswer', next.x, next.z, 0.9, 0.9 + (st.answers.length - st.answersLeft) * 0.05);
}

// ---------------------------------------------------------------- phases and Foldwings

function summonFoldwings(game: Game, b: ReaderBoss, st: ReaderState, count: number): void {
  game.maxTokens = Math.max(game.maxTokens, R.foldwings.atOnce);
  for (let i = 0; i < count; i++) {
    const a = b.yaw + Math.PI + (i % 2 === 0 ? -1 : 1) * (0.8 + 0.7 * Math.floor(i / 2));
    game.moveEntity(b.x, b.z, Math.sin(a) * 6, Math.cos(a) * 6, 0.6);
    const crane = game.spawnEnemy('foldwing', game.moveResX, game.moveResZ);
    setBladeDamage(game, crane, R.foldwings.bladeDamage);
    st.summoned.push(crane.id);
  }
}

function clearSummoned(game: Game, st: ReaderState): void {
  for (let i = game.enemies.length - 1; i >= 0; i--) {
    const e = game.enemies[i]!;
    if (e.isBoss || !st.summoned.includes(e.id)) continue;
    cancelEnemyAttack(game, e);
    e.state = 'dead';
    game.enemies.splice(i, 1);
  }
  st.summoned.length = 0;
}

function roundTime(b: BossState): number {
  return b.phase === 3 ? R.reading.phase3Interval : R.reading.interval;
}

/** A reading, a chapter and his search for his place are played to their end before the next phase begins. */
function checkPhase(game: Game, b: ReaderBoss, st: ReaderState): void {
  if (b.hp <= 0 || b.phase === 3 || b.reading.state !== 'none' || b.chapter || anyBusy(st)) return;
  if (b.state !== 'idle' && b.state !== 'recovery' && b.state !== 'telegraph') return;
  if (b.hp / b.maxHp <= (b.phase === 1 ? R.phase2At : R.phase3At)) startPhase(game, b, st, b.phase === 1 ? 2 : 3);
}

function startPhase(game: Game, b: ReaderBoss, st: ReaderState, phase: 2 | 3): void {
  clearAttack(game, b, st);
  b.phase = phase;
  b.state = 'phase';
  b.stateT = R.transitionTime;
  b.invulnT = R.transitionTime + 0.2;
  b.attackKind = 'phaseChange';
  b.attackSeq++;
  setAnim(b.anim, 'windup', 0.8);
  say(game, b, 'bossPhase', 1, 1);
  game.shake(0.5);
  game.slowmoT = Math.max(game.slowmoT, R.phaseSlowmo);
  flashEnemy(b, 0xffffff);
  game.stage?.punchZoom(0.2);
  burstAt(game, 'pageBurst', b.x, b.z, 2.4, 6);
  burstAt(game, 'lightBurst', b.x, b.z, 2.6, 6, 0xbfeee6);
  // The new part begins with a reading.
  st.chapters = Infinity;
  st.clock = roundTime(b) - R.phaseReading;
  summonFoldwings(game, b, st, phase === 2 ? R.foldwings.count : R.foldwings.phase3Count);
}

// ---------------------------------------------------------------- every step

function backToIdle(game: Game, b: ReaderBoss, st: ReaderState): void {
  releaseToken(game, b);
  b.state = 'idle';
  b.attackKind = null;
  st.quietT = Math.max(st.quietT, gapOf(b));
  restAnim(b);
}

function tickTimers(b: ReaderBoss, st: ReaderState, dt: number): void {
  if (b.invulnT > 0) b.invulnT = Math.max(0, b.invulnT - dt);
  if (st.wordGuard > 0) st.wordGuard -= dt;
  if (st.quietT > 0) st.quietT -= dt;
  if (st.bonusT > 0) {
    st.bonusT -= dt;
    if (st.bonusT <= 0) {
      b.lost = false;
      b.eyes01 = 0;
    }
  }
  if (b.state !== 'phase') st.clock += dt;
}

function update(game: Game, boss: BossState, dt: number): void {
  const b = boss as ReaderBoss;
  const st = states.get(b);
  if (!st || b.state === 'purified' || b.state === 'dead') return;
  b.vx = 0;
  b.vz = 0;
  if (b.state === 'spawn' || b.state === 'circle') {
    if (b.invulnT > 0) b.invulnT = Math.max(0, b.invulnT - dt);
    if (b.graceT <= 0) backToIdle(game, b, st);
    return;
  }
  tickTimers(b, st, dt);
  updateWords(game, b, st, dt);
  updateReading(game, b, st, dt);
  updateChapter(game, b, st, dt);
  updateAnswers(game, b, st, dt);
  checkPhase(game, b, st);
  switch (b.state) {
    case 'phase':
      b.stateT -= dt;
      if (b.stateT <= 0) backToIdle(game, b, st);
      return;
    case 'stunned':
      b.stunT -= dt;
      if (b.stunT <= 0) {
        b.stunT = 0;
        backToIdle(game, b, st);
      }
      return;
    case 'telegraph':
      if (b.attackKind === 'redPage') {
        updatePage(game, b, st, dt);
        return;
      }
      b.attackT += dt;
      b.telegraph?.setProgress(Math.min(1, b.attackT / b.attackDur));
      if (b.attackT + 1e-6 >= b.attackDur) resolveAttack(game, b, st);
      return;
    case 'recovery':
      b.stateT -= dt;
      if (b.stateT <= 0) backToIdle(game, b, st);
      return;
  }
  if (!rooted(st)) float(game, b, st, dt);
  if (atRest(b, st)) begin(game, b, st);
}

/** Seconds into the round at which he tells the next old chapter. */
function nextChapter(b: ReaderBoss, st: ReaderState): number {
  if (b.phase === 1 || st.chapters > (b.phase === 3 ? 1 : 0)) return Infinity;
  return st.chapters === 0 ? R.oldChapter.at : R.oldChapter.again;
}

/** The next thing on the clock, if its time has come. */
function begin(game: Game, b: ReaderBoss, st: ReaderState): void {
  const round = roundTime(b);
  if (st.clock >= round) {
    startReading(game, b, st);
    return;
  }
  while (st.clock >= nextChapter(b, st)) if (openChapter(game, b, st)) return;
  // Only what is over before the next thing begins.
  const free = Math.min(nextChapter(b, st), round) - st.clock;
  const pen = penOf(game);
  if (
    pen &&
    st.sincePage >= SECOND_READER_TUNING.page.every &&
    free >= SECOND_READER_TUNING.page.time + R.slam.recovery + gapOf(b)
  ) {
    startPage(game, b, st, pen);
    return;
  }
  if (free >= R.slam.telegraph + R.slam.recovery + gapOf(b)) startAttack(game, b, st);
}

function clearAll(game: Game, b: ReaderBoss): void {
  const st = states.get(b);
  if (!st) return;
  clearAttack(game, b, st);
  releaseToken(game, b);
  for (let i = 0; i < st.words.length; i++) endWord(st.words[i]!);
  closeReading(b);
  closeChapter(b, st);
  clearSummoned(game, st);
  game.maxTokens = tokensForStage(game.stageDef, game.islet);
  st.answersLeft = 0;
  b.answer.length = 0;
  st.bonusT = 0;
  b.lost = false;
  b.stunT = 0;
  endTide(game);
  for (const off of st.unsubscribe) off();
  st.unsubscribe.length = 0;
}

export const READER: BossDef = {
  id: 'reader',
  name: 'Reader',
  subtitle: 'Strike out his words to wake him',
  portrait: './ui/reader.webp',
  steadfast: true,
  create,
  update,
  damageFactor(_game: Game, b: BossState): number {
    return (states.get(b)?.bonusT ?? 0) > 0 ? R.lost.bonusFactor : 1;
  },
  startPhase(game: Game, b: BossState): void {
    const st = states.get(b);
    if (st && b.state !== 'purified' && b.state !== 'dead') checkPhase(game, b as ReaderBoss, st);
  },
  onFreed(game: Game, b: BossState): void {
    clearAll(game, b as ReaderBoss);
    (b as ReaderBoss).eyes01 = 1;
    (b as ReaderBoss).book01 = 1;
  },
  dispose(game: Game): void {
    const b = readerOf(game);
    if (b) clearAll(game, b);
  },
};

export const SECOND_READER: BossDef = {
  ...READER,
  subtitle: 'He has found the red pen',
  create(game, x, z) {
    const b = create(game, x, z);
    b.maxHp = b.hp = Math.round(b.maxHp * SECOND_READER_TUNING.hpMul);
    return b;
  },
};
