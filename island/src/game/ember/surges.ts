import type { TelegraphView } from '../../core/contracts.ts';
import type { Game } from '../sim.ts';
import { EMBER_CHANNELS, EMBER_POOLS } from '../../world/ember/layout.ts';
import { dist } from '../util.ts';
import { distToSegment } from '../../world/noise.ts';
import type { SurgeView } from './shared.ts';
import { RULE_TUNING } from './tuning-rule.ts';

export interface SurgeEntry {
  readonly index: number;
  readonly view: SurgeView;
  readonly islet: number;
  readonly poolA: number;
  readonly poolB: number;
  telegraph: TelegraphView | null;
}

export interface SurgeHost {
  onFlowStart(game: Game, entry: SurgeEntry): void;
  onFlowTick(game: Game, entry: SurgeEntry): void;
}

function nearestPoolIndex(islet: number, poolOffsets: readonly number[], x: number, z: number): number {
  const pools = EMBER_POOLS[islet]!;
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < pools.length; i++) {
    const p = pools[i]!;
    const d = dist(x, z, p.x, p.z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return poolOffsets[islet]! + best;
}

export class Surges {
  readonly views: SurgeView[] = [];
  private readonly entries: SurgeEntry[] = [];
  private readonly byIslet: number[][] = [[], [], [], [], []];
  private readonly timers = new Float64Array(5);
  private readonly next = new Int32Array(5);
  private bossEnabled = false;

  constructor() {
    const poolOffsets: number[] = [];
    let total = 0;
    for (let i = 0; i < EMBER_POOLS.length; i++) {
      poolOffsets.push(total);
      total += EMBER_POOLS[i]!.length;
    }
    for (let islet = 0; islet < EMBER_CHANNELS.length; islet++) {
      const channels = EMBER_CHANNELS[islet]!;
      for (let c = 0; c < channels.length; c++) {
        const ch = channels[c]!;
        const view: SurgeView = {
          ax: ch.ax,
          az: ch.az,
          bx: ch.bx,
          bz: ch.bz,
          w: ch.w,
          state: 'idle',
          t: 0,
        };
        const idx = this.entries.length;
        const entry: SurgeEntry = {
          index: idx,
          view,
          islet,
          poolA: nearestPoolIndex(islet, poolOffsets, ch.ax, ch.az),
          poolB: nearestPoolIndex(islet, poolOffsets, ch.bx, ch.bz),
          telegraph: null,
        };
        this.entries.push(entry);
        this.views.push(view);
        this.byIslet[islet]!.push(idx);
      }
    }
  }

  reset(): void {
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i]!;
      e.telegraph?.destroy();
      e.telegraph = null;
      e.view.state = 'idle';
      e.view.t = 0;
    }
    this.timers.fill(0);
    this.next.fill(0);
    this.bossEnabled = false;
  }

  dispose(): void {
    this.reset();
  }

  startBoss(game: Game): void {
    void game;
    this.bossEnabled = true;
    this.timers[4] = RULE_TUNING.surge.bossInterval;
  }

  stopBoss(): void {
    this.bossEnabled = false;
    this.timers[4] = 0;
    const list = this.byIslet[4]!;
    for (let k = 0; k < list.length; k++) {
      const e = this.entries[list[k]!]!;
      e.telegraph?.destroy();
      e.telegraph = null;
      e.view.state = 'idle';
      e.view.t = 0;
    }
  }

  private startWarn(game: Game, islet: number): void {
    const list = this.byIslet[islet];
    if (!list || list.length === 0) return;
    const start = this.next[islet]! % list.length;
    for (let k = 0; k < list.length; k++) {
      const idx = list[(start + k) % list.length]!;
      const entry = this.entries[idx]!;
      if (entry.view.state !== 'idle') continue;
      this.next[islet] = (start + k + 1) % list.length;
      const v = entry.view;
      v.state = 'warn';
      v.t = 0;
      const dx = v.bx - v.ax;
      const dz = v.bz - v.az;
      const len = Math.hypot(dx, dz);
      const dir = Math.atan2(dx, dz);
      const tele = game.vfx.telegraph({ kind: 'line', x: v.ax, z: v.az, dir, length: len, width: v.w }, true, 0xff7a3c);
      tele.setProgress(0);
      entry.telegraph = tele;
      return;
    }
  }

  update(game: Game, host: SurgeHost, dt: number): void {
    const warnTime = RULE_TUNING.surge.warnTime;
    const flowTime = RULE_TUNING.surge.flowTime;
    for (let i = 0; i < this.entries.length; i++) {
      const entry = this.entries[i]!;
      const v = entry.view;
      if (v.state === 'warn') {
        v.t += dt;
        entry.telegraph?.setProgress(Math.min(1, v.t / warnTime));
        if (v.t >= warnTime) {
          v.state = 'flow';
          v.t = 0;
          if (entry.telegraph) {
            entry.telegraph.destroy();
            entry.telegraph = null;
          }
          host.onFlowStart(game, entry);
        }
      } else if (v.state === 'flow') {
        v.t += dt;
        host.onFlowTick(game, entry);
        if (v.t >= flowTime) {
          v.state = 'idle';
          v.t = 0;
        }
      }
    }
    for (let islet = 2; islet <= 4; islet++) {
      let interval = 0;
      if (islet === 2) interval = RULE_TUNING.surge.arena2Interval;
      else if (islet === 3) interval = RULE_TUNING.surge.arena3Interval;
      else if (islet === 4 && this.bossEnabled) interval = RULE_TUNING.surge.bossInterval;
      if (interval <= 0 || game.islet !== islet) continue;
      this.timers[islet] += dt;
      let guard = 0;
      while (this.timers[islet] >= interval && guard++ < 4) {
        this.timers[islet] -= interval;
        this.startWarn(game, islet);
      }
    }
  }

  blocksAt(x: number, z: number, radius: number, margin: number): boolean {
    for (let i = 0; i < this.views.length; i++) {
      const v = this.views[i]!;
      if (distToSegment(x, z, v.ax, v.az, v.bx, v.bz).dist <= v.w * 0.5 + radius + margin) return true;
    }
    return false;
  }

  pointOnFlow(x: number, z: number): boolean {
    for (let i = 0; i < this.views.length; i++) {
      const v = this.views[i]!;
      if (v.state !== 'flow') continue;
      if (distToSegment(x, z, v.ax, v.az, v.bx, v.bz).dist <= v.w * 0.5) return true;
    }
    return false;
  }

  flowAt(x: number, z: number): SurgeEntry | null {
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i]!;
      if (e.view.state !== 'flow') continue;
      if (distToSegment(x, z, e.view.ax, e.view.az, e.view.bx, e.view.bz).dist <= e.view.w * 0.5) return e;
    }
    return null;
  }
}
