import { expect, test } from 'vitest';
import { writeSync } from 'node:fs';
import { Vector3 } from 'three';
import type { Bonds, PlayableId, WildId } from '../../core/contracts.ts';
import { createInputFrame } from '../entities.ts';
import { RunFlow } from '../run.ts';
import { getBlightRule } from '../second/blight-rule.ts';
import { HERO_ORDER } from '../tuning.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

const SEEDS = Number(process.env.FULLRUN_SEEDS ?? 40);
const TEAM = (process.env.FULLRUN_TEAM?.split(',') as PlayableId[] | undefined) ?? [...HERO_ORDER];
const FIRST = Number(process.env.FULLRUN_START ?? 3001);

/** Level 5 with both points placed: the weakest team that may enter. */
function levelFive(team: readonly PlayableId[]): Bonds {
  const points = { attack: 1, defense: 1, speed: 0, arcane: 0 };
  return Object.fromEntries(team.map((id) => [id, { xp: 500, points }])) as Bonds;
}

let ticks = 0;
let inBlight = 0;
let covered = 0;

async function runOne(seed: number, team: PlayableId[], bonds: Bonds) {
  const world = createStubWorld();
  const ui = createStubUi();
  const save = createFreshSave();
  save.team = team;
  save.tamed = team.filter((id) => !(HERO_ORDER as readonly PlayableId[]).includes(id)) as WildId[];
  save.bonds = bonds;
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
  run.startRun({ islet: 0, autopilot: true, team, stage: 'meadow', second: true });
  const frame = createInputFrame();
  const focus = new Vector3();
  for (let i = 0; i < 60 * 60 * 20 && ui.summaries.length === 0; i++) {
    run.update(frame, 1 / 60, 1 / 60);
    world.update(1 / 60, focus);
    const rule = i % 30 === 0 && run.game ? getBlightRule(run.game) : null;
    if (rule?.field) {
      const { field } = rule;
      const hero = run.game!.activeHero();
      ticks++;
      if (rule.blighted(hero.x, hero.z)) inBlight++;
      covered +=
        (field.data.reduce((n, v) => n + (v > 127 ? 1 : 0), 0) * (field.span / 64) ** 2) /
        (Math.PI * field.radius ** 2);
    }
    const flow = run.mode === 'transition' || run.mode === 'ending' || run.mode === 'summary';
    if (flow || i % 30 === 0) for (let k = 0; k < (flow ? 24 : 1); k++) await Promise.resolve();
  }
  const { metrics } = run;
  const out = {
    summary: ui.summaries[0] ?? null,
    taken: { ...run.game!.stats.damageTakenBySource },
    lostAt: metrics.lostAtIslet,
    arenas: metrics.arenaDurations.slice(1, 4),
    boss: metrics.bossDuration,
    saved: save.second.meadow?.cleared === true,
  };
  run.dispose();
  return out;
}

test('a level 5 team can win the Meadow at Midnight, but not every time', async () => {
  const taken: Record<string, number> = {};
  const lost: Record<number, number> = {};
  const wins: Awaited<ReturnType<typeof runOne>>[] = [];
  let reactions = 0;
  for (let i = 0; i < SEEDS; i++) {
    const r = await runOne(FIRST + i, TEAM, levelFive(TEAM));
    expect(r.summary, `seed ${FIRST + i} got stuck`).not.toBeNull();
    expect(r.saved).toBe(r.summary!.won);
    reactions += r.summary!.reactions;
    for (const [k, v] of Object.entries(r.taken)) taken[k] = (taken[k] ?? 0) + v;
    if (r.summary!.won) wins.push(r);
    else lost[r.lostAt] = (lost[r.lostAt] ?? 0) + 1;
  }
  const mid = (list: number[]): number => list.sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;
  writeSync(
    1,
    `midnight ${TEAM.join('+')}: ${wins.length}/${SEEDS} won in ${mid(wins.map((r) => r.summary!.seconds))}s, boss ${mid(wins.map((r) => r.boss)).toFixed(0)}s,` +
      ` arenas ${[0, 1, 2].map((n) => mid(wins.map((r) => r.arenas[n]!)).toFixed(0)).join('/')}, lost at ${JSON.stringify(lost)},` +
      ` ${(reactions / SEEDS).toFixed(0)} combos a run, taken ${JSON.stringify(Object.fromEntries(Object.entries(taken).map(([k, v]) => [k, Math.round(v / SEEDS)])))}, in blight ${((100 * inBlight) / ticks).toFixed(0)}% of the fights, blighted ${((100 * covered) / ticks).toFixed(0)}% of the ground\n`
  );
  const rate = wins.length / SEEDS;
  expect(rate).toBeGreaterThanOrEqual(0.25);
  expect(rate).toBeLessThanOrEqual(0.65);
}, 300000);
