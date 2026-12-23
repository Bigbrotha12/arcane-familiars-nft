import { describe, expect, it } from 'vitest';
import { BUTTON_ACTIONS, padDirection } from './gamepad.ts';

const hat = (value: number) => padDirection({ mapping: '', axes: [0, 0, 0, 0, 0, 0, 0, 0, 0, value] });

describe('gamepad menus', () => {
  it('confirms with A and with the attack button', () => {
    expect(BUTTON_ACTIONS[0]).toBe('select');
    expect(BUTTON_ACTIONS[2]).toBe('select');
  });

  it('reads the left stick on any pad', () => {
    expect(padDirection({ mapping: 'standard', axes: [0.9, 0, 0, 0] })).toEqual({ x: 1, y: 0 });
    expect(padDirection({ mapping: '', axes: [0, -0.9] })).toEqual({ x: 0, y: -1 });
  });

  it('reads a D-pad reported as one hat axis', () => {
    expect(hat(-1).y).toBe(-1);
    expect(hat(-0.4286).x).toBe(1);
    expect(hat(0.1429).y).toBe(1);
    expect(hat(0.7143).x).toBe(-1);
    expect(hat(1.2857)).toEqual({ x: 0, y: 0 });
    expect(hat(0)).toEqual({ x: 0, y: 0 });
  });

  it('reads a D-pad reported as two axes', () => {
    expect(padDirection({ mapping: '', axes: [0, 0, -1, 0, 0, -1, 1, 0] })).toEqual({ x: 1, y: 0 });
  });
});
