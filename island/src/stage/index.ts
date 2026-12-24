import * as THREE from 'three';
import type { Stage } from '../core/contracts.ts';
import { Spring } from './math.ts';
import { HitStop } from './hitstop.ts';
import { Shake, type ShakeOffset } from './shake.ts';
import { PunchZoom } from './punch.ts';
import { Kick, KICK_Z_SCALE } from './kick.ts';
import { DynamicResolution, clampDpr } from './resolution.ts';
import { MoodBlend, type Mood } from './mood.ts';
import { PostChain } from './post.ts';

const FOV = 34;
const CAM_OFFSET = new THREE.Vector3(0, 18.5, 15.5);
const LOOK_OFFSET = new THREE.Vector3(0, 0.9, 0);

export interface StageSystem extends Stage {
  dispose(): void;
}

export function createStage(canvas: HTMLCanvasElement, quality: 'high' | 'low'): StageSystem {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setPixelRatio(1);
  renderer.autoClear = false;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const clearColor = new THREE.Color(0x4f7be8);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.3, 600);

  const post = new PostChain(renderer, quality);
  const followTarget = new THREE.Vector3();
  const currentTarget = new THREE.Vector3();
  const sx = new Spring();
  const sy = new Spring();
  const sz = new Spring();
  const zoomSpring = new Spring();
  zoomSpring.snap(1);
  const punch = new PunchZoom();
  const kick = new Kick();
  const shake = new Shake();
  const hitStop = new HitStop();
  const mood = new MoodBlend('meadow');
  const dyn = new DynamicResolution(0.7);

  let zoomTarget = 1;
  let elapsed = 0;
  let outW = 0;
  let outH = 0;
  let cssW = 1;
  let cssH = 1;
  let lastCssW = 0;
  let lastCssH = 0;
  let lastDpr = 0;
  let measure = true;
  let frame = 0;

  const shakeOut: ShakeOffset = { x: 0, y: 0, z: 0, roll: 0 };
  const tempOrigin = new THREE.Vector3();
  const tempDir = new THREE.Vector3();
  const tempPos = new THREE.Vector3();
  const tempLook = new THREE.Vector3();

  function updateCamera(dt: number): void {
    if (dt > 0) {
      sx.update(followTarget.x, dt, 0.2);
      sy.update(followTarget.y, dt, 0.2);
      sz.update(followTarget.z, dt, 0.2);
      zoomSpring.update(zoomTarget, dt, 0.28);
      punch.step(dt);
      kick.step(dt);
      shake.step(dt);
    }
    currentTarget.set(sx.value, sy.value, sz.value);
    if (dt <= 0) {
      currentTarget.x = followTarget.x;
      currentTarget.y = followTarget.y;
      currentTarget.z = followTarget.z;
      sx.value = followTarget.x;
      sy.value = followTarget.y;
      sz.value = followTarget.z;
      zoomSpring.value = zoomTarget;
    }
    shake.sample(shakeOut);
    const effZoom = Math.max(0.35, zoomSpring.value * (1 + punch.value));
    tempPos.copy(CAM_OFFSET).multiplyScalar(effZoom).add(currentTarget);
    tempPos.x += shakeOut.x + kick.x;
    tempPos.z += kick.z * KICK_Z_SCALE;
    tempPos.y += shakeOut.y;
    tempPos.z += shakeOut.z;
    tempLook.copy(currentTarget).add(LOOK_OFFSET);
    tempLook.x += kick.x;
    tempLook.z += kick.z * KICK_Z_SCALE;
    camera.position.copy(tempPos);
    camera.lookAt(tempLook);
    if (shakeOut.roll !== 0) camera.rotateZ(shakeOut.roll);
    camera.updateMatrixWorld();
  }

  // Reading the canvas size makes the browser lay the page out, so only do it when it may have changed.
  const remeasure = (): void => {
    measure = true;
  };
  window.addEventListener('resize', remeasure);
  const sizeWatch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(remeasure);
  sizeWatch?.observe(canvas);

  function resizeIfNeeded(): boolean {
    if (measure) {
      measure = false;
      cssW = canvas.clientWidth || window.innerWidth || 1;
      cssH = canvas.clientHeight || window.innerHeight || 1;
    }
    const dpr = clampDpr(window.devicePixelRatio || 1);
    const w = Math.max(2, Math.round(cssW * dpr * dyn.scale));
    const h = Math.max(2, Math.round(cssH * dpr * dyn.scale));
    if (w === outW && h === outH && cssW === lastCssW && cssH === lastCssH && dpr === lastDpr) {
      return true;
    }
    outW = w;
    outH = h;
    lastCssW = cssW;
    lastCssH = cssH;
    lastDpr = dpr;
    renderer.setSize(w, h, false);
    post.resize(w, h);
    camera.aspect = cssW / Math.max(1, cssH);
    camera.updateProjectionMatrix();
    return true;
  }

  updateCamera(0);

  const stage: StageSystem = {
    renderer,
    scene,
    camera,

    follow(target: THREE.Vector3, zoom: number): void {
      followTarget.copy(target);
      zoomTarget = Math.min(4, Math.max(0.4, Number.isFinite(zoom) && zoom > 0 ? zoom : 1));
    },

    snap(): void {
      currentTarget.copy(followTarget);
      sx.snap(followTarget.x);
      sy.snap(followTarget.y);
      sz.snap(followTarget.z);
      zoomSpring.snap(zoomTarget);
      punch.clear();
      kick.clear();
      shake.clear();
      updateCamera(0);
    },

    shake(strength: number): void {
      shake.add(strength);
    },

    kick(dirX: number, dirZ: number, strength: number): void {
      kick.add(dirX, dirZ, strength);
    },

    hitStop(ms: number, scale?: number): void {
      hitStop.trigger(ms, scale);
    },

    punchZoom(amount: number): void {
      punch.punch(amount);
    },

    setMood(next: Mood): void {
      mood.set(next);
    },

    cursorToGround(ndcX: number, ndcY: number, y: number, out: THREE.Vector3): THREE.Vector3 {
      camera.updateMatrixWorld();
      tempOrigin.setFromMatrixPosition(camera.matrixWorld);
      tempDir.set(ndcX, ndcY, 0.5).unproject(camera).sub(tempOrigin).normalize();
      if (Math.abs(tempDir.y) < 1e-6) {
        out.copy(tempOrigin);
        return out;
      }
      const t = (y - tempOrigin.y) / tempDir.y;
      out.copy(tempOrigin).addScaledVector(tempDir, Math.max(0, Math.min(t, 2000)));
      return out;
    },

    begin(realDt: number): number {
      const rawDt = Number.isFinite(realDt) && realDt > 0 ? realDt : 0;
      dyn.sample(rawDt);
      const dt = Math.min(rawDt, 0.1);
      const scaled = hitStop.step(dt);
      elapsed += dt;
      mood.update(dt);
      updateCamera(dt);
      return scaled;
    },

    render(): void {
      if (!resizeIfNeeded()) return;
      // A device that cannot keep up redraws its shadows every second frame.
      renderer.shadowMap.autoUpdate = dyn.scale === 1;
      if (++frame % 2 === 0) renderer.shadowMap.needsUpdate = true;
      post.render(scene, camera, mood.current, elapsed, clearColor);
    },

    dispose(): void {
      window.removeEventListener('resize', remeasure);
      sizeWatch?.disconnect();
      post.dispose();
      renderer.dispose();
    },
  };

  if (import.meta.env.DEV && typeof window !== 'undefined') {
    (window as unknown as { __stageDebug?: unknown }).__stageDebug = stage;
  }
  return stage;
}
