import { describe, expect, it } from 'vitest';
import { writeSync } from 'node:fs';
import { PerspectiveCamera, Vector3 } from 'three';
import { HitStopBudget, ImpactAccumulator } from '../impact.ts';
import { Kick, KICK_Z_SCALE } from '../../stage/kick.ts';
import { TUNING } from '../tuning.ts';
import { makeGame, addDummyEnemy, spawnDummyAt } from './helpers.ts';
import { damageEnemy } from '../combat.ts';

function peakPixels(strength: number, dirX: number, dirZ: number, duration = 0.6): number {
  const cam = new PerspectiveCamera(34, 16 / 9, 0.3, 600);
  const zoom = TUNING.camera.defaultZoom;
  const offset = new Vector3(0, 18.5, 15.5).multiplyScalar(zoom);
  const target = new Vector3(0, 0, 0);
  const look = new Vector3(0, 0.9, 0);
  cam.position.copy(offset).add(target);
  cam.lookAt(look);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  const point = new Vector3(0, 1, 0);
  const base = point.clone().project(cam);
  const baseX = (base.x * 0.5 + 0.5) * 1280;
  const baseY = (-base.y * 0.5 + 0.5) * 720;
  const kick = new Kick();
  kick.add(dirX, dirZ, strength);
  let peak = 0;
  const dt = 1 / 120;
  for (let i = 0; i < Math.round(duration / dt); i++) {
    kick.step(dt);
    const oz = kick.z * KICK_Z_SCALE;
    cam.position.set(offset.x + kick.x, offset.y, offset.z + oz);
    cam.lookAt(look.x + kick.x, look.y, look.z + oz);
    cam.updateMatrixWorld();
    const p = point.clone().project(cam);
    const x = (p.x * 0.5 + 0.5) * 1280;
    const y = (-p.y * 0.5 + 0.5) * 720;
    peak = Math.max(peak, Math.hypot(x - baseX, y - baseY));
  }
  return peak;
}

describe('camera kick measurement', () => {
  it('peak screen displacement lands in the requested bands', () => {
    const rows: string[] = [];
    const lightX = peakPixels(TUNING.impact.kickLight, 1, 0);
    const lightZ = peakPixels(TUNING.impact.kickLight, 0, 1);
    const heavyX = peakPixels(TUNING.impact.kickHeavy, 1, 0);
    const heavyZ = peakPixels(TUNING.impact.kickHeavy, 0, 1);
    const reactX = peakPixels(TUNING.impact.kickReaction, 1, 0);
    const reactZ = peakPixels(TUNING.impact.kickReaction, 0, 1);
    rows.push(`light: dirX=${lightX.toFixed(1)}px dirZ=${lightZ.toFixed(1)}px`);
    rows.push(`heavy: dirX=${heavyX.toFixed(1)}px dirZ=${heavyZ.toFixed(1)}px`);
    rows.push(`reaction: dirX=${reactX.toFixed(1)}px dirZ=${reactZ.toFixed(1)}px`);
    writeSync(1, `\nKICK PEAK ${rows.join(' | ')}\n`);
    expect(lightX).toBeGreaterThanOrEqual(6);
    expect(lightX).toBeLessThanOrEqual(9);
    expect(lightZ).toBeGreaterThanOrEqual(6);
    expect(lightZ).toBeLessThanOrEqual(9);
    expect(heavyX).toBeGreaterThanOrEqual(14);
    expect(heavyX).toBeLessThanOrEqual(20);
    expect(heavyZ).toBeGreaterThanOrEqual(14);
    expect(heavyZ).toBeLessThanOrEqual(20);
    expect(reactX).toBeGreaterThanOrEqual(20);
    expect(reactX).toBeLessThanOrEqual(28);
    expect(reactZ).toBeGreaterThanOrEqual(20);
    expect(reactZ).toBeLessThanOrEqual(28);
  });

  it('kick settles within about 0.2 s and stacks to a cap', () => {
    const k = new Kick();
    k.add(1, 0, 1);
    for (let i = 0; i < 48; i++) k.step(1 / 120);
    expect(Math.hypot(k.x, k.z)).toBeLessThan(0.02);
    for (let i = 0; i < 9; i++) k.add(1, 0, 1);
    const speed = Math.hypot(k.vx, k.vz);
    expect(speed).toBeLessThanOrEqual(32.001);
    expect(speed).toBeGreaterThan(15);
  });
});

describe('hit-stop budget and single impact per step', () => {
  it('budget refills and caps constant fighting at roughly 20%', () => {
    const b = new HitStopBudget(150, 200, 18);
    let spent = 0;
    const dt = 1 / 120;
    for (let stepI = 0; stepI < 120 * 30; stepI++) {
      b.refill(dt);
      if (stepI % 15 === 0) spent += b.consume(110);
    }
    expect(spent / 30000).toBeLessThanOrEqual(0.22);
    expect(spent / 30000).toBeGreaterThan(0.17);
    const c = new HitStopBudget(150, 200, 18);
    expect(c.consume(120)).toBe(120);
    expect(c.consume(120)).toBeGreaterThan(0);
    expect(c.consume(120)).toBe(0);
  });

  it('merges simultaneous hits into one kick and one hit-stop', () => {
    const acc = new ImpactAccumulator();
    acc.add(1, 0, 0.31, 0.16, 55);
    acc.add(0, 1, 1.0, 0.45, 120);
    acc.add(-1, 0, 0.72, 0.3, 110);
    const p = acc.take()!;
    expect(p.kick).toBe(1.0);
    expect(p.hitStop).toBe(120);
    expect(p.shake).toBe(0.45);
    expect(acc.take()).toBeNull();
  });

  it('Game fires one camera kick and hit-stop for a multi-target hit, respecting shake setting', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const a = spawnDummyAt(h, 'fernhop', 0, -2.0);
    const b = spawnDummyAt(h, 'fernhop', 0.8, -1.8);
    for (const e of [a, b]) {
      e.hp = 90;
      e.maxHp = 90;
      e.waverUsed = true;
    }
    h.frame.aimX = 0;
    h.frame.aimZ = -1;
    h.frame.attackPressed = true;
    const kicksBefore = h.stage.kicks.length;
    const stopsBefore = h.stage.hitStops.length;
    for (let i = 0; i < 30; i++) {
      h.game.stepFixed(1 / 60);
      h.frame.attackPressed = false;
    }
    expect(a.hp).toBeLessThan(90);
    expect(b.hp).toBeLessThan(90);
    expect(h.stage.kicks.length - kicksBefore).toBe(1);
    expect(h.stage.hitStops.length - stopsBefore).toBe(1);
    expect(h.stage.hitStops[stopsBefore]).toBeCloseTo(TUNING.impact.hitStopLight, 0);
    expect(h.stage.kicks[kicksBefore]!.strength).toBeCloseTo(TUNING.impact.kickLight, 2);
    const h2 = makeGame();
    h2.game.shakeEnabled = false;
    const e2 = addDummyEnemy(h2, 'fernhop');
    e2.hp = 90;
    e2.maxHp = 90;
    e2.waverUsed = true;
    damageEnemy(h2.game, e2, 10, 'fire', 'melee', { heroHit: true, knockback: 0.65, dirX: 1, dirZ: 0 });
    h2.game.stepFixed(1 / 60);
    expect(h2.stage.kicks.length).toBe(0);
    expect(h2.stage.shakes.length).toBe(0);
    expect(h2.stage.hitStops.length).toBe(1);
  });

  it('uses 55 ms light, 110 ms finisher/heavy and 120 ms reaction hit-stop plus matching sounds', () => {
    const light = makeGame();
    const e1 = addDummyEnemy(light, 'fernhop');
    e1.hp = 90;
    e1.maxHp = 90;
    e1.waverUsed = true;
    damageEnemy(light.game, e1, 10, 'fire', 'melee', { heroHit: true, knockback: 0.65, dirX: 1, dirZ: 0 });
    light.game.stepFixed(1 / 60);
    expect(light.stage.hitStops.at(-1)).toBe(55);
    expect(light.audio.count('hit')).toBeGreaterThan(0);
    const heavy = makeGame();
    const e2 = addDummyEnemy(heavy, 'honeyguard');
    e2.hp = 320;
    e2.maxHp = 320;
    e2.waverUsed = true;
    damageEnemy(heavy.game, e2, 20, 'fire', 'melee', { heroHit: true, heavy: true, knockback: 1.7, dirX: 1, dirZ: 0 });
    heavy.game.stepFixed(1 / 60);
    expect(heavy.stage.hitStops.at(-1)).toBe(110);
    expect(heavy.audio.count('hitHeavy')).toBeGreaterThan(0);
    const react = makeGame();
    const e3 = addDummyEnemy(react, 'honeyguard');
    e3.hp = 320;
    e3.maxHp = 320;
    e3.waverUsed = true;
    damageEnemy(react.game, e3, 5, 'fire', 'melee', { heroHit: true });
    damageEnemy(react.game, e3, 5, 'water', 'melee', { heroHit: true });
    react.game.stepFixed(1 / 60);
    expect(react.stage.hitStops.at(-1)).toBe(120);
    expect(react.stage.kicks.at(-1)!.strength).toBeCloseTo(TUNING.impact.kickReaction, 2);
  });

  it('shoves small enemies visibly, bosses barely, and halves Honeyguard front knockback', () => {
    const measure = (wild: 'fernhop' | 'honeyguard', kb: number, dirZ: number, front?: boolean) => {
      const h = makeGame();
      const e = spawnDummyAt(h, wild, 0, -30);
      e.hp = 500;
      e.maxHp = 500;
      e.state = 'stunned';
      e.stunT = 999;
      e.waverUsed = true;
      e.yaw = 0;
      const hero = h.game.activeHero();
      hero.x = 0;
      hero.z = front === undefined ? -30 + 3 : -30 + (front ? 3 : -3);
      if (front === false) e.z = -30; // hero behind (negative z)
      const x0 = e.x;
      const z0 = e.z;
      damageEnemy(h.game, e, 10, null, 'test', { heroHit: true, knockback: kb, dirX: 0, dirZ });
      for (let i = 0; i < 60; i++) h.game.stepFixed(1 / 60);
      return Math.hypot(e.x - x0, e.z - z0);
    };
    const light = measure('fernhop', TUNING.impact.knockbackLight, 0);
    expect(light).toBeGreaterThan(0.5);
    expect(light).toBeLessThan(0.85);
    const finisher = measure('fernhop', TUNING.impact.knockbackFinisher, 0);
    expect(finisher).toBeGreaterThan(1.4);
    expect(finisher).toBeLessThan(2.1);
    const front = measure('honeyguard', TUNING.impact.knockbackLight, -1, true);
    const back = measure('honeyguard', TUNING.impact.knockbackLight, 1, false);
    expect(front).toBeLessThan(back * 0.7);
    // boss recoil
    const hb = makeGame(5, 4);
    hb.game.prepareIsletCombat(4);
    hb.game.director.startBoss(hb.game);
    const b = hb.game.boss!;
    b.graceT = 0;
    b.invulnT = 0;
    b.state = 'stunned';
    b.stunT = 999;
    b.yaw = 0;
    const bx = b.x;
    const bz = b.z;
    damageEnemy(hb.game, b, 10, null, 'test', { heroHit: true, knockback: 1.7, dirX: 1, dirZ: 0 });
    for (let i = 0; i < 60; i++) hb.game.stepFixed(1 / 60);
    expect(Math.hypot(b.x - bx, b.z - bz)).toBeLessThan(0.35);
    expect(Math.hypot(b.x - bx, b.z - bz)).toBeGreaterThan(0.02);
  });

  it('sets squash fields on hit, with heavy hits stronger and kills popping', () => {
    const h = makeGame();
    const e = addDummyEnemy(h, 'fernhop');
    e.hp = 90;
    e.maxHp = 90;
    e.waverUsed = true;
    damageEnemy(h.game, e, 10, 'fire', 'melee', { heroHit: true });
    expect(e.hitSeq).toBe(1);
    expect(e.hitStrength).toBeCloseTo(0.55, 2);
    const beforeBursts = h.vfx.stats.bursts;
    e.hp = 5;
    damageEnemy(h.game, e, 20, 'fire', 'melee', { heroHit: true });
    expect(e.state).toBe('dead');
    expect(h.vfx.stats.bursts).toBeGreaterThan(beforeBursts);
    h.game.stepFixed(1 / 60);
    expect(h.stage.kicks.at(-1)!.strength).toBeGreaterThanOrEqual(TUNING.impact.kickKillPop);
  });
});
