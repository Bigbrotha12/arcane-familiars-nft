import { describe, expect, it } from 'vitest';
import { REGROW_SECONDS, SURFACE_TICK, WET_VISIBLE, createSurfaceField } from './surfaces.ts';

function run(field: ReturnType<typeof createSurfaceField>, seconds: number): void {
  const steps = Math.round(seconds / SURFACE_TICK);
  for (let i = 0; i < steps; i++) field.step(SURFACE_TICK);
}

describe('surface simulation', () => {
  it('ignites points and reports burning samples', () => {
    const field = createSurfaceField({ centerX: 0, centerZ: 0, radius: 10 });
    expect(field.sample(0, 0).burning).toBe(0);
    field.ignite(0, 0, 1);
    expect(field.sample(0, 0).burning).toBeGreaterThan(0.9);
    expect(field.sample(1.5, 0).burning).toBe(0);
    field.step(SURFACE_TICK);
    expect(field.sample(0, 0).burning).toBeGreaterThan(0.8);
  });

  it('spreads fire only a limited number of generations and never engulfs the islet', () => {
    const field = createSurfaceField({ centerX: 0, centerZ: 0, radius: 12, maxGenerations: 3 });
    field.ignite(0, 0, 2);
    const initial = field.burnedFraction();
    run(field, 3.5);
    const peak = field.burnedFraction();
    expect(peak).toBeGreaterThan(initial);
    expect(peak).toBeLessThanOrEqual(initial * 1.6 + 0.03);
    expect(peak).toBeLessThan(0.6);
    // Outer rim far beyond generation reach stays untouched.
    expect(field.sampleChar(11, 0)).toBe(0);
    expect(field.sampleChar(0, 11)).toBe(0);
  });

  it('limits natural spread so one ignition burns at most about 1.6x its own area', () => {
    const field = createSurfaceField({ centerX: 0, centerZ: 0, radius: 16, maxGenerations: 4 });
    field.ignite(0, 0, 3);
    let peak = 0;
    for (let i = 0; i < 60; i++) {
      field.step(SURFACE_TICK);
      peak = Math.max(peak, field.burnedFraction());
    }
    const igniteArea = Math.PI * 3 * 3;
    const isletArea = Math.PI * 16 * 16;
    expect(peak).toBeGreaterThan(igniteArea / isletArea);
    expect(peak).toBeLessThanOrEqual((igniteArea / isletArea) * 1.6 + 0.04);
  });

  it('does not spread into wet cells and emits steam at the boundary', () => {
    const field = createSurfaceField({ centerX: 0, centerZ: 0, radius: 10 });
    let steam = 0;
    field.onSteam = () => {
      steam++;
    };
    field.ignite(0, 0, 1.5);
    field.soak(3.2, 0, 2.2);
    run(field, 3);
    expect(steam).toBeGreaterThan(0);
    expect(field.sample(3.2, 0).wet).toBeGreaterThan(WET_VISIBLE);
    expect(field.sample(3.2, 0).burning).toBe(0);
  });

  it('soak puts out fire, leaves a puddle and wets over time then dries', () => {
    const field = createSurfaceField({ centerX: 0, centerZ: 0, radius: 10 });
    field.ignite(2, 0, 1.8);
    expect(field.sample(2, 0).burning).toBeGreaterThan(0);
    field.soak(2, 0, 2.5);
    expect(field.sample(2, 0).burning).toBe(0);
    expect(field.sample(2, 0).wet).toBeGreaterThan(WET_VISIBLE);
    run(field, 40);
    expect(field.sample(2, 0).wet).toBe(0);
  });

  it('electrifies a whole connected puddle and reports whether water was there', () => {
    const field = createSurfaceField({ centerX: 0, centerZ: 0, radius: 10 });
    expect(field.electrify(0, 0, 2)).toBe(false);
    field.soak(0, 0, 3.5);
    expect(field.electrify(0, 0, 0.8)).toBe(true);
    expect(field.sample(0, 0).charged).toBeGreaterThan(0.9);
    expect(field.sample(2.6, 0).charged).toBeGreaterThan(0.9);
    run(field, 9);
    expect(field.sample(0, 0).charged).toBe(0);
    expect(field.sample(0, 0).wet).toBeGreaterThan(0.2);
  });

  it('regrows charred grass from the edge inwards over about 6 seconds', () => {
    const field = createSurfaceField({ centerX: 0, centerZ: 0, radius: 10 });
    field.ignite(0, 0, 1);
    run(field, 4);
    expect(field.sampleChar(0, 0)).toBeGreaterThan(0.8);
    run(field, 4);
    const mid = field.sampleChar(0, 0);
    expect(mid).toBeGreaterThan(0.2);
    expect(mid).toBeLessThan(0.8);
    run(field, REGROW_SECONDS + 2);
    expect(field.sampleChar(0, 0)).toBe(0);
  });

  it('packs RGBA texture data and resets cleanly', () => {
    const field = createSurfaceField({ centerX: 0, centerZ: 0, radius: 6 });
    field.soak(0, 0, 2);
    field.electrify(0, 0, 2);
    const out = new Uint8Array(field.size * field.size * 4);
    field.packTexture(out);
    const idx = (field.size * field.size) >> 1;
    let best = 0;
    for (let i = 0; i < field.wet.length; i++) if (field.wet[i] > field.wet[best]) best = i;
    expect(out[best * 4 + 1]).toBeGreaterThan(200);
    expect(out[best * 4 + 2]).toBeGreaterThan(200);
    expect(out[idx * 4]).toBe(0);
    field.reset();
    expect(field.hasActivity).toBe(false);
    expect(field.sample(0, 0).wet).toBe(0);
    field.packTexture(out);
    expect(out[best * 4 + 1]).toBe(0);
  });

  it('respects ground and grass masks', () => {
    let steam = 0;
    const field = createSurfaceField({
      centerX: 0,
      centerZ: 0,
      radius: 10,
      isGround: (x) => x > -10,
      isGrass: (x) => x < 0,
    });
    field.onSteam = () => {
      steam++;
    };
    field.ignite(2, 0, 3);
    expect(field.sample(2, 0).burning).toBe(0);
    field.ignite(-2, 0, 2);
    expect(field.sample(-2, 0).burning).toBeGreaterThan(0);
    field.soak(2, 0, 2);
    expect(field.sample(2, 0).wet).toBeGreaterThan(WET_VISIBLE);
    expect(steam).toBe(0);
  });
});
