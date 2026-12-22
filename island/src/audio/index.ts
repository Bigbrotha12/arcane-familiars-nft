import type { AudioSystem } from '../core/contracts.ts';
import { AudioEngine } from './system.ts';
import type { AudioDebugState, AudioOptions, AudioSystemExt } from './system.ts';

export type { AudioDebugState, AudioOptions, AudioSystemExt };

/**
 * Creates the game audio system. The returned object also exposes a few
 * optional dev helpers (`setIntensity`, `setAmbience`, `debugState`).
 */
export function createAudio(options?: AudioOptions): AudioSystem & AudioSystemExt {
  return new AudioEngine(options);
}

export type { AudioSystem };
