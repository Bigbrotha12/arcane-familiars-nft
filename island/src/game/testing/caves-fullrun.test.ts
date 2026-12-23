import { expect, test } from 'vitest';
import { writeSync } from 'node:fs';
import { Vector3 } from 'three';
import { RunFlow } from '../run.ts';
import { createInputFrame } from '../entities.ts';
import type { RunSummary, PlayableId } from '../../core/contracts.ts';
import { CAVES } from '../stages/caves.ts';
import { CAVES_ISLETS } from '../../world/caves/layout.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

const SEEDS = Number(process.env.CAVES_FULLRUN_SEEDS ?? 40);
const START_SEED = Number(process.env.CAVES_FULLRUN_START ?? 2001);
const TEAM = process.env.CAVES_FULLRUN_TEAM?.split(',') as PlayableId[] | undefined;

interface RunResult {
  seed: number;
  summary: RunSummary | null;
  stuck: boolean;
  frames: number;
  detail: string;
  arenaDurations: number[];
  bossDuration: number;
  lostAtIslet: number;
  damageTaken: Record<string, number>;
  deathsByIslet: Record<number, number>;
  heroHp: number;
}

async function runOne(seed: number): Promise<RunResult> {
  const world = createStubWorld({ layout: CAVES_ISLETS, instantBridges: true });
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const ui = createStubUi();
  const save = createFreshSave();
  save.settings.aim = 'auto';
  const run = new RunFlow({ stage, world, vfx, audio, ui, save, seed, delayScale: 0 });
  run.init();
  run.startRun({ stage: CAVES.id, islet: 0, autopilot: true, team: TEAM ? [...TEAM] : undefined });
  const frame = createInputFrame();
  const dt = 1 / 60;
  const focus = new Vector3();
  const maxFrames = 60 * 60 * 16;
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
  const arenaDurations = run.metrics.arenaDurations.slice(1, 4);
  const bossDuration = run.metrics.bossDuration;
  const lostAtIslet = run.metrics.lostAtIslet;
  const damageTaken = run.game ? { ...run.game.stats.damageTakenBySource } : {};
  const deathsByIslet = run.game ? { ...run.game.stats.deathsByIslet } : {};
  const heroHp = run.game ? Math.round(run.game.heroes.reduce((n, h) => n + h.hp, 0)) : 0;
  run.dispose();
  return {
    seed,
    summary,
    stuck,
    frames,
    detail,
    arenaDurations,
    bossDuration,
    lostAtIslet,
    damageTaken,
    deathsByIslet,
    heroHp,
  };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const arr = [...values].sort((a, b) => a - b);
  const m = Math.floor(arr.length / 2);
  return arr.length % 2 === 1 ? arr[m]! : (arr[m - 1]! + arr[m]!) / 2;
}

test('headless caves full run: starter team bot wins 45-75% over 40 seeds with a 60-130 s boss', async () => {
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
          `arenas=${r.arenaDurations.map((x) => x.toFixed(0)).join('/')} boss=${r.bossDuration.toFixed(0)}s`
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
  const report = [
    '',
    `=== CAVES FULL RUN REPORT (${SEEDS} seeds) ===`,
    ...lines,
    `win rate: ${(winRate * 100).toFixed(1)}% (${wins.length}/${finished.length}), stuck=${stuck}`,
    `median winning run: ${median(winMinutes).toFixed(1)} min`,
    `where it lost: ${JSON.stringify(lossesAt)}`,
    `median per-arena: A1=${median(finished.map((r) => r.arenaDurations[0] ?? 0)).toFixed(0)}s ` +
      `A2=${median(finished.map((r) => r.arenaDurations[1] ?? 0)).toFixed(0)}s ` +
      `A3=${median(finished.map((r) => r.arenaDurations[2] ?? 0)).toFixed(0)}s ` +
      `boss=${median(wins.map((r) => r.bossDuration)).toFixed(0)}s`,
    `median deaths by islet: ${JSON.stringify([1, 2, 3, 4].map((i) => median(finished.map((r) => r.deathsByIslet[i] ?? 0))))}`,
    `damage taken avg: ${JSON.stringify(
      (() => {
        const out: Record<string, number> = {};
        for (const r of finished)
          for (const [k, v] of Object.entries(r.damageTaken)) out[k] = (out[k] ?? 0) + v / finished.length;
        for (const k of Object.keys(out)) out[k] = Math.round(out[k]!);
        return out;
      })()
    )}`,
    '',
  ];
  writeSync(1, report.join('\n'));
  expect(stuck).toBe(0);
  expect(finished.length).toBe(SEEDS);
  expect(winRate).toBeGreaterThanOrEqual(0.45);
  expect(winRate).toBeLessThanOrEqual(0.75);
  const medianBoss = median(wins.map((r) => r.bossDuration));
  expect(medianBoss).toBeGreaterThanOrEqual(60);
  expect(medianBoss).toBeLessThanOrEqual(130);
}, 600000);
