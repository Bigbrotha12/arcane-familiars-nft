import type { CreatureId, CreatureView } from '../core/contracts.ts';
import { decodeMesh } from './format.ts';
import type { CreatureAsset } from './format.ts';
import { PROFILES } from './profiles.ts';
import { buildGeometry, CreatureViewImpl } from './creature.ts';
import type { LoadedCreature } from './creature.ts';
import { setCreatureLighting } from './material.ts';

/** Everything the meadow needs; loaded by default. */
export const STARTER_CREATURES: readonly CreatureId[] = [
  'cinderKit',
  'cometPup',
  'rippleDrake',
  'fernhop',
  'zephyrPip',
  'honeyguard',
  'meadowGuardian',
];

/** Every creature in the game, including the Crystal Caves cast. */
export const CREATURE_IDS: readonly CreatureId[] = [
  ...STARTER_CREATURES,
  'driftshell',
  'geodig',
  'pingwing',
  'caveWarden',
];

const loaded = new Map<CreatureId, LoadedCreature>();
const pending = new Map<CreatureId, Promise<void>>();

function assetUrl(file: string): string {
  const base = import.meta.env.BASE_URL || './';
  return new URL(base + 'creatures/' + file, document.baseURI).href;
}

export function ensureCreature(id: CreatureId): Promise<void> {
  if (loaded.has(id)) return Promise.resolve();
  const inFlight = pending.get(id);
  if (inFlight) return inFlight;
  const p = (async () => {
    const [jsonRes, binRes] = await Promise.all([fetch(assetUrl(`${id}.json`)), fetch(assetUrl(`${id}.bin`))]);
    if (!jsonRes.ok || !binRes.ok) throw new Error(`Failed to load creature asset ${id}`);
    const asset = (await jsonRes.json()) as CreatureAsset;
    const buf = await binRes.arrayBuffer();
    const decoded = decodeMesh(buf, asset);
    const geometry = buildGeometry(asset, decoded);
    loaded.set(id, { asset, geometry, profile: PROFILES[id] });
  })();
  pending.set(id, p);
  p.finally(() => pending.delete(id));
  return p;
}

export function ensureCreatures(ids: readonly CreatureId[]): Promise<void> {
  return Promise.all(ids.map((id) => ensureCreature(id))).then(() => undefined);
}

export function loadCreatures(): Promise<void> {
  return ensureCreatures(STARTER_CREATURES);
}

export function createCreature(id: CreatureId): CreatureView {
  const src = loaded.get(id);
  if (!src) throw new Error(`Creature ${id} is not loaded; await loadCreatures() first`);
  return new CreatureViewImpl(id, src);
}

type PlateView = CreatureView & { setPlates?: (lit01: number) => void };

/** Dims the Cave Warden's crystal armour (1 = lit, 0 = dim). No-op for other creatures. */
export function setCreaturePlates(view: CreatureView, lit01: number): void {
  const p = (view as PlateView).setPlates;
  if (p) p.call(view, lit01);
}

export const setPlates = setCreaturePlates;
export { setCreatureLighting };
export type { CreatureView };
