import * as THREE from 'three';
import type { BlowLook } from '../game/blows.ts';
import type { Game } from '../game/sim.ts';
import { FLOOR, FloorField, INK_LIGHT, SolidField } from '../vfx/archive.ts';
import { bladeGeometry } from './archive-shapes.ts';
import { ColorWriter, hash01, type ViewDeps } from './common.ts';

type V3 = [number, number, number];
const CENTRE: V3 = [0, 0, 0];
const INK = new THREE.Color(0x140f2e);
const HOT = [1, 0.36, 0.05] as const;

/** A ball of flat faces one unit in radius; `at` moves each corner in or out, `paint` colours a face by its middle. */
function ball(
  detail: number,
  at: (x: number, y: number, z: number) => number,
  paint: (x: number, y: number, z: number, face: number) => { color: THREE.Color; shade: number; glow: number }
): THREE.BufferGeometry {
  const w = new ColorWriter();
  const ico = new THREE.IcosahedronGeometry(1, detail);
  const p = ico.getAttribute('position');
  const corner = (i: number): V3 => {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const r = at(x, y, z);
    return [x * r, y * r, z * r];
  };
  for (let i = 0; i < p.count; i += 3) {
    const [a, b, c] = [corner(i), corner(i + 1), corner(i + 2)];
    const { color, shade, glow } = paint(
      (a[0] + b[0] + c[0]) / 3,
      (a[1] + b[1] + c[1]) / 3,
      (a[2] + b[2] + c[2]) / 3,
      i
    );
    w.tri(a, b, c, color, shade, glow, CENTRE);
  }
  ico.dispose();
  return w.geometry();
}

function boulderGeometry(): THREE.BufferGeometry {
  const stone = new THREE.Color(0x5d5560);
  const ember = new THREE.Color(0xffb04a);
  const rough = (x: number, y: number, z: number): number =>
    0.86 + 0.22 * hash01(Math.round(x * 9) + Math.round(y * 9) * 31, Math.round(z * 9));
  return ball(1, rough, (_x, _y, _z, i) => {
    const hot = hash01(i, 11) < 0.16;
    return { color: hot ? ember : stone, shade: hot ? 1 : 0.75 + 0.5 * hash01(i, 7), glow: hot ? 1 : 0 };
  });
}

function moonGeometry(): THREE.BufferGeometry {
  const silver = new THREE.Color(0xe9ecff);
  const crater = new THREE.Color(0xa9afdc);
  const craters: readonly V3[] = [
    [0.55, 0.45, 0.7],
    [-0.6, 0.1, 0.75],
    [0.1, 0.9, -0.3],
    [-0.4, -0.5, -0.75],
    [0.8, -0.3, -0.5],
  ];
  return ball(
    3,
    () => 1,
    (x, y, z) => {
      const dark = craters.some((c) => (x * c[0] + y * c[1] + z * c[2]) / Math.hypot(...c) > 0.93);
      return { color: dark ? crater : silver, shade: 1, glow: dark ? 0.1 : 0.35 };
    }
  );
}

/** A glossy ball of something wet; the light it is given colours all of it. */
function dropGeometry(): THREE.BufferGeometry {
  const deep = new THREE.Color(0x1c1a33);
  return ball(
    3,
    (_x, y) => (y > 0 ? 1 + 0.18 * y * y : 1),
    (_x, y) => ({ color: deep, shade: 1, glow: 0.72 + 0.2 * Math.max(0, -y) })
  );
}

/** The ink line around a thing: the same shape a little larger, of which only the far side shows. */
class Outline extends SolidField {
  constructor(name: string, geometry: THREE.BufferGeometry, side: THREE.Side) {
    const color = geometry.getAttribute('color');
    const glow = geometry.getAttribute('aGlow');
    for (let i = 0; i < color.count; i++) {
      color.setXYZ(i, INK.r, INK.g, INK.b);
      glow.setX(i, 0);
    }
    super(name, geometry, 3);
    (this.mesh.material as THREE.ShaderMaterial).side = side;
  }
}

export interface ChargedKitFx {
  sync(game: Game, time: number): void;
  reset(): void;
  dispose(): void;
}

/** What the charged attacks throw, in every stage. */
export function createChargedKitFx(
  { world }: ViewDeps,
  root: THREE.Object3D,
  uTime: THREE.IUniform<number>
): ChargedKitFx {
  const floor = new FloorField(6, uTime);
  const things: Record<Exclude<BlowLook, 'shot'>, SolidField> = {
    boulder: new SolidField('charged_boulder', boulderGeometry(), 3),
    moon: new SolidField('charged_moon', moonGeometry(), 3),
    blade: new SolidField('charged_blade', bladeGeometry(), 3),
    drop: new SolidField('charged_drop', dropGeometry(), 3),
  };
  const lines: typeof things = {
    boulder: new Outline('charged_boulder_line', boulderGeometry(), THREE.BackSide),
    moon: new Outline('charged_moon_line', moonGeometry(), THREE.BackSide),
    blade: new Outline('charged_blade_line', bladeGeometry(), THREE.DoubleSide),
    drop: new Outline('charged_drop_line', dropGeometry(), THREE.BackSide),
  };
  const tint = new THREE.Color();
  const pools = [floor, ...Object.values(things), ...Object.values(lines)];
  for (const p of pools) root.add(p.mesh);
  return {
    sync(game, time): void {
      for (const p of pools) p.begin();
      for (const b of game.blows) {
        if (!b.look || b.look === 'shot') continue;
        const gy = world.heightAt(b.x, b.z);
        const grown = Math.min(1, b.t / 0.1);
        const size = b.size * grown;
        const light = INK_LIGHT[b.element];
        const y = gy + b.y;
        if (b.look === 'boulder') {
          things.boulder.add(b.x, y, b.z, size, 0.6, time * 7, 0.3, 0, ...HOT);
          lines.boulder.add(b.x, y, b.z, size + 0.07, 0.6, time * 7, 0.3);
        } else if (b.look === 'moon') {
          things.moon.add(b.x, y, b.z, size, time, 0.3, 0, 0, 0.75, 0.8, 1);
          lines.moon.add(b.x, y, b.z, size + 0.07, time, 0.3);
        } else if (b.look === 'drop') {
          const wobble = 1 + Math.sin(time * 14) * 0.07;
          const c = b.tint === undefined ? light : tint.setHex(b.tint).toArray();
          things.drop.add(b.x, y, b.z, size, 0, 0, 0, 0, c[0]!, c[1]!, c[2]!, 1, 1 / wobble, wobble, 1 / wobble);
          lines.drop.add(b.x, y, b.z, size + 0.07, 0, 0, 0, 0, 0, 0, 0, 1, 1 / wobble, wobble, 1 / wobble);
        } else {
          things.blade.add(b.x, y, b.z, size, time * 24, 0, 0, 0, ...light);
          // Flat, so its line lies under it.
          lines.blade.add(b.x, y - 0.06, b.z, size * 1.14, time * 24);
        }
        if (b.look === 'blade') floor.add(FLOOR.light, b.x, gy + 0.05, b.z, b.size * 0.75, 0.9, 0, 0, ...light);
        else floor.add(FLOOR.shadow, b.x, gy + 0.05, b.z, b.size * 1.2, 0.55, 0, 0, 0, 0, 0);
      }
      for (const p of pools) p.end();
    },
    reset(): void {
      for (const p of pools) p.clear();
    },
    dispose(): void {
      for (const p of pools) {
        root.remove(p.mesh);
        p.dispose();
      }
    },
  };
}
