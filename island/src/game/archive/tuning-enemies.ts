/** What the three wild familiars of the archive need besides TUNING.enemies. */
export const WILD_TUNING = {
  /** Elites strike a little wider. */
  eliteArea: 1.2,
  quillcoil: {
    range: 8.5,
    keepMin: 3.6,
    keepMax: 6.2,
    /** Between two splashes of a signature, along the way to the hero. */
    step: 2.3,
    /** How far the middle splash swings out. */
    swing: 1.3,
    knockback: 0.8,
  },
  glyphstone: { range: 7, keepMin: 2.6, keepMax: 5, knockback: 2 },
  foldwing: { range: 9, margin: 1.2, knockback: 1 },
} as const;

const DEG = Math.PI / 180;

/** Reader tuning. Wild familiars use TUNING.enemies and WILD_TUNING. */
export const READER_TUNING = {
  hp: 7800,
  radius: 1.8,
  height: 5,
  speed: 3.4,
  introTime: 1.6,
  phase2At: 0.6,
  phase3At: 0.28,
  transitionTime: 1.2,
  phaseSlowmo: 0.3,
  keepMin: 5,
  keepMax: 9,
  /** This many metres too far away he would float twice as fast; half as fast again is his most. */
  catchUp: 6,
  /** He turns back towards the middle this close to the edge. */
  rimMargin: 5,
  /** Quiet between the end of one attack and the warning of the next. */
  attackCooldown: 0.5,
  /** He slams, sweeps and blots for this long before his first reading, and takes a breath before the first of a phase. */
  firstReading: 8,
  phaseReading: 1,
  reading: {
    interval: 20,
    phase3Interval: 16,
    words: 3,
    phase3Words: 4,
    /** From the words appearing to the first one coming true, and from each to the next. */
    wordTime: 3,
    /** The places a word will strike show this long before it comes true. Struck out in that time, it does nothing. */
    warn: 1,
    /** The last word leaves whoever had more than this share of health standing. */
    mercyFrac: 0.25,
  },
  words: {
    fire: { circles: 6, radius: 1.7, damage: 16, near: 3.7, far: 4.8, knockback: 1 },
    water: { gap: 5, speed: 9, damage: 18, startBack: 14, gapMin: 3, gapMax: 6, knockback: 3 },
    wind: { from: 1.5, reach: 14, speed: 10, damage: 14, push: 2.5, pushTime: 1.5, knockback: 1 },
    light: {
      beams: 3,
      length: 14,
      width: 1.2,
      turn: 25 * DEG,
      time: 2.5,
      damage: 9,
      hitEvery: 0.6,
      /** The nearest beam starts this far behind the hero, turning towards them. */
      behind: 40 * DEG,
    },
    earth: { columns: 5, radius: 1.5, step: 2.4, gap: 0.18, damage: 16, knockback: 1.5 },
  },
  slam: { telegraph: 0.8, radius: 3, reach: 8, damage: 24, recovery: 0.4, knockback: 3 },
  fan: { telegraph: 0.8, radius: 7, angle: 70 * DEG, damage: 18, recovery: 0.4, knockback: 2 },
  inkLine: { telegraph: 0.8, length: 12, width: 1.6, damage: 16, recovery: 0.4, knockback: 1 },
  lost: { stun: 4, bonusTime: 6, bonusFactor: 1.3, spellFrac: 0.02 },
  /** `at`: seconds into the round. `fold`: the figure stands this long after its last blow. */
  oldChapter: { at: 13, fold: 0.35, knockback: 1.5 },
  answer: { gap: 0.5, strikeAt: 0.3, stay: 1.2, beside: 2.6, damageFrac: 0.03, floorFrac: 0.05 },
  foldwings: { count: 2, bladeDamage: 8 },
} as const;
