import type { HeroDef } from '../game/tuning.ts';
import { FIXED_DT, TUNING } from '../game/tuning.ts';
import { degrees, draw, fact, foe, measure, say } from './shapes.ts';
import type { AttackPage, AttackStep, Diagram, Fact, Mark } from './types.ts';

/** The game counts down in whole simulation steps. */
const onClock = (seconds: number): number => Math.ceil(seconds / FIXED_DT - 1e-6) * FIXED_DT;

/** Shots use the damage of the shot itself; the damage listed on a combo step only counts for blows. */
function stepDamage(def: HeroDef, index: number): number {
  if (def.melee) return def.combo[index]!.damage + (def.shard?.damage ?? 0);
  if (def.bolt) return def.bolt.damage * (def.combo[index]!.boltMul ?? 1) * (def.bolt.returns ? 2 : 1);
  if (def.darts)
    return def.darts.damage * (def.combo[index]!.boltMul ?? 1) * (def.combo[index]!.darts ?? def.darts.count);
  return 0;
}

export function attackSteps(def: HeroDef): AttackStep[] {
  return def.combo.map((step, i) => ({
    windup: onClock(step.windup),
    strike: onClock(step.active),
    recovery: onClock(step.chain ?? step.recovery * (1 - TUNING.attackChainFrac)),
    damage: stepDamage(def, i),
    range: def.melee ? step.range : (def.bolt?.range ?? def.darts?.range ?? 0),
    half: def.melee ? step.arc : 0,
    lunge: step.lunge,
  }));
}

export function attackReach(def: HeroDef): number {
  return Math.max(...attackSteps(def).map((s) => s.range));
}

export function attackCycle(def: HeroDef): number {
  return attackSteps(def).reduce((sum, s) => sum + s.windup + s.strike + s.recovery, 0);
}

export function attackDps(def: HeroDef): number {
  return attackSteps(def).reduce((sum, s) => sum + s.damage, 0) / attackCycle(def);
}

function meleeDiagram(def: HeroDef): Diagram {
  const widest = def.combo.reduce((a, b) => (b.range > a.range ? b : a));
  const first = def.combo[0]!;
  const marks: Mark[] = [{ t: 'sector', r: widest.range, half: widest.arc, dir: 0, tone: 'strike' }];
  if (first.range < widest.range) marks.push({ t: 'sector', r: first.range, half: first.arc, dir: 0, tone: 'linger' });
  if (def.shard) {
    marks.push(
      {
        t: 'path',
        points: [
          [0, 0.6],
          [0, def.shard.range],
        ],
        arrow: true,
      },
      { t: 'dot', x: 0, z: def.shard.range, r: def.shard.radius, who: 'shot' }
    );
  }
  marks.push(
    foe(0.35, widest.range * 0.72),
    measure(0, 0, Math.sin(widest.arc) * widest.range, Math.cos(widest.arc) * widest.range)
  );
  const shard = def.shard ? ` A light shard flies on to ${say(def.shard.range)} m.` : '';
  const steps =
    first.range < widest.range
      ? `The first swing reaches ${say(first.range)} m, the last ${say(widest.range)} m`
      : `Each swing reaches ${say(widest.range)} m`;
  return draw(`${steps}, in an arc up to ${degrees(widest.arc) * 2} degrees wide.${shard}`, ...marks);
}

const returnPath = (range: number): Mark => ({
  t: 'path',
  points: [
    [0.35, range],
    [0.35, 0.6],
  ],
  arrow: true,
});

function shotDiagram(def: HeroDef): Diagram {
  if (def.bolt) {
    const { range, radius, returns } = def.bolt;
    return draw(
      returns
        ? `One blade flies ${say(range)} m, passes through what it hits and comes back to you.`
        : `One bolt flies up to ${say(range)} m and bends towards enemies.`,
      {
        t: 'path',
        points: [
          [0, 0.6],
          [0, range],
        ],
        arrow: true,
      },
      ...(returns ? [returnPath(range)] : []),
      { t: 'dot', x: 0, z: range * 0.55, r: radius, who: 'shot' },
      foe(0.6, range * 0.86),
      measure(-1.2, 0, -1.2, range)
    );
  }
  const { count, spread, range, radius } = def.darts!;
  const marks: Mark[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (i - (count - 1) / 2) * spread;
    const end: [number, number] = [Math.sin(angle) * range, Math.cos(angle) * range];
    marks.push(
      { t: 'path', points: [[Math.sin(angle) * 0.6, Math.cos(angle) * 0.6], end], arrow: true },
      { t: 'dot', x: end[0] * 0.6, z: end[1] * 0.6, r: radius, who: 'shot' }
    );
  }
  const edge = Math.sin(((count - 1) / 2) * spread) * range + 1;
  return draw(
    `${count} darts fan out over ${degrees(spread * (count - 1))} degrees and fly ${say(range)} m. They bend towards enemies.`,
    ...marks,
    foe(0.4, range * 0.8),
    measure(-edge, 0, -edge, range)
  );
}

export function attackPage(def: HeroDef, description: string): AttackPage {
  const steps = attackSteps(def);
  const facts: Fact[] = [];
  if (def.melee) {
    const damages = def.combo.map((s) => say(s.damage)).join(', then ');
    facts.push(fact('Reach', attackReach(def), 'm'));
    if (def.shard)
      facts.push(fact('Shard', def.shard.damage, 'damage', `added to each swing, flies ${say(def.shard.range)} m`));
    facts.push(fact('Lunge', Math.max(...steps.map((s) => s.lunge)), 'm', 'at most, towards an enemy ahead'));
    return {
      kind: 'melee',
      description,
      steps,
      cycle: attackCycle(def),
      facts,
      damageNote: def.shard ? `Swings of ${damages}, each with the shard on top.` : null,
      diagram: meleeDiagram(def),
    };
  }
  const shot = def.bolt ?? def.darts!;
  facts.push(fact('Flies', shot.range, 'm'), fact('Speed of the shot', shot.speed, 'm/s'));
  return {
    kind: def.bolt ? 'bolt' : 'darts',
    description,
    steps,
    cycle: attackCycle(def),
    facts,
    damageNote: def.darts
      ? `${def.combo.map((s) => s.darts ?? def.darts!.count).join(', then ')} darts, counted as if all of them hit.`
      : def.bolt?.returns
        ? 'Counted as if the blade hits on its way out and on its way back.'
        : null,
    diagram: shotDiagram(def),
  };
}
