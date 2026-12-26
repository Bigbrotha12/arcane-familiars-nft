import { Vector3 } from 'three';
import type { AimMode, Stage } from '../core/contracts.ts';
import type { InputFrame } from './entities.ts';
import { clearInputFrame } from './entities.ts';
import { TUNING } from './tuning.ts';

export type PressAction = 'attack' | 'dodge' | 'q' | 'e' | 'swap' | 'pause';

const PRESS_BUFFER = 0.15;

export class InputManager {
  enabled = true;
  aimMode: AimMode = 'auto';
  /** Holding attack goes on striking instead of charging at once. */
  holdRepeats = false;
  onSkip: (() => void) | null = null;
  private gpadAimAuto = true;
  private keys = new Set<string>();
  private mouseDown = false;
  private ndcX = 0;
  private ndcY = 0;
  private lastAimX = 0;
  private lastAimZ = -1;
  private pending = new Map<string, number>();
  private pickPending: number = -1;
  private pickT = 0;
  private touchMode = false;
  private touchStickX = 0;
  private touchStickZ = 0;
  private touchAttack = false;
  private touchTame = false;
  private touchAimX = 0;
  private touchAimZ = 0;
  private lastTouchAt = -1e9;

  private gamepadPrev: boolean[] = [];
  private usingGamepad = false;
  private gpadAimX = 0;
  private gpadAimZ = 0;
  private gpadAimActive = false;
  private tmp = new Vector3();
  private bound: Array<[EventTarget, string, EventListener]> = [];
  private doc: Document;
  private win: Window;

  constructor(doc: Document = document, win: Window = window) {
    this.doc = doc;
    this.win = win;
    const on = (target: EventTarget, type: string, fn: EventListener, opts?: AddEventListenerOptions) => {
      target.addEventListener(type, fn, opts);
      this.bound.push([target, type, fn]);
    };
    on(this.win, 'keydown', ((e: KeyboardEvent) => this.onKeyDown(e)) as EventListener);
    on(this.win, 'keyup', ((e: KeyboardEvent) => this.onKeyUp(e)) as EventListener);
    on(this.win, 'mousemove', ((e: MouseEvent) => this.onMouseMove(e)) as EventListener);
    on(this.doc, 'mousedown', ((e: MouseEvent) => this.onMouseDown(e)) as EventListener);
    on(this.win, 'mouseup', ((e: MouseEvent) => this.onMouseUp(e)) as EventListener);
    on(this.doc, 'contextmenu', ((e: Event) => e.preventDefault()) as EventListener);
    on(this.win, 'blur', (() => {
      this.keys.clear();
      this.mouseDown = false;
      this.releaseTouch();
    }) as EventListener);
  }

  reset(): void {
    this.keys.clear();
    this.mouseDown = false;
    this.pending.clear();
    this.pickPending = -1;
    this.pickT = 0;
    this.gpadAimActive = false;
    this.releaseTouch();
  }

  /** True while the player is using touch controls. Rules out mouse aim and suppresses emulated mouse input. */
  setTouchMode(on: boolean): void {
    if (!on) this.releaseTouch();
    this.touchMode = on;
    if (on) this.lastTouchAt = performance.now();
  }

  isTouchMode(): boolean {
    return this.touchMode;
  }

  // HUD buttons also take mouse clicks, so pressing one does not by itself mean touch.
  private noteTouch(): void {
    if (this.touchMode) this.lastTouchAt = performance.now();
  }

  setStick(x: number, z: number): void {
    const l = Math.hypot(x, z);
    const dead = 0.16;
    if (l <= dead) {
      this.touchStickX = 0;
      this.touchStickZ = 0;
      return;
    }
    const scale = Math.min(1, (l - dead) / (1 - dead)) / l;
    this.touchStickX = x * scale;
    this.touchStickZ = z * scale;
  }

  touchDown(action: PressAction): void {
    if (!this.enabled) return;
    this.noteTouch();
    if (action === 'attack') {
      this.touchAttack = true;
      this.press('attack');
    } else if (action === 'dodge') {
      this.press('dodge');
    } else if (action === 'q') {
      this.press('q');
    } else if (action === 'e') {
      this.press('e');
    } else if (action === 'swap') {
      this.press('swap');
    } else if (action === 'pause') {
      this.press('pause');
    }
  }

  touchUp(action: PressAction): void {
    if (action !== 'attack') return;
    this.touchAttack = false;
    this.setTouchAim(0, 0);
  }

  /** Direction the held Attack button is dragged in, used by manual aim. */
  setTouchAim(x: number, z: number): void {
    const far = Math.hypot(x, z) > 0.35;
    this.touchAimX = far ? x : 0;
    this.touchAimZ = far ? z : 0;
  }

  setTameHeld(held: boolean): void {
    if (held) this.noteTouch();
    this.touchTame = held;
  }

  pickSlot(slot: number): void {
    if (!this.enabled) return;
    this.noteTouch();
    this.setPick(slot);
  }

  releaseTouch(): void {
    this.touchStickX = 0;
    this.touchStickZ = 0;
    this.touchAttack = false;
    this.touchTame = false;
    this.setTouchAim(0, 0);
  }

  private mouseIsEmulated(): boolean {
    return this.touchMode || performance.now() - this.lastTouchAt < 900;
  }

  dispose(): void {
    for (const [target, type, fn] of this.bound) target.removeEventListener(type, fn);
    this.bound.length = 0;
  }

  private press(name: string): void {
    this.pending.set(name, PRESS_BUFFER);
  }

  private onKeyDown(e: KeyboardEvent): void {
    const code = e.code;
    if (
      typeof HTMLElement !== 'undefined' &&
      e.target instanceof HTMLElement &&
      (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')
    )
      return;
    // Held keys are tracked even while a menu has the input, so a key held through a boon pick still moves afterwards.
    if (!this.enabled) {
      if (!e.repeat) this.keys.add(code);
      return;
    }
    const handled = [
      'KeyW',
      'KeyA',
      'KeyS',
      'KeyD',
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'Space',
      'Tab',
      'KeyQ',
      'KeyE',
      'KeyF',
      'KeyB',
      'Escape',
      'KeyJ',
      'KeyK',
      'KeyL',
      'KeyI',
      'KeyT',
    ];
    if (handled.includes(code)) e.preventDefault();
    if (e.repeat) return;
    this.usingGamepad = false;
    this.keys.add(code);
    if (code === 'Space') this.press('dodge');
    else if (code === 'KeyQ' || code === 'KeyK') this.press('q');
    else if (code === 'KeyE' || code === 'KeyL') this.press('e');
    else if (code === 'Tab' || code === 'KeyI') this.press('swap');
    else if (code === 'KeyJ') this.press('attack');
    else if (code === 'KeyT') this.onSkip?.();
    else if (code === 'Escape') this.press('pause');
    else if (code === 'Digit1') this.setPick(0);
    else if (code === 'Digit2') this.setPick(1);
    else if (code === 'Digit3') this.setPick(2);
  }

  private onKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private onMouseMove(e: MouseEvent): void {
    if (this.mouseIsEmulated()) return;
    const w = this.win.innerWidth || 1;
    const h = this.win.innerHeight || 1;
    this.ndcX = (e.clientX / w) * 2 - 1;
    this.ndcY = -((e.clientY / h) * 2 - 1);
    this.usingGamepad = false;
  }

  private onMouseDown(e: MouseEvent): void {
    if (!this.enabled || this.mouseIsEmulated()) return;
    if (e.button === 0) {
      this.mouseDown = true;
      this.usingGamepad = false;
      this.press('attack');
    }
  }

  private onMouseUp(e: MouseEvent): void {
    if (e.button === 0) this.mouseDown = false;
  }

  private setPick(i: number): void {
    this.pickPending = i;
    this.pickT = PRESS_BUFFER;
  }

  private readGamepad(): Gamepad | null {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    if (!pads) return null;
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  /** Tracks held pad buttons while a menu is open, so the press that closes it is not also a dodge. */
  trackPad(): void {
    this.gamepadPrev = (this.readGamepad()?.buttons ?? []).map((b) => b.pressed);
  }

  poll(realDt: number, playerX: number, playerY: number, playerZ: number, stage: Stage, out: InputFrame): InputFrame {
    clearInputFrame(out);
    if (!this.enabled) {
      this.releaseTouch();
      return out;
    }
    for (const [k, v] of this.pending) {
      const nv = v - realDt;
      if (nv <= 0) this.pending.delete(k);
      else this.pending.set(k, nv);
    }
    if (this.pickT > 0) {
      this.pickT -= realDt;
      if (this.pickT <= 0) this.pickPending = -1;
    }

    // keyboard move
    let mx = this.touchStickX;
    let mz = this.touchStickZ;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) mz -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) mz += 1;
    let tamed = this.keys.has('KeyF') || this.touchTame;
    let attackHeld = this.mouseDown || this.touchAttack || this.keys.has('KeyJ');
    let aimX: number;
    let aimZ: number;

    // gamepad
    const pad = this.readGamepad();
    if (pad) {
      const lx = Math.abs(pad.axes[0] ?? 0) > 0.2 ? pad.axes[0] : 0;
      const ly = Math.abs(pad.axes[1] ?? 0) > 0.2 ? pad.axes[1] : 0;
      const rx = Math.abs(pad.axes[2] ?? 0) > 0.25 ? pad.axes[2] : 0;
      const ry = Math.abs(pad.axes[3] ?? 0) > 0.25 ? pad.axes[3] : 0;
      const b = pad.buttons;
      const edge = (i: number) => {
        const now = !!b[i]?.pressed;
        const was = !!this.gamepadPrev[i];
        this.gamepadPrev[i] = now;
        return now && !was;
      };
      const eX = edge(2);
      const eA = edge(0);
      const eY = edge(3);
      const eB = edge(1);
      const eLB = edge(4);
      const eRB = edge(5);
      const eStart = edge(9);
      if (lx !== 0 || ly !== 0 || rx !== 0 || ry !== 0 || eX || eA || eY || eB || eLB || eRB || eStart) {
        this.usingGamepad = true;
      }
      if (lx !== 0 || ly !== 0) {
        mx += lx;
        mz += ly;
      }
      if (this.usingGamepad && (eX || eA || eY || eB || eLB || eRB || eStart || rx !== 0 || ry !== 0)) {
        if (eX) this.press('attack');
        if (eA) this.press('dodge');
        if (eLB) this.press('q');
        if (eRB) this.press('e');
        if (eY) this.press('swap');
        if (eStart) this.press('pause');
      }
      if (b[2]?.pressed) attackHeld = true;
      if (b[1]?.pressed) tamed = true;
      if (rx !== 0 || ry !== 0) {
        this.gpadAimX = rx;
        this.gpadAimZ = ry;
        this.gpadAimActive = true;
      } else if (this.usingGamepad) {
        this.gpadAimActive = false;
      }
    }

    const rightStick = this.gpadAimActive && this.usingGamepad;
    const cursorless = this.touchMode || this.usingGamepad;
    const manual =
      !rightStick && (this.aimMode === 'manual' || (this.aimMode === 'mouse' && this.usingGamepad && !this.touchMode));
    const autoAim = !rightStick && !manual && (this.aimMode === 'auto' || this.touchMode);
    if (rightStick) {
      const l = Math.hypot(this.gpadAimX, this.gpadAimZ) || 1;
      aimX = this.gpadAimX / l;
      aimZ = this.gpadAimZ / l;
      this.lastAimX = aimX;
      this.lastAimZ = aimZ;
      out.cursorX = playerX + aimX * 5;
      out.cursorZ = playerZ + aimZ * 5;
    } else if (manual) {
      // A zero direction means "keep facing", which the sim resolves.
      const dragged = this.touchAimX !== 0 || this.touchAimZ !== 0;
      aimX = dragged ? this.touchAimX : mx;
      aimZ = dragged ? this.touchAimZ : mz;
      out.facingCone = cursorless ? TUNING.manualCone.stick : TUNING.manualCone.keys;
      out.cursorX = playerX;
      out.cursorZ = playerZ;
    } else if (!autoAim) {
      stage.cursorToGround(this.ndcX, this.ndcY, playerY, this.tmp);
      out.cursorX = this.tmp.x;
      out.cursorZ = this.tmp.z;
      const dx = this.tmp.x - playerX;
      const dz = this.tmp.z - playerZ;
      const l = Math.hypot(dx, dz);
      if (l > 0.25) {
        aimX = dx / l;
        aimZ = dz / l;
        this.lastAimX = aimX;
        this.lastAimZ = aimZ;
      } else {
        aimX = this.lastAimX;
        aimZ = this.lastAimZ;
      }
    } else {
      aimX = 0;
      aimZ = -1;
      out.cursorX = playerX;
      out.cursorZ = playerZ;
    }

    const ml = Math.hypot(mx, mz);
    if (ml > 1) {
      mx /= ml;
      mz /= ml;
    }
    out.autoAim = autoAim;
    out.moveX = mx;
    out.moveZ = mz;
    out.aimX = aimX;
    out.aimZ = aimZ;
    out.attackHeld = attackHeld;
    out.hold = this.holdRepeats ? 'repeat' : 'charge';
    out.attackPressed = this.pending.delete('attack');
    out.dodgePressed = this.pending.delete('dodge');
    out.qPressed = this.pending.delete('q');
    out.ePressed = this.pending.delete('e');
    out.swapPressed = this.pending.delete('swap');
    out.pausePressed = this.pending.delete('pause');
    out.pickHero = this.pickPending;
    this.pickPending = -1;
    this.pickT = 0;
    out.tameHeld = tamed;
    return out;
  }
}
