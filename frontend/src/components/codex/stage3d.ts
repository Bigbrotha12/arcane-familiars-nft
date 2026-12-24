import {
  CircleGeometry,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PlaneGeometry,
  RingGeometry,
  Scene,
  SRGBColorSpace,
  ACESFilmicToneMapping,
  WebGLRenderer,
  type BufferGeometry,
} from 'three';
import {
  createCreature,
  ensureCreature,
  setCreatureBase,
  SCULPTED_CREATURES,
  ensureDetailedCreature,
  setCreatureFurnace,
  setCreatureLighting,
  setCreaturePlates,
  setQueen,
  type CreatureView,
} from '../../../../island/src/creatures/index.ts';
import { frameIsDue } from '../../../../island/src/stage/resolution.ts';
import type { AnimName, BossId, PlayableId } from './codex';
import { GROUND, metresAcross } from './plateFrame';

export interface Beat {
  name: AnimName | 'walk';
  seconds: number;
}

export interface SpecimenStage {
  /** `room` is the height to leave space for. */
  show(id: PlayableId | BossId, room: number): Promise<void>;
  /** For guardians: held by the spell, or free of it. */
  setHeld(held: boolean): void;
  turn(radians: number): void;
  /** Plays the beats one after another, then goes back to standing about. */
  perform(beats: readonly Beat[]): void;
  setActive(active: boolean): void;
  dispose(): void;
}

const PITCH = (13 * Math.PI) / 180;
const FIRST_LOOK = 0.55;
const LEAP_HEIGHT = 0.5;
const INK = 0x1e1b4b;

function turntable(radius: number): { group: Group; radius: number; free: () => void } {
  const group = new Group();
  const kept: (BufferGeometry | MeshBasicMaterial)[] = [];
  const add = (geometry: BufferGeometry, color: number, y: number): Mesh => {
    const material = new MeshBasicMaterial({ color: new Color(color), toneMapped: false });
    const mesh = new Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y;
    kept.push(geometry, material);
    group.add(mesh);
    return mesh;
  };
  add(new CircleGeometry(radius * 1.015, 72), INK, -0.09);
  add(new CircleGeometry(radius, 72), INK, -0.03);
  add(new CircleGeometry(radius * 0.975, 72), 0xfff8f0, -0.02);
  add(new RingGeometry(radius * 0.8, radius * 0.81, 72), INK, -0.012);
  for (let i = 0; i < 24; i++) {
    const long = i % 6 === 0;
    const length = radius * (long ? 0.15 : 0.07);
    const tick = add(new PlaneGeometry(long ? 0.035 : 0.018, length), INK, -0.012);
    const angle = (i / 24) * Math.PI * 2;
    const at = radius * 0.965 - length / 2;
    tick.rotation.z = angle;
    tick.position.x = -Math.sin(angle) * at;
    tick.position.z = -Math.cos(angle) * at;
  }
  return { group, radius: radius * 1.015, free: () => kept.forEach((k) => k.dispose()) };
}

/** Throws when the browser has no WebGL. `still` draws the model once and never moves it by itself. */
export function createStage(host: HTMLElement, still: boolean, onLost: () => void): SpecimenStage {
  setCreatureBase('/skybound/creatures/');
  setCreatureLighting('day');
  // Drawn at double size for smooth edges: with canvas antialiasing, models drop out of some frames on NVIDIA OpenGL.
  const renderer = new WebGLRenderer({ antialias: false, alpha: true });
  renderer.setPixelRatio(2);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  host.append(canvas);

  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 40);
  camera.position.set(0, Math.sin(PITCH) * 20, Math.cos(PITCH) * 20);
  camera.lookAt(0, 0, 0);
  const pivot = new Group();
  pivot.rotation.y = FIRST_LOOK;
  scene.add(pivot);

  let view: CreatureView | null = null;
  let table: ReturnType<typeof turntable> | null = null;
  let wanted: PlayableId | BossId | null = null;
  let held = false;
  let space = 1;
  let beats: Beat[] = [];
  let beat: Beat | null = null;
  let beatTime = 0;
  let disposed = false;
  let last = 0;

  const draw = (): void => renderer.render(scene, camera);

  function resize(): void {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h || !view) return;
    renderer.setSize(w, h);
    const tall = metresAcross(space) * Math.cos(PITCH);
    const wide = (tall * w) / h;
    camera.top = tall * (1 - GROUND);
    camera.bottom = -tall * GROUND;
    // A little to the left, to leave the ruler its margin.
    camera.left = -wide * 0.47;
    camera.right = wide * 0.53;
    camera.updateProjectionMatrix();
    if (table) table.group.scale.setScalar(Math.min(1, (wide * 0.455) / table.radius));
    draw();
  }

  function applyHeld(): void {
    if (!view) return;
    view.setBlight(held ? 1 : 0);
    setCreaturePlates(view, 1);
    setCreatureFurnace(view, held ? 0.8 : 0.3, 0);
    setQueen(view, { crown: held ? 3 : 0, eyes01: held ? 0 : 1, stillness01: held ? 0.7 : 0 });
  }

  function next(): void {
    const from = beat;
    beat = beats.shift() ?? null;
    beatTime = 0;
    if (!view) return;
    view.root.position.y = 0;
    view.setLocomotion(beat?.name === 'walk' ? 0.5 : 0, 0);
    if (beat && beat.name !== 'walk') view.play(beat.name, beat.seconds);
    else if (from && from.name !== 'walk') view.stopAnim();
  }

  function frame(now: number): void {
    if (!frameIsDue(now, last)) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!view) return;
    if (beat) {
      beatTime += dt;
      if (beat.name === 'leap') {
        const t = Math.min(1, beatTime / beat.seconds);
        view.root.position.y = 4 * LEAP_HEIGHT * t * (1 - t);
      }
      if (beatTime >= beat.seconds) next();
    }
    view.update(dt);
    draw();
  }

  function clear(): void {
    if (view) {
      pivot.remove(view.root);
      view.dispose();
    }
    if (table) {
      pivot.remove(table.group);
      table.free();
    }
    view = null;
    table = null;
    beats = [];
    beat = null;
  }

  const lost = (event: Event): void => {
    event.preventDefault();
    onLost();
  };
  canvas.addEventListener('webglcontextlost', lost);
  const observer = new ResizeObserver(resize);
  observer.observe(host);

  return {
    async show(id, room) {
      wanted = id;
      // A browser that cannot load the sculpted version still gets the one from the game.
      const detailed =
        SCULPTED_CREATURES.includes(id) &&
        (await ensureDetailedCreature(id).then(
          () => true,
          () => false
        ));
      if (!detailed) await ensureCreature(id);
      if (disposed || wanted !== id) return;
      clear();
      space = room;
      view = createCreature(id, detailed);
      table = turntable(Math.max(0.85, view.radius * 1.3));
      pivot.rotation.y = FIRST_LOOK;
      pivot.add(view.root, table.group);
      applyHeld();
      view.update(1 / 60);
      resize();
    },
    setHeld(value) {
      held = value;
      applyHeld();
      if (!still || !view) return;
      view.update(1 / 60);
      draw();
    },
    turn(radians) {
      pivot.rotation.y += radians;
      if (still) draw();
    },
    perform(list) {
      if (still || !view) return;
      beats = [...list];
      next();
    },
    setActive(active) {
      if (still || disposed) return;
      last = performance.now();
      renderer.setAnimationLoop(active ? frame : null);
    },
    dispose() {
      disposed = true;
      renderer.setAnimationLoop(null);
      observer.disconnect();
      canvas.removeEventListener('webglcontextlost', lost);
      clear();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
