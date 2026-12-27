import { expect, test } from 'vitest';
import { writeSync } from 'node:fs';
import { Vector3 } from 'three';
import type { Bonds, PlayableId, StageId, WildId } from '../../core/contracts.ts';
import { createInputFrame } from '../entities.ts';
import { RunFlow } from '../run.ts';
import { getBlightRule } from '../second/blight-rule.ts';
import { getDarkRule } from '../second/dark-rule.ts';
import { getBlizzardRule } from '../second/blizzard-rule.ts';
import { getHuntRule } from '../second/hunt-rule.ts';
import { getPenRule } from '../second/pen-rule.ts';
import { getTideRule } from '../second/tide-rule.ts';
import { secondStage } from '../stages/index.ts';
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

/** Shares of the fights, sampled twice a second. */
interface Shares {
  ticks: number;
  inBlight: number;
  covered: number;
  lit: number;
  foes: number;
  darkFoes: number;
  tides: number;
  tideUp: number;
  inTide: number;
  storms: number;
  freezes: number;
  risen: number;
  bites: number;
  scattered: number;
  found: number;
  lines: number;
  cuts: number;
  foesCut: number;
  dried: number;
  pages: number;
  pagesTurned: number;
  crossedLead: number;
}

async function runOne(stage: StageId, seed: number, team: PlayableId[], bonds: Bonds, shares: Shares) {
  const world = createStubWorld(secondStage(stage)!.layout);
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
  run.startRun({ islet: 0, autopilot: true, team, stage, second: true });
  const frame = createInputFrame();
  const focus = new Vector3();
  for (let i = 0; i < 60 * 60 * 20 && ui.summaries.length === 0; i++) {
    run.update(frame, 1 / 60, 1 / 60);
    world.update(1 / 60, focus);
    const rule = i % 30 === 0 && run.game ? getBlightRule(run.game) : null;
    if (rule?.field) {
      const { field } = rule;
      const hero = run.game!.activeHero();
      shares.ticks++;
      if (rule.blighted(hero.x, hero.z)) shares.inBlight++;
      shares.covered +=
        (field.data.reduce((n, v) => n + (v > 127 ? 1 : 0), 0) * (field.span / 64) ** 2) /
        (Math.PI * field.radius ** 2);
    }
    const dark = i % 30 === 0 && run.game && run.game.islet > 0 ? getDarkRule(run.game) : null;
    if (dark && run.game!.enemies.length > 0) {
      const { islet, enemies } = run.game!;
      shares.ticks++;
      shares.lit += dark.crystals.filter((c) => c.islet === islet && c.lit > 0).length;
      shares.foes += enemies.length;
      shares.darkFoes += enemies.filter((e) => dark.isDark(e.x, e.z)).length;
    }
    const tide = i % 30 === 0 && run.game && run.game.islet > 0 ? getTideRule(run.game) : null;
    if (tide && run.game!.enemies.length > 0) {
      const hero = run.game!.activeHero();
      shares.ticks++;
      if (tide.tide.level > 0) shares.tideUp++;
      if (tide.floodedAt(hero.x, hero.z)) shares.inTide++;
    }
    const pen = i % 30 === 0 && run.game && run.game.islet > 0 ? getPenRule(run.game) : null;
    if (pen && run.game!.enemies.length > 0) {
      shares.ticks++;
      if (pen.heroMark(run.game!, run.game!.activeHero()) === 'crossed') shares.crossedLead++;
    }
    const flow = run.mode === 'transition' || run.mode === 'ending' || run.mode === 'summary';
    if (flow || i % 30 === 0) for (let k = 0; k < (flow ? 24 : 1); k++) await Promise.resolve();
  }
  shares.tides += (run.game && getTideRule(run.game)?.tides) || 0;
  const cold = run.game && getBlizzardRule(run.game);
  shares.storms += cold?.storms ?? 0;
  shares.freezes += cold?.freezes ?? 0;
  const hunt = run.game && getHuntRule(run.game);
  for (const k of ['risen', 'bites', 'scattered', 'found'] as const) shares[k] += hunt?.[k] ?? 0;
  const red = run.game && getPenRule(run.game);
  for (const k of ['lines', 'cuts', 'foesCut', 'dried', 'pages', 'pagesTurned'] as const) shares[k] += red?.[k] ?? 0;
  const { metrics } = run;
  const g = run.game!;
  const at = `${run.mode} on island ${g.islet}, ${g.director.state}, hero at ${g.activeHero().x.toFixed(1)}, ${g.activeHero().z.toFixed(1)}, foes ${g.enemies.map((e) => `${e.wild} ${e.state} ${e.x.toFixed(1)}, ${e.z.toFixed(1)}`).join('; ')}`;
  const out = {
    at,
    summary: ui.summaries[0] ?? null,
    taken: { ...run.game!.stats.damageTakenBySource },
    lostAt: metrics.lostAtIslet,
    arenas: metrics.arenaDurations.slice(1, 4),
    boss: metrics.bossDuration,
    saved: save.second[stage]?.cleared === true,
  };
  run.dispose();
  return out;
}

test.each(['meadow', 'caves', 'ember', 'frost', 'forest', 'archive'] as const)(
  'a level 5 team can win the second %s, but not every time',
  async (stage) => {
    const shares: Shares = {
      ticks: 0,
      inBlight: 0,
      covered: 0,
      lit: 0,
      foes: 0,
      darkFoes: 0,
      tides: 0,
      tideUp: 0,
      inTide: 0,
      storms: 0,
      freezes: 0,
      risen: 0,
      bites: 0,
      scattered: 0,
      found: 0,
      lines: 0,
      cuts: 0,
      foesCut: 0,
      dried: 0,
      pages: 0,
      pagesTurned: 0,
      crossedLead: 0,
    };
    const taken: Record<string, number> = {};
    const lost: Record<number, number> = {};
    const wins: Awaited<ReturnType<typeof runOne>>[] = [];
    let reactions = 0;
    for (let i = 0; i < SEEDS; i++) {
      const r = await runOne(stage, FIRST + i, TEAM, levelFive(TEAM), shares);
      expect(r.summary, `seed ${FIRST + i} got stuck: ${r.at}`).not.toBeNull();
      expect(r.saved).toBe(r.summary!.won);
      reactions += r.summary!.reactions;
      for (const [k, v] of Object.entries(r.taken)) taken[k] = (taken[k] ?? 0) + v;
      if (r.summary!.won) wins.push(r);
      else lost[r.lostAt] = (lost[r.lostAt] ?? 0) + 1;
    }
    const mid = (list: number[]): number => list.sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;
    const pct = (n: number, of: number): string => `${((100 * n) / of).toFixed(0)}%`;
    const rule =
      stage === 'meadow'
        ? `in blight ${pct(shares.inBlight, shares.ticks)} of the fights, blighted ${pct(shares.covered, shares.ticks)} of the ground`
        : stage === 'ember'
          ? `${(shares.tides / SEEDS).toFixed(1)} tides a run, up ${pct(shares.tideUp, shares.ticks)} of the fights, hero in it ${pct(shares.inTide, shares.ticks)}`
          : stage === 'frost'
            ? `${(shares.storms / SEEDS).toFixed(1)} blizzards a run, frozen ${(shares.freezes / SEEDS).toFixed(1)} times`
            : stage === 'forest'
              ? `${(shares.risen / SEEDS).toFixed(1)} shadows a run, ${(shares.bites / SEEDS).toFixed(1)} bites, ${(shares.scattered / SEEDS).toFixed(1)} burst, the moon found ${(shares.found / SEEDS).toFixed(1)} times`
              : stage === 'archive'
                ? `${(shares.lines / SEEDS).toFixed(1)} red lines a run, ${(shares.cuts / SEEDS).toFixed(1)} hit the hero and ${(shares.foesCut / SEEDS).toFixed(1)} foes, dried ${(shares.dried / SEEDS).toFixed(1)} times, ${(shares.pages / SEEDS).toFixed(1)} pages, ${(shares.pagesTurned / SEEDS).toFixed(1)} turned, crossed one leads ${pct(shares.crossedLead, shares.ticks)}`
                : `${(shares.lit / shares.ticks).toFixed(1)} crystals lit, ${pct(shares.darkFoes, shares.foes)} of the foes in the dark`;
    writeSync(
      1,
      `${secondStage(stage)!.name} ${TEAM.join('+')}: ${wins.length}/${SEEDS} won in ${mid(wins.map((r) => r.summary!.seconds))}s, boss ${mid(wins.map((r) => r.boss)).toFixed(0)}s,` +
        ` arenas ${[0, 1, 2].map((n) => mid(wins.map((r) => r.arenas[n]!)).toFixed(0)).join('/')}, lost at ${JSON.stringify(lost)},` +
        ` ${(reactions / SEEDS).toFixed(0)} combos a run, taken ${JSON.stringify(Object.fromEntries(Object.entries(taken).map(([k, v]) => [k, Math.round(v / SEEDS)])))}, ${rule}\n`
    );
    const rate = wins.length / SEEDS;
    expect(rate).toBeGreaterThanOrEqual(0.25);
    expect(rate).toBeLessThanOrEqual(0.65);
  },
  300000
);
