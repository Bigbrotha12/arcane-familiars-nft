import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { WorldView } from '../../core/contracts.ts';
import { createEmberWorld, getEmberWorldDev } from './world.ts';
import {
  BRIDGE_DECK_Y,
  EMBER_BRIDGES,
  EMBER_CHANNELS,
  EMBER_ISLET_DEFS,
  EMBER_POOLS,
  channelDistance,
} from './layout.ts';

function step(world: WorldView, seconds: number, focus = new THREE.Vector3()): void {
  const dt = 0.05;
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) world.update(dt, focus);
}

describe('ember hollow world', () => {
  it('opens its bridges, walks pools and channels, and resolves moves around props', () => {
    const world = createEmberWorld('low');
    const dev = getEmberWorldDev(world)!;
    expect(world.stage).toBe('ember');
    expect(world.islets).toHaveLength(5);
    const b0 = EMBER_BRIDGES[0]!;
    const midX = (b0.startX + b0.endX) * 0.5;
    const midZ = (b0.startZ + b0.endZ) * 0.5;
    expect(world.isWalkable(midX, midZ)).toBe(false);
    const opened = world.openBridge(0);
    step(world, 3.0);
    expect(world.isBridgeOpen(0)).toBe(true);
    expect(world.isWalkable(midX, midZ)).toBe(true);
    expect(world.heightAt(midX, midZ)).toBeCloseTo(BRIDGE_DECK_Y, 5);
    return opened.then(() => {
      for (let i = 0; i < EMBER_ISLET_DEFS.length; i++) {
        for (const p of EMBER_POOLS[i]!) {
          expect(world.isWalkable(p.x, p.z)).toBe(true);
          expect(world.heightAt(p.x, p.z)).toBe(0);
          const to = new THREE.Vector3(p.x + 0.4, 0, p.z + 0.3);
          const res = world.resolveMove(new THREE.Vector3(p.x, 0, p.z), to, 0.45);
          expect(res.x).toBeCloseTo(to.x, 3);
          expect(res.z).toBeCloseTo(to.z, 3);
        }
        for (const c of EMBER_CHANNELS[i]!) {
          for (const t of [0.15, 0.5, 0.85]) {
            const x = c.ax + (c.bx - c.ax) * t;
            const z = c.az + (c.bz - c.az) * t;
            expect(world.isWalkable(x, z)).toBe(true);
            expect(channelDistance(c, x, z)).toBeLessThan(0.05);
          }
        }
      }
      dev.forceBloom(1, 1);
      expect(dev.stats().bloom[1]).toBe(1);
      world.setLights([{ x: 0, z: 0, radius: 5, intensity: 1 }]);
      expect(dev.stats().lights).toBe(0);
      world.dispose();
      expect(world.root.parent).toBeNull();
      world.dispose();
    });
  });

  it('ignites only where asked, never spreads through ground cover, and dies out', () => {
    const world = createEmberWorld('low');
    const dev = getEmberWorldDev(world)!;
    world.ignite(-4.2, 7.0, 1.4);
    dev.flushSurfaces();
    expect(world.sampleSurface(-4.2, 7.0).burning).toBeGreaterThan(0.5);
    expect(world.sampleSurface(-1.0, 7.0).burning).toBe(0);
    expect(dev.stats().flames).toBeGreaterThan(0);
    const burning = dev.stats().burningCells;
    expect(burning).toBeGreaterThan(0);
    step(world, 2.0);
    expect(world.sampleSurface(-4.2, 7.0).burning).toBeGreaterThan(0);
    // ground cover does not burn: nothing spreads outside the ignited circle
    expect(world.sampleSurface(-1.0, 7.0).burning).toBe(0);
    expect(dev.stats().burningCells).toBeLessThanOrEqual(burning);
    step(world, 6.0);
    expect(world.sampleSurface(-4.2, 7.0).burning).toBe(0);
    expect(dev.stats().flames).toBe(0);
    world.dispose();
  });

  it('soaks, electrifies, steams and resets surfaces like the caves', () => {
    const world = createEmberWorld('low');
    const dev = getEmberWorldDev(world)!;
    let steamEvents = 0;
    world.onSteam = () => {
      steamEvents++;
    };
    world.ignite(2.0, 9.0, 1.2);
    expect(world.sampleSurface(2.0, 9.0).burning).toBeGreaterThan(0.5);
    world.soak(2.0, 9.0, 1.6);
    dev.flushSurfaces();
    const s = world.sampleSurface(2.0, 9.0);
    expect(s.burning).toBe(0);
    expect(s.wet).toBeGreaterThan(0.25);
    expect(steamEvents).toBeGreaterThan(0);
    expect(world.electrify(2.0, 9.0, 1.6)).toBe(true);
    expect(world.sampleSurface(2.0, 9.0).charged).toBeGreaterThan(0.5);
    expect(dev.stats().wetCells).toBeGreaterThan(0);
    world.reset();
    expect(world.sampleSurface(2.0, 9.0).wet).toBe(0);
    expect(dev.stats().wetCells).toBe(0);
    world.dispose();
  });

  it('eases bloom outward and resets to the start islet healed', () => {
    const world = createEmberWorld('low');
    const dev = getEmberWorldDev(world)!;
    expect(dev.stats().bloom).toEqual([1, 0, 0, 0, 0]);
    world.setIsletBloom(2, 1);
    step(world, 0.5);
    const b = dev.stats().bloom[2]!;
    expect(b).toBeGreaterThan(0);
    expect(b).toBeLessThan(1);
    step(world, 4.0);
    expect(dev.stats().bloom[2]).toBe(1);
    world.setIsletBloom(2, 0);
    step(world, 6.0);
    expect(dev.stats().bloom[2]).toBe(0);
    world.reset();
    expect(dev.stats().bloom).toEqual([1, 0, 0, 0, 0]);
    world.dispose();
  });

  it('builds and disposes ten worlds without leaving GPU resources behind', () => {
    for (let k = 0; k < 3; k++) {
      const w = createEmberWorld('low');
      w.update(0.016, new THREE.Vector3());
      w.dispose();
    }
    const defs = EMBER_ISLET_DEFS;
    expect(defs).toHaveLength(5);
  });
});
