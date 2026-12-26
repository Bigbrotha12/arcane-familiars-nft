import * as THREE from 'three';
import type { CreatureId, CreatureView, TelegraphShape, TelegraphView, WorldView } from '../core/contracts.ts';
import { ELEMENT_COLOR } from '../core/contracts.ts';
import { createCreature, ensureCreatures, setCreatureLighting } from '../creatures/index.ts';
import type { EnemyState, HeroState } from '../game/entities.ts';
import { forestHazards } from '../game/forest/enemies.ts';
import type { BriarLine, DustPatch } from '../game/forest/enemies.ts';
import { FOREST_KITS, createForestKitState } from '../game/forest/kits.ts';
import type { MoonthiefBoss } from '../game/forest/moonthief.ts';
import type { BriarView, ForestRuleLike, HideView, Shade, ShadeKind, ShadePhase } from '../game/forest/shared.ts';
import { MOONTHIEF_TUNING } from '../game/forest/tuning-enemies.ts';
import { RULE_TUNING } from '../game/forest/tuning-rule.ts';
import { createSenses } from '../game/senses.ts';
import type { Game } from '../game/sim.ts';
import { PLAYABLES, TUNING } from '../game/tuning.ts';
import { createForestViews } from '../view/forest.ts';
import { createKitViews } from '../view/kits.ts';
import { createVfx } from '../vfx/index.ts';
import { FOREST_CURIO, FOREST_DOOR, FOREST_ECHO, FOREST_ISLET_DEFS, FOREST_SHADES } from '../world/forest/layout.ts';
import { createForestWorld, getForestWorldDev } from '../world/forest/world.ts';

/**
 * Every state of the forest's views with a small scripted game: views.html?stage=forest&view=<mode>.
 * Options: hero, quality, ui=1, freeze=<seconds>, bloom=0..1, cam=x,y,z,tx,ty,tz.
 */

const params = new URLSearchParams(location.search);
const quality: 'high' | 'low' = params.get('quality') === 'low' ? 'low' : 'high';
const mode = params.get('view') ?? 'shade';
const heroId = (params.get('hero') ?? 'cinderKit') as HeroState['id'];
const freeze = params.has('freeze') ? Math.max(0, Number(params.get('freeze')) || 0) : null;

const MODES = [
  'shade',
  'old',
  'resting',
  'enter',
  'hidden',
  'ambush',
  'sink',
  'searching',
  'fright',
  'gaze',
  'briars',
  'duskpaw',
  'lunadust',
  'briarfang',
  'search',
  'shadow',
  'moonfall',
  'dive',
  'wisps',
  'freed',
  'door',
  'jar',
  'well',
  'echo',
  'pounce',
  'lives',
  'motes',
  'moonbeam',
  'dream',
  'bramble',
  'howl',
];
const BOSS_MODES = ['search', 'shadow', 'moonfall', 'dive', 'wisps', 'freed'];
const START_MODES = ['door', 'echo', 'old'];

const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.1, 700);

const islet = BOSS_MODES.includes(mode) ? 4 : START_MODES.includes(mode) ? 0 : mode === 'well' ? 2 : 1;
const world = createForestWorld(quality) as WorldView & { setMoon(amount: number): void };
scene.add(world.root);
getForestWorldDev(world)?.forceBloom(islet, Number(params.get('bloom') ?? (islet === 0 ? 1 : 0)));
setCreatureLighting('forest');

const vfx = createVfx();
vfx.setGround((x, z) => world.heightAt(x, z));
scene.add(vfx.root);

const def = FOREST_ISLET_DEFS[islet]!;
const focus = new THREE.Vector3(def.x, 0, def.z);
let zoom = islet === 4 ? 1.2 : 1;
if (mode === 'door') focus.set(FOREST_DOOR.x - 1.5, 0, FOREST_DOOR.z + 3.5);
else if (mode === 'echo') focus.set(FOREST_ECHO.x, 0, FOREST_ECHO.z);
else if (mode === 'old') focus.set(FOREST_SHADES[0]!.x, 0, FOREST_SHADES[0]!.z);
else if (mode === 'jar') focus.set(FOREST_CURIO[0]!.x, 0.8, FOREST_CURIO[0]!.z);
else if (mode === 'well') focus.set(FOREST_CURIO[1]!.x, 0, FOREST_CURIO[1]!.z);
if (params.has('zoom')) zoom = Number(params.get('zoom'));
const cam = params.get('cam')?.split(',').map(Number);

function placeCamera(): void {
  if (cam && cam.length >= 6) {
    camera.position.set(cam[0]!, cam[1]!, cam[2]!);
    camera.lookAt(cam[3]!, cam[4]!, cam[5]!);
  } else {
    camera.position.set(focus.x, focus.y + 18.5 * zoom, focus.z + 15.5 * zoom);
    camera.lookAt(focus);
  }
}

// ---------------------------------------------------------------- the scripted game

const cx = focus.x;
const cz = focus.z;

function makeHero(id: HeroState['id'], index: number, x: number, z: number): HeroState {
  return {
    index,
    id,
    name: id,
    element: PLAYABLES[id].element,
    hp: 100,
    maxHp: 100,
    speed: 7,
    radius: 0.45,
    height: 1.5,
    x,
    y: 0,
    z,
    yaw: 0.5,
    active: index === 0,
    down: false,
    leapKind: null,
    leapT: 0,
    leapDur: 0,
    dashKind: null,
    dashT: 0,
    cooldowns: { q: 0, e: 0 },
    anim: { name: null, duration: 0, seq: 0 },
    carryIds: new Set(),
    dashHits: new Set(),
  } as unknown as HeroState;
}

function makeEnemy(id: number, wild: string, x: number, z: number): EnemyState {
  const cfg = TUNING.enemies[wild as keyof typeof TUNING.enemies] as { radius: number; height: number };
  const k = TUNING.visual.enemyScale;
  return {
    id,
    wild,
    x,
    y: 0,
    z,
    yaw: 0,
    radius: cfg.radius * k,
    height: cfg.height * k,
    hp: 100,
    maxHp: 100,
    state: 'idle',
    stateT: 0,
    stunT: 0,
    heroTauntT: 0,
    aiT: 0,
    attackKind: null,
    attackDir: 0,
    attackX: x,
    attackZ: z,
    attackT: 0,
    attackDur: 1,
    anim: { name: null, duration: 0, seq: 0 },
    wavering: false,
    elite: false,
    isBoss: false,
    frost: 0,
  } as unknown as EnemyState;
}

const hero = makeHero(heroId, 0, cx, cz + 1);
const heroes: HeroState[] = [hero];
const enemies: EnemyState[] = [];
const shades: Shade[] = [];
const briars: BriarView[] = [];
const hide: HideView = { state: 'seen', t: 0, charge: 0, shadeId: 0, x: 0, z: 0 };
const gaze = { state: 'idle' as 'idle' | 'follow' | 'lock', x: cx, z: cz, t: 0 };
const door = { state: 'awake' as 'awake' | 'dozing' | 'open', t: 0 };
const curio = {
  kind: null as string | null,
  x: 0,
  z: 0,
  islet: -1,
  prompt: '',
  progress: 0,
  used: false,
};
const rule = { shades, briars, hide, gaze, door, curio } as unknown as ForestRuleLike;
const kits = createForestKitState();
const projectiles: Record<string, unknown>[] = [];
let boss: MoonthiefBoss | null = null;
const game = {
  mode: 'playing',
  islet,
  time: 0,
  heroes,
  activeIndex: 0,
  enemies,
  assists: [],
  projectiles,
  fireZones: [],
  puddles: [],
  rule,
  forestKits: kits,
  senses: createSenses(),
  world,
  vfx,
  arenaRadius: 11,
  arenaCenterX: def.x,
  arenaCenterZ: def.z,
  events: [],
  boons: { has: () => false },
  get boss(): MoonthiefBoss | null {
    return boss;
  },
  activeHero: () => hero,
} as unknown as Game;

function addShade(x: number, z: number, kind: ShadeKind, state: ShadePhase = 'open', left = 1): Shade {
  const s: Shade = { id: shades.length + 1, x, z, radius: RULE_TUNING.shade.radius, kind, state, t: 1, left };
  shades.push(s);
  return s;
}

const marksOnGround = new Map<string, TelegraphView>();
/** A red warning while `p` is within 0..1. */
function warn(key: string, shape: TelegraphShape, p: number): void {
  let v = marksOnGround.get(key);
  if (p < 0 || p >= 1) {
    v?.destroy();
    marksOnGround.delete(key);
    return;
  }
  if (!v) {
    v = vfx.telegraph(shape, true);
    marksOnGround.set(key, v);
  }
  v.setProgress(p);
}

const at = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, world.heightAt(x, z) + y, z);
/** True in the one frame in which the clock passes `when`. */
let from = 0;
let now = 0;
const passes = (when: number): boolean => from < when && now >= when;

function lose(on: boolean): void {
  const l = game.senses.shade;
  if (on && l.left <= 0) l.since = 0;
  l.left = on ? Infinity : 0;
  l.quiet = true;
  l.x = hide.x;
  l.z = hide.z;
}

function hideFrom(start: number, t: number, shade: Shade, end = Infinity): void {
  const h = RULE_TUNING.hide;
  hide.shadeId = shade.id;
  if (t < start) hide.state = 'seen';
  else if (t < start + h.enterTime) hide.state = 'entering';
  else if (t < end) hide.state = 'hidden';
  else hide.state = 'lockout';
  hide.t = hide.state === 'entering' ? t - start : hide.state === 'hidden' ? t - start - h.enterTime : t - end;
  hide.charge = hide.state === 'hidden' ? Math.min(1, hide.t / 1.2) : 0;
  if (hide.state !== 'hidden') {
    hide.x = shade.x - 1.5;
    hide.z = shade.z + 0.9;
  }
  lose(hide.state === 'hidden');
}

function makeBoss(x: number, z: number): MoonthiefBoss {
  const k = TUNING.visual.enemyScale;
  const M = MOONTHIEF_TUNING;
  return {
    ...makeEnemy(900, 'duskpaw', x, z),
    wild: 'moonthief',
    isBoss: true,
    radius: M.radius * k,
    height: M.height * k,
    phase: 3,
    attackSeq: 1,
    search: { state: 'none', t: 0, dir: 0, half: M.search.half, range: M.search.range, caught: false },
    shadow: { x: x + 9, z: z - 1, dir: 0, alive: false, t: 0 },
    dive: { state: 'none', t: 0, x, z, radius: M.sink.radius },
    moon01: 1,
  } as unknown as MoonthiefBoss;
}

/** Sets the whole state for second `t` of the mode; `from` and `now` are the same clock. */
let script: (t: number, dt: number) => void = () => {};
let period = 6;

function setUp(): void {
  const S = RULE_TUNING.shade;
  if (mode === 'shade') {
    const a = addShade(cx - 3.2, cz - 0.4, 'combo');
    const b = addShade(cx + 2.4, cz - 1.4, 'dodge');
    hero.z = cz + 3;
    period = 9;
    script = (t) => {
      for (const [s, start, seconds] of [
        [a, 0.5, S.duration],
        [b, 1.6, S.duration],
      ] as const) {
        const u = t - start;
        s.state = u < 0 ? 'sinking' : u < S.openDelay ? 'opening' : 'open';
        s.t = u < 0 ? S.sinkTime : u < S.openDelay ? u : u - S.openDelay;
        s.left = Math.max(0, 1 - Math.max(0, u - S.openDelay) / seconds);
      }
    };
  } else if (mode === 'old' || mode === 'resting') {
    const a = addShade(mode === 'old' ? cx : cx - 2.6, cz, 'old');
    const b = mode === 'old' ? null : addShade(cx + 2.8, cz, 'old', 'resting', 0);
    hero.x = cx + 0.4;
    hero.z = cz + 3.4;
    period = 12;
    script = (t) => {
      a.t = t + 1;
      if (b) {
        b.t = t;
        b.left = t / 12;
      }
    };
  } else if (mode === 'enter' || mode === 'hidden') {
    const a = addShade(cx, cz, 'combo', 'open', 0.7);
    enemies.push(makeEnemy(11, 'duskpaw', cx + 3.8, cz - 1.6), makeEnemy(12, 'briarfang', cx - 4.4, cz - 0.6));
    period = mode === 'enter' ? 1.6 : 4.2;
    script = (t) => {
      const walk = Math.min(1, t / 0.5);
      hero.x = a.x - 2.6 + 2.6 * walk;
      hero.z = a.z + 1.6 - 1.6 * walk;
      hero.yaw = 2 - walk * 1.4;
      hideFrom(0.3, t, a, 3.6);
    };
  } else if (mode === 'ambush') {
    const a = addShade(cx - 1.6, cz + 0.6, 'combo', 'open', 0.7);
    const e = makeEnemy(11, 'duskpaw', cx + 1.4, cz - 0.6);
    const f = makeEnemy(12, 'lunadust', cx + 3.2, cz + 0.4);
    enemies.push(e, f);
    const weak = params.get('charge') === '0';
    const hit = weak ? 0.5 : 1.6;
    period = 3.4;
    script = (t) => {
      hero.x = a.x + (t >= hit ? 1.4 : 0);
      hero.z = a.z - (t >= hit ? 0.5 : 0);
      hero.yaw = Math.atan2(e.x - hero.x, e.z - hero.z);
      a.state = t < hit ? 'open' : t < hit + S.burstTime ? 'burst' : 'sinking';
      a.t = t < hit ? 1 + t : t < hit + S.burstTime ? t - hit : S.sinkTime;
      hideFrom(-0.2, t, a, hit);
      for (const x of enemies) {
        x.state = t >= hit && t < hit + 1 ? 'stunned' : 'idle';
        x.stunT = Math.max(0, hit + 1 - t);
      }
      if (passes(hit)) {
        vfx.burst('shadeBurst', at(a.x, 0.3, a.z), { radius: a.radius });
        vfx.burst('shadeBurst', at(e.x, 0.7, e.z), {
          radius: RULE_TUNING.ambush.splashRadius,
          dir: hero.yaw,
          scale: weak ? 0.72 : 1,
        });
      }
    };
  } else if (mode === 'sink') {
    const a = addShade(cx, cz, 'combo');
    period = 1.6;
    hero.z = cz + 3.4;
    script = (t) => {
      a.state = t < 0.5 ? 'open' : 'sinking';
      a.t = t < 0.5 ? 1 : t - 0.5;
      a.left = 0.02;
    };
  } else if (mode === 'searching') {
    const a = addShade(cx, cz + 0.5, 'combo', 'open', 0.8);
    enemies.push(
      makeEnemy(11, 'duskpaw', cx + 3.4, cz - 0.6),
      makeEnemy(12, 'briarfang', cx - 3.8, cz - 1),
      makeEnemy(13, 'lunadust', cx + 0.4, cz - 3)
    );
    script = (t) => {
      hero.x = a.x;
      hero.z = a.z;
      hideFrom(-0.2, t, a);
      hide.x = a.x - 1.8;
      game.senses.shade.since = t;
    };
  } else if (mode === 'fright') {
    const a = addShade(cx - 4, cz, 'combo', 'burst');
    ['duskpaw', 'lunadust', 'briarfang'].forEach((w, i) => enemies.push(makeEnemy(11 + i, w, cx - 2 + i * 2.4, cz)));
    period = 1.6;
    script = (t) => {
      a.t = t;
      a.state = t < 0.5 ? 'burst' : 'sinking';
      for (const e of enemies) {
        e.state = t > 0.02 && t < 1.05 ? 'stunned' : 'idle';
        e.stunT = 1;
      }
    };
  } else if (mode === 'gaze' || mode === 'briars') {
    addShade(cx + 2.6, cz + 0.6, 'combo', 'open', 0.6);
    const G = RULE_TUNING.gaze;
    const follow = mode === 'gaze' ? 2 : 0.4;
    period = follow + G.warnTime + G.witherTime + 0.6;
    script = (t) => {
      const lockAt = follow;
      const burstAt = follow + G.warnTime;
      const u = Math.min(t, follow);
      gaze.x = cx - 1.6 + u * 0.8;
      gaze.z = cz + Math.sin(u * 1.4) * 0.8;
      hero.x = gaze.x + 0.7;
      hero.z = gaze.z + 0.5;
      gaze.state = t < lockAt ? 'follow' : t < burstAt ? 'lock' : 'idle';
      gaze.t = t < lockAt ? t : t - lockAt;
      briars.length = 0;
      warn('gaze', { kind: 'circle', x: gaze.x, z: gaze.z, radius: G.radius }, (t - lockAt) / G.warnTime);
      if (t >= lockAt && t < burstAt + G.witherTime) {
        const bursting = t >= burstAt;
        briars.push({
          id: 1,
          x: gaze.x,
          z: gaze.z,
          radius: G.radius,
          state: bursting ? 'burst' : 'warn',
          t: bursting ? t - burstAt : t - lockAt,
          warn: G.warnTime,
        });
      }
      if (passes(burstAt)) vfx.burst('briarBurst', at(gaze.x, 0.1, gaze.z), { radius: G.radius });
    };
  } else if (mode === 'duskpaw') {
    const e = makeEnemy(11, 'duskpaw', cx - 3, cz);
    enemies.push(e);
    hero.x = cx + 2;
    period = 3.4;
    script = (t) => {
      const sunk = t > 0.8 && t < 2.6;
      e.y = sunk ? -2 : 0;
      e.x = cx - 3 + (sunk ? (t - 0.8) * 2.4 : t >= 2.6 ? 4.3 : 0);
      e.z = cz - (sunk ? Math.sin((t - 0.8) * 1.7) * 1.6 : 0);
    };
  } else if (mode === 'lunadust') {
    const e = makeEnemy(11, 'lunadust', cx - 2.6, cz - 2.4);
    enemies.push(e);
    addShade(cx + 3.4, cz - 1, 'combo', 'open', 0.7);
    const T = TUNING.enemies.lunadust;
    period = 5.5;
    script = (t) => {
      e.state = t < T.dustTelegraph ? 'telegraph' : 'idle';
      e.attackX = cx;
      e.attackZ = cz + 0.6;
      warn('dust', { kind: 'circle', x: cx, z: cz + 0.6, radius: T.dustRadius }, t / T.dustTelegraph);
      const dust = forestHazards(game).dust as DustPatch[];
      dust.length = 0;
      const u = t - T.dustTelegraph;
      if (u >= 0)
        dust.push({ active: u < T.dustTime, x: cx, z: cz + 0.6, radius: T.dustRadius, t: u, dur: T.dustTime });
      if (passes(T.dustTelegraph)) vfx.burst('moonDust', at(cx, 0.4, cz + 0.6), { radius: T.dustRadius });
    };
  } else if (mode === 'briarfang') {
    const e = makeEnemy(11, 'briarfang', cx - 3.6, cz - 0.6);
    enemies.push(e);
    const T = TUNING.enemies.briarfang;
    period = T.lineTelegraph + T.briarTime + 0.5;
    const dir = 1.35;
    hero.x = cx + 1;
    script = (t) => {
      const u = t - T.lineTelegraph;
      e.state = u < 0 ? 'telegraph' : 'idle';
      e.attackKind = 'briars' as never;
      e.attackDir = dir;
      e.yaw = dir;
      e.attackT = t;
      e.attackDur = T.lineTelegraph;
      const run = u < 0 ? 0 : Math.min(1, u / 0.35) * T.lineLength;
      e.x = cx - 3.6 + Math.sin(dir) * run;
      e.z = cz - 0.6 + Math.cos(dir) * run;
      const line = { x: cx - 3.6, z: cz - 0.6, dir, length: T.lineLength, width: T.lineWidth };
      warn('line', { kind: 'line', ...line }, t / T.lineTelegraph);
      const list = forestHazards(game).briars as BriarLine[];
      list.length = 0;
      if (u >= 0) list.push({ active: u < T.briarTime, ...line, t: u, dur: T.briarTime, ownerId: 11 });
      if (passes(T.lineTelegraph)) {
        for (let k = 1; k < T.lineLength; k += 2) {
          const p = at(line.x + Math.sin(dir) * k, 0.1, line.z + Math.cos(dir) * k);
          vfx.burst('briarBurst', p, { radius: T.lineWidth / 2 });
        }
      }
    };
  } else if (BOSS_MODES.includes(mode)) {
    setUpBoss();
  } else if (mode === 'door') {
    const s = FOREST_SHADES[0]!;
    const a = addShade(s.x, s.z, 'old');
    period = 6;
    script = (t) => {
      const walk = Math.min(1, t / 1.6);
      hero.x = s.x - 4 * (1 - walk);
      hero.z = s.z + 2.5 * (1 - walk);
      hero.yaw = 2.2;
      hideFrom(1.6, t, a, 4);
      door.state = t < 1.8 ? 'awake' : t < 2.8 ? 'dozing' : 'open';
      door.t = t < 1.8 ? t : t < 2.8 ? t - 1.8 : t - 2.8;
    };
  } else if (mode === 'jar' || mode === 'well') {
    curio.kind = mode === 'jar' ? 'fireflyJar' : 'moonWell';
    const c = FOREST_CURIO[mode === 'jar' ? 0 : 1]!;
    curio.x = c.x;
    curio.z = c.z;
    curio.islet = c.islet;
    hero.x = c.x + 1.9;
    hero.z = c.z + 1.6;
    hero.yaw = -2.3;
    period = 8;
    script = (t) => {
      curio.progress = Math.max(0, Math.min(1, (t - 2) / 1.1));
      curio.used = t > 3.1;
      if (curio.used) curio.progress = 0;
    };
  } else if (mode === 'echo') {
    hero.x = cx + 1.6;
    hero.z = cz + 1.5;
    hero.yaw = -2.4;
  } else {
    setUpKit();
  }
}

function setUpBoss(): void {
  const M = MOONTHIEF_TUNING;
  const b = makeBoss(cx - 2, cz - 3);
  boss = b;
  enemies.push(b);
  hero.x = cx + 3;
  hero.z = cz + 3;
  if (mode === 'search' || mode === 'shadow') {
    addShade(cx + 3, cz + 3, 'search');
    addShade(cx - 5, cz + 2.4, 'search');
    period = M.search.liftTime + M.search.sweepTime + 0.6;
    b.shadow.x = cx + 6;
    b.shadow.z = cz - 1;
    script = (t) => {
      const u = t - M.search.liftTime;
      b.search.state = u < 0 ? 'lift' : u < M.search.sweepTime ? 'sweep' : 'none';
      b.search.t = u < 0 ? t : u;
      b.search.dir = 2.6 - Math.max(0, u) * M.search.turnSpeed;
      b.yaw = b.search.dir;
      b.shadow.alive = mode === 'shadow' && t > 0.1 && u < M.search.sweepTime - 1;
      b.shadow.t = b.shadow.alive ? t - 0.1 : 0;
      b.shadow.dir = -1 + Math.max(0, u) * M.search.turnSpeed;
      hideFrom(0.6, t, shades[0]!);
    };
  } else if (mode === 'moonfall') {
    const F = M.moonfall;
    period = F.stun + F.returnTime + 1.2;
    b.yaw = 0.5;
    script = (t) => {
      const u = t - 0.4;
      b.state = (u >= 0 && u < F.stun ? 'stunned' : 'idle') as never;
      b.moon01 = u < 0 ? 1 : u < F.stun ? 0 : Math.min(1, (u - F.stun) / F.returnTime + 0.001);
      if (passes(0.4)) {
        vfx.burst('lightBurst', at(b.x, b.height * 0.8, b.z), { radius: 4.5, color: 0xeef2ff });
        vfx.burst('moonDust', at(b.x, 0.3, b.z), { radius: 4 });
      }
    };
  } else if (mode === 'dive') {
    const D = M.sink;
    period = 3.2;
    script = (t) => {
      const u = t - 0.4;
      const rising = u >= D.sinkTime && u < D.sinkTime + D.showTime;
      b.dive.state = u < 0 ? 'none' : u < D.sinkTime ? 'sink' : rising ? 'rise' : 'none';
      b.dive.t = u < D.sinkTime ? Math.max(0, u) : u - D.sinkTime;
      b.dive.x = hero.x - 1.4;
      b.dive.z = hero.z - 1.2;
      b.y = b.dive.state === 'none' ? 0 : -b.height * 1.1 * Math.min(1, u / D.sinkTime);
      b.x = u >= D.sinkTime ? b.dive.x : cx - 2;
      b.z = u >= D.sinkTime ? b.dive.z : cz - 3;
      warn('rise', { kind: 'circle', x: b.dive.x, z: b.dive.z, radius: D.radius }, rising ? b.dive.t / D.showTime : -1);
    };
  } else if (mode === 'wisps') {
    for (let i = 0; i < 3; i++)
      projectiles.push({ id: 5 + i, source: 'wisp', element: 'light', owner: 'enemy', dead: false });
    for (const p of projectiles) p.view = vfx.projectile('light', (p.radius = 0.42));
    script = (t) => {
      projectiles.forEach((p, i) => {
        const a = t * 1.1 + i * 2.1;
        p.x = cx + 1 + Math.sin(a) * 3.4;
        p.z = cz + Math.cos(a) * 3.4;
        p.y = 0.9;
        p.vx = Math.cos(a) * 3.6;
        p.vz = -Math.sin(a) * 3.6;
        (p.view as ReturnType<typeof vfx.projectile>).setPosition(p.x as number, 0.9, p.z as number);
      });
    };
  } else {
    period = 9;
    script = (t) => {
      b.state = (t > 0.5 ? 'purified' : 'idle') as never;
    };
  }
}

function setUpKit(): void {
  const K = FOREST_KITS;
  const foes = (): void => {
    enemies.push(makeEnemy(11, 'duskpaw', cx + 1.2, cz - 1.6), makeEnemy(12, 'lunadust', cx + 2.8, cz - 0.4));
  };
  hero.x = cx - 1.6;
  hero.yaw = 1.8;
  foes();
  if (mode === 'pounce') {
    const from2 = { x: cx - 3, z: cz + 1.4 };
    period = 3.2;
    script = (t) => {
      const u = Math.max(0, Math.min(1, (t - 0.4) / K.duskPounce.airtime));
      hero.x = from2.x + 4.4 * u;
      hero.z = from2.z - 2.4 * u;
      hero.y = Math.sin(u * Math.PI) * K.duskPounce.height;
      const left = 0.4 + K.duskPounce.shadeTime - t;
      kits.dusks.length = 0;
      if (t > 0.4 && left > 0)
        kits.dusks.push({ ...from2, radius: K.duskPounce.shadeRadius, remaining: left, view: null });
      if (passes(0.4)) vfx.burst('shadeBurst', at(from2.x, 0.3, from2.z), { radius: K.duskPounce.shadeRadius });
      if (passes(0.72))
        vfx.burst('shadeBurst', at(hero.x, 0.7, hero.z), { radius: K.duskPounce.radius, dir: 1.8, scale: 0.8 });
    };
  } else if (mode === 'lives') {
    period = 5;
    script = (t) => {
      const saved = t > 3;
      kits.lives.length = 0;
      if (t > 0.2 && !saved) kits.lives.push({ heroIndex: 0, remaining: K.nineLives.duration - (t - 0.2), castId: 1 });
      if (passes(3)) vfx.burst('shadeBurst', at(hero.x, 0.7, hero.z), { radius: 1.6 });
    };
  } else if (mode === 'motes') {
    const views: Record<number, ReturnType<typeof vfx.projectile>> = {};
    period = 1.2;
    script = (t) => {
      projectiles.length = 0;
      for (let i = 0; i < 2; i++) {
        const u = (t - 0.1 - i * 0.06) / 0.5;
        if (u < 0 || u > 1) {
          views[i]?.destroy(u > 1);
          delete views[i];
          continue;
        }
        const x = hero.x + (enemies[i]!.x - hero.x) * u;
        const z = hero.z + (enemies[i]!.z - hero.z) * u + Math.sin(u * Math.PI) * (i ? 1.4 : -1.4);
        (views[i] ??= vfx.projectile('light', 0.25)).setPosition(x, 0.9, z);
        projectiles.push({
          id: i,
          source: 'bolt',
          owner: 'hero',
          ownerId: null,
          element: 'light',
          x,
          y: 0.9,
          z,
          vx: 12,
          vz: -3,
          radius: 0.25,
          dead: false,
        });
      }
    };
  } else if (mode === 'moonbeam') {
    script = (t) => {
      kits.beams.length = 0;
      const left = 0.3 + K.moonbeam.duration - t;
      if (t > 0.3 && left > 0) {
        const x = cx + 0.4 + t * 0.5;
        kits.beams.push({
          heroIndex: 0,
          x,
          z: cz - 1.2,
          radius: K.moonbeam.radius,
          remaining: left,
          tickT: 0,
          castId: 1,
        });
      }
    };
    period = 3;
  } else if (mode === 'dream') {
    period = 3.4;
    script = (t) => {
      kits.sleepers.length = 0;
      if (passes(0.3)) vfx.burst('moonDust', at(cx + 2, 0.4, cz - 1), { radius: K.dreamDust.radius });
      const left = 0.3 + K.dreamDust.sleep - t;
      for (const e of enemies) {
        e.state = t > 0.3 && left > 0 ? 'stunned' : 'idle';
        if (t > 0.3 && left > 0) kits.sleepers.push({ enemyId: e.id, remaining: left, stunBefore: 0 });
      }
    };
  } else if (mode === 'bramble') {
    const a = { x: cx - 3.4, z: cz + 1 };
    const b = { x: cx + 2.4, z: cz - 0.6 };
    period = 3.6;
    script = (t) => {
      const u = Math.max(0, Math.min(1, (t - 0.3) / 0.33));
      hero.x = a.x + (b.x - a.x) * u;
      hero.z = a.z + (b.z - a.z) * u;
      kits.strips.length = 0;
      const left = 0.63 + K.brambleRun.briarTime - t;
      if (t > 0.3 && left > 0) {
        kits.strips.push({
          heroIndex: 0,
          x0: a.x,
          z0: a.z,
          x1: hero.x,
          z1: hero.z,
          radius: K.brambleRun.briarRadius,
          growing: u < 1,
          remaining: Math.min(K.brambleRun.briarTime, left),
          tickT: 0,
          castId: 1,
          rooted: new Set(),
          view: null,
        });
      }
    };
  } else if (mode === 'howl') {
    period = 5.6;
    script = (t) => {
      kits.howlT = t > 0.3 ? Math.max(0, K.packHowl.duration - (t - 0.3)) : 0;
    };
  }
}

setUp();

// ---------------------------------------------------------------- bodies, drawn as the game draws them

const bodies: { view: CreatureView; of: HeroState | EnemyState; scale: number; hero: boolean }[] = [];
const ids = Array.from(new Set<CreatureId>([heroId as CreatureId, ...enemies.map((e) => e.wild as CreatureId)]));
const ready = ensureCreatures(ids).then(() => {
  for (const h of heroes) {
    bodies.push({ view: createCreature(h.id as CreatureId), of: h, scale: PLAYABLES[h.id].viewScale, hero: true });
  }
  for (const e of enemies) {
    const view = createCreature(e.wild as CreatureId);
    bodies.push({ view, of: e, scale: TUNING.visual.enemyScale, hero: false });
  }
  for (const b of bodies) scene.add(b.view.root);
});

const ring = new THREE.Mesh(
  new THREE.RingGeometry(0.88, 1, 40),
  new THREE.MeshBasicMaterial({
    color: ELEMENT_COLOR[hero.element],
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
  })
);
ring.rotation.x = -Math.PI / 2;
scene.add(ring);

function syncBodies(dt: number): void {
  for (const b of bodies) {
    const { root } = b.view;
    root.position.set(0, 0, 0);
    root.rotation.y = 0;
    root.scale.setScalar(1);
    root.updateMatrixWorld(true);
    b.view.setOutline(null);
    b.view.setBlight(b.hero || ((b.of as EnemyState).state as string) === 'purified' ? 0 : 1);
    b.view.update(dt);
    root.position.set(b.of.x, world.heightAt(b.of.x, b.of.z) + b.of.y, b.of.z);
    root.rotation.y = b.of.yaw;
    root.scale.setScalar(b.scale);
    if (!b.hero && (b.of as EnemyState).wild === 'lunadust') root.position.y += 0.35;
  }
  ring.position.set(hero.x, world.heightAt(hero.x, hero.z) + 0.06, hero.z);
}

const deps = { scene, world, quality };
const views = createForestViews(deps);
const kitViews = createKitViews(deps);

let clock = 0;
function simulate(dt: number): void {
  clock += dt;
  (game as { time: number }).time = clock;
  from = now;
  now = clock % period;
  if (now < from) from = -1;
  if (dt > 0) script(now, dt);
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

const hooks = {
  mode,
  whenReady: () => ready,
  advance,
  simulate,
  render: () => renderer.render(scene, camera),
  metrics: () => ({ ...counts(), calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
  /** Draw calls and triangles of the two view roots alone. */
  ourMetrics(): Record<string, number> {
    const shown = scene.children.filter((c) => c.visible && c.name !== 'forest_views' && c.name !== 'kit_views');
    for (const c of shown) c.visible = false;
    renderer.render(scene, camera);
    const out = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    for (const c of shown) c.visible = true;
    return out;
  },
  /** Builds, draws and drops the views again and again: nothing may stay behind on the GPU. */
  leakTest(times = 8): Record<string, unknown> {
    const once = (): void => {
      const v = createForestViews(deps);
      const k = createKitViews(deps);
      for (let i = 0; i < 20; i++) {
        syncBodies(1 / 60);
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
  game,
  scene,
  camera,
  renderer,
};
(window as unknown as { __views: typeof hooks }).__views = hooks;

document.title = 'Moonlit Forest — Stage Views';
if (params.get('ui') === '1') document.body.classList.add('ui');
const buttons = document.getElementById('modes')!;
for (const name of MODES) {
  const b = document.createElement('button');
  b.textContent = name;
  b.className = name === mode ? 'on' : '';
  b.addEventListener('click', () => {
    const next = new URLSearchParams(location.search);
    next.set('view', name);
    next.delete('freeze');
    location.search = next.toString();
  });
  buttons.appendChild(b);
}

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});
camera.updateProjectionMatrix();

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
