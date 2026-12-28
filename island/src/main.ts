import {
  Vector3,
  Group,
  Mesh,
  OctahedronGeometry,
  RingGeometry,
  CircleGeometry,
  CylinderGeometry,
  BoxGeometry,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  Points,
  ShaderMaterial,
  MeshStandardMaterial,
  MeshBasicMaterial,
  MeshLambertMaterial,
  BackSide,
  DoubleSide,
  AdditiveBlending,
  type Texture,
} from 'three';
import type { CreatureId, CreatureView, AudioSystem, PlayableId, StageId, WildId } from './core/contracts.ts';
import { ELEMENT_COLOR } from './core/contracts.ts';
import { loadCreatures, ensureCreatures, createCreature, setCreatureLighting } from './creatures/index.ts';
import { createWorld, createWorldHost } from './world/index.ts';
import type { StageDef } from './game/stages/types.ts';
import type { StageViews, ViewDeps } from './view/common.ts';
import type { CrystalStair } from './view/stair.ts';
import { createStage } from './stage/index.ts';
import { frameIsDue } from './stage/resolution.ts';
import { createVfx } from './vfx/index.ts';
import { createAudio } from './audio/index.ts';
import { createUi, type UiWithControls } from './ui/index.ts';
import { RunFlow } from './game/run.ts';
import { InputManager } from './game/input.ts';
import { createInputFrame } from './game/entities.ts';
import type { InputFrame } from './game/entities.ts';
import { FIXED_DT, HERO_ORDER, PLAYABLE_ORDER, PLAYABLES, TITLE_ORBIT_SPEED, TUNING } from './game/tuning.ts';
import { SAVE_HASH } from './game/save-code.ts';
import { parseVisit } from './game/team-card.ts';
import { isPlayableTeam, isStageId, loadSave } from './game/save.ts';
import { isStageReleased, releasedNextStage, stageById } from './game/stages/index.ts';
import { mulberry32, wrapAngle } from './game/util.ts';
import { allyColor, allyHoverY } from './game/assist.ts';
import { burstPool, getEmberRule, hardenPool } from './game/ember/shared.ts';
import { getFrostRule } from './game/frost/shared.ts';
import { damageEnemy, damageHero, downHero, reviveLongestDown } from './game/combat.ts';
import { purifyEnemy } from './game/heroes.ts';
import { heroUnderground } from './game/caves/kits.ts';
import { enemyUnderground } from './game/caves/enemies.ts';
import { TitleScene, selectTitleArea } from './game/title-scene.ts';
import { createTitleProps, type TitleProps } from './vfx/title-props.ts';
import { TITLE_FRIEND_STAGES, createTitleFriends, type TitleFriends } from './game/title-friends.ts';
import { FOREST_LANDMARKS } from './world/forest/layout.ts';

const params = new URLSearchParams(location.search);
const seedParam = params.get('seed');
const seed =
  seedParam !== null && seedParam !== '' && Number.isFinite(Number(seedParam))
    ? Number(seedParam) >>> 0
    : (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
const autoplay = params.get('autoplay') === '1';
const skipParam = params.get('skip');
const skipTo =
  skipParam !== null && skipParam !== '' && Number.isFinite(Number(skipParam))
    ? Math.max(0, Math.min(4, Math.floor(Number(skipParam))))
    : null;
const stageParam = params.get('stage');
const bootStage: StageId =
  isStageId(stageParam) && (import.meta.env.DEV || isStageReleased(stageParam)) ? stageParam : 'meadow';
/** `?second=1`: the stage as it is in the second journey. */
const bootSecond = params.get('second') === '1' && import.meta.env.DEV;
const forceStory = params.get('story') === '1';
const teamParam = params.get('team');
const urlTeamRaw = teamParam
  ? teamParam
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean)
  : null;
/** A save that came along in a link. It leaves the address, so a reload does not offer it again. */
const incoming = location.hash.startsWith(SAVE_HASH) ? location.hash : undefined;
if (incoming) history.replaceState(null, '', location.pathname + location.search);
window.addEventListener('hashchange', () => {
  if (location.hash.startsWith(SAVE_HASH)) location.reload();
});
/** A friend's team that came along in a visit link. */
const visitor = parseVisit(params.get('visit'));
const titleCast: readonly PlayableId[] = visitor?.team ?? HERO_ORDER;
const urlTeam: PlayableId[] | undefined = urlTeamRaw && isPlayableTeam(urlTeamRaw) ? urlTeamRaw : undefined;

const canvas = document.getElementById('game') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLElement;
const loadingEl = document.getElementById('loading');

const save = loadSave();
const quality = save.settings.quality;
const stage = createStage(canvas, quality);
const world = createWorldHost(stage.scene, createWorld(quality));
const vfx = createVfx();
const audio = createAudio();
const audioEngine = audio as unknown as AudioSystem & { isRunning(): boolean; setTouchMode(on: boolean): void };
const ui: UiWithControls = createUi(uiRoot);
ui.setVisitor(visitor);
vfx.setGround((x, z) => world.heightAt(x, z));
stage.scene.add(vfx.root);

const input = new InputManager(document, window);
input.setTouchMode(ui.controls.isTouchMode());
audioEngine.setTouchMode(ui.controls.isTouchMode());
let suppressPauseUntil = 0;
ui.controls.onTouchModeChange = (touch) => {
  input.setTouchMode(touch);
  audioEngine.setTouchMode(touch);
};
ui.controls.onControl = (event) => {
  switch (event.control) {
    case 'stick':
      input.setStick(
        event.phase === 'up' || event.phase === 'cancel' ? 0 : (event.x ?? 0),
        event.phase === 'up' || event.phase === 'cancel' ? 0 : (event.z ?? 0)
      );
      break;
    case 'attack':
      if (event.phase === 'down') input.touchDown('attack');
      else if (event.phase === 'move') input.setTouchAim(event.x ?? 0, event.z ?? 0);
      else input.touchUp('attack');
      break;
    case 'tame':
      input.setTameHeld(event.phase === 'down' || event.phase === 'move');
      break;
    case 'dodge':
      if (event.phase === 'down') input.touchDown('dodge');
      break;
    case 'q':
      if (event.phase === 'down') input.touchDown('q');
      break;
    case 'e':
      if (event.phase === 'down') input.touchDown('e');
      break;
    case 'swap':
      if (event.phase === 'down') input.touchDown('swap');
      break;
    case 'pause':
      if (event.phase === 'down') input.touchDown('pause');
      break;
    case 'pickHero':
      if (event.phase === 'down' && typeof event.slot === 'number') input.pickSlot(event.slot);
      break;
  }
};
ui.controls.onPortraitPause = () => {
  run?.requestPause();
};
ui.controls.onAttemptFullscreen = () => {
  suppressPauseUntil = performance.now() + 1400;
  void (async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    } catch {
      /* refused by browser policy */
    }
    try {
      const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      if (orientation?.lock) await orientation.lock('landscape');
    } catch {
      /* unsupported on iOS */
    }
  })();
};
const frame = createInputFrame();
let run: RunFlow | null = null;

// --- creature view management ---
interface EnemyViewEntry {
  view: CreatureView;
  baseScale: number;
  lastAnimSeq: number;
  lastFlashSeq: number;
  lastHitSeq: number;
  squashT: number;
  squashDur: number;
  squashDirX: number;
  squashDirZ: number;
  squashStrength: number;
  blight: number;
  gloom: number;
  dying: boolean;
  dyingT: number;
  dyingDur: number;
  dyingKind: 'dead' | 'tamed';
  playStart: boolean;
}

interface AssistViewEntry {
  view: CreatureView;
  ring: Mesh;
  lastAnimSeq: number;
  lastFlashSeq: number;
}

const heroViews = new Map<PlayableId, CreatureView>();
const heroLastAnim = new Map<PlayableId, number>();
const heroLastFlash = new Map<PlayableId, number>();
let heroRing: Mesh | null = null;
let heroRingMat: MeshBasicMaterial | null = null;
const heroRingGeo = new RingGeometry(0.72, 1.0, 36);
const enemyViews = new Map<number, EnemyViewEntry>();
const assistViews = new Map<number, AssistViewEntry>();
const goneById = new Map<number, { kind: 'dead' | 'tamed'; x: number; z: number; yaw: number }>();

interface CrystalView {
  group: Group;
  shards: Group;
  ring: Mesh;
  lastFlash: number;
  phase: number;
  radius: number;
}
const crystalViews = new Map<number, CrystalView>();
const dropViews = new Map<number, { mesh: Mesh; heal: boolean }>();
const shardGeo = new OctahedronGeometry(1, 0);
const crystalRingGeo = new RingGeometry(0.72, 1.0, 28);
const assistRingGeo = new RingGeometry(0.76, 1.0, 32);
const crystalOutlineMat = new MeshBasicMaterial({ color: 0x1e1b4b, side: BackSide });
const crystalMats = {
  heal: new MeshStandardMaterial({
    color: 0x7ef7e6,
    emissive: 0x14b8a6,
    emissiveIntensity: 1.25,
    roughness: 0.22,
    metalness: 0.08,
    flatShading: true,
  }),
  mote: new MeshStandardMaterial({
    color: 0xffe28a,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.25,
    roughness: 0.22,
    metalness: 0.08,
    flatShading: true,
  }),
};
const crystalRingMats = {
  heal: new MeshBasicMaterial({
    color: 0x5ff5e4,
    transparent: true,
    opacity: 0.55,
    side: DoubleSide,
    depthWrite: false,
    blending: AdditiveBlending,
  }),
  mote: new MeshBasicMaterial({
    color: 0xffd76a,
    transparent: true,
    opacity: 0.55,
    side: DoubleSide,
    depthWrite: false,
    blending: AdditiveBlending,
  }),
};
const dropMats = {
  heal: new MeshBasicMaterial({ color: 0x8ffff0 }),
  mote: new MeshBasicMaterial({ color: 0xffe28a }),
};

function makeCrystalView(kind: 'heal' | 'mote', phase: number, radius: number): CrystalView {
  const group = new Group();
  const shards = new Group();
  const mat = crystalMats[kind];
  const addShard = (sx: number, sy: number, sz: number, px: number, py: number, pz: number, rz: number) => {
    const main = new Mesh(shardGeo, mat);
    main.scale.set(sx, sy, sz);
    main.position.set(px, py, pz);
    main.rotation.z = rz;
    const outline = new Mesh(shardGeo, crystalOutlineMat);
    outline.scale.set(sx * 1.16 + 0.02, sy * 1.12 + 0.02, sz * 1.16 + 0.02);
    outline.position.copy(main.position);
    outline.rotation.z = rz;
    shards.add(outline);
    shards.add(main);
  };
  addShard(0.24, 0.5, 0.24, 0, 0.5, 0, 0.12);
  addShard(0.16, 0.34, 0.16, -0.25, 0.28, 0.05, 0.42);
  addShard(0.14, 0.3, 0.14, 0.23, 0.25, -0.04, -0.36);
  group.add(shards);
  const ring = new Mesh(crystalRingGeo, crystalRingMats[kind]);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  const rs = radius * 1.9;
  ring.scale.set(rs, rs, rs);
  group.add(ring);
  return { group, shards, ring, lastFlash: 0, phase, radius };
}

function clearPickupViews(): void {
  for (const v of crystalViews.values()) stage.scene.remove(v.group);
  crystalViews.clear();
  for (const v of dropViews.values()) stage.scene.remove(v.mesh);
  dropViews.clear();
}

function syncPickupViews(game: NonNullable<RunFlow['game']>, realDt: number, time: number): void {
  const seen = new Set<number>();
  for (const c of game.crystals) {
    seen.add(c.id);
    let cv = crystalViews.get(c.id);
    if (!cv) {
      cv = makeCrystalView(c.kind, c.phase, c.radius);
      stage.scene.add(cv.group);
      crystalViews.set(c.id, cv);
    }
    cv.group.position.set(c.x, world.heightAt(c.x, c.z), c.z);
    cv.group.visible = c.alive;
    if (!c.alive) continue;
    cv.shards.rotation.y += realDt * (0.75 + (c.phase % 0.4));
    cv.shards.position.y = 0.02 + Math.sin(time * 2.1 + c.phase) * 0.09;
    if (c.flashSeq !== cv.lastFlash) {
      cv.lastFlash = c.flashSeq;
      cv.group.scale.setScalar(1.22);
    } else if (cv.group.scale.x > 1.001) {
      cv.group.scale.setScalar(Math.max(1, cv.group.scale.x - realDt * 2.6));
    }
    const pulse = cv.group.scale.x;
    const ringPulse = rsPulse(time, c.phase, pulse);
    cv.ring.scale.set(cv.radius * 1.9 * ringPulse, cv.radius * 1.9 * ringPulse, 1);
  }
  for (const [id, cv] of crystalViews) {
    if (!seen.has(id)) {
      stage.scene.remove(cv.group);
      crystalViews.delete(id);
    }
  }
  const seenDrops = new Set<number>();
  for (const d of game.drops) {
    seenDrops.add(d.id);
    let dv = dropViews.get(d.id);
    if (!dv) {
      const mesh = new Mesh(shardGeo, dropMats[d.kind]);
      mesh.scale.set(0.16, 0.24, 0.16);
      stage.scene.add(mesh);
      dv = { mesh, heal: d.kind === 'heal' };
      dropViews.set(d.id, dv);
    }
    const y = world.heightAt(d.x, d.z) + 0.62 + Math.sin(time * 7 + d.id) * 0.09;
    dv.mesh.position.set(d.x, y, d.z);
    dv.mesh.rotation.y += realDt * 3.2;
    dv.mesh.visible = d.alive;
  }
  for (const [id, dv] of dropViews) {
    if (!seenDrops.has(id)) {
      stage.scene.remove(dv.mesh);
      dropViews.delete(id);
    }
  }
}

function rsPulse(time: number, phase: number, scale: number): number {
  return scale * (0.92 + 0.1 * Math.sin(time * 2.6 + phase));
}

const liveEnemyIds = new Set<number>();
const liveAssistIds = new Set<number>();
const removeEnemyIds: number[] = [];
const removeAssistIds: number[] = [];
let lastGeneration = -1;
let titleHeroReady = false;
let titleScene: TitleScene | null = null;
let titleProps: TitleProps | null = null;
let titleActive = false;
let titleFriends: TitleFriends | null = null;
let titleViewW = 0;
let titleViewH = 0;
const titleAnimSeqs = [-1, -1, -1];
const reducedMotionQuery =
  typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

function clearEnemyViews(): void {
  for (const entry of enemyViews.values()) entry.view.dispose();
  enemyViews.clear();
  for (const entry of assistViews.values()) {
    entry.view.dispose();
    stage.scene.remove(entry.ring);
    (entry.ring.material as MeshBasicMaterial).dispose();
  }
  assistViews.clear();
  goneById.clear();
}

function resetHeroViews(): void {
  for (const id of heroViews.keys()) {
    heroLastAnim.set(id, -1);
    heroLastFlash.set(id, 0);
  }
  titleHeroReady = false;
}

function heroView(id: PlayableId): CreatureView {
  let view = heroViews.get(id);
  if (!view) {
    view = createCreature(id);
    view.root.scale.setScalar(PLAYABLES[id].viewScale);
    view.root.visible = false;
    stage.scene.add(view.root);
    heroViews.set(id, view);
    heroLastAnim.set(id, -1);
    heroLastFlash.set(id, 0);
  }
  return view;
}

function animView(
  view: CreatureView,
  lastSeq: number,
  anim: { name: string | null; duration: number; seq: number }
): number {
  if (anim.seq === lastSeq) return lastSeq;
  if (anim.name) view.play(anim.name as Parameters<CreatureView['play']>[0], anim.duration);
  else view.stopAnim();
  return anim.seq;
}

function updateCreatureView(view: CreatureView, dt: number): void {
  const r = view.root;
  const px = r.position.x,
    py = r.position.y,
    pz = r.position.z;
  const ry = r.rotation.y;
  const sx = r.scale.x,
    sy = r.scale.y,
    sz = r.scale.z;
  r.position.set(0, 0, 0);
  r.rotation.y = 0;
  r.scale.set(1, 1, 1);
  r.updateMatrixWorld(true);
  view.update(dt);
  r.position.set(px, py, pz);
  r.rotation.y = ry;
  r.scale.set(sx, sy, sz);
}

function leaveTitleScene(): void {
  if (!titleActive) return;
  titleActive = false;
  if (titleProps) titleProps.setVisible(false);
  titleFriends?.hide();
  for (let i = 0; i < 3; i++) {
    const id = titleCast[i]!;
    const view = heroViews.get(id);
    if (!view) continue;
    view.stopAnim();
    view.setLook(0, 0, 0);
    view.setLocomotion(0, 0);
    view.root.rotation.y = 0;
    view.root.scale.setScalar(PLAYABLES[id].viewScale);
    heroLastAnim.set(id, -1);
    titleAnimSeqs[i] = -1;
  }
}

function updateTitleHeroes(realDt: number): void {
  if (heroRing) heroRing.visible = false;
  for (const [id, view] of heroViews) {
    let keep = false;
    for (let i = 0; i < 3; i++) if (titleCast[i] === id) keep = true;
    if (!keep) view.root.visible = false;
  }
  if (!titleProps) {
    titleProps = createTitleProps();
    titleProps.setVisible(false);
    stage.scene.add(titleProps.root);
  }
  const w = window.innerWidth;
  const h = window.innerHeight;
  const reduced = !!reducedMotionQuery?.matches;
  if (!titleScene) {
    titleScene = new TitleScene(world, {
      seed: seed ^ 0x9e3779b9,
      area: selectTitleArea(w, h),
      reducedMotion: reduced,
      cast: titleCast,
    });
  }
  if (!titleHeroReady) {
    titleScene.setReducedMotion(reduced);
    titleScene.reset(selectTitleArea(w, h));
    titleViewW = w;
    titleViewH = h;
    for (let i = 0; i < 3; i++) titleAnimSeqs[i] = -1;
    titleHeroReady = true;
  } else {
    if (reduced !== titleScene.reducedMotion) titleScene.setReducedMotion(reduced);
    if (w !== titleViewW || h !== titleViewH) {
      titleViewW = w;
      titleViewH = h;
      titleScene.setViewport(w, h);
    }
  }
  titleScene.update(realDt);
  if (!titleActive) {
    const freed = TITLE_FRIEND_STAGES.filter((id) => save.stages[id]?.cleared);
    if (freed.length > 0) {
      titleFriends ??= createTitleFriends(stage.scene, stage.renderer);
      titleFriends.setFreed(freed);
    }
  }
  titleFriends?.update(titleScene.time, stage.camera, w, h, reduced);
  titleActive = true;
  let sleepMax = 0;
  let sleeperX = 0;
  let sleeperY = 0;
  let sleeperZ = 0;
  let sleeperYaw = 0;
  for (let i = 0; i < 3; i++) {
    const id = titleCast[i]!;
    const view = heroView(id);
    const s = titleScene.familiars[i]!;
    const y = world.heightAt(s.x, s.z);
    view.root.scale.setScalar(PLAYABLES[id].viewScale);
    view.root.visible = true;
    view.root.position.set(s.x, y, s.z);
    view.root.rotation.y = s.yaw;
    view.setBlight(0);
    view.setDissolve(0);
    view.setOutline(null);
    view.setLocomotion(s.speed01, s.turnRate);
    view.setLook(s.lookYaw, s.lookPitch, s.lookWeight);
    if (s.animSeq !== titleAnimSeqs[i]) {
      titleAnimSeqs[i] = s.animSeq;
      if (s.anim === null) view.stopAnim();
      else if (s.anim === 'sleep') view.play('sleep', 4);
      else if (s.anim === 'sit') view.play('sit', 4);
      else if (s.anim === 'leap') view.play('leap', 0.55);
      else view.play('happy', 0.55);
    }
    updateCreatureView(view, realDt);
    if (s.sleepAmount > sleepMax) {
      sleepMax = s.sleepAmount;
      sleeperX = s.x;
      sleeperY = y;
      sleeperZ = s.z;
      sleeperYaw = s.yaw;
    }
  }
  if (titleProps) {
    titleProps.setVisible(true);
    const bf = titleScene.butterfly;
    titleProps.update(
      titleScene.time,
      bf.x,
      bf.y,
      bf.z,
      bf.visible,
      sleeperX,
      sleeperY,
      sleeperZ,
      sleeperYaw,
      sleepMax
    );
  }
}

function syncGameViews(game: RunFlow['game'], realDt: number, alpha: number): void {
  if (!game) return;
  // hero transform helper: chosen team read from the game, views created once and reused
  for (const v of heroViews.values()) v.root.visible = false;
  const updateHero = (i: number) => {
    const h = game.heroes[i];
    if (!h) return;
    const view = heroView(h.id);
    view.root.scale.setScalar(PLAYABLES[h.id].viewScale);
    const visible = h.active || (game.mode === 'defeat' && h.index === game.activeIndex && h.down);
    view.root.visible = visible && !heroUnderground(h);
    if (!visible) return;
    const x = h.prevX + (h.x - h.prevX) * alpha;
    const z = h.prevZ + (h.z - h.prevZ) * alpha;
    const yOff = h.prevY + (h.y - h.prevY) * alpha;
    view.root.position.set(x, world.heightAt(x, z) + yOff, z);
    view.root.rotation.y = h.yaw;
    const moved = Math.hypot(h.x - h.prevX, h.z - h.prevZ);
    const sp01 = Math.min(1, moved / FIXED_DT / h.speed);
    const turn = Math.round(wrapAngle(h.yaw - h.prevYaw) / FIXED_DT);
    view.setLocomotion(game.mode === 'playing' ? sp01 : 0, turn);
    const lastAnim = heroLastAnim.get(h.id) ?? -1;
    if (h.anim.seq !== lastAnim) {
      heroLastAnim.set(h.id, animView(view, lastAnim, h.anim));
    }
    if (h.flashSeq !== (heroLastFlash.get(h.id) ?? 0)) {
      heroLastFlash.set(h.id, h.flashSeq);
      view.flash(h.flashColor, h.flashDur);
    }
    view.setBlight(0);
    view.setDissolve(0);
    view.setOutline(
      h.charged ? ELEMENT_COLOR[h.element] : game.bondedT > 0 && h.active ? TUNING.visual.bondedOutline : null
    );
    updateCreatureView(view, realDt);
  };
  for (let i = 0; i < 3; i++) updateHero(i);
  // element ring under the active hero so playable wilds read apart from wild allies/enemies
  const activeHero = game.activeHero();
  if (heroRing && heroRingMat) {
    const showRing =
      !activeHero.down && !heroUnderground(activeHero) && (game.mode === 'playing' || game.mode === 'victory');
    heroRing.visible = showRing;
    if (showRing) {
      const hx = activeHero.prevX + (activeHero.x - activeHero.prevX) * alpha;
      const hz = activeHero.prevZ + (activeHero.z - activeHero.prevZ) * alpha;
      // While charging, the ring closes in on the familiar.
      const def = activeHero.chargedAttack;
      const left = activeHero.charging ? 1 - Math.min(1, activeHero.chargeT / def.time) : 0;
      const beat = activeHero.charged ? 0.12 : 0.04;
      const scale =
        Math.max(0.58, activeHero.radius * 2.15) *
        (1 + left * 1.1 + Math.sin(performance.now() * (activeHero.charged ? 0.02 : 0.004)) * beat);
      heroRing.position.set(hx, world.heightAt(hx, hz) + 0.06, hz);
      heroRing.scale.set(scale, scale, scale);
      heroRingMat.color.setHex(activeHero.charged ? 0xffffff : ELEMENT_COLOR[activeHero.element]);
    }
  }

  // enemy views
  const liveIds = liveEnemyIds;
  liveIds.clear();
  for (const e of game.enemies) {
    liveIds.add(e.id);
    let entry = enemyViews.get(e.id);
    if (!entry) {
      const view = createCreature(e.wild as CreatureId);
      stage.scene.add(view.root);
      const scale = TUNING.visual.enemyScale * (e.elite ? TUNING.visual.eliteScale : 1);
      view.root.scale.setScalar(scale);
      entry = {
        view,
        baseScale: scale,
        lastAnimSeq: -1,
        lastFlashSeq: 0,
        lastHitSeq: 0,
        squashT: 1,
        squashDur: TUNING.impact.squashDur,
        squashDirX: 0,
        squashDirZ: 1,
        squashStrength: 0,
        blight: 1,
        gloom: game.rule?.gloomAt?.(e.x, e.z) ?? 0,
        dying: false,
        dyingT: 0,
        dyingDur: 0.7,
        dyingKind: 'dead',
        playStart: false,
      };
      enemyViews.set(e.id, entry);
    }
    const view = entry.view;
    const x = e.prevX + (e.x - e.prevX) * alpha;
    const z = e.prevZ + (e.z - e.prevZ) * alpha;
    const yOff = e.prevY + (e.y - e.prevY) * alpha;
    view.root.position.set(x, world.heightAt(x, z) + yOff, z);
    view.root.visible = !enemyUnderground(e);
    view.root.rotation.y = e.yaw;
    const moved = Math.hypot(e.x - e.prevX, e.z - e.prevZ);
    const sp01 = Math.min(1, moved / FIXED_DT / Math.max(1, e.speed));
    const turn = Math.round(wrapAngle(e.yaw - e.prevYaw) / FIXED_DT);
    view.setLocomotion(game.mode === 'playing' ? sp01 : 0, turn);
    if (e.anim.seq !== entry.lastAnimSeq) entry.lastAnimSeq = animView(view, entry.lastAnimSeq, e.anim);
    if (e.flashSeq !== entry.lastFlashSeq) {
      entry.lastFlashSeq = e.flashSeq;
      // Full white on so big and dark a body reads as flicker.
      const color = e.wild === 'moonthief' && e.flashColor === 0xffffff ? 0x8f9ac8 : e.flashColor;
      view.flash(color, e.isBoss && e.state === 'phase' ? 0.4 : 0.14);
    }
    if (e.hitSeq !== entry.lastHitSeq) {
      entry.lastHitSeq = e.hitSeq;
      entry.squashT = 0;
      entry.squashDur = TUNING.impact.squashDur;
      entry.squashDirX = e.hitDirX;
      entry.squashDirZ = e.hitDirZ;
      entry.squashStrength = e.hitStrength;
    }
    if (entry.squashT < entry.squashDur) {
      entry.squashT += realDt;
      const p = Math.min(1, entry.squashT / entry.squashDur);
      const pulse = Math.sin(p * Math.PI);
      const amp = entry.squashStrength * 0.34 * pulse;
      const cos = Math.cos(e.yaw);
      const sin = Math.sin(e.yaw);
      const lx = cos * entry.squashDirX - sin * entry.squashDirZ;
      const lz = sin * entry.squashDirX + cos * entry.squashDirZ;
      const wx = lx * lx;
      const wz = lz * lz;
      const b = entry.baseScale;
      const comp = amp * 0.46;
      const bulge = amp * 0.18;
      view.root.scale.set(
        b * (1 - comp * wx + bulge * (1 - wx)),
        b * (1 + bulge * 0.55),
        b * (1 - comp * wz + bulge * (1 - wz))
      );
    } else {
      view.root.scale.setScalar(entry.baseScale);
    }
    const purified = e.isBoss && (e.state as string) === 'purified';
    const targetBlight = purified ? 0 : e.wavering ? Math.max(0, 1 - e.tameProgress * 0.85) : 1;
    entry.blight += (targetBlight - entry.blight) * Math.min(1, realDt * 2.2);
    view.setBlight(entry.blight);
    view.setDissolve(0);
    entry.gloom += ((e.wavering ? 0 : (game.rule?.gloomAt?.(e.x, e.z) ?? 0)) - entry.gloom) * Math.min(1, realDt * 7);
    view.setGloom?.(entry.gloom);
    view.setOutline(e.wavering ? TUNING.visual.tameOutline : e.elite ? TUNING.visual.eliteOutline : null);
    updateCreatureView(view, realDt);
  }
  // removed enemies fade out
  removeEnemyIds.length = 0;
  for (const [id, entry] of enemyViews) {
    if (liveIds.has(id)) continue;
    if (!entry.dying) {
      const gone = goneById.get(id);
      if (!gone) {
        entry.view.dispose();
        removeEnemyIds.push(id);
        continue;
      }
      entry.dying = true;
      entry.dyingT = 0;
      entry.dyingKind = gone.kind;
      entry.dyingDur = gone.kind === 'tamed' ? 0.85 : 0.65;
      entry.playStart = false;
      entry.view.root.position.set(gone.x, world.heightAt(gone.x, gone.z), gone.z);
      entry.view.root.rotation.y = gone.yaw;
    }
    entry.dyingT += realDt;
    const p = Math.min(1, entry.dyingT / entry.dyingDur);
    if (!entry.playStart) {
      entry.playStart = true;
      entry.view.play(entry.dyingKind === 'tamed' ? 'happy' : 'faint', entry.dyingKind === 'tamed' ? 0.5 : 0.55);
      entry.view.setLocomotion(0, 0);
    }
    if (entry.dyingKind === 'tamed') {
      entry.view.setOutline(TUNING.visual.tameOutline);
      entry.blight += (0 - entry.blight) * Math.min(1, realDt * 5);
      entry.view.setBlight(entry.blight);
      entry.view.setDissolve(Math.max(0, (p - 0.45) / 0.55));
    } else {
      entry.view.setBlight(Math.max(0.35, 1 - p * 0.5));
      entry.view.setDissolve(Math.max(0, (p - 0.2) / 0.8));
    }
    updateCreatureView(entry.view, realDt);
    if (entry.dyingT >= entry.dyingDur) {
      entry.view.dispose();
      removeEnemyIds.push(id);
    }
  }
  for (let i = 0; i < removeEnemyIds.length; i++) enemyViews.delete(removeEnemyIds[i]);
  // assists
  const liveAssists = liveAssistIds;
  liveAssists.clear();
  for (const a of game.assists) {
    liveAssists.add(a.id);
    let entry = assistViews.get(a.id);
    if (!entry) {
      const view = createCreature(a.wild as CreatureId);
      stage.scene.add(view.root);
      view.root.scale.setScalar(TUNING.visual.enemyScale * (1 + TUNING.assist.levelVisualStep * (a.level - 1)));
      const ring = new Mesh(
        assistRingGeo,
        new MeshBasicMaterial({
          color: allyColor(a.wild),
          transparent: true,
          opacity: 0.85,
          side: DoubleSide,
          depthWrite: false,
          blending: AdditiveBlending,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      stage.scene.add(ring);
      entry = { view, ring, lastAnimSeq: -1, lastFlashSeq: 0 };
      assistViews.set(a.id, entry);
    }
    const view = entry.view;
    const x = a.prevX + (a.x - a.prevX) * alpha;
    const z = a.prevZ + (a.z - a.prevZ) * alpha;
    const floatY = allyHoverY(a.wild);
    const ringScale = Math.max(0.55, TUNING.enemies[a.wild].radius * 1.65);
    const ringPulse = 1 + Math.sin(game.time * 4 + a.id) * 0.05;
    entry.ring.visible = true;
    entry.ring.position.set(x, world.heightAt(x, z) + 0.05, z);
    entry.ring.scale.setScalar(ringScale * ringPulse);
    view.root.position.set(x, world.heightAt(x, z) + floatY, z);
    view.root.rotation.y = a.yaw;
    view.root.scale.setScalar(TUNING.visual.enemyScale * (1 + TUNING.assist.levelVisualStep * (a.level - 1)));
    view.setOutline(a.level > 1 ? TUNING.visual.eliteOutline : null);
    const moved = Math.hypot(a.x - a.prevX, a.z - a.prevZ);
    view.setLocomotion(Math.min(1, moved / FIXED_DT / 6), Math.round(wrapAngle(a.yaw - a.prevYaw) / FIXED_DT));
    if (a.anim.seq !== entry.lastAnimSeq) entry.lastAnimSeq = animView(view, entry.lastAnimSeq, a.anim);
    if (a.flashSeq !== entry.lastFlashSeq) {
      entry.lastFlashSeq = a.flashSeq;
      view.flash(a.flashColor, 0.14);
    }
    view.setBlight(0);
    view.setGloom?.((game.rule?.gloomAt?.(a.x, a.z) ?? 0) * 0.6);
    view.setDissolve(0);
    updateCreatureView(view, realDt);
  }
  removeAssistIds.length = 0;
  for (const [id, entry] of assistViews) {
    if (liveAssists.has(id)) continue;
    entry.view.dispose();
    stage.scene.remove(entry.ring);
    (entry.ring.material as MeshBasicMaterial).dispose();
    removeAssistIds.push(id);
  }
  for (let i = 0; i < removeAssistIds.length; i++) assistViews.delete(removeAssistIds[i]);
}

// world grass pushers / focus reused objects
const pushPool: { x: number; z: number; r: number }[] = Array.from({ length: 12 }, () => ({ x: 0, z: 0, r: 0.7 }));
const pushList: { x: number; z: number; r: number }[] = [];
const focusVec = new Vector3();

function updateWorldAndAudio(realDt: number, frameIn: InputFrame): void {
  const game = run?.game ?? null;
  let n = 0;
  pushList.length = 0;
  const addPush = (x: number, z: number, r: number) => {
    if (n >= 12) return;
    const p = pushPool[n++];
    p.x = x;
    p.z = z;
    p.r = r;
    pushList.push(p);
  };
  if (run && run.mode === 'title') {
    const ang = run.titleTime * TITLE_ORBIT_SPEED;
    const tx = 1.2 + Math.sin(ang) * 1.3;
    const tz = 0.7 + Math.cos(ang) * 1.2;
    focusVec.set(tx, world.heightAt(tx, tz) + 1.0, tz);
    addPush(tx, tz, 1.2);
    audio.setListener(tx, tz);
  } else if (game) {
    const h = game.activeHero();
    focusVec.set(h.x, world.heightAt(h.x, h.z) + 1.0, h.z);
    addPush(h.x, h.z, 1.0);
    for (const e of game.enemies) addPush(e.x, e.z, Math.max(0.8, e.radius * 1.6));
    for (const a of game.assists) addPush(a.x, a.z, 0.7);
    audio.setListener(h.x, h.z);
  } else {
    focusVec.set(0, 1, 0);
  }
  world.setGrassPushers(pushList);
  const worldDt = run?.mode === 'paused' ? 0 : realDt;
  world.update(worldDt, focusVec);
  audio.update(realDt);
  void frameIn;
}

// --- stage swapping ---
interface StageLightingSetter {
  setLighting(mode: StageDef['lighting']): void;
}
const lightingSetter: StageLightingSetter = { setLighting: setCreatureLighting };
type StageViewFactory = (deps: ViewDeps) => StageViews;
const STAGE_VIEW_FACTORIES: Record<StageId, (() => Promise<StageViewFactory | null>) | null> = {
  meadow: null,
  caves: async () => {
    const mod = await import('./view/caves.ts');
    return (deps) => mod.createCavesViews(deps);
  },
  ember: async () => {
    const mod = await import('./view/ember.ts');
    return (deps) => mod.createEmberViews(deps);
  },
  frost: async () => {
    const mod = await import('./view/frost.ts');
    return (deps) => mod.createFrostViews(deps);
  },
  forest: async () => {
    const mod = await import('./view/forest.ts');
    return (deps) => mod.createForestViews(deps);
  },
  archive: async () => {
    const mod = await import('./view/archive.ts');
    return (deps) => mod.createArchiveViews(deps);
  },
};
let stageViews: StageViews | null = null;
let kitViews: StageViews | null = null;
let stair: CrystalStair | null = null;
let stairShown = false;
let wayOnward: WayOnward | null = null;
let wayOnwardShown = false;
let prepareToken = 0;

interface WayOnward {
  open(x: number, z: number): void;
  update(dt: number): void;
  hide(): void;
  dispose(): void;
}

const WARM_GLOW_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const WARM_GLOW_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uPart;
varying vec2 vUv;
void main() {
  vec2 w = (vUv - 0.5) * 2.0;
  float r = length(w);
  float ang = atan(w.y, w.x);
  float open = smoothstep(0.03, 0.86, uPart);
  float jag = 1.0 + 0.065 * sin(ang * 5.0 + 0.4) + 0.04 * sin(ang * 9.0 - 1.1) + 0.02 * sin(ang * 15.0 + 2.0);
  float edge = (0.8 * open + 0.05) * jag;
  if (r > edge + 0.11) discard;
  float inside = 1.0 - smoothstep(edge - 0.12, edge + 0.02, r);
  float rim = exp(-pow(abs((r - edge) * 14.0), 2.0)) * step(0.02, edge);
  float lip = 1.0 - smoothstep(0.015, 0.075, abs(r - edge - 0.06));
  float depth = clamp(r / max(edge, 0.001), 0.0, 1.0);
  vec3 pit = vec3(0.2, 0.045, 0.012);
  vec3 mid = vec3(0.86, 0.3, 0.07);
  vec3 hot = vec3(1.0, 0.67, 0.22);
  vec3 core = vec3(1.0, 0.9, 0.6);
  vec3 col = mix(hot, mid, smoothstep(0.35, 1.0, depth));
  col = mix(pit, col, inside);
  col = mix(col, core, smoothstep(0.58, 0.0, depth) * 0.55);
  col = mix(col, hot, rim * 0.75);
  col = mix(col, vec3(0.05, 0.015, 0.02), lip * 0.85);
  col *= 0.84 + 0.16 * sin(uTime * 2.4 - depth * 9.0);
  float alpha = max(max(inside * 0.96, rim * 0.9), lip * 0.85) * smoothstep(0.0, 0.24, uPart);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const WARM_GLOW_BEAM_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WARM_GLOW_BEAM_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uPart;
varying vec2 vUv;
void main() {
  float v = vUv.y;
  float fade = smoothstep(0.0, 0.16, v) * (1.0 - smoothstep(0.25, 1.0, v));
  float streak = 0.66 + 0.34 * sin(vUv.x * 24.0 + uTime * 1.4 + sin(v * 6.0 + uTime * 0.7) * 1.4);
  vec3 col = mix(vec3(1.0, 0.42, 0.12), vec3(1.0, 0.82, 0.42), fade);
  float a = fade * streak * 0.17 * smoothstep(0.15, 0.85, uPart);
  if (a < 0.004) discard;
  gl_FragColor = vec4(col * 1.1, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** The warm glow opening below the caves' freed guardian: the way to Ember Hollow. */
function createWarmGlow(): WayOnward {
  const group = new Group();
  group.name = 'ember_warm_glow';
  group.visible = false;
  stage.scene.add(group);
  const uTime = { value: 0 };
  const uPart = { value: 0 };
  const discMat = new ShaderMaterial({
    uniforms: { uTime, uPart },
    vertexShader: WARM_GLOW_VERT,
    fragmentShader: WARM_GLOW_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: DoubleSide,
  });
  const disc = new Mesh(new CircleGeometry(3.4, 40), discMat);
  disc.rotation.x = -Math.PI / 2;
  disc.renderOrder = 3;
  disc.frustumCulled = false;
  group.add(disc);
  const lipMat = new MeshBasicMaterial({
    color: 0x2a1008,
    transparent: true,
    opacity: 0.72,
    side: DoubleSide,
    depthWrite: false,
  });
  const lip = new Mesh(new RingGeometry(3.25, 3.85, 40), lipMat);
  lip.rotation.x = -Math.PI / 2;
  lip.position.y = 0.005;
  lip.renderOrder = 2;
  lip.frustumCulled = false;
  group.add(lip);
  const beamMat = new ShaderMaterial({
    uniforms: { uTime, uPart },
    vertexShader: WARM_GLOW_BEAM_VERT,
    fragmentShader: WARM_GLOW_BEAM_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: DoubleSide,
    blending: AdditiveBlending,
  });
  const beam = new Mesh(new CylinderGeometry(2.0, 1.35, 3.2, 24, 1, true), beamMat);
  beam.position.y = 1.6;
  beam.renderOrder = 3;
  beam.frustumCulled = false;
  group.add(beam);
  let visible = false;
  let elapsed = 0;
  let disposed = false;
  let groundY = 0;
  return {
    open(x: number, z: number): void {
      if (disposed) return;
      groundY = world.heightAt(x, z);
      group.position.set(x, groundY + 0.07, z);
      group.visible = true;
      visible = true;
      elapsed = 0;
      uTime.value = 0;
      uPart.value = 0;
    },
    update(dt: number): void {
      if (disposed || !visible) return;
      const step = Math.min(0.1, Math.max(0, Number.isFinite(dt) ? dt : 0));
      elapsed += step;
      uTime.value = elapsed;
      uPart.value = Math.min(1, elapsed / 1.7);
    },
    hide(): void {
      if (disposed) return;
      visible = false;
      group.visible = false;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      visible = false;
      stage.scene.remove(group);
      disc.geometry.dispose();
      discMat.dispose();
      lip.geometry.dispose();
      lipMat.dispose();
      beam.geometry.dispose();
      beamMat.dispose();
    },
  };
}

const COLD_GLOW_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uPart;
varying vec2 vUv;
void main() {
  vec2 w = (vUv - 0.5) * 2.0;
  float r = length(w);
  float ang = atan(w.y, w.x);
  float open = smoothstep(0.02, 0.78, uPart);
  float rim = (0.62 * open + 0.05) * (1.0 + 0.05 * sin(ang * 6.0 + uTime * 0.8) + 0.03 * sin(ang * 11.0 - 1.3));
  if (r > rim + 0.24) discard;
  float frost = smoothstep(rim + 0.24, rim - 0.02, r);
  float halo = exp(-pow(abs((r - rim) * 8.0), 2.0));
  float inner = smoothstep(rim, 0.0, r);
  vec3 deep = vec3(0.22, 0.48, 0.82);
  vec3 pale = vec3(0.6, 0.84, 0.98);
  vec3 col = mix(deep, pale, inner);
  col = mix(col, vec3(0.94, 0.98, 1.0), halo * 0.8);
  float sparkle = 0.88 + 0.12 * sin(r * 26.0 - uTime * 1.6 + ang * 3.0);
  float alpha = max(frost * 0.22, halo * 0.5) * sparkle * smoothstep(0.0, 0.2, uPart);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const COLD_BEAM_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uPart;
varying vec2 vUv;
void main() {
  float fade = smoothstep(0.0, 0.2, vUv.y) * (1.0 - smoothstep(0.42, 1.0, vUv.y));
  float rays = 0.72 + 0.28 * sin(vUv.x * 30.0 + uTime * 0.55 + sin(vUv.y * 5.0 - uTime * 0.4) * 1.7);
  float drift = 0.85 + 0.15 * sin(vUv.y * 9.0 - uTime * 0.9 + vUv.x * 12.0);
  vec3 col = mix(vec3(0.58, 0.82, 1.0), vec3(0.96, 0.99, 1.0), fade);
  float a = fade * rays * drift * 0.17 * smoothstep(0.04, 0.5, uPart);
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const COLD_SNOW_VERT = /* glsl */ `
attribute float aSize;
attribute float aPhase;
uniform float uTime;
uniform float uPart;
uniform float uHeight;
varying float vFade;
void main() {
  float fall = mod(aPhase * uHeight - uTime * (0.6 + aSize * 0.022), uHeight);
  vec3 p = position;
  p.y = fall + 0.12;
  float sweep = uTime * 0.42 + aPhase * 6.283;
  p.x += sin(sweep) * 0.3 + fall * 0.06;
  p.z += cos(sweep * 0.8) * 0.26;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float topFade = smoothstep(uHeight, uHeight * 0.82, fall);
  float bottomFade = smoothstep(0.0, 0.28, fall);
  vFade = topFade * bottomFade * smoothstep(0.04, 0.32, uPart);
  gl_PointSize = aSize * (36.0 / max(1.0, -mv.z));
}
`;

const COLD_SNOW_FRAG = /* glsl */ `
precision highp float;
varying float vFade;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.06, d) * vFade * 0.94;
  if (a < 0.01) discard;
  vec3 col = mix(vec3(0.7, 0.89, 1.0), vec3(1.0), smoothstep(0.34, 0.0, d));
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const COLD_STEPS = 10;
const COLD_STEP_RUN = 0.48;
const COLD_STEP_RISE = 0.29;
const COLD_SNOW_COUNT = 190;
const COLD_SNOW_HEIGHT = 7.4;

/** Ember Hollow's way on to Frostpeak: a cold draught, falling snow and pale light on a stair upwards. */
function createColdWay(): WayOnward {
  const group = new Group();
  group.name = 'frost_cold_stair';
  group.visible = false;
  stage.scene.add(group);
  const uTime = { value: 0 };
  const uPart = { value: 0 };
  const uHeight = { value: COLD_SNOW_HEIGHT };

  const glowMat = new ShaderMaterial({
    uniforms: { uTime, uPart },
    vertexShader: WARM_GLOW_VERT,
    fragmentShader: COLD_GLOW_FRAG,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  const glow = new Mesh(new CircleGeometry(3.7, 44), glowMat);
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.06;
  glow.renderOrder = 3;
  glow.frustumCulled = false;
  group.add(glow);

  const beamMat = new ShaderMaterial({
    uniforms: { uTime, uPart },
    vertexShader: WARM_GLOW_BEAM_VERT,
    fragmentShader: COLD_BEAM_FRAG,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
  });
  const beamGeo = new CylinderGeometry(0.95, 2.15, COLD_SNOW_HEIGHT, 26, 1, true);
  const beam = new Mesh(beamGeo, beamMat);
  beam.position.set(0, COLD_SNOW_HEIGHT / 2 + 0.1, 2.0);
  beam.renderOrder = 4;
  beam.frustumCulled = false;
  group.add(beam);

  const stepGeo = new BoxGeometry(2.2, 0.27, 0.66);
  const stepMats: MeshBasicMaterial[] = [];
  const stepMeshes: Mesh[] = [];
  const stepBaseY: number[] = [];
  for (let i = 0; i < COLD_STEPS; i++) {
    const mat = new MeshBasicMaterial({
      color: i % 2 === 0 ? 0xdcf0ff : 0xa4d0f5,
      transparent: true,
      opacity: 0,
    });
    const step = new Mesh(stepGeo, mat);
    const baseY = i * COLD_STEP_RISE + 0.13;
    step.position.set(0, baseY, i * COLD_STEP_RUN);
    step.visible = false;
    group.add(step);
    stepMats.push(mat);
    stepMeshes.push(step);
    stepBaseY.push(baseY);
  }
  const landingMat = new MeshBasicMaterial({ color: 0xeaf7ff, transparent: true, opacity: 0 });
  const landingGeo = new BoxGeometry(2.6, 0.2, 1.4);
  const landing = new Mesh(landingGeo, landingMat);
  const landingBaseY = (COLD_STEPS - 1) * COLD_STEP_RISE + 0.3;
  landing.position.set(0, landingBaseY, (COLD_STEPS - 0.5) * COLD_STEP_RUN + 0.66);
  landing.visible = false;
  group.add(landing);
  // A rim around the landing so the top of the stair reads as a lit threshold.
  const rimMat = new MeshBasicMaterial({
    color: 0x8ec6f2,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const rimGeo = new BoxGeometry(2.7, 0.05, 1.5);
  const rim = new Mesh(rimGeo, rimMat);
  rim.position.set(0, landingBaseY + 0.115, (COLD_STEPS - 0.5) * COLD_STEP_RUN + 0.66);
  rim.renderOrder = 4;
  group.add(rim);

  const railMat = new MeshBasicMaterial({
    color: 0xd6efff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const railGeo = new BoxGeometry(0.06, 0.06, COLD_STEPS * Math.hypot(COLD_STEP_RUN, COLD_STEP_RISE) + 0.3);
  const slope = Math.atan2(COLD_STEP_RISE, COLD_STEP_RUN);
  const midZ = ((COLD_STEPS - 1) * COLD_STEP_RUN) / 2;
  const midY = ((COLD_STEPS - 1) * COLD_STEP_RISE) / 2 + 0.42;
  for (const side of [-1, 1]) {
    const rail = new Mesh(railGeo, railMat);
    rail.position.set(side * 1.16, midY, midZ);
    rail.rotation.x = -slope;
    rail.renderOrder = 4;
    rail.frustumCulled = false;
    group.add(rail);
  }

  const swirlMat = new MeshBasicMaterial({
    color: 0xbfe6ff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const swirlGeo = new TorusGeometry(2.8, 0.04, 6, 56);
  const swirl = new Mesh(swirlGeo, swirlMat);
  swirl.rotation.x = -Math.PI / 2;
  swirl.position.set(0, 0.14, 1.3);
  swirl.renderOrder = 4;
  swirl.frustumCulled = false;
  group.add(swirl);

  const snowGeo = new BufferGeometry();
  const positions = new Float32Array(COLD_SNOW_COUNT * 3);
  const sizes = new Float32Array(COLD_SNOW_COUNT);
  const phases = new Float32Array(COLD_SNOW_COUNT);
  let seed = 0x9e3779b1;
  const rand = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < COLD_SNOW_COUNT; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * 3.3;
    positions[i * 3] = Math.cos(a) * r;
    positions[i * 3 + 1] = 0;
    positions[i * 3 + 2] = 1.7 + Math.sin(a) * r;
    sizes[i] = 5 + rand() * 6.5;
    phases[i] = rand();
  }
  snowGeo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  snowGeo.setAttribute('aSize', new Float32BufferAttribute(sizes, 1));
  snowGeo.setAttribute('aPhase', new Float32BufferAttribute(phases, 1));
  const snowMat = new ShaderMaterial({
    uniforms: { uTime, uPart, uHeight },
    vertexShader: COLD_SNOW_VERT,
    fragmentShader: COLD_SNOW_FRAG,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const snow = new Points(snowGeo, snowMat);
  snow.renderOrder = 5;
  snow.frustumCulled = false;
  group.add(snow);

  let visible = false;
  let elapsed = 0;
  let disposed = false;
  return {
    open(x: number, z: number): void {
      if (disposed) return;
      const groundY = world.heightAt(x, z);
      const isl = world.islets[4] ?? world.islets[0];
      let dx = x - (isl?.x ?? x);
      let dz = z - (isl?.z ?? z);
      const l = Math.hypot(dx, dz);
      if (l < 1e-3) {
        dx = 0;
        dz = 1;
      } else {
        dx /= l;
        dz /= l;
      }
      group.position.set(x, groundY + 0.05, z);
      group.rotation.y = Math.atan2(dx, dz);
      group.visible = true;
      visible = true;
      elapsed = 0;
      uTime.value = 0;
      uPart.value = 0;
      for (let i = 0; i < COLD_STEPS; i++) {
        stepMeshes[i].visible = false;
        stepMats[i].opacity = 0;
      }
      landing.visible = false;
      landingMat.opacity = 0;
      rimMat.opacity = 0;
      railMat.opacity = 0;
      swirlMat.opacity = 0;
      swirl.rotation.z = 0;
    },
    update(dt: number): void {
      if (disposed || !visible) return;
      const stepDt = Math.min(0.1, Math.max(0, Number.isFinite(dt) ? dt : 0));
      elapsed += stepDt;
      uTime.value = elapsed;
      uPart.value = Math.min(1, elapsed / 1.5);
      for (let i = 0; i < COLD_STEPS; i++) {
        const t = Math.max(0, Math.min(1, (elapsed - 0.08 - i * 0.085) / 0.42));
        const eased = t * t * (3 - 2 * t);
        if (eased > 0) stepMeshes[i].visible = true;
        stepMats[i].opacity = eased;
        stepMeshes[i].position.y = stepBaseY[i] - (1 - eased) * 0.22;
      }
      const landT = Math.max(0, Math.min(1, (elapsed - 0.08 - COLD_STEPS * 0.085) / 0.42));
      const landEase = landT * landT * (3 - 2 * landT);
      landing.visible = landEase > 0;
      landingMat.opacity = landEase;
      landing.position.y = landingBaseY - (1 - landEase) * 0.22;
      rimMat.opacity = landEase * 0.4;
      railMat.opacity = Math.max(0, Math.min(1, (elapsed - 0.8) / 0.6)) * 0.36;
      swirl.rotation.z = elapsed * 0.7;
      swirlMat.opacity = Math.max(0, Math.min(1, (elapsed - 0.1) / 0.8)) * 0.5;
    },
    hide(): void {
      if (disposed) return;
      visible = false;
      group.visible = false;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      visible = false;
      stage.scene.remove(group);
      glow.geometry.dispose();
      glowMat.dispose();
      beamGeo.dispose();
      beamMat.dispose();
      stepGeo.dispose();
      for (const m of stepMats) m.dispose();
      landingGeo.dispose();
      landingMat.dispose();
      rimGeo.dispose();
      rimMat.dispose();
      railGeo.dispose();
      railMat.dispose();
      snowGeo.dispose();
      snowMat.dispose();
      swirlGeo.dispose();
      swirlMat.dispose();
    },
  };
}

const LEAF_GROUND_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uPart;
varying vec2 vUv;
void main() {
  vec2 w = (vUv - 0.5) * 2.0;
  float r = length(w);
  float ang = atan(w.y, w.x);
  float open = smoothstep(0.02, 0.9, uPart);
  float edge = (0.82 * open + 0.04) * (1.0 + 0.07 * sin(ang * 4.0 + 1.7) + 0.045 * sin(ang * 9.0 - 0.6));
  if (r > edge + 0.14) discard;
  float earth = 1.0 - smoothstep(edge - 0.06, edge + 0.02, r);
  float slush = 1.0 - smoothstep(0.02, 0.12, abs(r - edge - 0.02));
  float depth = clamp(r / max(edge, 0.001), 0.0, 1.0);
  vec3 soil = vec3(0.1, 0.045, 0.03);
  vec3 amber = vec3(1.0, 0.56, 0.16);
  vec3 light = vec3(1.0, 0.86, 0.5);
  vec3 col = mix(amber, soil, smoothstep(0.12, 0.92, depth));
  col = mix(col, light, smoothstep(0.42, 0.0, depth));
  col *= 0.9 + 0.1 * sin(uTime * 1.8 - depth * 8.0);
  col = mix(col, vec3(0.8, 0.88, 0.96), slush * 0.8);
  float alpha = max(earth * 0.95, slush * 0.75) * smoothstep(0.0, 0.22, uPart);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const LEAF_VERT = /* glsl */ `
attribute float aSize;
attribute float aPhase;
uniform float uTime;
uniform float uPart;
varying float vFade;
varying float vSpin;
varying float vTint;
void main() {
  float speed = 0.85 + fract(aPhase * 7.31) * 0.8;
  float rise = mod(aPhase * 5.5 + uTime * speed, 5.5);
  float swirl = uTime * 0.9 + aPhase * 40.0;
  vec3 p = position;
  float spread = 1.0 + rise * 0.16;
  p.xz *= spread;
  p.x += sin(swirl) * 0.34;
  p.z += cos(swirl * 0.83) * 0.34;
  p.y = rise;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  vFade = smoothstep(0.0, 0.4, rise) * (1.0 - smoothstep(3.8, 5.5, rise)) * smoothstep(0.1, 0.6, uPart);
  vSpin = uTime * (1.4 + fract(aPhase * 3.7) * 2.2) + aPhase * 6.283;
  vTint = fract(aPhase * 13.7);
  gl_PointSize = aSize * (70.0 / max(1.0, -mv.z));
}
`;

const LEAF_FRAG = /* glsl */ `
precision highp float;
varying float vFade;
varying float vSpin;
varying float vTint;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float s = sin(vSpin);
  float k = cos(vSpin);
  vec2 q = mat2(k, -s, s, k) * c;
  float turn = 0.45 + 0.55 * abs(cos(vSpin * 0.7));
  float half_ = 0.24 * turn * (1.0 - pow(abs(q.x) * 2.1, 2.0));
  if (abs(q.x) > 0.47 || abs(q.y) > half_ || vFade < 0.02) discard;
  vec3 col = mix(vec3(0.56, 0.16, 0.05), vec3(0.88, 0.45, 0.08), vTint);
  col = mix(col, vec3(0.45, 0.15, 0.08), 1.0 - step(0.018, abs(q.y)));
  gl_FragColor = vec4(col, vFade);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const LEAF_COUNT = 110;

/** Frostpeak's way down to the Shadow Forest: snow melts off the edge of the court and copper leaves blow up from below. */
function createLeafWay(): WayOnward {
  const group = new Group();
  group.name = 'forest_leaf_way';
  group.visible = false;
  stage.scene.add(group);
  const uTime = { value: 0 };
  const uPart = { value: 0 };

  const groundMat = new ShaderMaterial({
    uniforms: { uTime, uPart },
    vertexShader: WARM_GLOW_VERT,
    fragmentShader: LEAF_GROUND_FRAG,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  const groundGeo = new CircleGeometry(3.6, 44);
  const ground = new Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0.06;
  ground.renderOrder = 3;
  ground.frustumCulled = false;
  group.add(ground);

  const beamMat = new ShaderMaterial({
    uniforms: { uTime, uPart },
    vertexShader: WARM_GLOW_BEAM_VERT,
    fragmentShader: WARM_GLOW_BEAM_FRAG,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
  });
  const beamGeo = new CylinderGeometry(1.4, 2.4, 5.2, 26, 1, true);
  const beam = new Mesh(beamGeo, beamMat);
  beam.position.y = 2.7;
  beam.renderOrder = 4;
  beam.frustumCulled = false;
  group.add(beam);

  const positions = new Float32Array(LEAF_COUNT * 3);
  const sizes = new Float32Array(LEAF_COUNT);
  const phases = new Float32Array(LEAF_COUNT);
  let seed = 0x5a17c3d9;
  const rand = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < LEAF_COUNT; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * 2.4;
    positions[i * 3] = Math.cos(a) * r;
    positions[i * 3 + 2] = Math.sin(a) * r;
    sizes[i] = 11 + rand() * 9;
    phases[i] = rand();
  }
  const leafGeo = new BufferGeometry();
  leafGeo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  leafGeo.setAttribute('aSize', new Float32BufferAttribute(sizes, 1));
  leafGeo.setAttribute('aPhase', new Float32BufferAttribute(phases, 1));
  const leafMat = new ShaderMaterial({
    uniforms: { uTime, uPart },
    vertexShader: LEAF_VERT,
    fragmentShader: LEAF_FRAG,
    transparent: true,
    depthWrite: false,
  });
  const leaves = new Points(leafGeo, leafMat);
  leaves.renderOrder = 5;
  leaves.frustumCulled = false;
  group.add(leaves);

  let elapsed = 0;
  let disposed = false;
  return {
    open(x: number, z: number): void {
      if (disposed) return;
      group.position.set(x, world.heightAt(x, z) + 0.05, z);
      group.visible = true;
      elapsed = 0;
      uTime.value = 0;
      uPart.value = 0;
    },
    update(dt: number): void {
      if (disposed || !group.visible) return;
      elapsed += Math.min(0.1, Math.max(0, Number.isFinite(dt) ? dt : 0));
      uTime.value = elapsed;
      uPart.value = Math.min(1, elapsed / 1.7);
    },
    hide(): void {
      group.visible = false;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      stage.scene.remove(group);
      groundGeo.dispose();
      groundMat.dispose();
      beamGeo.dispose();
      beamMat.dispose();
      leafGeo.dispose();
      leafMat.dispose();
    },
  };
}

const ARCHIVE_GLOW_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uPart;
varying vec2 vUv;
void main() {
  vec2 p = vec2((vUv.x - 0.5) * 2.1, vUv.y * 2.35);
  // Straight below, round above: the shape of the arch.
  float side = p.y < 1.15 ? abs(p.x) : length(vec2(p.x, p.y - 1.15));
  float inside = 1.0 - smoothstep(0.98, 1.05, side);
  float open = smoothstep(0.0, 0.55, uPart);
  if (inside * open < 0.01) discard;
  float ripple = 0.5 + 0.5 * sin(p.y * 7.0 + sin(p.x * 5.0 + uTime * 1.3) * 1.2 - uTime * 1.7);
  vec3 col = mix(vec3(0.05, 0.42, 0.47), vec3(0.42, 0.95, 0.88), 0.35 + 0.4 * ripple);
  col = mix(col, vec3(0.93, 1.0, 0.94), exp(-side * side * 4.0) * 0.45);
  gl_FragColor = vec4(col, inside * open);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const ARCHIVE_SPILL_FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uPart;
varying vec2 vUv;
void main() {
  // vUv.y runs from the door outwards; the light widens as it goes.
  float out01 = vUv.y;
  float across = abs(vUv.x - 0.5) * 2.0;
  float wide = mix(0.3, 0.95, out01);
  float reach = smoothstep(0.15, 1.0, uPart);
  float a = (1.0 - smoothstep(wide * 0.55, wide, across)) * (1.0 - smoothstep(reach * 0.35, reach, out01));
  vec2 q = vec2((vUv.x - 0.5) * 9.0, out01 * 11.0);
  float net = abs(sin(q.x * 1.3 + sin(q.y * 0.9 + uTime * 0.8) * 1.4)) * abs(sin(q.y * 1.1 - uTime * 0.6 + sin(q.x * 0.8) * 1.3));
  a *= 0.4 + 0.5 * smoothstep(0.35, 0.95, net);
  if (a < 0.004) discard;
  gl_FragColor = vec4(vec3(0.3, 0.92, 0.86) * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const ARCHIVE_PAGE_VERT = /* glsl */ `
uniform float uTime;
uniform float uPixels;
uniform float uPart;
attribute float aPhase;
attribute float aSize;
varying float vFade;
varying float vSpin;
varying float vPage;
void main() {
  float life = fract(uTime * (0.11 + 0.05 * fract(aPhase * 7.3)) + aPhase);
  vec3 p = position;
  p.z += life * 6.5;
  p.x *= 1.0 + life * 2.1;
  p.x += sin(uTime * 0.9 + aPhase * 40.0) * 0.25;
  p.y += life * 2.4 + sin(uTime * 1.3 + aPhase * 23.0) * 0.18;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  vFade = smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.6, 1.0, life)) * smoothstep(0.35, 0.8, uPart);
  vSpin = uTime * (0.8 + fract(aPhase * 3.7)) + aPhase * 6.283;
  vPage = step(0.62, fract(aPhase * 13.7));
  gl_PointSize = aSize * mix(0.55, 1.2, vPage) * (uPixels / max(1.0, -mv.z));
}
`;

const ARCHIVE_PAGE_FRAG = /* glsl */ `
precision highp float;
varying float vFade;
varying float vSpin;
varying float vPage;
void main() {
  if (vFade < 0.02) discard;
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c);
  if (vPage < 0.5) {
    // A bubble: a bright rim and one highlight.
    float rim = smoothstep(0.3, 0.42, r) * (1.0 - smoothstep(0.44, 0.49, r));
    float dot_ = 1.0 - smoothstep(0.05, 0.09, length(c + vec2(0.14, 0.16)));
    float a = max(rim * 0.85, dot_) * vFade;
    if (a < 0.02) discard;
    gl_FragColor = vec4(0.78, 1.0, 0.97, a);
  } else {
    float s = sin(vSpin);
    float k = cos(vSpin);
    vec2 q = mat2(k, -s, s, k) * c;
    q.x /= 0.4 + 0.6 * abs(cos(vSpin * 0.7));
    if (abs(q.x) > 0.27 || abs(q.y) > 0.36) discard;
    float line = step(0.5, fract(q.y * 11.0)) * step(abs(q.x), 0.19) * 0.28;
    gl_FragColor = vec4(mix(vec3(0.99, 0.95, 0.84), vec3(0.3, 0.42, 0.5), line), vFade);
  }
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const ARCHIVE_PAGE_COUNT = 46;

/** The Moonthief's way down to the Sunken Archive: the carved door under the roots opens and turquoise light falls out. */
function createArchiveDoor(): WayOnward {
  const spot = FOREST_LANDMARKS.archiveDoor;
  const group = new Group();
  group.name = 'archive_door_way';
  group.visible = false;
  stage.scene.add(group);
  const uTime = { value: 0 };
  const uPart = { value: 0 };
  const uPixels = { value: 1 };
  const kept: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(thing: T): T => {
    kept.push(thing);
    return thing;
  };

  // It hangs just in front of the closed door that is part of the landmark.
  const glow = new Mesh(
    keep(new PlaneGeometry(2.1, 2.35)),
    keep(
      new ShaderMaterial({
        uniforms: { uTime, uPart },
        vertexShader: WARM_GLOW_VERT,
        fragmentShader: ARCHIVE_GLOW_FRAG,
        transparent: true,
        depthWrite: false,
      })
    )
  );
  glow.position.set(0, 1.12, -0.74);
  glow.renderOrder = 3;
  group.add(glow);

  const spillGeo = keep(new PlaneGeometry(9, 10));
  spillGeo.rotateX(-Math.PI / 2);
  const spill = new Mesh(
    spillGeo,
    keep(
      new ShaderMaterial({
        uniforms: { uTime, uPart },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = vec2(uv.x, 1.0 - uv.y);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: ARCHIVE_SPILL_FRAG,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      })
    )
  );
  spill.position.set(0, 0.1, 4.4);
  spill.renderOrder = 3;
  group.add(spill);

  const leafGeo = keep(new BoxGeometry(1, 1.95, 0.1));
  const wood = keep(new MeshLambertMaterial({ color: 0x5a4b66 }));
  const brass = keep(new MeshLambertMaterial({ color: 0xe8c27a, emissive: 0x6b4a18 }));
  const knobGeo = keep(new SphereGeometry(0.08, 10, 8));
  const hinges = [-1, 1].map((side) => {
    const hinge = new Group();
    hinge.position.set(side * 1.02, 0.99, -0.7);
    const leaf = new Mesh(leafGeo, wood);
    leaf.position.x = -side * 0.5;
    leaf.castShadow = true;
    const knob = new Mesh(knobGeo, brass);
    knob.position.set(-side * 0.84, 0, 0.09);
    hinge.add(leaf, knob);
    group.add(hinge);
    return { hinge, side };
  });

  const positions = new Float32Array(ARCHIVE_PAGE_COUNT * 3);
  const sizes = new Float32Array(ARCHIVE_PAGE_COUNT);
  const phases = new Float32Array(ARCHIVE_PAGE_COUNT);
  const rand = mulberry32(0x3a7c21d5);
  for (let i = 0; i < ARCHIVE_PAGE_COUNT; i++) {
    positions[i * 3] = (rand() - 0.5) * 1.6;
    positions[i * 3 + 1] = 0.4 + rand() * 1.2;
    positions[i * 3 + 2] = -0.5;
    sizes[i] = 9 + rand() * 8;
    phases[i] = rand();
  }
  const pageGeo = keep(new BufferGeometry());
  pageGeo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  pageGeo.setAttribute('aSize', new Float32BufferAttribute(sizes, 1));
  pageGeo.setAttribute('aPhase', new Float32BufferAttribute(phases, 1));
  const pages = new Points(
    pageGeo,
    keep(
      new ShaderMaterial({
        uniforms: { uTime, uPart, uPixels },
        vertexShader: ARCHIVE_PAGE_VERT,
        fragmentShader: ARCHIVE_PAGE_FRAG,
        transparent: true,
        depthWrite: false,
      })
    )
  );
  pages.renderOrder = 5;
  pages.frustumCulled = false;
  group.add(pages);

  let elapsed = 0;
  let disposed = false;
  return {
    open(): void {
      if (disposed) return;
      group.position.set(spot.x, world.heightAt(spot.x, spot.z), spot.z);
      group.rotation.y = Math.PI / 2 - spot.angle;
      group.visible = true;
      elapsed = 0;
      uTime.value = 0;
      uPart.value = 0;
      uPixels.value = stage.renderer.domElement.height * 0.032;
    },
    update(dt: number): void {
      if (disposed || !group.visible) return;
      elapsed += Math.min(0.1, Math.max(0, Number.isFinite(dt) ? dt : 0));
      uTime.value = elapsed;
      const part = Math.min(1, elapsed / 2.4);
      uPart.value = part;
      const swing = part * part * (3 - 2 * part) * 1.5;
      for (const { hinge, side } of hinges) hinge.rotation.y = side * swing;
    },
    hide(): void {
      group.visible = false;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      stage.scene.remove(group);
      for (const thing of kept) thing.dispose();
    },
  };
}

function disposeStageViews(): void {
  stageViews?.dispose();
  stageViews = null;
  kitViews?.dispose();
  kitViews = null;
  stair?.dispose();
  stair = null;
  stairShown = false;
  wayOnward?.dispose();
  wayOnward = null;
  wayOnwardShown = false;
}

/** One of each creature the stage uses. Keeping them alive keeps their buffers, textures and shaders on the GPU. */
let castInWaiting: CreatureView[] = [];

function readyCast(ids: Iterable<CreatureId>): void {
  const old = castInWaiting;
  castInWaiting = Array.from(ids, (id) => createCreature(id));
  for (const view of old) view.dispose();
}

async function warmShaders(): Promise<void> {
  const renderer = stage.renderer as unknown as {
    compileAsync?: (scene: unknown, camera: unknown) => Promise<unknown>;
  };
  if (typeof renderer.compileAsync !== 'function') return;
  const cast = new Group();
  for (const view of castInWaiting) cast.add(view.root);
  stage.scene.add(cast);
  try {
    stage.scene.updateMatrixWorld(true);
    stage.camera.updateMatrixWorld(true);
    const compiled = renderer.compileAsync(stage.scene, stage.camera);
    cast.removeFromParent();
    cast.traverse((o) => {
      const { uniforms } = ((o as Mesh).material ?? {}) as Partial<ShaderMaterial>;
      for (const u of Object.values(uniforms ?? {})) {
        if ((u.value as Texture | null)?.isTexture) stage.renderer.initTexture(u.value as Texture);
      }
    });
    await compiled;
  } catch (err) {
    console.warn('shader warm-up skipped', err);
  } finally {
    cast.removeFromParent();
    cast.clear();
  }
}

/** The light that leads to the next stage; stages not named here get the warm glow. */
const WAYS_ONWARD: Partial<Record<StageId, () => WayOnward>> = {
  frost: createColdWay,
  forest: createLeafWay,
  archive: createArchiveDoor,
};

/** What familiars make, in every stage, and the way down in the meadow. */
async function createSharedViews(id: StageId, token: number): Promise<void> {
  const [kitsMod, stairMod] = await Promise.all([
    import('./view/kits.ts'),
    id === 'meadow' ? import('./view/stair.ts') : null,
  ]);
  if (token !== prepareToken) return;
  const viewDeps = { scene: stage.scene, world, quality };
  kitViews = kitsMod.createKitViews(viewDeps);
  if (stairMod) stair = stairMod.createCrystalStair(viewDeps);
  const next = id === 'meadow' ? null : releasedNextStage(stageById(id));
  if (next) wayOnward = (WAYS_ONWARD[next.id] ?? createWarmGlow)();
}

async function prepareStage(def: StageDef, signal?: AbortSignal): Promise<void> {
  const token = ++prepareToken;
  const stale = (): boolean => token !== prepareToken || !!signal?.aborted;
  const ids = new Set<CreatureId>();
  for (const w of def.wilds) ids.add(w);
  ids.add('fernhop');
  ids.add(def.boss.id);
  for (const id of PLAYABLE_ORDER) ids.add(id);
  for (const w of save.tamed) ids.add(w);
  for (const id of save.team) ids.add(id);
  await ensureCreatures(Array.from(ids));
  if (stale()) return;
  const factory = await def.loadWorld();
  if (stale()) return;
  const next = factory(quality);
  if (stale()) {
    next.dispose();
    return;
  }
  disposeStageViews();
  world.swap(next);
  lightingSetter.setLighting(def.lighting);
  const loadViews = STAGE_VIEW_FACTORIES[def.id];
  if (loadViews) {
    const factory = await loadViews();
    if (stale()) return;
    if (factory) stageViews = factory({ scene: stage.scene, world, quality });
  }
  await createSharedViews(def.id, token);
  if (stale()) return;
  void audio.setMusicSet(def.music);
  readyCast(ids);
  await warmShaders();
}

// loading
async function boot(): Promise<void> {
  try {
    await Promise.all([
      loadCreatures(),
      ensureCreatures([...save.tamed, ...save.team, ...titleCast, ...(urlTeam ?? [])]),
    ]);
  } catch (err) {
    console.error('creature load failed', err);
  }
  for (const id of HERO_ORDER) heroView(id);
  heroRingMat = new MeshBasicMaterial({
    color: 0xffd15c,
    transparent: true,
    opacity: 0.9,
    side: DoubleSide,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  heroRing = new Mesh(heroRingGeo, heroRingMat);
  heroRing.rotation.x = -Math.PI / 2;
  heroRing.visible = false;
  stage.scene.add(heroRing);
  if (loadingEl) loadingEl.classList.add('is-gone');

  void createSharedViews('meadow', prepareToken).catch((err) => console.warn('extra views skipped', err));

  // Quality is baked into the scene at load, so a change waits for the title screen instead of ending the run.
  let wantedQuality = quality;
  let reloading = false;
  run = new RunFlow({
    stage,
    world,
    vfx,
    audio,
    ui,
    save,
    seed,
    prepareStage,
    forceStory,
    onSettingsApplied: (s) => {
      input.aimMode = s.aim;
      input.holdRepeats = s.holdRepeats;
      wantedQuality = s.quality;
    },
  });
  input.aimMode = save.settings.aim;
  input.holdRepeats = save.settings.holdRepeats;
  input.enabled = false;
  input.onSkip = () => run?.skipTutorial();

  const unlockEvents = ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click', 'keydown'] as const;
  const removePermissionListeners = () => {
    for (const type of unlockEvents) window.removeEventListener(type, unlockAudio, true);
  };
  const checkAudioRunning = () => {
    if (audioEngine.isRunning()) removePermissionListeners();
  };
  const unlockAudio = () => {
    void Promise.resolve(audio.unlock()).then(checkAudioRunning, () => {});
    checkAudioRunning();
  };
  for (const type of unlockEvents) window.addEventListener(type, unlockAudio, true);
  const resumeAudio = () => {
    void Promise.resolve(audio.unlock()).then(checkAudioRunning, () => {});
  };
  window.addEventListener('pointerdown', resumeAudio, true);
  window.addEventListener('touchend', resumeAudio, true);
  let gatePadRaf = 0;
  const gatePadPoll = () => {
    if (typeof navigator !== 'undefined' && navigator.getGamepads) {
      for (const p of navigator.getGamepads()) {
        if (!p) continue;
        if (p.buttons.some((b) => b.pressed) || p.axes.some((a) => Math.abs(a) > 0.4)) {
          void audio.unlock();
          gatePadRaf = 0;
          return;
        }
      }
    }
    gatePadRaf = requestAnimationFrame(gatePadPoll);
  };
  const skipGate = autoplay || skipTo !== null;
  if (!skipGate) gatePadPoll();

  // Losing focus mid-fight pauses instead of letting the meadow run on unattended.
  const pauseOnLeave = () => {
    if (performance.now() < suppressPauseUntil) return;
    run?.requestPause();
  };
  window.addEventListener('blur', pauseOnLeave);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      pauseOnLeave();
    } else {
      resumeAudio();
    }
  });

  // --- debug API (dev builds only) ---
  if (import.meta.env.DEV) {
    const w = window as unknown as { __game?: Record<string, unknown> };
    w.__game = {
      state(): unknown {
        const g = run?.game ?? null;
        if (!g) return { mode: run?.mode ?? 'none', stage: run?.stageId ?? 'meadow' };
        const rule = g.rule as unknown as {
          crystals?: readonly { x: number; z: number; islet: number; lit: number }[];
          curio?: unknown;
          stalactites?: readonly unknown[];
          tide?: { state: string };
          blizzard?: { state: string };
          chill?: readonly number[];
          frozenT?: number;
          hunters?: readonly { state: string; x: number; z: number }[];
          pen?: { state: string };
          redPage?: { active: boolean };
          crossed?: string | null;
          underlined?: string | null;
        } | null;
        const plates = g.boss ? (g.stageDef.boss.plates?.(g.boss) ?? null) : null;
        return {
          mode: run?.mode,
          stage: g.stageDef.id,
          gameMode: g.mode,
          islet: g.islet,
          tide: rule?.tide?.state,
          blizzard: rule?.blizzard?.state,
          chill: rule?.chill?.slice(),
          frozen: rule?.frozenT,
          trick: (g.boss as { trick?: { state: string } } | null)?.trick?.state,
          hunters: rule?.hunters?.map((h) => ({ state: h.state, x: h.x, z: h.z })),
          pen: rule?.redPage?.active ? 'page' : rule?.pen?.state,
          marks: rule?.pen && [rule.crossed, rule.underlined],
          team: g.team.slice(),
          time: Number(g.time.toFixed(2)),
          director: g.director.state,
          wave: g.director.waveIndex,
          enemies: g.enemies.map((e) => ({
            id: e.id,
            wild: e.wild,
            hp: Math.round(e.hp),
            maxHp: e.maxHp,
            state: e.state,
            x: Number(e.x.toFixed(2)),
            z: Number(e.z.toFixed(2)),
            mark: e.mark,
            wavering: e.wavering,
            phase: e.isBoss ? (e as import('./game/entities.ts').BossState).phase : undefined,
          })),
          boss: g.boss
            ? {
                hp: Math.round(g.boss.hp),
                maxHp: g.boss.maxHp,
                phase: g.boss.phase,
                state: g.boss.state,
                attack: g.boss.attackKind,
                x: Number(g.boss.x.toFixed(1)),
                z: Number(g.boss.z.toFixed(1)),
              }
            : null,
          heroes: g.heroes.map((h) => ({
            id: h.id,
            hp: Math.round(h.hp),
            maxHp: h.maxHp,
            active: h.active,
            down: h.down,
            x: Number(h.x.toFixed(2)),
            z: Number(h.z.toFixed(2)),
            yaw: Number(h.yaw.toFixed(2)),
            attacking: h.attacking,
            element: h.element,
            dodgeCharges: h.dodgeCharges,
            cooldowns: {
              q: Number(h.cooldowns.q.toFixed(2)),
              e: Number(h.cooldowns.e.toFixed(2)),
              swap: Number(h.cooldowns.swap.toFixed(2)),
            },
          })),
          activeIndex: g.activeIndex,
          boons: Array.from(g.boons),
          boonProcs: { ...g.boonProcs },
          allies: g.assists.map((a) => ({
            id: a.id,
            wild: a.wild,
            name: a.name,
            level: a.level,
            attackSeq: a.attackSeq,
            orbit: a.orbit,
          })),
          bonded: Number(g.bondedT.toFixed(2)),
          waveTotal: g.director.waveTotal,
          maxTokens: g.maxTokens,
          crystalsAlive: g.crystals.filter((c) => c.alive).length,
          crystalsLit: rule?.crystals
            ? rule.crystals.filter((c) => c.lit > 0).length
            : g.crystals.filter((c) => c.alive).length,
          crystals: rule?.crystals
            ? rule.crystals.map((c) => ({
                islet: c.islet,
                x: Number(c.x.toFixed(1)),
                z: Number(c.z.toFixed(1)),
                lit: Number(c.lit.toFixed(2)),
              }))
            : null,
          plates,
          curio: rule?.curio ?? null,
          stalactites: rule?.stalactites ? rule.stalactites.length : 0,
          drops: g.drops.length,
          gusts: g.gustZones.length,
          rings: g.ringAttacks.length,
          combo: g.combo,
          stats: g.stats,
          tutorialFlags: g.tutorialFlags,
          bridgeOpen: [0, 1, 2, 3].map((i) => world.isBridgeOpen(i)),
          tutorialActive: run?.tutorialActive ?? false,
          tutorial: run?.game?.tutorial?.debugInfo() ?? null,
          denied: { ...g.denied },
          targeted: g.activeHero().targetId,
          aimMode: save.settings.aim,
          tutorialDone: save.tutorialDone,
          tamed: save.tamed.slice(),
          autoAim: g.frame ? g.frame.autoAim : false,
          autopilot: run?.autopilot,
          timescale: run?.timescale,
          god: g.god,
        };
      },
      skipTo(n: number): void {
        if (!run) return;
        const target = Math.max(0, Math.min(4, Math.floor(Number(n) || 0)));
        if (run.mode === 'title') {
          const btn = document.querySelector('[data-testid="title-play"]') as HTMLElement | null;
          if (btn) btn.click();
          run.startRun({ islet: target });
        } else {
          run.skipTo(target);
        }
      },
      god(on: boolean): void {
        if (run) run.debugGod = !!on;
        if (run?.game) run.game.god = !!on;
        if (on && run?.tutorialActive) run.skipTutorial();
      },
      killAll(): void {
        run?.game?.killAll();
      },
      giveBoon(id: string): void {
        run?.game?.giveBoon(id);
      },
      autopilot(on: boolean): void {
        run?.setAutopilot(!!on);
      },
      timescale(n: number): void {
        if (!run) return;
        const v = Number(n);
        if (Number.isFinite(v) && v > 0) run.timescale = Math.min(8, Math.max(0.1, v));
      },
      debugPerfectDodge(): boolean {
        const g = run?.game;
        if (!g) return false;
        const h = g.activeHero();
        h.dodgeActive = true;
        h.dodgeT = 0.02;
        h.dodgeDirX = 1;
        h.dodgeDirZ = 0;
        h.anim.name = 'dodge';
        h.anim.duration = 0.28;
        h.anim.seq++;
        return damageHero(g, h, 5, 'debug') === 'perfect';
      },
      debugAssist(wild: WildId, dx = 2.6, dz = 0, hp = 140): string {
        const g = run?.game;
        if (!g) return 'no-game';
        const h = g.activeHero();
        const a = g.addAssist(wild);
        a.attackCd = 0;
        const e = g.spawnEnemy(wild, h.x + dx, h.z + dz);
        e.graceT = 0;
        e.state = 'stunned';
        e.stunT = 999;
        e.attackCd = 999;
        e.waverUsed = true;
        e.hp = hp;
        e.maxHp = Math.max(e.maxHp, hp);
        return `assist ${a.id} vs enemy ${e.id}`;
      },
      debugCrystal(kind: 'heal' | 'mote', dist = 1.1, need = true): { x: number; z: number } | null {
        const g = run?.game;
        if (!g) return null;
        const h = g.activeHero();
        const list = g.crystals.filter((c) => c.alive && c.kind === kind && c.islet === g.islet);
        list.sort((a, b) => Math.hypot(a.x - h.x, a.z - h.z) - Math.hypot(b.x - h.x, b.z - h.z));
        const c = list[0];
        if (!c) return null;
        if (need) {
          if (kind === 'heal') {
            for (const hh of g.heroes) hh.hp = Math.min(hh.hp, hh.maxHp * 0.5);
          } else {
            h.cooldowns.q = 3;
            h.cooldowns.e = 2.4;
          }
        }
        const ang = Math.atan2(h.x - c.x || 0.2, h.z - c.z || 1);
        h.x = c.x + Math.sin(ang) * dist;
        h.z = c.z + Math.cos(ang) * dist;
        h.prevX = h.x;
        h.prevZ = h.z;
        h.vx = 0;
        h.vz = 0;
        return { x: c.x, z: c.z };
      },
      debugGround(kind: 'ignite' | 'soak', dx = 2, dz = 0, radius = 2): void {
        const h = run?.game?.activeHero();
        if (h) world[kind](h.x + dx, h.z + dz, radius);
      },
      debugPlace(x: number, z: number): void {
        const h = run?.game?.activeHero();
        if (!h) return;
        h.x = h.prevX = x;
        h.z = h.prevZ = z;
        h.vx = h.vz = 0;
      },
      debugGlass(index: number, step: 'harden' | 'burst'): { x: number; z: number; r: number } | null {
        const g = run?.game;
        if (!g) return null;
        if (step === 'harden') hardenPool(g, index);
        else burstPool(g, index);
        const pool = getEmberRule(g)?.pools?.[index];
        return pool ? { x: pool.x, z: pool.z, r: pool.r } : null;
      },
      debugFrost(step: 'sigh' | 'freeze' | 'launch' | 'sentinel', dx = 1, dz = 0): number {
        const g = run?.game;
        const rule = getFrostRule(g);
        if (!g || !rule) return -1;
        const h = g.activeHero();
        if (step === 'sigh') rule.startSigh?.(g, dx, dz);
        if (step === 'freeze') {
          const near = g.enemies
            .slice()
            .sort((a, b) => Math.hypot(a.x - h.x, a.z - h.z) - Math.hypot(b.x - h.x, b.z - h.z));
          if (near[0]) rule.freezeEnemy?.(g, near[0], 8);
        }
        const blocks = rule.blocks ?? [];
        if (step === 'launch') {
          const b = blocks.find((o) => o.kind === 'enemy');
          if (b) rule.launchBlock?.(g, b, dx, dz);
        }
        if (step === 'sentinel' && g.boss) {
          const b = blocks.find((o) => o.kind === 'sentinel') ?? rule.raiseSentinels?.(g, 1, g.boss.x, g.boss.z)[0];
          if (b) rule.launchBlock?.(g, b, g.boss.x - b.x, g.boss.z - b.z);
        }
        return Math.hypot(h.vx, h.vz);
      },
      debugReviveScene(): string {
        const g = run?.game;
        if (!g) return 'no-game';
        if (!g.heroes.some((h) => h.down)) downHero(g, g.activeHero());
        const back = reviveLongestDown(g, TUNING.reviveOnTame, 'tame');
        return back?.name ?? 'none';
      },
      debugSpawnEnemy(wild: WildId, dx = 2.4, dz = 0, hp = 320): number {
        const g = run?.game;
        if (!g) return -1;
        const h = g.activeHero();
        const e = g.spawnEnemy(wild, h.x + dx, h.z + dz);
        e.graceT = 0;
        e.state = 'circle';
        e.stunT = 0;
        e.speed = 0;
        e.attackCd = 999;
        e.waverUsed = true;
        e.hp = hp;
        e.maxHp = hp;
        return e.id;
      },
      debugStrike(element: 'fire' | 'water' | 'light' | 'wind' | 'earth'): string {
        const g = run?.game;
        if (!g) return 'no-game';
        const h = g.activeHero();
        let best = null as import('./game/entities.ts').EnemyState | null;
        let bestD = Infinity;
        for (const e of g.enemies) {
          if (e.state === 'dead' || e.state === 'purified' || e.graceT > 0) continue;
          const d = Math.hypot(e.x - h.x, e.z - h.z);
          if (d < bestD) {
            bestD = d;
            best = e;
          }
        }
        if (!best) return 'none';
        damageEnemy(g, best, 2, element, 'debug', {
          heroHit: true,
          silentNumber: true,
          silentSound: true,
          noImpact: true,
        });
        return `${best.id}:${element}:${best.mark ?? ''}`;
      },
      debugWaver(wild: WildId): string {
        const g = run?.game;
        if (!g) return 'no-game';
        const h = g.activeHero();
        const e = g.spawnEnemy(wild, h.x + 1.8, h.z);
        e.graceT = 0;
        e.state = 'waver';
        e.wavering = true;
        e.waverUsed = true;
        e.waverT = 10;
        e.tameProgress = 0.35;
        e.hp = 18;
        e.maxHp = 320;
        e.attackCd = 999;
        e.speed = 0;
        g.tameTarget = e;
        return wild;
      },
      debugTame(wild: WildId): string {
        const g = run?.game;
        if (!g) return 'no-game';
        const h = g.activeHero();
        const e = g.spawnEnemy(wild, h.x + 1.4, h.z);
        e.graceT = 0;
        e.state = 'waver';
        e.wavering = true;
        e.waverUsed = true;
        e.hp = 1;
        purifyEnemy(g, e);
        return wild;
      },
    };
  }

  if (gatePadRaf) {
    cancelAnimationFrame(gatePadRaf);
  }
  // Inside a store page's frame the keyboard stays with the page until the game asks for it.
  if (window.self !== window.top) window.focus();
  // Not awaited: the meadow must already be moving behind the "press any key" screen.
  void run
    .boot({ skipGate, autoplay, skipTo, team: urlTeam, stage: bootStage, second: bootSecond, incoming })
    .then(() => {
      input.reset();
      void audio.unlock();
    });

  let last = performance.now();
  let wasTitle = false;
  const loop = (now: number): void => {
    requestAnimationFrame(loop);
    if (typeof document !== 'undefined' && document.hidden) {
      last = now;
      return;
    }
    if (!frameIsDue(now, last)) return;
    const rawDt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    const simDt = stage.begin(rawDt);
    if (!run) {
      stage.render();
      return;
    }
    if (wantedQuality !== quality && run.mode === 'title' && !reloading) {
      reloading = true;
      window.location.reload();
    }
    input.enabled = run.acceptsInput;
    if (input.enabled && run.game) {
      const h = run.game.activeHero();
      input.poll(rawDt, h.x, world.heightAt(h.x, h.z), h.z, stage, frame);
    } else {
      input.trackPad();
      // clear one-shot fields without stomping bot output
      frame.autoAim = false;
      frame.attackPressed = false;
      frame.dodgePressed = false;
      frame.qPressed = false;
      frame.ePressed = false;
      frame.swapPressed = false;
      frame.pickHero = -1;
      frame.pausePressed = false;
      frame.attackHeld = false;
      frame.tameHeld = false;
      frame.moveX = 0;
      frame.moveZ = 0;
      frame.autoAim = false;
    }
    run.update(frame, simDt, rawDt);

    if (run.generation !== lastGeneration && !run.leaving) {
      lastGeneration = run.generation;
      clearEnemyViews();
      clearPickupViews();
      resetHeroViews();
      if (run.game) {
        for (const g of run.game.gone) goneById.set(g.id, { kind: g.kind, x: g.x, z: g.z, yaw: g.yaw });
      }
      stageViews?.clear();
      kitViews?.clear();
      stage.snap();
    }
    if (run.game) {
      // track gone records for fade-outs
      for (const g of run.game.gone) {
        if (!goneById.has(g.id)) goneById.set(g.id, { kind: g.kind, x: g.x, z: g.z, yaw: g.yaw });
      }
    }

    const titleNow = run.mode === 'title';
    if (titleNow) {
      if (!wasTitle) {
        stageViews?.clear();
        kitViews?.clear();
        if (stair) {
          stair.hide();
          stairShown = false;
        }
        if (wayOnward) {
          wayOnward.hide();
          wayOnwardShown = false;
        }
      }
      if (heroRing) heroRing.visible = false;
      // hide game entities while on title
      for (const entry of enemyViews.values()) entry.view.root.visible = false;
      for (const entry of assistViews.values()) {
        entry.view.root.visible = false;
        entry.ring.visible = false;
      }
      updateTitleHeroes(rawDt);
    } else {
      leaveTitleScene();
      const nowSec = performance.now() / 1000;
      if (run.game) {
        const alpha = run.game.alpha;
        syncGameViews(run.game, rawDt, alpha);
        syncPickupViews(run.game, rawDt, nowSec);
        stageViews?.sync(run.game, rawDt, nowSec);
        kitViews?.sync(run.game, rawDt, nowSec);
      } else {
        for (const v of heroViews.values()) v.root.visible = false;
        if (heroRing) heroRing.visible = false;
        stageViews?.clear();
        kitViews?.clear();
      }
      if (stair) {
        const showStair =
          !!run.game && run.stageId === 'meadow' && !run.game.stageDef.second && run.game.mode === 'victory';
        if (showStair) {
          if (!stairShown && run.game) {
            const at = run.stairPoint(run.game);
            stair.open(at.x, at.z);
            stairShown = true;
          }
          stair.update(rawDt);
        } else if (stairShown) {
          stair.hide();
          stairShown = false;
        }
      }
      if (wayOnward) {
        const showGlow =
          !!run.game &&
          run.game.mode === 'victory' &&
          run.stageId !== 'meadow' &&
          releasedNextStage(run.game.stageDef) !== null;
        if (showGlow) {
          if (!wayOnwardShown && run.game) {
            const at = run.stairPoint(run.game);
            wayOnward.open(at.x, at.z);
            wayOnwardShown = true;
          }
          wayOnward.update(rawDt);
        } else if (wayOnwardShown) {
          wayOnward.hide();
          wayOnwardShown = false;
        }
      }
    }
    wasTitle = titleNow;

    updateWorldAndAudio(rawDt, frame);
    const camera = stage.camera;
    vfx.update(rawDt, camera);
    stage.render();
  };
  requestAnimationFrame(loop);
}

void boot();
