import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { SurfaceSample, WorldLight, WorldView } from '../core/contracts.ts';
import { setWorldAtmosphere, worldAtmosphere } from './atmosphere.ts';
import { createWorldHost } from './host.ts';

interface FakeWorld extends WorldView {
  calls: string[];
  triggerSteam(x: number, z: number): void;
}

function makeWorld(label: string): FakeWorld {
  const calls: string[] = [];
  let onSteam: ((x: number, z: number) => void) | null = null;
  const root = new THREE.Group();
  root.name = label;
  const islets = [{ x: 1, z: 2, radius: 3 }];
  let bridgeOpen = false;
  const surface: SurfaceSample = { burning: 0.25, wet: 0.5, charged: 0.75 };
  const world: FakeWorld = {
    stage: 'meadow',
    root,
    calls,
    dispose: vi.fn(() => {
      calls.push('dispose');
    }),
    setLights: vi.fn((_lights: readonly WorldLight[]) => {
      calls.push('setLights');
    }),
    islets,
    heightAt: vi.fn((x: number, z: number) => {
      calls.push(`heightAt:${x}:${z}`);
      return 7;
    }),
    isWalkable: vi.fn((x: number, z: number) => {
      calls.push(`isWalkable:${x}:${z}`);
      return true;
    }),
    resolveMove: vi.fn((_from: THREE.Vector3, to: THREE.Vector3) => {
      calls.push('resolveMove');
      to.x += 1;
      return to;
    }),
    openBridge: vi.fn((i: number) => {
      calls.push(`openBridge:${i}`);
      bridgeOpen = true;
      return Promise.resolve();
    }),
    isBridgeOpen: vi.fn((i: number) => {
      calls.push(`isBridgeOpen:${i}`);
      return bridgeOpen;
    }),
    setBarrier: vi.fn((islet: number | null) => {
      calls.push(`setBarrier:${islet}`);
    }),
    reset: vi.fn(() => {
      calls.push('reset');
    }),
    ignite: vi.fn((x: number, z: number, r: number) => {
      calls.push(`ignite:${x}:${z}:${r}`);
    }),
    soak: vi.fn((x: number, z: number, r: number) => {
      calls.push(`soak:${x}:${z}:${r}`);
    }),
    electrify: vi.fn((x: number, z: number, r: number) => {
      calls.push(`electrify:${x}:${z}:${r}`);
      return true;
    }),
    sampleSurface: vi.fn((x: number, z: number) => {
      calls.push(`sampleSurface:${x}:${z}`);
      return surface;
    }),
    get onSteam(): ((x: number, z: number) => void) | null {
      return onSteam;
    },
    set onSteam(fn: ((x: number, z: number) => void) | null) {
      onSteam = fn;
    },
    setGrassPushers: vi.fn((_list: readonly { x: number; z: number; r: number }[]) => {
      calls.push('setGrassPushers');
    }),
    setIsletBloom: vi.fn((islet: number, amount: number) => {
      calls.push(`setIsletBloom:${islet}:${amount}`);
    }),
    update: vi.fn((_dt: number, _focus: THREE.Vector3) => {
      calls.push('update');
    }),
    triggerSteam(x: number, z: number): void {
      onSteam?.(x, z);
    },
  };
  setWorldAtmosphere(world, {
    fog: new THREE.Fog(label === 'a' ? 0x111111 : 0x222222, 10, 100),
    background: new THREE.Color(label === 'a' ? 0x333333 : 0x444444),
  });
  return world;
}

describe('world atmosphere registry', () => {
  it('stores and reads atmosphere by world identity', () => {
    const world = makeWorld('a');
    const atmosphere = worldAtmosphere(world);
    expect(atmosphere?.fog).toBeInstanceOf(THREE.Fog);
    expect(atmosphere?.background).toBeInstanceOf(THREE.Color);
    expect(worldAtmosphere({})).toBeUndefined();
  });
});

describe('createWorldHost', () => {
  it('forwards what only some stages have, and ignores it elsewhere', () => {
    const plain = makeWorld('a');
    const rich = makeWorld('b');
    rich.setWind = vi.fn();
    rich.setMoon = vi.fn();
    rich.setTide = vi.fn();
    rich.setDawn = vi.fn();
    rich.setNight = vi.fn();
    rich.setBlight = vi.fn();
    const host = createWorldHost(new THREE.Scene(), plain);
    expect(() => host.setWind?.(1, 0, 1)).not.toThrow();
    host.swap(rich);
    host.setWind?.(0, 1, 0.5);
    host.setMoon?.(1);
    host.setTide?.(2, 0.25);
    host.setDawn?.(0.75);
    host.setNight?.(1);
    host.setBlight?.(null);
    expect(rich.setNight).toHaveBeenCalledWith(1);
    expect(rich.setBlight).toHaveBeenCalledWith(null);
    expect(rich.setWind).toHaveBeenCalledWith(0, 1, 0.5);
    expect(rich.setMoon).toHaveBeenCalledWith(1);
    expect(rich.setTide).toHaveBeenCalledWith(2, 0.25);
    expect(rich.setDawn).toHaveBeenCalledWith(0.75);
  });

  it('forwards every world member to the current world', async () => {
    const scene = new THREE.Scene();
    const a = makeWorld('a');
    const host = createWorldHost(scene, a);
    const lights: WorldLight[] = [{ x: 1, z: 2, radius: 3, intensity: 0.5 }];
    const from = new THREE.Vector3();
    const to = new THREE.Vector3(2, 0, 3);
    const pushers = [{ x: 1, z: 2, r: 0.5 }];

    expect(host.current).toBe(a);
    expect(host.stage).toBe('meadow');
    expect(host.islets).toBe(a.islets);
    expect(host.root).toBeInstanceOf(THREE.Group);
    expect(host.root.children).toContain(a.root);
    expect(scene.children).toContain(host.root);

    host.setLights(lights);
    expect(host.heightAt(4, 5)).toBe(7);
    expect(host.isWalkable(4, 5)).toBe(true);
    expect(host.resolveMove(from, to, 1)).toBe(to);
    expect(to.x).toBe(3);
    await host.openBridge(2);
    expect(host.isBridgeOpen(2)).toBe(true);
    host.setBarrier(3);
    host.setBarrier(null);
    host.reset();
    host.ignite(1, 2, 3);
    host.soak(4, 5, 6);
    expect(host.electrify(7, 8, 9)).toBe(true);
    expect(host.sampleSurface(10, 11)).toEqual({ burning: 0.25, wet: 0.5, charged: 0.75 });
    host.setGrassPushers(pushers);
    host.setIsletBloom(4, 0.25);
    host.update(0.016, from);

    expect(a.calls).toEqual([
      'setLights',
      'heightAt:4:5',
      'isWalkable:4:5',
      'resolveMove',
      'openBridge:2',
      'isBridgeOpen:2',
      'setBarrier:3',
      'setBarrier:null',
      'reset',
      'ignite:1:2:3',
      'soak:4:5:6',
      'electrify:7:8:9',
      'sampleSurface:10:11',
      'setGrassPushers',
      'setIsletBloom:4:0.25',
      'update',
    ]);
    expect(a.setLights).toHaveBeenCalledWith(lights);
    expect(a.setBarrier).toHaveBeenNthCalledWith(1, 3);
    expect(a.setGrassPushers).toHaveBeenCalledWith(pushers);
    expect(a.update).toHaveBeenCalledWith(0.016, from);
  });

  it('applies atmosphere for the initial world and every swap', () => {
    const scene = new THREE.Scene();
    const a = makeWorld('a');
    const b = makeWorld('b');
    const host = createWorldHost(scene, a);
    expect(scene.fog).toBe(worldAtmosphere(a)!.fog);
    expect(scene.background).toBe(worldAtmosphere(a)!.background);

    host.swap(b);
    expect(host.current).toBe(b);
    expect(scene.fog).toBe(worldAtmosphere(b)!.fog);
    expect(scene.background).toBe(worldAtmosphere(b)!.background);
  });

  it('keeps the steam handler when swapping worlds', () => {
    const scene = new THREE.Scene();
    const a = makeWorld('a');
    const b = makeWorld('b');
    const host = createWorldHost(scene, a);
    const first = vi.fn();
    const second = vi.fn();

    host.onSteam = first;
    expect(host.onSteam).toBe(first);
    expect(a.onSteam).toBe(first);
    a.triggerSteam(1, 2);
    expect(first).toHaveBeenCalledWith(1, 2);

    host.swap(b);
    expect(host.onSteam).toBe(first);
    expect(b.onSteam).toBe(first);
    b.triggerSteam(3, 4);
    expect(first).toHaveBeenCalledWith(3, 4);

    host.onSteam = second;
    expect(b.onSteam).toBe(second);
    b.triggerSteam(5, 6);
    expect(first).toHaveBeenCalledTimes(2);
    expect(second).toHaveBeenCalledWith(5, 6);
  });

  it('disposes the old world exactly once per swap and keeps its root out of the host', () => {
    const scene = new THREE.Scene();
    const a = makeWorld('a');
    const b = makeWorld('b');
    const c = makeWorld('c');
    const host = createWorldHost(scene, a);

    host.swap(a);
    expect(a.dispose).toHaveBeenCalledTimes(0);

    host.swap(b);
    expect(a.dispose).toHaveBeenCalledTimes(1);
    expect(b.dispose).toHaveBeenCalledTimes(0);
    expect(host.root.children).toEqual([b.root]);
    expect(a.root.parent).toBeNull();
    expect(b.root.parent).toBe(host.root);

    host.swap(c);
    expect(a.dispose).toHaveBeenCalledTimes(1);
    expect(b.dispose).toHaveBeenCalledTimes(1);
    expect(c.dispose).toHaveBeenCalledTimes(0);
    expect(host.root.children).toEqual([c.root]);

    host.dispose();
    expect(c.dispose).toHaveBeenCalledTimes(1);
    host.dispose();
    expect(c.dispose).toHaveBeenCalledTimes(1);
    expect(host.root.parent).toBeNull();
    expect(host.root.children).toEqual([]);
  });

  it('forwards openBridge to the new world after a swap without touching old promises', async () => {
    const scene = new THREE.Scene();
    const a = makeWorld('a');
    const b = makeWorld('b');
    const host = createWorldHost(scene, a);
    const oldPromise = host.openBridge(0);
    host.swap(b);
    const newPromise = host.openBridge(1);
    expect(a.openBridge).toHaveBeenCalledTimes(1);
    expect(b.openBridge).toHaveBeenCalledWith(1);
    await expect(oldPromise).resolves.toBeUndefined();
    await expect(newPromise).resolves.toBeUndefined();
  });
});
