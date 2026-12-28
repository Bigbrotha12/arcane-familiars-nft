import type { Bonds, PlayableId, Settings, StageId, WildId } from '../core/contracts.ts';
import { HERO_ORDER, PLAYABLE_ORDER, WILD_PLAYABLE_ORDER } from './tuning.ts';
import { stageOrder } from './stages/index.ts';
import { parseBonds } from './bond.ts';
import { emptyFeats, parseFeats, type Feats } from './badges.ts';
import { parseCardChoice, type CardChoice } from './team-card.ts';

export interface StageProgress {
  cleared: boolean;
  bestSeconds: number | null;
}

export interface SaveData {
  tamed: WildId[];
  team: PlayableId[];
  bestSeconds: number | null;
  tutorialDone: boolean;
  settings: Settings;
  stages: Partial<Record<StageId, StageProgress>>;
  /** The same for the second journey. */
  second: Partial<Record<StageId, StageProgress>>;
  combos: string[];
  storySeen: string[];
  lastStage: StageId;
  bonds: Bonds;
  feats: Feats;
  /** Null until the player opens the team card for the first time. */
  card: CardChoice | null;
  /** Defeats since the last victory, in stages that go easier on a player who keeps losing. */
  losses?: Partial<Record<StageId, number>>;
}

interface LegacySave {
  tamed: WildId[];
  team: PlayableId[];
  bestSeconds: number | null;
  tutorialDone: boolean;
  settings: Settings;
}

type Losses = NonNullable<SaveData['losses']>;

interface StagesSave {
  stages: Partial<Record<StageId, StageProgress>>;
  second: Partial<Record<StageId, StageProgress>>;
  tamed: WildId[];
  combos: string[];
  storySeen: string[];
  lastStage: StageId;
  bonds: Bonds;
  feats: Feats;
  card: CardChoice | null;
  losses?: Losses;
  team?: PlayableId[];
}

export const SAVE_KEY = 'arcane-familiars-island-save-v1';
export const STAGES_KEY = 'arcane-familiars-island-stages-v1';
export const BEFORE_KEY = 'arcane-familiars-island-before-v1';

export const STAGE_IDS: readonly StageId[] = ['meadow', 'caves', 'ember', 'frost', 'forest', 'archive'];

export function isStageId(value: unknown): value is StageId {
  for (const id of STAGE_IDS) if (id === value) return true;
  return false;
}

export function parseStageId(value: unknown, fallback: StageId = 'meadow'): StageId {
  return isStageId(value) ? value : fallback;
}

const MEADOW_WILDS: readonly WildId[] = ['fernhop', 'zephyrPip', 'honeyguard'];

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
  return {
    music: 0.7,
    sfx: 0.85,
    shake: true,
    quality: touchDevice() ? 'low' : 'high',
    aim: 'auto',
    fixedStick: false,
    holdRepeats: false,
  };
}

export function starterTeam(): PlayableId[] {
  return [...HERO_ORDER];
}

function isWildId(value: unknown): value is WildId {
  return typeof value === 'string' && (WILD_PLAYABLE_ORDER as readonly string[]).includes(value);
}

function isMeadowWildId(value: unknown): value is WildId {
  for (const id of MEADOW_WILDS) if (id === value) return true;
  return false;
}

function isSecondKeyWildId(value: unknown): value is WildId {
  if (typeof value !== 'string') return false;
  for (const id of WILD_PLAYABLE_ORDER) if (id === value) return !isMeadowWildId(id);
  return false;
}

function isSecondKeyPlayable(id: PlayableId): boolean {
  return isSecondKeyWildId(id);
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

function teamForUnlocked(value: unknown, tamed: readonly WildId[]): PlayableId[] | null {
  if (!isPlayableTeam(value)) return null;
  for (const id of value) {
    if ((HERO_ORDER as readonly string[]).includes(id)) continue;
    if (!(tamed as readonly string[]).includes(id)) return null;
  }
  return [...value];
}

/** Saved/selected team check: three different familiars that are starters or unlocked in `tamed`. */
export function validTeamForUnlocked(value: unknown, tamed: readonly WildId[]): PlayableId[] {
  return teamForUnlocked(value, tamed) ?? starterTeam();
}

export function unlockedWilds(save: Pick<SaveData, 'tamed'>): WildId[] {
  return save.tamed.filter((id): id is WildId => isWildId(id));
}

export function defaultSave(): SaveData {
  return {
    tamed: [],
    team: starterTeam(),
    bestSeconds: null,
    tutorialDone: false,
    settings: defaultSettings(),
    stages: {},
    second: {},
    combos: [],
    storySeen: [],
    lastStage: 'meadow',
    bonds: {},
    feats: emptyFeats(),
    card: null,
  };
}

function storage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function uniqueStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && !out.includes(item)) out.push(item);
  }
  return out;
}

function parseStages(raw: unknown): Partial<Record<StageId, StageProgress>> {
  const out: Partial<Record<StageId, StageProgress>> = {};
  if (!isObject(raw)) return out;
  for (const id of STAGE_IDS) {
    const entry = raw[id];
    if (!isObject(entry)) continue;
    const best =
      typeof entry.bestSeconds === 'number' && Number.isFinite(entry.bestSeconds) && entry.bestSeconds > 0
        ? entry.bestSeconds
        : null;
    out[id] = { cleared: entry.cleared === true, bestSeconds: best };
  }
  return out;
}

function parseLosses(raw: unknown): Losses {
  const out: Losses = {};
  if (!isObject(raw)) return out;
  for (const id of STAGE_IDS) {
    const n = raw[id];
    if (typeof n === 'number' && Number.isInteger(n) && n > 0) out[id] = Math.min(n, 99);
  }
  return out;
}

function loadLegacy(st: Storage, fallback: SaveData): { save: LegacySave; valid: boolean } {
  const defaults: LegacySave = {
    tamed: [],
    team: starterTeam(),
    bestSeconds: null,
    tutorialDone: false,
    settings: fallback.settings,
  };
  try {
    const raw = st.getItem(SAVE_KEY);
    if (!raw) return { save: defaults, valid: true };
    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed)) return { save: defaults, valid: false };
    const tamed = Array.isArray(parsed.tamed) ? parsed.tamed.filter((v): v is WildId => isMeadowWildId(v)) : [];
    const cleanTamed = Array.from(new Set(tamed));
    const best =
      typeof parsed.bestSeconds === 'number' && Number.isFinite(parsed.bestSeconds) && parsed.bestSeconds > 0
        ? parsed.bestSeconds
        : null;
    const s = isObject(parsed.settings) ? (parsed.settings as Partial<Settings>) : {};
    const settings: Settings = {
      music: typeof s.music === 'number' ? Math.min(1, Math.max(0, s.music)) : fallback.settings.music,
      sfx: typeof s.sfx === 'number' ? Math.min(1, Math.max(0, s.sfx)) : fallback.settings.sfx,
      shake: typeof s.shake === 'boolean' ? s.shake : fallback.settings.shake,
      quality: s.quality === 'low' || s.quality === 'high' ? s.quality : fallback.settings.quality,
      aim: s.aim === 'mouse' || s.aim === 'manual' ? s.aim : 'auto',
      fixedStick: s.fixedStick === true,
      holdRepeats: s.holdRepeats === true,
    };
    return {
      save: {
        tamed: cleanTamed,
        team: validTeamForUnlocked(parsed.team, cleanTamed),
        bestSeconds: best,
        tutorialDone: parsed.tutorialDone === true,
        settings,
      },
      valid: true,
    };
  } catch {
    return { save: defaults, valid: false };
  }
}

function loadStages(st: Storage): { save: StagesSave; teamRaw: unknown } {
  const defaults: StagesSave = {
    stages: {},
    second: {},
    tamed: [],
    combos: [],
    storySeen: [],
    lastStage: 'meadow',
    bonds: {},
    feats: emptyFeats(),
    card: null,
  };
  try {
    const raw = st.getItem(STAGES_KEY);
    if (!raw) return { save: defaults, teamRaw: undefined };
    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed)) return { save: defaults, teamRaw: undefined };
    const tamed = Array.isArray(parsed.tamed)
      ? Array.from(new Set(parsed.tamed.filter((v): v is WildId => isSecondKeyWildId(v))))
      : [];
    return {
      save: {
        stages: parseStages(parsed.stages),
        second: parseStages(parsed.second),
        tamed,
        combos: uniqueStrings(parsed.combos),
        storySeen: uniqueStrings(parsed.storySeen),
        lastStage: parseStageId(parsed.lastStage),
        bonds: parseBonds(parsed.bonds),
        feats: parseFeats(parsed.feats),
        card: parseCardChoice(parsed.card),
        losses: parseLosses(parsed.losses),
      },
      teamRaw: parsed.team,
    };
  } catch {
    return { save: defaults, teamRaw: undefined };
  }
}

export function loadSave(): SaveData {
  const base = defaultSave();
  const st = storage();
  if (!st) return base;
  const legacy = loadLegacy(st, base);
  const stages = loadStages(st);
  const mergedTamed = [...legacy.save.tamed];
  for (const id of stages.save.tamed) {
    if (!mergedTamed.includes(id)) mergedTamed.push(id);
  }
  const storedTeam = teamForUnlocked(stages.teamRaw, mergedTamed);
  const team = storedTeam ?? legacy.save.team;
  return {
    tamed: mergedTamed,
    team,
    bestSeconds: legacy.save.bestSeconds,
    tutorialDone: legacy.save.tutorialDone,
    settings: legacy.save.settings,
    stages: stages.save.stages,
    second: stages.save.second,
    combos: stages.save.combos,
    storySeen: stages.save.storySeen,
    lastStage: stages.save.lastStage,
    bonds: stages.save.bonds,
    feats: stages.save.feats,
    card: stages.save.card,
    losses: stages.save.losses,
  };
}

function writeLegacy(st: Storage, data: SaveData): void {
  const tamed = Array.from(new Set(data.tamed.filter((id) => isMeadowWildId(id))));
  let team: PlayableId[];
  if (data.team.some((id) => isSecondKeyPlayable(id))) {
    team = starterTeam();
    try {
      const raw = st.getItem(SAVE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isObject(parsed)) {
          const previous = teamForUnlocked(parsed.team, tamed);
          if (previous && !previous.some((id) => isSecondKeyPlayable(id))) team = previous;
        }
      }
    } catch {
      /* keep the starter team when the old key is unreadable */
    }
  } else {
    team = [...data.team];
  }
  const legacy: LegacySave = {
    tamed,
    team,
    bestSeconds: data.bestSeconds,
    tutorialDone: data.tutorialDone,
    settings: data.settings,
  };
  st.setItem(SAVE_KEY, JSON.stringify(legacy));
}

function writeStages(st: Storage, data: SaveData): void {
  const payload: StagesSave = {
    stages: parseStages(data.stages),
    second: parseStages(data.second),
    tamed: Array.from(new Set(data.tamed.filter((id) => isSecondKeyWildId(id)))),
    combos: uniqueStrings(data.combos),
    storySeen: uniqueStrings(data.storySeen),
    lastStage: parseStageId(data.lastStage),
    bonds: parseBonds(data.bonds),
    feats: parseFeats(data.feats),
    card: parseCardChoice(data.card),
    losses: parseLosses(data.losses),
  };
  if (data.team.some((id) => isSecondKeyPlayable(id))) payload.team = [...data.team];
  st.setItem(STAGES_KEY, JSON.stringify(payload));
}

export function writeSave(data: SaveData): void {
  const st = storage();
  if (!st) return;
  try {
    writeLegacy(st, data);
    writeStages(st, data);
  } catch {
    // Storage can be unavailable in private contexts; saving is best effort.
  }
}

/** Everything but the settings and recent defeats, which belong to the device. */
export type PortableSave = Omit<SaveData, 'settings' | 'losses'>;

export function packSave(data: SaveData): PortableSave {
  return {
    tamed: data.tamed,
    team: data.team,
    bestSeconds: data.bestSeconds,
    tutorialDone: data.tutorialDone,
    stages: parseStages(data.stages),
    second: parseStages(data.second),
    combos: data.combos,
    storySeen: data.storySeen,
    lastStage: data.lastStage,
    bonds: parseBonds(data.bonds),
    feats: parseFeats(data.feats),
    card: parseCardChoice(data.card),
  };
}

const shortStrings = (value: unknown): string[] =>
  uniqueStrings(value)
    .filter((s) => s.length < 40)
    .slice(0, 200);

/** Reads a save that came from outside; null when it is not one. */
export function unpackSave(raw: unknown, settings: Settings): SaveData | null {
  if (!isObject(raw) || !Array.isArray(raw.tamed) || !isObject(raw.stages)) return null;
  const tamed = Array.from(new Set(raw.tamed.filter(isWildId)));
  const best = raw.bestSeconds;
  return {
    tamed,
    team: validTeamForUnlocked(raw.team, tamed),
    bestSeconds: typeof best === 'number' && Number.isFinite(best) && best > 0 ? best : null,
    tutorialDone: raw.tutorialDone === true,
    settings: { ...settings },
    stages: parseStages(raw.stages),
    second: parseStages(raw.second),
    combos: shortStrings(raw.combos),
    storySeen: shortStrings(raw.storySeen),
    lastStage: parseStageId(raw.lastStage),
    bonds: parseBonds(raw.bonds),
    feats: parseFeats(raw.feats),
    card: parseCardChoice(raw.card),
  };
}

export function hasProgress(data: SaveData): boolean {
  return data.tutorialDone || data.bestSeconds !== null || data.tamed.length > 0 || Object.keys(data.bonds).length > 0;
}

/** The save that was here before another one was brought in. */
export function loadBefore(settings: Settings): SaveData | null {
  try {
    const raw = storage()?.getItem(BEFORE_KEY);
    return raw ? unpackSave(JSON.parse(raw), settings) : null;
  } catch {
    return null;
  }
}

/** Puts `next` in place of `data` and keeps what was there. False when nothing could be stored; then nothing changes. */
export function replaceSave(data: SaveData, next: SaveData): boolean {
  const st = storage();
  if (!st) return false;
  try {
    if (hasProgress(data)) st.setItem(BEFORE_KEY, JSON.stringify(packSave(data)));
    else st.removeItem(BEFORE_KEY);
  } catch {
    return false;
  }
  Object.assign(data, next, { settings: data.settings });
  writeSave(data);
  return true;
}

export function addTamed(data: SaveData, id: WildId): boolean {
  if (!data.tamed.includes(id)) {
    data.tamed = [...data.tamed, id];
    writeSave(data);
    return true;
  }
  return false;
}

export function recordBest(data: SaveData, seconds: number, stage: StageId = 'meadow'): boolean {
  const current = data.stages[stage];
  const previousBest =
    stage === 'meadow' ? (data.bestSeconds ?? current?.bestSeconds ?? null) : (current?.bestSeconds ?? null);
  const valid = Number.isFinite(seconds) && seconds > 0;
  const improved = valid && (previousBest === null || seconds < previousBest);
  const bestSeconds = improved ? seconds : previousBest;
  const changed =
    improved ||
    !current ||
    !current.cleared ||
    current.bestSeconds !== bestSeconds ||
    (stage === 'meadow' && (data.bestSeconds === null || (improved && data.bestSeconds !== seconds)));
  if (!changed) return false;
  data.stages = { ...data.stages, [stage]: { cleared: true, bestSeconds } };
  if (stage === 'meadow' && (improved || data.bestSeconds === null)) {
    data.bestSeconds = bestSeconds;
  }
  writeSave(data);
  return improved;
}

export function recordSecond(data: SaveData, seconds: number, stage: StageId): boolean {
  const best = data.second[stage]?.bestSeconds ?? null;
  const improved = Number.isFinite(seconds) && seconds > 0 && (best === null || seconds < best);
  data.second = { ...data.second, [stage]: { cleared: true, bestSeconds: improved ? seconds : best } };
  writeSave(data);
  return improved;
}

export function isStageUnlocked(save: Pick<SaveData, 'stages' | 'bestSeconds'>, id: StageId): boolean {
  if (id === 'meadow') return true;
  for (const def of stageOrder()) {
    if (def.next !== id) continue;
    if (save.stages[def.id]?.cleared === true) return true;
    if (def.id === 'meadow' && save.bestSeconds !== null) return true;
  }
  return false;
}

export function discoverCombo(data: SaveData, id: string): boolean {
  if (data.combos.includes(id)) return false;
  data.combos = [...data.combos, id];
  writeSave(data);
  return true;
}

export function markStorySeen(data: SaveData, id: string): boolean {
  if (data.storySeen.includes(id)) return false;
  data.storySeen = [...data.storySeen, id];
  writeSave(data);
  return true;
}
