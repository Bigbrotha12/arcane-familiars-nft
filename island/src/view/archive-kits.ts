import * as THREE from 'three';
import type { ProjectileView, TelegraphView } from '../core/contracts.ts';
import { ARCHIVE_KITS } from '../game/archive/kits.ts';
import type { Game } from '../game/sim.ts';
import { mulberry32 } from '../game/util.ts';
import {
  BrushStroke,
  FLOOR,
  FloorField,
  INK_LIGHT,
  LETTERS,
  LetterField,
  SheetField,
  SolidField,
} from '../vfx/archive.ts';
import { easeOutBack, flatQuad } from '../vfx/forest.ts';
import { craneGeometry, quillGeometry, slabGeometry } from './archive-shapes.ts';
import { TAU, clamp, smoothstep, type ViewDeps } from './common.ts';
import { MoteField } from './particles.ts';

type Rgb = readonly [number, number, number];

const CLAY: Rgb = [1.0, 0.42, 0.08];
/** Everything a Rewrite copies is drawn in this. */
const INK_TEAL: Rgb = [0.06, 0.72, 0.8];
const PAPER: Rgb = [0.85, 0.95, 0.9];
const REWRITE_TIME = 0.9;
const LANDING_TIME = 0.35;

const NO_SIGN: TelegraphView = { setProgress: () => {}, destroy: () => {} };
const NO_SHOT: ProjectileView = { setPosition: () => {}, destroy: () => {} };

export interface ArchiveKitFx {
  sync(game: Game, dt: number, time: number): void;
  reset(): void;
  dispose(): void;
}

/** What the three archive familiars leave in the world, in every stage they are played in. */
export function createArchiveKitFx(
  { world, quality }: ViewDeps,
  root: THREE.Object3D,
  uTime: THREE.IUniform<number>
): ArchiveKitFx {
  const high = quality === 'high';
  const rng = mulberry32(0xa2c417);
  const floor = new FloorField(20, uTime);
  const letters = new LetterField(24, uTime);
  const sheets = new SheetField(high ? 40 : 24);
  const cranes = new SolidField('kit_cranes', craneGeometry(), 24);
  const tablets = new SolidField('kit_tablets', slabGeometry(), 6);
  const quills = new SolidField('kit_quill', quillGeometry(), 3);
  const pools = [floor, letters, sheets, cranes, tablets, quills];
  for (const p of pools) root.add(p.mesh);
  const quad = flatQuad();
  const strokes = Array.from({ length: 3 }, () => new BrushStroke(quad, uTime, 0.7));
  for (const s of strokes) root.add(s.mesh);
  const motes = high ? new MoteField(120, 0xa2c420) : null;
  if (motes) {
    (motes.mesh.material as THREE.ShaderMaterial).blending = THREE.NormalBlending;
    root.add(motes.mesh);
  }

  let rewrittenId = 0;
  let rewriteT = -1;
  let rewriteX = 0;
  let rewriteZ = 0;
  const foldLeft = new Float32Array(3);
  const landT = new Float32Array(3).fill(-1);

  const drift = (x: number, y: number, z: number, vx: number, vy: number, vz: number, c: Rgb, size = 0.14): void => {
    motes?.spawn(x, y, z, vx, vy, vz, 0.4 + 0.4 * rng(), size, c[0], c[1], c[2], 0, 0.8, 0.3);
  };

  const light = (x: number, z: number, r: number, c: Rgb, a: number): void =>
    floor.add(FLOOR.light, x, world.heightAt(x, z) + 0.045, z, r, a, 0, 0, c[0], c[1], c[2]);

  const syncInk = (game: Game): void => {
    const { inks } = game.archiveKits;
    for (let i = 0; i < strokes.length; i++) {
      const stroke = strokes[i]!;
      const ink = inks[inks.length - 1 - i];
      if (!ink || ink.points.length === 0) {
        stroke.hide();
        continue;
      }
      stroke.begin();
      for (const p of ink.points) {
        if (p.view !== NO_SIGN) {
          p.view.destroy();
          p.view = NO_SIGN;
        }
        stroke.point(p.x, p.z);
      }
      const hero = game.heroes[ink.heroIndex]!;
      if (ink.growing) stroke.point(hero.x, hero.z);
      const y = world.heightAt(ink.points[0]!.x, ink.points[0]!.z);
      const left = ink.growing ? 1 : smoothstep(0, 0.55, ink.remaining);
      stroke.end(y + 0.034, ink.radius * 1.12, 1e3, left, ink.castId % 17, 0.16, 0.75, 0.95, true);
      if (!ink.growing) continue;
      // The feather that writes it, larger than the familiar.
      quills.add(
        hero.x,
        y + 0.05,
        hero.z,
        1.7,
        hero.yaw,
        -0.5,
        0.5 * Math.sin(ink.points.length * 2.1),
        0,
        0.2,
        0.7,
        1
      );
      drift(hero.x, y + 0.3, hero.z, (rng() - 0.5) * 2, 1.5, (rng() - 0.5) * 2, INK_TEAL, 0.18);
    }
  };

  const syncWards = (game: Game, dt: number): void => {
    for (const w of game.archiveKits.wards) {
      if (w.view !== NO_SIGN) {
        w.view.destroy();
        w.view = NO_SIGN;
      }
      const c = game.castElement.has(w.castId) ? INK_TEAL : CLAY;
      const total = ARCHIVE_KITS.wardStone.duration;
      const age = total - w.remaining;
      const on = easeOutBack(age / 0.3) * smoothstep(0, 0.35, w.remaining);
      const y = world.heightAt(w.x, w.z);
      floor.add(
        FLOOR.ward,
        w.x,
        y + 0.05,
        w.z,
        w.radius * (0.6 + 0.4 * on),
        clamp(on, 0, 1),
        w.remaining / total,
        0,
        c[0],
        c[1],
        c[2]
      );
      light(w.x, w.z, w.radius * 1.1, c, 0.07 * on);
      // The clay stone itself drops into the middle.
      const drop = 1 - smoothstep(0, 0.18, age);
      tablets.add(w.x, y + 0.26 * on + 2.4 * drop, w.z, 0.72, 0.4, 0.12, 0, 0, c[0], c[1], c[2], 1, 1, 1.5, 1);
      if (rng() < dt * 9) {
        const a = rng() * TAU;
        drift(w.x + Math.sin(a) * w.radius, y + 0.1, w.z + Math.cos(a) * w.radius, 0, 1.1, 0, c);
      }
    }
  };

  const syncTablets = (game: Game, dt: number, time: number): void => {
    for (const t of game.archiveKits.tablets) {
      if (t.view !== NO_SHOT) {
        t.view.destroy(false);
        t.view = NO_SHOT;
      }
      const c = game.castElement.has(t.castId) ? INK_TEAL : CLAY;
      const y = world.heightAt(t.x, t.z) + 0.85;
      tablets.add(t.x, y, t.z, 0.78, time * 15 * (t.returning ? -1 : 1), 0.35, 0, 0, c[0], c[1], c[2], 1, 1, 0.8, 1);
      light(t.x, t.z, 1.1, c, 0.5);
      if (rng() < dt * 70) drift(t.x, y, t.z, (rng() - 0.5) * 1.5, 0.6, (rng() - 0.5) * 1.5, c, 0.2);
    }
  };

  const syncCranes = (game: Game, dt: number, time: number): void => {
    const K = ARCHIVE_KITS.thousandCranes;
    for (const k of game.archiveKits.cranes) {
      const hero = game.heroes[k.heroIndex]!;
      const ink = game.castElement.has(k.castId);
      const c = ink ? INK_TEAL : INK_LIGHT.wind;
      const gy = world.heightAt(hero.x, hero.z);
      const out = easeOutBack(k.t / 0.4);
      const fade = smoothstep(0, 0.3, K.duration - k.t);
      floor.add(FLOOR.swirl, hero.x, gy + 0.045, hero.z, K.radius * 1.1, 0.75 * fade, 0, 0, ...c);
      for (let i = 0; i < K.cranes; i++) {
        const a = (i / K.cranes) * TAU + k.t * 2.9;
        const r = K.radius * 0.84 * out * (1 + 0.07 * Math.sin(k.t * 3 + i * 2));
        const y = gy + 0.95 + 0.28 * Math.sin(k.t * 4 + i * 1.7);
        const x = hero.x + Math.sin(a) * r;
        const z = hero.z + Math.cos(a) * r;
        const flap = 0.25 + 0.75 * Math.sin(time * 15 + i * 1.3);
        cranes.add(x, y, z, 0.95 * clamp(out, 0, 1.1), a + 1.45, 0, -0.35, flap, c[0], c[1], c[2], fade, 1, 1, 1);
        if (rng() < dt * 2.5) drift(x, y, z, 0, -0.3, 0, c, 0.11);
      }
    }
  };

  const syncFolds = (game: Game, dt: number): void => {
    const K = ARCHIVE_KITS.foldAway;
    for (let i = 0; i < 3; i++) {
      const hero = game.heroes[i];
      if (!hero) continue;
      let left = 0;
      for (const f of game.archiveKits.folds) if (f.heroIndex === i) left = f.remaining;
      const gy = world.heightAt(hero.x, hero.z);
      if (left <= 0 && foldLeft[i]! > 0 && !hero.down) landT[i] = 0;
      foldLeft[i] = left;
      if (left > 0) {
        // Four sheets close around the familiar like a folded letter that turns on its corner.
        const shut = smoothstep(0, 0.2, K.duration - left);
        const turn = (K.duration - left) * 9;
        for (let k = 0; k < 4; k++) {
          const a = turn + (k * TAU) / 4;
          const r = 0.95 - 0.42 * shut;
          sheets.add(
            hero.x + Math.sin(a) * r,
            gy + 0.78,
            hero.z + Math.cos(a) * r,
            1.05,
            a,
            -0.32 * shut,
            0.78 * shut,
            0,
            0.5 * (1 - shut),
            k * 0.21,
            1,
            0,
            PAPER,
            0.18
          );
        }
        light(hero.x, hero.z, 1.5, INK_LIGHT.wind, 0.35);
      }
      if (landT[i]! < 0) continue;
      landT[i] = landT[i]! + dt;
      const u = landT[i]! / LANDING_TIME;
      if (u >= 1) {
        landT[i] = -1;
        continue;
      }
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU;
        const r = 0.6 + (K.radius - 0.5) * (1 - (1 - u) ** 2);
        sheets.add(
          hero.x + Math.sin(a) * r,
          gy + 0.5 + 0.7 * u,
          hero.z + Math.cos(a) * r,
          0.7,
          a,
          -1 + 2 * u,
          k,
          0,
          1.2,
          k * 0.11,
          1 - smoothstep(0.55, 1, u),
          0,
          PAPER,
          0.2
        );
      }
      floor.add(FLOOR.ring, hero.x, gy + 0.05, hero.z, K.radius, 1 - u, 1 - (1 - u) ** 2, 0, ...INK_LIGHT.wind);
    }
  };

  /** A copied ability starts with a blot of teal ink out of which its letters fly. */
  const syncRewrite = (game: Game, dt: number): void => {
    const hero = game.activeHero();
    if (hero.id === 'quillcoil' && hero.castId !== rewrittenId && game.castElement.has(hero.castId)) {
      rewrittenId = hero.castId;
      rewriteT = 0;
      rewriteX = hero.x;
      rewriteZ = hero.z;
    }
    if (rewriteT < 0) return;
    rewriteT += dt;
    const u = rewriteT / REWRITE_TIME;
    if (u >= 1) {
      rewriteT = -1;
      return;
    }
    const gy = world.heightAt(rewriteX, rewriteZ);
    const fade = 1 - smoothstep(0.55, 1, u);
    floor.add(
      FLOOR.ink,
      rewriteX,
      gy + 0.036,
      rewriteZ,
      2.1,
      fade,
      easeOutBack(rewriteT / 0.2),
      0.37,
      0.006,
      0.06,
      0.08
    );
    light(rewriteX, rewriteZ, 3, INK_TEAL, 0.5 * fade);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU + 2.2 * u;
      const r = 0.5 + 1.9 * (1 - (1 - u) ** 3);
      letters.add(
        LETTERS[k % 5]!,
        rewriteX + Math.sin(a) * r,
        gy + 0.7 + 1.5 * u,
        rewriteZ + Math.cos(a) * r,
        0.34,
        smoothstep(0, 0.3, u),
        fade,
        a * 0.2,
        0.3,
        0,
        0,
        0,
        1,
        INK_TEAL
      );
    }
    quills.add(hero.x, gy + 1.5, hero.z, 1.1 * fade, 0.6, 0, -0.5 + 0.3 * Math.sin(rewriteT * 22), 0, 0.1, 0.7, 0.8);
  };

  const reset = (): void => {
    for (const p of pools) p.clear();
    for (const s of strokes) s.hide();
    motes?.clear();
    rewrittenId = 0;
    rewriteT = -1;
    foldLeft.fill(0);
    landT.fill(-1);
  };

  return {
    sync(game, dt, time): void {
      for (const p of pools) p.begin();
      if (game.archiveKits) {
        syncInk(game);
        syncWards(game, dt);
        syncTablets(game, dt, time);
        syncCranes(game, dt, time);
        syncFolds(game, dt);
        syncRewrite(game, dt);
      }
      for (const p of pools) p.end();
      motes?.update(dt, time);
    },
    reset,
    dispose(): void {
      for (const p of pools) {
        root.remove(p.mesh);
        p.dispose();
      }
      for (const s of strokes) {
        root.remove(s.mesh);
        s.dispose();
      }
      quad.dispose();
      motes?.dispose();
    },
  };
}
