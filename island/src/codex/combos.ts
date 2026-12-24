import { COMBO_BOOK } from '../game/combo-book.ts';
import { COMBO_EXTRAS, TUNING, comboId } from '../game/tuning.ts';
import { fact, percent, say } from './shapes.ts';
import type { ComboId, ComboPage, Fact } from './types.ts';

const R = TUNING.react;
const X = COMBO_EXTRAS;

const whirl = (...more: Fact[]): Fact[] => [
  fact('Damage', R.gale.damage, 'damage', 'to everyone caught'),
  fact('Radius', R.gale.radius, 'm'),
  ...more,
];

const roots = (...more: Fact[]): Fact[] => [
  fact('Damage', R.bloom.damage, 'damage', 'to everyone rooted'),
  fact('Radius', R.bloom.radius, 'm'),
  fact('Holds for', R.bloom.hold, 's'),
  fact('Heals you', R.bloom.heal, 'health'),
  ...more,
];

const COMBOS: Record<ComboId, Pick<ComboPage, 'detail' | 'facts'>> = {
  steam: {
    detail: 'Those it touches miss some of their attacks for a while. A good way to take the sting out of a crowd.',
    facts: [
      fact('Damage', R.steam.damage, 'damage'),
      fact('Radius', R.steam.radius, 'm'),
      fact('Slows by', percent(1 - R.steam.slow), '%', `for ${say(R.steam.slowDur)} s`),
      fact('Attacks that miss', percent(R.steam.missChance), '%', `for ${say(R.steam.missDur)} s`),
    ],
  },
  prism: {
    detail: 'The light needs neighbours: the closer they stand together, the more of them it reaches.',
    facts: [
      fact('Damage', R.prism.damage, 'damage', 'to each enemy'),
      fact('Enemies', R.prism.chains, 'count', 'at most'),
      fact('Jumps up to', R.prism.chainRange, 'm'),
    ],
  },
  solar: {
    detail: 'The hardest single hit of the ten. Keep it for something big, or something about to pounce.',
    facts: [
      fact('Damage', R.solar.damage, 'damage', 'to the one you hit; less to those around it'),
      fact('Radius', R.solar.radius, 'm'),
      fact('Staggers for', R.solar.stagger, 's'),
    ],
  },
  gale: {
    detail:
      'Everyone it pulls in carries the other mark afterwards, so your next familiar can set off more combos at once.',
    facts: whirl(),
  },
  bloom: {
    detail: 'Small damage, but nobody walks away from it. Follow up with something slow and heavy.',
    facts: roots(),
  },
  firestorm: {
    detail: `The pull reaches wide, the fire does not: only enemies within ${say(X.firestormRadius)} m of the one you hit catch fire.`,
    facts: whirl(fact('Then burns for', X.burnDps * X.burnSeconds, 'damage', `over ${say(X.burnSeconds)} s`)),
  },
  maelstrom: {
    detail: 'Light turns the water it leaves behind into charged water, which hurts enemies standing in it.',
    facts: whirl(fact('Charged water', TUNING.surface.chargedDps, 'damage', 'a second to enemies in it')),
  },
  aurora: {
    detail: 'Set it off just after you have spent your abilities, when there is something to recharge.',
    facts: whirl(fact('Faster recharge for', X.auroraSeconds, 's')),
  },
  magma: {
    detail: 'The roots hold them in the fire, so the burn does its full work.',
    facts: roots(fact('Then burns for', X.burnDps * X.burnSeconds, 'damage', `over ${say(X.burnSeconds)} s`)),
  },
  crystalBloom: {
    detail: 'Best against a loose crowd: the roots hold the near ones, the shards find the others.',
    facts: roots(fact('Shard', X.shardDamage, 'damage', 'each')),
  },
};

export function comboPages(): ComboPage[] {
  return COMBO_BOOK.map((c) => {
    const id = comboId(c.elements[0], c.elements[1]);
    if (id !== c.id) throw new Error(`Combo book and combat disagree about ${c.id}`);
    return { id, name: c.name, elements: c.elements, description: c.description, ...COMBOS[id] };
  });
}
