import { expect, test } from 'vitest';
import { writeSync } from 'node:fs';
import { Vector3 } from 'three';
import { RunFlow } from '../run.ts';
import { createInputFrame } from '../entities.ts';
import type { Game } from '../sim.ts';
import type { PlayableId, RunSummary } from '../../core/contracts.ts';
import { FOREST } from '../stages/forest.ts';
import { FOREST_ISLETS, FOREST_LANDMARK_COLLIDERS, FOREST_ROCKS } from '../../world/forest/layout.ts';
import type { MoonthiefBoss } from '../forest/moonthief.ts';
import { onAmbush } from '../forest/shared.ts';
import type { ForestRule } from '../forest/rule.ts';
import { dist } from '../util.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

const SEEDS = Number(process.env.FOREST_FULLRUN_SEEDS ?? 80);
const START_SEED = Number(process.env.FOREST_FULLRUN_START ?? 4101);
const TEAM_ENV = process.env.FOREST_FULLRUN_TEAM;
const TEAM: readonly PlayableId[] | undefined = TEAM_ENV
  ? (TEAM_ENV.split(',').map((s) => s.trim()) as PlayableId[])
  : undefined;
const STARTER: readonly PlayableId[] = ['cinderKit', 'cometPup', 'rippleDrake'];

const SOLIDS = [...FOREST_ROCKS, ...FOREST_LANDMARK_COLLIDERS];

interface ArenaCounts {
  opened: number;
  used: number;
  ambushes: number;
  charge: number;
  hidden: number;
  fight: number;
  gazes: number;
  gazeHero: number;
  gazeEnemies: number;
  taken: number;
  healed: number;
}

interface RunResult {
  seed: number;
  summary: RunSummary | null;
  stuck: string;
  arenas: number[];
  boss: number;
  lostAt: number;
  taken: Record<string, number>;
  deaths: Record<string, number>;
  counts: ArenaCounts[];
  gate: number;
  curios: number;
  well: boolean;
  /** Summed team health at the end of arena 1, 2 and 3 and at the start of the boss fight, 0 to 1. */
  health: number[];
  searches: { ambushed: number; caught: number; missed: number };
  blows: { warned: number; broken: number; dives: number };
}

function emptyCounts(): ArenaCounts {
  return {
    opened: 0,
    used: 0,
    ambushes: 0,
    charge: 0,
    hidden: 0,
    fight: 0,
    gazes: 0,
    gazeHero: 0,
    gazeEnemies: 0,
    taken: 0,
    healed: 0,
  };
}

const add = (into: Record<string, number>, key: string, n: number): void => {
  into[key] = (into[key] ?? 0) + n;
};

/** The stub world is bare; this puts the real rocks and landmarks into it. */
function createRockyWorld(): ReturnType<typeof createStubWorld> {
  const world = createStubWorld({ layout: FOREST_ISLETS, instantBridges: true });
  const walkable = world.isWalkable.bind(world);
  const move = world.resolveMove.bind(world);
  world.isWalkable = (x, z) => walkable(x, z) && !SOLIDS.some((c) => dist(x, z, c.x, c.z) < c.r);
  world.resolveMove = (from, to, radius) => {
    move(from, to, radius);
    for (const c of SOLIDS) {
      const d = dist(to.x, to.z, c.x, c.z);
      if (d >= c.r + radius || d < 1e-6) continue;
      const k = (c.r + radius + 0.001) / d;
      to.x = c.x + (to.x - c.x) * k;
      to.z = c.z + (to.z - c.z) * k;
    }
    return to;
  };
  return world;
}

const teamHealth = (g: Game): number =>
  g.heroes.reduce((n, h) => n + (h.down ? 0 : h.hp), 0) / g.heroes.reduce((n, h) => n + h.maxHp, 0);

/** Watches one run from outside, step by step. */
class Watcher {
  readonly taken: Record<string, number> = {};
  readonly deaths: Record<string, number> = {};
  readonly counts: ArenaCounts[] = [0, 1, 2, 3, 4].map(emptyCounts);
  readonly searches = { ambushed: 0, caught: 0, missed: 0 };
  readonly blows = { warned: 0, broken: 0, dives: 0 };
  gate = 0;
  curios = 0;
  well = false;
  readonly health: number[] = [-1, -1, -1, -1];
  private rule: ForestRule | null = null;
  private damage: Record<string, number> = {};
  private downs = 0;
  private hp = -1;
  private shades = new Set<number>();
  private hiddenIn = 0;
  private bursts = new Set<number>();
  private pounced = new Set<string>();
  private search = 'none';
  private curioUsed = false;
  private bossDid = '';

  see(g: Game, dt: number): void {
    const rule = g.rule as ForestRule | null;
    if (!rule) return;
    const c = this.counts[g.islet]!;
    let hp = 0;
    for (const h of g.heroes) hp += h.hp;
    if (this.hp >= 0 && hp > this.hp) c.healed += hp - this.hp;
    this.hp = hp;
    if (rule !== this.rule) {
      this.rule = rule;
      onAmbush(g, (game, _e, charge) => {
        const at = this.counts[game.islet]!;
        at.ambushes++;
        at.charge += charge;
      });
    }
    if (g.islet === 0 && rule.door.state !== 'open') this.gate += dt;
    if (rule.curio.used && !this.curioUsed) {
      this.curios++;
      if (g.islet === 2) this.well = true;
    }
    if (g.director.state === 'combat' && g.islet >= 1 && g.islet <= 3) this.health[g.islet - 1] = teamHealth(g);
    if (g.director.state === 'boss' && this.health[3]! < 0) this.health[3] = teamHealth(g);
    this.curioUsed = rule.curio.used;
    if (g.director.state === 'combat' || g.director.state === 'boss') {
      c.fight += dt;
      if (rule.hide.state === 'hidden') c.hidden += dt;
    }
    for (const s of rule.shades) {
      if (s.kind === 'old' || this.shades.has(s.id)) continue;
      this.shades.add(s.id);
      c.opened++;
    }
    const inside = rule.hide.state === 'hidden' ? rule.hide.shadeId : 0;
    if (inside !== 0 && inside !== this.hiddenIn) c.used++;
    this.hiddenIn = inside;

    let byPaw = false;
    for (const e of g.enemies) {
      if (e.wild !== 'duskpaw' || e.attackKind !== 'pounce' || !e.chargeHit) continue;
      const key = `${e.id}:${e.attackSeq}`;
      if (this.pounced.has(key)) continue;
      this.pounced.add(key);
      byPaw = true;
    }
    let worst = 'unknown';
    let most = 0;
    for (const [k, v] of Object.entries(g.stats.damageTakenBySource)) {
      const delta = v - (this.damage[k] ?? 0);
      this.damage[k] = v;
      if (delta <= 0) continue;
      const name =
        k === 'pounce' ? (byPaw ? 'duskpaw pounce' : 'fernhop pounce') : k === 'briar' && g.islet < 4 ? 'gaze' : k;
      add(this.taken, name, delta);
      c.taken += delta;
      if (name === 'gaze') c.gazeHero++;
      if (delta > most) {
        most = delta;
        worst = name;
      }
    }
    const downs = Object.values(g.stats.deathsByIslet).reduce((n, v) => n + v, 0);
    if (downs > this.downs) add(this.deaths, worst, downs - this.downs);
    this.downs = downs;

    for (const b of rule.briars) {
      if (b.state !== 'burst' || this.bursts.has(b.id) || g.islet === 4) continue;
      this.bursts.add(b.id);
      c.gazes++;
      for (const e of g.enemies) if (dist(e.x, e.z, b.x, b.z) <= b.radius + e.radius) c.gazeEnemies++;
    }

    const boss = g.boss as MoonthiefBoss | null;
    if (!boss?.search) return;
    const does = boss.state === 'telegraph' ? 'warns' : boss.dive.state;
    if (does !== this.bossDid) {
      if (does === 'warns') this.blows.warned++;
      if (does === 'rise') this.blows.dives++;
      if (this.bossDid === 'warns' && boss.anim.name === 'hurt') this.blows.broken++;
    }
    this.bossDid = does;
    if (this.search !== 'none' && boss.search.state === 'none') {
      if (boss.state === 'stunned') this.searches.ambushed++;
      else if (boss.search.caught) this.searches.caught++;
      else this.searches.missed++;
    }
    this.search = boss.search.state;
  }
}

async function runOne(seed: number): Promise<RunResult> {
  const world = createRockyWorld();
  const ui = createStubUi();
  const save = createFreshSave();
  save.settings.aim = 'auto';
  const run = new RunFlow({
    stage: createStubStage(),
    world,
    vfx: createStubVfx(),
    audio: createStubAudio(),
    ui,
    save,
    seed,
    delayScale: 0,
  });
  run.init();
  run.startRun({ stage: FOREST.id, islet: 0, autopilot: true, team: TEAM ? [...TEAM] : undefined });
  const frame = createInputFrame();
  const dt = 1 / 60;
  const focus = new Vector3();
  const watch = new Watcher();
  for (let frames = 1; frames < 60 * 60 * 18 && ui.summaries.length === 0; frames++) {
    run.update(frame, dt, dt);
    if (run.game) watch.see(run.game, dt);
    world.update(dt, focus);
    if (run.mode === 'transition' || run.mode === 'ending' || run.mode === 'summary') {
      for (let i = 0; i < 24; i++) await Promise.resolve();
    } else if (frames % 30 === 0) {
      await Promise.resolve();
    }
  }
  let stuck = '';
  if (ui.summaries.length === 0) {
    const g = run.game;
    stuck = g
      ? `mode=${run.mode} islet=${g.islet} dir=${g.director.state} enemies=${g.enemies.map((e) => `${e.wild}:${e.hp.toFixed(0)}:${e.state}`).join(',')} hero=${g.activeHero().x.toFixed(1)},${g.activeHero().z.toFixed(1)} hp=${g.activeHero().hp.toFixed(0)}`
      : `mode=${run.mode} no game`;
  }
  const result: RunResult = {
    seed,
    summary: ui.summaries[0] ?? null,
    stuck,
    arenas: run.metrics.arenaDurations.slice(1, 4),
    boss: run.metrics.bossDuration,
    lostAt: run.metrics.lostAtIslet,
    taken: watch.taken,
    deaths: watch.deaths,
    counts: watch.counts,
    gate: watch.gate,
    curios: watch.curios,
    well: watch.well,
    health: watch.health,
    searches: watch.searches,
    blows: watch.blows,
  };
  run.dispose();
  return result;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const arr = [...values].sort((a, b) => a - b);
  const m = Math.floor(arr.length / 2);
  return arr.length % 2 === 1 ? arr[m]! : (arr[m - 1]! + arr[m]!) / 2;
}

const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);
const mean = (values: number[]): number => (values.length === 0 ? 0 : sum(values) / values.length);

test('headless forest full run: bot plays the Shadow Forest within the design targets', async () => {
  const results: RunResult[] = [];
  const lines: string[] = [];
  for (let i = 0; i < SEEDS; i++) {
    const r = await runOne(START_SEED + i);
    results.push(r);
    if (!r.summary) {
      lines.push(`STUCK seed ${r.seed}: ${r.stuck}`);
      continue;
    }
    lines.push(
      `seed ${r.seed}: ${r.summary.won ? 'WIN' : 'LOSS'} ${r.summary.seconds}s lostAt=${r.lostAt} ` +
        `arenas=${r.arenas.map((x) => x.toFixed(0)).join('/')} boss=${r.boss.toFixed(0)}s ` +
        `ambushes=${r.counts.map((c) => c.ambushes).join('/')} ` +
        `search=${r.searches.ambushed}A/${r.searches.caught}C/${r.searches.missed}M`
    );
  }
  const done = results.filter((r) => r.summary);
  const wins = done.filter((r) => r.summary!.won);
  const winRate = done.length > 0 ? wins.length / done.length : 0;
  const lossesAt: Record<string, number> = {};
  for (const r of done) if (!r.summary!.won) add(lossesAt, String(r.lostAt), 1);
  const arenaMed = [0, 1, 2].map((a) => median(done.map((r) => r.arenas[a] ?? 0).filter((v) => v > 0)));
  const bossMed = median(wins.map((r) => r.boss));
  const taken: Record<string, number> = {};
  const deaths: Record<string, number> = {};
  for (const r of done) {
    for (const [k, v] of Object.entries(r.taken)) add(taken, k, v / done.length);
    for (const [k, v] of Object.entries(r.deaths)) add(deaths, k, v);
  }
  const total = sum(Object.values(taken));
  const maxShare = total > 0 ? Math.max(...Object.values(taken)) / total : 0;
  const share = Object.entries(taken)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k} ${v.toFixed(0)} (${((v / total) * 100).toFixed(0)}%)`)
    .join(', ');
  const islets = [1, 2, 3, 4];
  // Only runs that got there count for a place.
  const at = (isl: number, of: (c: ArenaCounts) => number): number =>
    mean(done.filter((r) => r.counts[isl]!.fight > 0).map((r) => of(r.counts[isl]!)));
  const row = (name: string, of: (c: ArenaCounts) => number, digits = 1): string =>
    `${name}: ${islets.map((i) => `${i === 4 ? 'boss' : `A${i}`}=${at(i, of).toFixed(digits)}`).join(' ')}`;
  const all = (of: (c: ArenaCounts) => number): number => sum(done.map((r) => sum(r.counts.map(of))));
  const hiddenShare =
    all((c) => c.hidden) /
    Math.max(
      1,
      all((c) => c.fight)
    );
  const fights = done.filter((r) => r.counts[4]!.fight > 0);
  const kind = (k: 'ambushed' | 'caught' | 'missed', of = fights): number => mean(of.map((r) => r.searches[k]));
  const blow = (k: 'warned' | 'broken' | 'dives'): string => mean(fights.map((r) => r.blows[k])).toFixed(1);
  const health = (i: number): number =>
    mean(done.filter((r) => (i === 3 ? r.health[3]! >= 0 : r.counts[i + 2]!.fight > 0)).map((r) => r.health[i]!));
  const falls = kind('ambushed', wins);
  const report = [
    '',
    `=== FOREST FULL RUN REPORT (${SEEDS} seeds from ${START_SEED}${TEAM ? `, team=${TEAM.join('+')}` : ''}) ===`,
    ...lines,
    `win rate: ${(winRate * 100).toFixed(1)}% (${wins.length}/${done.length}), stuck=${results.length - done.length}`,
    `median winning run: ${median(wins.map((r) => r.summary!.seconds / 60)).toFixed(1)} min`,
    `where it lost: ${JSON.stringify(lossesAt)}`,
    `median minutes: ${arenaMed.map((s, i) => `A${i + 1}=${(s / 60).toFixed(2)} (${s.toFixed(0)}s)`).join(' ')} boss=${(bossMed / 60).toFixed(2)} (${bossMed.toFixed(0)}s)`,
    `door ${mean(done.map((r) => r.gate)).toFixed(1)}s, curios used ${mean(done.map((r) => r.curios)).toFixed(2)}`,
    `team health at the end of A1=${health(0).toFixed(2)} A2=${health(1).toFixed(2)} A3=${health(2).toFixed(2)} at the start of the boss=${health(3).toFixed(2)}, well=${mean(done.filter((r) => r.counts[3]!.fight > 0).map((r) => Number(r.well))).toFixed(2)}`,
    `${row('damage per place', (c) => c.taken, 0)} | ${row('healed', (c) => c.healed, 0)}`,
    `deaths by source: ${JSON.stringify(deaths)}`,
    `damage taken avg ${total.toFixed(0)}: ${share}`,
    row('shades opened', (c) => c.opened),
    row('shades hidden in', (c) => c.used),
    row('ambushes', (c) => c.ambushes),
    `mean charge ${(
      all((c) => c.charge) /
      Math.max(
        1,
        all((c) => c.ambushes)
      )
    ).toFixed(2)}`,
    `${row('share of time hidden', (c) => c.hidden / c.fight, 2)} all=${hiddenShare.toFixed(2)}`,
    `${row('gazes', (c) => c.gazes)} | ${row('on heroes', (c) => c.gazeHero)} | ${row('on enemies', (c) => c.gazeEnemies)}`,
    `searches per fight: ambushed=${kind('ambushed').toFixed(2)} caught=${kind('caught').toFixed(2)} missed=${kind('missed').toFixed(2)}, moon falls in won fights=${falls.toFixed(2)}`,
    `boss blows: warned=${blow('warned')} broken off=${blow('broken')} dives=${blow('dives')}`,
    '',
  ];
  writeSync(1, report.join('\n'));
  expect(done.length).toBe(SEEDS);
  if (!TEAM || (TEAM.length === STARTER.length && TEAM.every((t, i) => t === STARTER[i]))) {
    expect(winRate).toBeGreaterThanOrEqual(0.6);
    expect(winRate).toBeLessThanOrEqual(0.88);
    expect(bossMed).toBeGreaterThanOrEqual(85);
    expect(bossMed).toBeLessThanOrEqual(130);
    for (const m of arenaMed) {
      expect(m).toBeGreaterThanOrEqual(50);
      expect(m).toBeLessThanOrEqual(100);
    }
    expect(hiddenShare).toBeLessThan(0.3);
    expect(falls).toBeGreaterThanOrEqual(1);
    expect(falls).toBeLessThanOrEqual(2);
    expect(maxShare).toBeLessThanOrEqual(0.4);
  } else {
    expect(winRate).toBeGreaterThanOrEqual(0.5);
    expect(winRate).toBeLessThanOrEqual(0.9);
  }
}, 3600000);
