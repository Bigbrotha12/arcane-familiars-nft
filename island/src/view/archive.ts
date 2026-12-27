import * as THREE from 'three';
import type { Element } from '../core/contracts.ts';
import type { CreatureRenderState } from '../creatures/material.ts';
import { foldBlades, glyphBoard, quillSignature } from '../game/archive/enemies.ts';
import { PAPER_CHAPTERS } from '../game/archive/chapters.ts';
import { wordDue } from '../game/archive/reader.ts';
import type { ReaderBoss, SpokenWord } from '../game/archive/reader.ts';
import type { ArchiveRuleLike, SpellView, WordSource } from '../game/archive/shared.ts';
import { getArchiveRule } from '../game/archive/shared.ts';
import { READER_TUNING } from '../game/archive/tuning-enemies.ts';
import { RULE_TUNING } from '../game/archive/tuning-rule.ts';
import { archiveAllyMove } from '../game/archive/allies.ts';
import { sfx } from '../game/combat.ts';
import type { CurioView } from '../game/curios.ts';
import type { EnemyState, HeroState } from '../game/entities.ts';
import type { Game } from '../game/sim.ts';
import { TUNING } from '../game/tuning.ts';
import { angleDiff, mulberry32 } from '../game/util.ts';
import {
  BrushStroke,
  FLOOR,
  FloorField,
  INK_LIGHT,
  LETTERS,
  LetterField,
  PaperFigure,
  SheetField,
  SolidField,
  Wave,
  figureGeometry,
} from '../vfx/archive.ts';
import { EmberPuffField } from '../vfx/ember.ts';
import { BriarField, GLOW, GlowField, ShaftField, easeOutBack, flatQuad } from '../vfx/forest.ts';
import type { FramePool } from '../vfx/forest.ts';
import { ARCHIVE_DOOR, ARCHIVE_ECHO, ARCHIVE_ISLET_DEFS, HALL_SHAPES } from '../world/archive/layout.ts';
import {
  LECTERN_TIP,
  LECTERN_TOP,
  NOOK_CUP,
  NOOK_LAMP,
  SOCKET_GAP,
  SOCKET_Y,
  bladeGeometry,
  doorFrameGeometry,
  doorLeafGeometry,
  lecternGeometry,
  overdueBookGeometry,
  quillGeometry,
  readingNookGeometry,
  tileGeometry,
} from './archive-shapes.ts';
import { createPenView } from './archive-pen.ts';
import type { StageViews, ViewDeps } from './common.ts';
import { TAU, clamp, createPropMaterial, disposeRoot, hash01, smoothstep } from './common.ts';
import { MoteField } from './particles.ts';

export type { StageViews } from './common.ts';

type Rgb = readonly [number, number, number];

const GOLD: Rgb = [1.0, 0.7, 0.22];
const CREAM: Rgb = [0.95, 0.82, 0.55];
const FOAM: Rgb = [0.62, 0.9, 1.0];
const SPARK: Rgb = [1.0, 0.3, 0.03];
const WHITE: Rgb = [1.0, 0.96, 0.86];
/** The Reader's ink, and its light. */
const HIS_LIGHT: Rgb = [0.06, 0.6, 0.56];
/** The same with the element of a word in it: duller than a spell of the player, never pure. */
const HIS_WORD = Object.fromEntries(
  LETTERS.map((w) => [w, INK_LIGHT[w].map((v, i) => v * 0.8 + HIS_LIGHT[i]! * 0.2)])
) as unknown as Record<Element, Rgb>;
const DRIP: Rgb = [0.1, 0.2, 0.5];
const QUILL_BLUE: Rgb = [0.3, 0.55, 1];
const WORD_LIGHT: Rgb = [0.3, 0.8, 1];
const SEA_PALE: Rgb = [0.6, 1, 0.9];
const INK_RISE: Rgb = [0.25, 0.7, 1];
const VIOLET: Rgb = [0.72, 0.4, 1];
const VIOLET_SPARK: Rgb = [0.8, 0.5, 1];
const VIOLET_PAGE: Rgb = [0.9, 0.7, 1];
const LAMP: Rgb = [1, 0.62, 0.24];
const LAMP_SPARK: Rgb = [1, 0.72, 0.4];

const DOOR_HEIGHT = 3;
const LOW = -Math.PI / 2;
/** How tall the figures of the old stories stand up. */
const CHAPTER_HEIGHT = 8;
const ANSWER_HEIGHT = 4.8;
/** Where a picture covers what is behind it: how far up and half how wide, as shares of its height. */
const FIGURE_BODY: Record<string, readonly [number, number]> = {
  meadowGuardian: [0.8, 0.2],
  caveWarden: [0.6, 0.32],
  emberTitan: [0.8, 0.28],
  frostQueen: [0.8, 0.24],
  moonthief: [0.78, 0.28],
};

/** Seconds a letter needs in the air over the enemy, and on its way to the hero. */
const WRITE_TIME = 0.3;
const HOLD_TIME = 0.14;
const FLY_TIME = 0.4;
const ORBIT_RADIUS = 1.2;
const ORBIT_SIZE = 0.36;
const LETTER_SLOTS = 10;
/** What is left of a body that hides the hero, and the seconds it takes to get there. */
const ASIDE_SEEN = 0.35;
const ASIDE_TIME = 0.2;
/** Metres between the words above his book. */
const WORD_GAP = 1.7;

type LetterPhase = 'off' | 'write' | 'fly' | 'orbit' | 'cast' | 'drip' | 'fade';

interface Letter {
  phase: LetterPhase;
  word: Element;
  t: number;
  /** How much faster than usual it is written and flies. */
  pace: number;
  /** Where the current way began. */
  x: number;
  y: number;
  z: number;
  /** Where it was drawn last. */
  px: number;
  py: number;
  pz: number;
  size: number;
  order: number;
}

/** What is left to see of a spell, longer than the spell itself lasts. */
interface SpellFx {
  id: number;
  word: Element;
  kind: SpellView['kind'];
  x: number;
  z: number;
  fromX: number;
  fromZ: number;
  t: number;
  dur: number;
  life: number;
  strength: number;
  show: boolean;
  crest: number;
  gone: boolean;
}

interface ReadWord {
  word: Element;
  state: 'off' | 'hangs' | 'struck' | 'spoken';
  t: number;
}

const SPELL_LIFE: Record<SpellView['kind'], number> = { page: 1.2, wave: 0.35, pull: 1.7, beam: 1.15, roots: 0.5 };

const ECHO_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform float uNear;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(uMap, vUv);
  vec3 col = t.rgb * (0.78 + 0.3 * uNear) + vec3(0.2, 0.13, 0.03) * uNear * (1.0 - t.r);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const UV_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** "Borrowed by: everyone. Due back: when the storm is over." */
function echoTexture(): THREE.Texture {
  if (typeof document === 'undefined') return new THREE.Texture();
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 330;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#efe1bd';
  g.fillRect(0, 0, 512, 330);
  g.strokeStyle = '#a5762f';
  g.lineWidth = 16;
  g.strokeRect(8, 8, 496, 314);
  g.strokeStyle = 'rgba(70, 110, 130, 0.45)';
  g.lineWidth = 2;
  for (let y = 92; y < 300; y += 50) {
    g.beginPath();
    g.moveTo(34, y);
    g.lineTo(478, y);
    g.stroke();
  }
  g.fillStyle = '#1b2748';
  g.textAlign = 'left';
  g.font = '700 38px Georgia, serif';
  const lines = ['Borrowed by:', '   everyone', 'Due back: when', '   the storm is over'];
  lines.forEach((l, i) => g.fillText(l, 38, 82 + i * 50));
  g.save();
  g.translate(424, 270);
  g.rotate(-0.24);
  g.strokeStyle = 'rgba(176, 42, 53, 0.8)';
  g.lineWidth = 5;
  g.strokeRect(-46, -20, 92, 40);
  g.fillStyle = 'rgba(176, 42, 53, 0.85)';
  g.font = '700 24px Georgia, serif';
  g.textAlign = 'center';
  g.fillText('LATE', 0, 9);
  g.restore();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface CalmDecals {
  /** Clips warnings to the hall and draws very large ones quietly; null for everything as usual. */
  setHall?(hall: { x: number; z: number; half: number; eight: boolean } | null): void;
}

export function createArchiveViews({ scene, world, quality }: ViewDeps): StageViews {
  const high = quality === 'high';
  const rng = mulberry32(0xa2c417e);
  const root = new THREE.Group();
  root.name = 'archive_views';
  root.visible = false;
  scene.add(root);

  const uTime = { value: 0 };
  const floor = new FloorField(high ? 140 : 100, uTime);
  const over = new FloorField(16, uTime, 1.1, floor.hall);
  const letters = new LetterField(72, uTime);
  const sheets = new SheetField(high ? 260 : 130);
  const slabs = new SolidField('archive_tiles', tileGeometry(), 24);
  const blades = new SolidField('archive_blades', bladeGeometry(), 12);
  const quills = new SolidField('archive_quills', quillGeometry(), 8);
  const stands = new SolidField('archive_lecterns', lecternGeometry(), 9);
  const leaves = new SolidField('archive_door', doorLeafGeometry(ARCHIVE_DOOR.w / 2, DOOR_HEIGHT), 2);
  const stems = new BriarField(high ? 90 : 50);
  const glows = new GlowField(high ? 80 : 48, uTime);
  const shafts = new ShaftField(16, uTime);
  const pools: FramePool[] = [
    floor,
    over,
    letters,
    sheets,
    slabs,
    blades,
    quills,
    stands,
    leaves,
    stems,
    glows,
    shafts,
  ];
  for (const p of pools) root.add(p.mesh);
  const motes = new MoteField(high ? 260 : 120, 0xa2c418);
  const puffs = new EmberPuffField(high ? 90 : 48, 0xa2c419);
  // On pale marble added light only turns white; laid over it, a spark keeps its colour.
  (motes.mesh.material as THREE.ShaderMaterial).blending = THREE.NormalBlending;
  root.add(motes.mesh, puffs.mesh);

  const wave = new Wave(high ? 132 : 88, uTime, floor.hall, 0x123a86, 0x2f86c9, 0xf2fbff);
  const hisWave = new Wave(high ? 120 : 80, uTime, floor.hall, 0x03152a, 0x0b4a72, 0x9ad2ea);
  root.add(wave.mesh, hisWave.mesh);
  const redPen = createPenView(uTime, createPropMaterial(), glows, motes);
  pools.push(...redPen.pools);
  for (const p of redPen.pools) root.add(p.mesh);
  root.add(redPen.root);
  const quad = flatQuad();
  const curves = Array.from({ length: 3 }, () => new BrushStroke(quad, uTime, 1.15));
  for (const c of curves) root.add(c.mesh);
  const figureGeo = figureGeometry();
  const figures = Array.from({ length: 4 }, () => new PaperFigure(figureGeo, uTime));
  for (const f of figures) root.add(f.mesh);

  // --- door, curios, echo ---
  const propMat = createPropMaterial();
  const frame = new THREE.Mesh(doorFrameGeometry(ARCHIVE_DOOR.w, DOOR_HEIGHT), propMat);
  frame.name = 'archive_door_frame';
  frame.castShadow = true;
  frame.position.set(ARCHIVE_DOOR.x, world.heightAt(ARCHIVE_DOOR.x, ARCHIVE_DOOR.z), ARCHIVE_DOOR.z);
  frame.rotation.y = Math.PI / 2 - ARCHIVE_DOOR.dir;
  const book = new THREE.Mesh(overdueBookGeometry(), propMat);
  book.name = 'archive_overdue_book';
  const nook = new THREE.Mesh(readingNookGeometry(), propMat);
  nook.name = 'archive_nook';
  for (const m of [book, nook]) {
    m.castShadow = true;
    m.visible = false;
  }
  const echoUniforms = { uMap: { value: echoTexture() }, uNear: { value: 0 } };
  const echo = new THREE.Mesh(
    new THREE.PlaneGeometry(1.1, 0.7),
    new THREE.ShaderMaterial({ uniforms: echoUniforms, vertexShader: UV_VERT, fragmentShader: ECHO_FRAG })
  );
  echo.name = 'archive_echo';
  {
    const c = Math.cos(ARCHIVE_ECHO.angle);
    const s = Math.sin(ARCHIVE_ECHO.angle);
    echo.position.set(ARCHIVE_ECHO.x + c * 0.075, 1.035, ARCHIVE_ECHO.z + s * 0.075);
    echo.rotation.set(-Math.PI / 4, Math.PI / 2 - ARCHIVE_ECHO.angle, 0, 'YXZ');
  }
  root.add(frame, book, nook, echo);

  // --- memory ---
  const page: Letter[] = Array.from({ length: LETTER_SLOTS }, () => ({
    phase: 'off',
    word: 'fire',
    t: 0,
    pace: 1,
    x: 0,
    y: 0,
    z: 0,
    px: 0,
    py: 0,
    pz: 0,
    size: 1,
    order: 0,
  }));
  const fxs: SpellFx[] = [];
  const spare: SpellFx[] = [];
  const read: ReadWord[] = Array.from({ length: 4 }, () => ({ word: 'fire', state: 'off', t: 0 }));
  const portraits = new Map<string, THREE.Texture>();
  const lecternT = new Float32Array(16);
  const anchor = new THREE.Vector3();
  let known: ArchiveRuleLike | null = null;
  let unhear: (() => void)[] = [];
  let hearT = 0;
  let decals: CalmDecals | null = null;
  let disposed = false;
  let time = 0;
  let spin = 0;
  let gather = 0;
  let castT = -1;
  let castWord: Element = 'fire';
  let castStrength = 1;
  let castX = 0;
  let castZ = 0;
  let blankT = -1;
  let nextOrder = 1;
  let doorSwing = 0;
  let curioUsed = 0;
  let bossRoot: THREE.Object3D | null = null;
  let bossState: CreatureRenderState | null = null;
  let bossBook: THREE.Object3D | null = null;
  let eyes = 0;
  let shut = 0;
  let ink01 = 1;
  let freedT = -1;
  let lostT = -1;
  let chapterSeen = -1;
  let dawnTold = false;
  let eye: THREE.Camera | null = null;
  /** How far the Reader and each figure have made way for the hero behind them, 0..1. */
  let bossAside = 0;
  const figureAside = new Float32Array(figures.length);
  floor.mesh.onBeforeRender = (_renderer, _scene, camera): void => {
    eye = camera;
  };

  const heightAt = (x: number, z: number): number => world.heightAt(x, z);

  const mote = (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number,
    c: Rgb,
    k = 1,
    gravity = 0,
    sway = 0.3
  ): void => motes.spawn(x, y, z, vx, vy, vz, life, size, c[0] * k, c[1] * k, c[2] * k, gravity, 0.7, sway);

  const spray = (x: number, y: number, z: number, n: number, speed: number, size: number, c: Rgb, life = 0.7): void => {
    const count = high ? n : Math.ceil(n / 2);
    for (let i = 0; i < count; i++) {
      const a = rng() * TAU;
      const v = speed * (0.35 + 0.65 * rng());
      const up = rng();
      mote(
        x,
        y,
        z,
        Math.sin(a) * v * (1 - 0.5 * up),
        v * up,
        Math.cos(a) * v * (1 - 0.5 * up),
        life * (0.6 + 0.6 * rng()),
        size * (0.6 + 0.8 * rng()),
        c,
        1,
        -1.2
      );
    }
  };

  const shadow = (x: number, z: number, r: number, a: number): void =>
    floor.add(FLOOR.shadow, x, heightAt(x, z) + 0.02, z, r, a, 0, 0, 0, 0, 0);

  const glow = (x: number, z: number, r: number, c: Rgb, a: number): void =>
    floor.add(FLOOR.light, x, heightAt(x, z) + 0.045, z, r, a, 0, 0, c[0], c[1], c[2]);

  // ---------------------------------------------------------------- the letters of the page

  const live = (l: Letter): boolean => l.phase === 'write' || l.phase === 'fly' || l.phase === 'orbit';

  /** The n-th letter that still belongs to the page, oldest first. */
  const letterAt = (n: number): Letter | null => {
    let after = 0;
    for (let k = 0; ; k++) {
      let best: Letter | null = null;
      for (const l of page) if (live(l) && l.order > after && (!best || l.order < best.order)) best = l;
      if (!best || k === n) return best;
      after = best.order;
    }
  };

  const freeLetter = (): Letter => {
    let best = page[0]!;
    for (const l of page) {
      if (l.phase === 'off') return l;
      if (l.order < best.order) best = l;
    }
    return best;
  };

  const place = (l: Letter, word: Element, phase: LetterPhase, x: number, y: number, z: number): void => {
    l.word = word;
    l.phase = phase;
    l.t = 0;
    l.pace = 1;
    l.x = l.px = x;
    l.y = l.py = y;
    l.z = l.pz = z;
    l.size = phase === 'orbit' ? ORBIT_SIZE : 1;
    l.order = nextOrder++;
  };

  const leave = (l: Letter, phase: LetterPhase): void => {
    l.phase = phase;
    l.t = 0;
    l.x = l.px;
    l.y = l.py;
    l.z = l.pz;
  };

  const hearWord = (game: Game, word: Element, source: WordSource): void => {
    const hero = game.activeHero();
    let x = hero.x;
    let z = hero.z;
    for (let i = game.events.length - 1; i >= 0; i--) {
      const ev = game.events[i]!;
      if (ev.type !== 'word') continue;
      x = ev.x ?? x;
      z = ev.z ?? z;
      break;
    }
    const l = freeLetter();
    const up = source === 'lectern' ? 2.3 : source === 'reaction' ? 2.7 : 2.4;
    place(l, word, 'write', x, heightAt(x, z) + up, z);
    // The third word is read almost at once.
    l.pace = getArchiveRule(game)!.page.words.length >= RULE_TUNING.page.words ? 1.9 : 1;
  };

  const hearSpell = (game: Game, word: Element, strength: number, blank: boolean): void => {
    const hero = game.activeHero();
    castT = 0;
    castWord = word;
    castStrength = strength;
    castX = hero.x;
    castZ = hero.z;
    for (let n = 0; n < RULE_TUNING.page.words; n++) {
      const l = letterAt(0);
      if (l) leave(l, 'cast');
    }
    if (!blank) return;
    blankT = 0;
    sfx(game, 'crystalChime', hero.x, hero.z, 0.9, 1);
    sfx(game, 'abilityReady', hero.x, hero.z, 0.7, 1.12);
  };

  const listen = (rule: ArchiveRuleLike, dt: number): void => {
    hearT -= dt;
    if (rule === known && hearT > 0) return;
    // A reset of the rule forgets its listeners without a word.
    for (const off of unhear) off();
    unhear = [rule.onWord(hearWord), rule.onSpell(hearSpell)];
    if (rule !== known) reset();
    known = rule;
    hearT = 0.5;
  };

  const reconcile = (rule: ArchiveRuleLike, hero: HeroState): void => {
    const { words } = rule.page;
    let have = 0;
    for (const l of page) if (live(l)) have++;
    while (have > words.length) {
      const l = letterAt(have - 1)!;
      leave(l, words.length === 0 && have > 1 ? 'fade' : 'drip');
      if (l.phase === 'drip') spray(l.px, l.py, l.pz, 6, 1.2, 0.1, DRIP, 0.5);
      have--;
    }
    for (let i = 0; i < words.length; i++) {
      const l = i < have ? letterAt(i) : null;
      if (l?.word === words[i]) continue;
      if (l) l.word = words[i]!;
      else place(freeLetter(), words[i]!, 'orbit', hero.x, heightAt(hero.x, hero.z) + 1.2, hero.z);
    }
  };

  const syncPage = (rule: ArchiveRuleLike, hero: HeroState, dt: number): void => {
    reconcile(rule, hero);
    const reading = rule.page.readT > 0 ? clamp(rule.page.readT / RULE_TUNING.page.readDelay, 0, 1) : 0;
    gather += (reading - gather) * Math.min(1, dt * 14);
    spin += dt * (1.5 + 13 * gather * gather);
    const hy = heightAt(hero.x, hero.z) + hero.y;
    const r = ORBIT_RADIUS * (1 - 0.6 * gather);
    let slot = 0;
    for (let n = 0; n < page.length; n++) {
      const l = letterAt(n);
      if (!l) break;
      l.t += dt * l.pace;
      const a = spin + (slot++ * TAU) / 3;
      const ox = hero.x + Math.sin(a) * r;
      const oy = hy + 1.15 + 0.08 * Math.sin(time * 2.6 + slot) + 1.5 * gather;
      const oz = hero.z + Math.cos(a) * r;
      if (l.phase === 'write') {
        const drawn = smoothstep(0, WRITE_TIME, l.t);
        l.size = 0.95 * (0.85 + 0.15 * easeOutBack(l.t / WRITE_TIME));
        letters.add(l.word, l.x, l.y, l.z, l.size, drawn, 1, 0, 0.8, 0, 0, 0, 1.15);
        glow(l.x, l.z, 1.8, INK_LIGHT[l.word], 0.35 * drawn);
        if (l.t >= WRITE_TIME + HOLD_TIME) {
          leave(l, 'fly');
          spray(l.px, l.py, l.pz, 8, 1.6, 0.12, INK_LIGHT[l.word]);
        }
      } else if (l.phase === 'fly') {
        const u = clamp(l.t / FLY_TIME, 0, 1);
        const e = u * u * (3 - 2 * u);
        l.px = l.x + (ox - l.x) * e;
        l.py = l.y + (oy - l.y) * e + 0.9 * Math.sin(u * Math.PI);
        l.pz = l.z + (oz - l.z) * e;
        l.size = 0.95 + (ORBIT_SIZE - 0.95) * e;
        letters.add(l.word, l.px, l.py, l.pz, l.size, 1, 1, 0.5 * Math.sin(u * Math.PI), 0.5);
        mote(l.px, l.py, l.pz, 0, 0.1, 0, 0.45, 0.2, INK_LIGHT[l.word], 0.9);
        if (u >= 1) {
          l.phase = 'orbit';
          l.t = 0;
        }
      } else {
        l.px = ox;
        l.py = oy;
        l.pz = oz;
        const pop = 1 + 0.5 * Math.max(0, 1 - l.t * 4);
        letters.add(
          l.word,
          ox,
          oy,
          oz,
          ORBIT_SIZE * pop * (1 + 0.5 * gather),
          1,
          1,
          0,
          0.12,
          0,
          0,
          0,
          1 + 0.4 * gather
        );
        glow(ox, oz, 0.6, INK_LIGHT[l.word], 0.3);
        if (gather > 0.2 && rng() < dt * 40) mote(ox, oy, oz, 0, 0.4, 0, 0.35, 0.16, INK_LIGHT[l.word]);
      }
    }
    for (const l of page) {
      if (l.phase !== 'cast' && l.phase !== 'drip' && l.phase !== 'fade') continue;
      l.t += dt;
      const u = l.t / (l.phase === 'cast' ? 0.22 : l.phase === 'drip' ? 0.75 : 0.4);
      if (u >= 1) {
        l.phase = 'off';
        continue;
      }
      if (l.phase === 'cast') {
        const e = u * u;
        l.px = l.x + (hero.x - l.x) * e;
        l.pz = l.z + (hero.z - l.z) * e;
        letters.add(l.word, l.px, l.y + 0.3 * e, l.pz, ORBIT_SIZE * (1.5 + e), 1, 1 - e, 0, 0.5, 0, 0, 0, 1.6);
      } else if (l.phase === 'drip') {
        const fall = u * u * 0.55;
        letters.add(
          l.word,
          l.x,
          l.y - fall,
          l.z,
          ORBIT_SIZE * 1.25,
          1,
          1 - smoothstep(0.55, 1, u),
          0,
          0.4,
          0,
          0,
          0.15 + u * 1.5,
          0.7
        );
      } else letters.add(l.word, l.x, l.y + u * 0.4, l.z, ORBIT_SIZE, 1, 1 - u, 0, 0.3);
    }
    if (gather > 0.02) {
      floor.add(
        FLOOR.book,
        hero.x,
        hy + 0.05,
        hero.z + 0.1,
        1.9,
        0.8 * gather,
        0.15 + 0.35 * gather,
        0,
        ...GOLD,
        0,
        1.45
      );
    }
  };

  /** The open book under the hero, the big initial of the spell, and the white page of a Blank Page. */
  const syncCast = (dt: number): void => {
    if (castT >= 0) {
      castT += dt;
      const u = castT / 0.95;
      if (u >= 1) castT = -1;
      else {
        const open = 0.5 + 0.5 * easeOutBack(castT / 0.2);
        const fade = 1 - smoothstep(0.5, 1, u);
        const c = INK_LIGHT[castWord];
        const y = heightAt(castX, castZ);
        const size = 2.3 * (0.86 + 0.14 * castStrength);
        floor.add(
          FLOOR.book,
          castX,
          y + 0.055,
          castZ + 0.1,
          size,
          fade,
          open,
          0,
          c[0],
          c[1],
          c[2],
          1 - smoothstep(0, 0.3, u),
          size * 0.76
        );
        glow(castX, castZ, 4.2, c, 0.55 * fade);
        const pop = easeOutBack(castT / 0.24);
        letters.add(
          castWord,
          castX,
          y + 2.5 + 0.9 * u,
          castZ,
          0.98 * pop * castStrength ** 0.5,
          1,
          fade,
          0,
          1.2,
          smoothstep(0.55, 1, u) * 0.6,
          0,
          0,
          1.35
        );
        if (castT < 0.1) spray(castX, y + 0.5, castZ, 8, 4, 0.16, c, 0.8);
      }
    }
    if (blankT < 0) return;
    const before = blankT;
    blankT += dt;
    const u = blankT / 0.9;
    if (u >= 1) {
      blankT = -1;
      return;
    }
    const y = heightAt(castX, castZ);
    const grow = easeOutBack(blankT / 0.22);
    floor.add(
      FLOOR.flash,
      castX,
      y + 0.06,
      castZ,
      3.4 * grow,
      0.95 * (1 - smoothstep(0.25, 0.85, u)),
      0,
      0,
      1,
      1,
      1,
      0,
      2.6 * grow
    );
    if (before === 0) spray(castX, y + 0.6, castZ, 26, 4.4, 0.17, WHITE, 1.1);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * TAU + time * 2.4;
      const up = 0.5 + 3.4 * u + 0.25 * k;
      sheets.add(
        castX + Math.sin(a) * 1.7,
        y + up,
        castZ + Math.cos(a) * 1.7,
        0.62,
        a,
        -0.5,
        0.2,
        0,
        0.9,
        k * 0.17,
        1 - smoothstep(0.6, 1, u),
        0,
        WHITE,
        1.15
      );
    }
  };

  // ---------------------------------------------------------------- spells

  const meet = (s: SpellView): SpellFx => {
    for (const f of fxs) if (f.id === s.id && !f.gone) return f;
    const f: SpellFx = spare.pop() ?? {
      id: 0,
      word: 'fire',
      kind: 'page',
      x: 0,
      z: 0,
      fromX: 0,
      fromZ: 0,
      t: 0,
      dur: 0,
      life: 0,
      strength: 1,
      show: false,
      crest: 0,
      gone: false,
    };
    f.id = s.id;
    f.word = s.word;
    f.kind = s.kind;
    f.fromX = s.fromX;
    f.fromZ = s.fromZ;
    f.t = 0;
    f.dur = s.dur;
    f.life = Math.max(s.dur, 0.1) + SPELL_LIFE[s.kind];
    f.strength = s.strength;
    f.show = s.show;
    f.crest = 0;
    f.gone = false;
    fxs.push(f);
    return f;
  };

  const syncSpells = (game: Game, rule: ArchiveRuleLike, dt: number): void => {
    for (let i = 0; i < rule.spells.length; i++) {
      const s = rule.spells[i]!;
      const f = meet(s);
      f.x = s.x;
      f.z = s.z;
      f.crest = s.radius;
    }
    wave.hide();
    for (let i = fxs.length - 1; i >= 0; i--) {
      const f = fxs[i]!;
      const before = f.t;
      f.t += dt;
      if (f.t >= f.life) {
        spare.push(f);
        fxs.splice(i, 1);
        continue;
      }
      if (f.kind === 'page') emberfall(f, before, dt);
      else if (f.kind === 'wave') undertow(f, dt);
      else if (f.kind === 'pull') pageStorm(f, dt);
      else if (f.kind === 'beam') illumination(f, before, dt);
      else deepRoot(game, f, dt);
    }
  };

  const FIRE = INK_LIGHT.fire;

  const emberfall = (f: SpellFx, before: number, dt: number): void => {
    const gy = heightAt(f.x, f.z);
    const fall = clamp(1 - (f.dur - f.t) / RULE_TUNING.spell.emberfall.fall, 0, 1);
    const seed = hash01(f.id, 3);
    const big = 1.25 * f.strength ** 0.6;
    const spinA = seed * TAU + f.t * 7;
    if (f.t < f.dur) {
      if (fall > 0) {
        const y = gy + 0.3 + 7.5 * (1 - fall * fall);
        const sway = Math.sin(f.t * 9 + seed * 9) * 0.5 * (1 - fall);
        sheets.add(
          f.x + sway,
          y,
          f.z,
          big,
          spinA,
          -0.7 + sway,
          0.5 * Math.sin(f.t * 11),
          0,
          1.3,
          seed,
          1,
          0.12 + 0.42 * fall,
          FIRE,
          0.55
        );
        glow(f.x, f.z, 0.8 + 1.4 * fall, FIRE, 0.5 * fall);
        if (rng() < dt * 70) {
          mote(f.x + sway, y + 0.3, f.z, (rng() - 0.5) * 1.2, 0.6 + rng(), (rng() - 0.5) * 1.2, 0.55, 0.24, SPARK);
        }
      }
    } else {
      const u = clamp((f.t - f.dur) / 1.1, 0, 1);
      if (before < f.dur) {
        spray(f.x, gy + 0.3, f.z, 12, 4.5, 0.2, SPARK, 0.8);
        puffs.spawn(f.x, gy + 0.6, f.z, 0, 1.1, 0, 0.9, 0.5, 1.9, 0.06, 0.035, 0.03, 0.35, 0.8, 0.5, 0.6);
      }
      sheets.add(f.x, gy + 0.07, f.z, big * 1.1, spinA * 0.3, LOW, 0, 0, 0.25, seed, 1, 0.5 + 0.55 * u, FIRE, 0.4);
      glow(f.x, f.z, 2.4, FIRE, 0.75 * (1 - u) * (0.85 + 0.15 * Math.sin(time * 23)));
      for (let k = 0; k < 3; k++) {
        const a = seed * TAU + k * 2.1;
        glows.add(
          GLOW.flame,
          f.x + Math.sin(a) * 0.4,
          gy + 0.45,
          f.z + Math.cos(a) * 0.4,
          0.7 * (1 - u),
          0.85 * (1 - u),
          seed + k * 0.3,
          1,
          0.36,
          0.04
        );
      }
    }
    // Small pages tumble down with every big one.
    const n = Math.round((high ? 5 : 2) * f.strength);
    for (let k = 0; k < n; k++) {
      const h = hash01(f.id * 13 + k, 5);
      const g = hash01(f.id * 7 + k, 11);
      const u = (f.t - h * 0.35) / (0.75 + 0.45 * g);
      if (u <= 0 || u >= 1) continue;
      const a = g * TAU;
      const r = 0.7 + 1.9 * h;
      const x = f.x + Math.sin(a) * r + 0.45 * Math.sin(f.t * 5 + k);
      const z = f.z + Math.cos(a) * r;
      const y = gy + 6.5 * (1 - u) + 0.1;
      sheets.add(
        x,
        y,
        z,
        0.5 + 0.2 * g,
        a + f.t * 6,
        f.t * (4 + 3 * h),
        f.t * 3,
        0,
        1.6,
        g,
        1,
        0.1 + 0.85 * u,
        FIRE,
        0.5
      );
      if (high && rng() < dt * 12) mote(x, y, z, 0, 0.7, 0, 0.5, 0.15, SPARK);
    }
  };

  const undertow = (f: SpellFx, dt: number): void => {
    const speed = RULE_TUNING.spell.undertow.speed;
    const total = f.dur * speed;
    const crest = f.t < f.dur ? f.crest : total + (f.t - f.dur) * speed * 0.3;
    const height = (f.show ? 1.1 : 2.3) * (0.82 + 0.18 * f.strength);
    // Low while it is still among the fighters, so that it hides neither the hero nor a warning.
    const up = (0.12 + 0.88 * smoothstep(2.5, 6.5, crest)) * (1 - 0.55 * smoothstep(total * 0.7, total, crest));
    const fade = 1 - smoothstep(f.dur, f.life, f.t);
    const y = heightAt(f.fromX, f.fromZ);
    wave.circle(f.fromX, f.fromZ, crest + 0.5, height * up * (0.4 + 0.6 * fade), fade);
    floor.add(FLOOR.ring, f.fromX, y + 0.05, f.fromZ, Math.max(1, crest), 0.65 * fade, 0.92, 0, ...FOAM);
    if (crest > 3) floor.add(FLOOR.ring, f.fromX, y + 0.05, f.fromZ, crest, 0.4 * fade, 0.68, 0, 0.2, 0.62, 0.95);
    const n = high ? 5 : 2;
    for (let k = 0; k < n && dt > 0; k++) {
      const a = rng() * TAU;
      const r = crest + 0.8;
      const x = f.fromX + Math.sin(a) * r;
      const z = f.fromZ + Math.cos(a) * r;
      if (!inHall(x, z)) continue;
      mote(x, y + height * up * 0.95, z, Math.sin(a) * 5, 1.5 + 2 * rng(), Math.cos(a) * 5, 0.5, 0.2, FOAM, 1, -7, 0);
    }
  };

  const pageStorm = (f: SpellFx, dt: number): void => {
    const gy = heightAt(f.x, f.z);
    const R = f.show ? 2.4 : 8;
    const n = Math.round((high ? 120 : 52) * (f.show ? 0.4 : 0.75 + 0.25 * f.strength));
    const inward = smoothstep(0, 0.75, f.t);
    const lift = smoothstep(f.life - 0.75, f.life, f.t);
    const c = INK_LIGHT.wind;
    floor.add(FLOOR.swirl, f.x, gy + 0.05, f.z, R * (1.05 - 0.4 * inward), 1 - lift, 0, 0, c[0], c[1], c[2]);
    glow(f.x, f.z, R * 0.5, c, 0.35 * (1 - lift));
    const tall = f.show ? 2.4 : 6.2;
    for (let k = 0; k < n; k++) {
      const h = hash01(k, f.id);
      const g = hash01(k + 91, f.id);
      const y = tall * (0.04 + 0.96 * h) * (0.3 + 0.7 * inward) + lift * (3 + 4 * g);
      const funnel = 0.65 + 0.38 * y;
      const r = (R * (0.35 + 0.65 * g) * (1 - inward) + funnel * inward) * (1 + 0.5 * lift);
      const a = g * TAU + f.t * (10.5 - 1.1 * y) + 2.4 * inward;
      const on = smoothstep(0, 0.15, f.t - h * 0.2) * (1 - smoothstep(0.55, 1, lift));
      sheets.add(
        f.x + Math.sin(a) * r,
        gy + 0.15 + y,
        f.z + Math.cos(a) * r,
        0.5 + 0.4 * g,
        a + 1.57,
        0.5 * Math.sin(f.t * 9 + k),
        0.6 * Math.sin(k * 1.7 + f.t * 5),
        0,
        1.1,
        h,
        on,
        0,
        c,
        0.12 + 0.3 * h * h
      );
    }
    if (rng() < dt * 40) {
      const a = rng() * TAU;
      mote(
        f.x + Math.sin(a) * 2,
        gy + rng() * 4,
        f.z + Math.cos(a) * 2,
        Math.cos(a) * 6,
        1,
        -Math.sin(a) * 6,
        0.4,
        0.18,
        c
      );
    }
  };

  const illumination = (f: SpellFx, before: number, dt: number): void => {
    const gy = heightAt(f.x, f.z);
    const on = smoothstep(0, 0.09, f.t);
    const fade = 1 - smoothstep(f.life * 0.55, f.life, f.t);
    const a = on * fade;
    const wide = 0.62 * f.strength ** 0.5;
    const flash = 1 + 1.4 * (1 - smoothstep(0, 0.22, f.t));
    shafts.add(f.x, gy, f.z, wide * 1.7, 13, 0.2 * a, 0.3, 1.0, 0.6, 0.16, 1.1);
    shafts.add(f.x, gy, f.z, wide * 0.7, 13, 0.26 * a * flash, 0.7, 1.0, 0.8, 0.42, 1.1);
    glow(f.x, f.z, 2.3 * wide + 0.8, GOLD, 0.9 * a);
    floor.add(FLOOR.ring, f.x, gy + 0.06, f.z, 2.6 * wide + 0.6, a * 0.9, smoothstep(0, 0.6, f.t), 0, ...GOLD);
    const drop = 1 - easeOutBack(f.t / 0.26);
    letters.add(
      'light',
      f.x,
      gy + 2.3 + 2.5 * drop + 0.25 * f.t,
      f.z,
      0.86 * f.strength ** 0.5,
      smoothstep(0, 0.2, f.t),
      fade,
      0.18 * Math.sin(f.t * 3),
      1.4,
      0,
      0,
      0,
      1.4
    );
    if (before === 0) spray(f.x, gy + 0.6, f.z, 10, 3.6, 0.17, GOLD, 0.9);
    if (rng() < dt * 26) mote(f.x + (rng() - 0.5), gy + rng() * 3, f.z + (rng() - 0.5), 0, 1.5, 0, 0.7, 0.13, GOLD);
  };

  const deepRoot = (game: Game, f: SpellFx, dt: number): void => {
    const gy = heightAt(f.x, f.z);
    const R = f.show ? 2.4 : RULE_TUNING.spell.deepRoot.radius;
    const grow = 1 - (1 - clamp(f.t / 0.42, 0, 1)) ** 3;
    const fade = 1 - smoothstep(f.dur - 0.1, f.life, f.t);
    const c = INK_LIGHT.earth;
    const seed = hash01(f.id, 21);
    floor.add(FLOOR.vines, f.x, gy + 0.045, f.z, R, 1, grow, seed, c[0], c[1], c[2], fade);
    if (f.t < 0.5) glow(f.x, f.z, R * grow, c, 0.4 * (1 - f.t * 2));
    const n = Math.round((f.show ? 5 : high ? 13 : 8) * (0.75 + 0.25 * f.strength));
    for (let k = 0; k < n; k++) {
      const h = hash01(k + 5, f.id);
      const a = (k * 2.4 + seed * TAU) % TAU;
      const r = R * (0.2 + 0.72 * h);
      const g = easeOutBack((f.t - 0.1 - (r / R) * 0.32) / 0.3);
      if (g <= 0.02) continue;
      const x = f.x + Math.sin(a) * r;
      const z = f.z + Math.cos(a) * r;
      if (!inHall(x, z)) continue;
      const tall = 0.7 + 0.6 * h;
      const wither = 1 - fade;
      stems.add(x, gy, z, a, tall, g, wither * 0.95, c[0], c[1], c[2], 0, 0.8);
      const bob = 0.06 * Math.sin(time * 3 + k);
      letters.add(
        LETTERS[k % 5]!,
        x + 0.1,
        gy + tall * g + 0.32 + bob,
        z,
        0.24 * clamp(g, 0, 1.1),
        smoothstep(0.2, 0.55, f.t - (r / R) * 0.3),
        fade,
        0.3 * Math.sin(k),
        0.2,
        wither * 0.7
      );
    }
    if (f.show) return;
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i]!;
      if (e.isBoss || e.state !== 'stunned' || Math.hypot(e.x - f.x, e.z - f.z) > R + e.radius) continue;
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * TAU + e.id;
        const r = e.radius * 0.95;
        const g = easeOutBack((f.t - 0.22 - k * 0.03) / 0.28);
        // They lean in and close over whoever they hold.
        stems.add(
          e.x + Math.sin(a) * r,
          gy,
          e.z + Math.cos(a) * r,
          a + 1.6,
          1.15 + 0.3 * hash01(k, e.id),
          g,
          (1 - fade) * 0.95,
          c[0],
          c[1],
          c[2],
          -0.35,
          1.35
        );
      }
      if (rng() < dt * 6) mote(e.x, gy + 0.4, e.z, 0, 0.9, 0, 0.8, 0.13, c);
    }
  };

  const inHall = (x: number, z: number): boolean => {
    const h = floor.hall;
    if (h.z <= 0) return true;
    const dx = Math.abs(x - h.x);
    const dz = Math.abs(z - h.y);
    const d = h.w > 0.5 ? Math.max(dx, dz, (dx + dz) * Math.SQRT1_2) : Math.hypot(dx, dz);
    return d < h.z - 0.3;
  };

  // ---------------------------------------------------------------- lecterns, plates, door

  const syncLecterns = (rule: ArchiveRuleLike, hero: HeroState, dt: number): void => {
    for (let i = 0; i < rule.lecterns.length; i++) {
      const l = rule.lecterns[i]!;
      if (Math.hypot(l.x - hero.x, l.z - hero.z) > 34) continue;
      const gy = heightAt(l.x, l.z);
      const ready = l.rest <= 0;
      const want = ready ? 1 : 0;
      const was = lecternT[i]!;
      lecternT[i] = was + (want - was) * Math.min(1, dt * 5);
      const lit = lecternT[i]!;
      if (ready && was < 0.05 && dt > 0) spray(l.x, gy + 1.5, l.z, 10, 1.6, 0.12, GOLD);
      const yaw = 0.18 * Math.sin(i * 2.4);
      shadow(l.x, l.z, 1.05, 0.5);
      stands.add(l.x, gy, l.z, 1, yaw, 0, 0, 0, GOLD[0], GOLD[1], GOLD[2], 1, 1, 1, 1);
      const pulse = 0.9 + 0.1 * Math.sin(time * 2.2 + i);
      const burns = l.word ? smoothstep(0.2, 0.55, l.rest) : 0;
      const c = l.word && burns > 0.01 ? INK_LIGHT[l.word] : GOLD;
      const shine = Math.max(lit * 0.62 * pulse, burns * 0.35);
      const y = gy + LECTERN_TOP + 0.1;
      const z = l.z + 0.1;
      sheets.add(l.x, y, z, 0.6, yaw, LECTERN_TIP, 0, -0.14, -0.5, 0.13 + i * 0.07, 1, 0, c, shine, true);
      sheets.add(l.x, y, z, 0.6, yaw, LECTERN_TIP, 0, Math.PI + 0.14, 0.5, 0.57 + i * 0.05, 1, 0, c, shine, true);
      if (!ready) {
        const u = smoothstep(0.1, 0.72, (time * 0.3 + i * 0.37) % 1);
        sheets.add(
          l.x,
          y + 0.01,
          z + 0.01,
          0.58,
          yaw,
          LECTERN_TIP,
          0,
          -0.2 - u * (Math.PI - 0.4),
          1.4 * Math.sin(u * Math.PI),
          0.31,
          1,
          0,
          c,
          shine * 0.6,
          true
        );
      }
      if (burns > 0.01 && l.word) {
        const drawn = smoothstep(1, 0.97, l.rest);
        letters.addOn(
          l.word,
          l.x,
          y + 0.2,
          z + 0.14,
          0.42,
          Math.max(0.2, drawn),
          1,
          yaw,
          LECTERN_TIP,
          (1 - burns) * 0.95,
          1.1
        );
        glow(l.x, l.z, 1.7, c, 0.4 * burns);
        if (rng() < dt * 5) mote(l.x + (rng() - 0.5) * 0.5, y + 0.2, z, 0, 0.7, 0, 0.9, 0.12, c);
      }
      if (lit > 0.03) {
        glow(l.x, l.z + 0.2, 1.9, GOLD, 0.42 * lit * pulse);
        shafts.add(l.x, y, z, 0.55, 2.1, 0.09 * lit * pulse, i * 0.3, 1, 0.72, 0.28, 1.5);
        if (rng() < dt * 2.4 * lit) mote(l.x + (rng() - 0.5) * 0.8, y + 0.1, z, 0, 0.5, 0, 1.4, 0.11, GOLD);
      }
    }
  };

  const syncStart = (rule: ArchiveRuleLike, hero: HeroState, dt: number): void => {
    const near = Math.hypot(ARCHIVE_DOOR.x - hero.x, ARCHIVE_DOOR.z - hero.z) < 40;
    frame.visible = near;
    if (!near) return;
    const { door, plates } = rule;
    const want = door.state === 'open' ? 1 : 0;
    doorSwing += (want - doorSwing) * Math.min(1, dt * 2.6);
    const gy = heightAt(ARCHIVE_DOOR.x, ARCHIVE_DOOR.z);
    const yaw = Math.PI / 2 - ARCHIVE_DOOR.dir;
    const px = Math.cos(yaw);
    const pz = -Math.sin(yaw);
    const half = ARCHIVE_DOOR.w / 2;
    const reading = door.state === 'reading' ? smoothstep(0, 0.4, door.t) : 0;
    let lit = 0;
    for (const p of plates) if (p.lit) lit++;
    const shine = 0.12 + 0.16 * lit + 0.5 * reading + 0.25 * doorSwing;
    const swing = doorSwing * 1.72;
    for (const side of [-1, 1]) {
      const turn = side < 0 ? yaw - swing : yaw + Math.PI + swing;
      const x = ARCHIVE_DOOR.x + side * px * half;
      const z = ARCHIVE_DOOR.z + side * pz * half;
      leaves.add(x, gy, z, 1, turn, 0, 0, 0, GOLD[0] * shine, GOLD[1] * shine, GOLD[2] * shine);
    }
    for (let i = 0; i < plates.length; i++) {
      const p = plates[i]!;
      const y = heightAt(p.x, p.z);
      const c = p.lit ? INK_LIGHT[p.lit] : GOLD;
      floor.add(
        FLOOR.plate,
        p.x,
        y + 0.03,
        p.z,
        RULE_TUNING.start.plateRadius,
        1,
        p.lit ? 0 : p.stand,
        0,
        c[0],
        c[1],
        c[2],
        p.lit ? 1 : 0
      );
      if (p.lit) {
        letters.addOn(p.lit, p.x, y + 0.07, p.z, 0.42, 1, 1, 0, LOW, 0, 1.1);
        if (rng() < dt * 4) mote(p.x + (rng() - 0.5), y + 0.1, p.z + (rng() - 0.5), 0, 0.8, 0, 1, 0.12, c);
      }
      const k = (1 - i) * SOCKET_GAP;
      const x = ARCHIVE_DOOR.x + px * k - Math.cos(ARCHIVE_DOOR.dir) * 0.3;
      const z = ARCHIVE_DOOR.z + pz * k - Math.sin(ARCHIVE_DOOR.dir) * 0.3;
      const word = p.lit ?? LETTERS[(i * 2) % 5]!;
      const up = 0.6 * reading;
      letters.add(
        word,
        x,
        gy + SOCKET_Y + 0.2 + up,
        z,
        0.3 * (1 + 0.6 * reading),
        1,
        1 - doorSwing * 0.35,
        0,
        0.3,
        0,
        0,
        0,
        p.lit ? 1.15 + 0.5 * reading : 0.1
      );
    }
  };

  // ---------------------------------------------------------------- water and ink

  const wade = (id: number, x: number, z: number, r: number, moving: number, level: number, dt: number): void => {
    const y = heightAt(x, z) + 0.12 + 0.12 * level;
    const phase = (time * (0.45 + 0.35 * moving) + hash01(id, 7)) % 1;
    floor.add(FLOOR.ripple, x, y, z, r * (1.5 + 0.8 * moving), level * (0.28 + 0.2 * moving), phase, 0, ...FOAM);
    if (moving > 0.2 && rng() < dt * 16 * moving * level) {
      const a = rng() * TAU;
      mote(
        x + Math.sin(a) * r * 0.7,
        y,
        z + Math.cos(a) * r * 0.7,
        Math.sin(a) * 1.4,
        1.8 + rng(),
        Math.cos(a) * 1.4,
        0.45,
        0.13,
        FOAM,
        0.9,
        -7,
        0
      );
    }
  };

  const syncTide = (game: Game, rule: ArchiveRuleLike, hero: HeroState, dt: number): void => {
    const { level } = rule.tide;
    if (level > 0.08) {
      wade(1, hero.x, hero.z, 0.75, clamp(Math.hypot(hero.vx, hero.vz) / 6, 0, 1), level, dt);
      for (const a of game.assists) wade(a.id, a.x, a.z, 0.65, 0.4, level, dt);
      for (const e of game.enemies) {
        if (e.state === 'dead' || e.y > 0.6) continue;
        wade(e.id, e.x, e.z, e.radius * 1.1, clamp(Math.hypot(e.vx, e.vz) / 4, 0, 1), level, dt);
      }
    }
    if (level <= 0.02 && rule.tide.state === 'idle') return;
    for (const e of game.enemies) {
      if (e.mark !== 'water' || e.state === 'dead') continue;
      const gy = heightAt(e.x, e.z) + e.y;
      for (let k = 0; k < 3; k++) {
        const u = (time * 1.3 + k / 3 + hash01(e.id, k)) % 1;
        const a = hash01(e.id + k, Math.floor(time * 1.3 + k / 3)) * TAU;
        glows.add(
          GLOW.dot,
          e.x + Math.sin(a) * e.radius * 0.9,
          gy + e.radius * 1.9 * (1 - u * u),
          e.z + Math.cos(a) * e.radius * 0.9,
          0.34,
          0.9 * (1 - u),
          0,
          0.3,
          0.7,
          1
        );
      }
    }
  };

  const syncInk = (rule: ArchiveRuleLike): void => {
    for (let i = 0; i < rule.ink.length; i++) {
      const k = rule.ink[i]!;
      const size = easeOutBack(k.t / 0.22) * Math.sqrt(smoothstep(0, 0.9, k.dur - k.t));
      floor.add(
        FLOOR.ink,
        k.x,
        heightAt(k.x, k.z) + 0.024 + (k.id % 8) * 0.0015,
        k.z,
        k.radius * 1.08,
        1,
        size,
        hash01(k.id, 13),
        0.008,
        0.014,
        0.05
      );
    }
  };

  // ---------------------------------------------------------------- the wild familiars

  const spline = (a: number, b: number, c: number, d: number, u: number): number =>
    0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u);

  let curveAt = 0;

  const quill = (e: EnemyState): void => {
    const s = quillSignature(e);
    if (!s || curveAt >= curves.length) return;
    const stroke = curves[curveAt++]!;
    const { x, z } = s;
    const reach = Math.max(0.1, Math.hypot(x[0]! - e.x, z[0]! - e.z));
    const sx = e.x + ((x[0]! - e.x) / reach) * e.radius;
    const sz = e.z + ((z[0]! - e.z) / reach) * e.radius;
    stroke.begin();
    let tipX = sx;
    let tipZ = sz;
    const T = TUNING.enemies.quillcoil.splashTelegraph;
    const drawn = clamp(s.t / (T * 0.8), 0, 1);
    const steps = 5;
    for (let k = 0; k < 3; k++) {
      const ax = k === 0 ? sx : k === 1 ? sx : x[k - 2]!;
      const az = k === 0 ? sz : k === 1 ? sz : z[k - 2]!;
      const bx = k === 0 ? sx : x[k - 1]!;
      const bz = k === 0 ? sz : z[k - 1]!;
      const dx = x[Math.min(2, k + 1)]!;
      const dz = z[Math.min(2, k + 1)]!;
      for (let i = 0; i < steps; i++) {
        const u = i / steps;
        stroke.point(spline(ax, bx, x[k]!, dx, u), spline(az, bz, z[k]!, dz, u));
      }
      const own = drawn * 3 - k;
      if (own > 0) {
        const u = Math.min(1, own);
        tipX = spline(ax, bx, x[k]!, dx, u);
        tipZ = spline(az, bz, z[k]!, dz, u);
      }
    }
    stroke.point(x[2]!, z[2]!);
    const gy = heightAt(tipX, tipZ);
    stroke.end(
      gy + 0.066,
      0.17,
      stroke.length() * drawn,
      clamp((3 - s.landed) * 0.8, 0, 1),
      e.id,
      0.32,
      0.62,
      1.0,
      false
    );
    if (drawn < 1) {
      quills.add(
        tipX,
        gy + 0.08,
        tipZ,
        1.15,
        0.5 + 0.35 * Math.sin(s.t * 16),
        0.25,
        -0.55 + 0.15 * Math.sin(s.t * 21),
        0,
        0.3,
        0.55,
        1
      );
      mote(tipX, gy + 0.15, tipZ, 0, 0.5, 0, 0.35, 0.12, QUILL_BLUE);
    }
  };

  const board = (e: EnemyState): void => {
    const b = glyphBoard(e);
    if (!b) return;
    const gy = heightAt(b.x, b.z);
    const down = 0.3 * (1 - smoothstep(0, 0.22, e.attackT));
    for (let i = 0; i < 9; i++) {
      // Where it strikes there is the warning and nothing else; only the safe cells are tiles, dull and let into the floor.
      if (b.lit[i]!) continue;
      const x = b.x + ((i % 3) - 1) * b.cell;
      const z = b.z + (Math.floor(i / 3) - 1) * b.cell;
      slabs.add(x, gy + 0.045 - down, z, b.cell, 0);
    }
  };

  const blade = (e: EnemyState): void => {
    const f = foldBlades(e);
    if (!f) return;
    const gy = heightAt(f.x, f.z);
    for (let i = 0; i < f.dirs.length; i++) {
      const dir = f.dirs[i]!;
      const ux = Math.sin(dir);
      const uz = Math.cos(dir);
      const far = f.active ? 1 : smoothstep(0, 0.5, e.attackT / Math.max(0.1, e.attackDur));
      const half = f.length / 2;
      over.add(
        FLOOR.dots,
        f.x + ux * half,
        gy + 0.068,
        f.z + uz * half,
        0.055,
        0.95,
        far,
        0,
        1.0,
        0.86,
        0.56,
        0,
        half,
        dir
      );
      if (!f.active) continue;
      const x = f.x + ux * f.out;
      const z = f.z + uz * f.out;
      shadow(x, z, 0.75, 0.42);
      blades.add(x, gy + 0.95, z, 1.75, time * 17 * (i ? -1 : 1) + i, 0.12, 0, 0, 0.9, 0.82, 0.6);
      blades.add(
        x - ux * 0.35 * (f.back ? -1 : 1),
        gy + 0.93,
        z - uz * 0.35 * (f.back ? -1 : 1),
        1.5,
        time * 17 * (i ? -1 : 1) - 0.7,
        0.12,
        0,
        0,
        0.5,
        0.8,
        0.9,
        0.35
      );
    }
  };

  const syncWild = (game: Game): void => {
    curveAt = 0;
    for (let i = 0; i < game.enemies.length; i++) {
      const e = game.enemies[i]!;
      if (e.wild === 'quillcoil') quill(e);
      else if (e.wild === 'glyphstone') board(e);
      else if (e.wild === 'foldwing') blade(e);
    }
    for (let i = curveAt; i < curves.length; i++) curves[i]!.hide();
    for (let i = 0; i < game.assists.length; i++) {
      const a = game.assists[i]!;
      const m = archiveAllyMove(a);
      if (!m) continue;
      const u = clamp(m.t / Math.max(0.05, m.time), 0, 1);
      const x = m.fromX + (m.toX - m.fromX) * u;
      const z = m.fromZ + (m.toZ - m.fromZ) * u;
      if (a.wild === 'foldwing') blades.add(x, heightAt(x, z) + 0.9, z, 1.4, time * 18, 0.1, 0, 0, 0.6, 0.95, 0.7);
      else if (a.wild === 'quillcoil') {
        letters.add('water', x, heightAt(x, z) + 0.7 + Math.sin(u * Math.PI), z, 0.3, 1, 1, u * 4, 0.3);
      }
    }
  };

  // ---------------------------------------------------------------- what hides the hero

  const heroAt = new THREE.Vector3();
  const footAt = new THREE.Vector3();
  const topAt = new THREE.Vector3();

  /** Whether the hero stands behind an upright thing on the screen; `wide` is half its width, `peak` that of its tip. */
  const hides = (x: number, y: number, z: number, tall: number, back: number, wide: number, peak: number): boolean => {
    if (!eye) return false;
    const view = eye.matrixWorldInverse;
    footAt.set(x, y, z).applyMatrix4(view);
    topAt.set(x, y + tall, z - back).applyMatrix4(view);
    if (heroAt.z > -0.1 || footAt.z > -0.1 || topAt.z > -0.1) return false;
    const fx = footAt.x / -footAt.z;
    const fy = footAt.y / -footAt.z;
    const dx = topAt.x / -topAt.z - fx;
    const dy = topAt.y / -topAt.z - fy;
    const hx = heroAt.x / -heroAt.z - fx;
    const hy = heroAt.y / -heroAt.z - fy;
    const u = (hx * dx + hy * dy) / Math.max(1e-6, dx * dx + dy * dy);
    if (u < 0 || u > 1) return false;
    const far = -footAt.z + (footAt.z - topAt.z) * u;
    const half = wide + (peak - wide) * smoothstep(0.62, 1, u);
    return -heroAt.z > far && Math.hypot(hx - dx * u, hy - dy * u) * far < half;
  };

  /** The way from one to the other takes `ASIDE_TIME`; what is already aside waits until the hero is well clear. */
  const stepAside = (now: number, hidden: boolean, dt: number): number =>
    clamp(now + (hidden ? dt : -dt) / ASIDE_TIME, 0, 1);
  const seenAt = (aside: number): number => 1 - (1 - ASIDE_SEEN) * smoothstep(0, 1, aside);

  const seenOf = (
    slot: number,
    b: ReaderBoss,
    at: { figure: string; x: number; z: number; t: number },
    y: number,
    tall: number,
    dt: number
  ): number => {
    const now = figureAside[slot]!;
    const [top, half] = FIGURE_BODY[at.figure] ?? [0.8, 0.26];
    const wide = tall * half + (now > 0 ? 0.4 : 0);
    // Everybody sees it stand up before it makes way.
    const hidden =
      b.state !== 'purified' && at.t > 0.4 && hides(at.x, y, at.z, tall * top, tall * top * 0.44, wide, wide * 0.6);
    return seenAt((figureAside[slot] = stepAside(now, hidden, dt)));
  };

  // ---------------------------------------------------------------- the Reader

  const findReader = (b: ReaderBoss): boolean => {
    if (bossRoot && bossRoot.parent === scene && bossState) return true;
    bossRoot = null;
    bossState = null;
    bossBook = null;
    let best = 8;
    for (let i = 0; i < scene.children.length; i++) {
      const c = scene.children[i]!;
      if (c.name !== 'creature:reader') continue;
      const d = Math.hypot(c.position.x - b.x, c.position.z - b.z);
      if (d >= best) continue;
      best = d;
      bossRoot = c;
    }
    bossRoot?.traverse((obj) => {
      bossState ??= (obj.userData as { creatureState?: CreatureRenderState }).creatureState ?? null;
      if ((obj as THREE.Mesh).geometry?.type === 'PlaneGeometry' && obj.parent?.name === 'book') bossBook ??= obj;
    });
    return bossState !== null;
  };

  const bookAt = (b: ReaderBoss): void => {
    if (bossBook) {
      bossBook.updateWorldMatrix(true, false);
      anchor.setFromMatrixPosition(bossBook.matrixWorld);
    } else anchor.set(b.x + Math.sin(b.yaw) * 1.6, heightAt(b.x, b.z) + b.height * 0.45, b.z + Math.cos(b.yaw) * 1.6);
  };

  const portrait = (figure: string): THREE.Texture | null => {
    const have = portraits.get(figure);
    if (have) return have;
    if (typeof document === 'undefined') return null;
    const tex = new THREE.TextureLoader().load(`./ui/${figure}.webp`);
    tex.colorSpace = THREE.SRGBColorSpace;
    portraits.set(figure, tex);
    return tex;
  };

  const syncReading = (b: ReaderBoss, dt: number): void => {
    const { reading } = b;
    const n = reading.words.length;
    // The row hangs on the side the book is on, clear of his hat.
    const aside = clamp((anchor.x - b.x) / 1.2, -1, 1) * WORD_GAP * 0.6;
    for (let i = 0; i < n; i++) {
      const w = reading.words[i]!;
      const r = read[i]!;
      const now = w.struck ? 'struck' : w.spoken ? 'spoken' : 'hangs';
      const fresh = reading.state === 'open' && reading.t <= dt + 1e-3 && r.t > 0.1;
      if (r.state === now && r.word === w.word && !fresh) continue;
      if (now === 'struck')
        spray(
          anchor.x + aside * (n - 1) * 0.5 + (i - (n - 1) / 2) * WORD_GAP,
          anchor.y + 2.9,
          anchor.z,
          10,
          2,
          0.14,
          WORD_LIGHT
        );
      r.word = w.word;
      r.state = now;
      r.t = 0;
    }
    // Once the reading is closed the last word still has to go: struck out, or it would never have ended.
    for (let i = n; i < read.length; i++) {
      if (read[i]!.state !== 'hangs') continue;
      read[i]!.state = b.lost ? 'struck' : 'off';
      read[i]!.t = 0;
    }
    let count = n;
    if (count === 0) for (let i = 0; i < read.length; i++) if (read[i]!.state !== 'off') count = i + 1;
    for (let i = 0; i < count; i++) {
      const r = read[i]!;
      if (r.state === 'off') continue;
      r.t += dt;
      const side = i - (count - 1) / 2;
      const x = anchor.x + aside * (count - 1) * 0.5 + side * WORD_GAP;
      const y = anchor.y + 2.9 - 0.2 * side * side + 0.07 * Math.sin(time * 2 + i * 1.3);
      const z = anchor.z;
      if (r.state === 'hangs') {
        const next = reading.state === 'open' && reading.index === i;
        const since = i > 0 ? wordDue(b.phase, i - 1) : 0;
        const soon = next ? smoothstep(0.55, 1, (reading.t - since) / (wordDue(b.phase, i) - since)) : 0;
        const size =
          (0.66 + (next ? 0.16 : 0)) * easeOutBack((r.t - i * 0.12) / 0.35) * (1 + 0.08 * soon * Math.sin(time * 26));
        const from = 1 - smoothstep(0, 0.4, r.t - i * 0.12);
        letters.add(
          r.word,
          x - side * 1.2 * from,
          y - 1.4 * from,
          z,
          size,
          smoothstep(0, 0.35, r.t - i * 0.12),
          next ? 1 : 0.72,
          0,
          2.2,
          0,
          0,
          0,
          next ? 1.1 + 0.5 * soon : 0.75
        );
        if (next && soon > 0 && rng() < dt * 30) mote(x, y, z, 0, 1, 0, 0.5, 0.16, INK_LIGHT[r.word]);
      } else if (r.state === 'struck') {
        const u = r.t / 1.0;
        if (u >= 1) r.state = 'off';
        const late = smoothstep(0.4, 1, u);
        letters.add(
          r.word,
          x,
          y - 1.2 * late * late,
          z,
          0.82,
          1,
          1 - smoothstep(0.7, 1, u),
          0.35 * late,
          2.2,
          0,
          smoothstep(0, 0.2, r.t),
          0,
          0.8 - 0.5 * late
        );
      } else {
        const u = r.t / 0.65;
        if (u >= 1) r.state = 'off';
        const e = u * u;
        letters.add(
          r.word,
          x + side * 1.2 * e,
          y + 1.1 * u,
          z + 2.4 * e,
          0.72 + 1.1 * e,
          1,
          1 - smoothstep(0.75, 1, u),
          0.2 * side * u,
          2.2,
          smoothstep(0.1, 1, u),
          0,
          0,
          1.4
        );
        if (rng() < dt * 60)
          mote(x + side * e, y + u, z + 2.4 * e, (rng() - 0.5) * 2, 1.4, 0, 0.6, 0.2, INK_LIGHT[r.word]);
      }
    }
  };

  /** What he reads comes true in his dark ink with its element glowing in it; the red edge lies exactly where it hurts. */
  const syncSpoken = (e: SpokenWord, hall: ReaderBoss['hall'], dt: number): void => {
    const W = READER_TUNING.words;
    const y = heightAt(e.x, e.z);
    const warnTime = READER_TUNING.reading.warn;
    const c = HIS_WORD[e.word];
    const ink = INK_LIGHT[e.word];
    if (e.word === 'fire') {
      for (let i = 0; i < e.spotCount; i++) {
        const s = e.spots[i]!;
        const seed = hash01(i, e.slot + 3);
        if (e.state === 'warn') {
          const u = clamp((e.t - warnTime + 0.5) / 0.5, 0, 1);
          if (u > 0)
            sheets.add(
              s.x,
              y + 0.2 + 7 * (1 - u * u),
              s.z,
              1.1,
              seed * TAU + e.t * 7,
              -0.7,
              0.4 * Math.sin(e.t * 12 + i),
              0,
              1.3,
              seed,
              1,
              0.45 * u,
              c,
              0.7
            );
        } else {
          const u = clamp(e.t / 1.15, 0, 1);
          floor.add(
            FLOOR.blot,
            s.x,
            y + 0.04 + i * 0.002,
            s.z,
            W.fire.radius,
            1 - smoothstep(0.6, 1, u),
            0.75 + 0.25 * easeOutBack(e.t / 0.15),
            seed,
            ...ink,
            1 - smoothstep(0, 0.12, u)
          );
          if (e.t <= dt) spray(s.x, y + 0.3, s.z, 7, 4, 0.18, c);
          glows.add(GLOW.flame, s.x, y + 0.6, s.z, 1.1 * (1 - u), 0.8 * (1 - u), seed, c[0], c[1], c[2]);
        }
      }
    } else if (e.word === 'water') {
      if (e.state === 'warn') return;
      const ux = Math.sin(e.dir);
      const uz = Math.cos(e.dir);
      const near = smoothstep(0, 1.5, e.front) * (1 - smoothstep(e.reach - 2, e.reach, e.front));
      hisWave.show(e.x, e.z, e.dir, hall.radius, e.front, 1.7 * (0.35 + 0.65 * near), e.gap, W.water.gap, 1);
      for (const side of [-1, 1]) {
        const edge = e.gap + (side * W.water.gap) / 2;
        const width = hall.radius - side * edge;
        if (width < 0.2) continue;
        const mid = edge + (side * width) / 2;
        const deep = 2.2;
        const back = e.front - deep + 0.0;
        floor.add(
          FLOOR.foot,
          e.x + uz * mid + ux * back,
          y + 0.06,
          e.z - ux * mid + uz * back,
          width / 2,
          1,
          0,
          0,
          ...ink,
          0,
          deep,
          e.dir
        );
        // The way through stays marked in front of it.
        const left = Math.max(0, e.reach - e.front) / 2;
        const far = e.front + left;
        over.add(
          FLOOR.dots,
          e.x + uz * edge + ux * far,
          y + 0.062,
          e.z - ux * edge + uz * far,
          0.08,
          0.95,
          1,
          0,
          0.55,
          1,
          0.85,
          0,
          left,
          e.dir
        );
        if (rng() < dt * 60) {
          const s = edge + side * rng() * Math.min(width, 9);
          mote(
            e.x + uz * s + ux * (e.front + 0.6),
            y + 1.9,
            e.z - ux * s + uz * (e.front + 0.6),
            ux * 4,
            2,
            uz * 4,
            0.45,
            0.17,
            c,
            0.8,
            -7,
            0
          );
        }
      }
    } else if (e.word === 'wind') {
      if (e.state === 'warn') return;
      const u = clamp(e.front / e.reach, 0, 1);
      const past = e.t - (e.reach - W.wind.from) / W.wind.speed;
      floor.add(FLOOR.gale, e.x, y + 0.06, e.z, e.reach, past > 0 ? 1 - smoothstep(0, 0.2, past) : 1, u, 0, ...ink);
      const n = high ? 34 : 16;
      for (let k = 0; k < n; k++) {
        const h = hash01(k, 41);
        const a = (k / n) * TAU + e.t * 2.6 + h;
        const r = e.front - 0.3 - 1.4 * h;
        if (r < 0.4) continue;
        const x = e.x + Math.sin(a) * r;
        const z = e.z + Math.cos(a) * r;
        if (!inHall(x, z)) continue;
        sheets.add(
          x,
          y + 0.35 + 0.9 * h,
          z,
          0.42,
          a + 1.5,
          0.6 * Math.sin(e.t * 13 + k),
          0.4,
          0,
          1.2,
          h,
          past > 0 ? 1 - smoothstep(0, 0.2, past) : 1,
          0,
          c,
          0.75
        );
      }
    } else if (e.word === 'light') {
      if (e.state === 'warn') return;
      const L = W.light;
      const left = smoothstep(0, 0.25, L.time - e.t);
      for (let i = 0; i < L.beams; i++) {
        const dir = e.dir + (i / L.beams) * TAU;
        floor.add(
          FLOOR.beam,
          e.x + (Math.sin(dir) * L.length) / 2,
          y + 0.06,
          e.z + (Math.cos(dir) * L.length) / 2,
          L.width / 2,
          1,
          left,
          i * 0.31,
          ...ink,
          0,
          L.length / 2,
          dir
        );
        if (rng() < dt * 22) {
          const r = 1 + rng() * (L.length - 1);
          mote(e.x + Math.sin(dir) * r, y + 0.2, e.z + Math.cos(dir) * r, 0, 1.6, 0, 0.5, 0.15, c);
        }
      }
      glow(e.x, e.z, 2.6, c, 0.5 * left);
    } else {
      for (let i = 0; i < e.spotCount; i++) {
        const s = e.spots[i]!;
        if (!s.struck) continue;
        const own = e.t - i * W.earth.gap;
        const g = easeOutBack(own / 0.16);
        const fade = 1 - smoothstep(0.55, 0.85, own);
        const seed = hash01(i, e.slot + 9);
        floor.add(
          FLOOR.blot,
          s.x,
          y + 0.04 + i * 0.002,
          s.z,
          W.earth.radius,
          fade,
          0.7 + 0.3 * g,
          seed,
          ...ink,
          1 - smoothstep(0, 0.12, own)
        );
        const n = high ? 6 : 4;
        for (let k = 0; k < n; k++) {
          const a = (k / n) * TAU + seed * 6;
          stems.add(
            s.x + Math.sin(a) * 0.62,
            y,
            s.z + Math.cos(a) * 0.62,
            a + 1.6,
            1.9 + 0.5 * hash01(k, i),
            g,
            1 - fade,
            c[0],
            c[1],
            c[2],
            -0.1,
            1.9
          );
        }
        if (own <= dt) spray(s.x, y + 0.4, s.z, 8, 4.6, 0.18, c);
      }
    }
  };

  const figureYaw = (dir: number): number => clamp(angleDiff(dir, 0) * 0.4, -0.22, 0.22);

  const syncFigures = (b: ReaderBoss, dt: number): void => {
    let used = 0;
    const c = b.chapter;
    if (c) {
      const y = heightAt(c.x, c.z);
      const open = easeOutBack(c.t / 0.34) * (1 - smoothstep(c.dur - 0.28, c.dur, c.t));
      let lunge = 0;
      for (const chapter of PAPER_CHAPTERS) {
        if (chapter.figure !== c.figure) continue;
        for (const beat of chapter.beats) {
          const since = c.t - beat.at - beat.warn;
          lunge = Math.max(lunge, since < 0 ? -0.35 * smoothstep(-0.35, 0, since) : 1 - smoothstep(0, 0.3, since));
          if (since >= 0 && since < 0.02) spray(c.x, y + 1, c.z, 6, 4, 0.16, CREAM);
        }
      }
      const stood = clamp(open, 0, 1);
      shadow(c.x, c.z - 0.7, 4.6 * stood, 0.85);
      shadow(c.x, c.z, 3 * stood, 0.8);
      const seen01 = seenOf(used, b, c, y, CHAPTER_HEIGHT, dt);
      figures[used++]!.show(
        c.figure,
        portrait(c.figure),
        c.x,
        y + 0.03,
        c.z,
        figureYaw(c.dir),
        CHAPTER_HEIGHT,
        open,
        lunge,
        1,
        0,
        seen01
      );
      const seen = c.t < dt * 1.5;
      if (seen && chapterSeen !== 0) for (let k = 0; k < 6; k++) puffPaper(c.x, y + 0.2, c.z);
      chapterSeen = seen ? 0 : 1;
      looseSheets(c.x, y, c.z, c.t, 7, 4.8, CREAM, 0.1);
    }
    for (let i = 0; i < b.answer.length && used < figures.length; i++) {
      const a = b.answer[i]!;
      const A = READER_TUNING.answer;
      const y = heightAt(a.x, a.z);
      const open = easeOutBack(a.t / 0.24);
      const fade = 1 - smoothstep(A.stay - 0.35, A.stay, a.t);
      const since = a.t - A.strikeAt;
      const lunge = since < 0 ? 0 : 1 - smoothstep(0, 0.35, since);
      const seen01 = seenOf(used, b, a, y, ANSWER_HEIGHT, dt);
      figures[used++]!.show(
        a.figure,
        portrait(a.figure),
        a.x,
        y + 0.03,
        a.z,
        figureYaw(Math.atan2(b.x - a.x, b.z - a.z)),
        ANSWER_HEIGHT,
        open,
        lunge,
        fade,
        1,
        seen01
      );
      glow(a.x, a.z, 3.4, GOLD, 0.75 * fade);
      shafts.add(a.x, y, a.z, 1.6, 8, 0.14 * fade, i * 0.3, 1, 0.66, 0.2, 1.1);
      if (since >= 0 && since <= dt) {
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const l = Math.hypot(dx, dz) || 1;
        for (let k = 0; k < (high ? 18 : 9); k++) {
          const u = rng();
          mote(
            a.x + dx * u * 0.4,
            y + 1.6 + rng(),
            a.z + dz * u * 0.4,
            (dx / l) * 14,
            0.5,
            (dz / l) * 14,
            0.45,
            0.26,
            GOLD,
            1,
            0,
            0
          );
        }
      }
      if (rng() < dt * 16) mote(a.x + (rng() - 0.5) * 2.4, y + 0.3, a.z, 0, 1.8, 0, 0.8, 0.16, GOLD);
    }
    while (used < figures.length) {
      figureAside[used] = 0;
      figures[used++]!.hide();
    }
  };

  const puffPaper = (x: number, y: number, z: number): void => {
    const a = rng() * TAU;
    mote(
      x + Math.sin(a),
      y,
      z + Math.cos(a),
      Math.sin(a) * 3,
      1 + rng() * 2,
      Math.cos(a) * 3,
      0.7,
      0.16,
      CREAM,
      0.7,
      -2
    );
  };

  /** Pages thrown up from a spot that flutter down around it. */
  const looseSheets = (
    x: number,
    y: number,
    z: number,
    t: number,
    n: number,
    reach: number,
    c: Rgb,
    light: number
  ): void => {
    for (let k = 0; k < n; k++) {
      const h = hash01(k, 71);
      const g = hash01(k, 72);
      const u = t / (0.9 + 0.5 * h);
      if (u >= 1) continue;
      const a = g * TAU;
      const r = reach * (0.3 + 0.7 * h) * (1 - (1 - u) ** 2);
      sheets.add(
        x + Math.sin(a) * r,
        y + 0.2 + (2 + 2.4 * g) * 4 * u * (1 - u),
        z + Math.cos(a) * r,
        0.42,
        a + t * 4,
        t * 5 + k,
        t * 3,
        0,
        1.2,
        h,
        1 - smoothstep(0.75, 1, u),
        0,
        c,
        light
      );
    }
  };

  const lostPages = (b: ReaderBoss, dt: number): void => {
    lostT = b.lost ? (lostT < 0 ? 0 : lostT + dt) : -1;
    if (lostT < 0) return;
    const gy = heightAt(b.x, b.z);
    const left =
      b.state === 'stunned'
        ? smoothstep(0, 0.6, b.stunT)
        : 1 - smoothstep(READER_TUNING.lost.stun, READER_TUNING.lost.stun + 0.5, lostT);
    const n = high ? 46 : 22;
    for (let k = 0; k < n; k++) {
      const h = hash01(k, 51);
      const g = hash01(k, 52);
      const born = h * 0.7;
      const t = lostT - born;
      if (t <= 0 || left <= 0) continue;
      const out = 1 - Math.exp(-t * 1.7);
      const r = (1.2 + 5.2 * g) * out;
      const a = k * 2.4 + t * (1.9 - g);
      const drop = Math.max(0, t - 0.8) * (0.55 + 0.4 * h);
      const y = Math.max(gy + 0.08, anchor.y + 2.6 * out - drop + 0.3 * Math.sin(t * 3 + k));
      const lies = y <= gy + 0.081 ? 1 : 0;
      sheets.add(
        anchor.x + (b.x - anchor.x) * out + Math.sin(a) * r,
        y,
        anchor.z + (b.z - anchor.z) * out + Math.cos(a) * r,
        0.55,
        lies ? k : a,
        lies ? LOW : t * 3 + k,
        lies ? 0 : t * 2.2,
        0,
        lies ? 0.3 : 1.3,
        h,
        left,
        0,
        CREAM,
        0.12
      );
    }
    if (rng() < dt * 12 * left)
      mote(anchor.x, anchor.y, anchor.z, (rng() - 0.5) * 4, 3, (rng() - 0.5) * 4, 0.8, 0.18, SEA_PALE);
  };

  const freeReader = (b: ReaderBoss, dt: number): void => {
    freedT = freedT < 0 ? 0 : freedT + dt;
    const gy = heightAt(b.x, b.z);
    eyes += ((freedT > 0.25 ? 1 : 0) - eyes) * Math.min(1, dt * 3);
    ink01 = 1 - smoothstep(0.2, 1.7, freedT);
    const was = shut;
    if (freedT > 1.55 && b.book01 >= 1) shut = Math.min(1, shut + dt / 0.35);
    if (!dawnTold && freedT > 0.7) {
      dawnTold = true;
      world.setDawn?.(1);
    }
    if (freedT < 2.2 && dt > 0) {
      // All the ink of the hall runs together and up.
      const n = high ? 3 : 1;
      for (let k = 0; k < n; k++) {
        const a = rng() * TAU;
        const r = 2 + Math.sqrt(rng()) * (b.hall.radius * 0.72);
        const x = b.hall.x + Math.sin(a) * r;
        const z = b.hall.z + Math.cos(a) * r;
        puffs.spawn(x, gy + 0.2, z, 0, 5 + 4 * rng(), 0, 1.2, 0.3, 0.12, 0.01, 0.03, 0.07, 0.9, 0.1, 1.4, 0.4);
        mote(x, gy + 0.2, z, 0, 6, 0, 0.9, 0.1, INK_RISE);
      }
      for (let k = 0; k < 14; k++) {
        const u = clamp(freedT / 1.7 - 0.02 * k, 0, 1);
        const a = k * 2.4;
        const r = 3 + 12 * hash01(k, 61);
        const x = b.hall.x + Math.sin(a) * r;
        const z = b.hall.z + Math.cos(a) * r;
        floor.add(FLOOR.ink, x, gy + 0.03, z, 1.7, 1, 1 - u, hash01(k, 62), 0.008, 0.014, 0.05);
      }
    }
    if (was < 0.6 && shut >= 0.6) {
      spray(anchor.x, anchor.y, anchor.z, high ? 70 : 34, 5.5, 0.24, GOLD, 1.9);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU;
        puffs.spawn(
          anchor.x,
          anchor.y,
          anchor.z,
          Math.sin(a) * 2.4,
          0.8,
          Math.cos(a) * 2.4,
          1.3,
          0.4,
          1.5,
          0.9,
          0.62,
          0.22,
          0.5,
          1.6,
          0.3,
          0.4
        );
      }
    }
    if (freedT > 1.2) {
      glow(b.x, b.z, 6, GOLD, 0.5 * smoothstep(1.2, 2.2, freedT));
      if (rng() < dt * 14)
        mote(b.x + (rng() - 0.5) * 7, gy + rng() * 5, b.z + (rng() - 0.5) * 7, 0, 0.3, 0, 2.2, 0.13, GOLD);
    }
  };

  const syncBoss = (game: Game, dt: number): void => {
    hisWave.hide();
    const b = game.boss as ReaderBoss | null;
    if (!b || !b.reading || !b.spoken) {
      for (const f of figures) f.hide();
      freedT = -1;
      lostT = -1;
      return;
    }
    // The pictures are there before the first story is told.
    for (const c of PAPER_CHAPTERS) portrait(c.figure);
    const drawn = findReader(b);
    bookAt(b);
    const hero = game.activeHero();
    heroAt.set(hero.x, heightAt(hero.x, hero.z) + hero.y + 0.6, hero.z);
    if (eye) heroAt.applyMatrix4(eye.matrixWorldInverse);
    const more = bossAside > 0 ? 0.4 : 0;
    const by = heightAt(b.x, b.z);
    const hidden =
      b.state !== 'purified' &&
      (hides(b.x, by, b.z, b.height * 1.06, 0, 1.75 + more, 0.6 + more) ||
        hides(anchor.x, anchor.y - 0.6, anchor.z, 1.2, 0, 1.2 + more, 1.2 + more));
    bossAside = stepAside(bossAside, hidden, dt);
    if (b.state === 'purified') freeReader(b, dt);
    else {
      freedT = -1;
      dawnTold = false;
      eyes += (b.eyes01 - eyes) * Math.min(1, dt * 6);
      shut += (b.book01 - shut) * Math.min(1, dt * 6);
      ink01 = 1;
    }
    syncReading(b, dt);
    for (const e of b.spoken) if (e.active) syncSpoken(e, b.hall, dt);
    syncFigures(b, dt);
    lostPages(b, dt);
    if (!drawn || !bossState) return;
    let hanging = 0;
    for (const w of b.reading.words) if (!w.struck && !w.spoken) hanging++;
    bossState.seen = seenAt(bossAside);
    bossState.readerEyes = eyes;
    bossState.readerBook = shut;
    bossState.readerInk = ink01;
    bossState.readerWords = hanging;
  };

  // ---------------------------------------------------------------- curios and the echo

  const syncCurio = (rule: ArchiveRuleLike, dt: number): void => {
    const { curio } = rule as ArchiveRuleLike & { curio: CurioView };
    book.visible = curio.kind === 'overdueBook';
    nook.visible = curio.kind === 'readingNook';
    if (curio.kind === null) {
      curioUsed = 0;
      return;
    }
    curioUsed = curio.used ? curioUsed + dt : 0;
    const { x, z } = curio;
    const gy = heightAt(x, z);
    const spent = smoothstep(0, 1.2, curioUsed);
    const hold = curio.progress;
    if (curio.kind === 'overdueBook') {
      const lift = 0.05 * Math.sin(time * 1.6) + 0.12 * hold;
      const shake = hold > 0 && hold < 1 ? 0.03 * hold * Math.sin(time * 45) : 0;
      book.position.set(x + shake, gy, z);
      book.rotation.set(0, 0.45, 0);
      book.scale.set(1, 1 + lift * 0.25, 1);
      shadow(x, z, 1.4, 0.5);
      glow(x, z, 2.3, VIOLET, (0.3 + 0.5 * hold) * (1 - spent) + 0.1);
      if (!curio.used && rng() < dt * (3 + 24 * hold)) {
        mote(x + (rng() - 0.5) * 1.2, gy + 0.9, z + (rng() - 0.5) * 1.2, 0, 0.8 + hold, 0, 1.1, 0.12, VIOLET_SPARK);
      }
      if (curioUsed > 0 && curioUsed < 1.6) looseSheets(x, gy + 0.8, z, curioUsed, 16, 2.6, VIOLET_PAGE, 0.35);
      return;
    }
    nook.position.set(x, gy, z);
    nook.rotation.set(0, 0.25, 0);
    const c = Math.cos(0.25);
    const s = Math.sin(0.25);
    const at = (p: Readonly<[number, number, number]>, out: THREE.Vector3): THREE.Vector3 =>
      out.set(x + p[0] * c + p[2] * s, gy + p[1], z - p[0] * s + p[2] * c);
    shadow(x, z, 2.3, 0.35);
    const lamp = 0.62 + 0.3 * hold - 0.35 * spent;
    const l = at(NOOK_LAMP, tmpV);
    glows.add(GLOW.dot, l.x, l.y - 0.1, l.z, 1.5, 0.5 * lamp, 0, 1, 0.62, 0.22);
    glow(x - 0.3, z + 0.3, 3.1, LAMP, 0.55 * lamp);
    const cup = at(NOOK_CUP, tmpV);
    if (spent < 0.9 && rng() < dt * 5) {
      puffs.spawn(cup.x, cup.y + 0.2, cup.z, 0.05, 0.4, 0, 1.4, 0.06, 0.26, 0.9, 0.88, 0.84, 0.4, 0.6, 0.15, 0.5);
    }
    if (hold > 0 && rng() < dt * 22 * hold) {
      mote(x + (rng() - 0.5) * 2, gy + 0.4, z + (rng() - 0.5) * 2, 0, 1.2, 0, 1, 0.13, LAMP_SPARK);
    }
  };

  const tmpV = new THREE.Vector3();

  const syncEcho = (hero: HeroState, dt: number): void => {
    const d = Math.hypot(hero.x - ARCHIVE_ECHO.x, hero.z - ARCHIVE_ECHO.z);
    echo.visible = d < 40;
    const want = 1 - smoothstep(2.2, 5, d);
    echoUniforms.uNear.value += (want - echoUniforms.uNear.value) * Math.min(1, dt * 4);
  };

  // ---------------------------------------------------------------- the hall and its warnings

  const setHall = (game: Game): void => {
    const arena = game.islet >= 1 && game.islet < ARCHIVE_ISLET_DEFS.length;
    const def = ARCHIVE_ISLET_DEFS[game.islet];
    const shape = HALL_SHAPES[game.islet];
    // The long hall is wider than its arena everywhere; there nothing needs to be cut.
    if (!arena || !def || shape === 'long') floor.hall.set(0, 0, 0, 0);
    else floor.hall.set(def.x, def.z, def.radius * (shape === 'octagon' ? 0.958 : 0.995), shape === 'octagon' ? 1 : 0);
    decals = game.vfx as CalmDecals;
    const h = floor.hall;
    if (h.z <= 0) decals.setHall?.(null);
    else {
      hallView.x = h.x;
      hallView.z = h.y;
      hallView.half = h.z;
      hallView.eight = h.w > 0.5;
      decals.setHall?.(hallView);
    }
  };
  const hallView = { x: 0, z: 0, half: 0, eight: false };

  const reset = (): void => {
    for (const l of page) l.phase = 'off';
    for (const f of fxs) spare.push(f);
    fxs.length = 0;
    for (const r of read) r.state = 'off';
    for (const p of pools) p.clear();
    motes.clear();
    puffs.clear();
    wave.hide();
    hisWave.hide();
    for (const c of curves) c.hide();
    for (const f of figures) f.hide();
    redPen.hide();
    book.visible = false;
    nook.visible = false;
    lecternT.fill(0);
    decals?.setHall?.(null);
    if (bossState) bossState.seen = 1;
    bossAside = 0;
    figureAside.fill(0);
    bossRoot = null;
    bossState = null;
    bossBook = null;
    castT = -1;
    blankT = -1;
    gather = 0;
    doorSwing = 0;
    curioUsed = 0;
    eyes = 0;
    shut = 0;
    ink01 = 1;
    freedT = -1;
    lostT = -1;
    chapterSeen = -1;
    dawnTold = false;
  };

  const forget = (): void => {
    for (const off of unhear) off();
    unhear = [];
    known = null;
    hearT = 0;
  };

  return {
    sync(game: Game, realDt: number, _now: number): void {
      if (disposed) return;
      const rule = getArchiveRule(game);
      if (!rule) {
        if (root.visible) {
          forget();
          reset();
        }
        root.visible = false;
        return;
      }
      root.visible = true;
      const dt = clamp(realDt, 0, 0.05);
      time += dt;
      uTime.value = time;
      propMat.uniforms.uTime!.value = time;
      listen(rule, dt);
      for (const p of pools) p.begin();
      const hero = game.activeHero();
      setHall(game);
      syncInk(rule);
      syncLecterns(rule, hero, dt);
      syncStart(rule, hero, dt);
      syncTide(game, rule, hero, dt);
      syncWild(game);
      syncBoss(game, dt);
      redPen.sync(game, hero, dt, time, heightAt);
      syncSpells(game, rule, dt);
      syncPage(rule, hero, dt);
      syncCast(dt);
      syncCurio(rule, dt);
      syncEcho(hero, dt);
      for (const p of pools) p.end();
      motes.update(dt, time);
      puffs.update(dt, time);
    },
    clear(): void {
      if (disposed) return;
      root.visible = false;
      forget();
      reset();
    },
    dispose(): void {
      if (disposed) return;
      forget();
      reset();
      disposed = true;
      for (const t of portraits.values()) t.dispose();
      portraits.clear();
      for (const p of pools) {
        p.mesh.removeFromParent();
        p.dispose();
      }
      wave.dispose();
      hisWave.dispose();
      disposeRoot(root);
    },
  };
}
