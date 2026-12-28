import { writeSync } from 'node:fs';
import { RunFlow } from '../run.ts';
import { createInputFrame } from '../entities.ts';
import type { PlayableId, RunSummary, WildId } from '../../core/contracts.ts';
import { PLAYABLES } from '../tuning.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';
import { fullStrength } from './helpers.ts';

const WILD_IDS: readonly WildId[] = ['fernhop', 'zephyrPip', 'honeyguard'];

export interface TeamBalanceResult {
  team: PlayableId[];
  label: string;
  mode: 'auto' | 'explicit';
  seeds: number;
  finished: number;
  wins: number;
  winRate: number;
  stuck: number;
  runErrors: number;
  medWin: number;
  medBoss: number;
  lostAt: Record<number, number>;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const a = [...values].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 === 1 ? a[m]! : (a[m - 1]! + a[m]!) / 2;
}

async function runOne(
  seed: number,
  autoAim: boolean,
  team: readonly PlayableId[],
  durationScale = 1
): Promise<{
  summary: RunSummary | null;
  stuck: boolean;
  error: string | null;
  bossDuration: number;
  lostAt: number;
}> {
  const world = createStubWorld();
  const vfx = createStubVfx();
  const audio = createStubAudio();
  const stage = createStubStage();
  const ui = createStubUi();
  const save = createFreshSave();
  save.settings.aim = autoAim ? 'auto' : 'mouse';
  save.tutorialDone = true;
  save.team = [...team];
  save.tamed = team.filter((id): id is WildId => (WILD_IDS as readonly string[]).includes(id));
  const run = new RunFlow({ stage, world, vfx, audio, ui, save, seed, delayScale: 0 });
  const frame = createInputFrame();
  let frames = 0;
  let stuck = false;
  let error: string | null = null;
  try {
    run.initForRun({ islet: 0, autopilot: true, team: [...team] });
    fullStrength(run.game!);
    const maxFrames = Math.round((60 * 60 * 20) / durationScale);
    while (frames < maxFrames) {
      frames++;
      run.update(frame, 1 / 60, 1 / 60);
      world.update(1 / 60, run.game!.tmpVec.set(0, 0, 0));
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
    if (ui.summaries.length === 0) stuck = true;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const summary = ui.summaries[0] ?? null;
  const bossDuration = run.metrics.bossDuration;
  const lostAt = run.metrics.lostAtIslet;
  run.dispose();
  return { summary, stuck, error, bossDuration, lostAt };
}

export async function runTeamBalance(
  team: readonly PlayableId[],
  autoAim: boolean,
  seedCount = 40,
  startSeed = 3000
): Promise<TeamBalanceResult> {
  let finished = 0;
  let wins = 0;
  let stuck = 0;
  let runErrors = 0;
  const winTimes: number[] = [];
  const bossTimes: number[] = [];
  const lostAt: Record<number, number> = {};
  for (let i = 0; i < seedCount; i++) {
    const seed = startSeed + i;
    const r = await runOne(seed, autoAim, team);
    if (r.error) {
      runErrors++;
      console.error(`TEAM ERROR ${team.join(',')} seed ${seed}: ${r.error}`);
    }
    if (r.stuck) {
      stuck++;
      console.error(`TEAM STUCK ${team.join(',')} seed ${seed}`);
    }
    if (r.summary) {
      finished++;
      if (!r.summary.won) lostAt[r.lostAt] = (lostAt[r.lostAt] ?? 0) + 1;
      if (r.summary.won) {
        wins++;
        winTimes.push(r.summary.seconds);
        bossTimes.push(r.bossDuration);
      }
    }
  }
  const winRate = finished > 0 ? wins / finished : 0;
  const label = team.map((id) => PLAYABLES[id].name).join(' + ');
  const res: TeamBalanceResult = {
    team: [...team],
    label,
    mode: autoAim ? 'auto' : 'explicit',
    seeds: seedCount,
    finished,
    wins,
    winRate,
    stuck,
    runErrors,
    medWin: median(winTimes),
    medBoss: median(bossTimes),
    lostAt,
  };
  writeSync(
    1,
    `TEAM ${label.padEnd(34)} ${res.mode.padEnd(8)} ${(winRate * 100).toFixed(1).padStart(5)}% ` +
      `(${wins}/${finished}) medWin=${res.medWin.toFixed(0)}s boss=${res.medBoss.toFixed(0)}s lost=${JSON.stringify(lostAt)} stuck=${stuck} errors=${runErrors}\n`
  );
  return res;
}
