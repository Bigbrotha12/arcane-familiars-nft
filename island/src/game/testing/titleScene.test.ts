import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { TitleScene, selectTitleArea, type TitleArea, type TitleWorld } from '../title-scene.ts';
import { createStubWorld } from './stubs.ts';
import { createProps } from '../../world/props.ts';
import { ISLET_DEFS } from '../../world/layout.ts';
import { wrapAngle } from '../util.ts';

const colliders = createProps(ISLET_DEFS, 'low').collidersByIslet[0]!;
const BODY_R = 0.48;

function makeTitleWorld(): TitleWorld {
  const base = createStubWorld();
  const from = new Vector3();
  const to = new Vector3();
  return {
    islets: base.islets,
    heightAt: (x, z) => base.heightAt(x, z),
    isWalkable: (x, z) => base.isWalkable(x, z) && !colliders.some((c) => Math.hypot(x - c.x, z - c.z) < c.r),
    resolveMove(f: Vector3, t: Vector3, radius: number): Vector3 {
      from.copy(f);
      to.set(t.x, 0, t.z);
      base.resolveMove(from, to, radius);
      for (let iter = 0; iter < 4; iter++) {
        for (const col of colliders) {
          const dx = to.x - col.x;
          const dz = to.z - col.z;
          const lim = col.r + radius;
          const d2 = dx * dx + dz * dz;
          if (d2 < lim * lim) {
            const d = Math.sqrt(d2);
            const nx = d > 1e-4 ? dx / d : 1;
            const nz = d > 1e-4 ? dz / d : 0;
            to.x = col.x + nx * (lim + 0.001);
            to.z = col.z + nz * (lim + 0.001);
          }
        }
      }
      t.x = to.x;
      t.y = 0;
      t.z = to.z;
      return t;
    },
  };
}

function insideArea(a: TitleArea, x: number, z: number, eps = 0.02): boolean {
  return x >= a.x0 - eps && x <= a.x1 + eps && z >= a.z0 - eps && z <= a.z1 + eps;
}

describe('title scene simulation', () => {
  const seeds = [3, 91, 2027];
  const fps = [30, 60, 144];

  it('runs three minutes at several seeds and frame rates without breaking rules', () => {
    const world = makeTitleWorld();
    const area = selectTitleArea(1280, 720);
    const islet = world.islets[0]!;
    for (const seed of seeds) {
      for (const rate of fps) {
        const scene = new TitleScene(world, { seed, area });
        const dt = 1 / rate;
        const rolesSeen = scene.familiars.map(() => new Set<string>());
        const slept = [false, false, false];
        const prevYaw = scene.familiars.map((f) => f.yaw);
        const prevPos = scene.familiars.map((f) => ({ x: f.x, z: f.z }));
        let sawLanded = false;
        let failure = '';
        const check = (ok: boolean, msg: string) => {
          if (!ok && !failure) failure = `seed ${seed} rate ${rate} t=${scene.time.toFixed(2)} ${msg}`;
        };
        const start = scene.familiars.findIndex((f) => f.role === 'nap');
        check(scene.familiars[start]!.sleepAmount === 1, 'sleeper starts asleep');
        check(scene.familiars[start]!.z >= area.z0 + (area.z1 - area.z0) * 0.5, 'sleeper starts in front half');
        for (let step = 0; step < Math.round(180 * rate); step++) {
          scene.update(dt);
          let asleep = 0;
          for (const f of scene.familiars) if (f.sleepAmount > 0.1) asleep++;
          check(asleep <= 1, `asleep ${asleep}`);
          for (let i = 0; i < 3; i++) {
            const f = scene.familiars[i]!;
            rolesSeen[i]!.add(f.role);
            if (f.role === 'nap' && f.sleepAmount > 0.8) slept[i] = true;
            check(f.x >= area.x0 - 0.05 && f.x <= area.x1 + 0.05, `x out ${f.x}`);
            check(f.z >= area.z0 - 0.05 && f.z <= area.z1 + 0.05, `z out ${f.z}`);
            check(Math.hypot(f.x - islet.x, f.z - islet.z) <= islet.radius - 1 + 0.02, 'edge');
            for (const col of colliders) {
              const pd = Math.hypot(f.x - col.x, f.z - col.z);
              check(
                pd >= col.r + BODY_R - 0.03,
                `inside prop f${i} phase${f.phase} anim${f.anim} at ${f.x.toFixed(4)},${f.z.toFixed(4)} col ${col.x.toFixed(4)},${col.z.toFixed(4)} r${col.r} d${pd.toFixed(5)} need${(col.r + BODY_R).toFixed(5)}`
              );
            }
            const dy = Math.abs(wrapAngle(f.yaw - prevYaw[i]!));
            check(dy <= 2.3 * dt + 1e-3, `yaw jump ${dy}`);
            prevYaw[i] = f.yaw;
            const p = prevPos[i]!;
            const moved = Math.hypot(f.x - p.x, f.z - p.z);
            check(moved <= 5.2 * dt, `position jump ${moved} phase ${f.phase}`);
            if (f.sleepAmount > 0.5) check(moved === 0, 'sleeper slides');
            p.x = f.x;
            p.z = f.z;
            check(f.speed01 >= 0 && f.speed01 <= 1, `speed01 ${f.speed01}`);
          }
          for (let i = 0; i < 3; i++) {
            for (let j = i + 1; j < 3; j++) {
              const a = scene.familiars[i]!;
              const b = scene.familiars[j]!;
              const od = Math.hypot(a.x - b.x, a.z - b.z);
              check(
                od >= 1.7 - 0.05,
                `overlap ${od.toFixed(3)} p${a.phase}/${b.phase} at ${a.x.toFixed(2)},${a.z.toFixed(2)} / ${b.x.toFixed(2)},${b.z.toFixed(2)}`
              );
            }
          }
          const bf = scene.butterfly;
          check(insideArea(area, bf.x, bf.z, 0.4), 'butterfly out');
          if (bf.landed) sawLanded = true;
        }
        expect(failure).toBe('');
        for (let i = 0; i < 3; i++) {
          expect([...rolesSeen[i]!].sort()).toEqual(['nap', 'play', 'wander']);
          expect(slept[i]).toBe(true);
        }
        expect(sawLanded).toBe(true);
      }
    }
  }, 60_000);

  it('spreads the scene cleanly in both phone areas', () => {
    const world = makeTitleWorld();
    const islet = world.islets[0]!;
    for (const [w, h] of [
      [844, 390],
      [667, 375],
    ] as const) {
      for (const seed of [7, 31]) {
        const area = selectTitleArea(w, h);
        const scene = new TitleScene(world, { seed, area });
        const dt = 1 / 30;
        const seen = scene.familiars.map(() => new Set<string>());
        const slept = [false, false, false];
        let failure = '';
        const check = (ok: boolean, msg: string) => {
          if (!ok && !failure) failure = `${w}x${h} seed ${seed} t=${scene.time.toFixed(2)} ${msg}`;
        };
        const start = scene.familiars.findIndex((f) => f.role === 'nap');
        check(scene.familiars[start]!.z >= area.z0 + (area.z1 - area.z0) * 0.5, 'sleeper front');
        for (let step = 0; step < 180 * 30; step++) {
          scene.update(dt);
          let asleep = 0;
          for (let i = 0; i < 3; i++) {
            const f = scene.familiars[i]!;
            seen[i]!.add(f.role);
            if (f.role === 'nap' && f.sleepAmount > 0.8) slept[i] = true;
            if (f.sleepAmount > 0.1) asleep++;
            check(f.x >= area.x0 - 0.05 && f.x <= area.x1 + 0.05, `x ${f.x}`);
            check(f.z >= area.z0 - 0.05 && f.z <= area.z1 + 0.05, `z ${f.z}`);
            check(Math.hypot(f.x - islet.x, f.z - islet.z) <= islet.radius - 1 + 0.02, 'edge');
            for (const col of colliders) {
              const pd = Math.hypot(f.x - col.x, f.z - col.z);
              check(pd >= col.r + BODY_R - 0.03, `prop d${pd.toFixed(3)}`);
            }
            for (let j = i + 1; j < 3; j++) {
              const o = scene.familiars[j]!;
              check(Math.hypot(f.x - o.x, f.z - o.z) >= 1.65, 'overlap');
            }
          }
          check(asleep <= 1, 'asleep');
        }
        expect(failure).toBe('');
        for (let i = 0; i < 3; i++) {
          expect([...seen[i]!].sort()).toEqual(['nap', 'play', 'wander']);
          expect(slept[i]).toBe(true);
        }
      }
    }
  });

  it('keeps idle familiars spread out except while visiting', () => {
    const world = makeTitleWorld();
    const area = selectTitleArea(844, 390);
    const scene = new TitleScene(world, { seed: 55, area });
    const dt = 1 / 60;
    const idlePhases = new Set([2, 10, 11, 14]);
    for (let step = 0; step < 60 * 60; step++) {
      scene.update(dt);
      for (let i = 0; i < 3; i++) {
        const a = scene.familiars[i]!;
        if (!idlePhases.has(a.phase)) continue;
        for (let j = i + 1; j < 3; j++) {
          const b = scene.familiars[j]!;
          if (!idlePhases.has(b.phase)) continue;
          expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(2.2);
        }
      }
    }
  });

  it('reset restores the opening tableau deterministically', () => {
    const world = makeTitleWorld();
    const area = selectTitleArea(1280, 720);
    const scene = new TitleScene(world, { seed: 77, area });
    const fresh = new TitleScene(world, { seed: 77, area });
    for (let i = 0; i < 60 * 40; i++) scene.update(1 / 60);
    scene.reset(area);
    for (let i = 0; i < 3; i++) {
      const a = scene.familiars[i]!;
      const b = fresh.familiars[i]!;
      expect(a.role).toBe(b.role);
      expect(a.phase).toBe(b.phase);
      expect(a.x).toBeCloseTo(b.x, 5);
      expect(a.z).toBeCloseTo(b.z, 5);
      expect(a.anim).toBe(b.anim);
    }
    expect(scene.familiars.filter((f) => f.role === 'nap').length).toBe(1);
    expect(scene.familiars.filter((f) => f.role === 'play').length).toBe(1);
    expect(scene.familiars.filter((f) => f.role === 'wander').length).toBe(1);
    expect(scene.familiars.find((f) => f.role === 'nap')!.sleepAmount).toBe(1);
  });

  it('strolls into the new area after a resize', () => {
    const world = makeTitleWorld();
    const scene = new TitleScene(world, { seed: 12, area: selectTitleArea(1280, 720) });
    for (let i = 0; i < 60 * 2; i++) scene.update(1 / 60);
    const narrow = selectTitleArea(667, 375);
    const before = scene.familiars.map((f) => ({ x: f.x, z: f.z }));
    scene.setViewport(667, 375);
    expect(scene.familiars[0]!.x).toBe(before[0]!.x);
    let moved = 0;
    let allInsideAt = -1;
    for (let i = 0; i < 60 * 30; i++) {
      scene.update(1 / 60);
      let all = true;
      for (let k = 0; k < 3; k++) {
        const f = scene.familiars[k]!;
        if (!insideArea(narrow, f.x, f.z, 0.05)) all = false;
      }
      if (all && allInsideAt < 0) allInsideAt = scene.time;
      if (allInsideAt >= 0 && scene.time > allInsideAt) expect(all).toBe(true);
    }
    expect(allInsideAt).toBeGreaterThan(0);
    expect(allInsideAt).toBeLessThan(25);
    for (let k = 0; k < 3; k++) {
      const f = scene.familiars[k]!;
      expect(insideArea(narrow, f.x, f.z, 0.05)).toBe(true);
      if (Math.hypot(f.x - before[k]!.x, f.z - before[k]!.z) > 0.5) moved++;
    }
    expect(moved).toBeGreaterThanOrEqual(1);
  });

  it('reduced motion has one sleeper and two sitters with no chasing', () => {
    const world = makeTitleWorld();
    const scene = new TitleScene(world, { seed: 5, area: selectTitleArea(1280, 720), reducedMotion: true });
    let lastLook = -99;
    let changedLook = false;
    for (let i = 0; i < 60 * 20; i++) {
      scene.update(1 / 60);
      const sleepers = scene.familiars.filter((f) => f.anim === 'sleep');
      const sitters = scene.familiars.filter((f) => f.anim === 'sit');
      expect(sleepers.length).toBe(1);
      expect(sitters.length).toBe(2);
      for (const f of scene.familiars) {
        expect(f.phase >= 4 && f.phase <= 7).toBe(false);
        expect(f.anim === 'leap' || f.anim === 'happy').toBe(false);
      }
      const look = sitters[0]!.lookYaw;
      if (lastLook !== -99 && Math.abs(look - lastLook) > 1e-5) changedLook = true;
      lastLook = look;
    }
    expect(changedLook).toBe(true);
  });
});
