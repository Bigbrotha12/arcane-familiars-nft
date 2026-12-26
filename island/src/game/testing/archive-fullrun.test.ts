import { expect, test } from 'vitest';
import { writeSync } from 'node:fs';
import { Vector3 } from 'three';
import type { PlayableId, RunSummary } from '../../core/contracts.ts';
import { ARCHIVE_ISLETS } from '../../world/archive/layout.ts';
import { createWalk } from '../../world/archive/walk.ts';
import type { ReaderBoss } from '../archive/reader.ts';
import type { ArchiveRule } from '../archive/rule.ts';
import { onSpell, onWord } from '../archive/shared.ts';
import { createInputFrame } from '../entities.ts';
import { RunFlow } from '../run.ts';
import type { Game } from '../sim.ts';
import { ARCHIVE } from '../stages/archive.ts';
import { TUNING } from '../tuning.ts';
import { dist } from '../util.ts';
import {
  createFreshSave,
  createStubAudio,
  createStubStage,
  createStubUi,
  createStubVfx,
  createStubWorld,
} from './stubs.ts';

const SEEDS = Number(process.env.ARCHIVE_FULLRUN_SEEDS ?? 80);
const START_SEED = Number(process.env.ARCHIVE_FULLRUN_START ?? 14001);
const TEAM_ENV = process.env.ARCHIVE_FULLRUN_TEAM;
const TEAM: readonly PlayableId[] | undefined = TEAM_ENV
  ? (TEAM_ENV.split(',').map((s) => s.trim()) as PlayableId[])
  : undefined;
const STARTER: readonly PlayableId[] = ['cinderKit', 'cometPup', 'rippleDrake'];

interface HallCounts {
  fight: number;
  words: number;
  spells: number;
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
  watch: Watcher;
}

const add = (into: Record<string, number>, key: string, n = 1): void => {
  into[key] = (into[key] ?? 0) + n;
};

const teamHealth = (g: Game): number =>
  g.heroes.reduce((n, h) => n + (h.down ? 0 : h.hp), 0) / g.heroes.reduce((n, h) => n + h.maxHp, 0);

/** Watches one run from outside, step by step. */
class Watcher {
  readonly halls: HallCounts[] = [0, 1, 2, 3, 4].map(() => ({ fight: 0, words: 0, spells: 0, taken: 0, healed: 0 }));
  readonly taken: Record<string, number> = {};
  readonly deaths: Record<string, number> = {};
  readonly wordsFrom: Record<string, number> = {};
  readonly spells: Record<string, number> = {};
  readonly strengths: Record<string, number> = {};
  readonly curios: Record<string, number> = {};
  /** Struck out wholly, in part, or not at all, by phase. */
  readonly readings: Record<string, number> = {};
  readonly health: number[] = [-1, -1, -1, -1];
  readonly far: number[] = [];
  blank = 0;
  wiped = 0;
  answers = 0;
  gate = 0;
  private rule: ArchiveRule | null = null;
  private hp = -1;
  private damage: Record<string, number> = {};
  private downs = 0;
  private open = false;
  private struck = 0;
  private readPhase = 1;
  private answered = 0;
  private curioUsed = false;

  private meet(g: Game, rule: ArchiveRule): void {
    this.rule = rule;
    onWord(g, (game, _word, source) => {
      add(this.wordsFrom, source);
      this.halls[game.islet]!.words++;
    });
    onSpell(g, (game, word, strength, blank) => {
      add(this.spells, word);
      add(this.strengths, strength.toFixed(2));
      this.halls[game.islet]!.spells++;
      if (blank) this.blank++;
    });
    const wipe = rule.wipeWord.bind(rule);
    rule.wipeWord = (game) => {
      const gone = wipe(game);
      if (gone) this.wiped++;
      return gone;
    };
  }

  see(g: Game, dt: number): void {
    const rule = g.rule as ArchiveRule | null;
    if (!rule) return;
    if (rule !== this.rule) this.meet(g, rule);
    const hall = this.halls[g.islet]!;
    if (g.islet === 0 && rule.door.state !== 'open') this.gate += dt;
    if (rule.curio.used && !this.curioUsed) add(this.curios, rule.curio.kind ?? '?');
    this.curioUsed = rule.curio.used;
    const { state } = g.director;
    if (state === 'combat' || state === 'boss') hall.fight += dt;
    if (state === 'combat' && g.islet >= 1 && g.islet <= 3) this.health[g.islet - 1] = teamHealth(g);
    if (state === 'boss' && this.health[3]! < 0) this.health[3] = teamHealth(g);

    let hp = 0;
    for (const h of g.heroes) hp += h.hp;
    if (this.hp >= 0 && hp > this.hp) hall.healed += hp - this.hp;
    this.hp = hp;

    let worst = 'unknown';
    let most = 0;
    for (const [k, v] of Object.entries(g.stats.damageTakenBySource)) {
      const delta = v - (this.damage[k] ?? 0);
      this.damage[k] = v;
      if (delta <= 0) continue;
      add(this.taken, k, delta);
      hall.taken += delta;
      if (delta <= most) continue;
      most = delta;
      worst = k;
    }
    const downs = Object.values(g.stats.deathsByIslet).reduce((n, v) => n + v, 0);
    if (downs > this.downs) add(this.deaths, worst, downs - this.downs);
    this.downs = downs;

    const boss = g.boss as ReaderBoss | null;
    if (!boss?.reading || state !== 'boss') return;
    const h = g.activeHero();
    if (!h.down && boss.state !== 'stunned') this.far.push(dist(h.x, h.z, boss.x, boss.z));
    if (boss.answer.length > this.answered) this.answers += boss.answer.length - this.answered;
    this.answered = boss.answer.length;
    const open = boss.reading.state === 'open';
    if (this.open && !open && boss.state !== 'purified') {
      const how = boss.lost ? 'lost' : this.struck > 0 ? 'partly' : 'full';
      add(this.readings, `${this.readPhase}${how}`);
    }
    this.open = open;
    if (!open) return;
    this.readPhase = boss.phase;
    this.struck = boss.reading.words.filter((w) => w.struck).length;
  }
}

async function runOne(seed: number): Promise<RunResult> {
  const world = createStubWorld({ layout: ARCHIVE_ISLETS, instantBridges: true });
  // The real halls with their lecterns, rocks and landmarks.
  const walk = createWalk((i) => world.isBridgeOpen(i));
  world.isWalkable = walk.isWalkable;
  world.resolveMove = (_from, to, radius) => walk.resolveMove(to, radius);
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
  run.startRun({ stage: ARCHIVE.id, islet: 0, autopilot: true, team: TEAM ? [...TEAM] : undefined });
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
      ? `mode=${run.mode} islet=${g.islet} dir=${g.director.state} enemies=${g.enemies.map((e) => `${e.wild}:${e.hp.toFixed(0)}:${e.state}:${e.x.toFixed(1)},${e.z.toFixed(1)}`).join(' ')} hero=${g.activeHero().x.toFixed(1)},${g.activeHero().z.toFixed(1)} hp=${g.activeHero().hp.toFixed(0)}`
      : `mode=${run.mode} no game`;
  }
  const result: RunResult = {
    seed,
    summary: ui.summaries[0] ?? null,
    stuck,
    arenas: run.metrics.arenaDurations.slice(1, 4),
    boss: run.metrics.bossDuration,
    lostAt: run.metrics.lostAtIslet,
    watch,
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

test('headless archive full run: bot plays the Sunken Archive within the design targets', async () => {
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
        `spells=${r.watch.halls.map((h) => h.spells).join('/')}`
    );
  }
  const done = results.filter((r) => r.summary);
  const wins = done.filter((r) => r.summary!.won);
  const fights = done.filter((r) => r.watch.halls[4]!.fight > 0);
  const winRate = done.length > 0 ? wins.length / done.length : 0;
  const lossesAt: Record<string, number> = {};
  for (const r of done) if (!r.summary!.won) add(lossesAt, String(r.lostAt));
  const arenaMed = [0, 1, 2].map((a) => median(done.map((r) => r.arenas[a] ?? 0).filter((v) => v > 0)));
  const bossMed = median(wins.map((r) => r.boss));
  const total = (of: (w: Watcher) => Record<string, number>): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const r of done) for (const [k, v] of Object.entries(of(r.watch))) add(out, k, v);
    return out;
  };
  const taken = total((w) => w.taken);
  const damage = sum(Object.values(taken));
  const maxShare = damage > 0 ? Math.max(...Object.values(taken)) / damage : 0;
  const ranked = (of: Record<string, number>, digits: number): string =>
    Object.entries(of)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${(v / Math.max(1, done.length)).toFixed(digits)}`)
      .join(', ');
  // Only runs that got there count for a place.
  const at = (isl: number, of: (h: HallCounts) => number): number =>
    mean(done.filter((r) => r.watch.halls[isl]!.fight > 0).map((r) => of(r.watch.halls[isl]!)));
  const row = (name: string, of: (h: HallCounts) => number, digits = 1): string =>
    `${name}: ${[1, 2, 3, 4].map((i) => `${i === 4 ? 'boss' : `A${i}`}=${at(i, of).toFixed(digits)}`).join(' ')}`;
  const health = (i: number): number => mean(done.map((r) => r.watch.health[i]!).filter((v) => v >= 0));
  const read = total((w) => w.readings);
  const perFight = (how: string, of = fights): number =>
    mean(of.map((r) => sum([1, 2, 3].map((p) => r.watch.readings[`${p}${how}`] ?? 0))));
  const byPhase = [1, 2, 3].map((p) => {
    const [lost, partly, full] = ['lost', 'partly', 'full'].map((how) => read[`${p}${how}`] ?? 0) as number[];
    return `P${p} ${lost}/${partly}/${full}`;
  });
  const lost = perFight('lost', wins);
  const report = [
    '',
    `=== ARCHIVE FULL RUN REPORT (${SEEDS} seeds from ${START_SEED}${TEAM ? `, team=${TEAM.join('+')}` : ''}) ===`,
    ...lines,
    `win rate: ${(winRate * 100).toFixed(1)}% (${wins.length}/${done.length}), stuck=${results.length - done.length}`,
    `median winning run: ${median(wins.map((r) => r.summary!.seconds / 60)).toFixed(1)} min`,
    `where it lost: ${JSON.stringify(lossesAt)}`,
    `median minutes: ${arenaMed.map((s, i) => `A${i + 1}=${(s / 60).toFixed(2)} (${s.toFixed(0)}s)`).join(' ')} boss=${(bossMed / 60).toFixed(2)} (${bossMed.toFixed(0)}s)`,
    `door ${mean(done.map((r) => r.watch.gate)).toFixed(1)}s, curios ${ranked(
      total((w) => w.curios),
      2
    )}`,
    `team health at the end of A1=${health(0).toFixed(2)} A2=${health(1).toFixed(2)} A3=${health(2).toFixed(2)} at the start of the boss=${health(3).toFixed(2)}`,
    row('damage per place', (h) => h.taken, 0),
    row('healed per place', (h) => h.healed, 0),
    `deaths by source: ${JSON.stringify(total((w) => w.deaths))}`,
    `damage taken avg ${(damage / Math.max(1, done.length)).toFixed(0)}: ${Object.entries(taken)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${(v / done.length).toFixed(0)} (${((v / damage) * 100).toFixed(0)}%)`)
      .join(', ')}`,
    row('words', (h) => h.words),
    row('spells', (h) => h.spells),
    `words by source: ${ranked(
      total((w) => w.wordsFrom),
      1
    )}; wiped ${mean(done.map((r) => r.watch.wiped)).toFixed(1)}`,
    `spells by kind: ${ranked(
      total((w) => w.spells),
      1
    )}; by strength ${ranked(
      total((w) => w.strengths),
      1
    )}; blank pages ${mean(done.map((r) => r.watch.blank)).toFixed(1)}`,
    `readings lost=${lost.toFixed(2)} partly=${perFight('partly', wins).toFixed(2)} full=${perFight('full', wins).toFixed(2)} per won fight; lost/partly/full ${byPhase.join(', ')}`,
    `guardians' answers=${mean(fights.map((r) => r.watch.answers)).toFixed(1)}, median distance to the Reader=${median(fights.map((r) => median(r.watch.far))).toFixed(1)}`,
    '',
  ];
  writeSync(1, report.join('\n'));
  expect(done.length).toBe(SEEDS);
  if (!TEAM || (TEAM.length === STARTER.length && TEAM.every((t, i) => t === STARTER[i]))) {
    expect(winRate).toBeGreaterThanOrEqual(0.75);
    expect(winRate).toBeLessThanOrEqual(0.95);
    expect(bossMed).toBeGreaterThanOrEqual(90);
    expect(bossMed).toBeLessThanOrEqual(130);
    for (const m of arenaMed) {
      expect(m).toBeGreaterThanOrEqual(50);
      expect(m).toBeLessThanOrEqual(100);
    }
    for (const i of [1, 2, 3]) {
      expect(at(i, (h) => h.spells)).toBeGreaterThanOrEqual(3);
      expect(at(i, (h) => h.spells)).toBeLessThanOrEqual(9);
    }
    expect(lost).toBeGreaterThanOrEqual(1);
    expect(lost).toBeLessThanOrEqual(5);
    expect(maxShare).toBeLessThanOrEqual(0.35);
  } else {
    expect(winRate).toBeGreaterThanOrEqual(0.6);
    expect(bossMed).toBeLessThanOrEqual(150);
  }
}, 3600000);

test('a clumsy player mostly loses here, but not always', async () => {
  const cfg = TUNING.bot as { dodgeChance: number; reactionBase: number };
  const { dodgeChance, reactionBase } = cfg;
  Object.assign(cfg, { dodgeChance: 0.25, reactionBase: 0.5 });
  const seeds = Math.min(SEEDS, 40);
  let wins = 0;
  try {
    for (let i = 0; i < seeds; i++) if ((await runOne(START_SEED + i)).summary?.won) wins++;
  } finally {
    Object.assign(cfg, { dodgeChance, reactionBase });
  }
  writeSync(1, `clumsy player: ${wins}/${seeds} won\n`);
  if (TEAM || seeds < 40) return;
  expect(wins / seeds).toBeGreaterThanOrEqual(0.1);
  expect(wins / seeds).toBeLessThanOrEqual(0.4);
}, 3600000);
