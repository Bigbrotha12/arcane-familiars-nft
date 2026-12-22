import { describe, expect, it } from 'vitest';
import { writeSync } from 'node:fs';
import * as THREE from 'three';
import { Game } from '../sim.ts';
import type { InputFrame } from '../entities.ts';
import { createInputFrame } from '../entities.ts';
import { damageHero, perfectDodge } from '../combat.ts';
import { TUNING } from '../tuning.ts';
import { Spring } from '../../stage/math.ts';
import { PunchZoom } from '../../stage/punch.ts';
import { createStubAudio, createStubVfx, createStubWorld } from './stubs.ts';
import type { Stage } from '../../core/contracts.ts';
import { makeGame } from './helpers.ts';

const FOV = 34;
const CAM_OFFSET = new THREE.Vector3(0, 18.5, 15.5);
const LOOK_OFFSET = new THREE.Vector3(0, 0.9, 0);

class RigStage implements Stage {
  renderer = null as never;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.3, 600);
  followTarget = new THREE.Vector3();
  currentTarget = new THREE.Vector3();
  sx = new Spring();
  sy = new Spring();
  sz = new Spring();
  zoomSpring = new Spring();
  zoomTarget = 1;
  punch = new PunchZoom();
  constructor() {
    this.zoomSpring.snap(1);
    this.camera.updateProjectionMatrix();
    this.snap();
  }
  private updateCamera(dt: number): void {
    if (dt > 0) {
      this.sx.update(this.followTarget.x, dt, 0.2);
      this.sy.update(this.followTarget.y, dt, 0.2);
      this.sz.update(this.followTarget.z, dt, 0.2);
      this.zoomSpring.update(this.zoomTarget, dt, 0.28);
      this.punch.step(dt);
    }
    this.currentTarget.set(this.sx.value, this.sy.value, this.sz.value);
    const effZoom = Math.max(0.35, this.zoomSpring.value * (1 + this.punch.value));
    const tempPos = CAM_OFFSET.clone().multiplyScalar(effZoom).add(this.currentTarget);
    const tempLook = this.currentTarget.clone().add(LOOK_OFFSET);
    this.camera.position.copy(tempPos);
    this.camera.lookAt(tempLook);
    this.camera.updateMatrixWorld();
  }
  follow(target: THREE.Vector3, zoom: number): void {
    this.followTarget.copy(target);
    this.zoomTarget = zoom;
  }
  snap(): void {
    this.currentTarget.copy(this.followTarget);
    this.sx.snap(this.followTarget.x);
    this.sy.snap(this.followTarget.y);
    this.sz.snap(this.followTarget.z);
    this.zoomSpring.snap(this.zoomTarget);
    this.punch.clear();
    this.updateCamera(0);
  }
  shake(): void {}
  kick(): void {}
  hitStop(): void {}
  punchZoom(amount: number): void {
    this.punch.punch(amount);
  }
  setMood(): void {}
  cursorToGround(): THREE.Vector3 {
    return new THREE.Vector3();
  }
  begin(realDt: number): number {
    const dt = Math.min(realDt, 0.1);
    this.updateCamera(dt);
    return dt;
  }
  render(): void {}
}

interface DodgeRun {
  max: number;
  maxFrame: number;
  avg: number;
  frames: number[];
}

function measureDodge(perfect: boolean): DodgeRun {
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const rig = new RigStage();
  const game = new Game({ world, vfx, audio, stage: rig }, 5);
  game.placeAtIslet(0);
  const frame: InputFrame = createInputFrame();
  frame.autoAim = true;
  frame.moveX = 1;
  const hero = game.activeHero();
  const lead = TUNING.cameraAuto.moveLead;
  rig.follow(new THREE.Vector3(hero.x + lead, TUNING.camera.height, hero.z), TUNING.camera.defaultZoom);
  rig.snap();
  const pt = new THREE.Vector3();
  let prev: { x: number; y: number } | null = null;
  const deltas: number[] = [];
  let hitAt = -1;
  const total = 70;
  for (let f = 0; f < total; f++) {
    const simDt = rig.begin(1 / 60);
    if (f === 2) frame.dodgePressed = true;
    else frame.dodgePressed = false;
    game.frame = frame;
    game.advance(simDt, 1 / 60);
    if (perfect && hitAt < 0 && hero.dodgeActive && !hero.dodgePerfectDone && hero.dodgeT >= 0.02) {
      hitAt = f;
      damageHero(game, hero, 10, 'test');
    }
    const h = game.activeHero();
    const alpha = Math.min(1, Math.max(0, game.alpha));
    const hx = h.prevX + (h.x - h.prevX) * alpha;
    const hz = h.prevZ + (h.z - h.prevZ) * alpha;
    const hy = h.prevY + (h.y - h.prevY) * alpha;
    rig.follow(new THREE.Vector3(hx + lead, TUNING.camera.height, hz), TUNING.camera.defaultZoom);
    pt.set(hx, hy + 0.9, hz).project(rig.camera);
    const sx = (pt.x * 0.5 + 0.5) * 1280;
    const sy = (-pt.y * 0.5 + 0.5) * 720;
    if (prev) deltas.push(Math.hypot(sx - prev.x, sy - prev.y));
    prev = { x: sx, y: sy };
  }
  let max = 0;
  let maxFrame = 0;
  for (let i = 0; i < deltas.length; i++) {
    if (deltas[i]! > max) {
      max = deltas[i]!;
      maxFrame = i;
    }
  }
  return { max, maxFrame, avg: deltas.reduce((a, b) => a + b, 0) / deltas.length, frames: deltas };
}

describe('perfect dodge feedback', () => {
  it('moves the hero on screen no more per frame than an ordinary dodge at 60 Hz', () => {
    const normal = measureDodge(false);
    const perfect = measureDodge(true);
    writeSync(
      1,
      `\nDODGE 60Hz screen movement: ordinary max=${normal.max.toFixed(1)}px@${normal.maxFrame} avg=${normal.avg.toFixed(1)}px | perfect max=${perfect.max.toFixed(1)}px@${perfect.maxFrame} avg=${perfect.avg.toFixed(1)}px\n`
    );
    expect(perfect.max).toBeLessThanOrEqual(normal.max + 0.5);
    expect(normal.max).toBeLessThan(28);
    expect(perfect.max).toBeLessThan(28);
  });

  it('keeps effects off the body, uses a small eased punch and a short tinted flash', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.dodgeActive = true;
    hero.dodgeT = 0.05;
    hero.invuln = 0;
    const lightBefore = h.vfx.stats.burstNames.get('lightBurst') ?? 0;
    const res = damageHero(h.game, hero, 5, 'test');
    expect(res).toBe('perfect');
    expect(hero.dodgePerfectDone).toBe(true);
    expect(h.stage.punches.at(-1)).toBeCloseTo(TUNING.dodge.perfectPunch, 5);
    expect(h.stage.punches.at(-1)).toBeLessThanOrEqual(0.06);
    expect(hero.flashDur).toBeLessThanOrEqual(0.08);
    expect(hero.flashColor).toBe(0xfff3c4);
    expect(h.vfx.stats.lastNumber).toBe('PERFECT');
    expect(h.vfx.stats.lastNumberStyle).toBe('perfect');
    expect(h.vfx.stats.lastNumberY).toBeGreaterThan(hero.y + 2);
    expect(h.vfx.stats.telegraphs).toBeGreaterThan(0);
    expect(h.vfx.stats.burstNames.get('lightBurst') ?? 0).toBe(lightBefore);
    expect(h.audio.played.some((p) => p.name === 'swap')).toBe(true);
    expect(h.game.slowmoFactor).toBeCloseTo(TUNING.dodge.perfectSlowFactor, 5);
  });

  it('eases slow motion back to full speed without a step', () => {
    const h = makeGame();
    const hero = h.game.activeHero();
    hero.dodgeActive = true;
    hero.dodgeT = 0.05;
    perfectDodge(h.game, hero);
    let prev = h.game.slowmoFactor;
    let maxStep = 0;
    let sawRecovery = false;
    for (let i = 0; i < 80; i++) {
      h.game.advance(1 / 60, 1 / 60);
      const f = h.game.slowmoFactor;
      maxStep = Math.max(maxStep, Math.abs(f - prev));
      if (f > TUNING.dodge.perfectSlowFactor + 0.001 && f < 0.999) sawRecovery = true;
      prev = f;
    }
    expect(sawRecovery).toBe(true);
    expect(maxStep).toBeLessThan(0.08);
    expect(h.game.slowmoFactor).toBeCloseTo(1, 3);
  });
});
