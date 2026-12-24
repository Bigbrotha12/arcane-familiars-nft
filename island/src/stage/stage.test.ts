import { describe, expect, it } from 'vitest';
import { HitStop } from './hitstop.ts';
import { Shake, smoothNoise1, type ShakeOffset } from './shake.ts';
import { PunchZoom } from './punch.ts';
import { DynamicResolution, clampDpr, frameIsDue } from './resolution.ts';
import { MoodBlend, MOODS } from './mood.ts';
import { Spring } from './math.ts';

describe('HitStop', () => {
  it('scales dt during the window on real time and then returns normal dt', () => {
    const hs = new HitStop();
    hs.trigger(90, 0.05);
    const dt = 1 / 60;
    const first = hs.step(dt);
    expect(first).toBeCloseTo(dt * 0.05, 8);
    expect(hs.active).toBe(true);
    let t = 0;
    let out = 0;
    while (t < 0.2) {
      out = hs.step(dt);
      t += dt;
    }
    expect(hs.active).toBe(false);
    expect(hs.step(dt)).toBe(dt);
    expect(out).toBeCloseTo(dt, 5);
  });

  it('blends the frame where the freeze ends', () => {
    const hs = new HitStop();
    hs.trigger(50, 0);
    const out = hs.step(0.08);
    expect(out).toBeCloseTo(0.03, 8);
    expect(hs.active).toBe(false);
  });

  it('ignores invalid triggers and clamps scale', () => {
    const hs = new HitStop();
    hs.trigger(0);
    hs.trigger(-20);
    expect(hs.active).toBe(false);
    expect(hs.step(0.016)).toBe(0.016);
    hs.trigger(100, 4);
    expect(hs.step(0.01)).toBeCloseTo(0.01, 8);
  });
});

describe('Shake', () => {
  it('is trauma based with quadratic magnitude and decays', () => {
    const s = new Shake();
    s.add(0.5);
    expect(s.amount).toBeCloseTo(0.25, 6);
    s.add(0.9);
    expect(s.trauma).toBe(1);
    expect(s.amount).toBe(1);
    for (let i = 0; i < 120; i++) s.step(1 / 60);
    expect(s.trauma).toBe(0);
    expect(s.amount).toBe(0);
  });

  it('produces zero offset at rest and bounded smooth noise while shaking', () => {
    const s = new Shake();
    const o: ShakeOffset = { x: 0, y: 0, z: 0, roll: 0 };
    s.sample(o);
    expect(o).toEqual({ x: 0, y: 0, z: 0, roll: 0 });
    s.add(1);
    let maxStep = 0;
    for (let i = 0; i < 60; i++) {
      s.step(1 / 60);
      s.sample(o);
      expect(Math.abs(o.x)).toBeLessThan(0.8);
      expect(Math.abs(o.roll)).toBeLessThan(0.08);
      const x = i * 0.05;
      maxStep = Math.max(maxStep, Math.abs(smoothNoise1(x + 0.01) - smoothNoise1(x)));
    }
    expect(maxStep).toBeLessThan(0.2);
  });

  it('smooth noise is deterministic and continuous', () => {
    expect(smoothNoise1(12.34)).toBeCloseTo(smoothNoise1(12.34), 12);
    for (let x = 0; x < 20; x += 0.73) {
      expect(Math.abs(smoothNoise1(x) - smoothNoise1(x + 1e-3))).toBeLessThan(0.02);
    }
  });
});

describe('PunchZoom', () => {
  it('eases in and out without stepping the camera and settles to zero', () => {
    const p = new PunchZoom();
    p.punch(0.15);
    const first = p.step(1 / 60);
    expect(first).toBeGreaterThan(-0.05);
    expect(first).toBeLessThan(0);
    let prev = first;
    let deepest = first;
    let maxStep = 0;
    let positive = 0;
    for (let i = 0; i < 90; i++) {
      const v = p.step(1 / 60);
      maxStep = Math.max(maxStep, Math.abs(v - prev));
      deepest = Math.min(deepest, v);
      positive = Math.max(positive, v);
      prev = v;
    }
    expect(deepest).toBeLessThan(-0.14);
    expect(deepest).toBeGreaterThanOrEqual(-0.15);
    expect(maxStep).toBeLessThan(0.06);
    expect(positive).toBeLessThan(0.001);
    expect(Math.abs(p.value)).toBeLessThan(0.001);
  });

  it('superposes repeated punches up to the pull-in cap and clear resets', () => {
    const p = new PunchZoom();
    for (let i = 0; i < 12; i++) p.punch(0.2);
    for (let i = 0; i < 4; i++) p.step(1 / 60);
    expect(p.value).toBeGreaterThanOrEqual(-0.5);
    expect(p.value).toBeLessThan(-0.45);
    p.clear();
    expect(p.value).toBe(0);
    expect(p.step(1 / 60)).toBe(0);
  });
});

describe('DynamicResolution', () => {
  const run = (d: DynamicResolution, dt: number, seconds: number): void => {
    for (let t = 0; t < seconds; t += dt) d.sample(dt);
  };

  it('stays at 1 on 60 fps and drops to 0.7 when frames stay slow', () => {
    const d = new DynamicResolution(0.7);
    run(d, 1 / 60, 4);
    expect(d.scale).toBe(1);
    run(d, 1 / 50, 6);
    expect(d.scale).toBe(0.7);
  });

  it('recovers after a long smooth stretch and backs off when recovery fails', () => {
    const d = new DynamicResolution(0.7);
    run(d, 0.025, 6);
    expect(d.scale).toBe(0.7);
    run(d, 1 / 60, 7.5);
    expect(d.scale).toBe(0.8);
    run(d, 0.025, 2);
    expect(d.scale).toBe(0.7);
    run(d, 1 / 60, 10);
    expect(d.scale).toBe(0.7);
    run(d, 1 / 60, 60);
    expect(d.scale).toBe(1);
  });

  it('ignores isolated hitches, loading and tab-switch gaps', () => {
    const d = new DynamicResolution(0.7);
    run(d, 1 / 60, 0.5);
    d.sample(1.5);
    d.sample(0.08);
    d.sample(0.3);
    run(d, 0.05, 0.8);
    run(d, 1 / 60, 0.5);
    expect(d.scale).toBe(1);
  });
});

describe('frameIsDue', () => {
  it.each([
    [60, 60],
    [90, 90],
    [120, 60],
    [144, 72],
  ])('draws a %i Hz screen at %i fps', (hz, fps) => {
    let last = -Infinity;
    let drawn = 0;
    for (let i = 0; i < hz; i++) {
      const now = (i * 1000) / hz;
      if (!frameIsDue(now, last)) continue;
      last = now;
      drawn++;
    }
    expect(drawn).toBe(fps);
  });
});

describe('clampDpr', () => {
  it('caps pixel ratio at 1.5 and floors at 1', () => {
    expect(clampDpr(1)).toBe(1);
    expect(clampDpr(1.5)).toBe(1.5);
    expect(clampDpr(2)).toBe(1.5);
    expect(clampDpr(3.5)).toBe(1.5);
    expect(clampDpr(0.5)).toBe(1);
    expect(clampDpr(Number.NaN)).toBe(1);
  });
});

describe('MoodBlend', () => {
  it('blends moods over 1.5 s', () => {
    const m = new MoodBlend('meadow');
    m.set('boss');
    expect(m.active).toBe(true);
    m.update(0.75);
    expect(m.current.contrast).toBeGreaterThan(MOODS.meadow.contrast);
    expect(m.current.contrast).toBeLessThan(MOODS.boss.contrast);
    m.update(0.75);
    expect(m.active).toBe(false);
    expect(m.current.contrast).toBeCloseTo(MOODS.boss.contrast, 6);
    expect(m.current.shadowTint[2]).toBeCloseTo(MOODS.boss.shadowTint[2], 6);
    expect(m.current.bloom).toBeCloseTo(MOODS.boss.bloom, 6);
  });
});

describe('Spring', () => {
  it('converges critically without large overshoot', () => {
    const s = new Spring();
    s.snap(0);
    let max = 0;
    for (let i = 0; i < 120; i++) {
      const v = s.update(10, 1 / 60, 0.2);
      max = Math.max(max, v);
    }
    expect(s.value).toBeCloseTo(10, 3);
    expect(max).toBeLessThan(10.05);
  });
});
