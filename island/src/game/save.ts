import type { PlayableId, Settings, WildId } from '../core/contracts.ts';
import { HERO_ORDER, PLAYABLE_ORDER } from './tuning.ts';

export interface SaveData {
  tamed: WildId[];
  team: PlayableId[];
  bestSeconds: number | null;
  tutorialDone: boolean;
  settings: Settings;
}

export const SAVE_KEY = 'arcane-familiars-island-save-v1';

function touchDevice(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches
    );
  } catch {
    return false;
  }
}

export function defaultSettings(): Settings {
  return { music: 0.7, sfx: 0.85, shake: true, quality: touchDevice() ? 'low' : 'high', aim: 'auto' };
}

export function starterTeam(): PlayableId[] {
  return [...HERO_ORDER];
}

export function isPlayableId(value: unknown): value is PlayableId {
  return typeof value === 'string' && (PLAYABLE_ORDER as readonly string[]).includes(value);
}

/** Shape check only: exactly three different known playable familiars. */
export function isPlayableTeam(value: unknown): value is PlayableId[] {
  if (!Array.isArray(value) || value.length !== 3) return false;
  if (!value.every(isPlayableId)) return false;
  return new Set(value).size === 3;
}

/** Saved/selected team check: three different familiars that are starters or unlocked in `tamed`. */
export function validTeamForUnlocked(value: unknown, tamed: readonly WildId[]): PlayableId[] {
  if (!isPlayableTeam(value)) return starterTeam();
  for (const id of value) {
    if ((HERO_ORDER as readonly string[]).includes(id)) continue;
    if (!(tamed as readonly string[]).includes(id)) return starterTeam();
  }
  return [...value];
}

export function unlockedWilds(save: Pick<SaveData, 'tamed'>): WildId[] {
  return save.tamed.filter((id): id is WildId => id === 'fernhop' || id === 'zephyrPip' || id === 'honeyguard');
}

export function defaultSave(): SaveData {
  return { tamed: [], team: starterTeam(), bestSeconds: null, tutorialDone: false, settings: defaultSettings() };
}

function storage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function loadSave(): SaveData {
  const base = defaultSave();
  const st = storage();
  if (!st) return base;
  try {
    const raw = st.getItem(SAVE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    const tamed = Array.isArray(parsed.tamed)
      ? parsed.tamed.filter((v): v is WildId => v === 'fernhop' || v === 'zephyrPip' || v === 'honeyguard')
      : [];
    const best =
      typeof parsed.bestSeconds === 'number' && Number.isFinite(parsed.bestSeconds) && parsed.bestSeconds > 0
        ? parsed.bestSeconds
        : null;
    const s = (parsed.settings ?? {}) as Partial<Settings>;
    const settings: Settings = {
      music: typeof s.music === 'number' ? Math.min(1, Math.max(0, s.music)) : base.settings.music,
      sfx: typeof s.sfx === 'number' ? Math.min(1, Math.max(0, s.sfx)) : base.settings.sfx,
      shake: typeof s.shake === 'boolean' ? s.shake : base.settings.shake,
      quality: s.quality === 'low' || s.quality === 'high' ? s.quality : base.settings.quality,
      aim: s.aim === 'mouse' ? 'mouse' : 'auto',
    };
    const cleanTamed = Array.from(new Set(tamed));
    return {
      tamed: cleanTamed,
      team: validTeamForUnlocked(parsed.team, cleanTamed),
      bestSeconds: best,
      tutorialDone: parsed.tutorialDone === true,
      settings,
    };
  } catch {
    return base;
  }
}

export function writeSave(data: SaveData): void {
  const st = storage();
  if (!st) return;
  try {
    st.setItem(SAVE_KEY, JSON.stringify(data));
  } catch {
    // Storage can be unavailable in private contexts; saving is best effort.
  }
}

export function addTamed(data: SaveData, id: WildId): boolean {
  if (!data.tamed.includes(id)) {
    data.tamed = [...data.tamed, id];
    writeSave(data);
    return true;
  }
  return false;
}

export function recordBest(data: SaveData, seconds: number): boolean {
  if (data.bestSeconds === null || seconds < data.bestSeconds) {
    data.bestSeconds = seconds;
    writeSave(data);
    return true;
  }
  return false;
}
