import type { Color, Fog } from 'three';

export interface WorldAtmosphere {
  fog: Fog;
  background: Color;
}

const ATMOSPHERES = new WeakMap<object, WorldAtmosphere>();

export function setWorldAtmosphere(world: object, atmosphere: WorldAtmosphere): void {
  ATMOSPHERES.set(world, atmosphere);
}

export function worldAtmosphere(world: object): WorldAtmosphere | undefined {
  return ATMOSPHERES.get(world);
}
