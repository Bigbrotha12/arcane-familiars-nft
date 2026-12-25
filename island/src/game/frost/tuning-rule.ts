export const RULE_TUNING = {
  freeze: {
    enemyTime: 4,
    eliteTime: 2.5,
    immunityTime: 2.5,
    marks: 3,
    comboMarks: 1,
    abilityMarks: 2,
  },
  block: {
    ageToLaunch: 0.2,
    /** Hero hits that send a frozen enemy sliding. A combo finisher or an ability does it at once. */
    launchHits: 2,
    launchSpeed: 13,
    maxDistance: 11,
    step: 0.25,
    settleEpsilon: 0.02,
    bowlDamage: 45,
    bowlStagger: 1.2,
    bowlPush: 0.5,
    shatterInsideDamage: 50,
    shatterNearDamage: 32,
    shatterRadius: 2.5,
    shatterStagger: 0.8,
    shatterPush: 0.4,
    sweepCount: 3,
    sweepBonusDamage: 25,
    bendDegrees: 25,
    bendDegreesManual: 12,
    bendScanDegrees: 60,
    crackStep: 0.25,
    airborneY: 0.2,
  },
  sentinel: {
    radius: 0.8,
    minCentreDist: 5,
    maxCentreDist: 8,
    minSpacing: 4,
    minHeroDist: 4,
    minAngleGapDeg: 20,
    wakeTime: 7,
    /** Light hits it takes to crumble one harmlessly. */
    crackHits: 5,
    crumbleGain: 0.4,
    /** How far behind it, seen from the Queen, a hero stands to hit it into her. */
    launchSpotDist: 1.6,
    bendDegrees: 10,
    autoDetectDegrees: 12,
    autoDetectRange: 11,
    heavyReluctance: 0,
    lightReluctance: 3,
    hoverY: 0.6,
  },
  snowman: {
    radius: 0.8,
    respawnTime: 2,
    hoverY: 0.6,
  },
  sigh: {
    arena2Interval: 14,
    arena3Interval: 12,
    firstDelay: 6,
    warnTime: 1.5,
    blowTime: 2.5,
    /** Slower familiars can only just walk against it. */
    pushSpeed: 4.8,
    enemyPushSpeed: 0.4,
    rampTime: 0.35,
    /** The ground freezes over while it blows and stays ice for a while. */
    iceSpreadTime: 0.6,
    iceHold: 4,
    iceMeltTime: 0.9,
    /** Seconds a hero needs to change speed on ice. */
    iceSlip: 0.42,
    blockSlide: 3,
    windStrength: 1,
  },
  start: {
    gateTime: 12,
  },
  boon: {
    curlingDistanceMul: 1.5,
    curlingDamageMul: 1.4,
    avalancheRadius: 4.5,
    deepFreezeTime: 6,
    deepFreezeRadius: 3,
    deepFreezeMarks: 2,
  },
  curio: {
    range: 2.2,
    holdTime: 1.1,
    fishingExtraEnemies: 2,
    woolTentHealFrac: 0.4,
  },
  enemies: {
    tameThreshold: 0.3,
  },
} as const;

export const CURIO_PROMPTS = {
  fishingHole: 'Take a free common power-up. The next arena has two more enemies.',
  woolTent: 'Everyone heals 40% of their health.',
} as const;
