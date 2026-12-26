import type { Vector3 } from 'three';
import type { CreatureId, CreatureView } from '../core/contracts.ts';
import { decodeMesh } from './format.ts';
import type { CreatureAsset } from './format.ts';
import { PROFILES } from './profiles.ts';
import { buildGeometry, CreatureViewImpl } from './creature.ts';
import type { LoadedCreature } from './creature.ts';
import { loadDetail } from './detail.ts';
import type { DetailedModel } from './detail.ts';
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

/** Every creature in the game, including the Crystal Caves and Ember Hollow casts. */
export const CREATURE_IDS: readonly CreatureId[] = [
  ...STARTER_CREATURES,
  'driftshell',
  'geodig',
  'pingwing',
  'caveWarden',
  'foxfire',
  'basaltusk',
  'kettletoad',
  'emberTitan',
  'glinthare',
  'hushowl',
  'mammoss',
  'frostQueen',
  'duskpaw',
  'lunadust',
  'briarfang',
  'moonthief',
  'quillcoil',
  'glyphstone',
  'foldwing',
  'reader',
];

const loaded = new Map<CreatureId, LoadedCreature>();
const pending = new Map<CreatureId, Promise<void>>();

let assetBase = `${import.meta.env.BASE_URL || './'}creatures/`;

/** Lets a page outside the game, such as the site's codex, load creatures from where the game serves them. */
export function setCreatureBase(base: string): void {
  assetBase = base;
}

function assetUrl(file: string): string {
  return new URL(assetBase + file, document.baseURI).href;
}

export function ensureCreature(id: CreatureId): Promise<void> {
  if (loaded.has(id)) return Promise.resolve();
  const inFlight = pending.get(id);
  if (inFlight) return inFlight;
  const p = (async () => {
    const [jsonRes, detail] = await Promise.all([
      fetch(assetUrl(`${id}.json`)),
      SCULPTED_CREATURES.includes(id) ? loadDetail(id, assetUrl, true).catch(() => null) : null,
    ]);
    if (!jsonRes.ok) throw new Error(`Failed to load creature asset ${id}`);
    const asset = (await jsonRes.json()) as CreatureAsset;
    if (detail) {
      loaded.set(id, { asset, geometry: detail.geometry, profile: PROFILES[id], detail });
      return;
    }
    const binRes = await fetch(assetUrl(`${id}.bin`));
    if (!binRes.ok) throw new Error(`Failed to load creature asset ${id}`);
    const geometry = buildGeometry(asset, decodeMesh(await binRes.arrayBuffer(), asset));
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

/** Creatures sculpted and painted in Blender: a light version for the game and a detailed one for close-ups. */
export const SCULPTED_CREATURES: readonly CreatureId[] = [
  'foxfire',
  'cinderKit',
  'cometPup',
  'rippleDrake',
  'fernhop',
  'zephyrPip',
  'honeyguard',
  'driftshell',
  'geodig',
  'pingwing',
  'basaltusk',
  'glinthare',
  'hushowl',
  'kettletoad',
  'mammoss',
  'duskpaw',
  'lunadust',
  'briarfang',
  'quillcoil',
  'glyphstone',
  'foldwing',
];

const details = new Map<CreatureId, DetailedModel>();

/** Loads the detailed version as well as the light one, whose skeleton it uses. */
export async function ensureDetailedCreature(id: CreatureId): Promise<void> {
  const [detail] = await Promise.all([details.get(id) ?? loadDetail(id, assetUrl), ensureCreature(id)]);
  details.set(id, detail);
}

export function createCreature(id: CreatureId, detailed = false): CreatureView {
  const src = loaded.get(id);
  if (!src) throw new Error(`Creature ${id} is not loaded; await loadCreatures() first`);
  if (!detailed) return new CreatureViewImpl(id, src);
  const detail = details.get(id);
  if (!detail) throw new Error(`The detailed ${id} is not loaded; await ensureDetailedCreature() first`);
  return new CreatureViewImpl(id, { ...src, detail });
}

type PlateView = CreatureView & { setPlates?: (lit01: number) => void };
type FurnaceView = CreatureView & { setFurnace?: (heat01: number, door01: number) => void };
export interface QueenOptions {
  crown?: number;
  eyes01?: number;
  stillness01?: number;
}
export interface MoonthiefOptions {
  moon01?: number;
  gaze01?: number;
  flowers01?: number;
  double01?: number;
}
/** What the Reader shows; each part also lies in `userData.creatureState` as readerEyes, readerBook, readerInk and readerWords. */
export interface ReaderOptions {
  eyes01?: number;
  book01?: number;
  ink01?: number;
  words?: number;
}
type ReaderView = CreatureView & {
  setReader?: (opts: ReaderOptions) => void;
  bookAnchor?: (out: Vector3) => Vector3;
};
type MoonthiefView = CreatureView & {
  setMoonthief?: (opts: MoonthiefOptions) => void;
  moonAnchor?: (out: Vector3) => Vector3;
};
type QueenView = CreatureView & { setQueen?: (opts: QueenOptions) => void };

/** Dims the Cave Warden's crystal armour (1 = lit, 0 = dim). No-op for other creatures. */
export function setCreaturePlates(view: CreatureView, lit01: number): void {
  const p = (view as PlateView).setPlates;
  if (p) p.call(view, lit01);
}

/** Sets the Ember Titan's furnace heat (0 ember, 1 white-hot) and door openness (0 closed, 1 open). No-op for others. */
export function setCreatureFurnace(view: CreatureView, heat01: number, door01: number): void {
  const f = (view as FurnaceView).setFurnace;
  if (f) f.call(view, heat01, door01);
}

/** Sets the Queen of Frostpeak's crown (0 broken .. 3 whole), eyes (0 closed .. 1 open, open = freed) and stillness (1 motionless). No-op for others. */
export function setQueen(view: CreatureView, opts: QueenOptions): void {
  const q = (view as QueenView).setQueen;
  if (q) q.call(view, opts);
}
export const setCreatureQueen = setQueen;

/** Sets the Moonthief's moon (0 gone .. 1 shining), gaze (1 = head lifted, eyes and moon bright), mane flowers (1 = open) and double (1 = flat shadow). No-op for others. */
export function setMoonthief(view: CreatureView, opts: MoonthiefOptions): void {
  const m = (view as MoonthiefView).setMoonthief;
  if (m) m.call(view, opts);
}

/** Writes the world position of the moon between the Moonthief's horns; for other creatures the top of the body. */
export function moonAnchor(view: CreatureView, out: Vector3): Vector3 {
  const m = (view as MoonthiefView).moonAnchor;
  if (m) return m.call(view, out);
  view.root.getWorldPosition(out);
  out.y += view.height;
  return out;
}

/** Sets the Reader's eyes (1 = open), book (1 = closed), ink (1 = dripping, 0 = clean blue and gold) and the glowing lines on the page (0..4). No-op for others. */
export function setReader(view: CreatureView, opts: ReaderOptions): void {
  const s = (view as ReaderView).setReader;
  if (s) s.call(view, opts);
}

/** Writes the world position above the Reader's open book; for other creatures the top of the body. */
export function bookAnchor(view: CreatureView, out: Vector3): Vector3 {
  const a = (view as ReaderView).bookAnchor;
  if (a) return a.call(view, out);
  view.root.getWorldPosition(out);
  out.y += view.height;
  return out;
}

export const setPlates = setCreaturePlates;
export const setFurnace = setCreatureFurnace;
export { setCreatureLighting };
export type { CreatureView };
