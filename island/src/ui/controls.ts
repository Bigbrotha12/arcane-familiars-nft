export type ControlName = 'stick' | 'attack' | 'tame' | 'dodge' | 'q' | 'e' | 'swap' | 'pause' | 'pickHero';
export type ControlPhase = 'down' | 'up' | 'move' | 'cancel';
export type ControlSource = 'touch' | 'mouse';

export interface UiControlEvent {
  control: ControlName;
  phase: ControlPhase;
  source: ControlSource;
  /** Hero slot for pickHero (0..2). */
  slot?: number;
  /** Normalised stick vector, x right and z down (same convention as keyboard move). */
  x?: number;
  z?: number;
}

export interface UiControls {
  onControl: ((event: UiControlEvent) => void) | null;
  onTouchModeChange: ((touch: boolean) => void) | null;
  /** Called when the phone is rotated into portrait and the blocking cover appears. */
  onPortraitPause: (() => void) | null;
  onAttemptFullscreen: (() => void) | null;
  isTouchMode(): boolean;
}
