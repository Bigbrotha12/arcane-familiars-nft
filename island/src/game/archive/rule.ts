import type { Element, HudState } from '../../core/contracts.ts';
import { ARCHIVE_CURIO, LECTERN_RADIUS } from '../../world/archive/layout.ts';
import type { CurioKind } from '../../world/archive/layout.ts';
import { sfx } from '../combat.ts';
import { Curios } from '../curios.ts';
import type { CurioSpot, CurioView } from '../curios.ts';
import type { EnemyState, HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import type { AimProp, CastKind, HitInfo, StageRule } from '../stages/types.ts';
import { dist } from '../util.ts';
import { LecternSystem, StartDoor } from './lecterns.ts';
import { PageSystem } from './page.ts';
import type {
  ArchiveDoorView,
  ArchiveRuleLike,
  InkView,
  LecternView,
  PageView,
  PlateView,
  SpellListener,
  SpellView,
  TideView,
  Word,
  WordListener,
  WordSource,
} from './shared.ts';
import { SpellSystem, isListening } from './spells.ts';
import { TideSystem } from './tide.ts';
import { CURIO_PROMPTS, RULE_TUNING } from './tuning-rule.ts';

const BOON = RULE_TUNING.boon;
const NO_PROPS: readonly AimProp[] = [];
/** Ability casts remembered, to find the one behind an area that comes without its number. */
const CAST_MEMORY = 8;

export interface ArchiveRule extends StageRule, ArchiveRuleLike {
  readonly curio: CurioView<CurioKind>;
  curioInteraction(game: Game, hero: HeroState, held: boolean, dt: number): void;
}

interface AbilityCast {
  castId: number;
  element: Element;
}

interface Echo {
  word: Word;
  strength: number;
  x: number;
  z: number;
  t: number;
}

/** Also the ground the second journey builds on. */
export class ArchiveRuleImpl implements ArchiveRule {
  private readonly pageSys = new PageSystem();
  private readonly spellSys = new SpellSystem();
  private readonly tideSys = new TideSystem();
  private readonly lecternSys = new LecternSystem();
  private readonly start = new StartDoor();
  readonly page: PageView = this.pageSys.view;
  readonly spells: readonly SpellView[] = this.spellSys.spells;
  readonly tide: TideView = this.tideSys.view;
  readonly lecterns: readonly LecternView[] = this.lecternSys.lecterns;
  readonly plates: readonly PlateView[] = this.start.plates;
  readonly door: ArchiveDoorView = this.start.door;
  readonly ink: InkView[] = [];
  readonly curio: CurioView<CurioKind>;
  private readonly curios: Curios<CurioKind>;
  private readonly wordListeners = new Set<WordListener>();
  private readonly spellListeners = new Set<SpellListener>();
  private readonly casts: AbilityCast[] = [];
  private readonly drift = { vx: 0, vz: 0, speedMul: 1 };
  private game: Game | null = null;
  /** The hall the page, the water and the ink belong to; -1 between two. */
  protected hall = -1;
  private echo: Echo | null = null;
  private inkId = 1;
  private tougherIslet = -1;
  /** Enemies up to this id have their extra health. */
  private tougherId = 0;

  constructor() {
    const place =
      (kind: CurioKind) =>
      (_game: Game, islet: number): CurioSpot | null =>
        ARCHIVE_CURIO.find((c) => c.islet === islet && c.kind === kind) ?? null;
    this.curios = new Curios<CurioKind>(
      [
        {
          id: 'overdueBook',
          prompt: CURIO_PROMPTS.overdueBook,
          afterArena: 1,
          place: place('overdueBook'),
          complete: (game, spot) => {
            this.flourish(game, spot);
            this.tougherIslet = 2;
            game.events.push({ type: 'curioBoon', choices: RULE_TUNING.curio.overdueChoices, rarity: 'rare' });
          },
        },
        {
          id: 'readingNook',
          prompt: CURIO_PROMPTS.readingNook,
          afterArena: 2,
          place: place('readingNook'),
          complete: (game, spot) => {
            this.flourish(game, spot);
            for (const h of game.heroes) {
              if (!h.down) h.hp = Math.min(h.maxHp, h.hp + h.maxHp * RULE_TUNING.curio.nookHealFrac);
            }
            game.vfx.burst('heal', game.tmpVec.set(spot.x, game.world.heightAt(spot.x, spot.z) + 0.7, spot.z), {
              radius: 3,
            });
            sfx(game, 'heal', spot.x, spot.z, 0.7, 1);
          },
        },
      ],
      { range: RULE_TUNING.curio.range, holdTime: RULE_TUNING.curio.holdTime }
    );
    this.curio = this.curios.state;
  }

  private flourish(game: Game, spot: CurioSpot): void {
    const at = game.tmpVec.set(spot.x, game.world.heightAt(spot.x, spot.z) + 0.8, spot.z);
    game.vfx.burst('tameHearts', at);
    game.vfx.burst('tameBurst', at);
    sfx(game, 'tameSuccess', spot.x, spot.z, 0.8, 1);
  }

  reset(game: Game): void {
    this.dispose(game);
    this.game = game;
    this.pageSys.reset();
    this.spellSys.reset();
    this.start.reset();
    this.inkId = 1;
    this.tougherIslet = -1;
    this.tougherId = 0;
  }

  dispose(game: Game): void {
    this.leaveHall(game);
    this.curios.reset();
    this.wordListeners.clear();
    this.spellListeners.clear();
    this.game = null;
  }

  private leaveHall(game: Game): void {
    this.hall = -1;
    this.pageSys.clear();
    this.spellSys.clear();
    this.tideSys.clear(game);
    this.lecternSys.enterHall(-1);
    this.ink.length = 0;
    this.casts.length = 0;
    this.echo = null;
  }

  private hallNow(game: Game): number {
    const s = game.director.state;
    return game.mode === 'playing' && s !== 'cleared' && s !== 'done' ? game.islet : -1;
  }

  /** Everything begins anew in every hall, whoever asks first. */
  private enterHall(game: Game): number {
    const hall = this.hallNow(game);
    if (hall !== this.hall) {
      // The door's spell for show may still be fading when nobody is fighting yet.
      this.leaveHall(game);
      this.hall = hall;
      this.lecternSys.enterHall(hall);
    }
    return hall;
  }

  update(game: Game, dt: number): void {
    const hall = this.enterHall(game);
    if (game.mode !== 'playing') return;
    if (game.islet === this.tougherIslet) this.toughen(game);
    this.start.update(game, dt, this.spellSys);
    this.lecternSys.update(dt);
    this.tideSys.update(game, dt, hall >= 0);
    for (let i = this.ink.length - 1; i >= 0; i--) {
      this.ink[i]!.t += dt;
      if (this.ink[i]!.t >= this.ink[i]!.dur - 1e-6) this.ink.splice(i, 1);
    }
    this.spellSys.update(game, dt);
    this.readAgain(game, dt);
    if (this.pageSys.update(dt)) this.readPage(game);
    // A spell that frees the guardian must not leave anything of itself behind.
    if (this.hall < 0) this.spellSys.clear();
  }

  private toughen(game: Game): void {
    let newest = this.tougherId;
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i]!;
      if (e.id <= this.tougherId || e.isBoss) continue;
      e.hp *= RULE_TUNING.curio.overdueHpMul;
      e.maxHp *= RULE_TUNING.curio.overdueHpMul;
      newest = Math.max(newest, e.id);
    }
    this.tougherId = newest;
  }

  // --- words ---

  writeWord(game: Game, word: Word, source: WordSource, castId: number, x?: number, z?: number): boolean {
    if (this.enterHall(game) < 0) return false;
    if (source === 'reaction' && castId <= 0) return false;
    const hero = game.activeHero();
    const wx = x ?? hero.x;
    const wz = z ?? hero.z;
    const place = this.pageSys.write(word, castId, wx, wz, source === 'lectern');
    if (place < 0) return false;
    game.audio.play('wordWrite', { x: wx, z: wz, gain: 0.8, pitch: 1, variant: place });
    game.events.push({ type: 'word', element: word, x: wx, z: wz, source });
    for (const listener of Array.from(this.wordListeners)) listener(game, word, source);
    return true;
  }

  wipeWord(game: Game): boolean {
    if (this.enterHall(game) < 0) return false;
    const word = this.pageSys.wipe();
    if (!word) return false;
    const hero = game.activeHero();
    sfx(game, 'wordWipe', hero.x, hero.z, 0.8, 1);
    game.events.push({ type: 'wordWipe', element: word, x: hero.x, z: hero.z });
    return true;
  }

  clearPage(_game: Game): void {
    this.pageSys.clear();
  }

  onWord(listener: WordListener): () => void {
    this.wordListeners.add(listener);
    return () => {
      this.wordListeners.delete(listener);
    };
  }

  onSpell(listener: SpellListener): () => void {
    this.spellListeners.add(listener);
    return () => {
      this.spellListeners.delete(listener);
    };
  }

  archiveHud(): HudState['page'] {
    return this.game ? this.pageSys.hud(this.game.activeHero().element) : null;
  }

  onReaction(
    game: Game,
    x: number,
    z: number,
    element: Element,
    _target: EnemyState | null,
    info?: { readonly prev: Element | null; readonly castId: number }
  ): void {
    this.writeWord(game, element, 'reaction', info?.castId ?? 0, x, z);
  }

  onPerfectDodge(game: Game, _attackerId: number | null): void {
    if (!game.boons.has('footnote')) return;
    if (this.writeWord(game, game.activeHero().element, 'dodge', 0)) game.boonProc('footnote');
  }

  onHeroCast(game: Game, hero: HeroState, castId: number, kind: CastKind): void {
    if (kind !== 'ability') return;
    this.casts.push({ castId, element: hero.element });
    if (this.casts.length > CAST_MEMORY) this.casts.shift();
    if (this.tideSys.high && hero.element === 'water') this.writeWord(game, 'water', 'tide', castId);
  }

  // --- spells ---

  /** Whom the spell is about: the hero's target, or else whoever is nearest to the place. */
  private listener(game: Game, x: number, z: number): EnemyState | null {
    const id = game.activeHero().targetId;
    let best: EnemyState | null = null;
    let bestD = Infinity;
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i]!;
      if (!isListening(e)) continue;
      if (e.id === id) return e;
      const d = dist(e.x, e.z, x, z);
      if (d >= bestD) continue;
      best = e;
      bestD = d;
    }
    return best;
  }

  private readPage(game: Game): void {
    const last = this.pageSys.last;
    if (!last) return;
    const { x, z } = last;
    const about = this.listener(game, x, z);
    if (!about) return;
    const hand = game.boons.has('authorsHand');
    const { words, word, strength, blank } = this.pageSys.take(hand);
    if (hand) game.boonProc('authorsHand');
    if (game.boons.has('rhyme') && words.every((w) => w === word)) {
      this.echo = { word, strength, x, z, t: 0 };
    }
    this.castSpell(game, word, strength, about.x, about.z, blank);
  }

  private readAgain(game: Game, dt: number): void {
    const echo = this.echo;
    if (!echo) return;
    echo.t += dt;
    if (echo.t < BOON.rhymeDelay - 1e-6) return;
    this.echo = null;
    const about = this.listener(game, echo.x, echo.z);
    if (!about) return;
    game.boonProc('rhyme');
    this.speak(game, echo.word, echo.strength * BOON.rhymeMul, about.x, about.z);
  }

  private speak(game: Game, word: Word, strength: number, x: number, z: number): void {
    const bold = game.boons.has('boldInk');
    if (bold) game.boonProc('boldInk');
    game.audio.play('spellCast', { x, z, gain: 0.9, pitch: 1 });
    game.events.push({ type: 'spell', element: word, x, z });
    this.spellSys.cast(game, word, strength, x, z, { power: bold ? BOON.boldInkMul : 1 });
  }

  castSpell(game: Game, word: Word, strength: number, x: number, z: number, blank: boolean): void {
    if (this.enterHall(game) < 0) return;
    this.speak(game, word, strength, x, z);
    if (blank) {
      for (const h of game.heroes) {
        this.shorten(h, 'q');
        this.shorten(h, 'e');
      }
    }
    for (const listener of Array.from(this.spellListeners)) {
      if (this.hall >= 0) listener(game, word, strength, blank);
    }
  }

  /** Leaves a last blink, so the game itself sees the ability become ready and says so. */
  private shorten(hero: HeroState, slot: 'q' | 'e'): void {
    const cd = hero.cooldowns[slot];
    if (!hero.down && cd > 0) hero.cooldowns[slot] = Math.max(1e-3, cd - RULE_TUNING.lectern.blankPage);
  }

  damageFactor(_game: Game, x: number, z: number): number {
    return this.spellSys.rootFactor(x, z);
  }

  // --- lecterns and plates ---

  onStrike(game: Game, x: number, z: number, radius: number, _damage: number, hit: HitInfo): boolean {
    if (!hit.heroHit || hit.castId <= 0) return false;
    const word = game.castElement.get(hit.castId) ?? this.elementOf(hit.castId) ?? game.activeHero().element;
    this.start.strike(game, x, z, radius, word, hit.castId);
    if (hit.ability) this.touchLectern(game, x, z, radius, word, hit.castId);
    return false;
  }

  onAbility(game: Game, x: number, z: number, radius: number, element: Element): void {
    const castId = this.latestCast(element);
    if (castId <= 0) return;
    this.start.strike(game, x, z, radius, element, castId);
    this.touchLectern(game, x, z, radius, element, castId);
  }

  private elementOf(castId: number): Element | null {
    for (let i = this.casts.length - 1; i >= 0; i--) {
      if (this.casts[i]!.castId === castId) return this.casts[i]!.element;
    }
    return null;
  }

  private latestCast(element: Element): number {
    for (let i = this.casts.length - 1; i >= 0; i--) {
      if (this.casts[i]!.element === element) return this.casts[i]!.castId;
    }
    return 0;
  }

  private touchLectern(game: Game, x: number, z: number, radius: number, word: Word, castId: number): void {
    const hall = this.enterHall(game);
    if (hall < 1) return;
    const i = this.lecternSys.touched(hall, x, z, radius);
    if (i < 0) return;
    const l = this.lecterns[i]!;
    // The same cast may have written through a combo a moment before: then the lectern lights up that word.
    if (!this.pageSys.light(castId) && !this.writeWord(game, word, 'lectern', castId, l.x, l.z)) return;
    this.lecternSys.use(i, word);
  }

  aimProps(game: Game, ability = false): readonly AimProp[] {
    return ability && this.hall >= 1 ? this.lecternSys.aimProps(game, this.hall) : NO_PROPS;
  }

  setLecternRest(game: Game, seconds: number): void {
    this.enterHall(game);
    this.lecternSys.setRest(seconds);
  }

  startGateOpen(_game: Game): boolean {
    return this.door.state === 'open';
  }

  blocksSpawn(x: number, z: number, radius: number): boolean {
    for (const l of this.lecterns) if (dist(x, z, l.x, l.z) < LECTERN_RADIUS + radius) return true;
    for (const p of this.plates) if (dist(x, z, p.x, p.z) < RULE_TUNING.start.plateRadius + radius) return true;
    return false;
  }

  // --- water and ink ---

  startTide(game: Game): void {
    if (this.enterHall(game) >= 0) this.tideSys.start(game);
  }

  endTide(game: Game): void {
    this.tideSys.end(game);
  }

  inkSplash(game: Game, x: number, z: number, radius: number, seconds: number): void {
    if (this.enterHall(game) < 0) return;
    if (this.ink.length >= RULE_TUNING.ink.max) this.ink.shift();
    this.ink.push({ id: this.inkId++, x, z, radius, t: 0, dur: seconds });
  }

  inkAt(x: number, z: number): boolean {
    for (let i = 0; i < this.ink.length; i++) {
      const k = this.ink[i]!;
      if (dist(x, z, k.x, k.z) <= k.radius) return true;
    }
    return false;
  }

  heroDrift(game: Game): { readonly vx: number; readonly vz: number; readonly speedMul: number } | null {
    const hero = game.activeHero();
    // Only feet are slow: a dodge goes as far as ever.
    if (hero.dodgeActive) return null;
    const ink = this.inkAt(hero.x, hero.z) ? 1 - RULE_TUNING.ink.heroSlow : 1;
    this.drift.speedMul = Math.min(ink, this.tideSys.heroSpeed(hero));
    return this.drift.speedMul === 1 ? null : this.drift;
  }

  // --- the rest ---

  onArenaCleared(game: Game, islet: number): void {
    this.leaveHall(game);
    if (islet === this.tougherIslet) this.tougherIslet = -1;
    this.curios.onArenaCleared(game, islet);
  }

  onBossFreed(game: Game): void {
    this.leaveHall(game);
  }

  curioInteraction(game: Game, hero: HeroState, held: boolean, dt: number): void {
    this.curios.update(game, hero, held, dt);
  }
}

export function createArchiveRule(): ArchiveRule {
  return new ArchiveRuleImpl();
}
