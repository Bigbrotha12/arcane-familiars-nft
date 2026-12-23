import type {
  AimMode,
  Boon,
  HudState,
  PlayableId,
  RunSummary,
  Settings,
  TutorialStepId,
  TutorialView,
  WildId,
} from '../core/contracts.ts';
import { createUi } from '../ui/index.ts';
import { LESSON_ORDER } from '../ui/lessons.ts';
import { PLAYABLES, PLAYABLE_ORDER, STARTER_ORDER, WILD_ORDER } from '../ui/data.ts';

const root = document.getElementById('ui-root');
if (!root) throw new Error('missing #ui-root');
const ui = createUi(root);

const params = new URLSearchParams(location.search);
const screen = params.get('screen') ?? 'title';
const modeParam: AimMode = params.get('mode') === 'mouse' ? 'mouse' : 'auto';
ui.setAimMode(modeParam);
const w = window as unknown as Record<string, unknown>;
w.__ui = ui;

const defaultSettings: Settings = { music: 0.7, sfx: 0.8, shake: true, quality: 'high', aim: modeParam };

function parseIds(value: string | null): PlayableId[] {
  if (!value) return [];
  if (value === 'wild') return [...WILD_ORDER];
  if (value === 'starters') return [...STARTER_ORDER];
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

function parseUnlocked(value: string | null): WildId[] {
  if (value === null) return ['fernhop', 'zephyrPip'];
  if (value === 'none' || value.trim() === '') return [];
  return value
    .split(',')
    .map((s) => s.trim())
    .filter((id): id is WildId => (WILD_ORDER as string[]).includes(id));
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

const hudState = makeHudState(teamParam);
const tutorialState = makeHudState(STARTER_ORDER);

function makeBossState(base: HudState): HudState {
  return {
    ...base,
    arena: null,
    combo: 23,
    tamePrompt: null,
    enemies: [
      { screenX: 880, screenY: 620, hp: 0.72, mark: 'wind', wavering: false, targeted: false },
      { screenX: 1050, screenY: 480, hp: 0.55, mark: 'fire', wavering: false, targeted: true },
    ],
    boss: { name: 'Meadow Guardian', hp: 930, maxHp: 1500, phase: 2, portrait: './ui/meadowGuardian.webp' },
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

const tutorialGoals: Record<TutorialStepId, number> = { move: 2, attack: 4, abilities: 2, dodge: 1, react: 2, tame: 1 };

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
  };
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
      return ui.showTitle({ tamed: [], bestSeconds: null, tutorialDone: false }).then((action) => {
        w.__titleResolved = action;
      });
    }
    return undefined;
  });
} else if (screen === 'title') {
  const tamedParam = params.get('tamed');
  const tamed =
    tamedParam === 'all'
      ? (['fernhop', 'zephyrPip', 'honeyguard'] as const)
      : tamedParam === 'none'
        ? []
        : (['fernhop'] as const);
  w.__tutorialDone = params.get('tutorialDone') === '1';
  ui.showTitle({
    tamed: [...tamed],
    bestSeconds: params.get('best') === 'none' ? null : 521,
    tutorialDone: Boolean(w.__tutorialDone),
  }).then((action) => {
    w.__titleResolved = action;
  });
} else if (screen === 'team') {
  const initialParsed = parseIds(params.get('team'));
  const initial = params.get('team') ? initialParsed : (['cinderKit', 'fernhop', 'rippleDrake'] as PlayableId[]);
  w.__teamInitial = initial;
  ui.showTeamSelect({ unlocked: unlockedParam, team: initial }).then((result) => {
    w.__teamResult = result;
  });
} else if (screen === 'hud') {
  showHudDemo(params.get('boss') ? bossState : hudState, params.get('hint') !== '0');
} else if (screen === 'tutorial') {
  const step = (params.get('step') ?? 'move') as TutorialStepId;
  const id = LESSON_ORDER.includes(step) ? step : 'move';
  const index = LESSON_ORDER.indexOf(id);
  const goal = tutorialGoals[id];
  const done = params.get('done') === '1';
  const progress = params.get('progress')
    ? Number(params.get('progress'))
    : done
      ? goal
      : Math.min(goal, Math.max(0, Math.floor(goal / 2)));
  const view: TutorialView = { step: id, index, total: LESSON_ORDER.length, progress, goal, done };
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
  ui.showPause(settings, teamParam).then((result) => {
    w.__lastPause = result;
  });
  w.__pauseInitial = settings;
  w.__pauseTeam = teamParam;
} else if (screen === 'guide') {
  let settings = { ...defaultSettings };
  ui.onSettingsChanged = (next) => {
    settings = next;
    w.__lastSettings = next;
  };
  ui.showPause(settings, teamParam).then((result) => {
    w.__lastPause = result;
  });
  w.__pauseInitial = settings;
  w.__pauseTeam = teamParam;
  window.setTimeout(() => {
    (document.querySelector('[data-testid="pause-guide"]') as HTMLButtonElement | null)?.click();
  }, 40);
} else if (screen === 'summary') {
  const s = params.get('lost') ? lostSummary : summary;
  ui.showSummary(s).then((a) => {
    w.__lastSummary = a;
  });
} else if (screen === 'banner') {
  showHudDemo(hudState, false);
  const tone = (params.get('tone') as 'arena' | 'clear' | 'boss' | 'tame' | null) ?? 'arena';
  const banners: Record<string, [string, string]> = {
    arena: ['Arena 2', 'Thornwick Hollow'],
    clear: ['Arena Cleared', 'The islet blooms'],
    boss: ['Meadow Guardian', 'The blight stirs'],
    tame: ['Fernhop Tamed', 'A new friend joins'],
  };
  const [t2, s2] = banners[tone] ?? banners.arena;
  const fire = () => ui.banner(t2, s2, tone);
  fire();
  w.__bannerLoop = setInterval(fire, 1900);
}

export {};
