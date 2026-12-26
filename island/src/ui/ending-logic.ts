import type { StageId } from '../core/contracts.ts';

export interface EndingPicture {
  stage: StageId;
  src: string;
  line: string;
}

const picture = (stage: StageId, line: string): EndingPicture => ({ stage, src: `./ui/ending/${stage}.webp`, line });

export const ENDING_PICTURES: readonly EndingPicture[] = [
  picture('meadow', 'The meadow is green again, and the Guardian counts his flowers.'),
  picture('caves', 'The Warden leaves the lights on now, all night.'),
  picture('ember', 'The forge sings, and there are hot springs for tired feet.'),
  picture('frost', 'The Queen lets the snow fall when it likes.'),
  picture('forest', 'The moon is back where everyone can use it.'),
  picture('archive', 'And down below a book is closed, and somebody is looking for his hat.'),
];

/** Seconds. */
export const ENDING_TIMING = {
  picture: 7,
  /** A press this soon after a picture came up was meant for the one before. */
  guard: 0.35,
  /** Holding a press this long goes to the last card. */
  hold: 1.2,
  /** The button on the last card takes no press before this. */
  endGuard: 0.9,
} as const;

/** Which picture of the ending shows, driven by time and one "any button" that can be pressed or held. */
export class EndingClock {
  /** The number of pictures means the last card. */
  index = 0;
  /** Seconds since the current picture came up. */
  t = 0;
  private heldT = -1;
  private readonly count: number;
  private readonly canSkip: boolean;

  /** Without `canSkip` a held press turns one picture and no more, as a thumb resting on the screen would. */
  constructor(count: number, canSkip = true) {
    this.count = count;
    this.canSkip = canSkip;
  }

  get atEnd(): boolean {
    return this.index >= this.count;
  }

  /** 0..1, how far a held press has come. */
  get hold01(): number {
    return !this.canSkip || this.atEnd || this.heldT < 0 ? 0 : Math.min(1, this.heldT / ENDING_TIMING.hold);
  }

  get canLeave(): boolean {
    return this.atEnd && this.t >= ENDING_TIMING.endGuard;
  }

  press(): void {
    if (this.heldT >= 0) return;
    this.heldT = 0;
    if (!this.atEnd && this.t >= ENDING_TIMING.guard) this.go(this.index + 1);
  }

  release(): void {
    this.heldT = -1;
  }

  update(dt: number): void {
    this.t += dt;
    if (this.atEnd) return;
    if (this.canSkip && this.heldT >= 0) {
      this.heldT += dt;
      if (this.heldT >= ENDING_TIMING.hold) {
        this.go(this.count);
        return;
      }
    }
    if (this.t >= ENDING_TIMING.picture) this.go(this.index + 1);
  }

  private go(index: number): void {
    this.index = Math.min(index, this.count);
    this.t = 0;
  }
}
