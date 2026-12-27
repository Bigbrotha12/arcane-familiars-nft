export type Mood =
  | 'title'
  | 'meadow'
  | 'meadowNight'
  | 'meadowNightBoss'
  | 'boss'
  | 'victory'
  | 'caves'
  | 'cavesBoss'
  | 'cavesDark'
  | 'cavesDarkBoss'
  | 'ember'
  | 'emberBoss'
  | 'emberTide'
  | 'emberTideBoss'
  | 'frost'
  | 'frostBoss'
  | 'frostNight'
  | 'frostNightBoss'
  | 'forest'
  | 'forestBoss'
  | 'forestNight'
  | 'forestNightBoss'
  | 'archive'
  | 'archiveBoss'
  | 'archiveNight'
  | 'archiveNightBoss';

export interface MoodParams {
  exposure: number;
  contrast: number;
  saturation: number;
  shadowTint: [number, number, number];
  highlightTint: [number, number, number];
  bloom: number;
  bloomTint: [number, number, number];
  vignette: number;
  grain: number;
}

type Tuple = [number, number, number];

export const MOODS: Record<Mood, MoodParams> = {
  title: {
    exposure: 1.0,
    contrast: 1.03,
    saturation: 1.08,
    shadowTint: [0.94, 0.9, 1.09],
    highlightTint: [1.17, 1.04, 0.78],
    bloom: 0.72,
    bloomTint: [1.12, 0.95, 0.72],
    vignette: 0.32,
    grain: 0.022,
  },
  meadow: {
    exposure: 0.96,
    contrast: 1.04,
    saturation: 1.08,
    shadowTint: [0.97, 0.98, 1.04],
    highlightTint: [1.03, 1.0, 0.96],
    bloom: 0.55,
    bloomTint: [1.0, 0.98, 0.93],
    vignette: 0.24,
    grain: 0.016,
  },
  meadowNight: {
    exposure: 0.88,
    contrast: 1.08,
    saturation: 1.08,
    shadowTint: [0.74, 0.86, 1.2],
    highlightTint: [0.88, 0.98, 1.14],
    bloom: 0.75,
    bloomTint: [0.88, 0.96, 1.12],
    vignette: 0.38,
    grain: 0.02,
  },
  meadowNightBoss: {
    exposure: 0.88,
    contrast: 1.13,
    saturation: 1.12,
    shadowTint: [0.76, 0.82, 1.24],
    highlightTint: [1.0, 0.9, 1.16],
    bloom: 0.85,
    bloomTint: [1.0, 0.86, 1.12],
    vignette: 0.46,
    grain: 0.024,
  },
  boss: {
    exposure: 0.9,
    contrast: 1.13,
    saturation: 1.12,
    shadowTint: [0.76, 1.03, 1.18],
    highlightTint: [1.17, 0.86, 1.1],
    bloom: 0.78,
    bloomTint: [1.08, 0.82, 1.02],
    vignette: 0.46,
    grain: 0.026,
  },
  victory: {
    exposure: 1.04,
    contrast: 1.03,
    saturation: 1.1,
    shadowTint: [1.0, 0.94, 0.95],
    highlightTint: [1.22, 1.08, 0.72],
    bloom: 0.86,
    bloomTint: [1.14, 0.96, 0.68],
    vignette: 0.3,
    grain: 0.022,
  },
  caves: {
    exposure: 1.0,
    contrast: 1.02,
    saturation: 0.96,
    shadowTint: [0.95, 0.94, 1.06],
    highlightTint: [1.06, 1.02, 0.96],
    bloom: 0.8,
    bloomTint: [0.9, 0.95, 1.08],
    vignette: 0.34,
    grain: 0.018,
  },
  cavesBoss: {
    exposure: 1.0,
    contrast: 1.05,
    saturation: 0.98,
    shadowTint: [0.9, 0.92, 1.1],
    highlightTint: [0.98, 1.02, 1.1],
    bloom: 0.9,
    bloomTint: [0.86, 0.92, 1.12],
    vignette: 0.42,
    grain: 0.018,
  },
  cavesDark: {
    exposure: 1.0,
    contrast: 1.06,
    saturation: 1.02,
    shadowTint: [0.82, 0.88, 1.14],
    highlightTint: [1.08, 1.03, 0.94],
    bloom: 0.85,
    bloomTint: [0.94, 0.98, 1.06],
    vignette: 0.42,
    grain: 0.02,
  },
  cavesDarkBoss: {
    exposure: 1.0,
    contrast: 1.09,
    saturation: 1.02,
    shadowTint: [0.82, 0.84, 1.18],
    highlightTint: [1.02, 1.02, 1.08],
    bloom: 0.95,
    bloomTint: [0.9, 0.94, 1.12],
    vignette: 0.48,
    grain: 0.02,
  },
  ember: {
    exposure: 1.02,
    contrast: 1.05,
    saturation: 1.06,
    shadowTint: [1.07, 0.96, 0.93],
    highlightTint: [0.97, 1.0, 1.07],
    bloom: 0.65,
    bloomTint: [1.08, 0.94, 0.78],
    vignette: 0.26,
    grain: 0.014,
  },
  emberBoss: {
    exposure: 1.02,
    contrast: 1.1,
    saturation: 1.1,
    shadowTint: [1.07, 0.96, 0.93],
    highlightTint: [0.97, 1.0, 1.07],
    bloom: 0.65,
    bloomTint: [1.08, 0.94, 0.78],
    vignette: 0.34,
    grain: 0.014,
  },
  emberTide: {
    exposure: 0.93,
    contrast: 1.1,
    saturation: 1.08,
    shadowTint: [0.95, 0.88, 1.1],
    highlightTint: [1.1, 0.98, 0.88],
    bloom: 0.72,
    bloomTint: [1.12, 0.9, 0.7],
    vignette: 0.38,
    grain: 0.016,
  },
  emberTideBoss: {
    exposure: 0.92,
    contrast: 1.13,
    saturation: 1.1,
    shadowTint: [0.98, 0.85, 1.06],
    highlightTint: [1.12, 0.96, 0.86],
    bloom: 0.76,
    bloomTint: [1.14, 0.88, 0.66],
    vignette: 0.44,
    grain: 0.016,
  },
  frost: {
    exposure: 1.0,
    contrast: 1.05,
    saturation: 1.05,
    shadowTint: [0.9, 0.95, 1.16],
    highlightTint: [1.17, 1.04, 0.85],
    bloom: 0.5,
    bloomTint: [1.0, 0.98, 1.04],
    vignette: 0.24,
    grain: 0.012,
  },
  frostBoss: {
    exposure: 1.0,
    contrast: 1.1,
    saturation: 1.08,
    shadowTint: [0.9, 0.95, 1.16],
    highlightTint: [1.17, 1.04, 0.85],
    bloom: 0.5,
    bloomTint: [1.0, 0.98, 1.04],
    vignette: 0.34,
    grain: 0.012,
  },
  frostNight: {
    exposure: 0.96,
    contrast: 1.08,
    saturation: 1.08,
    shadowTint: [0.84, 0.94, 1.22],
    highlightTint: [1.14, 1.0, 0.88],
    bloom: 0.66,
    bloomTint: [1.1, 0.95, 0.84],
    vignette: 0.34,
    grain: 0.014,
  },
  frostNightBoss: {
    exposure: 0.96,
    contrast: 1.1,
    saturation: 1.08,
    shadowTint: [0.84, 0.94, 1.22],
    highlightTint: [1.14, 1.0, 0.88],
    bloom: 0.66,
    bloomTint: [1.1, 0.95, 0.84],
    vignette: 0.4,
    grain: 0.014,
  },
  forest: {
    exposure: 1.0,
    contrast: 1.06,
    saturation: 1.05,
    shadowTint: [0.86, 1.0, 1.1],
    highlightTint: [1.1, 1.05, 0.95],
    bloom: 0.55,
    bloomTint: [1.04, 1.0, 0.94],
    vignette: 0.28,
    grain: 0.012,
  },
  forestBoss: {
    exposure: 1.0,
    contrast: 1.1,
    saturation: 1.08,
    shadowTint: [0.86, 1.0, 1.1],
    highlightTint: [1.1, 1.05, 0.95],
    bloom: 0.55,
    bloomTint: [1.04, 1.0, 0.94],
    vignette: 0.36,
    grain: 0.012,
  },
  forestNight: {
    exposure: 0.97,
    contrast: 1.1,
    saturation: 1.06,
    shadowTint: [0.94, 0.98, 1.12],
    highlightTint: [1.12, 1.02, 0.9],
    bloom: 0.72,
    bloomTint: [1.08, 0.98, 0.9],
    vignette: 0.36,
    grain: 0.014,
  },
  forestNightBoss: {
    exposure: 0.97,
    contrast: 1.1,
    saturation: 1.06,
    shadowTint: [0.94, 0.98, 1.12],
    highlightTint: [1.12, 1.02, 0.9],
    bloom: 0.72,
    bloomTint: [1.08, 0.98, 0.9],
    vignette: 0.4,
    grain: 0.014,
  },
  archive: {
    exposure: 1.05,
    contrast: 1.03,
    saturation: 1.05,
    shadowTint: [0.86, 1.04, 1.07],
    highlightTint: [1.09, 1.04, 0.94],
    bloom: 0.45,
    bloomTint: [1.02, 1.0, 0.96],
    vignette: 0.2,
    grain: 0.01,
  },
  archiveBoss: {
    exposure: 1.05,
    contrast: 1.08,
    saturation: 1.05,
    shadowTint: [0.86, 1.04, 1.07],
    highlightTint: [1.09, 1.04, 0.94],
    bloom: 0.45,
    bloomTint: [1.02, 1.0, 0.96],
    vignette: 0.3,
    grain: 0.01,
  },
  archiveNight: {
    exposure: 1.0,
    contrast: 1.08,
    saturation: 1.08,
    shadowTint: [0.96, 0.96, 1.12],
    highlightTint: [1.12, 1.02, 0.9],
    bloom: 0.62,
    bloomTint: [1.08, 0.96, 0.9],
    vignette: 0.32,
    grain: 0.012,
  },
  archiveNightBoss: {
    exposure: 1.0,
    contrast: 1.1,
    saturation: 1.08,
    shadowTint: [0.98, 0.94, 1.1],
    highlightTint: [1.14, 1.0, 0.9],
    bloom: 0.62,
    bloomTint: [1.1, 0.95, 0.9],
    vignette: 0.38,
    grain: 0.012,
  },
};

export type MutableMood = MoodParams;

function copyInto(dst: MutableMood, src: MoodParams): void {
  dst.exposure = src.exposure;
  dst.contrast = src.contrast;
  dst.saturation = src.saturation;
  dst.shadowTint[0] = src.shadowTint[0];
  dst.shadowTint[1] = src.shadowTint[1];
  dst.shadowTint[2] = src.shadowTint[2];
  dst.highlightTint[0] = src.highlightTint[0];
  dst.highlightTint[1] = src.highlightTint[1];
  dst.highlightTint[2] = src.highlightTint[2];
  dst.bloom = src.bloom;
  dst.bloomTint[0] = src.bloomTint[0];
  dst.bloomTint[1] = src.bloomTint[1];
  dst.bloomTint[2] = src.bloomTint[2];
  dst.vignette = src.vignette;
  dst.grain = src.grain;
}

function cloneMood(src: MoodParams): MutableMood {
  return {
    exposure: src.exposure,
    contrast: src.contrast,
    saturation: src.saturation,
    shadowTint: [...src.shadowTint] as Tuple,
    highlightTint: [...src.highlightTint] as Tuple,
    bloom: src.bloom,
    bloomTint: [...src.bloomTint] as Tuple,
    vignette: src.vignette,
    grain: src.grain,
  };
}

function lerpTuple(dst: Tuple, a: Tuple, b: Tuple, t: number): void {
  dst[0] = a[0] + (b[0] - a[0]) * t;
  dst[1] = a[1] + (b[1] - a[1]) * t;
  dst[2] = a[2] + (b[2] - a[2]) * t;
}

/** Mood params blended over 1.5 s; `current` is updated in place for zero-alloc reads. */
export class MoodBlend {
  readonly duration: number;
  current: MutableMood;
  private from: MutableMood;
  private to: MutableMood;
  private t = 1;

  constructor(initial: Mood = 'meadow', duration = 1.5) {
    this.duration = duration;
    this.current = cloneMood(MOODS[initial]);
    this.from = cloneMood(MOODS[initial]);
    this.to = cloneMood(MOODS[initial]);
    this.t = 1;
  }

  get active(): boolean {
    return this.t < 1;
  }

  set(mood: Mood): void {
    copyInto(this.from, this.current);
    copyInto(this.to, MOODS[mood]);
    this.t = 0;
  }

  update(dt: number): void {
    if (!(dt > 0) || this.t >= 1) return;
    this.t = Math.min(1, this.t + dt / this.duration);
    const raw = this.t;
    const e = raw * raw * (3 - 2 * raw);
    const c = this.current;
    const a = this.from;
    const b = this.to;
    c.exposure = a.exposure + (b.exposure - a.exposure) * e;
    c.contrast = a.contrast + (b.contrast - a.contrast) * e;
    c.saturation = a.saturation + (b.saturation - a.saturation) * e;
    lerpTuple(c.shadowTint, a.shadowTint, b.shadowTint, e);
    lerpTuple(c.highlightTint, a.highlightTint, b.highlightTint, e);
    c.bloom = a.bloom + (b.bloom - a.bloom) * e;
    lerpTuple(c.bloomTint, a.bloomTint, b.bloomTint, e);
    c.vignette = a.vignette + (b.vignette - a.vignette) * e;
    c.grain = a.grain + (b.grain - a.grain) * e;
  }
}
