import type { VfxName } from '../../core/contracts.ts';
import { damageEnemy, healTeam } from '../combat.ts';
import type { DamageOpts } from '../combat.ts';
import type { EnemyState } from '../entities.ts';
import type { Game } from '../sim.ts';
import { COMBO_EXTRAS, TUNING } from '../tuning.ts';
import { dist } from '../util.ts';
import type { SpellKind, SpellView, Word } from './shared.ts';
import { RULE_TUNING } from './tuning-rule.ts';

const S = RULE_TUNING.spell;

/** The crest of a wave is this thick, so that nobody slips through between two steps. */
const CREST = 2;

interface Piece extends SpellView {
  target: EnemyState | null;
  hitIds: Set<number> | null;
  /** Factor on damage and healing. */
  power: number;
  reach: number;
}

export interface SpellOpts {
  /** Factor on damage and healing besides the strength. */
  power?: number;
  show?: boolean;
}

/** Can be the target of a spell: there, and not waiting to be tamed. */
export function isListening(e: EnemyState): boolean {
  return e.state !== 'dead' && e.state !== 'purified' && e.state !== 'spawn' && e.graceT <= 0 && !e.wavering;
}

/** At the point where a familiar can be tamed; a guardian has none. */
function atFloor(e: EnemyState): boolean {
  return !e.isBoss && e.hp <= TUNING.enemies.tameThreshold * e.maxHp + 1;
}

export class SpellSystem {
  private readonly pieces: Piece[] = [];
  readonly spells: readonly SpellView[] = this.pieces;
  private readonly rooted: { e: EnemyState; until: number }[] = [];
  private nextId = 1;
  private time = 0;

  clear(): void {
    this.pieces.length = 0;
    this.rooted.length = 0;
  }

  reset(): void {
    this.clear();
    this.nextId = 1;
    this.time = 0;
  }

  /** Factor on every hit on whoever stands exactly here and is held by Deep Root. */
  rootFactor(x: number, z: number): number {
    for (let i = 0; i < this.rooted.length; i++) {
      const { e, until } = this.rooted[i]!;
      if (e.x === x && e.z === z && e.state === 'stunned' && this.time < until - 1e-6) return S.deepRoot.bonusFactor;
    }
    return 1;
  }

  cast(game: Game, word: Word, strength: number, x: number, z: number, opts: SpellOpts = {}): void {
    const power = strength * (opts.power ?? 1);
    const show = opts.show ?? false;
    if (word === 'fire') this.emberfall(game, strength, power, x, z, show);
    else if (word === 'water') this.undertow(game, strength, power, x, z, show);
    else if (word === 'wind') this.pageStorm(game, strength, power, x, z, show);
    else if (word === 'light') this.illumination(game, strength, power, x, z, show);
    else this.deepRoot(game, strength, power, x, z, show);
  }

  private add(
    kind: SpellKind,
    word: Word,
    x: number,
    z: number,
    dur: number,
    radius: number,
    strength: number,
    power: number,
    show: boolean
  ): Piece {
    const piece: Piece = {
      id: this.nextId++,
      kind,
      word,
      x,
      z,
      fromX: x,
      fromZ: z,
      t: 0,
      dur,
      radius,
      strength,
      show,
      target: null,
      hitIds: null,
      power,
      reach: 0,
    };
    this.pieces.push(piece);
    return piece;
  }

  private nearest(game: Game, x: number, z: number, count: number): EnemyState[] {
    return game.enemies
      .filter(isListening)
      .sort((a, b) => dist(a.x, a.z, x, z) - dist(b.x, b.z, x, z))
      .slice(0, count);
  }

  /** Neither a hero's hit nor a reaction, and never below the point where a familiar can be tamed. */
  private hurt(game: Game, e: EnemyState, damage: number, extra?: DamageOpts): void {
    damageEnemy(game, e, damage, null, 'spell', {
      floorFrac: e.isBoss ? undefined : 0,
      silentSound: true,
      noImpact: true,
      ...extra,
    });
  }

  private mark(e: EnemyState, word: Word): void {
    if (!isListening(e)) return;
    e.mark = word;
    e.markT = TUNING.markDuration;
  }

  private burst(game: Game, name: VfxName, x: number, z: number, y: number, radius: number): void {
    game.vfx.burst(name, game.tmpVec.set(x, game.world.heightAt(x, z) + y, z), { radius });
  }

  private emberfall(game: Game, strength: number, power: number, x: number, z: number, show: boolean): void {
    const cfg = S.emberfall;
    const targets = show ? [] : this.nearest(game, x, z, cfg.targets);
    const count = show ? cfg.targets : targets.length;
    for (let i = 0; i < count; i++) {
      const target = targets[i] ?? null;
      const a = (i / cfg.targets) * Math.PI * 2;
      const px = target ? target.x : x + Math.sin(a) * 1.8;
      const pz = target ? target.z : z + Math.cos(a) * 1.8;
      const page = this.add('page', 'fire', px, pz, cfg.fall + i * cfg.stagger, 1.2, strength, power, show);
      page.fromX = x;
      page.fromZ = z;
      page.target = target;
    }
  }

  private undertow(game: Game, strength: number, power: number, x: number, z: number, show: boolean): void {
    const cfg = S.undertow;
    // A wave comes from the hero, wherever the spell is aimed.
    const hero = game.activeHero();
    const fx = show ? x : hero.x;
    const fz = show ? z : hero.z;
    const hall = game.isletCenter(game.islet);
    const reach = show ? 6 : dist(fx, fz, hall.x, hall.z) + hall.radius;
    const wave = this.add('wave', 'water', fx, fz, reach / cfg.speed, 0, strength, power, show);
    wave.reach = reach;
    wave.hitIds = new Set();
    this.burst(game, 'waterBurst', fx, fz, 0.4, 3);
    if (!show) healTeam(game, cfg.heal * power, false);
  }

  private pageStorm(game: Game, strength: number, power: number, x: number, z: number, show: boolean): void {
    const cfg = S.pageStorm;
    this.add('pull', 'wind', x, z, cfg.shown, cfg.radius, strength, power, show);
    this.burst(game, 'pageBurst', x, z, 0.6, show ? 2 : cfg.radius);
    if (show) return;
    for (const e of game.enemies.slice()) {
      if (!isListening(e)) continue;
      const dx = x - e.x;
      const dz = z - e.z;
      const d = Math.hypot(dx, dz);
      if (d > cfg.radius + e.radius) continue;
      this.hurt(game, e, cfg.damage * power);
      this.mark(e, 'wind');
      if (e.isBoss || e.state === 'frozen' || d < 1e-3) continue;
      const speed = (d * cfg.gather) / TUNING.impact.knockbackTau;
      e.vx += (dx / d) * speed;
      e.vz += (dz / d) * speed;
    }
  }

  private illumination(game: Game, strength: number, power: number, x: number, z: number, show: boolean): void {
    const cfg = S.illumination;
    const targets = show ? [] : this.nearest(game, x, z, cfg.targets);
    const count = show ? cfg.targets : targets.length;
    for (let i = 0; i < count; i++) {
      const target = targets[i] ?? null;
      const a = (i / cfg.targets) * Math.PI * 2;
      const px = target ? target.x : x + Math.sin(a) * 1.4;
      const pz = target ? target.z : z + Math.cos(a) * 1.4;
      const beam = this.add('beam', 'light', px, pz, cfg.shown, 1, strength, power, show);
      beam.fromX = x;
      beam.fromZ = z;
      beam.target = target;
      this.burst(game, 'lightBurst', px, pz, 0.5, 1.4);
      if (target) this.hurt(game, target, cfg.damage * power, { stagger: cfg.stagger });
    }
  }

  private deepRoot(game: Game, strength: number, power: number, x: number, z: number, show: boolean): void {
    const cfg = S.deepRoot;
    this.add('roots', 'earth', x, z, show ? 1 : cfg.root, cfg.radius, strength, power, show);
    this.burst(game, 'earthBurst', x, z, 0.3, show ? 2 : cfg.radius);
    if (show) return;
    for (const e of game.enemies.slice()) {
      if (!isListening(e) || dist(e.x, e.z, x, z) > cfg.radius + e.radius) continue;
      this.hurt(game, e, cfg.damage * power, { stagger: cfg.root });
      if (e.isBoss || e.state !== 'stunned') continue;
      const until = this.time + cfg.root;
      const held = this.rooted.find((r) => r.e === e);
      if (held) held.until = until;
      else this.rooted.push({ e, until });
    }
  }

  update(game: Game, dt: number): void {
    this.time += dt;
    for (let i = this.rooted.length - 1; i >= 0; i--) {
      const r = this.rooted[i]!;
      if (this.time >= r.until - 1e-6 || r.e.state !== 'stunned') this.rooted.splice(i, 1);
    }
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i];
      // Freeing a guardian clears every spell in the middle of this loop.
      if (!p) continue;
      p.t += dt;
      if (p.target && p.target.state !== 'dead' && p.target.state !== 'purified') {
        p.x = p.target.x;
        p.z = p.target.z;
      }
      if (p.kind === 'wave') this.rollWave(game, p);
      if (p.t < p.dur - 1e-6) continue;
      const at = this.pieces.indexOf(p);
      if (at >= 0) this.pieces.splice(at, 1);
      if (p.kind === 'page') this.landPage(game, p);
    }
  }

  private landPage(game: Game, p: Piece): void {
    this.burst(game, 'fireBurst', p.x, p.z, 0.4, p.radius);
    const e = p.target;
    if (p.show || !e || !isListening(e)) return;
    this.hurt(game, e, S.emberfall.damage * p.power);
    // Fire on somebody who has nothing left to lose would do what the spell itself must not.
    if (!isListening(e) || atFloor(e)) return;
    e.burnT = Math.max(e.burnT, COMBO_EXTRAS.burnSeconds);
    e.burnDps = Math.max(e.burnDps, COMBO_EXTRAS.burnDps);
  }

  private rollWave(game: Game, p: Piece): void {
    const cfg = S.undertow;
    p.radius = Math.min(p.reach, p.t * cfg.speed);
    if (p.show) return;
    for (let i = game.enemies.length - 1; i >= 0; i--) {
      const e = game.enemies[i];
      if (!e || !isListening(e) || p.hitIds!.has(e.id)) continue;
      const dx = e.x - p.fromX;
      const dz = e.z - p.fromZ;
      const d = Math.hypot(dx, dz);
      if (d > p.radius + e.radius || d < p.radius - CREST) continue;
      p.hitIds!.add(e.id);
      this.hurt(game, e, cfg.damage * p.power, {
        knockback: cfg.push,
        dirX: d > 1e-3 ? dx / d : 0,
        dirZ: d > 1e-3 ? dz / d : 1,
      });
      this.mark(e, 'water');
    }
  }
}
