import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { WorldView } from '../../core/contracts.ts';
import { createForestWorld, getForestWorldDev } from './world.ts';
import {
  BRIDGE_DECK_Y,
  FOREST_BRIDGES,
  FOREST_ECHO,
  FOREST_ISLET_DEFS,
  FOREST_ROCKS,
  FOREST_SHADES,
} from './layout.ts';

function step(world: WorldView, seconds: number, focus = new THREE.Vector3()): void {
  const dt = 0.05;
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) world.update(dt, focus);
}

describe('shadow forest world', () => {
  it('opens its bridges, walks every terrace, and resolves moves around solid props', () => {
    const world = createForestWorld('low');
    expect(world.stage).toBe('forest');
    expect(world.islets).toHaveLength(5);
    for (let i = 0; i < FOREST_ISLET_DEFS.length; i++) {
      const def = FOREST_ISLET_DEFS[i]!;
      expect(world.isWalkable(def.x, def.z)).toBe(true);
      expect(world.heightAt(def.x, def.z)).toBe(0);
      expect(insideMargin(world, def.x, def.z)).toBe(true);
    }
    for (const s of FOREST_SHADES) expect(world.isWalkable(s.x, s.z)).toBe(true);
    expect(world.isWalkable(FOREST_ECHO.x + 1.6, FOREST_ECHO.z)).toBe(true);
    for (const r of FOREST_ROCKS) {
      expect(world.isWalkable(r.x, r.z)).toBe(false);
      const to = new THREE.Vector3(r.x, 0, r.z);
      world.resolveMove(new THREE.Vector3(r.x + 4, 0, r.z), to, 0.45);
      const d = Math.hypot(to.x - r.x, to.z - r.z);
      expect(d).toBeGreaterThan(r.r - 0.3);
    }
    const b0 = FOREST_BRIDGES[0]!;
    const midX = (b0.startX + b0.endX) * 0.5;
    const midZ = (b0.startZ + b0.endZ) * 0.5;
    expect(world.isWalkable(midX, midZ)).toBe(false);
    const opened = world.openBridge(0);
    step(world, 3.0);
    expect(world.isBridgeOpen(0)).toBe(true);
    expect(world.isWalkable(midX, midZ)).toBe(true);
    expect(world.heightAt(midX, midZ)).toBeCloseTo(BRIDGE_DECK_Y, 5);
    world.setLights([{ x: 0, z: 0, radius: 5, intensity: 1 }]);
    return opened.then(() => {
      world.dispose();
      expect(world.root.parent).toBeNull();
      world.dispose();
    });
  });

  it('ignites only where asked, melts out, and soaks, electrifies, steams and resets like ember', () => {
    const world = createForestWorld('low');
    const dev = getForestWorldDev(world)!;
    world.ignite(-4.2, 7.0, 1.4);
    dev.flushSurfaces();
    expect(world.sampleSurface(-4.2, 7.0).burning).toBeGreaterThan(0.5);
    expect(world.sampleSurface(-1.0, 7.0).burning).toBe(0);
    expect(dev.stats().flames).toBeGreaterThan(0);
    const burning = dev.stats().burningCells;
    expect(burning).toBeGreaterThan(0);
    step(world, 2.0);
    expect(world.sampleSurface(-4.2, 7.0).burning).toBeGreaterThan(0);
    expect(world.sampleSurface(-1.0, 7.0).burning).toBe(0);
    expect(dev.stats().burningCells).toBeLessThanOrEqual(burning);
    step(world, 6.0);
    expect(world.sampleSurface(-4.2, 7.0).burning).toBe(0);
    expect(dev.stats().flames).toBe(0);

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

  it('stops time at bloom 0, moves it at 1, and advances clocks only where the front has passed', () => {
    const world = createForestWorld('low');
    const dev = getForestWorldDev(world)!;
    expect(dev.stats().bloom).toEqual([1, 0, 0, 0, 0]);
    expect(dev.stats().clocks[2]).toBe(0);
    step(world, 0.5, new THREE.Vector3(-4, 0, -45));
    expect(dev.stats().clocks[2]).toBe(0);
    expect(dev.stats().clocks[0]).toBeGreaterThan(0.3);
    world.setIsletBloom(2, 1);
    step(world, 0.5, new THREE.Vector3(-4, 0, -45));
    const b = dev.stats().bloom[2]!;
    expect(b).toBeGreaterThan(0);
    expect(b).toBeLessThan(1);
    expect(dev.stats().clocks[2]).toBeGreaterThan(0);
    step(world, 4.0, new THREE.Vector3(-4, 0, -45));
    expect(dev.stats().bloom[2]).toBe(1);
    const clockAtOne = dev.stats().clocks[2]!;
    step(world, 1.0, new THREE.Vector3(-4, 0, -45));
    expect(dev.stats().clocks[2]).toBeGreaterThan(clockAtOne + 0.8);
    world.setIsletBloom(2, 0);
    step(world, 6.0, new THREE.Vector3(-4, 0, -45));
    expect(dev.stats().bloom[2]).toBe(0);
    const frozenClock = dev.stats().clocks[2]!;
    step(world, 1.0, new THREE.Vector3(-4, 0, -45));
    expect(dev.stats().clocks[2]).toBeCloseTo(frozenClock, 5);
    dev.forceBloom(2, 0.5);
    step(world, 0.5, new THREE.Vector3(-4, 0, -45));
    expect(dev.stats().clocks[2]).toBeGreaterThan(frozenClock + 0.2);
    world.reset();
    expect(dev.stats().bloom).toEqual([1, 0, 0, 0, 0]);
    expect(dev.stats().clocks.every((c) => c === 0)).toBe(true);
    world.dispose();
  });

  it('raises the moon slowly, lets the dev page force it, and takes it back on reset', () => {
    const world = createForestWorld('low');
    const dev = getForestWorldDev(world)!;
    expect(dev.stats().moon).toBe(0);
    world.setMoon(1);
    step(world, 0.2);
    expect(dev.stats().moon).toBeGreaterThan(0);
    expect(dev.stats().moon).toBeLessThan(0.5);
    step(world, 8);
    expect(dev.stats().moon).toBeCloseTo(1, 2);
    world.reset();
    expect(dev.stats().moon).toBe(0);
    world.dispose();
  });

  it('prefixes every program key, so no material shares a program with another stage', () => {
    const world = createForestWorld('low');
    const keys = new Set<string>();
    world.root.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (mat && !Array.isArray(mat)) keys.add(`${o.name}=${mat.customProgramCacheKey()}`);
    });
    expect(keys.size).toBeGreaterThan(8);
    expect([...keys].filter((k) => !/=(forest_|frost_flame)/.test(k))).toEqual([]);
    world.dispose();
  });

  it('builds and disposes low worlds cleanly', () => {
    for (let k = 0; k < 3; k++) {
      const w = createForestWorld('low');
      w.update(0.016, new THREE.Vector3());
      w.dispose();
    }
    expect(FOREST_ISLET_DEFS).toHaveLength(5);
  });
});

function insideMargin(world: WorldView, x: number, z: number): boolean {
  const to = new THREE.Vector3(x, 0, z);
  world.resolveMove(new THREE.Vector3(x, 0, z), to, 0.4);
  return Math.hypot(to.x - x, to.z - z) < 0.01;
}
