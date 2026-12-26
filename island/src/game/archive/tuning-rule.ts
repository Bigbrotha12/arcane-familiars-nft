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
    emberfall: { targets: 6, damage: 26 },
    undertow: { damage: 20, push: 3, heal: 10 },
    pageStorm: { radius: 8, damage: 16 },
    illumination: { targets: 3, damage: 45, stagger: 1.2 },
    deepRoot: { radius: 8, damage: 16, root: 2.5, bonusFactor: 1.25 },
  },
  lectern: {
    perArena: 2,
    bossCount: 3,
    rest: 12,
    bossRest: 6,
    /** Seconds the last word written under a lectern's light takes off every cooldown of the team. */
    blankPage: 3,
  },
  ink: {
    /** A blot wipes a word at most this often. */
    wipeGap: 3,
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
  },
  start: {
    gateTime: 12,
  },
  curio: {
    range: 2.2,
    holdTime: 1.1,
    overdueHpMul: 1.15,
    nookHealFrac: 0.4,
  },
} as const;

export const CURIO_PROMPTS = {
  overdueBook: 'Choose one of three rare power-ups, but the next arena has tougher enemies.',
  readingNook: 'Everyone heals 40% of their health.',
} as const;
