import type { TelegraphView } from '../../core/contracts.ts';
import { insideIslet } from '../../world/forest/layout.ts';
import { damageEnemy, damageHero, sfx, staggerEnemy } from '../combat.ts';
import { heroSeenAt } from '../senses.ts';
import type { Game } from '../sim.ts';
import { dist, mulberry32 } from '../util.ts';
import type { Rng } from '../util.ts';
import type { BriarOpts, BriarView, GazeOpts, GazeView } from './shared.ts';
import { RULE_TUNING } from './tuning-rule.ts';

const G = RULE_TUNING.gaze;
const SEED = 0x6a2e;

interface BriarPatch extends BriarView {
  heroDamage: number;
  enemyDamage: number;
  root: number;
  attackerId: number | null;
  warning: TelegraphView | null;
}

/** The ring of light that follows the hero, and the briars that burst out of it or out of the boss's line. */
export class GazeSystem {
  readonly view: GazeView = { state: 'idle', x: 0, z: 0, t: 0 };
  readonly briars: BriarPatch[] = [];
  /** Comes by itself in the second and third clearing. */
  auto = true;
  private rng: Rng = mulberry32(SEED);
  private follow: number = G.followTime;
  private islet = -1;
  private arenaT = 0;
  private waitT = 0;
  private nextId = 1;

  reset(): void {
    this.clear();
    this.rng = mulberry32(SEED);
    this.nextId = 1;
  }

  clear(): void {
    this.view.state = 'idle';
    this.view.t = 0;
    this.islet = -1;
    this.clearBriars();
  }

  clearBriars(): void {
    for (let i = 0; i < this.briars.length; i++) this.briars[i]!.warning?.destroy();
    this.briars.length = 0;
    if (this.view.state === 'lock') this.view.state = 'idle';
  }

  start(x: number, z: number, opts: GazeOpts = {}): void {
    const v = this.view;
    v.state = 'follow';
    v.x = x;
    v.z = z;
    v.t = 0;
    this.follow = opts.follow ?? G.followTime;
  }

  private startNearHero(game: Game): void {
    const hero = heroSeenAt(game);
    const c = game.isletCenter(game.islet);
    const a = this.rng() * Math.PI * 2;
    let x = hero.x + Math.sin(a) * G.startDistance;
    let z = hero.z + Math.cos(a) * G.startDistance;
    for (let k = 0; k < 20 && !insideIslet(game.islet, x, z, G.radius); k++) {
      x += (c.x - x) * 0.15;
      z += (c.z - z) * 0.15;
    }
    this.start(x, z);
  }

  burst(game: Game, x: number, z: number, radius: number, opts: BriarOpts = {}): void {
    const warn = opts.warn ?? 0;
    const patch: BriarPatch = {
      id: this.nextId++,
      x,
      z,
      radius,
      state: 'warn',
      t: 0,
      warn,
      heroDamage: opts.heroDamage ?? G.heroDamage,
      enemyDamage: opts.enemyDamage ?? G.enemyDamage,
      root: opts.root ?? G.enemyRoot,
      attackerId: opts.attackerId ?? null,
      warning: null,
    };
    this.briars.push(patch);
    if (warn > 0) {
      patch.warning = game.vfx.telegraph({ kind: 'circle', x, z, radius }, true);
      patch.warning.setProgress(0);
    } else {
      this.strike(game, patch);
    }
  }

  private strike(game: Game, b: BriarPatch): void {
    b.warning?.destroy();
    b.warning = null;
    b.state = 'burst';
    b.t = 0;
    game.vfx.burst('briarBurst', { x: b.x, y: game.world.heightAt(b.x, b.z) + 0.1, z: b.z } as never, {
      radius: b.radius,
    });
    sfx(game, 'briar', b.x, b.z, 0.8, 1);
    if (b.enemyDamage > 0 || b.root > 0) this.strikeEnemies(game, b);
    const h = game.activeHero();
    if (b.heroDamage <= 0 || h.down || dist(h.x, h.z, b.x, b.z) > b.radius + h.radius * 0.5) return;
    const l = dist(h.x, h.z, b.x, b.z) || 1;
    const result = damageHero(game, h, b.heroDamage, 'briar', {
      dirX: (h.x - b.x) / l,
      dirZ: (h.z - b.z) / l,
      knockback: 1.2,
      attackerId: b.attackerId,
      silentSound: true,
    });
    if (result === 'hit' || result === 'down') sfx(game, 'hurt', h.x, h.z, 0.8, 1);
  }

  private strikeEnemies(game: Game, b: BriarPatch): void {
    for (let i = game.enemies.length - 1; i >= 0; i--) {
      const e = game.enemies[i];
      if (!e || e.isBoss || e.graceT > 0 || e.state === 'dead' || e.state === 'purified') continue;
      if (dist(e.x, e.z, b.x, b.z) > b.radius + e.radius) continue;
      damageEnemy(game, e, b.enemyDamage, null, 'briar', { floorFrac: 0, silentSound: true });
      if (b.root > 0 && !e.rootImmune && !e.wavering) staggerEnemy(game, e, b.root);
    }
  }

  /** `arena` is the clearing whose fight is on, `rate` how many times as often the gaze comes. */
  update(game: Game, dt: number, arena: number, rate: number): void {
    this.updateBriars(game, dt);
    if (arena !== this.islet) {
      this.islet = arena;
      this.arenaT = 0;
      this.waitT = 0;
      if (this.view.state !== 'idle') this.clearBriars();
      this.view.state = 'idle';
    }
    this.move(game, dt);
    if (!this.auto || (arena !== 2 && arena !== 3)) return;
    const interval = (arena === 2 ? G.arena2Interval : G.arena3Interval) / rate;
    this.arenaT += dt;
    this.waitT += dt;
    if (this.waitT < interval - 1e-6 || this.arenaT < G.firstDelay - 1e-6 || this.view.state !== 'idle') return;
    this.waitT = 0;
    this.startNearHero(game);
  }

  private move(game: Game, dt: number): void {
    const v = this.view;
    if (v.state === 'idle') return;
    v.t += dt;
    if (v.state === 'lock') {
      if (v.t >= G.warnTime - 1e-6) {
        v.state = 'idle';
        v.t = 0;
      }
      return;
    }
    if (this.follow > 0) {
      const goal = heroSeenAt(game);
      const d = dist(v.x, v.z, goal.x, goal.z);
      if (d > 1e-4) {
        const step = Math.min(d, G.speed * dt);
        v.x += ((goal.x - v.x) / d) * step;
        v.z += ((goal.z - v.z) / d) * step;
      }
    }
    if (v.t < this.follow - 1e-6) return;
    v.state = 'lock';
    v.t = 0;
    sfx(game, 'gaze', v.x, v.z, 0.7, 1);
    game.events.push({ type: 'gaze', x: v.x, z: v.z });
    this.burst(game, v.x, v.z, G.radius, { warn: G.warnTime });
  }

  private updateBriars(game: Game, dt: number): void {
    for (let i = this.briars.length - 1; i >= 0; i--) {
      const b = this.briars[i];
      if (!b) continue;
      b.t += dt;
      if (b.state === 'warn') {
        b.warning?.setProgress(Math.min(1, b.t / b.warn));
        if (b.t >= b.warn - 1e-6) this.strike(game, b);
      } else if (b.t >= G.witherTime - 1e-6) {
        this.briars.splice(i, 1);
      }
      if (game.mode !== 'playing') return;
    }
  }
}
