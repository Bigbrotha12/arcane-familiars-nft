import { ARCHIVE_DOOR, ARCHIVE_LECTERNS, ARCHIVE_PLATES, LECTERN_RADIUS } from '../../world/archive/layout.ts';
import type { HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import type { AimProp } from '../stages/types.ts';
import { dist } from '../util.ts';
import { spellStrength } from './page.ts';
import type { ArchiveDoorView, LecternView, PlateView, Word } from './shared.ts';
import type { SpellSystem } from './spells.ts';
import { isListening } from './spells.ts';
import { RULE_TUNING } from './tuning-rule.ts';

const L = RULE_TUNING.lectern;
const START = RULE_TUNING.start;

function distToLine(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 1e-6 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return dist(px, pz, ax + dx * t, az + dz * t);
}

/** The world keeps bodies off them; here they are something to write on. */
export class LecternSystem {
  readonly lecterns: LecternView[] = ARCHIVE_LECTERNS.map((l) => ({ ...l, rest: 0, word: null }));
  private readonly restT = this.lecterns.map(() => 0);
  private readonly props: AimProp[] = this.lecterns.map((l, i) => ({
    id: -900 - i,
    x: l.x,
    z: l.z,
    radius: LECTERN_RADIUS,
    hoverY: 0.9,
    reluctance: L.reluctance,
  }));
  private readonly aimed: AimProp[] = [];
  private restTime: number = L.rest;

  enterHall(islet: number): void {
    this.restT.fill(0);
    this.sync();
    this.restTime = islet === 4 ? L.bossRest : L.rest;
  }

  setRest(seconds: number): void {
    const next = Math.max(0.1, seconds);
    for (let i = 0; i < this.restT.length; i++) this.restT[i] = Math.min(this.restT[i]!, next);
    this.restTime = next;
    this.sync();
  }

  private sync(): void {
    for (let i = 0; i < this.lecterns.length; i++) {
      const l = this.lecterns[i]!;
      l.rest = this.restT[i]! / this.restTime;
      if (this.restT[i] === 0) l.word = null;
    }
  }

  update(dt: number): void {
    for (let i = 0; i < this.restT.length; i++) this.restT[i] = Math.max(0, this.restT[i]! - dt);
    this.sync();
  }

  /** The rested lectern of this hall that the circle touches, or -1. */
  touched(islet: number, x: number, z: number, radius: number): number {
    for (let i = 0; i < this.lecterns.length; i++) {
      const l = this.lecterns[i]!;
      if (l.islet === islet && this.restT[i] === 0 && dist(l.x, l.z, x, z) <= radius + LECTERN_RADIUS) return i;
    }
    return -1;
  }

  use(index: number, word: Word): void {
    this.restT[index] = this.restTime;
    this.lecterns[index]!.rest = 1;
    this.lecterns[index]!.word = word;
  }

  aimProps(game: Game, islet: number): readonly AimProp[] {
    this.aimed.length = 0;
    const hero = game.activeHero();
    for (let i = 0; i < this.lecterns.length; i++) {
      const l = this.lecterns[i]!;
      if (l.islet !== islet || this.restT[i]! > 0 || this.lineTaken(game, hero, l)) continue;
      this.aimed.push(this.props[i]!);
    }
    return this.aimed;
  }

  private lineTaken(game: Game, hero: HeroState, l: LecternView): boolean {
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i]!;
      if (isListening(e) && distToLine(e.x, e.z, hero.x, hero.z, l.x, l.z) <= L.clearLine) return true;
    }
    return false;
  }
}

/** The brass door on the start islet and the three plates before it. */
export class StartDoor {
  readonly plates: PlateView[] = ARCHIVE_PLATES.map((p) => ({ x: p.x, z: p.z, lit: null, stand: 0 }));
  readonly door: ArchiveDoorView = { state: 'closed', t: 0 };
  private readonly words: Word[] = [];
  private lastCast = 0;
  private time = 0;

  reset(): void {
    for (const p of this.plates) {
      p.lit = null;
      p.stand = 0;
    }
    this.words.length = 0;
    this.lastCast = 0;
    this.time = 0;
    this.door.state = 'closed';
    this.door.t = 0;
  }

  /** One plate per swing, shot or cast: the nearest dark one it touches. */
  strike(game: Game, x: number, z: number, radius: number, word: Word, castId: number): void {
    if (game.islet !== 0 || this.door.state !== 'closed' || castId <= 0 || castId === this.lastCast) return;
    let best: PlateView | null = null;
    let bestD = radius + START.plateRadius;
    for (const p of this.plates) {
      const d = dist(p.x, p.z, x, z);
      if (p.lit || d > bestD) continue;
      best = p;
      bestD = d;
    }
    if (!best) return;
    this.lastCast = castId;
    this.light(game, best, word);
  }

  private light(game: Game, p: PlateView, word: Word): void {
    p.lit = word;
    p.stand = 1;
    this.words.push(word);
    game.audio.play('wordWrite', { x: p.x, z: p.z, gain: 0.8, pitch: 1, variant: this.words.length - 1 });
    if (this.words.length === this.plates.length) this.turn('reading');
  }

  private turn(state: ArchiveDoorView['state']): void {
    this.door.state = state;
    this.door.t = 0;
  }

  update(game: Game, dt: number, spells: SpellSystem): void {
    this.time += dt;
    this.door.t += dt;
    if (this.door.state === 'open') return;
    if (game.islet > 0 || (this.door.state === 'closed' && this.time >= START.gateTime - 1e-6)) {
      this.turn('open');
      return;
    }
    if (this.door.state === 'reading') {
      if (this.door.t < RULE_TUNING.page.readDelay - 1e-6) return;
      const last = this.words[this.words.length - 1]!;
      const strength = spellStrength(this.words, last, this.words.length - 1);
      spells.cast(game, last, strength, ARCHIVE_DOOR.x, ARCHIVE_DOOR.z, { show: true });
      game.audio.play('spellCast', { x: ARCHIVE_DOOR.x, z: ARCHIVE_DOOR.z, gain: 0.9, pitch: 1 });
      this.turn('open');
      return;
    }
    const hero = game.activeHero();
    for (const p of this.plates) {
      if (p.lit) continue;
      const on = !hero.down && dist(hero.x, hero.z, p.x, p.z) <= START.plateRadius;
      p.stand = on ? p.stand + dt / START.standTime : 0;
      if (p.stand >= 1 - 1e-6) this.light(game, p, hero.element);
    }
  }
}
