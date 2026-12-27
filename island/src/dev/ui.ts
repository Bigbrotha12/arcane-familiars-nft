import { TUTORIAL_GOALS } from '../game/tutorial.ts';
import type {
  AimMode,
  BondGain,
  Bonds,
  Boon,
  ComboEntry,
  Element,
  HudState,
  PlayableId,
  RunSummary,
  Settings,
  StageCard,
  StageId,
  StoryCard,
  TutorialStepId,
  TutorialView,
  WildId,
} from '../core/contracts.ts';
import { createUi } from '../ui/index.ts';
import { LESSON_ORDER } from '../ui/lessons.ts';
import { CANONICAL_COMBOS } from '../ui/combo-logic.ts';
import { PLAYABLES, PLAYABLE_ORDER, STAGE_WILD_ORDERS, STARTER_ORDER, WILD_ORDER } from '../ui/data.ts';
import { BOND_STATS, noPoints, parseBonds } from '../game/bond.ts';
import { STAGE_IDS, isStageId } from '../game/save.ts';
import { stageDisplayName } from '../ui/stage-meta.ts';

const root = document.getElementById('ui-root');
if (!root) throw new Error('missing #ui-root');
const ui = createUi(root);

const params = new URLSearchParams(location.search);
const screen = params.get('screen') ?? 'title';
const modeParam: AimMode = params.get('mode') === 'mouse' ? 'mouse' : 'auto';
ui.setAimMode(modeParam);
const w = window as unknown as Record<string, unknown>;
w.__ui = ui;

const defaultSettings: Settings = {
  music: 0.7,
  sfx: 0.8,
  shake: true,
  quality: 'high',
  aim: modeParam,
  fixedStick: false,
  holdRepeats: false,
};

function parseIds(value: string | null): PlayableId[] {
  if (!value) return [];
  if (value === 'wild') return [...WILD_ORDER];
  if (value === 'starters') return [...STARTER_ORDER];
  if (value === 'all' || value === 'every') return [...PLAYABLE_ORDER];
  return value
    .split(',')
    .map((s) => s.trim())
    .filter((id): id is PlayableId => (PLAYABLE_ORDER as string[]).includes(id));
}

function ensureTeam(ids: PlayableId[]): PlayableId[] {
  const out: PlayableId[] = [];
  for (const id of ids) {
    if (!out.includes(id) && out.length < 3) out.push(id);
  }
  for (const id of STARTER_ORDER) {
    if (out.length >= 3) break;
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

function parseWildList(value: string): WildId[] {
  const raw = value.trim();
  if (raw === 'none' || raw === '') return [];
  if (raw === 'all' || raw === 'every') return [...WILD_ORDER];
  if (isStageId(raw)) return [...STAGE_WILD_ORDERS[raw]];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((id): id is WildId => (WILD_ORDER as string[]).includes(id));
}

function parseUnlocked(value: string | null): WildId[] {
  if (value === null) return ['fernhop', 'zephyrPip'];
  return parseWildList(value);
}

/** `?bonds=cinderKit:350:2.0.0.0,fernhop:1700` sets XP and placed points (attack.defense.speed.arcane); a third part `:2` picks the second charged attack. */
function parseBondParam(value: string | null): Bonds {
  const raw = (value ?? '').split(',').map((item) => {
    const [id = '', xp, placed = '', way] = item.split(':');
    const points = noPoints();
    placed.split('.').forEach((n, i) => (points[BOND_STATS[i] ?? 'attack'] = Number(n)));
    return [id, { xp: Number(xp), points, second: way === '2' }];
  });
  return parseBonds(Object.fromEntries(raw));
}

/** `?gains=90-190,300-400,1600-1700` is the bond XP of the team before and after the run. */
function parseGains(value: string | null, team: PlayableId[]): BondGain[] | undefined {
  return value?.split(',').map((item, i) => {
    const [from = 0, to = 0] = item.split('-').map(Number);
    return { id: team[i]!, from, to };
  });
}

const teamParam = ensureTeam(parseIds(params.get('team')));
const unlockedParam = parseUnlocked(params.get('unlocked'));

const boonSetA: Boon[] = [
  {
    id: 'wildfire',
    name: 'Wildfire',
    description: 'Burning enemies spread fire when beaten, leaving a warm trail behind them.',
    element: 'fire',
    rarity: 'rare',
  },
  {
    id: 'undertow',
    name: 'Undertow',
    description: 'Tide Rush pulls enemies back into the wave and leaves a deeper puddle.',
    element: 'water',
    rarity: 'common',
  },
  {
    id: 'shootingStars',
    name: 'Shooting Stars',
    description: 'Star Guard drops three comets on nearby foes when the shield fades.',
    element: 'light',
    rarity: 'epic',
  },
];

const boonSetB: Boon[] = [
  {
    id: 'supercell',
    name: 'Supercell',
    description: 'Prism Arc chains to two extra enemies and sparks every puddle it touches.',
    element: 'wind',
    rarity: 'epic',
  },
  {
    id: 'kindred',
    name: 'Kindred',
    description: 'You may keep two wild familiars as assists. The newest one always joins in.',
    element: 'earth',
    rarity: 'rare',
  },
  {
    id: 'afterimage',
    name: 'Afterimage',
    description: 'Dodging leaves a decoy behind that bursts in your hero’s element after a beat.',
    element: null,
    rarity: 'common',
  },
];

function makeHudState(teamIds: PlayableId[]): HudState {
  const ids = ensureTeam(teamIds);
  const heroes = ids.map((id, i) => {
    const h = PLAYABLES[id];
    const hp = i === 0 ? Math.max(1, Math.round(h.hp * 0.25)) : i === 1 ? h.hp : Math.max(1, Math.round(h.hp * 0.67));
    const cooldowns =
      i === 0 ? { q: 0.55, e: 0, swap: 0 } : i === 1 ? { q: 0, e: 0.35, swap: 0.08 } : { q: 0, e: 0, swap: 0 };
    const cooldownSeconds =
      i === 0 ? { q: 7.8, e: 0, swap: 0 } : i === 1 ? { q: 0, e: 5.2, swap: 0.6 } : { q: 0, e: 0, swap: 0 };
    return {
      id,
      name: h.name,
      element: h.element,
      hp,
      maxHp: h.hp,
      active: i === 0,
      down: false,
      cooldowns,
      cooldownSeconds,
    };
  });
  return {
    heroes,
    dodge: 1,
    dodgeSeconds: 0.4,
    denied: { q: 0, e: 0, dodge: 0, swap: 0 },
    combo: 14,
    arena: { index: 1, total: 4, label: 'Thornwick Hollow', enemiesLeft: 3 },
    boss: null,
    tamePrompt: { name: 'Fernhop', progress: 0.62, screenX: 840, screenY: 480 },
    enemies: [
      { screenX: 840, screenY: 480, hp: 0.26, mark: 'water', wavering: true, targeted: false },
      { screenX: 1060, screenY: 360, hp: 0.62, mark: 'fire', wavering: false, targeted: true },
      { screenX: 700, screenY: 350, hp: 0.88, mark: null, wavering: false, targeted: false },
      { screenX: 990, screenY: 548, hp: 0.44, mark: 'light', wavering: false, targeted: false },
    ],
    assist: { id: 'honeyguard', name: 'Honeyguard' },
    objective: 'Purify the blighted familiars',
  };
}

function withCrystals(state: HudState, value: string | null): HudState {
  if (value === null) return state;
  const [litRaw, totalRaw, chargeRaw] = value.split('/');
  const total = Math.max(1, Math.min(8, Number(totalRaw ?? 4) || 4));
  const lit = Math.max(0, Math.min(total, Number(litRaw) || 0));
  return { ...state, crystals: { lit, total, charge: Number(chargeRaw ?? 1), rang: 0 } };
}

/** `?page=fire,water` puts words on the page, `?reading=fire,-water,light` gives the Reader his (`-` struck, `+` spoken). */
function parseWords(value: string | null): { word: Element; mark: string }[] {
  return (value ?? '')
    .split(',')
    .map((raw) => ({ word: raw.replace(/^[-+ ]/, '') as Element, mark: raw[0] ?? '' }))
    .filter((w) => ['fire', 'water', 'wind', 'light', 'earth'].includes(w.word));
}

function withArchive(state: HudState): HudState {
  const out = { ...state, heroes: state.heroes.map((h) => ({ ...h })) };
  if (params.has('rewrite')) out.heroes[0]!.rewrite = { icon: params.get('rewrite')!, name: '' };
  if (params.has('page')) {
    const words = parseWords(params.get('page')).map((w) => w.word);
    const next = words.length < 2 ? null : words.length === 3 ? words[2]! : out.heroes[0]!.element;
    out.page = { words, seq: 1, next, strength: 1 + 0.25 * words.slice(0, 2).filter((w) => w === next).length };
  }
  if (params.has('reading') && out.boss) {
    out.boss = {
      ...out.boss,
      name: 'Reader',
      portrait: './ui/reader.webp',
      plates: undefined,
      reading: {
        words: parseWords(params.get('reading')).map((w) => ({
          word: w.word,
          struck: w.mark === '-',
          spoken: w.mark === '+' || w.mark === ' ',
        })),
        next01: Number(params.get('next01') ?? 0.6),
      },
    };
  }
  return out;
}

const hudState = makeHudState(teamParam);
const tutorialState = makeHudState(STARTER_ORDER);

function makeBossState(base: HudState, caves = false): HudState {
  return {
    ...base,
    arena: null,
    combo: 23,
    tamePrompt: null,
    curioPrompt: null,
    enemies: [
      { screenX: 880, screenY: 620, hp: 0.72, mark: 'wind', wavering: false, targeted: false },
      { screenX: 1050, screenY: 480, hp: 0.55, mark: 'fire', wavering: false, targeted: true },
    ],
    boss: {
      name: caves ? 'Cave Warden' : 'Meadow Guardian',
      hp: caves ? 2860 : 930,
      maxHp: caves ? 4600 : 1500,
      phase: 2,
      portrait: caves ? './ui/caveWarden.webp' : './ui/meadowGuardian.webp',
      plates: { left: 3, total: 3 },
    },
    objective: 'Turn its charge into the barrier to stun it',
  };
}
const bossState = makeBossState(hudState);

w.__states = { hud: hudState, boss: bossState };

const summary: RunSummary = {
  stage: 'meadow',
  nextStage: null,
  won: true,
  seconds: 522,
  defeated: 23,
  tamed: ['fernhop', 'zephyrPip'],
  bestCombo: 17,
  reactions: 9,
  boons: [boonSetA[0], boonSetA[2], boonSetB[1]],
  team: params.get('team') ? ensureTeam(parseIds(params.get('team'))) : ['cinderKit', 'fernhop', 'zephyrPip'],
  unlocked: params.get('unlocked') ? parseUnlocked(params.get('unlocked')) : ['zephyrPip'],
};

const lostSummary: RunSummary = {
  stage: 'meadow',
  nextStage: null,
  won: false,
  seconds: 388,
  defeated: 12,
  tamed: [],
  bestCombo: 8,
  reactions: 3,
  boons: [boonSetA[1]],
  team: [...STARTER_ORDER],
  unlocked: [],
};

function fitState(state: HudState): HudState {
  const sx = window.innerWidth / 1280;
  const sy = window.innerHeight / 720;
  return {
    ...state,
    enemies: state.enemies.map((e) => ({
      ...e,
      screenX: Math.round(e.screenX * sx),
      screenY: Math.round(e.screenY * sy),
    })),
    tamePrompt: state.tamePrompt
      ? {
          ...state.tamePrompt,
          screenX: Math.round(state.tamePrompt.screenX * sx),
          screenY: Math.round(state.tamePrompt.screenY * sy),
        }
      : null,
    curioPrompt: state.curioPrompt
      ? {
          ...state.curioPrompt,
          screenX: Math.round(state.curioPrompt.screenX * sx),
          screenY: Math.round(state.curioPrompt.screenY * sy),
        }
      : state.curioPrompt,
  };
}

function makeCombos(): ComboEntry[] {
  const foundParam = params.get('found') ?? '';
  const found = new Set(
    (foundParam === 'all' ? CANONICAL_COMBOS.map((c) => c.id) : foundParam.split(',').map((x) => x.trim())).filter(
      Boolean
    )
  );
  return CANONICAL_COMBOS.map((c) => ({ ...c, found: found.has(c.id) }));
}

function showHudDemo(rawState: HudState, hint = true): void {
  const state = fitState(rawState);
  ui.showHud(true);
  ui.updateHud(state);
  if (hint) {
    ui.hint(
      modeParam === 'mouse'
        ? 'Hold [F] to tame a wavering familiar · Attack with [Left Click] · Swap with [1] [2] [3]'
        : 'Hold [F] to tame a wavering familiar · Attack with [J] · Swap with [1] [2] [3]'
    );
  }
  if (params.get('denied') === '1') {
    let denied = { ...state.denied };
    w.__deniedLoop = setInterval(() => {
      denied = { q: denied.q + 1, e: denied.e + 1, dodge: denied.dodge + 1, swap: denied.swap + 1 };
      ui.updateHud({ ...state, denied });
    }, 330);
  }
}

if (screen === 'gate') {
  ui.showGate().then(() => {
    w.__gateResolved = true;
    if (params.get('next') === 'title') {
      return ui.showTitle({ tamed: [], tutorialDone: false }).then((action) => {
        w.__titleResolved = action;
      });
    }
    return undefined;
  });
} else if (screen === 'title') {
  const tamedParam = params.get('tamed');
  const tamed: WildId[] = tamedParam === null ? ['fernhop'] : parseWildList(tamedParam);
  w.__tutorialDone = params.get('tutorialDone') === '1';
  ui.showTitle({
    tamed: [...tamed],
    badges: { earned: Number(params.get('badges') ?? 7), fresh: Number(params.get('fresh') ?? 2) },
    tutorialDone: Boolean(w.__tutorialDone),
  }).then((action) => {
    w.__titleResolved = action;
  });
} else if (screen === 'team') {
  const initialParsed = parseIds(params.get('team'));
  const initial = params.get('team') ? initialParsed : (['cinderKit', 'fernhop', 'rippleDrake'] as PlayableId[]);
  w.__teamInitial = initial;
  ui.showTeamSelect({
    unlocked: unlockedParam,
    team: initial,
    stage: (params.get('stage') ?? undefined) as StageId | undefined,
    bonds: parseBondParam(params.get('bonds')),
    minLevel: params.has('minLevel') ? Number(params.get('minLevel')) : undefined,
    onBond: (id, bond) => {
      w.__bonds = { ...(w.__bonds as Bonds | undefined), [id]: bond };
    },
  }).then((result) => {
    w.__teamResult = result;
  });
} else if (screen === 'hud') {
  const isBoss = Boolean(params.get('boss'));
  let state = isBoss ? makeBossState(hudState, params.get('boss') === 'cave') : hudState;
  if (isBoss) {
    const platesParam = params.get('plates');
    const left = platesParam === null ? 3 : Math.max(0, Math.min(3, Number(platesParam)));
    state = {
      ...state,
      boss: state.boss ? { ...state.boss, plates: { left: Number.isFinite(left) ? left : 3, total: 3 } } : null,
    };
  }
  if (params.get('curio')) {
    state = {
      ...state,
      tamePrompt: null,
      curioPrompt: {
        name: params.get('curioName') ?? 'Familiar Nest',
        text: 'Hold the tame button: a small familiar joins you for this run.',
        progress: 0.45,
        screenX: 840,
        screenY: 480,
      },
    };
  }
  state = withArchive(withCrystals(state, params.get('crystals')));
  w.__hudState = state;
  showHudDemo(state, params.get('hint') !== '0');
} else if (screen === 'tutorial') {
  const step = (params.get('step') ?? 'move') as TutorialStepId;
  const id = LESSON_ORDER.includes(step) ? step : 'move';
  const index = LESSON_ORDER.indexOf(id);
  const goal = TUTORIAL_GOALS[id];
  const done = params.get('done') === '1';
  const progress = params.get('progress')
    ? Number(params.get('progress'))
    : done
      ? goal
      : Math.min(goal, Math.max(0, Math.floor(goal / 2)));
  const view: TutorialView = {
    step: id,
    index,
    total: LESSON_ORDER.length,
    progress,
    goal,
    done,
    found: ['steam', 'prism', 'solar'].slice(0, progress),
  };
  showHudDemo({ ...tutorialState, denied: { q: 0, e: 0, dodge: 0, swap: 0 } }, false);
  ui.hint(null);
  ui.tutorial(view);
  ui.onTutorialSkip = () => {
    w.__tutorialSkipped = true;
  };
  w.__tutorialView = view;
} else if (screen === 'boon') {
  const set = params.get('set') === 'b' ? boonSetB : boonSetA;
  ui.chooseBoon(set).then((id) => {
    w.__lastBoon = id;
  });
} else if (screen === 'pause') {
  let settings = { ...defaultSettings };
  ui.onSettingsChanged = (next) => {
    settings = next;
    w.__lastSettings = next;
  };
  const combos = params.has('combos') ? makeCombos() : undefined;
  const pauseStageRaw = params.get('stage');
  const pauseStage: StageId = isStageId(pauseStageRaw) ? pauseStageRaw : 'meadow';
  ui.showPause(settings, teamParam, params.has('boons') ? [...boonSetA, ...boonSetB] : [], combos, pauseStage).then(
    (result) => {
      w.__lastPause = result;
    }
  );
  w.__pauseInitial = settings;
  w.__pauseTeam = teamParam;
  w.__pauseCombos = combos;
} else if (screen === 'guide') {
  let settings = { ...defaultSettings };
  ui.onSettingsChanged = (next) => {
    settings = next;
    w.__lastSettings = next;
  };
  const guideCombos = params.has('combos') ? makeCombos() : undefined;
  ui.showPause(settings, teamParam, [], guideCombos).then((result) => {
    w.__lastPause = result;
  });
  w.__pauseInitial = settings;
  w.__pauseTeam = teamParam;
  window.setTimeout(() => {
    (document.querySelector('[data-testid="pause-guide"]') as HTMLButtonElement | null)?.click();
  }, 40);
} else if (screen === 'friend') {
  void ui.chooseFriend(parseWildList(params.get('wilds') ?? 'fernhop,zephyrPip')).then((id) => {
    w.__friend = id;
  });
} else if (screen === 'summary') {
  const lost = Boolean(params.get('lost'));
  const stageRaw = params.get('stage');
  const stage: StageId = isStageId(stageRaw) ? stageRaw : 'meadow';
  const nextParam = params.get('next');
  const nextStage: StageId | null = lost
    ? null
    : nextParam === '1'
      ? 'caves'
      : nextParam === '2'
        ? 'ember'
        : isStageId(nextParam)
          ? nextParam
          : null;
  const summaryTamed = params.has('tamed') ? parseWildList(params.get('tamed') ?? '') : undefined;
  const s: RunSummary = {
    ...(lost ? lostSummary : summary),
    stage,
    nextStage,
    ...(summaryTamed ? { tamed: summaryTamed } : {}),
  };
  if (params.has('released')) s.released = parseWildList(params.get('released') ?? '');
  if (params.has('unlocked')) s.unlocked = parseWildList(params.get('unlocked') ?? '');
  s.bonds = parseGains(params.get('gains'), s.team);
  w.__summary = s;
  ui.showSummary(s).then((a) => {
    w.__lastSummary = a;
  });
} else if (screen === 'banner') {
  showHudDemo(hudState, false);
  const tone = (params.get('tone') as 'arena' | 'clear' | 'victory' | 'boss' | 'tame' | 'combo' | null) ?? 'arena';
  const banners: Record<string, [string, string]> = {
    arena: ['Arena 2', 'Thornwick Hollow'],
    clear: ['Arena Cleared', 'The islet blooms'],
    boss: ['Meadow Guardian', 'The blight stirs'],
    tame: ['Fernhop Tamed', 'A new friend joins'],
    combo: ['Firestorm', 'Gale, and burns every enemy it catches'],
  };
  const [t2, s2] = banners[tone] ?? banners.arena;
  const fire = () => ui.banner(t2, s2, tone);
  fire();
  w.__bannerLoop = setInterval(fire, tone === 'combo' ? 2800 : 1900);
} else if (screen === 'ending') {
  void ui.showEnding().then(() => {
    w.__endingDone = true;
  });
} else if (screen === 'fade') {
  w.__fadeState = 'fading-in';
  ui.fade(true).then(() => {
    w.__fadeState = 'covered';
  });
  const hold = Number(params.get('hold') ?? '0');
  if (hold > 0) {
    window.setTimeout(() => {
      w.__fadeState = 'fading-out';
      ui.fade(false).then(() => {
        w.__fadeState = 'clear';
      });
    }, hold);
  }
} else if (screen === 'story') {
  const narration = params.get('narration') === '1';
  const card: StoryCard = narration
    ? {
        speaker: '',
        portrait: null,
        lines: [
          'The stair ends. The daylight stays behind.',
          'These caves used to glow like a night sky. Someone turned the stars off.',
          'Wake a crystal, and see who is hiding.',
        ],
      }
    : {
        speaker: params.get('speaker') ?? 'Meadow Guardian',
        portrait: params.get('portrait') ?? 'meadowGuardian',
        lines: [
          'Oh. The grass is green again. Was I asleep long?',
          'It climbed up from below, little ones. From the caves under my roots.',
          'The Warden kept lights down there. I watched them go out, one by one. Will you go and see if he is all right?',
        ],
      };
  w.__storyCard = card;
  ui.showStory(card).then(() => {
    w.__storyResolved = true;
  });
} else if (screen === 'map') {
  const lockedCaves = params.get('locked') === '1';
  const cards: StageCard[] = [
    {
      id: 'meadow',
      name: 'Skybound Meadow',
      unlocked: true,
      bestSeconds: 521,
      found: ['fernhop', 'zephyrPip'],
      wilds: [...STAGE_WILD_ORDERS.meadow],
    },
    {
      id: 'caves',
      name: 'Crystal Caves',
      unlocked: !lockedCaves,
      bestSeconds: lockedCaves || params.get('noBest') === '1' ? null : 612,
      found: ['driftshell'],
      wilds: [...STAGE_WILD_ORDERS.caves],
    },
  ];
  const currentRaw = params.get('current');
  const cur: StageId = isStageId(currentRaw) ? currentRaw : 'meadow';
  for (const id of STAGE_IDS) {
    if (id === 'meadow' || id === 'caves') continue;
    if (params.get(id) !== '1' && cur !== id) continue;
    cards.push({
      id,
      name: stageDisplayName(id),
      unlocked: true,
      bestSeconds: null,
      found: [],
      wilds: [...STAGE_WILD_ORDERS[id]],
    });
  }
  if (params.get('ending') === '1') ui.setEndingReplay(() => ui.showEnding());
  w.__mapCards = cards;
  const ready = Number(params.get('ready') ?? 3);
  const night: StageCard = {
    ...cards[0]!,
    name: 'Meadow at Midnight',
    unlocked: ready >= 3,
    bestSeconds: null,
    found: [],
    wilds: [],
    lockText: ready >= 3 ? undefined : `Needs 3 familiars at bond level 5. You have ${ready}`,
  };
  const second = params.has('second') ? { stages: [night], shown: params.get('second') === '1' } : undefined;
  ui.showStageMap(cards, cur, second).then((res) => {
    w.__mapResult = res;
  });
}

export {};
