import * as THREE from 'three';
import type { BlightView, WorldLight, WorldView } from '../core/contracts.ts';
import { worldAtmosphere } from './atmosphere.ts';

export interface WorldHost extends WorldView {
  readonly current: WorldView;
  readonly root: THREE.Group;
  swap(next: WorldView): void;
}

export function createWorldHost(scene: THREE.Scene, initial: WorldView): WorldHost {
  const root = new THREE.Group();
  root.name = 'world_host';
  root.userData.worldHost = true;
  scene.add(root);

  let current = initial;
  let steamHandler = initial.onSteam;
  let disposed = false;

  const applyAtmosphere = (world: WorldView): void => {
    const atmosphere = worldAtmosphere(world);
    if (!atmosphere) return;
    scene.fog = atmosphere.fog;
    scene.background = atmosphere.background;
  };

  root.add(initial.root);
  initial.onSteam = steamHandler;
  applyAtmosphere(initial);

  return {
    get current(): WorldView {
      return current;
    },
    get stage() {
      return current.stage;
    },
    root,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      root.remove(current.root);
      root.removeFromParent();
      current.dispose();
    },
    setLights(lights: readonly WorldLight[]): void {
      current.setLights(lights);
    },
    get islets() {
      return current.islets;
    },
    heightAt(x: number, z: number): number {
      return current.heightAt(x, z);
    },
    isWalkable(x: number, z: number): boolean {
      return current.isWalkable(x, z);
    },
    resolveMove(from: THREE.Vector3, to: THREE.Vector3, radius: number): THREE.Vector3 {
      return current.resolveMove(from, to, radius);
    },
    openBridge(i: number): Promise<void> {
      return current.openBridge(i);
    },
    isBridgeOpen(i: number): boolean {
      return current.isBridgeOpen(i);
    },
    setBarrier(islet: number | null): void {
      current.setBarrier(islet);
    },
    reset(): void {
      current.reset();
    },
    ignite(x: number, z: number, radius: number): void {
      current.ignite(x, z, radius);
    },
    soak(x: number, z: number, radius: number): void {
      current.soak(x, z, radius);
    },
    electrify(x: number, z: number, radius: number): boolean {
      return current.electrify(x, z, radius);
    },
    sampleSurface(x: number, z: number) {
      return current.sampleSurface(x, z);
    },
    get onSteam(): ((x: number, z: number) => void) | null {
      return steamHandler;
    },
    set onSteam(fn: ((x: number, z: number) => void) | null) {
      steamHandler = fn;
      current.onSteam = fn;
    },
    setGrassPushers(list: readonly { x: number; z: number; r: number }[]): void {
      current.setGrassPushers(list);
    },
    setIsletBloom(islet: number, amount: number): void {
      current.setIsletBloom(islet, amount);
    },
    setWind(dirX: number, dirZ: number, strength: number): void {
      current.setWind?.(dirX, dirZ, strength);
    },
    setMoon(amount: number): void {
      current.setMoon?.(amount);
    },
    setTide(islet: number, level: number): void {
      current.setTide?.(islet, level);
    },
    setDawn(amount: number): void {
      current.setDawn?.(amount);
    },
    setBlight(field: BlightView | null): void {
      current.setBlight?.(field);
    },
    setNight(amount: number): void {
      current.setNight?.(amount);
    },
    update(dt: number, focus: THREE.Vector3): void {
      current.update(dt, focus);
    },
    swap(next: WorldView): void {
      if (next === current || disposed) return;
      const old = current;
      root.remove(old.root);
      root.add(next.root);
      current = next;
      next.onSteam = steamHandler;
      applyAtmosphere(next);
      old.dispose();
    },
  };
}
