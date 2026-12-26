/** Moonthief tuning. Wild familiars use TUNING.enemies. */
export const MOONTHIEF_TUNING = {
  hp: 7200,
  radius: 1.8,
  height: 4.8,
  phase2At: 0.6,
  phase3At: 0.28,
  search: {
    interval: 16,
    phase3Interval: 14,
    liftTime: 1.5,
    shades: 3,
    shadeMin: 4,
    shadeMax: 6,
    sweepTime: 5,
    caughtBursts: 3,
    caughtGap: 0.6,
    caughtShadeExtra: 2,
  },
  moonfall: { stun: 3.5, bonusTime: 6, bonusFactor: 1.3 },
  wisps: { count: 3 },
  sink: { showTime: 0.9 },
  duskpaws: { count: 2 },
} as const;
