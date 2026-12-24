import { readFileSync } from 'node:fs';
import type { BossId, PlayableId } from '../core/contracts.ts';

/** The outline height of the baked model. `HeroDef.height` is the hit height and differs for some familiars. */
export function outlineHeight(id: PlayableId | BossId): number {
  const file = new URL(`../../public/creatures/${id}.json`, import.meta.url);
  const { height } = JSON.parse(readFileSync(file, 'utf8')) as { height?: unknown };
  if (typeof height !== 'number' || !(height > 0)) throw new Error(`No height in ${file.pathname}`);
  return height;
}
