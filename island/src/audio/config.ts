import type { MusicState, SfxName } from '../core/contracts.ts';

export interface MusicEntry {
  files: string[];
  bpm: number;
  beatsPerBar: number;
  bars: number;
  loop: boolean;
  stems?: boolean;
  fanfare?: string;
  fanfareDuration?: number;
  duration?: number;
}

export interface SfxEntry {
  files: string[];
  loop: boolean;
  gain: number;
}

export interface AmbientEntry {
  files: string[];
  loop: boolean;
}

export interface AudioManifest {
  music: Partial<Record<Exclude<MusicState, 'none'>, MusicEntry>>;
  sfx: Record<SfxName, SfxEntry>;
  ambient: Record<string, AmbientEntry>;
}

export const SFX_NAMES: SfxName[] = [
  'uiHover',
  'uiClick',
  'uiPick',
  'swing1',
  'swing2',
  'swing3',
  'hit',
  'critHit',
  'hurt',
  'dodge',
  'swap',
  'fireCast',
  'fireBurst',
  'waterCast',
  'waterBurst',
  'lightCast',
  'lightBurst',
  'windCast',
  'earthSlam',
  'steam',
  'prism',
  'solarFlare',
  'heal',
  'warn',
  'tameLoop',
  'tameSuccess',
  'enemyFaint',
  'heroFaint',
  'bridge',
  'barrier',
  'arenaClear',
  'bossRoar',
  'bossCharge',
  'bossPhase',
  'victory',
  'defeat',
  'footstep',
  'hitHeavy',
  'abilityReady',
  'denied',
  'tutorialStep',
  'gale',
  'bloom',
  'crystalChime',
  'resonance',
  'rockfall',
];

export const SFX_VARIANTS: Record<SfxName, number> = {
  uiHover: 2,
  uiClick: 2,
  uiPick: 2,
  swing1: 2,
  swing2: 2,
  swing3: 2,
  hit: 3,
  critHit: 2,
  hurt: 2,
  dodge: 2,
  swap: 2,
  fireCast: 2,
  fireBurst: 2,
  waterCast: 2,
  waterBurst: 2,
  lightCast: 2,
  lightBurst: 2,
  windCast: 2,
  earthSlam: 2,
  steam: 2,
  prism: 2,
  solarFlare: 1,
  heal: 2,
  warn: 1,
  tameLoop: 1,
  tameSuccess: 1,
  enemyFaint: 2,
  heroFaint: 1,
  bridge: 1,
  barrier: 1,
  arenaClear: 1,
  bossRoar: 1,
  bossCharge: 1,
  bossPhase: 1,
  victory: 1,
  defeat: 1,
  footstep: 3,
  hitHeavy: 2,
  abilityReady: 2,
  denied: 2,
  tutorialStep: 2,
  gale: 2,
  bloom: 2,
  crystalChime: 2,
  resonance: 1,
  rockfall: 2,
};

export const SFX_GAIN: Record<SfxName, number> = {
  uiHover: 0.22,
  uiClick: 0.38,
  uiPick: 0.45,
  swing1: 0.55,
  swing2: 0.55,
  swing3: 0.6,
  hit: 0.78,
  critHit: 0.95,
  hurt: 0.7,
  dodge: 0.45,
  swap: 0.58,
  fireCast: 0.65,
  fireBurst: 0.78,
  waterCast: 0.62,
  waterBurst: 0.72,
  lightCast: 0.6,
  lightBurst: 0.72,
  windCast: 0.55,
  earthSlam: 0.85,
  steam: 0.62,
  prism: 0.78,
  solarFlare: 0.85,
  heal: 0.58,
  warn: 0.62,
  tameLoop: 0.42,
  tameSuccess: 0.72,
  enemyFaint: 0.55,
  heroFaint: 0.7,
  bridge: 0.7,
  barrier: 0.62,
  arenaClear: 0.78,
  bossRoar: 0.9,
  bossCharge: 0.72,
  bossPhase: 0.92,
  victory: 0.75,
  defeat: 0.72,
  footstep: 0.3,
  hitHeavy: 0.95,
  abilityReady: 0.42,
  denied: 0.5,
  tutorialStep: 0.55,
  gale: 0.78,
  bloom: 0.78,
  crystalChime: 0.78,
  resonance: 0.85,
  rockfall: 0.85,
};

export interface DuckSpec {
  amount: number;
  hold: number;
  release: number;
  intensity: number;
}

export const BIG_HITS: Partial<Record<SfxName, DuckSpec>> = {
  hit: { amount: 0.1, hold: 0.03, release: 0.16, intensity: 0.02 },
  hitHeavy: { amount: 0.22, hold: 0.06, release: 0.26, intensity: 0.08 },
  critHit: { amount: 0.28, hold: 0.06, release: 0.28, intensity: 0.08 },
  fireBurst: { amount: 0.12, hold: 0.04, release: 0.18, intensity: 0.04 },
  waterBurst: { amount: 0.12, hold: 0.04, release: 0.18, intensity: 0.04 },
  lightBurst: { amount: 0.14, hold: 0.05, release: 0.2, intensity: 0.05 },
  earthSlam: { amount: 0.32, hold: 0.09, release: 0.34, intensity: 0.12 },
  prism: { amount: 0.28, hold: 0.09, release: 0.34, intensity: 0.12 },
  solarFlare: { amount: 0.4, hold: 0.14, release: 0.45, intensity: 0.22 },
  heal: { amount: 0.08, hold: 0.04, release: 0.2, intensity: 0.02 },
  gale: { amount: 0.24, hold: 0.08, release: 0.32, intensity: 0.08 },
  bloom: { amount: 0.22, hold: 0.08, release: 0.3, intensity: 0.07 },
  tameSuccess: { amount: 0.2, hold: 0.08, release: 0.3, intensity: 0.06 },
  arenaClear: { amount: 0.3, hold: 0.12, release: 0.4, intensity: 0.1 },
  bridge: { amount: 0.24, hold: 0.1, release: 0.35, intensity: 0.06 },
  barrier: { amount: 0.22, hold: 0.08, release: 0.3, intensity: 0.05 },
  bossRoar: { amount: 0.42, hold: 0.2, release: 0.5, intensity: 0.24 },
  bossCharge: { amount: 0.22, hold: 0.08, release: 0.3, intensity: 0.1 },
  bossPhase: { amount: 0.5, hold: 0.25, release: 0.6, intensity: 0.3 },
  victory: { amount: 0.18, hold: 0.1, release: 0.35, intensity: 0.05 },
  defeat: { amount: 0.18, hold: 0.1, release: 0.35, intensity: 0.05 },
};

/** Constant music trim in dB relative to the old unity-gain output. */
export const MUSIC_TRIM_DB = -3.3;
/** Power taper applied to both sliders so low settings move less abruptly. */
export const VOLUME_CURVE_EXP = 1.2;

function unitClamp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/** Music slider 0..1 -> linear gain. 0 is exact silence, 0.7 is -7.0 dB, 1.0 is -3.3 dB. */
export function musicSliderGain(value: number): number {
  const v = unitClamp(value);
  if (v <= 0) return 0;
  return Math.pow(10, MUSIC_TRIM_DB / 20) * Math.pow(v, VOLUME_CURVE_EXP);
}

export function musicSliderDb(value: number): number {
  const gain = musicSliderGain(value);
  return gain <= 0 ? -Infinity : 20 * Math.log10(gain);
}

/** SFX slider 0..1 -> linear gain (perceptual taper, unity at 100%). */
export function sfxSliderGain(value: number): number {
  const v = unitClamp(value);
  if (v <= 0) return 0;
  return Math.pow(v, VOLUME_CURVE_EXP);
}

export function sfxSliderDb(value: number): number {
  const gain = sfxSliderGain(value);
  return gain <= 0 ? -Infinity : 20 * Math.log10(gain);
}

export const MAX_VOICES_PER_SOUND = 6;
export const MAX_VOICES_TOTAL = 28;
export const PITCH_JITTER = 0.04;
export const DEFAULT_LISTENER_REF = 7.5;

export function fallbackMusic(): Partial<Record<Exclude<MusicState, 'none'>, MusicEntry>> {
  return {
    title: { files: ['music/title.ogg'], bpm: 72, beatsPerBar: 3, bars: 16, loop: true, duration: 40 },
    explore: { files: ['music/explore.ogg'], bpm: 96, beatsPerBar: 3, bars: 32, loop: true, duration: 60 },
    battle: {
      files: ['music/battle_base.ogg', 'music/battle_intensity.ogg'],
      bpm: 138,
      beatsPerBar: 4,
      bars: 32,
      loop: true,
      stems: true,
      duration: 55.652224,
    },
    boss: {
      files: ['music/boss_base.ogg', 'music/boss_intensity.ogg'],
      bpm: 150,
      beatsPerBar: 4,
      bars: 48,
      loop: true,
      stems: true,
      duration: 76.8,
    },
    victory: {
      files: ['music/victory_loop.ogg'],
      fanfare: 'music/victory_fanfare.ogg',
      bpm: 72,
      beatsPerBar: 3,
      bars: 8,
      loop: true,
      fanfareDuration: 8,
      duration: 20,
    },
    defeat: { files: ['music/defeat.ogg'], bpm: 60, beatsPerBar: 3, bars: 2, loop: false, duration: 6 },
  };
}

export function fallbackManifest(): AudioManifest {
  const sfx = {} as Record<SfxName, SfxEntry>;
  for (const name of SFX_NAMES) {
    const files: string[] = [];
    const count = SFX_VARIANTS[name];
    for (let i = 1; i <= count; i++) files.push(`sfx/${name}_${i}.ogg`);
    sfx[name] = { files, loop: name === 'tameLoop', gain: SFX_GAIN[name] };
  }
  return {
    music: fallbackMusic(),
    sfx,
    ambient: { meadow: { files: ['ambient/meadow.ogg'], loop: true } },
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function mergeManifest(raw: unknown): AudioManifest {
  const base = fallbackManifest();
  if (!isObject(raw)) return base;
  if (isObject(raw.music)) {
    for (const key of Object.keys(base.music) as Array<Exclude<MusicState, 'none'>>) {
      const entry = raw.music[key];
      if (!isObject(entry)) continue;
      const files = Array.isArray(entry.files) ? entry.files.filter((f): f is string => typeof f === 'string') : [];
      if (files.length === 0) continue;
      const fallback = base.music[key]!;
      base.music[key] = {
        files,
        bpm: typeof entry.bpm === 'number' && entry.bpm > 0 ? entry.bpm : fallback.bpm,
        beatsPerBar:
          typeof entry.beatsPerBar === 'number' && entry.beatsPerBar > 0 ? entry.beatsPerBar : fallback.beatsPerBar,
        bars: typeof entry.bars === 'number' && entry.bars > 0 ? entry.bars : fallback.bars,
        loop: typeof entry.loop === 'boolean' ? entry.loop : fallback.loop,
        stems: typeof entry.stems === 'boolean' ? entry.stems : fallback.stems,
        fanfare: typeof entry.fanfare === 'string' ? entry.fanfare : fallback.fanfare,
        fanfareDuration: typeof entry.fanfareDuration === 'number' ? entry.fanfareDuration : fallback.fanfareDuration,
        duration: typeof entry.duration === 'number' ? entry.duration : fallback.duration,
      };
    }
  }
  if (isObject(raw.sfx)) {
    for (const name of SFX_NAMES) {
      const entry = raw.sfx[name];
      if (!isObject(entry)) continue;
      const files = Array.isArray(entry.files) ? entry.files.filter((f): f is string => typeof f === 'string') : [];
      if (files.length === 0) continue;
      base.sfx[name] = {
        files,
        loop: typeof entry.loop === 'boolean' ? entry.loop : base.sfx[name].loop,
        gain: SFX_GAIN[name],
      };
    }
  }
  if (isObject(raw.ambient)) {
    const meadow = raw.ambient.meadow;
    if (isObject(meadow)) {
      const files = Array.isArray(meadow.files) ? meadow.files.filter((f): f is string => typeof f === 'string') : [];
      if (files.length > 0) {
        base.ambient.meadow = { files, loop: typeof meadow.loop === 'boolean' ? meadow.loop : true };
      }
    }
  }
  return base;
}
