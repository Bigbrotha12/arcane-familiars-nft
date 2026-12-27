import { DARK_HERO_LIGHT } from '../../world/caves/layout.ts';

/** Metres and seconds. */
export const BLIGHT = {
  /** Before the blight starts to move in a new fight. */
  startDelay: 2,
  /** How fast its edge comes in, in m/s, on islands 1 to 3 and per phase of the guardian. */
  creep: { arenas: [0.5, 0.55, 0.6], boss: [0.4, 0.5, 0.6] },
  /** The edge never comes closer to the middle than this. */
  hold: { arenas: [6, 6, 5.5], boss: [10, 9, 8] },
  /** A combo burns a hole of this size and pushes the whole edge back by this share of the way it has come. */
  burnRadius: 4.4,
  burnPush: 0.08,
  /** How long a burnt hole stays green at its rim and, on top of that, at its middle. */
  regrow: 5,
  regrowMiddle: 4,
  /** A hero may stand in it this long before it hurts. */
  grace: 0.7,
  tickEvery: 0.6,
  tickDamage: 5,
  /** It takes no hero below this part of its health. */
  floor: 0.1,
  /** Damage on a foe that stands in it. */
  foeFactor: 0.65,
  /** The guardian shakes the blight loose when he runs into the barrier. */
  wallBurnRadius: 6,
} as const;

export const SECOND_GUARDIAN = {
  hpMul: 1.2,
  seeds: {
    count: 5,
    radius: 2.1,
    /** How far around the hero they land. */
    spread: 6,
    telegraph: 1.05,
    recovery: 0.7,
    damage: 20,
    patchRadius: 2.9,
    patchTime: 10,
  },
} as const;

/** The second Caves. Metres and seconds. */
export const DARK = {
  /** How far a lit crystal, the active hero and a combo's spark light the ground. */
  crystalRadius: 7.6,
  heroRadius: DARK_HERO_LIGHT,
  sparkRadius: 5,
  /** Light fades out over the outer part of its circle. Below this much of it, a place counts as dark. */
  darkBelow: 0.3,
  /** A crystal burns down however close the hero stays, then sleeps before it can be woken again. */
  burn: 13,
  rest: 7,
  /** After the Warden puts it out it may be woken sooner. */
  snuffedRest: 3,
  sparkTime: 5,
  maxSparks: 4,
  /** Damage on a foe that stands in the dark. */
  foeFactor: 0.6,
  bossFactor: 0.8,
  /** Damage of a blow that comes out of the dark. */
  strikeFactor: 1.35,
  /** Added to a foe's auto-aim distance when it is in the dark. */
  aimPenalty: 3,
} as const;

export const SECOND_WARDEN = {
  hpMul: 1.25,
  damageMul: 1.3,
  snuff: {
    telegraph: 1.5,
    radius: 3.4,
    damage: 24,
    knockback: 3,
    recovery: 1,
    /** Attacks between two of these, at least. */
    every: 2,
    /** Rocks that come loose in the dark, and over how many seconds. */
    rocks: 5,
    rockTime: 3,
    /** How long he is off balance when a combo breaks it. */
    brokenStun: 1.6,
  },
} as const;

/** The second Ember Hollow. Metres and seconds. */
export const LAVA_TIDE = {
  /** Quiet time before the first tide of a fight, and between two, on islands 1 to 3. */
  firstAfter: 6,
  every: [14, 13, 12],
  warn: 2.5,
  rise: 2.4,
  high: 5,
  ebb: 2,
  /** How fast a pool stops feeding the flood once it is glass, per second. */
  settle: 1.4,
  /** It takes no hero below this part of its health. */
  floor: 0.2,
  /** Damage on a foe that stands in the flood; it never beats one by itself. */
  foeTick: 0.5,
  foeDamage: 5,
} as const;

export const SECOND_TITAN = {
  hpMul: 1.05,
  damageMul: 1,
  call: {
    telegraph: 2.6,
    recovery: 0.8,
    /** Attacks between two of these, at least. */
    every: 3,
    /** How long he is off balance when a pool turns to glass while he calls. */
    brokenStun: 2.4,
  },
} as const;

/** The second Frostpeak. Metres and seconds. */
export const BLIZZARD = {
  /** Quiet time before the first blizzard of a fight, and between two, on islands 1 to 3. */
  firstAfter: 6,
  every: [12, 11, 10],
  warn: 2.2,
  blow: 7.5,
  /** From this part of its speed on a hero keeps warm. The slower below it, the faster the cold takes hold. */
  warmPace: 0.5,
  /** From warm to frozen solid while standing still. Holding a charge keeps some warmth in. */
  freezeAfter: 2.2,
  chargeFactor: 0.5,
  /** From frozen to warm: on the move, at a fire or resting, and once the storm is over. */
  thawMoving: 2,
  thawWarm: 0.9,
  thawCalm: 1.2,
  /** Frozen solid. Every press of a button takes some of it away. */
  frozenTime: 2.2,
  pressBreaks: 0.28,
  /** The cold cannot take hold again for this long. */
  frozenRest: 2,
  /** Part of its full health a hero loses when it freezes, never below the floor. */
  bite: 0.12,
  floor: 0.12,
  /** A fire burns down in this time while it warms a hero, and builds up again by itself in the calm. */
  fuel: 6,
  regrow: 6,
  /** It catches again on its own from this much on. */
  catchAt: 0.5,
  /** A combo this near lights it at once, and so does a fire strike that touches it. */
  comboReach: 5,
  /** Factor on the damage of a foe's blow. */
  strike: 1.35,
  strikeReach: 0.8,
} as const;

export const SECOND_QUEEN = {
  hpMul: 1.25,
  call: {
    telegraph: 3.2,
    recovery: 0.8,
    /** Attacks between two of these, at least. */
    every: 4,
    /** How long she is off balance when ice breaks it. */
    brokenStun: 2.4,
  },
} as const;

/** The second Shadow Forest. Metres and seconds. */
export const HUNT = {
  /** How long one shade hides a hero here. */
  hideTime: 1.9,
  /** Quiet time before the first shadow of a fight, and before the next one on islands 1 to 3 and with the boss. */
  firstAfter: 4,
  again: [7, 6, 5, 11],
  /** How many hunt at once. */
  most: [1, 2, 2, 1],
  /** Rises this far from the hero. */
  riseFrom: 8.5,
  riseTime: 1.3,
  /** Crawls slowly at first and faster the longer it hunts. */
  speed: 4.6,
  topSpeed: 6.4,
  speedUp: 7,
  /** Rears up this near, and bites the marked circle. */
  reach: 2.2,
  rearTime: 0.7,
  biteRadius: 1.9,
  damage: 24,
  knockback: 1.6,
  /** A bite that misses leaves it lying still, and so does a strike of light. */
  dazed: 2,
  radius: 0.8,
  /** It searches this long for a hero it cannot see, then gives up. */
  giveUp: 1.5,
  sniffSpeed: 5.5,
  fade: 0.5,
  /** An ambush gathers every shadow this near, and each adds this much. */
  gather: 8,
  gatherDamage: 40,
  /** How long the shade lasts that a struck shadow leaves. */
  shadeTime: 6,
  /** Factor on the damage of a foe's blow, and of the Moonthief's: a worn team meets him. */
  strike: 1.3,
  bossStrike: 1.15,
} as const;

export const SECOND_THIEF = {
  hpMul: 1,
  trick: {
    /** Attacks between two of these, at least. */
    every: 4,
    /** Not when his search is nearer than this. */
    clearOf: 6,
    ring: 5.4,
    apart: 4.5,
    stand: 3.4,
    brokenStun: 2.4,
  },
} as const;

/** The second Sunken Archive. Metres and seconds. */
export const PEN = {
  /** Factor on the strikes of a familiar whose word is crossed out, and of one whose word is underlined. */
  crossed: 0.5,
  underlined: 1.35,
  /** Quiet time before the first line of a fight, and before the next one on islands 1 to 3 and with the Reader. */
  firstAfter: 5,
  again: [8, 7, 6, 11],
  /** How much sooner the next line comes while the crossed out one is in front. */
  impatience: 1.8,
  /** It hangs this far from the hero, and circles this fast. */
  hover: 6.2,
  circling: 0.35,
  /** The marked line starts at the pen and runs through the hero. */
  length: 17,
  width: 1.7,
  aimTime: 1.15,
  writeTime: 0.3,
  dryTime: 1,
  damage: 26,
  knockback: 1.4,
  /** What a line does to a foe it runs through, and to the Reader. */
  foeDamage: 75,
  bossFrac: 0.008,
  stagger: 0.8,
  /** A spell that ends in the underlined word leaves the pen dry for so long: nobody is crossed out. */
  dry: 10,
  /** The names of the marks come this long after a fight begins. */
  tellAfter: 1.4,
  /** Factor on the damage of a foe's blow, and of the Reader's. */
  strike: 1.3,
  bossStrike: 1.15,
} as const;

export const SECOND_READER_TUNING = {
  hpMul: 1,
  page: {
    /** Blows between two crossed out pages, at least. */
    every: 5,
    time: 2.5,
    /** The golden line that stays, and how far from the hero its middle lies. */
    lane: 4.4,
    near: 4.5,
    far: 7.5,
    damage: 34,
    knockback: 1.5,
    /** With the underlined one on the golden line he stumbles over his own page. */
    stun: 2.4,
    bonus: 5,
  },
} as const;
