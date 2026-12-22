export type PadAction = 'select' | 'back' | 'left' | 'right' | 'up' | 'down' | 'start' | 'lb' | 'rb';

const BUTTON_ACTIONS: Record<number, PadAction> = {
  0: 'select',
  1: 'back',
  4: 'lb',
  5: 'rb',
  9: 'start',
  12: 'up',
  13: 'down',
  14: 'left',
  15: 'right',
};

interface PadMemory {
  buttons: boolean[];
  axisX: number;
  axisY: number;
  nextRepeat: number;
}

function readPads(): (Gamepad | null)[] {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return [];
  try {
    return Array.from(navigator.getGamepads());
  } catch {
    return [];
  }
}

function axisDir(v: number): number {
  return Math.abs(v) > 0.55 ? Math.sign(v) : 0;
}

/** Seed memory from buttons/sticks already held, so a press that opened one screen cannot activate the next. */
function seedMemories(pads: (Gamepad | null)[]): Map<number, PadMemory> {
  const memories = new Map<number, PadMemory>();
  for (let i = 0; i < pads.length; i++) {
    const pad = pads[i];
    if (!pad || !pad.connected) continue;
    const buttons: boolean[] = [];
    for (let b = 0; b < pad.buttons.length; b++) buttons[b] = !!pad.buttons[b]?.pressed;
    memories.set(i, {
      buttons,
      axisX: axisDir(pad.axes[0] ?? 0),
      axisY: axisDir(pad.axes[1] ?? 0),
      nextRepeat: 0,
    });
  }
  return memories;
}

/** Polls connected gamepads for menu actions while `onAction` is active. Returns a stop function. */
export function createPadListener(onAction: (action: PadAction) => void): () => void {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return () => {};
  const memories = seedMemories(readPads());
  let raf = 0;
  let stopped = false;

  const tick = (now: number) => {
    if (stopped) return;
    const pads = readPads();
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      if (!pad || !pad.connected) continue;
      let mem = memories.get(i);
      if (!mem) {
        mem = { buttons: [], axisX: 0, axisY: 0, nextRepeat: 0 };
        memories.set(i, mem);
      }
      for (const key of Object.keys(BUTTON_ACTIONS)) {
        const idx = Number(key);
        const pressed = !!pad.buttons[idx]?.pressed;
        const was = mem.buttons[idx] ?? false;
        mem.buttons[idx] = pressed;
        if (pressed && !was) onAction(BUTTON_ACTIONS[idx]);
      }
      const x = pad.axes[0] ?? 0;
      const y = pad.axes[1] ?? 0;
      const dirX = axisDir(x);
      const dirY = axisDir(y);
      if (dirX !== mem.axisX) {
        mem.axisX = dirX;
        if (dirX !== 0) {
          onAction(dirX < 0 ? 'left' : 'right');
          mem.nextRepeat = now + 380;
        }
      } else if (dirX !== 0 && now >= mem.nextRepeat) {
        onAction(dirX < 0 ? 'left' : 'right');
        mem.nextRepeat = now + 150;
      }
      if (dirY !== mem.axisY) {
        mem.axisY = dirY;
        if (dirY !== 0) {
          onAction(dirY < 0 ? 'up' : 'down');
          mem.nextRepeat = now + 380;
        }
      } else if (dirY !== 0 && now >= mem.nextRepeat) {
        onAction(dirY < 0 ? 'up' : 'down');
        mem.nextRepeat = now + 150;
      }
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
  };
}

/** Resolves on the next newly pressed gamepad button (any button). */
export function createPadAnyPress(onPress: () => void): () => void {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return () => {};
  let prev = readPads().map((pad) => (pad?.buttons ?? []).map((b) => !!b.pressed));
  let raf = 0;
  let stopped = false;
  const tick = () => {
    if (stopped) return;
    const pads = readPads();
    const next = pads.map((pad) => (pad?.buttons ?? []).map((b) => !!b.pressed));
    let fired = false;
    for (let i = 0; i < next.length && !fired; i++) {
      const buttons = next[i];
      const was = prev[i] ?? [];
      for (let b = 0; b < buttons.length; b++) {
        if (buttons[b] && !was[b]) {
          fired = true;
          break;
        }
      }
    }
    prev = next;
    if (fired) {
      stopped = true;
      onPress();
      return;
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
  };
}
