import { expect, test } from 'vitest';
import { writeSync } from 'node:fs';
import { Vector3 } from 'three';
import { RunFlow } from '../run.ts';
import { createInputFrame } from '../entities.ts';
import type { PlayableId, RunSummary } from '../../core/contracts.ts';
import { EMBER } from '../stages/ember.ts';
import { EMBER_ISLETS } from '../../world/ember/layout.ts';
import type { EmberRule } from '../ember/rule.ts';
import { titanStateOf } from '../ember/titan.ts';
import { emberPlan } from '../ember/bot-ember.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

const SEEDS = Number(process.env.EMBER_FULLRUN_SEEDS ?? 80);
const START_SEED = Number(process.env.EMBER_FULLRUN_START ?? 2001);
const TEAM_ENV = process.env.EMBER_FULLRUN_TEAM;
const TEAM: readonly PlayableId[] | undefined = TEAM_ENV
  ? (TEAM_ENV.split(',').map((s) => s.trim()) as PlayableId[])
  : undefined;
const STARTER: readonly PlayableId[] = ['cinderKit', 'cometPup', 'rippleDrake'];

interface RunResult {
  seed: number;
  summary: RunSummary | null;
  stuck: boolean;
  detail: string;
  arenaDurations: number[];
  bossDuration: number;
  lostAtIslet: number;
  damageTaken: Record<string, number>;
  deathsByIslet: Record<number, number>;
  deathsBySource: Record<string, number>;
  burstsByIslet: Record<number, number>;
  drinksDenied: number;
  drinksAllowed: number;
}

async function runOne(seed: number): Promise<RunResult> {
  const world = createStubWorld({ layout: EMBER_ISLETS, instantBridges: true });
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const ui = createStubUi();
  const save = createFreshSave();
  save.settings.aim = 'auto';
  const run = new RunFlow({ stage, world, vfx, audio, ui, save, seed, delayScale: 0 });
  run.init();
  run.startRun({ stage: EMBER.id, islet: 0, autopilot: true, team: TEAM ? [...TEAM] : undefined });
  const frame = createInputFrame();
  const dt = 1 / 60;
  const focus = new Vector3();
  const maxFrames = 60 * 60 * 16;
  let frames = 0;
  let stuck = false;
  const burstsByIslet: Record<number, number> = {};
  let drinksDenied = 0;
  let drinksAllowed = 0;
  const deathsBySource: Record<string, number> = {};
  const game0 = run.game;
  if (game0) {
    const rule = game0.rule as EmberRule | null;
    rule?.onBurst?.(() => {
      const isl = game0.islet;
      burstsByIslet[isl] = (burstsByIslet[isl] ?? 0) + 1;
    });
  }
  let prevDrinkMode = false;
  while (frames < maxFrames) {
    frames++;
    const g = run.game;
    let deathsBefore = 0;
    let dmgBefore: Record<string, number> = {};
    if (g) {
      deathsBefore = Object.values(g.stats.deathsByIslet).reduce((n, v) => n + v, 0);
      dmgBefore = { ...g.stats.damageTakenBySource };
    }
    run.update(frame, dt, dt);
    if (g) {
      const deathsNow = Object.values(g.stats.deathsByIslet).reduce((n, v) => n + v, 0);
      if (deathsNow > deathsBefore) {
        let bestSrc = 'unknown';
        let bestDelta = -1;
        for (const [k, v] of Object.entries(g.stats.damageTakenBySource)) {
          const delta = v - (dmgBefore[k] ?? 0);
          if (delta > bestDelta) {
            bestDelta = delta;
            bestSrc = k;
          }
        }
        deathsBySource[bestSrc] = (deathsBySource[bestSrc] ?? 0) + (deathsNow - deathsBefore);
      }
      const boss = g.boss;
      if (boss) {
        const st = titanStateOf(boss);
        if (st) {
          const inDrink = st.mode === 'drink' || st.mode === 'drinkWalk';
          if (prevDrinkMode && !inDrink) {
            if (boss.state === 'stunned') drinksDenied++;
            else if (st.empowered > 0) drinksAllowed++;
          }
          prevDrinkMode = inDrink;
        }
      }
    }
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
      ? `mode=${run.mode} islet=${g.islet} dir=${g.director.state} plan=${emberPlan.active ? `${emberPlan.kind}#${emberPlan.poolIndex} mv=${emberPlan.moveX.toFixed(2)},${emberPlan.moveZ.toFixed(2)} swap=${emberPlan.swapHero}` : 'off'} enemies=${g.enemies.map((e) => `${e.wild}:${e.hp.toFixed(0)}:${e.state}`).join(',')} hero=${g.activeHero().x.toFixed(1)},${g.activeHero().z.toFixed(1)} hp=${g.activeHero().hp.toFixed(0)}`
      : `mode=${run.mode} no game`;
  }
  const summary = ui.summaries[0] ?? null;
  const arenaDurations = run.metrics.arenaDurations.slice(1, 4);
  const bossDuration = run.metrics.bossDuration;
  const lostAtIslet = run.metrics.lostAtIslet;
  const damageTaken = run.game ? { ...run.game.stats.damageTakenBySource } : {};
  const deathsByIslet = run.game ? { ...run.game.stats.deathsByIslet } : {};
  run.dispose();
  return {
    seed,
    summary,
    stuck,
    detail,
    arenaDurations,
    bossDuration,
    lostAtIslet,
    damageTaken,
    deathsByIslet,
    deathsBySource,
    burstsByIslet,
    drinksDenied,
    drinksAllowed,
  };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const arr = [...values].sort((a, b) => a - b);
  const m = Math.floor(arr.length / 2);
  return arr.length % 2 === 1 ? arr[m]! : (arr[m - 1]! + arr[m]!) / 2;
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

test('headless ember full run: bot plays Ember Hollow within the design targets', async () => {
  const results: RunResult[] = [];
  const lines: string[] = [];
  for (let i = 0; i < SEEDS; i++) {
    const r = await runOne(START_SEED + i);
    results.push(r);
    if (r.stuck) {
      lines.push(`STUCK seed ${r.seed}: ${r.detail}`);
    } else if (r.summary) {
      const min = (r.summary.seconds / 60).toFixed(1);
      lines.push(
        `seed ${r.seed}: ${r.summary.won ? 'WIN' : 'LOSS'} ${r.summary.seconds}s (${min} min) ` +
          `defeated=${r.summary.defeated} tamed=${r.summary.tamed.length} lostAt=${r.lostAtIslet} ` +
          `arenas=${r.arenaDurations.map((x) => x.toFixed(0)).join('/')} boss=${r.bossDuration.toFixed(0)}s ` +
          `bursts=${r.burstsByIslet[1] ?? 0}/${r.burstsByIslet[2] ?? 0}/${r.burstsByIslet[3] ?? 0}/${r.burstsByIslet[4] ?? 0} ` +
          `drinks=${r.drinksDenied}D/${r.drinksAllowed}A`
      );
    }
  }
  const finished = results.filter((r) => r.summary);
  const wins = finished.filter((r) => r.summary!.won);
  const stuck = results.filter((r) => r.stuck).length;
  const winRate = finished.length > 0 ? wins.length / finished.length : 0;
  const winMinutes = wins.map((r) => r.summary!.seconds / 60);
  const lossesAt: Record<number, number> = {};
  for (const r of finished) {
    if (r.summary!.won) continue;
    lossesAt[r.lostAtIslet] = (lossesAt[r.lostAtIslet] ?? 0) + 1;
  }
  const arenaMedians = [0, 1, 2].map((a) => median(finished.map((r) => r.arenaDurations[a] ?? 0).filter((v) => v > 0)));
  const dmgAvg: Record<string, number> = {};
  for (const r of finished) {
    for (const [k, v] of Object.entries(r.damageTaken)) dmgAvg[k] = (dmgAvg[k] ?? 0) + v / finished.length;
  }
  let dmgTotal = 0;
  for (const k of Object.keys(dmgAvg)) dmgTotal += dmgAvg[k]!;
  const dmgShare: Record<string, string> = {};
  for (const k of Object.keys(dmgAvg)) {
    dmgShare[k] = `${dmgAvg[k]!.toFixed(0)} (${((dmgAvg[k]! / dmgTotal) * 100).toFixed(0)}%)`;
  }
  const deathsBySource: Record<string, number> = {};
  for (const r of finished) {
    for (const [k, v] of Object.entries(r.deathsBySource)) deathsBySource[k] = (deathsBySource[k] ?? 0) + v;
  }
  const burstsAvg = [1, 2, 3, 4].map((i) => mean(finished.map((r) => r.burstsByIslet[i] ?? 0)));
  const arenaBurstMean = (burstsAvg[0]! + burstsAvg[1]! + burstsAvg[2]!) / 3;
  const totalDenied = results.reduce((n, r) => n + r.drinksDenied, 0);
  const totalAllowed = results.reduce((n, r) => n + r.drinksAllowed, 0);
  const deniedShare = totalDenied + totalAllowed > 0 ? totalDenied / (totalDenied + totalAllowed) : 0;
  const maxSourceShare = dmgTotal > 0 ? Math.max(...Object.values(dmgAvg).map((v) => v / dmgTotal)) : 0;
  const bossMed = median(wins.map((r) => r.bossDuration));
  const fmtArena = (s: number): string => `${s.toFixed(0)}s (${(s / 60).toFixed(1)}m)`;
  const report = [
    '',
    `=== EMBER FULL RUN REPORT (${SEEDS} seeds${TEAM ? `, team=${TEAM.join('+')}` : ''}) ===`,
    ...lines,
    `win rate: ${(winRate * 100).toFixed(1)}% (${wins.length}/${finished.length}), stuck=${stuck}`,
    `median winning run: ${median(winMinutes).toFixed(1)} min`,
    `where it lost: ${JSON.stringify(lossesAt)}`,
    `median per-arena: A1=${fmtArena(arenaMedians[0]!)} A2=${fmtArena(arenaMedians[1]!)} A3=${fmtArena(arenaMedians[2]!)} ` +
      `boss=${bossMed.toFixed(0)}s (${(bossMed / 60).toFixed(1)}m)`,
    `median deaths by islet: ${JSON.stringify([1, 2, 3, 4].map((i) => median(finished.map((r) => r.deathsByIslet[i] ?? 0))))}`,
    `deaths by source: ${JSON.stringify(deathsBySource)}`,
    `damage taken avg: ${JSON.stringify(dmgShare)} (max source share ${(maxSourceShare * 100).toFixed(1)}%)`,
    `bursts per arena avg: A1=${burstsAvg[0]!.toFixed(2)} A2=${burstsAvg[1]!.toFixed(2)} A3=${burstsAvg[2]!.toFixed(2)} boss=${burstsAvg[3]!.toFixed(2)} mean(A1-A3)=${arenaBurstMean.toFixed(2)}`,
    `drinks: denied=${totalDenied} allowed=${totalAllowed} denied share=${(deniedShare * 100).toFixed(1)}%`,
    '',
  ];
  writeSync(1, report.join('\n'));
  expect(stuck).toBe(0);
  expect(finished.length).toBe(SEEDS);
  if (!TEAM || (TEAM.length === STARTER.length && TEAM.every((t, i) => t === STARTER[i]))) {
    expect(winRate).toBeGreaterThanOrEqual(0.6);
    expect(winRate).toBeLessThanOrEqual(0.82);
    expect(bossMed).toBeGreaterThanOrEqual(80);
    expect(bossMed).toBeLessThanOrEqual(120);
    for (const m of arenaMedians) {
      expect(m).toBeGreaterThanOrEqual(50);
      expect(m).toBeLessThanOrEqual(115);
    }
    expect(deniedShare).toBeGreaterThanOrEqual(0.4);
    expect(deniedShare).toBeLessThanOrEqual(0.75);
    expect(maxSourceShare).toBeLessThanOrEqual(0.35);
  } else {
    expect(winRate).toBeGreaterThanOrEqual(0.15);
  }
}, 3600000);
