export const RULE_TUNING = {
  pool: {
    radius: 2.4,
    heroTickInterval: 0.5,
    heroTickDamage: 5,
    reactionRange: 3.5,
    coolStep: 1 / 3,
    knockInDamage: 20,
    knockInStagger: 0.6,
    hopOutSpeed: 7,
    avoidMargin: 0.35,
    avoidRange: 1.2,
    blocksMargin: 0.8,
    immune: ['foxfire', 'basaltusk'] as readonly string[],
  },
  glass: {
    duration: 10,
    slowGlassMul: 2,
    minBurstAge: 0.6,
    burstRadius: 5,
    bigBangRadius: 7,
    burstDamage: 34,
    burstStagger: 1,
    knockbackFactor: 2.5,
    respawnDelay: 4,
  },
  surge: {
    arena2Interval: 13,
    arena3Interval: 9,
    bossInterval: 12,
    warnTime: 1.4,
    flowTime: 2.5,
    width: 2,
  },
  start: {
    gateRange: 3.5,
    gateTime: 12,
  },
  boon: {
    glassblowerRange: 8,
    glassblowerMarkRadius: 5,
  },
  curio: {
    range: 2.2,
    holdTime: 1.1,
    brazierHpCost: 25,
    brazierMinHp: 1,
    brazierDamageMul: 1.15,
    springHealFrac: 0.4,
  },
  enemies: {
    tameThreshold: 0.3,
  },
} as const;

export const CURIO_PROMPTS = {
  brazier: 'The active familiar gives 25 HP (never below 1). The team deals 15% more damage in the next arena.',
  spring: 'Everyone heals 40% of their health.',
} as const;
