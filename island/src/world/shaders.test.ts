import { expect, it } from 'vitest';
import type * as THREE from 'three';
import { createArchiveWorld } from './archive/world.ts';
import { createCavesWorld } from './caves/world.ts';
import { createEmberWorld } from './ember/world.ts';
import { createForestWorld } from './forest/world.ts';
import { createFrostWorld } from './frost/world.ts';
import { createWorld } from './world.ts';

const WORLDS = {
  meadow: createWorld,
  caves: createCavesWorld,
  ember: createEmberWorld,
  frost: createFrostWorld,
  forest: createForestWorld,
  archive: createArchiveWorld,
};

/** Names like uNight that a shader uses without declaring them: the graphics card refuses such a shader. */
function undeclared(glsl: string): string[] {
  const code = glsl.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const declared = new Set<string>();
  for (const [, names] of code.matchAll(/\buniform\s+(?:(?:low|medium|high)p\s+)?\w+\s+([^;]+);/g))
    for (const name of names!.split(',')) declared.add(name.trim().replace(/\W.*$/, ''));
  const used = new Set(code.match(/\bu[A-Z]\w*/g) ?? []);
  return [...used].filter((name) => !declared.has(name) && !new RegExp(`#define\\s+${name}\\b`).test(code));
}

it.each(Object.entries(WORLDS))('every shader of the %s declares the uniforms it uses', (_name, create) => {
  const world = create('high');
  let checked = 0;
  const wrong: string[] = [];
  world.root.traverse((o) => {
    const list = [(o as THREE.Mesh).material ?? []].flat();
    for (const mat of list as THREE.ShaderMaterial[]) {
      if (!mat.isShaderMaterial) continue;
      checked++;
      for (const name of [...undeclared(mat.vertexShader), ...undeclared(mat.fragmentShader)])
        wrong.push(`${o.name || mat.name || mat.uuid}: ${name}`);
    }
  });
  expect(checked).toBeGreaterThan(0);
  expect(wrong).toEqual([]);
});
