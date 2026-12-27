import type { EnemyState } from '../entities.ts';
import type { Game } from '../sim.ts';
import { clamp, mulberry32 } from '../util.ts';
import type { Rng } from '../util.ts';
import type { SighView } from './shared.ts';
import { RULE_TUNING } from './tuning-rule.ts';

export interface SighHost {
  pushRestBlocks(game: Game, dirX: number, dirZ: number, step: number): void;
  resetSighBlockSlide(game: Game): void;
}

interface DriftState {
  vx: number;
  vz: number;
  speedMul: number;
  slip: number;
}

export class SighSystem {
  readonly view: SighView = { state: 'idle', t: 0, dirX: 1, dirZ: 0, strength: 0, ice: 0 };
  private readonly drift: DriftState = { vx: 0, vz: 0, speedMul: 1, slip: 0 };
  private iceT = 0;
  private readonly rng: Rng = mulberry32(0x51a7);
  /** Blows by itself on the two windy islands. */
  auto = true;
  private autoActive = false;
  private autoIslet = -1;
  private autoT = 0;
  private autoInterval = 0;
  private arenaClock = 0;
  private clearedIslet = -1;

  reset(): void {
    this.view.state = 'idle';
    this.view.t = 0;
    this.view.dirX = 1;
    this.view.dirZ = 0;
    this.view.strength = 0;
    this.view.ice = 0;
    this.iceT = 0;
    this.drift.vx = 0;
    this.drift.vz = 0;
    this.drift.speedMul = 1;
    this.autoActive = false;
    this.autoIslet = -1;
    this.autoT = 0;
    this.autoInterval = 0;
    this.arenaClock = 0;
    this.clearedIslet = -1;
  }

  markArenaCleared(islet: number): void {
    this.clearedIslet = islet;
  }

  cancel(game: Game): void {
    const v = this.view;
    if (v.state === 'blow') game.world.setWind?.(v.dirX, v.dirZ, 0);
    v.state = 'idle';
    v.t = 0;
    v.strength = 0;
    v.ice = 0;
    this.iceT = 0;
  }

  /** Warning lasts warnTime seconds, then the wind blows for blowTime. */
  start(game: Game, dirX: number, dirZ: number): void {
    if (game.mode !== 'playing') return;
    let l = Math.hypot(dirX, dirZ);
    let dx = dirX;
    let dz = dirZ;
    if (l < 1e-4) {
      const a = this.rng() * Math.PI * 2;
      dx = Math.sin(a);
      dz = Math.cos(a);
      l = 1;
    }
    const v = this.view;
    if (v.state === 'blow') game.world.setWind?.(v.dirX, v.dirZ, 0);
    v.state = 'warn';
    v.t = 0;
    v.dirX = dx / l;
    v.dirZ = dz / l;
    v.strength = 0;
  }

  heroDrift(game: Game, host: SighHost): DriftState | null {
    void host;
    const v = this.view;
    const blowing = v.state === 'blow';
    if ((!blowing && v.ice < 0.5) || game.mode !== 'playing') return null;
    const hero = game.activeHero();
    if (!hero || hero.down || hero.dodgeActive) return null;
    const cfg = RULE_TUNING.sigh;
    const push = blowing ? cfg.pushSpeed * clamp(Math.min(v.t, cfg.blowTime - v.t) / cfg.rampTime, 0, 1) : 0;
    this.drift.slip = v.ice >= 0.5 ? cfg.iceSlip : 0;
    this.drift.vx = v.dirX * push;
    this.drift.vz = v.dirZ * push;
    this.drift.speedMul = 1;
    return this.drift;
  }

  private pushEnemies(game: Game, dirX: number, dirZ: number, dt: number): void {
    const push = RULE_TUNING.sigh.enemyPushSpeed * dt;
    for (let i = 0; i < game.enemies.length; i++) {
      const e: EnemyState = game.enemies[i]!;
      if (e.isBoss) continue;
      if (e.state === 'dead' || e.state === 'purified' || e.state === 'spawn' || e.state === 'frozen') continue;
      if (e.wavering || e.state === 'waver' || e.graceT > 0) continue;
      if (e.state === 'telegraph' || e.state === 'charge' || e.attackKind !== null || e.telegraph !== null) continue;
      game.moveEntity(e.x, e.z, dirX * push, dirZ * push, e.radius);
      const nx = game.moveResX;
      const nz = game.moveResZ;
      if (!game.world.isWalkable(nx, nz)) continue;
      if (game.arenaLocked && !game.withinArena(nx, nz, e.radius)) continue;
      e.x = nx;
      e.z = nz;
    }
  }

  private updateIce(dt: number): void {
    const v = this.view;
    const cfg = RULE_TUNING.sigh;
    if (v.state === 'blow') {
      this.iceT = cfg.iceHold;
      v.ice = Math.min(1, v.ice + dt / cfg.iceSpreadTime);
      return;
    }
    if (this.iceT > 0) this.iceT -= dt;
    else v.ice = Math.max(0, v.ice - dt / cfg.iceMeltTime);
  }

  update(game: Game, dt: number, host: SighHost): void {
    const v = this.view;
    const cfg = RULE_TUNING.sigh;
    if (game.mode !== 'playing') {
      if (v.state !== 'idle') this.cancel(game);
      return;
    }
    this.updateIce(dt);
    const isArena = game.islet === 2 || game.islet === 3;
    const inArena =
      this.auto &&
      isArena &&
      this.clearedIslet !== game.islet &&
      game.director.state !== 'cleared' &&
      game.director.state !== 'done';
    let startedNow = false;
    if (inArena) {
      if (!this.autoActive || this.autoIslet !== game.islet) {
        this.autoActive = true;
        this.autoIslet = game.islet;
        this.autoT = 0;
        this.arenaClock = 0;
        this.autoInterval = game.islet === 2 ? cfg.arena2Interval : cfg.arena3Interval;
      }
      this.autoT += dt;
      this.arenaClock += dt;
      if (this.autoT >= this.autoInterval - 1e-9) {
        if (v.state === 'idle' && this.arenaClock >= cfg.firstDelay - 1e-9) {
          const a = this.rng() * Math.PI * 2;
          this.start(game, Math.sin(a), Math.cos(a));
          startedNow = true;
          this.autoT -= this.autoInterval;
        } else if (v.state !== 'idle') {
          this.autoT = Math.min(this.autoT, this.autoInterval);
        }
      }
    } else if (isArena) {
      const wasAuto = this.autoActive && this.autoIslet === game.islet;
      this.autoActive = false;
      this.autoT = 0;
      this.arenaClock = 0;
      if (wasAuto && (v.state !== 'idle' || v.ice > 0)) this.cancel(game);
    } else {
      this.autoActive = false;
      this.autoT = 0;
      this.arenaClock = 0;
    }
    if (startedNow) return;

    if (v.state === 'warn') {
      v.t += dt;
      v.strength = 0;
      if (v.t >= cfg.warnTime - 1e-6) {
        v.state = 'blow';
        v.t = 0;
        v.strength = cfg.windStrength;
        host.resetSighBlockSlide(game);
        const isl = game.isletCenter(game.islet);
        game.world.setWind?.(v.dirX, v.dirZ, cfg.windStrength);
        game.audio.play('windSigh', { x: isl.x, z: isl.z, gain: 0.85, pitch: 1 });
      }
      return;
    }
    if (v.state === 'blow') {
      const oldT = v.t;
      const active = Math.max(0, Math.min(dt, cfg.blowTime - oldT));
      v.t = oldT + dt;
      v.strength = cfg.windStrength;
      if (active > 0) {
        this.pushEnemies(game, v.dirX, v.dirZ, active);
        host.pushRestBlocks(game, v.dirX, v.dirZ, (cfg.blockSlide * active) / cfg.blowTime);
      }
      if (v.t >= cfg.blowTime - 1e-6) {
        v.state = 'idle';
        v.t = 0;
        v.strength = 0;
        game.world.setWind?.(v.dirX, v.dirZ, 0);
      }
    }
  }
}
