import type { HeroDef } from '../game/tuning.ts';
import { TUNING } from '../game/tuning.ts';
import { degrees, draw, fact, foe, landsAt, lane, measure, say } from './shapes.ts';
import type { ChargedPage, Diagram, Fact } from './types.ts';

type Entry = { facts: readonly Fact[]; diagram: Diagram };

const ENTRIES: Partial<Record<HeroDef['id'], (c: NonNullable<HeroDef['charged']>) => Entry>> = {
  cinderKit: (c) => ({
    facts: [
      fact('Leaps', c.reach, 'm', 'at most'),
      fact('Burning ground', TUNING.surface.fireDps, 'damage', 'a second to enemies in it'),
    ],
    diagram: landsAt(
      c.reach,
      c.size,
      'strike',
      `Leaps up to ${say(c.reach)} m and hits everything within ${say(c.size)} m of where it lands.`
    ),
  }),
  cometPup: (c) => ({
    facts: [
      fact('Reach', c.reach, 'm'),
      fact('Charged water', TUNING.surface.chargedDps, 'damage', 'a second to enemies in it'),
    ],
    diagram: draw(
      `A beam ${say(c.reach)} m long and ${say(c.size * 2)} m wide that goes through everyone.`,
      lane(c.reach, c.size * 2, 'strike'),
      foe(0.2, c.reach * 0.4),
      foe(-0.2, c.reach * 0.78),
      measure(-1.6, 0, -1.6, c.reach)
    ),
  }),
  rippleDrake: (c) => ({
    facts: [fact('Reach', c.reach, 'm'), fact('Throws back', c.knockback, 'm', 'light enemies')],
    diagram: draw(
      `A wave ${say(c.reach)} m deep, in an arc ${degrees(c.size) * 2} degrees wide.`,
      { t: 'sector', r: c.reach, half: c.size, dir: 0, tone: 'push' },
      foe(0.5, c.reach * 0.6),
      measure(0, 0, Math.sin(c.size) * c.reach, Math.cos(c.size) * c.reach)
    ),
  }),
};

export function chargedPage(def: HeroDef): ChargedPage | null {
  const c = def.charged;
  const entry = c && ENTRIES[def.id]?.(c);
  if (!entry) return null;
  return {
    name: c.name,
    description: c.desc,
    facts: [
      fact('Damage', c.damage, 'damage'),
      ...entry.facts,
      fact('Hold for', c.time, 's'),
      fact(
        'Hits it can take',
        c.grit,
        'count',
        `before the charge breaks, ${say(c.grit + TUNING.charge.guardGrit)} behind a guard`
      ),
    ],
    diagram: entry.diagram,
  };
}
