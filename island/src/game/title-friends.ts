import {
  BufferGeometry,
  Color,
  CustomBlending,
  Float32BufferAttribute,
  Group,
  HalfFloatType,
  Mesh,
  MeshBasicMaterial,
  NoColorSpace,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from 'three';
import type { PerspectiveCamera, WebGLRenderer } from 'three';
import type { CreatureId, CreatureView, StageId } from '../core/contracts.ts';
import { createCreature, ensureCreature, setMoonthief, setQueen, setReader } from '../creatures/index.ts';

type Spot = readonly [x: number, y: number, size: number];

interface Friend {
  readonly stage: StageId;
  readonly id: CreatureId;
  readonly yaw: number;
  /** Grass or snow on top, rock below. */
  readonly top: number;
  readonly rock: number;
  /** Little things that stand around on the islet. */
  readonly deco: number;
  readonly pose?: (view: CreatureView) => void;
}

const FRIENDS: readonly Friend[] = [
  { stage: 'meadow', id: 'meadowGuardian', yaw: -0.5, top: 0x8fd14f, rock: 0x7a68b8, deco: 0xf49ac1 },
  { stage: 'caves', id: 'caveWarden', yaw: -0.7, top: 0x3f8f8c, rock: 0x3c3a80, deco: 0x8ee9ff },
  { stage: 'ember', id: 'emberTitan', yaw: -0.4, top: 0x5b4a52, rock: 0x3a2a36, deco: 0xffa04d },
  {
    stage: 'frost',
    id: 'frostQueen',
    yaw: -0.4,
    top: 0xeef7ff,
    rock: 0x7f97cf,
    deco: 0xb9e6ff,
    pose: (view) => setQueen(view, { eyes01: 1 }),
  },
  {
    stage: 'forest',
    id: 'moonthief',
    yaw: 0.5,
    top: 0x4f8f7c,
    rock: 0x4b4058,
    deco: 0xd9733a,
    pose: (view) => setMoonthief(view, { flowers01: 1, moon01: 0 }),
  },
  {
    stage: 'archive',
    id: 'reader',
    yaw: -0.3,
    top: 0xe8d6ac,
    rock: 0x4fa7a5,
    deco: 0xb8493f,
    pose: (view) => setReader(view, { eyes01: 1, book01: 1, ink01: 0 }),
  },
];

export const TITLE_FRIEND_STAGES: readonly StageId[] = FRIENDS.map((f) => f.stage);

/** Free sky on the title screen, in journey order; fractions of the screen from its top left corner. They keep clear of the full familiars card. */
const WIDE_SPOTS: readonly Spot[] = [
  [0.735, 0.08, 1],
  [0.952, 0.085, 1],
  [0.71, 0.265, 1],
  [0.042, 0.1, 1],
  [0.795, 0.15, 0.85],
  [0.88, 0.15, 0.95],
];
const PHONE_SPOTS: readonly Spot[] = [
  [0.04, 0.15, 1],
  [0.1, 0.31, 1],
  [0.033, 0.31, 1],
  [0.105, 0.14, 1],
  [0.04, 0.47, 1],
  [0.721, 0.5, 1],
];
const SMALL_PHONE_SPOTS: readonly Spot[] = [
  [0.73, 0.115, 1],
  [0.962, 0.105, 1],
  [0.655, 0.262, 0.85],
  [0.05, 0.105, 1],
  [0.772, 0.158, 0.75],
  [0.912, 0.158, 0.75],
];

export function titleFriendSpots(width: number, height: number): readonly Spot[] {
  if (height > 480) return WIDE_SPOTS;
  return width >= 760 ? PHONE_SPOTS : SMALL_PHONE_SPOTS;
}

/** Width of an islet on the screen in pixels. */
export function titleFriendSize(height: number): number {
  return Math.max(42, height * (height > 480 ? 0.12 : 0.1));
}

const DEPTH = 60;
const PICTURE = 256;
/** Side of the figure's picture in islet widths. */
const FIGURE = 1.15;
const BOB = 0.09;

/** A few dozen triangles, 1 wide, its top at height 0. */
function isletGeometry(friend: Friend, seed: number): BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const top = new Color(friend.top);
  const rock = new Color(friend.rock);
  const deco = new Color(friend.deco);
  const tint = new Color();
  const tri = (a: Vector3, b: Vector3, c: Vector3, color: Color, shade: number): void => {
    for (const p of [a, b, c]) pos.push(p.x, p.y, p.z);
    tint.copy(color).multiplyScalar(shade);
    for (let k = 0; k < 3; k++) col.push(tint.r, tint.g, tint.b);
  };
  const sides = 14;
  const ring = (radius: number, y: number, wobble: number): Vector3[] =>
    Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      const r = radius * (1 + wobble * Math.sin(i * 2.3 + seed * 1.7));
      return new Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    });
  const middle = new Vector3(0, 0.02, 0);
  const rings = [ring(0.4, 0.01, 0.04), ring(0.5, -0.05, 0.06), ring(0.36, -0.2, 0.14), ring(0.14, -0.42, 0.25)];
  const tip = new Vector3(0.02, -0.56, 0);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    const light = 0.86 - 0.2 * Math.cos((i / sides) * Math.PI * 2);
    tri(middle, rings[0]![j]!, rings[0]![i]!, top, 1.04);
    for (let k = 0; k < 3; k++) {
      const color = k === 0 ? top : rock;
      const shade = k === 0 ? light * 0.96 : light * (1 - k * 0.14);
      tri(rings[k]![i]!, rings[k]![j]!, rings[k + 1]![j]!, color, shade);
      tri(rings[k]![i]!, rings[k + 1]![j]!, rings[k + 1]![i]!, color, shade);
    }
    tri(rings[3]![i]!, rings[3]![j]!, tip, rock, light * 0.6);
  }
  for (let i = 0; i < 5; i++) {
    const a = seed * 2.1 + i * 1.9;
    const x = Math.cos(a) * 0.37;
    const z = Math.sin(a) * 0.37;
    const h = 0.09 + 0.03 * Math.sin(i * 4.7 + seed);
    const peak = new Vector3(x, h, z);
    const foot = [0, 1, 2].map((k) => {
      const b = (k / 3) * Math.PI * 2 + a;
      return new Vector3(x + Math.cos(b) * 0.035, 0, z + Math.sin(b) * 0.035);
    });
    for (let k = 0; k < 3; k++) tri(foot[(k + 1) % 3]!, foot[k]!, peak, deco, 0.84 + k * 0.1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  return g;
}

interface Islet {
  readonly group: Group;
  readonly index: number;
  readonly friend: Friend;
  readonly picture: WebGLRenderTarget;
  readonly home: Vector3;
}

export interface TitleFriends {
  /** Which stages are free; guardians not shown yet are loaded and painted one after the other. */
  setFreed(stages: readonly StageId[]): void;
  update(time: number, camera: PerspectiveCamera, width: number, height: number, still: boolean): void;
  hide(): void;
}

/**
 * The freed guardians, far away on islets of their own. Each is painted once from the title camera's direction,
 * so that the title draws a flat picture instead of a skinned body.
 */
export function createTitleFriends(scene: Scene, renderer: WebGLRenderer): TitleFriends {
  const root = new Group();
  root.name = 'title-friends';
  root.visible = false;
  scene.add(root);
  const isletMat = new MeshBasicMaterial({ vertexColors: true });
  const plane = new PlaneGeometry(1, 1);
  const islets: Islet[] = [];
  const asked = new Set<StageId>();
  let wanted: readonly StageId[] = [];
  let busy = false;
  let placedW = 0;
  let placedH = 0;
  let placedCount = 0;
  let placeAt = 0;
  const ray = new Vector3();
  const back = new Vector3();

  /** Returns how far the feet are below the picture's middle, in pictures. */
  function paint(friend: Friend, picture: WebGLRenderTarget): number {
    const view = createCreature(friend.id);
    friend.pose?.(view);
    view.root.rotation.y = friend.yaw;
    view.play('sit', 0.5);
    for (let i = 0; i < 40; i++) {
      view.root.position.set(0, 0, 0);
      view.update(1 / 30);
    }
    const studio = new Scene();
    studio.add(view.root);
    const half = Math.max(view.height, view.radius * 2) * 0.72;
    const eye = new OrthographicCamera(-half, half, half, -half, 0.1, 60);
    eye.position.set(0, 18.5, 15.5).normalize().multiplyScalar(25);
    eye.position.y += view.height * 0.42;
    eye.lookAt(0, view.height * 0.42, 0);

    const before = renderer.getRenderTarget();
    const color = renderer.getClearColor(new Color());
    const alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(picture);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    renderer.render(studio, eye);
    renderer.setRenderTarget(before);
    renderer.setClearColor(color, alpha);
    studio.remove(view.root);
    // The eye looks down at them.
    const foot = (view.height * 0.42 * Math.cos(Math.atan2(18.5, 15.5))) / (2 * half);
    view.dispose();
    return foot;
  }

  function build(friend: Friend): void {
    const index = FRIENDS.indexOf(friend);
    const picture = new WebGLRenderTarget(PICTURE, PICTURE, { type: HalfFloatType, samples: 4 });
    picture.texture.colorSpace = NoColorSpace;
    const foot = paint(friend, picture);
    const group = new Group();
    const land = new Mesh(isletGeometry(friend, index + 1), isletMat);
    const figure = new Mesh(
      plane,
      new ShaderMaterial({
        uniforms: {
          uMap: { value: picture.texture },
          uSize: { value: new Vector4(FIGURE, FIGURE, 0, foot * FIGURE - 0.04) },
        },
        // Stands on the islet's middle and faces the camera; pulled forward so that the islet never cuts through it.
        vertexShader: /* glsl */ `
          uniform vec4 uSize;
          varying vec2 vUv;
          void main() {
            vUv = uv;
            float s = length(modelMatrix[0].xyz);
            vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
            mv.xy += (position.xy * uSize.xy + uSize.zw) * s;
            // Towards the eye along the line of sight, so that the figure stays put on the screen.
            mv.xyz *= 1.0 + s * 0.6 / mv.z;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D uMap;
          varying vec2 vUv;
          void main() {
            vec4 c = texture2D(uMap, vUv);
            if (c.a < 0.01) discard;
            gl_FragColor = c;
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
      })
    );
    land.frustumCulled = false;
    figure.frustumCulled = false;
    group.add(land, figure);
    root.add(group);
    islets.push({ group, index, friend, picture, home: new Vector3() });
  }

  // The pictures live on the graphics card only: a lost context takes them along.
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    for (const { friend, picture } of islets) paint(friend, picture);
  });

  async function loadNext(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      for (const friend of FRIENDS) {
        if (!wanted.includes(friend.stage) || asked.has(friend.stage)) continue;
        asked.add(friend.stage);
        await ensureCreature(friend.id);
        // One picture per moment, between frames.
        await new Promise((resolve) => setTimeout(resolve, 120));
        build(friend);
      }
    } catch (err) {
      console.warn('a freed guardian stays away from the title', err);
    } finally {
      busy = false;
    }
  }

  function place(camera: PerspectiveCamera, width: number, height: number): void {
    placedW = width;
    placedH = height;
    placedCount = islets.length;
    const spots = titleFriendSpots(width, height);
    const metres = 2 * Math.tan((camera.fov * Math.PI) / 360) * DEPTH;
    const size = (titleFriendSize(height) / height) * metres;
    camera.updateMatrixWorld();
    camera.getWorldDirection(back);
    for (const islet of islets) {
      const [x, y, scale] = spots[islet.index]!;
      ray
        .set(x * 2 - 1, 1 - y * 2, 0.5)
        .unproject(camera)
        .sub(camera.position)
        .normalize();
      islet.home.copy(camera.position).addScaledVector(ray, DEPTH / Math.max(0.2, ray.dot(back)));
      islet.group.position.copy(islet.home);
      islet.group.scale.setScalar(size * scale);
    }
  }

  return {
    setFreed(stages): void {
      wanted = stages;
      void loadNext();
    },
    update(time, camera, width, height, still): void {
      root.visible = islets.length > 0;
      if (islets.length === 0) return;
      if (width !== placedW || height !== placedH) {
        placedW = width;
        placedH = height;
        // The camera needs a moment to settle in its new place.
        placeAt = time + 1.5;
        place(camera, width, height);
      } else if (islets.length !== placedCount || (placeAt > 0 && time >= placeAt)) {
        if (time >= placeAt) placeAt = 0;
        place(camera, width, height);
      }
      for (const { group, home, index } of islets) {
        const lift = still ? 0 : Math.sin(time * 0.5 + index * 1.9) * BOB * group.scale.x;
        group.position.y = home.y + lift;
      }
    },
    hide(): void {
      root.visible = false;
    },
  };
}
