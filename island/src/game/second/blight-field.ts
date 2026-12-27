import { mulberry32 } from '../util.ts';
import { BLIGHT } from './tuning.ts';

/** Cells along one side; the same for every island, so one texture fits all. */
export const BLIGHT_GRID = 64;
const TICK = 1 / 20;
const GROW_TIME = 0.9;
const FADE_TIME = 0.22;
const MARGIN = 2;

/** Which ground of one island is blighted. Knows nothing of the game around it. */
export class BlightField {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** Side length of the square the grid covers. */
  readonly span: number;
  /** 0 = green, 255 = blighted, row by row from the lowest x and z. */
  readonly data = new Uint8Array(BLIGHT_GRID * BLIGHT_GRID);
  /** Distance of the edge from the middle. */
  front: number;
  private readonly level = new Float32Array(BLIGHT_GRID * BLIGHT_GRID);
  /** Distance from the middle with a ragged edge; Infinity off the island. */
  private readonly reach = new Float32Array(BLIGHT_GRID * BLIGHT_GRID);
  private readonly green = new Float32Array(BLIGHT_GRID * BLIGHT_GRID);
  private readonly planted = new Float32Array(BLIGHT_GRID * BLIGHT_GRID);
  private readonly cell: number;
  private wait = 0;

  constructor(x: number, z: number, radius: number, seed: number) {
    this.x = x;
    this.z = z;
    this.radius = radius;
    this.span = (radius + MARGIN) * 2;
    this.cell = this.span / BLIGHT_GRID;
    this.front = radius + MARGIN;
    const rng = mulberry32(seed);
    const p = Array.from({ length: 5 }, () => rng() * Math.PI * 2);
    this.each((i, cx, cz) => {
      const d = Math.hypot(cx, cz);
      const a = Math.atan2(cx, cz);
      const ragged =
        Math.sin(a * 3 + p[0]!) * 0.7 +
        Math.sin(a * 7 + p[1]!) * 0.35 +
        Math.sin(cx * 0.9 + p[2]!) * Math.cos(cz * 0.8 + p[3]!) * 0.5 +
        Math.sin((cx + cz) * 1.7 + p[4]!) * 0.2;
      this.reach[i] = d > radius + MARGIN ? Infinity : d + ragged;
    });
  }

  private each(fn: (i: number, x: number, z: number) => void): void {
    const half = this.span / 2;
    for (let r = 0; r < BLIGHT_GRID; r++)
      for (let c = 0; c < BLIGHT_GRID; c++)
        fn(r * BLIGHT_GRID + c, (c + 0.5) * this.cell - half, (r + 0.5) * this.cell - half);
  }

  /** Moves the edge in by `creep` m/s down to `hold`. True when the picture of it changed. */
  update(dt: number, creep: number, hold: number): boolean {
    this.front = this.front > hold ? Math.max(hold, this.front - creep * dt) : this.front;
    this.wait += dt;
    if (this.wait < TICK) return false;
    const t = this.wait;
    this.wait = 0;
    for (let i = 0; i < this.level.length; i++) {
      const reach = this.reach[i]!;
      if (reach === Infinity) continue;
      if (this.green[i]! > 0) this.green[i] = this.green[i]! - t;
      if (this.planted[i]! > 0) this.planted[i] = this.planted[i]! - t;
      const blighted = this.green[i]! <= 0 && (reach > this.front || this.planted[i]! > 0);
      const level = this.level[i]! + (blighted ? t / GROW_TIME : -t / FADE_TIME);
      this.level[i] = level < 0 ? 0 : level > 1 ? 1 : level;
      this.data[i] = Math.round(this.level[i]! * 255);
    }
    return true;
  }

  /** Burns a hole. Returns how much blighted ground it cleared, in square metres. */
  burn(x: number, z: number, radius: number): number {
    let cells = 0;
    this.each((i, cx, cz) => {
      const d = Math.hypot(cx + this.x - x, cz + this.z - z);
      if (d > radius) return;
      if (this.level[i]! > 0.4) cells++;
      this.planted[i] = 0;
      this.green[i] = Math.max(this.green[i]!, BLIGHT.regrow + BLIGHT.regrowMiddle * (1 - d / radius));
    });
    this.front += (this.radius + MARGIN - this.front) * BLIGHT.burnPush;
    return cells * this.cell * this.cell;
  }

  /** Blight that comes up from below, wherever the edge is. */
  plant(x: number, z: number, radius: number, seconds: number): void {
    this.each((i, cx, cz) => {
      const d = Math.hypot(cx + this.x - x, cz + this.z - z);
      if (d > radius) return;
      this.green[i] = 0;
      // It dries out from its rim.
      this.planted[i] = Math.max(this.planted[i]!, seconds * (1 - 0.3 * (d / radius)));
    });
  }

  /** 0 = green, 1 = blighted. */
  at(x: number, z: number): number {
    const c = Math.floor((x - this.x + this.span / 2) / this.cell);
    const r = Math.floor((z - this.z + this.span / 2) / this.cell);
    if (c < 0 || r < 0 || c >= BLIGHT_GRID || r >= BLIGHT_GRID) return 0;
    return this.level[r * BLIGHT_GRID + c]!;
  }
}
