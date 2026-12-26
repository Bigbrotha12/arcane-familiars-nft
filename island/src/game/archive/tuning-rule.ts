export const RULE_TUNING = {
  page: {
    words: 3,
    /** One word per swing, swap or cast, and never two within this time. */
    wordGap: 0.6,
    /** From the third word to the spell. */
    readDelay: 0.4,
    /** Added per earlier word of the same element. */
    echoBonus: 0.25,
  },
  spell: {
    /** Pages start one after another and each falls for `fall` seconds. */
    emberfall: { targets: 6, damage: 26, fall: 0.45, stagger: 0.07 },
    undertow: { damage: 20, push: 3, heal: 4, speed: 18 },
    /** `gather`: how much of the way to the middle an enemy is drawn. */
    pageStorm: { radius: 8, damage: 16, gather: 0.85, shown: 0.8 },
    illumination: { targets: 3, damage: 45, stagger: 1.2, shown: 0.6 },
    deepRoot: { radius: 8, damage: 16, root: 2.5, bonusFactor: 1.25 },
  },
  lectern: {
    perArena: 2,
    bossCount: 3,
    rest: 12,
    bossRest: 12,
    /** Seconds the last word written under a lectern's light takes off every cooldown of the team. */
    blankPage: 3,
    /** Auto-aim for abilities sees a rested lectern this many metres farther away than it is. */
    reluctance: 6,
    /** And not at all with an enemy this close to the line of aim. */
    clearLine: 3,
  },
  ink: {
    /** A blot wipes a word at most this often. */
    wipeGap: 3,
    heroSlow: 0.35,
    max: 32,
  },
  tide: {
    arena2Interval: 26,
    arena3Interval: 24,
    riseTime: 1.5,
    duration: 6,
    secondWave: 3,
    /** Marks younger than this survive the water. */
    keepMark: 2,
    heroSlow: 0.15,
    /** It never starts this soon after an arena began. */
    quietStart: 6,
    /** Nor this close to its end: when what is left can be beaten in that time at `quickDps`. */
    quietEnd: 5,
    quickDps: 100,
  },
  start: {
    gateTime: 12,
    standTime: 0.6,
    plateRadius: 0.9,
  },
  boon: {
    boldInkMul: 1.4,
    rhymeDelay: 0.6,
    rhymeMul: 0.6,
  },
  curio: {
    range: 2.2,
    holdTime: 1.1,
    overdueChoices: 3,
    overdueHpMul: 1.15,
    nookHealFrac: 0.4,
  },
} as const;

export const CURIO_PROMPTS = {
  overdueBook: 'Choose one of three rare power-ups, but the next arena has tougher enemies.',
  readingNook: 'Everyone heals 40% of their health.',
} as const;
