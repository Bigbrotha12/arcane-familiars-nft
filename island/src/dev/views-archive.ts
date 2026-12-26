import * as THREE from 'three';
import type { CreatureId, CreatureView, Element, PlayableId, WildId } from '../core/contracts.ts';
import { ELEMENT_COLOR } from '../core/contracts.ts';
import { createCreature, ensureCreatures, setCreatureLighting } from '../creatures/index.ts';
import type { ReaderBoss } from '../game/archive/reader.ts';
import type { ArchiveRule } from '../game/archive/rule.ts';
import { damageEnemy } from '../game/combat.ts';
import type { EnemyState, HeroState } from '../game/entities.ts';
import { createInputFrame } from '../game/entities.ts';
import { Game } from '../game/sim.ts';
import { stageById } from '../game/stages/index.ts';
import type { HitInfo } from '../game/stages/types.ts';
import { createStubAudio, createStubStage } from '../game/testing/stubs.ts';
import { FIXED_DT, PLAYABLES, TUNING } from '../game/tuning.ts';
import { createArchiveViews } from '../view/archive.ts';
import { createKitViews } from '../view/kits.ts';
import { createVfx } from '../vfx/index.ts';
import { ARCHIVE_CURIO, ARCHIVE_DOOR, ARCHIVE_ECHO, ARCHIVE_PLATES } from '../world/archive/layout.ts';
import { createArchiveWorld, getArchiveWorldDev } from '../world/archive/world.ts';

/**
 * Every state of the archive's views, played by the real game: views.html?stage=archive&view=<mode>.
 * Options: quality, ui=1, freeze=<seconds>, bloom=0..1, zoom, cam=x,y,z,tx,ty,tz, strength=1..1.5.
 */

const params = new URLSearchParams(location.search);
const quality: 'high' | 'low' = params.get('quality') === 'low' ? 'low' : 'high';
const strength = Number(params.get('strength') ?? 1);
const freeze = params.has('freeze') ? Math.max(0, Number(params.get('freeze')) || 0) : null;

const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.1, 700);

const world = createArchiveWorld(quality);
scene.add(world.root);
setCreatureLighting('archive');
const vfx = createVfx();
vfx.setGround((x, z) => world.heightAt(x, z));
scene.add(vfx.root);
const deps = { scene, world, quality };
const views = createArchiveViews(deps);
const kitViews = createKitViews(deps);

let game: Game;
let rule: ArchiveRule;
const focus = new THREE.Vector3();
let zoom = 1;
let fixedFocus = false;
let script: (t: number) => void = () => {};
let from = -1;
let now = 0;
/** True in the one step in which the clock passes `when`. */
const passes = (when: number): boolean => from < when && now >= when;

function start(islet: number, team: readonly PlayableId[], seed = 7): HeroState {
  vfx.clear();
  views.clear();
  kitViews.clear();
  game = new Game({ world, vfx, audio: createStubAudio(), stage: createStubStage() }, seed, team, stageById('archive'));
  game.placeAtIslet(islet);
  rule = game.rule as ArchiveRule;
  const frame = createInputFrame();
  frame.autoAim = true;
  game.frame = frame;
  if (islet >= 1 && islet < 4) {
    game.prepareIsletCombat(islet);
    game.director.islet = islet;
    game.director.state = 'combat';
    game.director.waveTotal = 2;
    game.director.allSpawned = false;
    game.director.queue = [{ wild: 'fernhop', elite: false, t: Infinity, x: 0, z: 0, spawned: false }];
  }
  const c = game.isletCenter(islet);
  put(c.x, c.z + 1.5);
  game.stepFixed(FIXED_DT);
  return game.activeHero();
}

function put(x: number, z: number): void {
  for (const h of game.heroes) {
    h.x = h.prevX = x;
    h.z = h.prevZ = z;
    h.vx = h.vz = 0;
  }
}

function foe(wild: WildId, dx: number, dz: number, still = true): EnemyState {
  const c = game.isletCenter(game.islet);
  const e = game.spawnEnemy(wild, c.x + dx, c.z + dz);
  e.graceT = 0;
  e.hp = e.maxHp = 1e5;
  e.waverUsed = true;
  if (still) {
    e.state = 'stunned';
    e.stunT = 999;
  } else {
    e.state = 'idle';
    e.attackCd = 0;
  }
  return e;
}

function react(e: EnemyState, element: Element): void {
  e.mark = element === 'fire' ? 'water' : 'fire';
  e.markT = 5;
  damageEnemy(game, e, 1, element, 'melee', { heroHit: true, castId: ++game.castSeq, silentSound: true });
}

const TEAM: readonly PlayableId[] = ['cinderKit', 'cometPup', 'rippleDrake'];
const SCRIBES = ['quillcoil', 'glyphstone', 'foldwing'] as readonly PlayableId[];

function spell(word: Element): void {
  const hero = start(1, TEAM);
  const c = game.isletCenter(1);
  const spots = [
    [-3.4, -2.2],
    [-1, -3.2],
    [2.4, -2.6],
    [3.6, 0.4],
    [-4, 1],
  ] as const;
  for (const [x, z] of spots) foe('foldwing', x, z).hp = 1e5;
  script = () => {
    if (passes(0.3)) rule.castSpell(game, word, strength, hero.x, hero.z, false);
    hero.x = c.x;
  };
}

function toReader(phase: number): ReaderBoss {
  start(4, TEAM);
  game.director.startBoss(game);
  const b = game.boss as ReaderBoss;
  b.graceT = b.invulnT = 0;
  if (phase >= 2) b.hp = b.maxHp * 0.55;
  if (phase >= 3) b.hp = b.maxHp * 0.25;
  return b;
}

function runUntil(done: () => boolean, seconds = 60): boolean {
  for (let i = 0; i < seconds / FIXED_DT; i++) {
    if (done()) return true;
    for (const h of game.heroes) h.hp = h.maxHp;
    game.stepFixed(FIXED_DT);
  }
  return false;
}

function reading(word: Element | null): ReaderBoss {
  const b = toReader(1);
  runUntil(() => b.reading.state === 'open');
  if (word) b.reading.words[0]!.word = word;
  return b;
}

const WORDS: readonly Element[] = ['fire', 'water', 'wind', 'light', 'earth'];

const MODES: Record<string, () => void> = {
  write(): void {
    start(1, TEAM);
    const a = foe('quillcoil', -3, -2);
    const b = foe('glyphstone', 2.8, -1.8);
    const c = foe('foldwing', 0.6, -3.4);
    script = () => {
      if (passes(0.3)) react(a, 'fire');
      if (passes(1.5)) react(b, 'earth');
      if (passes(3)) react(c, 'light');
    };
  },
  wiped(): void {
    start(1, TEAM);
    const e = foe('quillcoil', -3, -2);
    script = () => {
      if (passes(0.1)) react(e, 'water');
      if (passes(0.8)) react(e, 'light');
      if (passes(2.2)) rule.wipeWord(game);
    };
  },
  blank(): void {
    const hero = start(1, TEAM);
    foe('quillcoil', -3, -2);
    script = () => {
      if (passes(0.3)) rule.castSpell(game, 'light', strength, hero.x, hero.z, true);
    };
  },
  emberfall: () => spell('fire'),
  undertow: () => spell('water'),
  pageStorm: () => spell('wind'),
  illumination: () => spell('light'),
  deepRoot: () => spell('earth'),
  lectern(): void {
    start(1, TEAM);
    const l = rule.lecterns.filter((k) => k.islet === 1);
    put(l[0]!.x + 1.9, l[0]!.z + 1.2);
    focusOn(l[0]!.x + 0.8, l[0]!.z + 0.8);
    script = () => {
      if (!passes(1)) return;
      const castId = ++game.castSeq;
      game.castElement.set(castId, 'earth');
      rule.onStrike?.(game, l[0]!.x, l[0]!.z, 0.5, 1, { heroHit: true, ability: true, castId } as HitInfo);
    };
  },
  door(): void {
    start(0, TEAM);
    put(ARCHIVE_PLATES[0]!.x + 1.8, ARCHIVE_PLATES[0]!.z + 1.4);
    focusOn(ARCHIVE_DOOR.x + 2.6, ARCHIVE_DOOR.z + 2.6);
    script = (t) => {
      const i = Math.min(2, Math.floor(t / 1.1));
      if (t > 0.3) put(ARCHIVE_PLATES[i]!.x, ARCHIVE_PLATES[i]!.z);
    };
  },
  tide(): void {
    const hero = start(2, TEAM);
    const c = game.isletCenter(2);
    const e = foe('quillcoil', -2.4, -1.5);
    foe('glyphstone', 2.6, -1);
    script = (t) => {
      if (passes(0.2)) rule.startTide(game);
      if (passes(1.9)) {
        e.mark = 'water';
        e.markT = 9;
      }
      hero.vx = Math.cos(t * 2) * 5;
      hero.x = c.x + Math.sin(t * 2) * 2.4;
    };
  },
  ink(): void {
    start(1, TEAM);
    const c = game.isletCenter(1);
    script = () => {
      if (passes(0.2)) rule.inkSplash(game, c.x - 2.6, c.z - 1, 1.5, 3);
      if (passes(0.5)) rule.inkSplash(game, c.x, c.z - 1.8, 1.5, 3);
      if (passes(0.8)) rule.inkSplash(game, c.x + 2.5, c.z - 1, 2.2, 3);
    };
  },
  quillcoil: () => wild('quillcoil', 4.4),
  glyphstone: () => wild('glyphstone', 3.4),
  foldwing: () => wild('foldwing', 5),
  reader(): void {
    reading(null);
  },
  strike(): void {
    reading(null);
    script = () => {
      for (let i = 0; i < 2; i++) if (passes(0.7 + i * 0.7)) rule.writeWord(game, 'light', 'lectern', 0);
    };
  },
  lost(): void {
    reading(null);
    script = () => {
      for (let i = 0; i < 3; i++) if (passes(0.2 + i * 0.62)) rule.writeWord(game, WORDS[i * 2]!, 'lectern', 0);
    };
  },
  answer(): void {
    const b = toReader(3);
    runUntil(() => b.phase === 3 && b.reading.state === 'open' && b.state !== 'stunned');
    script = () => {
      for (let i = 0; i < 4; i++) if (passes(0.1 + i * 0.62)) rule.writeWord(game, WORDS[i]!, 'lectern', 0);
    };
  },
  freed(): void {
    const b = toReader(3);
    runUntil(() => b.phase === 3 && b.state === 'idle');
    rule.inkSplash(game, b.x - 4, b.z + 3, 2, 4);
    b.hp = 1;
    script = () => {
      if (!passes(0.2)) return;
      b.invulnT = b.graceT = 0;
      world.setIsletBloom(4, 1);
      damageEnemy(game, b, 9999, 'light', 'melee', { heroHit: true, castId: ++game.castSeq });
    };
  },
  overdueBook: () => curio(0),
  readingNook: () => curio(1),
  echo(): void {
    start(0, TEAM);
    put(ARCHIVE_ECHO.x + 1.6, ARCHIVE_ECHO.z + 1.2);
    focusOn(ARCHIVE_ECHO.x, ARCHIVE_ECHO.z);
    zoom = 0.4;
  },
  floor(): void {
    start(1, TEAM);
    const c = game.isletCenter(1);
    getArchiveWorldDev(world)?.forceBloom(1, Number(params.get('bloom') ?? 1));
    game.heroes.forEach((h, i) => {
      h.x = h.prevX = c.x + (i - 1) * 2.2;
      showAll = true;
    });
    zoom = 0.75;
  },
  flourish: () => kit(0, 'q'),
  rewrite: () => kit(0, 'e'),
  wardStone: () => kit(1, 'q'),
  tabletToss: () => kit(1, 'e'),
  thousandCranes: () => kit(2, 'q'),
  foldAway: () => kit(2, 'e'),
};
for (const w of WORDS) MODES[`word-${w}`] = () => void reading(w);
['meadowGuardian', 'caveWarden', 'emberTitan', 'frostQueen', 'moonthief'].forEach((figure) => {
  MODES[`chapter-${figure}`] = () => {
    for (let seed = 1; seed < 40; seed++) {
      const b = toReader(2);
      game.seed = seed;
      game = remake(seed);
      const boss = game.boss as ReaderBoss;
      void b;
      if (runUntil(() => boss.chapter !== null, 70) && boss.chapter!.figure === figure) return;
    }
  };
});

function remake(seed: number): Game {
  start(4, TEAM, seed);
  game.director.startBoss(game);
  const b = game.boss as ReaderBoss;
  b.graceT = b.invulnT = 0;
  b.hp = b.maxHp * 0.55;
  return game;
}

let showAll = false;

function wild(id: WildId, away: number): void {
  const hero = start(1, TEAM);
  const c = game.isletCenter(1);
  hero.x = hero.prevX = c.x + away * 0.5;
  hero.z = hero.prevZ = c.z + 1;
  const e = foe(id, -away * 0.5, -0.8, false);
  const home = { x: hero.x, z: hero.z };
  script = () => {
    hero.x = home.x;
    hero.z = home.z;
    if (e.state === 'idle') e.attackCd = Math.min(e.attackCd, 0.5);
  };
}

function curio(i: number): void {
  const spot = ARCHIVE_CURIO[i]!;
  start(spot.islet, TEAM);
  put(spot.x + 1.9, spot.z + 1.6);
  focusOn(spot.x, spot.z);
  zoom = 0.6;
  script = (t) => {
    Object.assign(rule.curio, {
      kind: spot.kind,
      x: spot.x,
      z: spot.z,
      islet: spot.islet,
      progress: t > 1.6 ? 0 : Math.max(0, Math.min(1, (t - 0.5) / 1.1)),
      used: t > 1.6,
    });
  };
}

function kit(hero: number, slot: 'q' | 'e'): void {
  const team = [SCRIBES[hero]!, ...SCRIBES.filter((_, i) => i !== hero)];
  const h = start(1, team);
  const c = game.isletCenter(1);
  h.x = h.prevX = c.x - 2.2;
  foe('fernhop' as WildId, 1.2, -0.6);
  foe('fernhop' as WildId, 2.8, 1);
  foe('fernhop' as WildId, 3, -2.2);
  if (slot === 'e' && hero === 0) game.lastAbility = { id: 'wardStone', t: 0 } as unknown as Game['lastAbility'];
  script = () => {
    game.frame[slot === 'q' ? 'qPressed' : 'ePressed'] = passes(0.3);
  };
}

function focusOn(x: number, z: number): void {
  focus.set(x, 0.6, z);
  fixedFocus = true;
}

// ---------------------------------------------------------------- bodies, drawn as the game draws them

interface Body {
  view: CreatureView;
  id: string;
  seq: number;
}

const bodies = new Map<HeroState | EnemyState, Body>();
const idle: Body[] = [];

function bodyOf(of: HeroState | EnemyState, id: string): Body {
  let b = bodies.get(of);
  if (b) return b;
  const at = idle.findIndex((k) => k.id === id);
  b = at >= 0 ? idle.splice(at, 1)[0]! : { view: createCreature(id as CreatureId), id, seq: -1 };
  b.seq = -1;
  b.view.stopAnim();
  scene.add(b.view.root);
  bodies.set(of, b);
  return b;
}

function drawBody(of: HeroState | EnemyState, id: string, scale: number, blight: number, dt: number): void {
  const b = bodyOf(of, id);
  const { root } = b.view;
  if (b.seq !== of.anim.seq) {
    b.seq = of.anim.seq;
    if (of.anim.name) b.view.play(of.anim.name, of.anim.duration);
    else b.view.stopAnim();
  }
  b.view.setOutline(null);
  b.view.setBlight(blight);
  b.view.update(dt);
  root.position.set(of.x, world.heightAt(of.x, of.z) + of.y, of.z);
  root.rotation.y = of.yaw;
  root.scale.setScalar(scale);
}

const ring = new THREE.Mesh(
  new THREE.RingGeometry(0.88, 1, 40),
  new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false })
);
ring.rotation.x = -Math.PI / 2;
scene.add(ring);

function syncBodies(dt: number): void {
  const seen = new Set<HeroState | EnemyState>();
  for (const h of game.heroes) {
    if (!showAll && !h.active) continue;
    seen.add(h);
    drawBody(h, h.id, PLAYABLES[h.id].viewScale, 0, dt);
  }
  const foes: EnemyState[] =
    game.boss && !game.enemies.includes(game.boss) ? [...game.enemies, game.boss] : game.enemies;
  for (const e of foes) {
    seen.add(e);
    drawBody(e, e.wild, TUNING.visual.enemyScale, e.state === 'purified' ? 0 : 1, dt);
  }
  for (const [of, b] of bodies) {
    if (seen.has(of)) continue;
    b.view.root.removeFromParent();
    bodies.delete(of);
    idle.push(b);
  }
  const hero = game.activeHero();
  ring.material.color.setHex(ELEMENT_COLOR[hero.element]);
  ring.position.set(hero.x, world.heightAt(hero.x, hero.z) + 0.06, hero.z);
}

const cam = params.get('cam')?.split(',').map(Number);

function placeCamera(): void {
  if (!fixedFocus) {
    const h = game.activeHero();
    const b = game.boss;
    if (b) focus.set(h.x + (b.x - h.x) * 0.35, 0.8, h.z + (b.z - h.z) * 0.35);
    else {
      const c = game.isletCenter(game.islet);
      focus.set(c.x, 0.6, c.z);
    }
  }
  const k = Number(params.get('zoom') ?? zoom * (game.boss ? 1.2 : 1));
  if (cam && cam.length >= 6) {
    camera.position.set(cam[0]!, cam[1]!, cam[2]!);
    camera.lookAt(cam[3]!, cam[4]!, cam[5]!);
  } else {
    camera.position.set(focus.x, focus.y + 18.5 * k, focus.z + 15.5 * k);
    camera.lookAt(focus);
  }
}

let mode = '';
let clock = 0;

function play(name: string): void {
  const set = MODES[name] ?? MODES.write!;
  mode = MODES[name] ? name : 'write';
  script = () => {};
  zoom = 1;
  fixedFocus = false;
  showAll = false;
  from = -1;
  now = 0;
  for (let i = 0; i < 5; i++) {
    getArchiveWorldDev(world)?.forceBloom(i, Number(params.get('bloom') ?? (i === 0 ? 1 : 0)));
  }
  world.setDawn?.(0);
  set();
  for (const b of bodies.values()) {
    b.view.root.removeFromParent();
    idle.push(b);
  }
  bodies.clear();
}

function simulate(dt: number): void {
  clock += dt;
  if (dt > 0) {
    from = now === 0 ? -1 : now;
    now += dt;
    for (const h of game.heroes) h.hp = h.maxHp;
    script(now);
    game.stepFixed(dt);
  }
  placeCamera();
  world.update(dt, focus);
  syncBodies(dt);
  views.sync(game, dt, clock);
  kitViews.sync(game, dt, clock);
  vfx.update(dt, camera);
}

function advance(seconds: number): void {
  const steps = Math.max(1, Math.round(seconds * 60));
  for (let i = 0; i < steps; i++) simulate(1 / 60);
  renderer.render(scene, camera);
}

const counts = (): Record<string, number> => ({
  geometries: renderer.info.memory.geometries,
  textures: renderer.info.memory.textures,
  children: scene.children.length,
});

const ready = ensureCreatures([...TEAM, ...SCRIBES, 'fernhop', 'reader'] as CreatureId[]);

const hooks = {
  modes: Object.keys(MODES),
  play,
  whenReady: () => ready,
  advance,
  simulate,
  render: () => renderer.render(scene, camera),
  metrics: () => ({ ...counts(), calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
  /** Draw calls and triangles of the two view roots alone. */
  ourMetrics(): Record<string, number> {
    const shown = scene.children.filter((c) => c.visible && c.name !== 'archive_views' && c.name !== 'kit_views');
    for (const c of shown) c.visible = false;
    renderer.render(scene, camera);
    const out = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    for (const c of shown) c.visible = true;
    return out;
  },
  /** Builds, draws and drops the views again and again: nothing may stay behind on the GPU. */
  leakTest(times = 8): Record<string, unknown> {
    const once = (): void => {
      const v = createArchiveViews(deps);
      const k = createKitViews(deps);
      for (let i = 0; i < 20; i++) {
        v.sync(game, 1 / 60, clock);
        k.sync(game, 1 / 60, clock);
      }
      renderer.render(scene, camera);
      v.dispose();
      k.dispose();
      renderer.render(scene, camera);
    };
    once();
    const before = counts();
    for (let i = 0; i < times; i++) once();
    const after = counts();
    return { before, after, ok: JSON.stringify(before) === JSON.stringify(after) };
  },
  get game(): Game {
    return game;
  },
  scene,
  camera,
  renderer,
};
(window as unknown as { __views: typeof hooks }).__views = hooks;

document.title = 'Sunken Archive — Stage Views';
if (params.get('ui') === '1') document.body.classList.add('ui');
play(params.get('view') ?? 'write');
const buttons = document.getElementById('modes')!;
for (const name of Object.keys(MODES)) {
  const b = document.createElement('button');
  b.textContent = name;
  b.className = name === mode ? 'on' : '';
  b.addEventListener('click', () => {
    play(name);
    for (const other of buttons.children) other.className = other === b ? 'on' : '';
  });
  buttons.appendChild(b);
}

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

void ready.then(() => {
  if (freeze !== null) {
    advance(freeze);
    return;
  }
  let last = performance.now();
  const frame = (t: number): void => {
    requestAnimationFrame(frame);
    simulate(Math.min(0.05, Math.max(0, (t - last) / 1000)));
    last = t;
    renderer.render(scene, camera);
  };
  requestAnimationFrame(frame);
});
