import type { SurfaceSample } from '../core/contracts.ts';

export interface SurfaceFieldOptions {
  centerX: number;
  centerZ: number;
  radius: number;
  cellSize?: number;
  maxGenerations?: number;
  isGround?: (x: number, z: number) => boolean;
  isGrass?: (x: number, z: number) => boolean;
}

export const SURFACE_TICK = 0.1;
export const WET_VISIBLE = 0.28;
export const PUDDLE_THRESHOLD = 0.3;
export const REGROW_SECONDS = 6;
export const MAX_GENERATIONS = 4;
const SPREAD_AREA_RATIO = 0.6;

const BURN_DURATION = 5.0;
const SPREAD_DELAY = 0.32;
const WET_DURATION = 20;
const CHARGED_DURATION = 7;
const STEAM_COOLDOWN = 0.35;
const UNBURNED = 255;
const HEX_EVEN = [1, 0, -1, 0, 0, 1, 0, -1, 1, 1, -1, -1];
const HEX_ODD = [1, 0, -1, 0, 0, 1, 0, -1, 1, -1, -1, 1];

/** CPU grid of burning / wet / charged / charred ground cells for one islet. */
export class SurfaceField {
  readonly centerX: number;
  readonly centerZ: number;
  readonly radius: number;
  readonly cell: number;
  readonly size: number;
  readonly minX: number;
  readonly minZ: number;
  readonly maxGen: number;

  readonly burn: Float32Array;
  readonly wet: Float32Array;
  readonly charged: Float32Array;
  readonly char: Float32Array;
  readonly age: Float32Array;
  readonly gen: Uint8Array;
  readonly spread: Uint8Array;
  readonly steamCd: Float32Array;
  readonly groundMask: Uint8Array;
  readonly grassMask: Uint8Array;

  onSteam: ((x: number, z: number) => void) | null = null;

  private readonly seedQueue: Int32Array;
  private readonly seedGenQueue: Uint8Array;
  private readonly floodQueue: Int32Array;
  private grassCells = 0;
  private spreadBudget = 0;
  private tickCount = 0;

  constructor(options: SurfaceFieldOptions) {
    this.centerX = options.centerX;
    this.centerZ = options.centerZ;
    this.radius = options.radius;
    this.cell = options.cellSize ?? 0.5;
    this.maxGen = options.maxGenerations ?? MAX_GENERATIONS;
    this.size = Math.ceil((options.radius * 2) / this.cell);
    const extent = this.size * this.cell;
    this.minX = this.centerX - extent / 2;
    this.minZ = this.centerZ - extent / 2;
    const n = this.size * this.size;
    this.burn = new Float32Array(n);
    this.wet = new Float32Array(n);
    this.charged = new Float32Array(n);
    this.char = new Float32Array(n);
    this.age = new Float32Array(n);
    this.gen = new Uint8Array(n).fill(UNBURNED);
    this.spread = new Uint8Array(n);
    this.steamCd = new Float32Array(n);
    this.groundMask = new Uint8Array(n);
    this.grassMask = new Uint8Array(n);
    this.seedQueue = new Int32Array(n);
    this.seedGenQueue = new Uint8Array(n);
    this.floodQueue = new Int32Array(n);

    const defaultInside = (x: number, z: number): boolean => {
      const dx = x - this.centerX;
      const dz = z - this.centerZ;
      return dx * dx + dz * dz <= options.radius * options.radius;
    };
    const isGround = options.isGround ?? defaultInside;
    const isGrass = options.isGrass ?? defaultInside;
    for (let j = 0; j < this.size; j++) {
      const z = this.minZ + (j + 0.5) * this.cell;
      for (let i = 0; i < this.size; i++) {
        const x = this.minX + (i + 0.5) * this.cell;
        const idx = j * this.size + i;
        if (isGround(x, z)) {
          this.groundMask[idx] = 1;
          if (isGrass(x, z)) {
            this.grassMask[idx] = 1;
            this.grassCells++;
          }
        }
      }
    }
  }

  cellX(i: number): number {
    return this.minX + (i + 0.5) * this.cell;
  }

  cellZ(j: number): number {
    return this.minZ + (j + 0.5) * this.cell;
  }

  private cellIndex(x: number, z: number): number {
    const i = Math.floor((x - this.minX) / this.cell);
    const j = Math.floor((z - this.minZ) / this.cell);
    if (i < 0 || j < 0 || i >= this.size || j >= this.size) return -1;
    return j * this.size + i;
  }

  containsCircle(x: number, z: number, r: number): boolean {
    const extent = (this.size * this.cell) / 2;
    return (
      x + r >= this.centerX - extent &&
      x - r <= this.centerX + extent &&
      z + r >= this.centerZ - extent &&
      z - r <= this.centerZ + extent
    );
  }

  ignite(x: number, z: number, radius: number): void {
    const r = Math.max(radius, this.cell * 0.5);
    const i0 = Math.max(0, Math.floor((x - r - this.minX) / this.cell));
    const i1 = Math.min(this.size - 1, Math.floor((x + r - this.minX) / this.cell));
    const j0 = Math.max(0, Math.floor((z - r - this.minZ) / this.cell));
    const j1 = Math.min(this.size - 1, Math.floor((z + r - this.minZ) / this.cell));
    const r2 = r * r;
    let ignited = 0;
    for (let j = j0; j <= j1; j++) {
      const cz = this.cellZ(j);
      for (let i = i0; i <= i1; i++) {
        const idx = j * this.size + i;
        if (!this.grassMask[idx]) continue;
        const cx = this.cellX(i);
        const dx = cx - x;
        const dz = cz - z;
        if (dx * dx + dz * dz > r2) continue;
        if (this.wet[idx] > 0.35) {
          this.wet[idx] = Math.max(0, this.wet[idx] - 0.12);
          this.emitSteam(idx);
          continue;
        }
        if (this.burn[idx] > 0) continue;
        if (this.char[idx] > 0.15) continue;
        this.burn[idx] = 1;
        this.age[idx] = 0;
        this.gen[idx] = 0;
        this.spread[idx] = 0;
        this.char[idx] = Math.max(this.char[idx], 0.02);
        ignited++;
      }
    }
    this.spreadBudget += Math.floor(ignited * SPREAD_AREA_RATIO);
  }

  soak(x: number, z: number, radius: number): void {
    const r = Math.max(radius, this.cell * 0.5);
    const i0 = Math.max(0, Math.floor((x - r - this.minX) / this.cell));
    const i1 = Math.min(this.size - 1, Math.floor((x + r - this.minX) / this.cell));
    const j0 = Math.max(0, Math.floor((z - r - this.minZ) / this.cell));
    const j1 = Math.min(this.size - 1, Math.floor((z + r - this.minZ) / this.cell));
    const r2 = r * r;
    for (let j = j0; j <= j1; j++) {
      const cz = this.cellZ(j);
      for (let i = i0; i <= i1; i++) {
        const idx = j * this.size + i;
        if (!this.groundMask[idx]) continue;
        const cx = this.cellX(i);
        const dx = cx - x;
        const dz = cz - z;
        const d2 = dx * dx + dz * dz;
        if (d2 > r2) continue;
        if (this.burn[idx] > 0) {
          this.stopBurn(idx);
          this.emitSteam(idx);
        }
        const falloff = 1 - 0.35 * (d2 / r2);
        if (falloff > this.wet[idx]) this.wet[idx] = Math.max(PUDDLE_THRESHOLD + 0.08, falloff);
      }
    }
  }

  electrify(x: number, z: number, radius: number): boolean {
    const r = Math.max(radius, this.cell * 0.5);
    const i0 = Math.max(0, Math.floor((x - r - this.minX) / this.cell));
    const i1 = Math.min(this.size - 1, Math.floor((x + r - this.minX) / this.cell));
    const j0 = Math.max(0, Math.floor((z - r - this.minZ) / this.cell));
    const j1 = Math.min(this.size - 1, Math.floor((z + r - this.minZ) / this.cell));
    const r2 = r * r;
    let head = 0;
    let tail = 0;
    for (let j = j0; j <= j1; j++) {
      const cz = this.cellZ(j);
      for (let i = i0; i <= i1; i++) {
        const dx = this.cellX(i) - x;
        const dz = cz - z;
        if (dx * dx + dz * dz > r2) continue;
        const idx = j * this.size + i;
        if (this.wet[idx] >= WET_VISIBLE && this.charged[idx] < 0.9) {
          this.charged[idx] = 1;
          this.floodQueue[tail++] = idx;
        } else if (this.wet[idx] >= WET_VISIBLE) {
          this.floodQueue[tail++] = idx;
        }
      }
    }
    if (tail === 0) return false;
    while (head < tail) {
      const idx = this.floodQueue[head++];
      const i = idx % this.size;
      const j = (idx - i) / this.size;
      for (let k = 0; k < 4; k++) {
        const nb =
          k === 0
            ? i > 0
              ? idx - 1
              : -1
            : k === 1
              ? i < this.size - 1
                ? idx + 1
                : -1
              : k === 2
                ? j > 0
                  ? idx - this.size
                  : -1
                : j < this.size - 1
                  ? idx + this.size
                  : -1;
        if (nb < 0) continue;
        if (this.wet[nb] < WET_VISIBLE) continue;
        if (this.charged[nb] >= 0.99) continue;
        this.charged[nb] = 1;
        this.floodQueue[tail++] = nb;
      }
    }
    return true;
  }

  private stopBurn(idx: number): void {
    this.burn[idx] = 0;
    this.age[idx] = 0;
    this.spread[idx] = 0;
  }

  private emitSteam(idx: number): void {
    if (this.steamCd[idx] > 0 || !this.onSteam) return;
    this.steamCd[idx] = STEAM_COOLDOWN;
    const i = idx % this.size;
    const j = (idx - i) / this.size;
    this.onSteam(this.cellX(i), this.cellZ(j));
  }

  step(dt: number): void {
    if (dt <= 0) return;
    this.tickCount++;
    const size = this.size;
    const burn = this.burn;
    const wet = this.wet;
    const charged = this.charged;
    const char = this.char;
    const age = this.age;

    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const idx = j * size + i;
        if (!this.groundMask[idx]) continue;

        const w = wet[idx];
        if (w > 0) {
          const nw = w - dt / WET_DURATION;
          wet[idx] = nw < 0.01 ? 0 : nw;
        }
        if (charged[idx] > 0) {
          if (wet[idx] <= 0.05) {
            charged[idx] = 0;
          } else {
            const nc = charged[idx] - dt / CHARGED_DURATION;
            charged[idx] = nc < 0.01 ? 0 : nc;
          }
        }
        if (this.steamCd[idx] > 0) {
          const ns = this.steamCd[idx] - dt;
          this.steamCd[idx] = ns < 0 ? 0 : ns;
        }
        if (burn[idx] <= 0) {
          if (char[idx] > 0) {
            // Regrow from the edge inwards: a cell only recovers once a neighbour is already clearing.
            const even = ((i + j) & 1) === 0;
            const dirs = even ? HEX_EVEN : HEX_ODD;
            let minN = 1;
            for (let dIdx = 0; dIdx < 12; dIdx += 2) {
              const ni = i + dirs[dIdx]!;
              const nj = j + dirs[dIdx + 1]!;
              if (ni < 0 || nj < 0 || ni >= size || nj >= size) {
                minN = 0;
                break;
              }
              const nb = nj * size + ni;
              const nc = char[nb]!;
              if (nc < minN) minN = nc;
              if (minN <= 0) break;
            }
            if (minN <= 0.001 || char[idx] > minN + 0.04) {
              const nc = char[idx] - dt / REGROW_SECONDS;
              if (nc <= 0.001) {
                char[idx] = 0;
                this.gen[idx] = UNBURNED;
              } else {
                char[idx] = nc;
              }
            }
          }
          continue;
        }
        if (wet[idx] > 0.12) {
          this.stopBurn(idx);
          wet[idx] = Math.max(0, wet[idx] - 0.2);
          this.emitSteam(idx);
          continue;
        }
        const a = age[idx] + dt;
        age[idx] = a;
        const remaining = BURN_DURATION - a;
        if (remaining <= 0) {
          this.stopBurn(idx);
          burn[idx] = 0;
        } else {
          burn[idx] = Math.min(1, remaining / 1.0);
          const nc = a;
          if (nc > char[idx]) char[idx] = Math.min(1, nc);
        }
      }
    }

    // Collect the next spread front, then consume the bounded budget.
    let seedCount = 0;
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const idx = j * size + i;
        if (burn[idx] <= 0 || this.spread[idx]) continue;
        if (age[idx] < SPREAD_DELAY) continue;
        this.spread[idx] = 1;
        const g = this.gen[idx];
        if (g >= this.maxGen) continue;
        const even = ((i + j) & 1) === 0;
        const dirs = even ? HEX_EVEN : HEX_ODD;
        for (let dIdx = 0; dIdx < 12; dIdx += 2) {
          const ni = i + dirs[dIdx]!;
          const nj = j + dirs[dIdx + 1]!;
          if (ni < 0 || nj < 0 || ni >= size || nj >= size) continue;
          const nb = nj * size + ni;
          if (!this.grassMask[nb]) continue;
          if (wet[nb] > 0.4) {
            this.emitSteam(nb);
            continue;
          }
          if (burn[nb] > 0 || char[nb] > 0.15) continue;
          const nextGen = g + 1;
          if (this.gen[nb] !== UNBURNED && this.gen[nb] <= nextGen) continue;
          if (seedCount < this.seedQueue.length) {
            this.seedQueue[seedCount] = nb;
            this.seedGenQueue[seedCount] = nextGen;
            seedCount++;
          }
        }
      }
    }
    let applied = 0;
    const start = seedCount > 0 ? (this.tickCount * 37) % seedCount : 0;
    for (let k = 0; k < seedCount && this.spreadBudget > 0; k++) {
      const cIdx = (start + k) % seedCount;
      const nb = this.seedQueue[cIdx]!;
      const nextGen = this.seedGenQueue[cIdx]!;
      if (burn[nb] > 0 || char[nb] > 0.15) continue;
      if (this.gen[nb] !== UNBURNED && this.gen[nb] <= nextGen) continue;
      this.gen[nb] = nextGen;
      burn[nb] = 1;
      age[nb] = 0;
      this.spread[nb] = 0;
      char[nb] = Math.max(char[nb], 0.02);
      this.spreadBudget--;
      applied++;
    }
    void applied;
  }

  sample(x: number, z: number): SurfaceSample {
    const idx = this.cellIndex(x, z);
    if (idx < 0 || !this.groundMask[idx]) return { burning: 0, wet: 0, charged: 0 };
    return { burning: this.burn[idx], wet: this.wet[idx], charged: this.charged[idx] };
  }

  sampleChar(x: number, z: number): number {
    const idx = this.cellIndex(x, z);
    if (idx < 0 || !this.groundMask[idx]) return 0;
    return this.char[idx];
  }

  burnedFraction(): number {
    if (this.grassCells === 0) return 0;
    let n = 0;
    for (let idx = 0; idx < this.grassMask.length; idx++) {
      if (this.grassMask[idx] && (this.burn[idx] > 0 || this.char[idx] > 0.05)) n++;
    }
    return n / this.grassCells;
  }

  get hasActivity(): boolean {
    for (let idx = 0; idx < this.burn.length; idx++) {
      if (this.burn[idx] > 0 || this.wet[idx] > 0 || this.charged[idx] > 0 || this.char[idx] > 0) return true;
    }
    return false;
  }

  packTexture(out: Uint8Array): void {
    const burn = this.burn;
    const wet = this.wet;
    const charged = this.charged;
    const char = this.char;
    for (let idx = 0; idx < burn.length; idx++) {
      const o = idx * 4;
      out[o] = Math.round(burn[idx] * 255);
      out[o + 1] = Math.round(wet[idx] * 255);
      out[o + 2] = Math.round(charged[idx] * 255);
      out[o + 3] = Math.round(char[idx] * 255);
    }
  }

  reset(): void {
    this.burn.fill(0);
    this.wet.fill(0);
    this.charged.fill(0);
    this.char.fill(0);
    this.age.fill(0);
    this.gen.fill(UNBURNED);
    this.spread.fill(0);
    this.steamCd.fill(0);
    this.spreadBudget = 0;
    this.tickCount = 0;
  }
}

export function createSurfaceField(options: SurfaceFieldOptions): SurfaceField {
  return new SurfaceField(options);
}
