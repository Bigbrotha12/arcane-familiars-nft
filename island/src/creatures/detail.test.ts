import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CreatureAsset } from './format.ts';
import { buildDrawnEyes, decodeDetail } from './detail.ts';
import type { DetailMeta } from './detail.ts';
import { SCULPTED_CREATURES } from './index.ts';

const highest = (list: ArrayLike<number>): number => Array.from(list).reduce((a, b) => Math.max(a, b), 0);
const dir = new URL('../../public/creatures/', import.meta.url);

const models = SCULPTED_CREATURES.flatMap((id) => [
  { id, folder: 'detailed', budget: 3_500_000 },
  { id, folder: 'game', budget: 750_000 },
]);

/** How far wings and the quill reach above the bounds of the light version, which leave them out. */
const ABOVE_BOUNDS: Partial<Record<string, number>> = { lunadust: 0.31, quillcoil: 0.37 };

describe.each(models)('$folder $id', ({ id, folder, budget }) => {
  const meta = JSON.parse(readFileSync(new URL(`${folder}/${id}.json`, dir), 'utf8')) as DetailMeta;
  const rig = JSON.parse(readFileSync(new URL(`${id}.json`, dir), 'utf8')) as CreatureAsset;
  const file = readFileSync(new URL(`${folder}/${id}.bin`, dir));
  const buf = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  const { geometry, flame } = decodeDetail(buf, meta);

  it('has a sound mesh on the skeleton of the light version', () => {
    const { position, normal, skinIndex, skinWeight, uv } = geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      expect(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i))).toBeCloseTo(1, 1);
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += skinWeight.getComponent(i, k);
        if (skinIndex.getComponent(i, k) >= rig.bones.length) throw new Error(`vertex ${i} hangs on no bone`);
      }
      if (Math.abs(sum - 1) > 0.01) throw new Error(`vertex ${i} weighs ${sum}`);
      if (uv.getX(i) < 0 || uv.getX(i) > 1 || uv.getY(i) < 0 || uv.getY(i) > 1)
        throw new Error(`vertex ${i} is off the skin`);
    }
    expect(highest(geometry.index!.array)).toBeLessThan(position.count);
    if (flame) expect(highest(flame.index!.array)).toBeLessThan(flame.attributes.position.count);
  });

  it('stands on the ground at about the size of the light version', () => {
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    expect(Math.abs(box.min.y)).toBeLessThan(0.02);
    expect(Math.abs(box.max.y - rig.bounds.max[1] - (ABOVE_BOUNDS[id] ?? 0))).toBeLessThan(0.15);
  });

  it('has an eye on each side of the face', () => {
    const eyes = buildDrawnEyes(meta, rig);
    expect(meta.eyes[0].centre[0]).toBeGreaterThan(0);
    expect(meta.eyes[1].centre[0]).toBeLessThan(0);
    expect(eyes.attributes.position.count).toBe(meta.eyes.reduce((n, e) => n + e.w * e.h, 0));
  });

  it('stays light enough to download', () => {
    const bytes = ['json', 'bin', 'webp'].map((ext) => statSync(new URL(`${folder}/${id}.${ext}`, dir)).size);
    expect(bytes.reduce((a, b) => a + b)).toBeLessThan(budget);
  });

  it('is cheap enough for the frame rate it has to keep', () => {
    expect(meta.indexCount / 3).toBeLessThanOrEqual(folder === 'game' ? 4000 : 60_000);
  });
});
