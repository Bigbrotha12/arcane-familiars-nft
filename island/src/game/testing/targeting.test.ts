import { describe, expect, it } from 'vitest';
import {
  abilityUsefulRange,
  attackUsefulRange,
  autoDodgeDirection,
  dirTowardTarget,
  leapLanding,
  pickSoftLockTarget,
  preferredYawOf,
  isTargetable,
} from '../targeting.ts';
import type { Targetable } from '../targeting.ts';
import { createBot, botThink } from '../bot.ts';
import { makeGame, spawnDummyAt } from './helpers.ts';
import { createInputFrame } from '../entities.ts';

function target(id: number, x: number, z: number, extra: Partial<Targetable> = {}): Targetable {
  return { id, x, z, radius: 0.6, state: 'idle', graceT: 0, wavering: false, ...extra };
}

describe('auto-aim targeting', () => {
  it('never targets fainted, purified, spawning or grace enemies', () => {
    const list = [
      target(1, 1, 0, { state: 'dead' }),
      target(2, 1, 0, { state: 'purified' }),
      target(3, 1, 0, { state: 'spawn' }),
      target(4, 1, 0, { graceT: 0.4 }),
    ];
    expect(pickSoftLockTarget(list, { heroX: 0, heroZ: 0, preferredYaw: 0, moving: false, range: 10 })).toBeNull();
    const alive = target(5, 2, 0);
    expect(
      pickSoftLockTarget([...list, alive], {
        heroX: 0,
        heroZ: 0,
        preferredYaw: 0,
        moving: false,
        range: 10,
      })?.id
    ).toBe(5);
    expect(isTargetable(target(9, 0, 0))).toBe(true);
  });

  it('only picks a wavering enemy when nothing else is in range', () => {
    const wavering = target(1, 1, 0, { wavering: true });
    const normal = target(2, 5, 0, { wavering: false });
    expect(
      pickSoftLockTarget([wavering, normal], {
        heroX: 0,
        heroZ: 0,
        preferredYaw: 0,
        moving: false,
        range: 10,
      })?.id
    ).toBe(2);
    expect(
      pickSoftLockTarget([wavering], {
        heroX: 0,
        heroZ: 0,
        preferredYaw: 0,
        moving: false,
        range: 10,
      })?.id
    ).toBe(1);
    // a normal enemy out of range leaves the wavering one in range selectable
    expect(
      pickSoftLockTarget([wavering, target(3, 20, 0)], {
        heroX: 0,
        heroZ: 0,
        preferredYaw: 0,
        moving: false,
        range: 4,
      })?.id
    ).toBe(1);
  });

  it('standing still allows any direction and picks nearest', () => {
    const front = target(1, 0, 2.9);
    const behind = target(2, 0, -1.6);
    const pick = pickSoftLockTarget([front, behind], {
      heroX: 0,
      heroZ: 0,
      preferredYaw: 0,
      moving: false,
      range: 6,
    });
    expect(pick?.id).toBe(2);
  });

  it('moving prefers angle as well as distance and keeps the current target slightly', () => {
    const front = target(1, 0, 4.0);
    const behind = target(2, 0, -2.0);
    // facing +Z with a 4m enemy in front beats a 2m enemy behind when moving
    const pick = pickSoftLockTarget([front, behind], {
      heroX: 0,
      heroZ: 0,
      preferredYaw: 0,
      moving: true,
      range: 8,
    });
    expect(pick?.id).toBe(1);
    // current target wins a close call
    const a = target(1, 1.0, 2.0);
    const b = target(2, 1.5, 2.0);
    const near = pickSoftLockTarget([a, b], {
      heroX: 0,
      heroZ: 0,
      preferredYaw: 0,
      moving: false,
      range: 8,
    });
    expect(near?.id).toBe(1);
    const sticky = pickSoftLockTarget([a, b], {
      heroX: 0,
      heroZ: 0,
      preferredYaw: 0,
      moving: false,
      range: 8,
      currentId: 2,
    });
    expect(sticky?.id).toBe(2);
  });

  it('uses useful ranges for attacks and abilities', () => {
    expect(attackUsefulRange('cinderKit', 0)).toBeGreaterThan(3.5);
    expect(attackUsefulRange('cinderKit', 2)).toBeGreaterThan(attackUsefulRange('cinderKit', 0));
    expect(attackUsefulRange('rippleDrake', 0)).toBeGreaterThan(10);
    expect(abilityUsefulRange('cometPup', 'q')).toBe(9);
    expect(abilityUsefulRange('cinderKit', 'q')).toBeGreaterThan(5);
    expect(abilityUsefulRange('rippleDrake', 'e')).toBe(0);
  });

  it('leaps at the target clamped to range or a sensible distance ahead', () => {
    const far = target(1, 20, 0);
    const land = leapLanding(0, 0, 9, far, 0);
    expect(Math.hypot(land.x, land.z)).toBeCloseTo(9, 3);
    const near = target(2, 3, 4);
    const land2 = leapLanding(0, 0, 9, near, 0);
    expect(land2.x).toBeCloseTo(3, 3);
    expect(land2.z).toBeCloseTo(4, 3);
    const ahead = leapLanding(0, 0, 9, null, Math.PI / 2, 4.5);
    expect(ahead.x).toBeCloseTo(4.5, 3);
    expect(ahead.z).toBeCloseTo(0, 3);
  });

  it('auto dodge follows held movement, away from target, else facing', () => {
    const moved = autoDodgeDirection(0, 0, target(1, 3, 0), 0, 1, 0);
    expect(moved.x).toBeCloseTo(1, 3);
    const away = autoDodgeDirection(0, 0, target(1, 2, 0), 0, 0, 0);
    expect(away.x).toBeCloseTo(-1, 3);
    const facing = autoDodgeDirection(0, 0, null, Math.PI / 2, 0, 0);
    expect(facing.x).toBeCloseTo(1, 3);
    const pref = preferredYawOf(0.3, 0, -1);
    expect(pref.moving).toBe(true);
    expect(pref.yaw).toBeCloseTo(Math.PI, 2);
    expect(dirTowardTarget(0, 0, target(1, 0, 5), 0).z).toBe(1);
    expect(dirTowardTarget(0, 0, null, 0).z).toBe(1);
  });

  it('Game auto mode faces movement, locks attacks and ignores cursor data', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    const e = spawnDummyAt(h, 'fernhop', hero.x, hero.z - 2.2);
    e.hp = 90;
    e.maxHp = 90;
    e.waverUsed = true;
    h.frame.autoAim = true;
    h.frame.moveX = 1;
    h.frame.moveZ = 0;
    h.game.stepFixed(1 / 60);
    expect(hero.yaw).toBeCloseTo(Math.PI / 2, 2);
    h.frame.moveX = 0;
    h.frame.moveZ = 0;
    h.game.stepFixed(1 / 60);
    expect(hero.yaw).toBeCloseTo(Math.PI / 2, 2);
    // cursor/aim garbage must not alter the target or facing
    h.frame.aimX = -1;
    h.frame.aimZ = 0;
    h.frame.cursorX = 999;
    h.frame.cursorZ = -999;
    h.frame.attackPressed = true;
    h.frame.attackHeld = true;
    h.game.stepFixed(1 / 60);
    h.frame.attackPressed = false;
    expect(hero.targetId).toBe(e.id);
    const yawToEnemy = Math.atan2(e.x - hero.x, e.z - hero.z);
    expect(Math.abs(Math.atan2(hero.attackDirX, hero.attackDirZ) - yawToEnemy)).toBeLessThan(0.03);
  });

  it('ranged familiars lock onto a foe they can hit, not one behind a rock', () => {
    const h = makeGame();
    h.game.setActiveHero(2, true, false);
    const hero = h.game.activeHero();
    hero.x = hero.z = 0;
    const hidden = spawnDummyAt(h, 'fernhop', 3, 0);
    const open = spawnDummyAt(h, 'fernhop', 0, -5);
    hidden.waverUsed = open.waverUsed = true;
    const walkable = h.game.world.isWalkable.bind(h.game.world);
    h.game.world.isWalkable = (x, z) => Math.hypot(x - 1.4, z) > 0.6 && walkable(x, z);
    hero.targetId = hidden.id;
    h.frame.autoAim = true;
    h.frame.attackHeld = true;
    h.game.stepFixed(1 / 60);
    expect(hero.targetId).toBe(open.id);
    open.state = 'dead';
    h.game.stepFixed(1 / 60);
    expect(hero.targetId).toBe(hidden.id);
  });

  it('Game auto mode makes Comet Dive land on the locked target regardless of cursor', () => {
    const h = makeGame();
    h.game.setActiveHero(1, true, false);
    const hero = h.game.activeHero();
    hero.x = 0;
    hero.z = 0;
    const e = spawnDummyAt(h, 'honeyguard', 0, -5);
    e.hp = 320;
    e.maxHp = 320;
    e.waverUsed = true;
    h.frame.autoAim = true;
    h.frame.aimX = 1;
    h.frame.aimZ = 0;
    h.frame.cursorX = 50;
    h.frame.cursorZ = 50;
    h.frame.qPressed = true;
    h.game.stepFixed(1 / 60);
    h.frame.qPressed = false;
    expect(hero.leapDur).toBeGreaterThan(0);
    for (let i = 0; i < 50 && hero.leapDur > 0; i++) h.game.stepFixed(1 / 60);
    expect(Math.hypot(hero.x - e.x, hero.z - e.z)).toBeLessThan(1.5);
    expect(e.hp).toBeLessThan(320);
  });

  it('auto bot flag drives frame.autoAim and suppresses explicit aim/cursor', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    const e = spawnDummyAt(h, 'fernhop', hero.x, hero.z - 2.5);
    e.hp = 90;
    e.maxHp = 90;
    e.waverUsed = true;
    const bot = createBot(7, true);
    expect(bot.autoAim).toBe(true);
    const frame = createInputFrame();
    botThink(h.game, bot, frame, 1 / 60);
    expect(frame.autoAim).toBe(true);
    expect(frame.cursorX).toBe(hero.x);
    expect(frame.cursorZ).toBe(hero.z);
    expect(frame.aimX).toBe(0);
    expect(frame.aimZ).toBe(-1);
    const mouseBot = createBot(7, false);
    expect(mouseBot.autoAim).toBe(false);
    botThink(h.game, mouseBot, frame, 1 / 60);
    expect(frame.autoAim).toBe(false);
  });
});
