import { expect, test } from 'vitest';
import { writeSync } from 'node:fs';
import { Vector3 } from 'three';
import { RunFlow } from '../run.ts';
import { createInputFrame } from '../entities.ts';
import type { PlayableId, RunSummary } from '../../core/contracts.ts';
import { FROST } from '../stages/frost.ts';
import { FROST_ISLETS } from '../../world/frost/layout.ts';
import type { FrostRule } from '../frost/rule.ts';
import type { QueenBoss } from '../frost/queen.ts';
import { QUEEN_TUNING } from '../frost/tuning-enemies.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

const SEEDS = Number(process.env.FROST_FULLRUN_SEEDS ?? 80);
const START_SEED = Number(process.env.FROST_FULLRUN_START ?? 4001);
const TEAM_ENV = process.env.FROST_FULLRUN_TEAM;
const TEAM: readonly PlayableId[] | undefined = TEAM_ENV
  ? (TEAM_ENV.split(',').map((s) => s.trim()) as PlayableId[])
  : undefined;
const STARTER: readonly PlayableId[] = ['cinderKit', 'cometPup', 'rippleDrake'];

interface ArenaCounts {
  freezes: number;
  launches: number;
  sweeps: number;
  bowled: number;
}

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
  counts: Record<number, ArenaCounts>;
  sentinelsUsed: number;
  sentinelsWoken: number;
  crownBreaks: number;
  wintersHit: number;
  wintersAvoided: number;
}

function emptyCounts(): ArenaCounts {
  return { freezes: 0, launches: 0, sweeps: 0, bowled: 0 };
}

interface EventLike {
  type: string;
}

async function runOne(seed: number): Promise<RunResult> {
  const world = createStubWorld({ layout: FROST_ISLETS, instantBridges: true });
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const ui = createStubUi();
  const save = createFreshSave();
  save.settings.aim = 'auto';
  const run = new RunFlow({ stage, world, vfx, audio, ui, save, seed, delayScale: 0 });
  run.init();
  run.startRun({ stage: FROST.id, islet: 0, autopilot: true, team: TEAM ? [...TEAM] : undefined });
  const frame = createInputFrame();
  const dt = 1 / 60;
  const focus = new Vector3();
  const maxFrames = 60 * 60 * 18;
  let frames = 0;
  let stuck = false;
  const counts: Record<number, ArenaCounts> = {};
  const countsAt = (isl: number): ArenaCounts => {
    let c = counts[isl];
    if (!c) {
      c = emptyCounts();
      counts[isl] = c;
    }
    return c;
  };
  const deathsBySource: Record<string, number> = {};
  let sentinelsUsed = 0;
  let sentinelsWoken = 0;
  let crownBreaks = 0;
  let wintersHit = 0;
  let wintersAvoided = 0;
  const game0 = run.game;
  let pushWrapped = false;
  let prevCrown = 3;
  let prevBossStunned = false;
  let winterOpen = false;
  let winterBit = false;
  let prevBite = 0;
  const slideHits = new Map<number, number>();
  const slideIslet = new Map<number, number>();
  const seenSlide = new Set<number>();
  if (game0) {
    const g = game0;
    const rule = g.rule as FrostRule | null;
    rule?.onQueenStruck?.((_gm, kind) => {
      if (kind === 'sentinel') sentinelsUsed++;
    });
    rule?.onSentinelWake?.(() => {
      sentinelsWoken++;
    });
  }
  let prevDrift: FrostRule | null = null;
  while (frames < maxFrames) {
    frames++;
    const g = run.game;
    if (g) {
      if (!pushWrapped || (g.events as unknown as { __wrapped?: boolean }).__wrapped !== true) {
        pushWrapped = true;
        const ev = g.events as EventLike[] & { __wrapped?: boolean };
        const orig = ev.push.bind(ev);
        ev.push = (...items: EventLike[]): number => {
          for (const it of items) {
            const isl = g.islet;
            if (it.type === 'freeze') countsAt(isl).freezes++;
            else if (it.type === 'blockLaunch') countsAt(isl).launches++;
            else if (it.type === 'sweep') countsAt(isl).sweeps++;
          }
          return orig(...items);
        };
        ev.__wrapped = true;
      }
      if (g.rule !== prevDrift) {
        prevDrift = g.rule as FrostRule;
        prevDrift?.onQueenStruck?.((_gm, kind) => {
          if (kind === 'sentinel') sentinelsUsed++;
        });
        prevDrift?.onSentinelWake?.(() => {
          sentinelsWoken++;
        });
      }
    }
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
      const frozRule = g.rule as FrostRule | null;
      if (frozRule?.blocks) {
        seenSlide.clear();
        for (const blk of frozRule.blocks) {
          if (blk.kind !== 'enemy' || blk.state !== 'slide') continue;
          seenSlide.add(blk.id);
          const prev = slideHits.get(blk.id) ?? 0;
          if (blk.hits > prev) slideHits.set(blk.id, blk.hits);
          if (!slideIslet.has(blk.id)) slideIslet.set(blk.id, g.islet);
        }
        for (const [id, hits] of slideHits) {
          if (seenSlide.has(id)) continue;
          countsAt(slideIslet.get(id) ?? g.islet).bowled += hits;
          slideHits.delete(id);
          slideIslet.delete(id);
        }
      }
      const boss = g.boss as unknown as QueenBoss | null;
      if (boss && (boss.wild as string) === 'frostQueen') {
        const crown = boss.crown ?? QUEEN_TUNING.crown.plates;
        if (prevCrown > 0 && crown === 0) crownBreaks++;
        prevCrown = crown;
        const stunned = boss.state === 'stunned';
        if (stunned && !prevBossStunned && crown === 0) {
          // counted by the crown transition above
        }
        prevBossStunned = stunned;
        const wPhase = boss.winter?.phase ?? 0;
        if (wPhase > 0 && !winterOpen) {
          winterOpen = true;
          winterBit = false;
          prevBite = g.stats.damageTakenBySource.winterBite ?? 0;
        } else if (wPhase > 0 && winterOpen) {
          if ((g.stats.damageTakenBySource.winterBite ?? 0) > prevBite) winterBit = true;
        } else if (wPhase === 0 && winterOpen) {
          winterOpen = false;
          if (winterBit) wintersHit++;
          else wintersAvoided++;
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
      ? `mode=${run.mode} islet=${g.islet} dir=${g.director.state} enemies=${g.enemies.map((e) => `${e.wild}:${e.hp.toFixed(0)}:${e.state}`).join(',')} blocks=${(g.rule as FrostRule | null)?.blocks.map((b) => `${b.kind}:${b.state}:${b.left.toFixed(2)}`).join(',')} hero=${g.activeHero().x.toFixed(1)},${g.activeHero().z.toFixed(1)} hp=${g.activeHero().hp.toFixed(0)}`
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
    counts,
    sentinelsUsed,
    sentinelsWoken,
    crownBreaks,
    wintersHit,
    wintersAvoided,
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

test('headless frost full run: bot plays Frostpeak Summit within the design targets', async () => {
  const results: RunResult[] = [];
  const lines: string[] = [];
  for (let i = 0; i < SEEDS; i++) {
    const r = await runOne(START_SEED + i);
    results.push(r);
    if (r.stuck) {
      lines.push(`STUCK seed ${r.seed}: ${r.detail}`);
    } else if (r.summary) {
      const min = (r.summary.seconds / 60).toFixed(1);
      const c = (isl: number): ArenaCounts => r.counts[isl] ?? emptyCounts();
      const fmt = (isl: number): string =>
        `f${c(isl).freezes}/l${c(isl).launches}/b${c(isl).bowled.toFixed(1)}/s${c(isl).sweeps}`;
      lines.push(
        `seed ${r.seed}: ${r.summary.won ? 'WIN' : 'LOSS'} ${r.summary.seconds}s (${min} min) ` +
          `defeated=${r.summary.defeated} lostAt=${r.lostAtIslet} ` +
          `arenas=${r.arenaDurations.map((x) => x.toFixed(0)).join('/')} boss=${r.bossDuration.toFixed(0)}s ` +
          `[${fmt(1)} | ${fmt(2)} | ${fmt(3)} | ${fmt(4)}] ` +
          `sent=${r.sentinelsUsed}U/${r.sentinelsWoken}W crown=${r.crownBreaks} winter=${r.wintersHit}H/${r.wintersAvoided}A`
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
  const avgCount = (isl: number, key: keyof ArenaCounts): number =>
    mean(finished.map((r) => (r.counts[isl] ?? emptyCounts())[key]));
  const arenaLabel = ['A1', 'A2', 'A3', 'boss'];
  const freezeAvg = [1, 2, 3, 4].map((i) => avgCount(i, 'freezes'));
  const launchAvg = [1, 2, 3, 4].map((i) => avgCount(i, 'launches'));
  const bowlAvg = [1, 2, 3, 4].map((i) => avgCount(i, 'bowled'));
  const sweepAvg = [1, 2, 3, 4].map((i) => avgCount(i, 'sweeps'));
  const fmtRow = (name: string, vals: number[]): string =>
    `${name}: ${vals.map((v, i) => `${arenaLabel[i]}=${v.toFixed(2)}`).join(' ')}`;
  const launchArenaMean = (launchAvg[0]! + launchAvg[1]! + launchAvg[2]!) / 3;
  const bowlArenaMean = (bowlAvg[0]! + bowlAvg[1]! + bowlAvg[2]!) / 3;
  const sentUsedAvg = mean(finished.map((r) => r.sentinelsUsed));
  const sentWokenAvg = mean(finished.map((r) => r.sentinelsWoken));
  const crownBreaksAvg = mean(finished.map((r) => r.crownBreaks));
  const crownWins = wins.map((r) => r.crownBreaks);
  const crownBreaksMed = median(crownWins);
  const wintersHit = results.reduce((n, r) => n + r.wintersHit, 0);
  const wintersAvoided = results.reduce((n, r) => n + r.wintersAvoided, 0);
  const winterAvoidShare = wintersHit + wintersAvoided > 0 ? wintersAvoided / (wintersHit + wintersAvoided) : 0;
  const maxSourceShare = dmgTotal > 0 ? Math.max(...Object.values(dmgAvg).map((v) => v / dmgTotal)) : 0;
  const bossMed = median(wins.map((r) => r.bossDuration));
  const fmtArena = (s: number): string => `${s.toFixed(0)}s (${(s / 60).toFixed(1)}m)`;
  const report = [
    '',
    `=== FROST FULL RUN REPORT (${SEEDS} seeds${TEAM ? `, team=${TEAM.join('+')}` : ''}) ===`,
    ...lines,
    `win rate: ${(winRate * 100).toFixed(1)}% (${wins.length}/${finished.length}), stuck=${stuck}`,
    `median winning run: ${median(winMinutes).toFixed(1)} min`,
    `where it lost: ${JSON.stringify(lossesAt)}`,
    `median per-arena: A1=${fmtArena(arenaMedians[0]!)} A2=${fmtArena(arenaMedians[1]!)} A3=${fmtArena(arenaMedians[2]!)} ` +
      `boss=${bossMed.toFixed(0)}s (${(bossMed / 60).toFixed(1)}m)`,
    `median deaths by islet: ${JSON.stringify([1, 2, 3, 4].map((i) => median(finished.map((r) => r.deathsByIslet[i] ?? 0))))}`,
    `deaths by source: ${JSON.stringify(deathsBySource)}`,
    `damage taken avg: ${JSON.stringify(dmgShare)} (max source share ${(maxSourceShare * 100).toFixed(1)}%)`,
    fmtRow('freezes per arena', freezeAvg),
    fmtRow('launches per arena', launchAvg),
    fmtRow('enemies bowled per arena', bowlAvg),
    fmtRow('sweeps per arena', sweepAvg),
    `launches mean(A1-A3)=${launchArenaMean.toFixed(2)} bowled mean(A1-A3)=${bowlArenaMean.toFixed(2)}`,
    `sentinels used=${sentUsedAvg.toFixed(2)} woken=${sentWokenAvg.toFixed(2)} per fight`,
    `crown breaks per fight avg=${crownBreaksAvg.toFixed(2)} median(wins)=${crownBreaksMed.toFixed(2)}`,
    `Long Winters: hit=${wintersHit} avoided=${wintersAvoided} avoided share=${(winterAvoidShare * 100).toFixed(1)}%`,
    '',
  ];
  writeSync(1, report.join('\n'));
  expect(stuck).toBe(0);
  expect(finished.length).toBe(SEEDS);
  if (!TEAM || (TEAM.length === STARTER.length && TEAM.every((t, i) => t === STARTER[i]))) {
    expect(winRate).toBeGreaterThanOrEqual(0.6);
    expect(winRate).toBeLessThanOrEqual(0.75);
    expect(bossMed).toBeGreaterThanOrEqual(80);
    expect(bossMed).toBeLessThanOrEqual(125);
    for (const m of arenaMedians) {
      expect(m).toBeGreaterThanOrEqual(50);
      expect(m).toBeLessThanOrEqual(95);
    }
    expect(launchArenaMean).toBeGreaterThanOrEqual(5);
    expect(bowlArenaMean).toBeGreaterThanOrEqual(1.5);
    expect(crownBreaksMed).toBeGreaterThanOrEqual(1);
    expect(crownBreaksMed).toBeLessThanOrEqual(2);
    expect(maxSourceShare).toBeLessThanOrEqual(0.35);
  } else {
    expect(winRate).toBeGreaterThanOrEqual(0.35);
    expect(winRate).toBeLessThanOrEqual(0.8);
  }
}, 3600000);
