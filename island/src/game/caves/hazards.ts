import type { EnemyState, HeroState } from '../entities.ts';
import type { Game } from '../sim.ts';
import { TUNING } from '../tuning.ts';
import { damageEnemy, damageHero, sfx, staggerEnemy } from '../combat.ts';
import { dist, mulberry32 } from '../util.ts';
import type { Rng } from '../util.ts';
import { RULE_TUNING } from './tuning-rule.ts';

export interface StalactiteView {
  x: number;
  z: number;
  t: number;
  warn: boolean;
  fallen: boolean;
}

interface StalactiteEntry {
  view: StalactiteView;
  telegraph: import('../../core/contracts.ts').TelegraphView | null;
  fromRain: boolean;
  friendly: boolean;
}

export type StalactiteProtector = (enemy: EnemyState) => boolean;

export class Stalactites {
  readonly list: StalactiteView[] = [];
  private entries: StalactiteEntry[] = [];
  private rng: Rng = mulberry32(0x51a7ac7e);
  private periodicT = 0;
  private periodicIslet = -1;
  slamCd = 0;
  private rainLeft = 0;
  private rainInterval = 0;
  private rainTimer = 0;
  private rainEnd = 0;
  private rainStartId = 0;
  private time = 0;
  private rainActive = false;

  reset(): void {
    for (const e of this.entries) {
      e.telegraph?.destroy();
      e.telegraph = null;
    }
    this.entries.length = 0;
    this.list.length = 0;
    this.rng = mulberry32(0x51a7ac7e);
    this.periodicT = 0;
    this.periodicIslet = -1;
    this.slamCd = 0;
    this.rainLeft = 0;
    this.rainInterval = 0;
    this.rainTimer = 0;
    this.rainEnd = 0;
    this.rainStartId = 0;
    this.time = 0;
    this.rainActive = false;
  }

  spawn(game: Game, x: number, z: number, fromRain: boolean, friendly = false): void {
    const telegraph = game.vfx.telegraph({ kind: 'circle', x, z, radius: RULE_TUNING.stalactite.radius }, !friendly);
    telegraph.setProgress(0);
    const view: StalactiteView = { x, z, t: 0, warn: true, fallen: false };
    this.list.push(view);
    this.entries.push({ view, telegraph, fromRain, friendly });
  }

  rain(game: Game, count: number, seconds: number): void {
    const n = Math.max(0, Math.floor(count));
    this.rainLeft = n;
    this.rainInterval = n > 0 ? Math.max(0, seconds) / n : 0;
    this.rainTimer = 0;
    this.rainEnd = this.time + Math.max(0, seconds) + RULE_TUNING.stalactite.warnTime + 0.1;
    this.rainStartId = game.nextId;
    this.rainActive = n > 0;
  }

  isProtected(enemy: EnemyState): boolean {
    if (!this.rainActive) return false;
    if (enemy.isBoss) return true;
    if (enemy.id >= this.rainStartId) return true;
    return enemy.wild === 'pingwing';
  }

  update(game: Game, dt: number): void {
    this.time += dt;
    if (this.slamCd > 0) this.slamCd = Math.max(0, this.slamCd - dt);
    if (this.rainLeft > 0 || this.time < this.rainEnd) {
      if (this.rainLeft > 0) {
        this.rainTimer -= dt;
        while (this.rainLeft > 0 && this.rainTimer <= 0) {
          this.spawnRainStalactite(game);
          this.rainLeft--;
          this.rainTimer += this.rainInterval;
          if (this.rainInterval <= 0) break;
        }
      }
      if (this.rainLeft <= 0 && this.time >= this.rainEnd) this.rainActive = false;
    } else if (this.rainActive) {
      this.rainActive = false;
    }

    if (game.islet !== this.periodicIslet) {
      this.periodicIslet = game.islet;
      this.periodicT = 0;
    }
    const interval =
      game.islet === 2
        ? RULE_TUNING.stalactite.arena2Interval
        : game.islet === 3
          ? RULE_TUNING.stalactite.arena3Interval
          : 0;
    if (interval > 0) {
      this.periodicT += dt;
      if (this.periodicT >= interval) {
        this.periodicT -= interval;
        this.spawnAimed(game);
      }
    } else {
      this.periodicT = 0;
    }

    const warnTime = RULE_TUNING.stalactite.warnTime;
    const linger = RULE_TUNING.stalactite.lingerTime;
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const entry = this.entries[i]!;
      const view = entry.view;
      view.t += dt;
      if (!view.fallen) {
        entry.telegraph?.setProgress(Math.min(1, view.t / warnTime));
        if (view.t >= warnTime) {
          view.warn = false;
          view.fallen = true;
          if (entry.telegraph) {
            entry.telegraph.destroy();
            entry.telegraph = null;
          }
          this.impact(game, view.x, view.z, entry.friendly);
        }
      }
      if (view.fallen && view.t >= warnTime + linger) {
        this.entries.splice(i, 1);
        this.list.splice(i, 1);
      }
    }
  }

  private spawnAimed(game: Game): void {
    const hero: HeroState = game.activeHero();
    const range = RULE_TUNING.stalactite.aimRange;
    let total = 0;
    for (const e of game.enemies) {
      if (e.state === 'dead' || e.state === 'purified' || e.graceT > 0 || e.wavering || e.isBoss) continue;
      if (dist(e.x, e.z, hero.x, hero.z) <= range) total++;
    }
    if (total === 0) return;
    let pick = Math.floor(this.rng() * total) % total;
    for (const e of game.enemies) {
      if (e.state === 'dead' || e.state === 'purified' || e.graceT > 0 || e.wavering || e.isBoss) continue;
      if (dist(e.x, e.z, hero.x, hero.z) > range) continue;
      if (pick <= 0) {
        this.spawn(game, e.x, e.z, false);
        return;
      }
      pick--;
    }
  }

  private spawnRainStalactite(game: Game): void {
    const cx = game.arenaCenterX;
    const cz = game.arenaCenterZ;
    const a = this.rng() * Math.PI * 2;
    const rr = game.arenaRadius * (0.18 + this.rng() * 0.62);
    this.spawn(game, cx + Math.cos(a) * rr, cz + Math.sin(a) * rr, true);
  }

  private impact(game: Game, x: number, z: number, friendly: boolean): void {
    const st = RULE_TUNING.stalactite;
    const py = game.world.heightAt(x, z);
    game.vfx.burst('rockfall', { x, y: py + 0.2, z } as never, { radius: st.radius });
    sfx(game, 'rockfall', x, z, 0.8, 1);
    game.shake(0.28);
    const threshold = TUNING.enemies.tameThreshold;
    let heroHit = false;
    if (!friendly) {
      for (const h of game.heroes) {
        if (h.down) continue;
        if (dist(h.x, h.z, x, z) > st.radius + h.radius * 0.5) continue;
        const floor = h.maxHp * threshold;
        if (h.hp <= floor) continue;
        const amount = Math.min(st.heroDamage, h.hp - floor);
        if (amount <= 0) continue;
        const dx = h.x - x;
        const dz = h.z - z;
        const l = Math.hypot(dx, dz) || 1;
        const res = damageHero(game, h, amount, 'stalactite', {
          dirX: dx / l,
          dirZ: dz / l,
          knockback: 1.3,
          silentSound: true,
        });
        if (res === 'hit') heroHit = true;
      }
    }
    if (heroHit) sfx(game, 'hurt', x, z, 0.75, 1);
    for (let i = game.enemies.length - 1; i >= 0; i--) {
      const e = game.enemies[i]!;
      if (e.state === 'dead' || e.state === 'purified' || e.isBoss || e.graceT > 0) continue;
      if (dist(e.x, e.z, x, z) > st.radius + e.radius) continue;
      if (this.isProtected(e)) continue;
      const floor = e.maxHp * threshold;
      const amount = Math.min(st.enemyDamage, Math.max(0, e.hp - floor));
      if (amount > 0) {
        const dx = e.x - x;
        const dz = e.z - z;
        const l = Math.hypot(dx, dz) || 1;
        damageEnemy(game, e, amount, null, 'stalactite', {
          dirX: dx / l,
          dirZ: dz / l,
          knockback: 1.1,
          stagger: st.enemyStagger,
          silentSound: true,
          silentDeath: true,
        });
      } else if (!e.wavering) {
        staggerEnemy(game, e, st.enemyStagger);
      }
    }
  }
}
