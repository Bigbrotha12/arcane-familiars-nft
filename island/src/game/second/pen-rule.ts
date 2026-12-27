import type { Element, TelegraphView } from '../../core/contracts.ts';
import type { ReaderBoss } from '../archive/reader.ts';
import { ArchiveRuleImpl } from '../archive/rule.ts';
import type { Word, WordSource } from '../archive/shared.ts';
import { damageEnemy, damageHero, sfx, showDamageNumber } from '../combat.ts';
import type { EnemyState, HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import type { HitInfo } from '../stages/types.ts';
import { clamp, mulberry32, yawFromDir } from '../util.ts';
import { PEN, SECOND_READER_TUNING } from './tuning.ts';

export const PEN_HINTS = [
  'The one crossed out hits for half and writes no words. Lead with another',
  'End a spell with the underlined word and the red pen runs dry',
  'The pen strikes foes too: stand so that its line runs through them',
] as const;

export interface RedPen {
  /** 'aim': the line is marked. 'write': the ink runs along it. 'dry': it has just written. 'page': the Reader holds it. */
  state: 'away' | 'hover' | 'aim' | 'write' | 'dry' | 'page';
  /** Seconds in this state. */
  t: number;
  x: number;
  z: number;
  /** The line, from its start. */
  lineX: number;
  lineZ: number;
  dir: number;
  length: number;
  /** Goes up by one with every line. */
  seq: number;
}

/** The page the Reader crosses out: everything but one golden line across the hall. */
export interface RedPage {
  active: boolean;
  t: number;
  x: number;
  z: number;
  /** The way the lines run. */
  dir: number;
  /** The middle of the golden line, in metres to the side: along (cos dir, -sin dir). */
  lane: number;
  half: number;
}

/** How far a place lies along a direction and to its side. */
function across(p: { x: number; z: number }, x: number, z: number, dir: number): { along: number; side: number } {
  const ux = Math.sin(dir);
  const uz = Math.cos(dir);
  return { along: (p.x - x) * ux + (p.z - z) * uz, side: (p.x - x) * uz - (p.z - z) * ux };
}

/** The second Sunken Archive: a red pen crosses out one word on every island and underlines another. */
export class PenRule extends ArchiveRuleImpl {
  crossed: Element | null = null;
  underlined: Element | null = null;
  /** Seconds the pen stays dry: until then nobody is crossed out. */
  dryT = 0;
  readonly pen: RedPen = { state: 'away', t: 0, x: 0, z: 0, lineX: 0, lineZ: 0, dir: 0, length: PEN.length, seq: 0 };
  readonly redPage: RedPage = { active: false, t: 0, x: 0, z: 0, dir: 0, lane: 0, half: 0 };
  lines = 0;
  cuts = 0;
  foesCut = 0;
  dried = 0;
  pages = 0;
  pagesTurned = 0;
  private marked = -1;
  private turn = 0;
  private wait = 0;
  private wasReading = false;
  private refusedT = 0;
  private tellT = -1;
  private angle = 0;
  private warning: TelegraphView | null = null;
  private pageWarnings: TelegraphView[] = [];
  private readonly struck = new Set<number>();
  private heroDone = false;
  private rng = mulberry32(0x7e4d);
  private readonly steps = PEN_HINTS.map((text) => ({ text, done: false }));

  hintSteps(): readonly { text: string; done: boolean }[] {
    return this.steps;
  }

  urgentHint(_game: Game): string | null {
    return this.redPage.active ? 'Run to the golden line, with the underlined one in front!' : null;
  }

  override reset(game: Game): void {
    super.reset(game);
    this.crossed = this.underlined = null;
    this.dryT = this.wait = this.refusedT = this.angle = 0;
    this.lines = this.cuts = this.foesCut = this.dried = this.pages = this.pagesTurned = 0;
    this.marked = -1;
    this.turn = game.seed % 3;
    this.wasReading = false;
    this.tellT = -1;
    this.rng = mulberry32((game.seed ^ 0x7e4d) >>> 0);
    for (const s of this.steps) s.done = false;
    this.pen.seq = 0;
  }

  override dispose(game: Game): void {
    this.putAway();
    super.dispose(game);
  }

  private putAway(): void {
    this.dropPage();
    this.setPen('away');
    this.crossed = this.underlined = null;
    this.dryT = 0;
    this.tellT = -1;
  }

  private setPen(state: RedPen['state']): void {
    if (state !== 'aim') {
      this.warning?.destroy();
      this.warning = null;
    }
    this.pen.state = state;
    this.pen.t = 0;
  }

  // --- the marks ---

  /** The next word of the team in turn is crossed out, and the one after it underlined. */
  private mark(game: Game): void {
    const words: Element[] = [];
    for (const h of game.heroes) if (!words.includes(h.element)) words.push(h.element);
    const n = words.length;
    // Somebody has to be left who can write.
    this.crossed = n > 1 ? words[this.turn % n]! : null;
    this.underlined = words[(this.turn + 1) % n]!;
    this.turn++;
    this.dryT = 0;
    this.tellT = PEN.tellAfter;
  }

  /** The word nobody listens to right now: null while the pen is dry, or when nobody else is standing. */
  crossedNow(game: Game): Element | null {
    if (!this.crossed || this.dryT > 0) return null;
    for (const h of game.heroes) if (!h.down && h.element !== this.crossed) return this.crossed;
    return null;
  }

  heroMark(game: Game, hero: HeroState): 'crossed' | 'underlined' | null {
    if (hero.element === this.crossedNow(game)) return 'crossed';
    return hero.element === this.underlined ? 'underlined' : null;
  }

  elementFactor(game: Game, element: Element | null): number {
    if (!element) return 1;
    if (element === this.crossedNow(game)) return PEN.crossed;
    return element === this.underlined ? PEN.underlined : 1;
  }

  /** What to tell in big letters, once per change. */
  takeNews(): { title: string; sub: string } | null {
    if (this.tellT !== 0 || !this.underlined) return null;
    this.tellT = -1;
    const name = (e: Element): string => e[0]!.toUpperCase() + e.slice(1);
    return this.crossed
      ? { title: `${name(this.crossed)} is crossed out`, sub: `${name(this.underlined)} is underlined: it hits harder` }
      : { title: `${name(this.underlined)} is underlined`, sub: 'It hits harder here' };
  }

  // --- words and spells ---

  override writeWord(game: Game, word: Word, source: WordSource, castId: number, x?: number, z?: number): boolean {
    if (word !== this.crossedNow(game)) return super.writeWord(game, word, source, castId, x, z);
    if (this.refusedT > 0) return false;
    this.refusedT = 2.5;
    const hero = game.activeHero();
    const wx = x ?? hero.x;
    const wz = z ?? hero.z;
    sfx(game, 'wordWipe', wx, wz, 0.6, 0.8);
    game.tmpVec.set(wx, game.world.heightAt(wx, wz) + 2, wz);
    showDamageNumber(game, game.tmpVec, 'CROSSED OUT', 'normal');
    return false;
  }

  override castSpell(game: Game, word: Word, strength: number, x: number, z: number, blank: boolean): void {
    super.castSpell(game, word, strength, x, z, blank);
    if (word !== this.underlined || this.hall < 0) return;
    this.dryT = PEN.dry;
    this.dried++;
    this.steps[1]!.done = true;
    if (this.pen.state === 'aim' || this.pen.state === 'write') this.setPen('dry');
    game.vfx.burst(
      'inkSplash',
      game.tmpVec.set(this.pen.x, game.world.heightAt(this.pen.x, this.pen.z) + 1.2, this.pen.z),
      {
        radius: 1.6,
        color: 0xe0283c,
      }
    );
  }

  onHeroHit(game: Game, _e: EnemyState, hit: HitInfo, _killed: boolean): void {
    if (hit.heroHit && this.crossed && game.activeHero().element === this.underlined) this.steps[0]!.done = true;
  }

  strikeFactor(game: Game): number {
    return game.boss ? PEN.bossStrike : PEN.strike;
  }

  // --- the pen ---

  private mayWrite(game: Game): boolean {
    if (this.hall < 1 || this.dryT > 0 || game.activeHero().down) return false;
    if (game.director.state === 'combat') return game.enemies.length > 0;
    const boss = game.boss as ReaderBoss | null;
    return !!boss?.reading && boss.state === 'idle' && boss.reading.state === 'none' && !boss.chapter;
  }

  private runPen(game: Game, dt: number): void {
    const { pen } = this;
    const hero = game.activeHero();
    pen.t += dt;
    if (pen.state === 'page') return;
    if (pen.state === 'aim') {
      this.warning?.setProgress(Math.min(1, pen.t / PEN.aimTime));
      if (pen.t < PEN.aimTime) return;
      this.setPen('write');
      this.struck.clear();
      this.heroDone = false;
      this.lines++;
      sfx(game, 'redPen', hero.x, hero.z, 0.8, 1);
    }
    if (pen.state === 'write') {
      this.cut(game, Math.min(1, pen.t / PEN.writeTime) * pen.length);
      if (pen.t >= PEN.writeTime) this.setPen('dry');
      return;
    }
    if (pen.state === 'dry') {
      if (pen.t >= PEN.dryTime) this.setPen('hover');
      return;
    }
    this.angle += PEN.circling * dt;
    const r = this.dryT > 0 ? PEN.hover * 1.25 : PEN.hover;
    const near = 1 - Math.exp(-dt * 2.4);
    pen.x += (hero.x + Math.sin(this.angle) * r - pen.x) * near;
    pen.z += (hero.z + Math.cos(this.angle) * r - pen.z) * near;
    if (!this.mayWrite(game)) return;
    this.wait -= dt * (hero.element === this.crossedNow(game) ? PEN.impatience : 1);
    if (this.wait <= 0) this.aim(game, hero);
  }

  private aim(game: Game, hero: HeroState): void {
    const { pen } = this;
    this.wait = PEN.again[clamp(this.hall, 1, 4) - 1]!;
    this.setPen('aim');
    pen.seq++;
    pen.lineX = pen.x;
    pen.lineZ = pen.z;
    pen.dir = yawFromDir(hero.x - pen.x, hero.z - pen.z);
    const { lineX: x, lineZ: z, dir, length } = pen;
    this.warning = game.vfx.telegraph({ kind: 'line', x, z, dir, length, width: PEN.width }, true);
    this.warning.setProgress(0);
    sfx(game, 'warn', pen.x, pen.z, 0.5, 1.3);
  }

  /** Everybody the ink has reached so far. */
  private cut(game: Game, front: number): void {
    const { pen } = this;
    const ux = Math.sin(pen.dir);
    const uz = Math.cos(pen.dir);
    pen.x = pen.lineX + ux * front;
    pen.z = pen.lineZ + uz * front;
    const hero = game.activeHero();
    const on = (p: { x: number; z: number }, r: number): boolean => {
      const { along, side } = across(p, pen.lineX, pen.lineZ, pen.dir);
      return along >= -r && along <= front + r && Math.abs(side) <= PEN.width / 2 + r;
    };
    if (!this.heroDone && !hero.down && on(hero, hero.radius * 0.5)) {
      this.heroDone = true;
      const { side } = across(hero, pen.lineX, pen.lineZ, pen.dir);
      const way = side < 0 ? -1 : 1;
      const result = damageHero(game, hero, PEN.damage, 'redPen', {
        dirX: uz * way,
        dirZ: -ux * way,
        knockback: PEN.knockback,
      });
      if (result === 'hit' || result === 'down' || result === 'stoneheart') this.cuts++;
    }
    for (let i = game.enemies.length - 1; i >= 0; i--) {
      const e = game.enemies[i]!;
      if (this.struck.has(e.id) || e.wavering || e.graceT > 0 || !on(e, e.radius)) continue;
      this.struck.add(e.id);
      this.strike(game, e, ux, uz);
    }
  }

  private strike(game: Game, e: EnemyState, dirX: number, dirZ: number): void {
    const damage = e.isBoss ? e.maxHp * PEN.bossFrac : PEN.foeDamage;
    const done = damageEnemy(game, e, damage, null, 'redPen', {
      // Red ink never takes the chance to tame somebody.
      floorFrac: e.isBoss ? undefined : 0,
      dirX,
      dirZ,
      knockback: 1,
      stagger: e.isBoss ? 0 : PEN.stagger,
    });
    if (done <= 0) return;
    this.foesCut++;
    this.steps[2]!.done = true;
  }

  // --- the page the Reader crosses out ---

  openPage(game: Game, b: ReaderBoss): void {
    const P = SECOND_READER_TUNING.page;
    const { redPage: page } = this;
    const hero = game.activeHero();
    const { hall } = b;
    page.active = true;
    page.t = 0;
    page.x = hall.x;
    page.z = hall.z;
    page.half = hall.radius;
    page.dir = Math.floor(this.rng() * 4) * (Math.PI / 4);
    const { side } = across(hero, hall.x, hall.z, page.dir);
    const room = hall.radius * 0.72 - P.lane / 2;
    const off = P.near + (P.far - P.near) * this.rng();
    const way = this.rng() < 0.5 ? 1 : -1;
    page.lane = clamp(Math.abs(side + off * way) <= room ? side + off * way : side - off * way, -room, room);
    this.setPen('page');
    this.pages++;
    const ux = Math.sin(page.dir);
    const uz = Math.cos(page.dir);
    for (let k = -1; k <= 1; k += 2) {
      const edge = page.lane + (k * P.lane) / 2;
      const width = hall.radius - k * edge;
      const mid = edge + (k * width) / 2;
      const x = hall.x + uz * mid - ux * hall.radius;
      const z = hall.z - ux * mid - uz * hall.radius;
      const v = game.vfx.telegraph({ kind: 'line', x, z, dir: page.dir, length: hall.radius * 2, width }, true);
      v.setProgress(0);
      this.pageWarnings.push(v);
    }
  }

  onLane(p: { x: number; z: number }): boolean {
    const { redPage: page } = this;
    return (
      page.active &&
      Math.abs(across(p, page.x, page.z, page.dir).side - page.lane) <= SECOND_READER_TUNING.page.lane / 2
    );
  }

  /** The way to the golden line, in metres to the side. */
  toLane(p: { x: number; z: number }): number {
    const { redPage: page } = this;
    return page.lane - across(p, page.x, page.z, page.dir).side;
  }

  /** 'turned': the underlined one stood on the golden line. Null until the page is written. */
  runPage(game: Game, b: ReaderBoss, dt: number): 'hit' | 'missed' | 'turned' | null {
    const P = SECOND_READER_TUNING.page;
    const { redPage: page, pen } = this;
    page.t += dt;
    const p = Math.min(1, page.t / P.time);
    for (const v of this.pageWarnings) v.setProgress(p);
    // It sweeps over the page, line by line.
    const sweep = page.half * (2 * p - 1);
    const swing = Math.sin(page.t * 7) * page.half * 0.6;
    pen.x = page.x + Math.cos(page.dir) * sweep + Math.sin(page.dir) * swing;
    pen.z = page.z - Math.sin(page.dir) * sweep + Math.cos(page.dir) * swing;
    if (page.t < P.time) return null;
    const hero = game.activeHero();
    const safe = this.onLane(hero);
    const turned = safe && !hero.down && hero.element === this.underlined;
    for (let i = game.enemies.length - 1; i >= 0; i--) {
      const e = game.enemies[i]!;
      if (!e.isBoss && !e.wavering && e.graceT <= 0 && !this.onLane(e)) this.strike(game, e, 0, 0);
    }
    sfx(game, 'redPen', b.x, b.z, 1, 0.8);
    game.shake(0.4);
    let result: 'hit' | 'missed' | 'turned' = turned ? 'turned' : 'missed';
    if (!safe && !hero.down) {
      const way = this.toLane(hero) > 0 ? -1 : 1;
      const got = damageHero(game, hero, P.damage, 'redPage', {
        dirX: Math.cos(page.dir) * way,
        dirZ: -Math.sin(page.dir) * way,
        knockback: P.knockback,
        attackerId: b.id,
      });
      if (got === 'hit' || got === 'down' || got === 'stoneheart') result = 'hit';
    }
    if (turned) this.pagesTurned++;
    this.dropPage();
    return result;
  }

  dropPage(): void {
    for (const v of this.pageWarnings) v.destroy();
    this.pageWarnings.length = 0;
    this.redPage.active = false;
    if (this.pen.state === 'page') this.setPen('dry');
  }

  // --- every step ---

  override update(game: Game, dt: number): void {
    super.update(game, dt);
    if (game.mode !== 'playing') return;
    if (this.hall !== this.marked) {
      this.marked = this.hall;
      if (this.hall < 1) this.putAway();
    }
    if (this.hall < 1) return;
    const fighting = game.director.state === 'combat' || !!game.boss;
    if (!fighting) return;
    if (this.pen.state === 'away') {
      const hero = game.activeHero();
      this.mark(game);
      this.wait = PEN.firstAfter;
      this.angle = this.rng() * Math.PI * 2;
      this.pen.x = hero.x + Math.sin(this.angle) * PEN.hover * 2;
      this.pen.z = hero.z + Math.cos(this.angle) * PEN.hover * 2;
      this.setPen('hover');
    }
    if (this.dryT > 0) this.dryT = Math.max(0, this.dryT - dt);
    if (this.refusedT > 0) this.refusedT -= dt;
    if (this.tellT > 0) this.tellT = Math.max(0, this.tellT - dt);
    const reading = (game.boss as ReaderBoss | null)?.reading;
    if (reading) {
      const now = reading.state !== 'none';
      // Every page he has read aloud is followed by a new one.
      if (this.wasReading && !now) this.mark(game);
      this.wasReading = now;
    }
    this.runPen(game, dt);
  }

  override onArenaCleared(game: Game, islet: number): void {
    super.onArenaCleared(game, islet);
    this.putAway();
  }

  override onBossFreed(game: Game): void {
    super.onBossFreed(game);
    this.putAway();
  }
}

export function getPenRule(game: { rule?: unknown } | null | undefined): PenRule | null {
  return game?.rule instanceof PenRule ? game.rule : null;
}

/** Metres beside the line, and along it. */
export function lineSide(p: { x: number; z: number }, pen: RedPen): number {
  return across(p, pen.lineX, pen.lineZ, pen.dir).side;
}

export function lineAlong(p: { x: number; z: number }, pen: RedPen): number {
  return across(p, pen.lineX, pen.lineZ, pen.dir).along;
}
