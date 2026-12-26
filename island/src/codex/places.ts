import type { BossId, PlayableId, StageId } from '../core/contracts.ts';
import { WARDEN_TUNING } from '../game/caves/tuning-enemies.ts';
import { CURIO_PROMPTS as CAVE_CURIOS, RULE_TUNING as CAVES } from '../game/caves/tuning-rule.ts';
import { TITAN_TUNING } from '../game/ember/tuning-enemies.ts';
import { CURIO_PROMPTS as EMBER_CURIOS, RULE_TUNING as EMBER } from '../game/ember/tuning-rule.ts';
import { QUEEN_TUNING } from '../game/frost/tuning-enemies.ts';
import { CURIO_PROMPTS as FROST_CURIOS, RULE_TUNING as FROST } from '../game/frost/tuning-rule.ts';
import { MOONTHIEF_TUNING } from '../game/forest/tuning-enemies.ts';
import { CURIO_PROMPTS as FOREST_CURIOS, RULE_TUNING as FOREST } from '../game/forest/tuning-rule.ts';
import { READER_TUNING } from '../game/archive/tuning-enemies.ts';
import { CURIO_PROMPTS as ARCHIVE_CURIOS, RULE_TUNING as ARCHIVE } from '../game/archive/tuning-rule.ts';
import { wordDue } from '../game/archive/reader.ts';
import { ARCHIVE as ARCHIVE_STAGE } from '../game/stages/archive.ts';
import type { StageDef } from '../game/stages/types.ts';
import { TUNING } from '../game/tuning.ts';
import { AFFINITY_FACTOR, STAGE_AFFINITY } from '../core/affinity.ts';
import { outlineHeight } from './heights.ts';
import { degrees, fact, measure, path, percent, say } from './shapes.ts';
import type { Diagram, GuardianPage, Mark, PlacePage } from './types.ts';

const B = TUNING.boss;
const W = WARDEN_TUNING;
const Q = QUEEN_TUNING;
const G = TITAN_TUNING;
const M = MOONTHIEF_TUNING;
const R = READER_TUNING;

const restingHeal = (def: StageDef): number => Number(say(TUNING.benchedRegen * (def.benchRegenMul ?? 1)));

const more = (factor: number): number => percent(factor - 1);

function seen(radius: number, text: string, ...marks: Mark[]): Diagram {
  return { text, marks: [...marks, { t: 'dot', x: 0, z: 0, r: radius, who: 'thing' }] };
}

const laneAhead = (length: number, width: number, dir = 0): Mark => ({
  t: 'lane',
  x: 0,
  z: 0,
  dir,
  length,
  from: width,
  to: width,
  tone: 'danger',
});

const fanOf = (count: number, gap: number, length: number, width: number): Mark[] =>
  Array.from({ length: count }, (_, i) => laneAhead(length, width, (i - (count - 1) / 2) * gap));

const starOf = (count: number, length: number, width: number): Mark[] =>
  Array.from({ length: count }, (_, i) => laneAhead(length, width, (i / count) * Math.PI * 2));

const RULE_PICKUPS = {
  title: 'Crystals',
  text: `Break the small crystals between the rocks, or just walk up to them. Some hold a heart that heals your team, some a spark that brings your abilities back sooner.`,
  facts: [
    fact('Heart', TUNING.crystals.healDrop, 'health'),
    fact('Spark', TUNING.crystals.moteCooldown, 's', 'off both cooldowns'),
  ],
};

const elementRule = (stage: StageId, title: string, why: string) => {
  const rule = STAGE_AFFINITY[stage]!;
  const name = (el: string): string => el.charAt(0).toUpperCase() + el.slice(1);
  return {
    title,
    text: `${why} The guardian follows the same rule. An arrow after a damage number shows it. Combos, tamed friends and the place itself always hit in full.`,
    facts: [
      fact(name(rule.strong), more(AFFINITY_FACTOR.strong), '%', 'more damage'),
      fact(name(rule.soft), percent(1 - AFFINITY_FACTOR.soft), '%', 'less damage'),
    ],
  };
};

type Notes = Pick<PlacePage, 'short' | 'intro' | 'rules' | 'curios'>;

export const PLACE_NOTES: Record<StageId, Notes> = {
  meadow: {
    short: 'Meadow',
    intro:
      'Grass, ponds and wide open sky. The blight has turned it grey, and every arena you clear brings the green back. A kind place to learn what your team can do.',
    rules: [
      {
        title: 'Grass burns, water carries a charge',
        text: 'Fire sets the grass alight, and burning ground hurts whoever stands in it, you too. Light turns puddles into charged water, which only hurts enemies. Lay water first, then strike it with light while they stand in it.',
        facts: [
          fact('Burning ground', TUNING.surface.fireDps, 'damage', 'a second'),
          fact('Charged water', TUNING.surface.chargedDps, 'damage', 'a second, enemies only'),
        ],
      },
      RULE_PICKUPS,
    ],
    curios: [],
  },
  caves: {
    short: 'Caves',
    intro: 'A dark cavern over a glowing lake. The crystals have gone out. Wake them, and they fight on your side.',
    rules: [
      {
        title: 'Lit crystals echo your combos',
        text: `Walk up to a resonance crystal or land any hit on it, and it lights up. Set off a combo near a lit one, and it answers with beams that hurt the nearest enemies and mark them with an element. So light a crystal first and fight beside it.`,
        facts: [
          fact('Stays lit', CAVES.crystal.lightDuration, 's', 'touch it again to refresh'),
          fact('Combo within', CAVES.crystal.echoComboRange, 'm'),
          fact('Echo', CAVES.crystal.echoDamage, 'damage', `to the ${CAVES.crystal.echoTargets} nearest enemies`),
        ],
      },
      {
        title: 'All four at once',
        text: 'Have all four crystals of an arena lit together, and the whole island rings: every enemy on it is hurt and staggered. The bar under the crystal counter shows when it can ring again.',
        facts: [
          fact('Resonance', CAVES.crystal.resonanceDamage, 'damage'),
          fact('Staggers for', CAVES.crystal.resonanceStagger, 's'),
          fact('Again after', CAVES.crystal.resonanceLockout, 's'),
        ],
      },
      {
        title: 'Falling stone',
        text: `From the second arena on, stalactites drop where a circle shows on the ground. They hurt enemies far more than you, so stand near an enemy, wait for the circle and step out of it.`,
        facts: [
          fact('Warning', CAVES.stalactite.warnTime, 's'),
          fact('Hurts you', CAVES.stalactite.heroDamage, 'damage'),
          fact('Hurts enemies', CAVES.stalactite.enemyDamage, 'damage'),
          fact('Circle', CAVES.stalactite.radius, 'm', 'radius'),
        ],
      },
      elementRule(
        'caves',
        'Light against the dark',
        'What lives down here has forgotten the light, so it stings. Earth is all they know, and they shrug it off.'
      ),
    ],
    curios: [
      {
        id: 'nest',
        name: 'Familiar nest',
        where: 'After the first arena, if nobody has joined you yet',
        text: CAVE_CURIOS.nest,
      },
      { id: 'pool', name: 'Glowing pool', where: 'After the second arena', text: CAVE_CURIOS.pool },
    ],
  },
  ember: {
    short: 'Ember',
    intro: 'Black terraces at the bottom of a volcano, with lava pools lying about. The lava is also your best weapon.',
    rules: [
      {
        title: 'Cool lava into glass',
        text: 'Standing in lava hurts. A combo beside a pool, or any water ability on it, turns it to glass at once. Any other ability cools it by a third, so three will do. Glass is safe to stand on, and enemies on it are knocked much further.',
        facts: [
          fact(
            'Lava',
            EMBER.pool.heroTickDamage,
            'damage',
            `every ${say(EMBER.pool.heroTickInterval)} s you stand in it`
          ),
          fact('Combo within', EMBER.pool.reactionRange, 'm', 'of the edge'),
          fact('Glass lasts', EMBER.glass.duration, 's'),
        ],
      },
      {
        title: 'Then shatter it',
        text: 'Another combo beside the glass, or an ability on it, and it bursts. That hurts every enemy near it and never you. Plain attacks do not break it. Coax them close, then let go.',
        facts: [
          fact('Burst', EMBER.glass.burstDamage, 'damage'),
          fact('Reaches', EMBER.glass.burstRadius, 'm'),
          fact('Staggers for', EMBER.glass.burstStagger, 's'),
        ],
      },
      {
        title: 'Surges',
        text: 'From the second arena on, a channel between two pools glows and then fills with lava. Step off it. If one end is glass, the surge bursts that glass for you.',
        facts: [
          fact('Warning', EMBER.surge.warnTime, 's'),
          fact('Flows for', EMBER.surge.flowTime, 's'),
          fact('Width', EMBER.surge.width, 'm'),
        ],
      },
      {
        title: 'Knock them in',
        text: 'Enemies walk around lava, but a good shove sends them in. Foxfire and Basaltusk do not mind the heat.',
        facts: [fact('Falling in', EMBER.pool.knockInDamage, 'damage', 'once, then they hop out')],
      },
      elementRule(
        'ember',
        'Used to the heat',
        'Everyone in the hollow is used to fire and barely feels it. Water is another matter.'
      ),
      RULE_PICKUPS,
    ],
    curios: [
      { id: 'brazier', name: 'Old brazier', where: 'After the first arena', text: EMBER_CURIOS.brazier },
      { id: 'spring', name: 'Hot spring', where: 'After the second arena', text: EMBER_CURIOS.spring },
    ],
  },
  frost: {
    short: 'Frost',
    intro: 'A mountain top where time stands still. Combos freeze here, and what is frozen slides.',
    rules: [
      {
        title: 'Freeze one',
        text: `A combo freezes the enemy it hits into a block of ice. So do ${FROST.freeze.marks} frost marks: the last hit of a combo leaves one, an ability two. A frozen enemy does nothing, and your hits cannot take it below the point where it can still be tamed.`,
        facts: [fact('Frozen for', FROST.freeze.enemyTime, 's'), fact('Elites', FROST.freeze.eliteTime, 's')],
      },
      {
        title: 'Then send it sliding',
        text: 'The first hit cracks the ice, the second launches the block. An ability or the last hit of a combo launches it at once. It bowls over everyone in its way and shatters at the end. Look where you are aiming: line up three and it is a sweep.',
        facts: [
          fact('Slides up to', FROST.block.maxDistance, 'm'),
          fact('Bowled over', FROST.block.bowlDamage, 'damage'),
          fact(
            'Shatter',
            FROST.block.shatterNearDamage,
            'damage',
            `to enemies within ${say(FROST.block.shatterRadius)} m`
          ),
          fact(
            'Sweep',
            FROST.block.sweepBonusDamage,
            'damage',
            `more for each, from ${FROST.block.sweepCount} enemies on`
          ),
        ],
      },
      {
        title: 'The sigh',
        text: `From the second arena on, arrows on the snow show where the wind will blow. It does no damage, but it shoves you hard and freezes the ground: you slide on the ice until it melts. Your enemies hardly feel it. Dodge or burrow through it, and mind that resting blocks slide a little way.`,
        facts: [
          fact('Warning', FROST.sigh.warnTime, 's'),
          fact('Blows for', FROST.sigh.blowTime, 's'),
          fact('Pushes at', FROST.sigh.pushSpeed, 'm/s'),
          fact('Ice stays', FROST.sigh.iceHold, 's'),
        ],
      },
      elementRule(
        'frost',
        'Used to the cold',
        'Thick coats and frozen feathers keep water out. Fire goes straight through.'
      ),
      RULE_PICKUPS,
    ],
    curios: [
      { id: 'fishingHole', name: 'Fishing hole', where: 'After the first arena', text: FROST_CURIOS.fishingHole },
      { id: 'woolTent', name: 'Wool tent', where: 'After the second arena', text: FROST_CURIOS.woolTent },
    ],
  },
  forest: {
    short: 'Forest',
    intro:
      'Crowns and roots of giant trees in a sea of mist. Somebody took the moon, and the wood holds its breath. Clear an arena and the light falls through the leaves again.',
    rules: [
      {
        title: 'Hide',
        text: `A combo opens a patch of deep shade behind the enemy it hits, and a perfect dodge opens one under you. Step in and wild familiars lose you: they strike once where you vanished, then sniff around. A warning that is already on the ground still comes true.`,
        facts: [
          fact('Shade', FOREST.shade.radius, 'm', 'radius'),
          fact('Stays', FOREST.shade.duration, 's'),
          fact('Hides you for', FOREST.hide.maxTime, 's', 'at most'),
          fact('Hide again after', FOREST.hide.lockout, 's'),
        ],
      },
      {
        title: 'Then strike',
        text: `The first hit out of the dark is an ambush. Eyes open in the rim of the shade while you wait, and the more there are, the harder it lands. While you are hidden a held attack waits for the last eye; a fresh press strikes at once.`,
        facts: [
          fact('At once', FOREST.ambush.minDamage, 'damage', 'on top of the hit'),
          fact('All eyes open', FOREST.ambush.maxDamage, 'damage', `after ${say(FOREST.ambush.chargeTime)} s`),
          fact('Still counts for', FOREST.hide.grace, 's', 'after stepping out'),
        ],
      },
      {
        title: 'The gaze',
        text: `From the second arena on, a pale ring of light slides after you, stops, and briars burst out of it ${say(FOREST.gaze.warnTime)} s later. While you hide it goes to the spot where you vanished, so lead it into the ones who are looking for you.`,
        facts: [
          fact('To you', FOREST.gaze.heroDamage, 'damage'),
          fact('To enemies', FOREST.gaze.enemyDamage, 'damage'),
          fact('Ring', FOREST.gaze.radius, 'm', 'radius'),
        ],
      },
      elementRule(
        'forest',
        'Night eyes',
        'Everything here is used to the dark, so light dazzles it. Roots and thorns are what it is made of.'
      ),
      RULE_PICKUPS,
    ],
    curios: [
      { id: 'fireflyJar', name: 'Firefly jar', where: 'After the first arena', text: FOREST_CURIOS.fireflyJar },
      { id: 'moonWell', name: 'Moon well', where: 'After the second arena', text: FOREST_CURIOS.moonWell },
    ],
  },
  archive: {
    short: 'Archive',
    intro:
      'A library as large as a city that sank with everything in it. Reading halls stand in great domes of air, and fish swim between the shelves. Clear an arena and the ink washes away: light falls in and the coral blooms.',
    rules: [
      {
        title: 'Write a spell',
        text: 'Every combo writes a word: the element of the hit that set it off. Three words cast a spell, and the last word decides which. The page beside your abilities shows what the familiar in front would cast.',
        facts: [
          fact('Between two words', ARCHIVE.page.wordGap, 's', 'at least'),
          fact('Stronger by', percent(ARCHIVE.page.echoBonus), '%', 'for each earlier word of the same element'),
        ],
      },
      {
        title: 'The five spells',
        text: 'Fire drops burning pages on them. Water sends a wave through the whole hall and heals you. Wind draws them together. Light strikes the nearest with beams. Earth roots them, and what is rooted takes more damage.',
        facts: [
          fact(
            'Emberfall',
            ARCHIVE.spell.emberfall.damage,
            'damage',
            `up to ${ARCHIVE.spell.emberfall.targets} enemies`
          ),
          fact('Undertow', ARCHIVE.spell.undertow.damage, 'damage', `heals ${ARCHIVE.spell.undertow.heal}`),
          fact(
            'Page Storm',
            ARCHIVE.spell.pageStorm.damage,
            'damage',
            `within ${say(ARCHIVE.spell.pageStorm.radius)} m`
          ),
          fact(
            'Illumination',
            ARCHIVE.spell.illumination.damage,
            'damage',
            `${ARCHIVE.spell.illumination.targets} enemies`
          ),
          fact('Deep Root', ARCHIVE.spell.deepRoot.damage, 'damage', `roots for ${say(ARCHIVE.spell.deepRoot.root)} s`),
        ],
      },
      {
        title: 'Cold water',
        text: 'It is cold down here: resting familiars heal slowly, and Steam Engine warms them only a little. Crystals and the reading nook help as much as ever.',
        facts: [
          fact('Resting familiars', restingHeal(ARCHIVE_STAGE), 'health', 'every second'),
          fact('Steam Engine', TUNING.boons.steamEngineHeal * (ARCHIVE_STAGE.steamEngineMul ?? 1), 'health'),
        ],
      },
      {
        title: 'Lecterns and ink',
        text: 'An ability that touches a lectern writes its element too, so any team can write. Finish a spell under its light and all abilities of your team come back sooner. Ink that hurts you wipes your last word.',
        facts: [
          fact('A lectern rests', ARCHIVE.lectern.rest, 's'),
          fact('Abilities sooner by', ARCHIVE.lectern.blankPage, 's'),
        ],
      },
      {
        title: 'The tide',
        text: 'From the second arena on, a bell rings and the hall fills ankle-deep. Every enemy is wet, so any other element sets off a combo at once. That is the time to write.',
        facts: [
          fact('Water stays', ARCHIVE.tide.duration, 's'),
          fact('You are slower by', percent(ARCHIVE.tide.heroSlow), '%', 'except water and wind familiars'),
        ],
      },
      elementRule(
        'archive',
        'Under the sea',
        'No light has been down here for a very long time. Water is nothing new to anyone.'
      ),
      RULE_PICKUPS,
    ],
    curios: [
      { id: 'overdueBook', name: 'Overdue book', where: 'After the first arena', text: ARCHIVE_CURIOS.overdueBook },
      { id: 'readingNook', name: 'Reading nook', where: 'After the second arena', text: ARCHIVE_CURIOS.readingNook },
    ],
  },
};

type GuardianNotes = Omit<GuardianPage, 'id' | 'name' | 'portrait' | 'height'>;

const phase = (at: number, text: string) => ({ at: percent(at), text });

export const GUARDIANS: Record<StageId, GuardianNotes> = {
  meadow: {
    intro: 'A great stag of leaf and bark. It charges first and thinks later, and that is how you win.',
    health: B.hp,
    weakness: `Stand with the edge of the arena behind you and step aside when it charges. It runs into the edge and is stunned for ${say(B.chargeWallStun)} s.`,
    phases: [
      phase(
        B.phase2At,
        `It charges twice in a row, two Fernhops join in, and a ring of vines closes the arena to ${say(B.vineTargetRadius)} m.`
      ),
      phase(B.phase3At, 'Petal storms begin, two Zephyr Pips join in, and everything gets faster.'),
    ],
    attacks: [
      {
        id: 'charge',
        name: 'Charge',
        looks: 'It lowers its antlers and a long lane lights up.',
        answer: 'Step sideways, late. Put the edge of the arena behind you first.',
        facts: [fact('Damage', B.chargeDamage, 'damage'), fact('Length', B.chargeDistance, 'm')],
        diagram: seen(
          B.radius,
          `A straight lane ${say(B.chargeWidth)} m wide and ${say(B.chargeDistance)} m long.`,
          laneAhead(B.chargeDistance, B.chargeWidth),
          path([0, B.radius], [0, B.chargeDistance]),
          measure(-2.6, 0, -2.6, B.chargeDistance)
        ),
      },
      {
        id: 'stomp',
        name: 'Stomp',
        looks: 'It rears up and a circle fills around it.',
        answer: 'Walk out of the circle, or dodge as it lands.',
        facts: [fact('Damage', B.stompDamage, 'damage'), fact('Radius', B.stompRadius, 'm')],
        diagram: seen(
          B.radius,
          `A circle all around it, ${say(B.stompRadius)} m from the middle.`,
          { t: 'disc', x: 0, z: 0, r: B.stompRadius, tone: 'danger' },
          measure(0, 0, B.stompRadius, 0)
        ),
      },
      {
        id: 'roots',
        name: 'Roots',
        looks: `${B.rootsCount} circles open around you and creep after you for a moment.`,
        answer: 'Keep walking in one direction. Turning back puts you in the next circle.',
        facts: [fact('Damage', B.rootsDamage, 'damage'), fact('Circle', B.rootsRadius, 'm', 'radius')],
        diagram: null,
      },
      {
        id: 'storm',
        name: 'Petal storm',
        looks: 'Petals spin out of it in long spirals.',
        answer: 'Circle with the spiral and slip through the gaps. Star Guard sends the petals back.',
        facts: [fact('Petal', B.stormDamage, 'damage', 'each'), fact('Lasts', B.stormDuration, 's')],
        diagram: null,
      },
    ],
  },
  caves: {
    intro:
      'A mountain of an armadillo, covered in crystal plates. As long as he wears them, most of your work bounces off.',
    health: W.hp,
    weakness: `He takes ${percent(1 - W.plateFactor)}% less damage while any of his ${W.plates} plates hold. Each combo knocks one off. Lure his roll into a lit crystal, or light all four, and they all go: he is stunned for ${say(W.plateStun)} s and stays bare for ${say(W.plateOpen)} s.`,
    phases: [
      phase(
        W.phase2At,
        'He puts every crystal out, stone rains down for a while, and two Pingwings join in. Light the crystals again.'
      ),
      phase(
        W.phase3At,
        `His roll bounces ${W.roll.bounces[3]} times, everything is faster and hits ${more(W.phase3DamageFactor)}% harder.`
      ),
    ],
    attacks: [
      {
        id: 'roll',
        name: 'Roll',
        looks: 'He curls up behind a wide lane, then rolls and bounces off the edge.',
        answer: 'Stand so that a lit crystal is between the two of you, then step aside.',
        facts: [fact('Damage', W.roll.damage, 'damage'), fact('Width', W.roll.width, 'm')],
        diagram: seen(
          W.radius,
          `A lane ${say(W.roll.width)} m wide to the edge of the arena. A lit crystal in the way stops him.`,
          laneAhead(12, W.roll.width),
          path([0, W.radius], [0, 11.4]),
          measure(-W.roll.width / 2, 12.8, W.roll.width / 2, 12.8)
        ),
      },
      {
        id: 'tailSlam',
        name: 'Tail slam',
        looks: 'The tail goes up and a circle fills around him.',
        answer: 'Step out, or dodge as it comes down.',
        facts: [fact('Damage', W.tailSlam.damage, 'damage'), fact('Radius', W.tailSlam.radius, 'm')],
        diagram: seen(
          W.radius,
          `A circle all around him, ${say(W.tailSlam.radius)} m from the middle.`,
          { t: 'disc', x: 0, z: 0, r: W.tailSlam.radius, tone: 'danger' },
          measure(0, 0, W.tailSlam.radius, 0)
        ),
      },
      {
        id: 'spikes',
        name: 'Crystal spikes',
        looks: `${W.spikes.count} lanes fan out in front of him.`,
        answer: 'Stand between two lanes, or behind him.',
        facts: [fact('Damage', W.spikes.damage, 'damage'), fact('Length', W.spikes.length, 'm')],
        diagram: seen(
          W.radius,
          `${W.spikes.count} lanes, ${say(W.spikes.length)} m long, spread over ${degrees(W.spikes.spread)} degrees.`,
          ...fanOf(W.spikes.count, W.spikes.spread / (W.spikes.count - 1), W.spikes.length, W.spikes.width),
          measure(-6, 0, -6, W.spikes.length)
        ),
      },
    ],
  },
  ember: {
    intro: 'A furnace on two fists, with a fire door in his belly. Combos never stagger him. Only an empty cup does.',
    health: G.hp,
    weakness: `Every ${say(G.drink.interval)} s he walks to a lava pool to drink. Turn that pool to glass before he bites: he is stunned for ${say(G.drink.denyStun)} s and takes ${more(G.drink.denyDamageFactor)}% more damage for ${say(G.drink.denyBonusTime)} s. Shattering glass right beside him deals ${say(G.drink.burstDamage)}.`,
    phases: [
      phase(G.phase2At, 'Surges cross the arena and two Foxfires join in.'),
      phase(
        G.phase3At,
        `He drinks every ${say(G.drink.intervalPhase3)} s, moves faster and hits ${more(G.phase3DamageFactor)}% harder.`
      ),
    ],
    attacks: [
      {
        id: 'drink',
        name: 'Drink',
        looks: 'He turns to a pool and a line on the ground shows which one.',
        answer: `Cool that pool. If he does get his drink, his next ${G.drink.empoweredAttacks} attacks are ${more(G.drink.sizeFactor)}% larger, so give him room.`,
        facts: [fact('Drinks for', G.drink.drinkTime, 's')],
        diagram: null,
      },
      {
        id: 'slam',
        name: 'Double slam',
        looks: 'Both fists go up. Two circles show in front of him, then a ring runs outwards.',
        answer: 'Get out of the circles, then dodge through the ring.',
        facts: [
          fact('Fists', G.slam.damage, 'damage'),
          fact('Ring', G.slam.ringDamage, 'damage', `out to ${say(G.slam.ringRadius)} m`),
        ],
        diagram: seen(
          G.radius,
          `Two circles of ${say(G.slam.radius)} m in front of him, and a ring that runs from ${say(G.slam.ringStart)} to ${say(G.slam.ringRadius)} m.`,
          { t: 'ring', x: 0, z: 0, inner: G.slam.ringStart, outer: G.slam.ringRadius, tone: 'linger' },
          { t: 'disc', x: -G.slam.fistOffset, z: G.slam.fistReach, r: G.slam.radius, tone: 'danger' },
          { t: 'disc', x: G.slam.fistOffset, z: G.slam.fistReach, r: G.slam.radius, tone: 'danger' },
          measure(0, 0, G.slam.ringRadius, 0)
        ),
      },
      {
        id: 'bellows',
        name: 'Bellows',
        looks: 'He breathes in, and a wide cone lights up.',
        answer: 'Go around him. There is nothing behind him to be afraid of.',
        facts: [fact('Damage', G.bellows.damage, 'damage'), fact('Length', G.bellows.length, 'm')],
        diagram: seen(
          G.radius,
          `A cone ${say(G.bellows.length)} m long and ${degrees(G.bellows.angle)} degrees wide.`,
          { t: 'sector', r: G.bellows.length, half: G.bellows.angle / 2, dir: 0, tone: 'danger' },
          measure(-5.8, 0, -5.8, G.bellows.length)
        ),
      },
      {
        id: 'coals',
        name: 'Coals',
        looks: `${G.coals.count} circles land on and beside you.`,
        answer: 'Walk towards him or away from him, not along the row.',
        facts: [fact('Damage', G.coals.damage, 'damage', 'each'), fact('Circle', G.coals.radius, 'm', 'radius')],
        diagram: null,
      },
    ],
  },
  frost: {
    intro: 'Tall, calm and asleep on her feet. She raises guards of ice, and those guards are your ammunition.',
    health: Q.hp,
    weakness: `Every ${say(Q.sentinels.interval)} s she raises ice sentinels. Stand so that one is between the two of you and launch it into her with an ability or the last hit of a combo: ${say(Q.crown.blockDamage)} damage and a crack in her crown. After ${Q.crown.plates} cracks she is stunned for ${say(Q.crown.stun)} s and takes ${more(Q.crown.bonusFactor)}% more damage for ${say(Q.crown.bonusTime)} s.`,
    phases: [
      phase(Q.phase2At, `Her sigh blows across the court every ${say(Q.sigh.interval)} s, and two Hushowls join in.`),
      phase(Q.phase3At, 'The long winter begins.'),
    ],
    attacks: [
      {
        id: 'lances',
        name: 'Lances',
        looks: `${Q.lances.count} thin lanes fan out towards you.`,
        answer: 'Step between two of them.',
        facts: [fact('Damage', Q.lances.damage, 'damage'), fact('Length', Q.lances.length, 'm')],
        diagram: seen(
          Q.radius,
          `${Q.lances.count} lanes ${say(Q.lances.width)} m wide and ${say(Q.lances.length)} m long.`,
          ...fanOf(Q.lances.count, Q.lances.spread, Q.lances.length, Q.lances.width),
          measure(-6, 0, -6, Q.lances.length)
        ),
      },
      {
        id: 'snowflake',
        name: 'Snowflake',
        looks: `${Q.snowflake.arms} lanes spread around her like a snowflake.`,
        answer: 'Stand in a gap. The further out, the wider it is.',
        facts: [fact('Damage', Q.snowflake.damage, 'damage'), fact('Arms', Q.snowflake.length, 'm', 'long')],
        diagram: seen(
          Q.radius,
          `${Q.snowflake.arms} lanes around her, each ${say(Q.snowflake.length)} m long.`,
          ...starOf(Q.snowflake.arms, Q.snowflake.length, Q.snowflake.width),
          measure(0, 0, 0, Q.snowflake.length)
        ),
      },
      {
        id: 'spin',
        name: 'Gown spin',
        looks: 'Come close, and her gown flares over a small circle.',
        answer: 'One step back is enough.',
        facts: [fact('Damage', Q.spin.damage, 'damage'), fact('Radius', Q.spin.radius, 'm')],
        diagram: seen(
          Q.radius,
          `A circle of ${say(Q.spin.radius)} m around her.`,
          { t: 'disc', x: 0, z: 0, r: Q.spin.radius, tone: 'danger' },
          measure(0, 0, Q.spin.radius, 0)
        ),
      },
      {
        id: 'sentinels',
        name: 'Waking sentinels',
        looks: `Sentinels still standing after ${say(FROST.sentinel.wakeTime)} s wake up and show lanes in ${Q.wake.directions} directions.`,
        answer: `Use them before that. If you cannot, ${FROST.sentinel.crackHits} light hits make one crumble.`,
        facts: [fact('Damage', Q.wake.damage, 'damage'), fact('Lanes', Q.wake.length, 'm', 'long')],
        diagram: null,
      },
      {
        id: 'winter',
        name: 'Long winter',
        looks: `The whole court frosts over in ${say(Q.winter.warnTime)} s, except for ${Q.winter.spots} warm circles.`,
        answer: `Drop everything and stand in a warm circle. One is always within ${say(Q.winter.heroNearMax)} m of you.`,
        facts: [
          fact('Damage', Q.winter.biteDamage, 'damage', 'a bite, two bites'),
          fact('Warm circle', Q.winter.radius, 'm', 'radius'),
        ],
        diagram: null,
      },
    ],
  },
  forest: {
    intro:
      'The lord of the wood, with the moon he took between his horns. He looks for you, and he is not fooled easily.',
    health: M.hp,
    weakness: `Every ${say(M.search.interval)} s he lifts his head and searches the clearing with the moon's light. Hide in one of the ${M.search.shades} shades, let every eye open, and strike him from the dark: the moon falls out of his horns, he is stunned for ${say(M.moonfall.stun)} s and takes ${more(M.moonfall.bonusFactor)}% more damage for ${say(M.moonfall.bonusTime)} s.`,
    phases: [
      phase(M.phase2At, `He sinks into the ground and rises behind you, and ${M.duskpaws.count} Duskpaws join in.`),
      phase(M.phase3At, `He searches every ${say(M.search.phase3Interval)} s, and his shadow searches with him.`),
    ],
    attacks: [
      {
        id: 'search',
        name: 'The search',
        looks: `He lifts his head for ${say(M.search.liftTime)} s, every shade bursts, and a slow cone of moonlight sweeps the clearing.`,
        answer: 'Get into a new shade before the light reaches you. No shade near? Keep walking behind the cone.',
        facts: [
          fact('Sweeps for', M.search.sweepTime, 's'),
          fact('If it finds you', M.search.caughtBursts, 'count', 'briar bursts chase you'),
        ],
        diagram: null,
      },
      {
        id: 'wisps',
        name: 'Pale wisps',
        looks: `${M.wisps.count} slow flames drift after you.`,
        answer: 'Lead them through a shade. They go out in the dark.',
        facts: [fact('Wisps', M.wisps.count, 'count')],
        diagram: null,
      },
      {
        id: 'sink',
        name: 'Sinking',
        looks: `He sinks away. Two glowing eyes show where he will rise, ${say(M.sink.showTime)} s before he does.`,
        answer: 'It is always behind you. Walk on, then turn round.',
        facts: [fact('Eyes show for', M.sink.showTime, 's')],
        diagram: null,
      },
    ],
  },
  archive: {
    intro:
      'A giant in a midnight-blue robe with a book as large as a door. He is asleep, and he reads in his sleep. Everything he reads comes true.',
    health: R.hp,
    weakness: `Every ${say(R.reading.interval)} s ${R.reading.words} words appear above his book. Every word you write strikes out one of his. Strike them all and he loses his place: stunned for ${say(R.lost.stun)} s, and ${more(R.lost.bonusFactor)}% more damage for ${say(R.lost.bonusTime)} s. A spell of three equal words also tears ${percent(R.chant.frac)}% of his health out of the book, or ${percent(R.chant.alone)}% if your whole team has the same element.`,
    phases: [
      phase(
        R.phase2At,
        `He turns to older stories, and the guardians you freed step out of the pages. ${R.foldwings.count} Foldwings join in. From now on the tide rises when he reads. If your whole team has the same element, it does so from the start.`
      ),
      phase(
        R.phase3At,
        `He reads ${R.reading.phase3Words} words every ${say(R.reading.phase3Interval)} s, two at a time, and tells two old chapters in between. ${R.foldwings.phase3Count} more Foldwings come. When he loses his place now, the guardians you freed answer for you.`
      ),
    ],
    attacks: [
      {
        id: 'reading',
        name: 'The reading',
        looks: `Words appear above the book. The first comes true after ${say(wordDue(1, 0))} s, then one every ${say(wordDue(1, 1) - wordDue(1, 0))} s. In the last phase they come in pairs, the second word ${say(wordDue(3, 1) - wordDue(3, 0))} s after the first.`,
        answer: 'Set off combos, or touch a lectern with an ability. The next unread word is struck out first.',
        facts: [
          fact('Between two words', R.reading.wordTime, 's'),
          fact('Within a pair', R.reading.pairGap, 's', 'last phase'),
        ],
        diagram: null,
      },
      {
        id: 'oldChapter',
        name: 'Old chapters',
        looks: 'A great paper figure of a guardian you know rises beside him.',
        answer:
          'Each strikes once, just as it did then, and you have dodged them all before. In the last phase he tells two in every round.',
        facts: [
          fact('Into each round', R.oldChapter.at, 's'),
          fact('The second one', R.oldChapter.again, 's', 'last phase'),
        ],
        diagram: null,
      },
    ],
  },
};

export function guardianPage(def: StageDef, portrait: string): GuardianPage {
  const id = def.boss.id as BossId;
  return { id, name: def.boss.name, portrait, height: outlineHeight(id), ...GUARDIANS[def.id] };
}

export function foesPerIslet(def: StageDef): PlacePage['islets'] {
  return ([1, 2, 3] as const).map((arena) => {
    const foes = new Map<PlayableId, { id: PlayableId; count: number; elites: number }>();
    for (const wave of def.arenas[arena].waves) {
      for (const entry of wave.entries) {
        const line = foes.get(entry.wild) ?? { id: entry.wild, count: 0, elites: 0 };
        line.count += entry.count;
        if (entry.elite) line.elites += entry.count;
        foes.set(entry.wild, line);
      }
    }
    return { name: def.isletNames[arena], foes: [...foes.values()] };
  });
}
