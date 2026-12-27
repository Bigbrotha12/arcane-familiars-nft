import type { MusicSet, MusicState, SfxName } from '../core/contracts.ts';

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

export interface MusicSetEntry {
  explore?: MusicEntry;
  battle?: MusicEntry;
  boss?: MusicEntry;
  ambient?: AmbientEntry;
}

export interface AudioManifest {
  music: Partial<Record<Exclude<MusicState, 'none'>, MusicEntry>>;
  sfx: Record<SfxName, SfxEntry>;
  ambient: Record<string, AmbientEntry>;
  sets: Partial<Record<MusicSet, MusicSetEntry>>;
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
  'lavaHarden',
  'glassShatter',
  'lavaSurge',
  'kettleWhistle',
  'freeze',
  'iceCrack',
  'iceLaunch',
  'iceShatter',
  'sweep',
  'windSigh',
  'owlDive',
  'snowRoll',
  'shadeOpen',
  'hide',
  'eyesOpen',
  'ambush',
  'gaze',
  'briar',
  'howl',
  'moonFall',
  'wordWrite',
  'spellCast',
  'wordWipe',
  'strikeOut',
  'wordRead',
  'tideBell',
  'tideRise',
  'paperFold',
  'tabletStamp',
  'guardianAnswer',
  'chargeUp',
  'chargeReady',
  'firestorm',
  'maelstrom',
  'aurora',
  'magmaBurst',
  'crystalBloom',
  'blightBurn',
  'lightsOut',
  'lavaTide',
  'whiteout',
  'shadowHunt',
  'redPen',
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
  lavaHarden: 2,
  glassShatter: 2,
  lavaSurge: 2,
  kettleWhistle: 2,
  freeze: 2,
  iceCrack: 3,
  iceLaunch: 2,
  iceShatter: 2,
  sweep: 1,
  windSigh: 2,
  owlDive: 2,
  snowRoll: 2,
  shadeOpen: 2,
  hide: 2,
  eyesOpen: 2,
  ambush: 2,
  gaze: 2,
  briar: 2,
  howl: 2,
  moonFall: 1,
  wordWrite: 3,
  spellCast: 2,
  wordWipe: 2,
  strikeOut: 2,
  wordRead: 2,
  tideBell: 1,
  tideRise: 2,
  paperFold: 2,
  tabletStamp: 2,
  guardianAnswer: 1,
  chargeUp: 1,
  chargeReady: 2,
  firestorm: 2,
  maelstrom: 2,
  aurora: 2,
  magmaBurst: 2,
  crystalBloom: 2,
  blightBurn: 2,
  lightsOut: 1,
  lavaTide: 1,
  whiteout: 1,
  shadowHunt: 2,
  redPen: 2,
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
  lavaHarden: 0.78,
  glassShatter: 0.88,
  lavaSurge: 0.82,
  kettleWhistle: 0.72,
  freeze: 0.78,
  iceCrack: 0.55,
  iceLaunch: 0.78,
  iceShatter: 0.88,
  sweep: 0.82,
  windSigh: 0.72,
  owlDive: 0.62,
  snowRoll: 0.72,
  shadeOpen: 0.7,
  hide: 0.6,
  eyesOpen: 0.5,
  ambush: 0.9,
  gaze: 0.62,
  briar: 0.72,
  howl: 0.72,
  moonFall: 0.9,
  wordWrite: 0.62,
  spellCast: 0.9,
  wordWipe: 0.55,
  strikeOut: 0.7,
  wordRead: 0.5,
  tideBell: 0.8,
  tideRise: 0.7,
  paperFold: 0.55,
  tabletStamp: 0.75,
  guardianAnswer: 0.9,
  chargeUp: 0.42,
  chargeReady: 0.55,
  firestorm: 0.82,
  maelstrom: 0.8,
  aurora: 0.74,
  magmaBurst: 0.85,
  crystalBloom: 0.78,
  blightBurn: 0.6,
  lightsOut: 0.8,
  lavaTide: 0.85,
  whiteout: 0.8,
  shadowHunt: 0.7,
  redPen: 0.75,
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
  firestorm: { amount: 0.24, hold: 0.08, release: 0.32, intensity: 0.08 },
  maelstrom: { amount: 0.24, hold: 0.08, release: 0.32, intensity: 0.08 },
  aurora: { amount: 0.24, hold: 0.08, release: 0.32, intensity: 0.08 },
  magmaBurst: { amount: 0.24, hold: 0.08, release: 0.32, intensity: 0.08 },
  crystalBloom: { amount: 0.24, hold: 0.08, release: 0.32, intensity: 0.08 },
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
export const MUSIC_SET_CROSSFADE = 1.2;

export const SFX_VOICE_LIMITS: Partial<Record<SfxName, number>> = {
  crystalChime: 4,
  resonance: 1,
  rockfall: 2,
  lavaHarden: 2,
  glassShatter: 2,
  lavaSurge: 2,
  kettleWhistle: 2,
  freeze: 2,
  iceCrack: 3,
  iceLaunch: 3,
  iceShatter: 2,
  sweep: 1,
  windSigh: 1,
  owlDive: 2,
  snowRoll: 2,
  shadeOpen: 2,
  hide: 1,
  eyesOpen: 1,
  ambush: 2,
  gaze: 1,
  briar: 3,
  howl: 2,
  moonFall: 1,
  wordWrite: 2,
  spellCast: 2,
  wordWipe: 1,
  strikeOut: 2,
  wordRead: 1,
  tideBell: 1,
  tideRise: 1,
  paperFold: 3,
  tabletStamp: 2,
  guardianAnswer: 3,
  chargeUp: 1,
  chargeReady: 1,
};

export const CAVES_FOOTSTEP_ECHO = { delay: 0.16, gain: 0.22, pitch: 0.98 };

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
    ending: { files: ['music/ending.ogg'], bpm: 72, beatsPerBar: 4, bars: 22, loop: false, duration: 76 },
  };
}

export function fallbackMusicSets(): Partial<Record<MusicSet, MusicSetEntry>> {
  const sets: Partial<Record<MusicSet, MusicSetEntry>> = {
    ember: {
      explore: {
        files: ['music/ember_explore.ogg'],
        bpm: 60,
        beatsPerBar: 3,
        bars: 20,
        loop: true,
        duration: 60,
      },
      battle: {
        files: ['music/ember_battle_base.ogg', 'music/ember_battle_intensity.ogg'],
        bpm: 128,
        beatsPerBar: 4,
        bars: 32,
        loop: true,
        stems: true,
        duration: 60,
      },
      boss: {
        files: ['music/ember_boss_base.ogg', 'music/ember_boss_intensity.ogg'],
        bpm: 132,
        beatsPerBar: 4,
        bars: 40,
        loop: true,
        stems: true,
        duration: 72.7272,
      },
      ambient: { files: ['ambient/ember.ogg'], loop: true },
    },
    caves: {
      explore: {
        files: ['music/caves_explore.ogg'],
        bpm: 60,
        beatsPerBar: 3,
        bars: 20,
        loop: true,
        duration: 60,
      },
      battle: {
        files: ['music/caves_battle_base.ogg', 'music/caves_battle_intensity.ogg'],
        bpm: 126,
        beatsPerBar: 4,
        bars: 32,
        loop: true,
        stems: true,
        duration: 60.9523,
      },
      boss: {
        files: ['music/caves_boss_base.ogg', 'music/caves_boss_intensity.ogg'],
        bpm: 132,
        beatsPerBar: 4,
        bars: 40,
        loop: true,
        stems: true,
        duration: 72.7272,
      },
      ambient: { files: ['ambient/caves.ogg'], loop: true },
    },
    frost: {
      explore: {
        files: ['music/frost_explore.ogg'],
        bpm: 60,
        beatsPerBar: 3,
        bars: 20,
        loop: true,
        duration: 60,
      },
      battle: {
        files: ['music/frost_battle_base.ogg', 'music/frost_battle_intensity.ogg'],
        bpm: 128,
        beatsPerBar: 4,
        bars: 32,
        loop: true,
        stems: true,
        duration: 60,
      },
      boss: {
        files: ['music/frost_boss_base.ogg', 'music/frost_boss_intensity.ogg'],
        bpm: 120,
        beatsPerBar: 3,
        bars: 48,
        loop: true,
        stems: true,
        duration: 72,
      },
      ambient: { files: ['ambient/frost.ogg'], loop: true },
    },
    forest: {
      explore: {
        files: ['music/forest_explore.ogg'],
        bpm: 72,
        beatsPerBar: 3,
        bars: 24,
        loop: true,
        duration: 60,
      },
      battle: {
        files: ['music/forest_battle_base.ogg', 'music/forest_battle_intensity.ogg'],
        bpm: 132,
        beatsPerBar: 4,
        bars: 32,
        loop: true,
        stems: true,
        duration: 58.1818,
      },
      boss: {
        files: ['music/forest_boss_base.ogg', 'music/forest_boss_intensity.ogg'],
        bpm: 80,
        beatsPerBar: 4,
        bars: 24,
        loop: true,
        stems: true,
        duration: 72,
      },
      ambient: { files: ['ambient/forest.ogg'], loop: true },
    },
    archive: {
      explore: {
        files: ['music/archive_explore.ogg'],
        bpm: 72,
        beatsPerBar: 3,
        bars: 24,
        loop: true,
        duration: 60,
      },
      battle: {
        files: ['music/archive_battle_base.ogg', 'music/archive_battle_intensity.ogg'],
        bpm: 128,
        beatsPerBar: 4,
        bars: 32,
        loop: true,
        stems: true,
        duration: 60,
      },
      boss: {
        files: ['music/archive_boss_base.ogg', 'music/archive_boss_intensity.ogg'],
        bpm: 80,
        beatsPerBar: 4,
        bars: 24,
        loop: true,
        stems: true,
        duration: 72,
      },
      ambient: { files: ['ambient/archive.ogg'], loop: true },
    },
  };
  return sets;
}

export function fallbackManifest(): AudioManifest {
  const sfx = {} as Record<SfxName, SfxEntry>;
  for (const name of SFX_NAMES) {
    const files: string[] = [];
    for (let i = 1; i <= SFX_VARIANTS[name]; i++) files.push(`sfx/${name}_${i}.ogg`);
    sfx[name] = { files, loop: name === 'tameLoop', gain: SFX_GAIN[name] };
  }
  return {
    music: fallbackMusic(),
    sfx,
    ambient: { meadow: { files: ['ambient/meadow.ogg'], loop: true } },
    sets: fallbackMusicSets(),
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function mergeMusicEntry(raw: unknown, fallback: MusicEntry): MusicEntry | null {
  if (!isObject(raw)) return null;
  const files = Array.isArray(raw.files) ? raw.files.filter((f): f is string => typeof f === 'string') : [];
  if (files.length === 0) return null;
  return {
    files,
    bpm: typeof raw.bpm === 'number' && raw.bpm > 0 ? raw.bpm : fallback.bpm,
    beatsPerBar: typeof raw.beatsPerBar === 'number' && raw.beatsPerBar > 0 ? raw.beatsPerBar : fallback.beatsPerBar,
    bars: typeof raw.bars === 'number' && raw.bars > 0 ? raw.bars : fallback.bars,
    loop: typeof raw.loop === 'boolean' ? raw.loop : fallback.loop,
    stems: typeof raw.stems === 'boolean' ? raw.stems : fallback.stems,
    fanfare: typeof raw.fanfare === 'string' ? raw.fanfare : fallback.fanfare,
    fanfareDuration: typeof raw.fanfareDuration === 'number' ? raw.fanfareDuration : fallback.fanfareDuration,
    duration: typeof raw.duration === 'number' ? raw.duration : fallback.duration,
  };
}

function mergeAmbientEntry(raw: unknown, fallback: AmbientEntry): AmbientEntry | null {
  if (!isObject(raw)) return null;
  const files = Array.isArray(raw.files) ? raw.files.filter((f): f is string => typeof f === 'string') : [];
  if (files.length === 0) return null;
  return { files, loop: typeof raw.loop === 'boolean' ? raw.loop : fallback.loop };
}

export function mergeManifest(raw: unknown): AudioManifest {
  const base = fallbackManifest();
  if (!isObject(raw)) return base;
  if (isObject(raw.music)) {
    for (const key of Object.keys(base.music) as Array<Exclude<MusicState, 'none'>>) {
      const fallback = base.music[key]!;
      const merged = mergeMusicEntry(raw.music[key], fallback);
      if (merged) base.music[key] = merged;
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
    const meadow = base.ambient.meadow;
    const merged = mergeAmbientEntry(raw.ambient.meadow, meadow);
    if (merged) base.ambient.meadow = merged;
  }
  if (isObject(raw.sets)) {
    for (const setId of Object.keys(base.sets) as MusicSet[]) {
      const setRaw = raw.sets[setId];
      const setFallback = base.sets[setId];
      if (!isObject(setRaw) || !setFallback) continue;
      const set: MusicSetEntry = { ...setFallback };
      for (const state of ['explore', 'battle', 'boss'] as const) {
        const fallback = setFallback[state];
        if (!fallback) continue;
        const merged = mergeMusicEntry(setRaw[state], fallback);
        if (merged) set[state] = merged;
      }
      if (setFallback.ambient) {
        const merged = mergeAmbientEntry(setRaw.ambient, setFallback.ambient);
        if (merged) set.ambient = merged;
      }
      base.sets[setId] = set;
    }
  }
  return base;
}

export function isMusicSet(value: MusicSet): boolean {
  return value === 'meadow' || value in fallbackMusicSets();
}

export function musicEntryFor(
  manifest: AudioManifest,
  set: MusicSet,
  state: Exclude<MusicState, 'none'>
): MusicEntry | undefined {
  if (set !== 'meadow' && (state === 'explore' || state === 'battle' || state === 'boss')) {
    return manifest.sets[set]?.[state];
  }
  return manifest.music[state];
}

export function ambientEntryFor(manifest: AudioManifest, set: MusicSet): AmbientEntry | undefined {
  if (set !== 'meadow') return manifest.sets[set]?.ambient;
  return manifest.ambient.meadow;
}

export function setFileList(manifest: AudioManifest, set: MusicSet): string[] {
  const files = new Set<string>();
  for (const state of ['explore', 'battle', 'boss'] as const) {
    const entry = musicEntryFor(manifest, set, state);
    if (entry) for (const file of entry.files) files.add(file);
  }
  const ambient = ambientEntryFor(manifest, set);
  if (ambient) for (const file of ambient.files) files.add(file);
  return [...files];
}
