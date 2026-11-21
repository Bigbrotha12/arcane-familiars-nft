import { describe, expect, it } from 'vitest';
import { FAMILIAR_SPRITES, excitedAnimKey, excitedTextureKey, idleAnimKey, idleTextureKey } from '../registry';

describe('idle keys', () => {
  it('derives right and left keys from the familiar id', () => {
    expect(idleTextureKey('yellowFighter', 'right')).toBe('familiar_yellowFighter_idle');
    expect(idleTextureKey('yellowFighter', 'left')).toBe('familiar_yellowFighter_idle_left');
    expect(idleAnimKey('yellowFighter', 'right')).toBe(idleTextureKey('yellowFighter', 'right'));
    expect(idleAnimKey('yellowFighter', 'left')).toBe(idleTextureKey('yellowFighter', 'left'));
  });
});

describe('excited keys', () => {
  it('follows the idle key convention', () => {
    expect(excitedTextureKey('yellowFighter', 'right')).toBe('familiar_yellowFighter_idle_excited');
    expect(excitedTextureKey('yellowFighter', 'left')).toBe('familiar_yellowFighter_idle_excited_left');
    expect(excitedAnimKey('yellowFighter', 'right')).toBe(excitedTextureKey('yellowFighter', 'right'));
    expect(excitedAnimKey('yellowFighter', 'left')).toBe(excitedTextureKey('yellowFighter', 'left'));
  });
});

describe('yellowFighter sprite config', () => {
  it('registers the 12 fps idle and optional excited sheets', () => {
    const config = FAMILIAR_SPRITES.yellowFighter;
    expect(config?.idle).toMatchObject({
      file: 'idle/yellowFighter_idle.png',
      frameWidth: 64,
      frameHeight: 64,
      frameRate: 12,
    });
    expect(config?.idleExcited).toMatchObject({
      file: 'idle_excited/yellowFighter_idle_excited.png',
      frameWidth: 64,
      frameHeight: 64,
      frameRate: 12,
    });
    expect(config?.abilityEffect).toBe('fire_attack');
  });

  it('uses only the two sheet frame rates in the asset spec (12 new, 24 legacy)', () => {
    for (const config of Object.values(FAMILIAR_SPRITES)) {
      for (const sheet of [config?.idle, config?.idleExcited]) {
        if (sheet) expect([12, 24]).toContain(sheet.frameRate);
      }
    }
  });
});
