import { describe, expect, it } from 'vitest';
import { InputManager } from '../game/input.ts';
import { createInputFrame } from '../game/entities.ts';
import type { Stage } from '../core/contracts.ts';

class FakeTarget {
  private listeners = new Map<string, Set<EventListener>>();
  addEventListener(type: string, fn: EventListener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }
  removeEventListener(type: string, fn: EventListener): void {
    this.listeners.get(type)?.delete(fn);
  }
  dispatch(type: string, event: unknown = {}): void {
    for (const fn of Array.from(this.listeners.get(type) ?? [])) fn(event as Event);
  }
}

function setup() {
  const doc = new FakeTarget();
  const win = new FakeTarget() as FakeTarget & { innerWidth: number; innerHeight: number };
  win.innerWidth = 844;
  win.innerHeight = 390;
  const input = new InputManager(doc as unknown as Document, win as unknown as Window);
  const stage = { cursorToGround() {} } as unknown as Stage;
  const poll = (dt = 1 / 60) => input.poll(dt, 0, 0, 0, stage, createInputFrame());
  return { doc, win, input, poll };
}

describe('InputManager touch API', () => {
  it('makes every new tap on Attack a fresh press, and a hold only one', () => {
    const { input, poll } = setup();
    input.setTouchMode(true);
    input.touchDown('attack');
    expect(poll().attackPressed).toBe(true);
    expect(poll()).toMatchObject({ attackPressed: false, attackHeld: true });
    input.touchUp('attack');
    expect(poll()).toMatchObject({ attackPressed: false, attackHeld: false });
    input.touchDown('attack');
    expect(poll().attackPressed).toBe(true);
  });

  it('combines stick, attack and an ability across simultaneous fingers', () => {
    const { input, poll } = setup();
    input.setTouchMode(true);
    input.setStick(1, 0);
    input.touchDown('attack');
    input.touchDown('q');
    const frame = poll();
    expect(frame.moveX).toBeCloseTo(1, 5);
    expect(frame.moveZ).toBeCloseTo(0, 5);
    expect(frame.attackHeld).toBe(true);
    expect(frame.attackPressed).toBe(true);
    expect(frame.qPressed).toBe(true);
    expect(frame.autoAim).toBe(true);
    const next = poll();
    expect(next.attackHeld).toBe(true);
    expect(next.attackPressed).toBe(false);
    input.touchUp('attack');
    expect(poll().attackHeld).toBe(false);
  });

  it('dead-zones and clamps the analog stick', () => {
    const { input, poll } = setup();
    input.setStick(0.1, 0.05);
    expect(poll().moveX).toBe(0);
    expect(poll().moveZ).toBe(0);
    input.setStick(0.6, 0.8);
    const half = poll();
    expect(Math.hypot(half.moveX, half.moveZ)).toBeCloseTo(1, 5);
    input.setStick(3, 0);
    const full = poll();
    expect(full.moveX).toBeCloseTo(1, 5);
  });

  it('releases held touch input on reset, blur and disabled polling', () => {
    const { win, input, poll } = setup();
    input.setTouchMode(true);
    input.setStick(1, 0);
    input.touchDown('attack');
    input.setTameHeld(true);
    expect(poll().attackHeld).toBe(true);
    input.reset();
    let frame = poll();
    expect(frame.moveX).toBe(0);
    expect(frame.attackHeld).toBe(false);
    expect(frame.tameHeld).toBe(false);

    input.setStick(0, 1);
    input.touchDown('attack');
    input.setTameHeld(true);
    win.dispatch('blur');
    frame = poll();
    expect(frame.moveZ).toBe(0);
    expect(frame.attackHeld).toBe(false);
    expect(frame.tameHeld).toBe(false);

    input.setStick(1, 0);
    input.touchDown('attack');
    input.enabled = false;
    expect(poll().attackHeld).toBe(false);
    input.enabled = true;
    frame = poll();
    expect(frame.moveX).toBe(0);
    expect(frame.attackHeld).toBe(false);
  });

  it('ignores browser-emulated mouse events after touch and forces auto-aim', () => {
    const { doc, input, poll } = setup();
    input.aimMode = 'mouse';
    input.setTouchMode(true);
    doc.dispatch('mousedown', { button: 0 });
    const frame = poll();
    expect(frame.attackHeld).toBe(false);
    expect(frame.attackPressed).toBe(false);
    expect(frame.autoAim).toBe(true);
  });

  it('manual aim follows the stick, or the dragged attack button', () => {
    const { input, poll } = setup();
    input.aimMode = 'manual';
    input.setTouchMode(true);
    input.setStick(1, 0);
    input.touchDown('attack');
    input.setTouchAim(0.1, 0.1);
    let frame = poll();
    expect(frame.autoAim).toBe(false);
    expect(frame.facingCone).toBeGreaterThan(0);
    expect([frame.aimX, frame.aimZ]).toEqual([frame.moveX, 0]);
    input.setTouchAim(0, -1);
    frame = poll();
    expect([frame.aimX, frame.aimZ]).toEqual([0, -1]);
    expect(frame.moveX).toBeCloseTo(1, 5);
    input.touchUp('attack');
    expect(poll().aimX).toBeGreaterThan(0);
  });

  it('dragging the attack button changes nothing with auto-aim', () => {
    const { input, poll } = setup();
    input.setTouchMode(true);
    input.touchDown('attack');
    input.setTouchAim(0, -1);
    const frame = poll();
    expect(frame.autoAim).toBe(true);
    expect(frame.facingCone).toBe(0);
  });

  it('maps touch presses and picks to the shared one-shot paths', () => {
    const { input, poll } = setup();
    input.touchDown('dodge');
    input.touchDown('e');
    input.touchDown('swap');
    input.touchDown('pause');
    input.pickSlot(2);
    const frame = poll();
    expect(frame.dodgePressed).toBe(true);
    expect(frame.ePressed).toBe(true);
    expect(frame.swapPressed).toBe(true);
    expect(frame.pausePressed).toBe(true);
    expect(frame.pickHero).toBe(2);
  });

  it('keeps mouse aim and mouse attacks working after a HUD button is clicked with the mouse', () => {
    const { doc, input, poll } = setup();
    input.aimMode = 'mouse';
    input.touchDown('q');
    input.pickSlot(1);
    doc.dispatch('mousedown', { button: 0 });
    const frame = poll();
    expect(frame.qPressed).toBe(true);
    expect(frame.pickHero).toBe(1);
    expect(frame.attackHeld).toBe(true);
    expect(frame.autoAim).toBe(false);
  });

  it('drops presses made while a menu has the input', () => {
    const { input, poll } = setup();
    input.enabled = false;
    input.touchDown('dodge');
    input.pickSlot(1);
    input.enabled = true;
    const frame = poll();
    expect(frame.dodgePressed).toBe(false);
    expect(frame.pickHero).toBe(-1);
  });
});
