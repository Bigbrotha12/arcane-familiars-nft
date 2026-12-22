import { expect, test } from 'vitest';
import { writeSync } from 'node:fs';
import { Vector3 } from 'three';
import { RunFlow } from '../run.ts';
import { createInputFrame } from '../entities.ts';
import type { RunSummary } from '../../core/contracts.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

const OVERRIDE = process.env.FULLRUN_SEEDS;
const START_SEED = Number(process.env.FULLRUN_START ?? 1001);

interface RunResult {
  seed: number;
  summary: RunSummary | null;
  stuck: boolean;
  frames: number;
  detail: string;
  events: string[];
  damage: Record<string, number>;
  damageTaken: Record<string, number>;
  deathsByIslet: Record<number, number>;
  arenaDurations: number[];
  bossDuration: number;
  lostAtIslet: number;
  spawned: number;
  firstBoonAt: number;
  allyPresentDamage: number;
  teamPresentDamage: number;
}

async function runOne(seed: number, autoAim: boolean): Promise<RunResult> {
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const ui = createStubUi();
  const save = createFreshSave();
  save.settings.aim = autoAim ? 'auto' : 'mouse';
  const run = new RunFlow({ stage, world, vfx, audio, ui, save, seed, delayScale: 0 });
  run.init();
  run.startRun({ islet: 0, autopilot: true });
  const frame = createInputFrame();
  const dt = 1 / 60;
  const focus = new Vector3();
  const maxFrames = 60 * 60 * 20;
  let frames = 0;
  let stuck = false;
  while (frames < maxFrames) {
    frames++;
    run.update(frame, dt, dt);
    world.update(dt, focus);
    if (run.mode === 'transition' || run.mode === 'ending' || run.mode === 'summary') {
      for (let i = 0; i < 24; i++) await Promise.resolve();
    } else if (frames % 30 === 0) {
      await Promise.resolve();
    }
    if (ui.summaries.length > 0) break;
    if (run.mode === 'summary') {
      for (let i = 0; i < 4; i++) await Promise.resolve();
      if (ui.summaries.length > 0) break;
    }
  }
  let detail = '';
  if (ui.summaries.length === 0) {
    stuck = true;
    const g = run.game;
    detail = g
      ? `mode=${run.mode} islet=${g.islet} dir=${g.director.state} enemies=${g.enemies.map((e) => `${e.wild}:${e.hp.toFixed(0)}:${e.state}`).join(',')} hero=${g.activeHero().x.toFixed(1)},${g.activeHero().z.toFixed(1)} hp=${g.activeHero().hp.toFixed(0)}`
      : `mode=${run.mode} no game`;
  }
  const summary = ui.summaries[0] ?? null;
  const events = ui.banners.map((b) => `${b.title} [${b.tone}]`);
  const damage = run.game ? { ...run.game.stats.damageBySource } : {};
  const damageTaken = run.game ? { ...run.game.stats.damageTakenBySource } : {};
  const deathsByIslet = run.game ? { ...run.game.stats.deathsByIslet } : {};
  const arenaDurations = run.metrics.arenaDurations.slice(1, 4);
  const bossDuration = run.metrics.bossDuration;
  const lostAtIslet = run.metrics.lostAtIslet;
  const runSpawned = run.game ? run.game.stats.spawned : 0;
  const firstBoonAt = run.metrics.firstBoonAt;
  const whileAlly = run.game?.stats.damageBySourceWhileAlly ?? {};
  const teamPresentDamage = Object.values(whileAlly).reduce((a, b) => a + b, 0);
  const allyPresentDamage = whileAlly.assist ?? 0;
  run.dispose();
  return {
    seed,
    summary,
    stuck,
    frames,
    detail,
    events,
    damage,
    damageTaken,
    deathsByIslet,
    arenaDurations,
    bossDuration,
    lostAtIslet,
    spawned: runSpawned,
    firstBoonAt,
    allyPresentDamage,
    teamPresentDamage,
  };
}

function median2(values: number[]): number {
  if (values.length === 0) return 0;
  const arr = [...values].sort((a, b) => a - b);
  const m = Math.floor(arr.length / 2);
  return arr.length % 2 === 1 ? arr[m] : (arr[m - 1] + arr[m]) / 2;
}

interface Suite {
  winRate: number;
  stuck: number;
  finished: number;
  total: number;
  medWin: number;
  medBoss: number;
  arena1Losses: number;
  tamesAvg: number;
  medFirstBoon: number;
  allyShare: number;
}

async function runSuite(label: string, autoAim: boolean, seedCount: number): Promise<Suite> {
  const results: RunResult[] = [];
  const damageTotals: Record<string, number> = {};
  let allyPresentDamage = 0;
  let teamPresentDamage = 0;
  const damageTakenTotals: Record<string, number> = {};
  for (let i = 0; i < seedCount; i++) {
    const seed = START_SEED + i;
    const r = await runOne(seed, autoAim);
    results.push(r);
    allyPresentDamage += r.allyPresentDamage;
    teamPresentDamage += r.teamPresentDamage;
    for (const [k, v] of Object.entries(r.damage)) damageTotals[k] = (damageTotals[k] ?? 0) + v;
    for (const [k, v] of Object.entries(r.damageTaken)) damageTakenTotals[k] = (damageTakenTotals[k] ?? 0) + v;
    if (r.stuck) {
      console.log(`STUCK seed ${r.seed}: ${r.detail}`);
    } else if (r.summary) {
      console.log(
        `seed ${r.seed}: ${r.summary.won ? 'WIN' : 'LOSS'} ${r.summary.seconds}s defeated=${r.summary.defeated} ` +
          `tamed=${r.summary.tamed.length} reactions=${r.summary.reactions} boss=${r.bossDuration.toFixed(0)}s ` +
          `arenas=${r.arenaDurations.map((x) => x.toFixed(0)).join('/')} lostAt=${r.lostAtIslet} spawned=${r.spawned}`
      );
    }
  }
  const wins = results.filter((r) => r.summary?.won);
  const stuckCount = results.filter((r) => r.stuck).length;
  const finished = results.filter((r) => r.summary);
  const winRate = finished.length > 0 ? wins.length / finished.length : 0;
  const winTimes = wins.map((r) => r.summary!.seconds);
  const allTimes = finished.map((r) => r.summary!.seconds);
  const bossWins = wins.map((r) => r.bossDuration);
  const arena1Losses = finished.filter((r) => r.lostAtIslet === 1).length / Math.max(1, finished.length);
  const firstBoons = finished.filter((r) => r.firstBoonAt >= 0).map((r) => r.firstBoonAt);
  const firstBoonMax = firstBoons.reduce((a, b) => Math.max(a, b), 0);
  const tamesAvg = finished.reduce((a, r) => a + (r.summary?.tamed.length ?? 0), 0) / Math.max(1, finished.length);
  const reachedArena: number[][] = [[], [], []];
  const arenaDeaths: number[][] = [[], [], []];
  let bossDeaths = 0;
  for (const r of finished) {
    for (let i = 0; i < 3; i++) {
      if (r.arenaDurations[i] > 0) reachedArena[i].push(r.arenaDurations[i]);
      arenaDeaths[i].push(r.deathsByIslet[i + 1] ?? 0);
    }
    bossDeaths += r.deathsByIslet[4] ?? 0;
  }
  const boonPicks = new Map<string, { picks: number; wins: number }>();
  for (const r of finished) {
    if (!r.summary) continue;
    for (const b of r.summary.boons) {
      const entry = boonPicks.get(b.id) ?? { picks: 0, wins: 0 };
      entry.picks++;
      if (r.summary.won) entry.wins++;
      boonPicks.set(b.id, entry);
    }
  }
  const lines: string[] = [
    '',
    `=== FULL RUN REPORT: ${label} (${seedCount} seeds) ===`,
    `win rate: ${(winRate * 100).toFixed(1)}% (${wins.length}/${finished.length})`,
    `median winning run: ${median2(winTimes).toFixed(1)}s (${(median2(winTimes) / 60).toFixed(1)} min)`,
    `median all finished runs: ${median2(allTimes).toFixed(1)}s`,
    `median boss fight (wins): ${median2(bossWins).toFixed(1)}s (${(median2(bossWins) / 60).toFixed(2)} min)`,
    `arena 1 loss rate: ${(arena1Losses * 100).toFixed(1)}% (${finished.filter((r) => r.lostAtIslet === 1).length}/${finished.length})`,
    `tames per run: ${tamesAvg.toFixed(2)}`,
    `first boon: median ${median2(firstBoons).toFixed(0)}s, slowest ${firstBoonMax.toFixed(0)}s (${firstBoons.length}/${finished.length} runs reached it)`,
    `stuck runs: ${stuckCount}`,
    `per-arena median duration: A1=${median2(reachedArena[0]).toFixed(0)}s A2=${median2(reachedArena[1]).toFixed(0)}s A3=${median2(reachedArena[2]).toFixed(0)}s boss=${median2(bossWins).toFixed(0)}s`,
    `deaths per arena (avg): A1=${(arenaDeaths[0].reduce((a, b) => a + b, 0) / Math.max(1, finished.length)).toFixed(2)} A2=${(arenaDeaths[1].reduce((a, b) => a + b, 0) / Math.max(1, finished.length)).toFixed(2)} A3=${(arenaDeaths[2].reduce((a, b) => a + b, 0) / Math.max(1, finished.length)).toFixed(2)} boss=${(bossDeaths / Math.max(1, finished.length)).toFixed(2)}`,
    `damage dealt by source: ${Object.entries(damageTotals)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k}=${Math.round(v)}`)
      .join(', ')}`,
    `ally damage share while present: ${teamPresentDamage > 0 ? ((allyPresentDamage / teamPresentDamage) * 100).toFixed(1) : '0.0'}% (ally=${Math.round(allyPresentDamage)} team=${Math.round(teamPresentDamage)})`,
    `damage taken by source: ${Object.entries(damageTakenTotals)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k}=${Math.round(v)}`)
      .join(', ')}`,
    `boon win rates: ${Array.from(boonPicks.entries())
      .sort((a, b) => b[1].picks - a[1].picks)
      .map(([id, v]) => `${id}=${v.wins}/${v.picks} (${((v.wins / v.picks) * 100).toFixed(0)}%)`)
      .join(', ')}`,
    '',
  ];
  writeSync(1, lines.join('\n'));
  return {
    winRate,
    stuck: stuckCount,
    finished: finished.length,
    total: seedCount,
    medWin: median2(winTimes),
    medBoss: median2(bossWins),
    arena1Losses,
    tamesAvg,
    medFirstBoon: median2(firstBoons),
    allyShare: teamPresentDamage > 0 ? allyPresentDamage / teamPresentDamage : 0,
  };
}

test('headless full run: explicit-aim bot stays in its balance band', async () => {
  const n = Number(OVERRIDE ?? 120);
  const s = await runSuite('explicit aim', false, n);
  expect(s.stuck).toBe(0);
  expect(s.finished).toBe(n);
  expect(s.winRate).toBeGreaterThanOrEqual(0.45);
  expect(s.winRate).toBeLessThanOrEqual(0.7);
  expect(s.medWin).toBeGreaterThanOrEqual(300);
  expect(s.medWin).toBeLessThanOrEqual(420);
  expect(s.medBoss).toBeGreaterThanOrEqual(60);
  expect(s.medBoss).toBeLessThanOrEqual(130);
  expect(s.medFirstBoon).toBeLessThanOrEqual(90);
  expect(s.arena1Losses).toBeLessThan(0.03);
  expect(s.tamesAvg).toBeGreaterThanOrEqual(3);
  expect(s.allyShare).toBeGreaterThanOrEqual(0.12);
  expect(s.allyShare).toBeLessThanOrEqual(0.18);
}, 300000);

test('headless full run: auto-aim bot wins 45-70% over 120 seeds', async () => {
  const n = Number(OVERRIDE ?? 120);
  const s = await runSuite('auto aim', true, n);
  expect(s.stuck).toBe(0);
  expect(s.finished).toBe(n);
  expect(s.winRate).toBeGreaterThanOrEqual(0.45);
  expect(s.winRate).toBeLessThanOrEqual(0.7);
  expect(s.tamesAvg).toBeGreaterThanOrEqual(3);
  expect(s.allyShare).toBeGreaterThanOrEqual(0.12);
  expect(s.allyShare).toBeLessThanOrEqual(0.18);
}, 300000);
