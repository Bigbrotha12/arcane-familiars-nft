import { describe, expect, it } from 'vitest';
import { pickFacingTarget } from '../targeting.ts';
import { TUNING } from '../tuning.ts';
import { makeGame, spawnDummyAt } from './helpers.ts';

const CONE = TUNING.manualCone.keys;
const foe = (id: number, x: number, z: number) => ({
  id,
  x,
  z,
  radius: 0.6,
  state: 'idle',
  graceT: 0,
  wavering: false,
});

function manualGame() {
  const h = makeGame();
  h.frame.autoAim = false;
  h.frame.facingCone = CONE;
  h.frame.aimX = 0;
  h.frame.aimZ = 0;
  const hero = h.game.activeHero();
  const dummy = (dx: number, dz: number) => {
    const e = spawnDummyAt(h, 'fernhop', hero.x + dx, hero.z + dz);
    e.hp = e.maxHp = 400;
    e.waverUsed = true;
    return e;
  };
  return { ...h, h, hero, dummy };
}

describe('manual aim', () => {
  it('only ever picks a foe inside the cone', () => {
    expect(pickFacingTarget([foe(1, 0, -1)], 0, 0, 0, CONE, 10)).toBeNull();
    expect(pickFacingTarget([foe(1, 0, -1), foe(2, 0.5, 5)], 0, 0, 0, CONE, 10)?.id).toBe(2);
    expect(pickFacingTarget([foe(2, 0, 5)], 0, 0, 0, CONE, 3)).toBeNull();
  });

  it('reaches every direction with eight-way keys', () => {
    for (let deg = 0; deg < 360; deg += 5) {
      const a = (deg * Math.PI) / 180;
      const key = Math.round(a / (Math.PI / 4)) * (Math.PI / 4);
      expect(pickFacingTarget([foe(1, Math.sin(a) * 6, Math.cos(a) * 6)], 0, 0, key, CONE, 10)).not.toBeNull();
    }
  });

  it('attacks the faced foe and leaves a nearer one behind alone', () => {
    const { h, hero, dummy } = manualGame();
    const near = dummy(-1.3, 0);
    const faced = dummy(2.2, 0.3);
    h.frame.moveX = h.frame.aimX = 1;
    h.game.stepFixed(1 / 60);
    h.frame.moveX = h.frame.aimX = 0;
    h.frame.attackHeld = true;
    h.game.stepFixed(1 / 60);
    expect(hero.targetId).toBe(faced.id);
    expect(hero.attackDirX).toBeGreaterThan(0.9);
    for (let i = 0; i < 60; i++) h.game.stepFixed(1 / 60);
    expect(faced.hp).toBeLessThan(400);
    expect(near.hp).toBe(400);
  });

  it('swings straight ahead when nobody is in front', () => {
    const { h, hero, dummy } = manualGame();
    dummy(-1.3, 0);
    h.frame.aimX = 1;
    h.frame.attackHeld = true;
    h.game.stepFixed(1 / 60);
    expect(hero.targetId).toBe(-1);
    expect(hero.attackDirX).toBeCloseTo(1, 3);
  });

  it('dodges the way the familiar faces when standing still', () => {
    const { h, hero } = manualGame();
    hero.yaw = Math.PI / 2;
    h.frame.dodgePressed = true;
    h.game.stepFixed(1 / 60);
    expect(hero.dodgeDirX).toBeCloseTo(1, 3);
    expect(hero.dodgeDirZ).toBeCloseTo(0, 3);
  });

  it('lands a leap on the faced foe, or a short way ahead', () => {
    for (const withFoe of [true, false]) {
      const { h } = manualGame();
      h.game.setActiveHero(1, true, false);
      const hero = h.game.activeHero();
      hero.x = hero.z = 0;
      hero.yaw = Math.PI;
      if (withFoe) spawnDummyAt(h, 'honeyguard', 0.4, -4).waverUsed = true;
      h.frame.qPressed = true;
      h.game.stepFixed(1 / 60);
      h.frame.qPressed = false;
      expect(hero.leapDur).toBeGreaterThan(0);
      for (let i = 0; i < 60 && hero.leapDur > 0; i++) h.game.stepFixed(1 / 60);
      expect(hero.z).toBeLessThan(-2.5);
      expect(hero.z).toBeGreaterThan(-5.5);
    }
  });
});
