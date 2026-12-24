import type { CodexData, PlayableId, StageId } from './types.ts';

/** What this browser's own game has got up to. */
export interface Marks {
  tamed: ReadonlySet<PlayableId>;
  combos: ReadonlySet<string>;
  freed: ReadonlySet<StageId>;
  team: readonly PlayableId[];
}

type Roster = Pick<CodexData, 'familiars' | 'starters' | 'places' | 'save'>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function read(store: Pick<Storage, 'getItem'>, key: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(store.getItem(key) ?? 'null');
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

/** Reads both save entries the way the game does. Null without a save the codex can read. It never writes. */
export function readMarks(store: Pick<Storage, 'getItem'> | null, codex: Roster): Marks | null {
  if (!store) return null;
  const { meadowKey, stagesKey, meadowWilds } = codex.save;
  const meadow = read(store, meadowKey);
  const later = read(store, stagesKey);
  if (!meadow && !later) return null;

  const wilds = codex.familiars.filter((f) => f.home !== null).map((f) => f.id);
  const fromMeadow = strings(meadow?.tamed);
  const fromLater = strings(later?.tamed);
  const tamed = new Set(wilds.filter((id) => (meadowWilds.includes(id) ? fromMeadow : fromLater).includes(id)));

  const stages = isRecord(later?.stages) ? later.stages : {};
  const freed = new Set<StageId>();
  for (const { id } of codex.places) {
    const stage = stages[id];
    if (isRecord(stage) && stage.cleared === true) freed.add(id);
  }
  const best = meadow?.bestSeconds;
  if (typeof best === 'number' && best > 0) freed.add('meadow');

  const playable = (value: unknown): PlayableId[] | null => {
    const team = strings(value) as PlayableId[];
    const known = team.every((id) => codex.starters.includes(id) || tamed.has(id));
    return team.length === 3 && new Set(team).size === 3 && known ? team : null;
  };
  return {
    tamed,
    combos: new Set(strings(later?.combos)),
    freed,
    team: playable(later?.team) ?? playable(meadow?.team) ?? codex.starters,
  };
}
