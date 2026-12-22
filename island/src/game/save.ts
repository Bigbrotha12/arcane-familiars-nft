import type { Settings, WildId } from '../core/contracts.ts';

export interface SaveData {
  tamed: WildId[];
  bestSeconds: number | null;
  tutorialDone: boolean;
  settings: Settings;
}

export const SAVE_KEY = 'arcane-familiars-island-save-v1';

export function defaultSettings(): Settings {
  return { music: 0.7, sfx: 0.85, shake: true, quality: 'high', aim: 'auto' };
}

export function defaultSave(): SaveData {
  return { tamed: [], bestSeconds: null, tutorialDone: false, settings: defaultSettings() };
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
    const best = typeof parsed.bestSeconds === 'number' && Number.isFinite(parsed.bestSeconds) && parsed.bestSeconds > 0
      ? parsed.bestSeconds
      : null;
    const s = (parsed.settings ?? {}) as Partial<Settings>;
    const settings: Settings = {
      music: typeof s.music === 'number' ? Math.min(1, Math.max(0, s.music)) : base.settings.music,
      sfx: typeof s.sfx === 'number' ? Math.min(1, Math.max(0, s.sfx)) : base.settings.sfx,
      shake: typeof s.shake === 'boolean' ? s.shake : base.settings.shake,
      quality: s.quality === 'low' ? 'low' : 'high',
      aim: s.aim === 'mouse' ? 'mouse' : 'auto',
    };
    return {
      tamed: Array.from(new Set(tamed)), bestSeconds: best,
      tutorialDone: parsed.tutorialDone === true, settings,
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

export function addTamed(data: SaveData, id: WildId): void {
  if (!data.tamed.includes(id)) {
    data.tamed = [...data.tamed, id];
    writeSave(data);
  }
}

export function recordBest(data: SaveData, seconds: number): boolean {
  if (data.bestSeconds === null || seconds < data.bestSeconds) {
    data.bestSeconds = seconds;
    writeSave(data);
    return true;
  }
  return false;
}
