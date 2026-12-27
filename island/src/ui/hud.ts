import type { Element, HeroHud, HudBoon, HudState, PlayableId } from '../core/contracts.ts';
import { PLAYABLES, STARTER_ORDER, WILDS, elementInfo } from './data.ts';
import { clamp, dodgePipFills, formatCooldown, prefersReducedMotion } from './format.ts';
import { gemMarkup, icon, isIconName } from './icons.ts';
import { PageView, ReadingView } from './page.ts';
import { boonIconName, RARITY_LABEL } from './boonMeta.ts';
import { isKeyMode, keysFor, type KeyMode } from './keys.ts';
import { curioPromptSentence } from './curio-logic.ts';
import type { ControlName, UiControlEvent } from './controls.ts';

const HP_RING_R = 43;
const HP_RING_C = 2 * Math.PI * HP_RING_R;
const ABILITY_R = 29;
const ABILITY_C = 2 * Math.PI * ABILITY_R;
const TAME_R = 34;
const TAME_C = 2 * Math.PI * TAME_R;

type DeniedKind = 'q' | 'e' | 'dodge' | 'swap';

type HudBossExt = NonNullable<HudState['boss']> & {
  thirst?: number | null;
  crown?: { left: number; total: number };
  /** 0..1, how near the Moonthief's next search is. */
  moon?: number;
};
type HudShade = NonNullable<HudState['shade']>;
type HudEnemyExt = HudState['enemies'][number] & { frozen?: number };

const SHADE_LABEL: Record<string, string> = {
  ready: 'Hiding: ready',
  hidden: 'Hidden, the eyes are opening',
  full: 'Hidden, ambush at full strength',
  armed: 'Out of the shade, strike now',
  locked: 'Hiding: not ready yet',
};

const CRYSTAL_PIP_MARKUP =
  '<i class="crystal-pip"><svg viewBox="0 0 12 16" aria-hidden="true"><path class="crystal-body" d="M6 0.8 10.8 4.4 9.2 15.2H2.8L1.2 4.4Z"/><path class="crystal-facet" d="M6 1.4v13.2M1.7 4.7h8.6"/></svg></i>';

const SHADE_R = 16;
const SHADE_C = 2 * Math.PI * SHADE_R;

const FROST_PIP_COUNT = 3;
const FROST_NAMES = ['', 'first mark', 'two marks', 'frozen'] as const;

interface AbilityRefs {
  slot: 'q' | 'e';
  root: HTMLElement;
  box: HTMLElement;
  icon: HTMLElement;
  arc: SVGCircleElement;
  sweep: HTMLElement;
  cdEl: HTMLElement;
  flash: HTMLElement;
  readyMark: HTMLElement;
  key: HTMLElement;
  lastCd: number | null;
  lastCooling: boolean | null;
  lastSweepDeg: number | null;
  lastCdText: string | null;
  lastHero: PlayableId | null;
  lastIcon: string;
  lastName: string;
  lastColor: string;
  lastAria: string;
  lastDenied: number | null;
}

interface HeroRefs {
  heroId: PlayableId;
  root: HTMLElement;
  medBody: HTMLElement;
  ring: SVGCircleElement;
  hpNum: HTMLElement;
  keyEl: HTMLElement;
  swapCd: HTMLElement;
  abPips: [HTMLElement, HTMLElement];
  img: HTMLImageElement;
  lastActive: boolean | null;
  lastDown: boolean | null;
  lastLow: boolean | null;
  lastPct: number | null;
  lastHpText: string;
  lastSwap: number | null;
  lastSwapText: string | null;
  lastPipKey: string | null;
  lastReact: boolean;
  lastMark: 'crossed' | 'underlined' | null;
  lastKey: string;
  lastAria: string;
  lastElement: string;
}

interface EnemyMarker {
  el: HTMLElement;
  fill: HTMLElement;
  mark: HTMLElement;
  frost: HTMLElement;
  frostPips: HTMLElement[];
  freezeRing: SVGGeometryElement;
  visible: boolean;
  lastX: number;
  lastY: number;
  lastHp: number;
  lastMark: Element | null | undefined;
  lastAway: boolean;
  lastLost: boolean;
  lastWaver: boolean | null;
  lastTargeted: boolean | null;
  lastFrost: number | null;
  lastFrostShown: boolean | null;
  lastFrozen: number | null;
}

interface TameRefs {
  el: HTMLElement;
  ring: SVGCircleElement;
  name: HTMLElement;
  replaces: HTMLElement;
  ringWrap: HTMLElement;
  key: HTMLElement;
}

interface AllyRefs {
  root: HTMLElement;
  img: HTMLImageElement | null;
  name: HTMLElement;
  med: HTMLElement;
  lastAttackSeq: number;
  pulseTimer: number;
}

interface BoonRefs {
  button: HTMLButtonElement;
  lastProcs: number;
  pulseTimer: number;
}

export class HudView {
  readonly layer: HTMLElement;
  readonly vignette: HTMLElement;
  private heroSlots: HeroRefs[] = [];
  private abilityQ: AbilityRefs;
  private abilityE: AbilityRefs;
  private dodgeBlock: HTMLElement;
  private dodgeEls: HTMLElement[] = [];
  private dodgeFills: HTMLElement[] = [];
  private dodgeTimerEl: HTMLElement;
  private lastDodgeFills: (number | null)[] = [null, null];
  private lastDodgeSecText: string | null = null;
  private lastDodgeAria = '';
  private lastDodgeDenied: number | null = null;
  private lastDodgeEmpty: boolean | null = null;
  private comboEl: HTMLElement;
  private comboInner: HTMLElement;
  private comboNum: HTMLElement;
  private comboWord: HTMLElement;
  private lastCombo: number | null = null;
  private alliesEl: HTMLElement;
  private allyRefs = new Map<number, AllyRefs>();
  private allyOrder: number[] = [];
  private lastAllyKey = '';
  private boonsEl: HTMLElement;
  private boonRefs = new Map<string, BoonRefs>();
  private boonOrder: string[] = [];
  private lastBoonKey = '';
  private boonTooltip: HTMLElement;
  private boonTipIco: HTMLElement;
  private boonTipName: HTMLElement;
  private boonTipMeta: HTMLElement;
  private boonTipDesc: HTMLElement;
  private boonTipId: string | null = null;
  private boonTipTimer = 0;
  private boonSnapshot = new Map<string, HudBoon>();
  private objectiveEl: HTMLElement;
  private objectiveArenaEl: HTMLElement;
  private objectiveLabelEl: HTMLElement;
  private objectiveEnemiesEl: HTMLElement;
  private objectiveTextEl: HTMLElement;
  private objectiveSubEl: HTMLElement;
  private bossEl: HTMLElement;
  private bossFill: HTMLElement;
  private bossTrail: HTMLElement;
  private bossPhaseEl: HTMLElement;
  private bossHpEl: HTMLElement;
  private bossNameEl: HTMLElement;
  private bossBadgeImg: HTMLImageElement;
  private bossPlatesEl: HTMLElement;
  private bossCrownEl: HTMLElement;
  private bossCrownPipsEl: HTMLElement;
  private bossThirstEl: HTMLElement;
  private bossThirstFill: HTMLElement;
  private objectiveCrystals: HTMLElement;
  private bossCrystals: HTMLElement;
  private lastCrystalKey = '';
  private crystalsCharging = false;
  private lastRang = 0;
  private plateEls: HTMLElement[] = [];
  private plateTimers: number[] = [];
  private lastPlateTotal = -1;
  private lastPlateLeft = -1;
  private crownEls: HTMLElement[] = [];
  private crownTimers: number[] = [];
  private lastCrownTotal = -1;
  private lastCrownLeft = -1;
  private readonly pageView = new PageView();
  private readonly readingView = new ReadingView();
  private lastRewrite = false;
  private shadeEl!: HTMLElement;
  private shadeArc!: SVGCircleElement;
  private shadeEye!: SVGGElement;
  private shadeEdge!: HTMLElement;
  private lastShadeState = '';
  private lastShadeArc = -1;
  private lastShadeEye = -1;
  private bossMoonEl!: HTMLElement;
  private bossMoonFill!: SVGRectElement;
  private lastBossMoon = -1;
  private ambushEl!: HTMLElement;
  private ambushAnim: Animation | null = null;
  private flashEl: HTMLElement;
  private flashAnim: Animation | null = null;
  private lastBossPortrait = '';
  private lastObjectiveKey = '';
  private lastBossPct = -1;
  private bossTrack: HTMLElement;
  private lastBossPhase = -1;
  private lastBossHpText = '';
  private lastBossName = '';
  private lastBossThirst = -1;
  private lastBossThirstShown = false;
  private enemyLayer: HTMLElement;
  private enemyMarkers: EnemyMarker[] = [];
  private tame: TameRefs;
  private lastTameActive = false;
  private lastTameX = NaN;
  private lastTameY = NaN;
  private lastTamePct = -1;
  private lastTameName = '';
  private curio: {
    el: HTMLElement;
    ring: SVGCircleElement;
    name: HTMLElement;
    text: HTMLElement;
    active: boolean;
    lastX: number;
    lastY: number;
    lastPct: number;
    lastRawName: string;
    lastRawText: string;
    lastAria: string;
  };
  private vignetteAnim: Animation | null = null;
  private vignetteTimer = 0;
  private reduced = prefersReducedMotion();
  private visible = false;
  private aimMode: KeyMode = 'auto';
  private touchMode = false;
  private activeHeroId: PlayableId | null = null;
  private stickZone: HTMLElement;
  private stickBase: HTMLElement;
  private stickKnob: HTMLElement;
  private stickPointer: number | null = null;
  private stickOriginX = 0;
  private stickOriginY = 0;
  private touchPause: HTMLElement;
  private touchAttack: HTMLElement;
  private touchTameBtn: HTMLButtonElement;
  private touchTameKind: 'tame' | 'curio' | null = 'tame';
  private controlPointers = new Map<number, { el: HTMLElement; control: ControlName; slot?: number }>();
  onControl: ((event: UiControlEvent) => void) | null = null;
  private lastSwapDenied: number | null = null;
  private deniedTimers: Partial<Record<DeniedKind, number>> = {};
  private deniedAnims: Partial<Record<DeniedKind, Animation | null>> = {};

  constructor() {
    this.layer = document.createElement('div');
    this.layer.className = 'layer hud-layer';
    this.layer.dataset.testid = 'hud';
    this.layer.hidden = true;

    const heroMarkup = STARTER_ORDER.map((id, slot) => {
      const h = PLAYABLES[id];
      const el = elementInfo(h.element);
      return `<div class="hero-med" data-hero="${id}" data-slot="${slot}" data-testid="hud-hero-${id}" style="--el:${el.color};--el-hi:${el.light}">
        <div class="med-body">
          <div class="med-portrait-wrap"><img class="med-portrait" src="${h.portrait}" alt="" draggable="false"></div>
          <svg class="med-hp-ring" viewBox="0 0 100 100" aria-hidden="true">
            <circle class="med-ring-track" cx="50" cy="50" r="${HP_RING_R}"/>
            <circle class="med-ring-value" cx="50" cy="50" r="${HP_RING_R}"/>
          </svg>
          <div class="med-swap"></div>
          <span class="med-swap-cd" aria-hidden="true"></span>
          <span class="med-key">1</span>
          <span class="med-ab-pips" aria-hidden="true"><i class="med-ab-pip" data-slot="q"></i><i class="med-ab-pip" data-slot="e"></i></span>
          <svg class="med-pen" viewBox="0 0 100 100" aria-hidden="true">
            <path class="pen-cross" d="M8 38 C34 45 62 27 93 37 M10 58 C38 65 62 48 91 57"/>
            <path class="pen-under" d="M12 112 C36 107 66 116 90 109 M26 121 C46 117 60 123 76 118"/>
          </svg>
          <span class="med-down">${icon('x')}</span>
          <span class="med-hpnum">0</span>
        </div>
      </div>`;
    }).join('');

    const initialKeys = keysFor('auto').abilities;
    const abilityMarkup = (slot: 'q' | 'e', key: string) => `
      <div class="ability" data-ability="${slot}" data-testid="hud-ability-${slot}" role="img" aria-label="${key} ability">
        <div class="ability-box">
          <svg class="ability-ring" viewBox="0 0 64 64" aria-hidden="true">
            <circle class="ab-track" cx="32" cy="32" r="${ABILITY_R}"/>
            <circle class="ab-arc" cx="32" cy="32" r="${ABILITY_R}" stroke-dasharray="${ABILITY_C.toFixed(2)}"/>
          </svg>
          <span class="ability-icon"></span>
          <span class="ability-sweep" aria-hidden="true"></span>
          <span class="ability-cd" aria-hidden="true"></span>
          <span class="ability-flash" aria-hidden="true"></span>
          <span class="ability-ready-mark" aria-hidden="true">${icon('check')}</span>
          <span class="ability-copy" aria-hidden="true">${icon('quill')}</span>
        </div>
        <kbd class="ability-key keycap">${key}</kbd>
      </div>`;

    this.layer.innerHTML = `
      <div class="hud-top" data-testid="hud-top">
        <div class="objective-card" data-testid="hud-objective">
          <div class="objective-main">
            <span class="objective-gem">${icon('sparkle')}</span>
            <span class="objective-arena"></span>
            <span class="objective-label"></span>
            <span class="objective-enemies"></span>
            <span class="crystal-pips objective-crystals" data-testid="hud-crystals" hidden></span>
          </div>
          <div class="objective-sub"><span class="objective-text"></span></div>
        </div>
        <div class="boss-wrap" data-testid="hud-boss-bar" hidden>
          <div class="boss-head">
            <div class="boss-badge"><img src="./ui/meadowGuardian.webp" alt="" draggable="false"></div>
            <div class="boss-titles">
              <span class="boss-name">Meadow Guardian</span>
              <span class="boss-phase">Phase 1</span>
            </div>
            <div class="boss-plates" data-testid="hud-boss-plates" aria-hidden="true" hidden></div>
            <span class="boss-crown" data-testid="hud-boss-crown" role="img" aria-label="Crown" hidden>
              <span class="boss-crown-label">Crown</span>
              <span class="boss-crown-pips" aria-hidden="true"></span>
            </span>
            <span class="crystal-pips boss-crystals" data-testid="hud-boss-crystals" hidden></span>
            <span class="boss-thirst" data-testid="hud-boss-thirst" role="meter" aria-label="Thirst: how close the next drink is" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" hidden>
              <span class="boss-thirst-ico" aria-hidden="true">${icon('flame')}</span>
              <span class="boss-thirst-label">Thirst</span>
              <span class="boss-thirst-track" aria-hidden="true"><span class="boss-thirst-fill"></span></span>
            </span>
            <span class="boss-moon" data-testid="hud-boss-moon" role="meter" aria-label="Search: how close the next one is" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" hidden>
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <clipPath id="hudMoonClip"><circle cx="10" cy="10" r="8"/></clipPath>
                <circle class="boss-moon-dark" cx="10" cy="10" r="8"/>
                <g clip-path="url(#hudMoonClip)"><rect class="boss-moon-fill" x="2" y="18" width="16" height="16"/></g>
                <circle class="boss-moon-rim" cx="10" cy="10" r="8"/>
              </svg>
              <span class="boss-moon-label">Search</span>
            </span>
            <span class="boss-hp-text">0</span>
          </div>
          <div class="boss-track" role="progressbar" aria-label="Meadow Guardian health" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100">
            <div class="boss-trail"></div>
            <div class="boss-fill"></div>
            <div class="boss-notch" style="left:62%"><span></span></div>
            <div class="boss-notch" style="left:28%"><span></span></div>
          </div>
        </div>
      </div>
      <div class="hud-enemy-layer" aria-hidden="true"></div>
      <div class="hud-bottom-left">
        <div class="hud-heroes" data-testid="hud-heroes">${heroMarkup}</div>
        <div class="hud-abilities" data-testid="hud-abilities">
          ${abilityMarkup('q', initialKeys[0])}
          ${abilityMarkup('e', initialKeys[1])}
          <div class="dodge-block" data-testid="hud-dodge" role="img" aria-label="Dodge charges">
            <div class="dodge-top"><span class="dodge-icon">${icon('dodge')}</span><span class="dodge-key">Space</span></div>
            <div class="dodge-pips"><span class="dodge-pip"><i></i></span><span class="dodge-pip"><i></i></span></div>
            <span class="dodge-timer" aria-hidden="true"></span>
            <span class="hud-shade" data-testid="hud-shade" role="img" aria-label="Hiding" hidden>
              <svg viewBox="0 0 40 40" aria-hidden="true">
                <circle class="shade-disc" cx="20" cy="20" r="19"/>
                <circle class="shade-track" cx="20" cy="20" r="${SHADE_R}"/>
                <circle class="shade-arc" cx="20" cy="20" r="${SHADE_R}" stroke-dasharray="${SHADE_C.toFixed(2)}" transform="rotate(-90 20 20)"/>
                <path class="shade-lid" d="M10 20q10-9 20 0q-10 9-20 0z"/>
                <g class="shade-eye"><ellipse cx="20" cy="20" rx="4.4" ry="4.4"/><ellipse class="shade-pupil" cx="20" cy="20" rx="1.3" ry="3.4"/></g>
              </svg>
            </span>
          </div>
        </div>
      </div>
      <div class="hud-combo" data-testid="hud-combo">
        <div class="combo-inner">
          <span class="combo-num">0</span>
          <span class="combo-word">Combo</span>
        </div>
      </div>
      <div class="hud-allies" data-testid="hud-allies" hidden></div>
      <div class="hud-boons" data-testid="hud-boons" hidden></div>
      <div class="hud-boon-tooltip" data-testid="boon-tooltip" role="tooltip" hidden>
        <span class="boon-tip-ico" aria-hidden="true"></span>
        <div class="boon-tip-text">
          <span class="boon-tip-head"><strong class="boon-tip-name"></strong><span class="boon-tip-meta"></span></span>
          <p class="boon-tip-desc"></p>
        </div>
      </div>
      <div class="hud-tame" data-testid="hud-tame-prompt" hidden>
        <div class="tame-ring-wrap">
          <svg class="tame-ring" viewBox="0 0 80 80" aria-hidden="true">
            <circle class="tame-track" cx="40" cy="40" r="${TAME_R}"/>
            <circle class="tame-progress" cx="40" cy="40" r="${TAME_R}" stroke-dasharray="${TAME_C.toFixed(2)}"/>
          </svg>
          <kbd class="tame-key">F</kbd>
        </div>
        <div class="tame-label"><span>Hold F to tame</span><strong></strong><em hidden></em></div>
      </div>
      <div class="hud-curio" data-testid="hud-curio-prompt" hidden>
        <div class="tame-ring-wrap curio-ring-wrap">
          <svg class="tame-ring" viewBox="0 0 80 80" aria-hidden="true">
            <circle class="tame-track" cx="40" cy="40" r="${TAME_R}"/>
            <circle class="curio-progress" cx="40" cy="40" r="${TAME_R}" stroke-dasharray="${TAME_C.toFixed(2)}"/>
          </svg>
          <kbd class="tame-key curio-key">F</kbd>
          <span class="curio-gem" aria-hidden="true">${icon('sparkle')}</span>
        </div>
        <div class="curio-label curio-text"><strong class="curio-name"></strong><span class="curio-line"></span></div>
      </div>
      <button type="button" class="hud-pause touch-pause" data-testid="touch-pause" aria-label="Pause">${icon('pause')}</button>
      <div class="touch-controls">
        <div class="touch-stick-zone" data-testid="touch-stick" aria-hidden="true">
          <div class="touch-stick-base"><div class="touch-stick-knob"></div></div>
          <span class="touch-stick-hint">Move</span>
        </div>
        <button type="button" class="touch-attack" data-testid="touch-attack" aria-label="Attack">${icon('sword')}<span>Attack</span></button>
        <button type="button" class="touch-tame-btn" data-testid="touch-tame" aria-label="Hold to tame" hidden>${icon('heart')}<span>Hold to tame</span></button>
      </div>
    `;

    for (let slot = 0; slot < STARTER_ORDER.length; slot++) {
      const id = STARTER_ORDER[slot];
      const root = this.layer.querySelector(`.hero-med[data-slot="${slot}"]`) as HTMLElement;
      const hero = PLAYABLES[id];
      const el = elementInfo(hero.element);
      const ring = root.querySelector('.med-ring-value') as SVGCircleElement;
      ring.style.strokeDasharray = HP_RING_C.toFixed(2);
      const pips = Array.from(root.querySelectorAll('.med-ab-pip')) as HTMLElement[];
      this.heroSlots.push({
        heroId: id,
        root,
        medBody: root.querySelector('.med-body') as HTMLElement,
        ring,
        hpNum: root.querySelector('.med-hpnum') as HTMLElement,
        keyEl: root.querySelector('.med-key') as HTMLElement,
        swapCd: root.querySelector('.med-swap-cd') as HTMLElement,
        abPips: [pips[0], pips[1]],
        img: root.querySelector('img') as HTMLImageElement,
        lastActive: null,
        lastDown: null,
        lastLow: null,
        lastPct: null,
        lastHpText: '',
        lastSwap: null,
        lastSwapText: null,
        lastPipKey: null,
        lastReact: false,
        lastMark: null,
        lastKey: '',
        lastAria: '',
        lastElement: hero.element,
      });
      root.setAttribute('aria-label', hero.name);
      void el;
    }

    this.abilityQ = this.buildAbility('q');
    this.abilityE = this.buildAbility('e');
    this.dodgeBlock = this.layer.querySelector('.dodge-block') as HTMLElement;
    this.dodgeTimerEl = this.layer.querySelector('.dodge-timer') as HTMLElement;
    for (const pip of Array.from(this.layer.querySelectorAll('.dodge-pip'))) {
      this.dodgeEls.push(pip as HTMLElement);
      this.dodgeFills.push(pip.querySelector('i') as HTMLElement);
    }
    this.comboEl = this.layer.querySelector('.hud-combo') as HTMLElement;
    this.comboInner = this.layer.querySelector('.combo-inner') as HTMLElement;
    this.comboNum = this.layer.querySelector('.combo-num') as HTMLElement;
    this.comboWord = this.layer.querySelector('.combo-word') as HTMLElement;
    this.alliesEl = this.layer.querySelector('.hud-allies') as HTMLElement;
    this.boonsEl = this.layer.querySelector('.hud-boons') as HTMLElement;
    this.boonTooltip = this.layer.querySelector('.hud-boon-tooltip') as HTMLElement;
    this.boonTipIco = this.layer.querySelector('.boon-tip-ico') as HTMLElement;
    this.boonTipName = this.layer.querySelector('.boon-tip-name') as HTMLElement;
    this.boonTipMeta = this.layer.querySelector('.boon-tip-meta') as HTMLElement;
    this.boonTipDesc = this.layer.querySelector('.boon-tip-desc') as HTMLElement;
    this.objectiveEl = this.layer.querySelector('.objective-card') as HTMLElement;
    this.objectiveArenaEl = this.objectiveEl.querySelector('.objective-arena') as HTMLElement;
    this.objectiveLabelEl = this.objectiveEl.querySelector('.objective-label') as HTMLElement;
    this.objectiveEnemiesEl = this.objectiveEl.querySelector('.objective-enemies') as HTMLElement;
    this.objectiveTextEl = this.objectiveEl.querySelector('.objective-text') as HTMLElement;
    this.objectiveSubEl = this.objectiveEl.querySelector('.objective-sub') as HTMLElement;
    this.bossEl = this.layer.querySelector('.boss-wrap') as HTMLElement;
    this.bossFill = this.bossEl.querySelector('.boss-fill') as HTMLElement;
    this.bossTrail = this.bossEl.querySelector('.boss-trail') as HTMLElement;
    this.bossTrack = this.bossEl.querySelector('.boss-track') as HTMLElement;
    this.bossPhaseEl = this.bossEl.querySelector('.boss-phase') as HTMLElement;
    this.bossHpEl = this.bossEl.querySelector('.boss-hp-text') as HTMLElement;
    this.bossNameEl = this.bossEl.querySelector('.boss-name') as HTMLElement;
    this.bossBadgeImg = this.bossEl.querySelector('.boss-badge img') as HTMLImageElement;
    this.bossPlatesEl = this.bossEl.querySelector('.boss-plates') as HTMLElement;
    this.bossCrownEl = this.bossEl.querySelector('.boss-crown') as HTMLElement;
    this.bossCrownPipsEl = this.bossCrownEl.querySelector('.boss-crown-pips') as HTMLElement;
    this.bossThirstEl = this.bossEl.querySelector('.boss-thirst') as HTMLElement;
    this.bossThirstFill = this.bossThirstEl.querySelector('.boss-thirst-fill') as HTMLElement;
    this.objectiveCrystals = this.layer.querySelector('.objective-crystals') as HTMLElement;
    this.bossCrystals = this.layer.querySelector('.boss-crystals') as HTMLElement;
    this.enemyLayer = this.layer.querySelector('.hud-enemy-layer') as HTMLElement;
    const tameEl = this.layer.querySelector('.hud-tame') as HTMLElement;
    const tameRing = tameEl.querySelector('.tame-progress') as SVGCircleElement;
    tameRing.style.strokeDashoffset = TAME_C.toFixed(2);
    this.tame = {
      el: tameEl,
      ring: tameRing,
      name: tameEl.querySelector('.tame-label strong') as HTMLElement,
      replaces: tameEl.querySelector('.tame-label em') as HTMLElement,
      ringWrap: tameEl.querySelector('.tame-ring-wrap') as HTMLElement,
      key: tameEl.querySelector('.tame-key') as HTMLElement,
    };

    const curioEl = this.layer.querySelector('.hud-curio') as HTMLElement;
    const curioRing = curioEl.querySelector('.curio-progress') as SVGCircleElement;
    curioRing.style.strokeDashoffset = TAME_C.toFixed(2);
    this.curio = {
      el: curioEl,
      ring: curioRing,
      name: curioEl.querySelector('.curio-name') as HTMLElement,
      text: curioEl.querySelector('.curio-line') as HTMLElement,
      active: false,
      lastX: NaN,
      lastY: NaN,
      lastPct: -1,
      lastRawName: '',
      lastRawText: '',
      lastAria: '',
    };

    this.stickZone = this.layer.querySelector('.touch-stick-zone') as HTMLElement;
    this.stickBase = this.layer.querySelector('.touch-stick-base') as HTMLElement;
    this.stickKnob = this.layer.querySelector('.touch-stick-knob') as HTMLElement;
    this.touchPause = this.layer.querySelector('.touch-pause') as HTMLElement;
    this.touchAttack = this.layer.querySelector('.touch-attack') as HTMLElement;
    this.touchTameBtn = this.layer.querySelector('.touch-tame-btn') as HTMLButtonElement;
    this.bindStick();
    this.bindPress(this.touchPause, 'pause');
    this.bindPress(this.touchAttack, 'attack');
    this.bindPress(this.touchTameBtn, 'tame');
    for (const slot of this.heroSlots) this.bindPress(slot.root, 'pickHero', Number(slot.root.dataset.slot));
    this.bindPress(this.abilityQ.root, 'q');
    this.bindPress(this.abilityE.root, 'e');
    this.bindPress(this.dodgeBlock, 'dodge');

    this.vignette = document.createElement('div');
    this.vignette.className = 'hud-vignette';
    this.vignette.dataset.testid = 'hud-vignette';
    this.vignette.setAttribute('aria-hidden', 'true');

    this.layer.querySelector('.hud-abilities')!.append(this.pageView.el);
    this.bossEl.append(this.readingView.el);
    this.shadeEl = this.layer.querySelector('.hud-shade') as HTMLElement;
    this.shadeArc = this.shadeEl.querySelector('.shade-arc') as SVGCircleElement;
    this.shadeEye = this.shadeEl.querySelector('.shade-eye') as SVGGElement;
    this.bossMoonEl = this.bossEl.querySelector('.boss-moon') as HTMLElement;
    this.bossMoonFill = this.bossMoonEl.querySelector('.boss-moon-fill') as SVGRectElement;

    this.shadeEdge = document.createElement('div');
    this.shadeEdge.className = 'hud-shade-edge';
    this.shadeEdge.dataset.testid = 'hud-shade-edge';
    this.shadeEdge.setAttribute('aria-hidden', 'true');
    this.layer.prepend(this.shadeEdge);

    this.ambushEl = document.createElement('div');
    this.ambushEl.className = 'hud-ambush';
    this.ambushEl.dataset.testid = 'hud-ambush';
    this.ambushEl.setAttribute('aria-hidden', 'true');
    this.ambushEl.innerHTML = '<span>Ambush!</span>';
    this.layer.appendChild(this.ambushEl);

    this.flashEl = document.createElement('div');
    this.flashEl.className = 'hud-flash';
    this.flashEl.dataset.testid = 'hud-flash';
    this.flashEl.setAttribute('aria-hidden', 'true');
    this.layer.appendChild(this.flashEl);
  }

  /** A short soft icy flash when a slide bowls over three or more enemies. */
  sweepFlash(): void {
    if (!this.visible || !this.flashEl) return;
    if (this.flashAnim) this.flashAnim.cancel();
    if (this.reduced) {
      this.flashEl.animate([{ opacity: 0.22 }, { opacity: 0 }], { duration: 320, easing: 'ease-out' });
      return;
    }
    this.flashAnim = this.flashEl.animate(
      [
        { opacity: 0, offset: 0 },
        { opacity: 1, offset: 0.18 },
        { opacity: 0.55, offset: 0.55 },
        { opacity: 0, offset: 1 },
      ],
      { duration: 560, easing: 'ease-out' }
    );
    this.flashAnim.onfinish = () => {
      this.flashAnim = null;
    };
    this.flashAnim.oncancel = () => {
      this.flashAnim = null;
    };
  }

  ambushFlash(): void {
    if (!this.visible) return;
    this.ambushAnim?.cancel();
    this.ambushAnim = this.ambushEl.animate(
      this.reduced
        ? [{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }]
        : [
            { opacity: 0, transform: 'scale(.82)' },
            { opacity: 1, transform: 'scale(1.06)', offset: 0.18 },
            { opacity: 1, transform: 'scale(1)', offset: 0.6 },
            { opacity: 0, transform: 'scale(1)' },
          ],
      { duration: 900, easing: 'ease-out' }
    );
  }

  /** The ring beside the dodge pips and the darker screen edge; absent outside the forest. */
  private updateShade(shade: HudShade | null | undefined): void {
    const armed = !!shade && !shade.hidden && shade.charge > 0;
    const state = !shade
      ? ''
      : shade.hidden
        ? shade.charge >= 1
          ? 'full'
          : 'hidden'
        : armed
          ? 'armed'
          : shade.lockout > 0
            ? 'locked'
            : 'ready';
    if (state !== this.lastShadeState) {
      this.lastShadeState = state;
      this.shadeEl.hidden = !shade;
      this.shadeEl.dataset.state = state;
      this.shadeEl.setAttribute('aria-label', SHADE_LABEL[state] ?? 'Hiding');
      this.shadeEdge.classList.toggle('is-on', !!shade?.hidden);
    }
    if (!shade) return;
    // The ring shows the hiding time left while hidden, and refills after a lockout.
    const arc = shade.hidden ? shade.left : state === 'locked' ? 1 - shade.lockout : 1;
    const arcStep = Math.round(clamp(arc, 0, 1) * 200);
    if (arcStep !== this.lastShadeArc) {
      this.lastShadeArc = arcStep;
      this.shadeArc.style.strokeDashoffset = (SHADE_C * (1 - arcStep / 200)).toFixed(2);
    }
    const eye = Math.round(clamp(shade.charge, 0, 1) * 20);
    if (eye !== this.lastShadeEye) {
      this.lastShadeEye = eye;
      this.shadeEye.style.transform = `scaleY(${(0.12 + (0.88 * eye) / 20).toFixed(2)})`;
    }
  }

  private updateBossMoon(moon: number | undefined): void {
    const step = typeof moon === 'number' && Number.isFinite(moon) ? Math.round(clamp(moon, 0, 1) * 100) : -1;
    if (step === this.lastBossMoon) return;
    this.lastBossMoon = step;
    this.bossMoonEl.hidden = step < 0;
    if (step < 0) return;
    this.bossMoonFill.setAttribute('y', (18 - (16 * step) / 100).toFixed(2));
    this.bossMoonEl.classList.toggle('is-full', step >= 100);
    this.bossMoonEl.setAttribute('aria-valuenow', String(step));
  }

  private buildAbility(slot: 'q' | 'e'): AbilityRefs {
    const root = this.layer.querySelector(`.ability[data-ability="${slot}"]`) as HTMLElement;
    const arc = root.querySelector('.ab-arc') as SVGCircleElement;
    arc.style.strokeDashoffset = ABILITY_C.toFixed(2);
    return {
      slot,
      root,
      box: root.querySelector('.ability-box') as HTMLElement,
      icon: root.querySelector('.ability-icon') as HTMLElement,
      arc,
      sweep: root.querySelector('.ability-sweep') as HTMLElement,
      cdEl: root.querySelector('.ability-cd') as HTMLElement,
      flash: root.querySelector('.ability-flash') as HTMLElement,
      readyMark: root.querySelector('.ability-ready-mark') as HTMLElement,
      key: root.querySelector('.ability-key') as HTMLElement,
      lastCd: null,
      lastCooling: null,
      lastSweepDeg: null,
      lastCdText: null,
      lastHero: null,
      lastIcon: '',
      lastName: '',
      lastColor: '',
      lastAria: '',
      lastDenied: null,
    };
  }

  setAimMode(mode: KeyMode): void {
    if (!isKeyMode(mode)) return;
    this.aimMode = mode;
    this.applyKeyLabels(this.touchMode ? 'touch' : mode);
  }

  setTouchMode(touch: boolean): void {
    this.touchMode = touch;
    this.applyKeyLabels(touch ? 'touch' : this.aimMode);
    this.syncTouchTameButton();
  }

  private applyKeyLabels(mode: KeyMode): void {
    const keys = keysFor(mode).abilities;
    this.abilityQ.key.textContent = keys[0];
    this.abilityE.key.textContent = keys[1];
    this.abilityQ.lastAria = '';
    this.abilityE.lastAria = '';
    this.updateAbilityAria(this.abilityQ);
    this.updateAbilityAria(this.abilityE);
    if (this.curio?.active) this.refreshCurioText();
  }

  private emit(
    control: ControlName,
    phase: UiControlEvent['phase'],
    source: UiControlEvent['source'],
    slot?: number,
    x?: number,
    z?: number
  ): void {
    const ev: UiControlEvent = { control, phase, source, slot, x, z };
    this.onControl?.(ev);
  }

  private bindPress(el: HTMLElement, control: ControlName, slot?: number): void {
    el.classList.add('is-control');
    const release = (e: PointerEvent): void => {
      const cur = this.controlPointers.get(e.pointerId);
      if (!cur || cur.control !== control || cur.el !== el) return;
      this.controlPointers.delete(e.pointerId);
      el.classList.remove('is-pressed');
      try {
        if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      } catch {
        /* capture may already be gone */
      }
      this.emit(
        control,
        e.type === 'pointercancel' ? 'cancel' : 'up',
        e.pointerType === 'touch' ? 'touch' : 'mouse',
        slot
      );
    };
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      if (this.controlPointers.has(e.pointerId)) return;
      this.controlPointers.set(e.pointerId, { el, control, slot });
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* capture can fail on detached or synthetic pointers */
      }
      el.classList.add('is-pressed');
      this.emit(control, 'down', e.pointerType === 'touch' ? 'touch' : 'mouse', slot);
    });
    if (control === 'attack') {
      let originX = 0;
      let originY = 0;
      el.addEventListener('pointerdown', (e) => {
        originX = e.clientX;
        originY = e.clientY;
      });
      el.addEventListener('pointermove', (e) => {
        if (this.controlPointers.get(e.pointerId)?.el !== el) return;
        this.emit('attack', 'move', 'touch', undefined, (e.clientX - originX) / 46, (e.clientY - originY) / 46);
      });
    }
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('lostpointercapture', (e) => {
      const cur = this.controlPointers.get((e as PointerEvent).pointerId);
      if (cur && cur.el === el) {
        this.controlPointers.delete((e as PointerEvent).pointerId);
        el.classList.remove('is-pressed');
        this.emit(control, 'cancel', 'touch', slot);
      }
    });
    el.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
  }

  setFixedStick(fixed: boolean): void {
    this.stickZone.classList.toggle('is-fixed', fixed);
  }

  private bindStick(): void {
    const zone = this.stickZone;
    const radius = 46;
    /** A fixed stick answers a little outside its ring, so a thumb that lands slightly off still steers. */
    const fixedReach = 120;
    const update = (clientX: number, clientY: number): void => {
      let dx = clientX - this.stickOriginX;
      let dy = clientY - this.stickOriginY;
      const l = Math.hypot(dx, dy);
      if (l > radius) {
        dx = (dx / l) * radius;
        dy = (dy / l) * radius;
      }
      this.stickKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      this.emit('stick', 'move', 'touch', undefined, dx / radius, dy / radius);
    };
    const end = (e: PointerEvent): void => {
      if (this.stickPointer !== e.pointerId) return;
      this.stickPointer = null;
      zone.classList.remove('is-active');
      this.stickBase.style.transform = '';
      this.stickKnob.style.transform = '';
      try {
        if (zone.hasPointerCapture(e.pointerId)) zone.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      this.emit('stick', e.type === 'pointercancel' ? 'cancel' : 'up', 'touch', undefined, 0, 0);
    };
    zone.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      if (this.stickPointer !== null) return;
      const fixed = zone.classList.contains('is-fixed');
      if (fixed) {
        const base = this.stickBase.getBoundingClientRect();
        this.stickOriginX = base.left + base.width / 2;
        this.stickOriginY = base.top + base.height / 2;
        if (Math.hypot(e.clientX - this.stickOriginX, e.clientY - this.stickOriginY) > fixedReach) return;
      }
      this.stickPointer = e.pointerId;
      try {
        zone.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      if (fixed) {
        zone.classList.add('is-active');
        this.emit('stick', 'down', 'touch', undefined, 0, 0);
        update(e.clientX, e.clientY);
        return;
      }
      const rect = zone.getBoundingClientRect();
      this.stickOriginX = e.clientX;
      this.stickOriginY = e.clientY;
      zone.classList.add('is-active');
      this.stickBase.style.transform = `translate(${(e.clientX - rect.left).toFixed(0)}px, ${(e.clientY - rect.top).toFixed(0)}px)`;
      this.stickKnob.style.transform = 'translate(0px, 0px)';
      this.emit('stick', 'down', 'touch', undefined, 0, 0);
    });
    zone.addEventListener('pointermove', (e) => {
      if (this.stickPointer !== e.pointerId) return;
      e.preventDefault();
      e.stopPropagation();
      update(e.clientX, e.clientY);
    });
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
    zone.addEventListener('lostpointercapture', (e) => {
      if (this.stickPointer === e.pointerId) end(e as PointerEvent);
    });
    zone.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
  }

  show(visible: boolean): void {
    this.visible = visible;
    this.layer.hidden = !visible;
    if (!visible) {
      this.pageView.reset();
      this.readingView.clear();
      this.vignette.style.opacity = '0';
      this.hideBoonTooltip();
    }
  }

  damageVignette(strength: number): void {
    if (!this.visible) return;
    const s = clamp(strength, 0, 1);
    if (s <= 0) return;
    const opacity = clamp(0.25 + s * 0.75, 0, 1);
    if (this.vignetteAnim) this.vignetteAnim.cancel();
    window.clearTimeout(this.vignetteTimer);
    if (this.reduced) {
      this.vignette.style.opacity = String(opacity * 0.6);
      this.vignetteTimer = window.setTimeout(() => {
        if (!this.vignetteAnim) this.vignette.style.opacity = '0';
      }, 220);
      return;
    }
    this.vignette.style.opacity = '0';
    this.vignetteAnim = this.vignette.animate(
      [
        { opacity: opacity, offset: 0 },
        { opacity: opacity * 0.75, offset: 0.25 },
        { opacity: 0, offset: 1 },
      ],
      { duration: 560, easing: 'ease-out' }
    );
    this.vignetteAnim.onfinish = () => {
      this.vignetteAnim = null;
    };
    this.vignetteAnim.oncancel = () => {
      this.vignetteAnim = null;
    };
  }

  update(state: HudState): void {
    if (!this.visible) return;
    this.updateHeroes(state.heroes, state.enemies);
    this.updateSwapDenied(state.denied?.swap ?? 0);
    this.updateAbilities(state);
    this.updateDodge(state);
    this.updateShade(state.shade);
    this.pageView.update(state.page);
    if (state.boss) this.readingView.update(state.boss.reading);
    else this.readingView.clear();
    this.updateTop(state);
    this.updateCrystals(state);
    this.updateCombo(state.combo);
    this.updateAllies(state.allies ?? [], !!state.kindred, state.assist);
    this.updateBoons(state.boons ?? []);
    this.updateEnemies(state.enemies);
    this.updateTame(state.tamePrompt);
    this.updateCurio(state.tamePrompt ? null : (state.curioPrompt ?? null));
  }

  private updateHeroes(heroes: HeroHud[], enemies: HudState['enemies']): void {
    const max = 3;
    let activeId: PlayableId | null = null;
    for (let i = 0; i < heroes.length && i < max; i++) {
      const h = heroes[i];
      if (!PLAYABLES[h.id]) continue;
      const refs = this.heroSlots[i];
      if (!refs) continue;
      if (h.active) activeId = h.id;
      const info = PLAYABLES[h.id];
      const element = h.element ?? info.element;
      if (refs.heroId !== h.id) {
        refs.heroId = h.id;
        refs.root.dataset.hero = h.id;
        refs.root.dataset.testid = `hud-hero-${h.id}`;
        refs.img.src = info.portrait;
        refs.lastActive = null;
        refs.lastDown = null;
        refs.lastLow = null;
        refs.lastPct = null;
        refs.lastHpText = '';
        refs.lastSwap = null;
        refs.lastSwapText = null;
        refs.lastPipKey = null;
        refs.lastReact = false;
        refs.lastMark = null;
        refs.lastKey = '';
        refs.lastAria = '';
        refs.root.classList.remove('can-react', 'is-crossed', 'is-underlined');
      }
      if (refs.lastElement !== element) {
        refs.lastElement = element;
        const el = elementInfo(element);
        refs.root.style.setProperty('--el', el.color);
        refs.root.style.setProperty('--el-hi', el.light);
      }
      const ratio = h.maxHp > 0 ? clamp(h.hp / h.maxHp, 0, 1) : 0;
      const pct = Math.round(ratio * 1000) / 1000;
      const active = !!h.active;
      if (active !== refs.lastActive) {
        refs.root.classList.toggle('is-active', active);
        refs.lastActive = active;
      }
      const down = !!h.down;
      if (down !== refs.lastDown) {
        refs.root.classList.toggle('is-down', down);
        refs.lastDown = down;
      }
      const mark = down ? null : (h.mark ?? null);
      if (mark !== refs.lastMark) {
        refs.root.classList.toggle('is-crossed', mark === 'crossed');
        refs.root.classList.toggle('is-underlined', mark === 'underlined');
        refs.lastMark = mark;
      }
      const low = !down && ratio > 0 && ratio <= 0.3;
      if (low !== refs.lastLow) {
        refs.root.classList.toggle('is-low', low);
        refs.lastLow = low;
      }
      if (pct !== refs.lastPct) {
        refs.ring.style.strokeDashoffset = (HP_RING_C * (1 - pct)).toFixed(2);
        refs.lastPct = pct;
      }
      const hpText = String(Math.max(0, Math.ceil(h.hp)));
      if (hpText !== refs.lastHpText) {
        refs.hpNum.textContent = hpText;
        refs.lastHpText = hpText;
      }
      const key = String(i + 1);
      if (key !== refs.lastKey) {
        refs.keyEl.textContent = key;
        refs.lastKey = key;
      }
      const swap = Math.round(clamp(h.cooldowns.swap, 0, 1) * 100) / 100;
      if (swap !== refs.lastSwap) {
        refs.root.style.setProperty('--swap-cd', String(swap));
        refs.root.style.setProperty('--swap-angle', `${Math.round(swap * 360)}deg`);
        refs.root.classList.toggle('is-swapping', swap > 0.005);
        refs.lastSwap = swap;
      }
      const swapSec = h.cooldownSeconds?.swap ?? 0;
      const swapText = swap > 0.005 ? formatCooldown(swapSec) : '';
      if (swapText !== refs.lastSwapText) {
        refs.lastSwapText = swapText;
        refs.swapCd.textContent = swapText;
        refs.root.classList.toggle('has-swap-cd', swapText.length > 0);
      }
      const qReady = (h.cooldowns?.q ?? 0) <= 0.001;
      const eReady = (h.cooldowns?.e ?? 0) <= 0.001;
      const pipKey = `${qReady ? '1' : '0'}${eReady ? '1' : '0'}`;
      if (pipKey !== refs.lastPipKey) {
        refs.lastPipKey = pipKey;
        refs.abPips[0].classList.toggle('is-ready', qReady);
        refs.abPips[1].classList.toggle('is-ready', eReady);
      }
      // every pair of different elements reacts, so any foreign mark in view is a swap opportunity
      const react =
        !active && !down && swap <= 0.005 && enemies.some((e) => e.hp > 0 && e.mark !== null && e.mark !== element);
      if (react !== refs.lastReact) {
        refs.root.classList.toggle('can-react', react);
        refs.lastReact = react;
      }
      const heroName = h.name || info.name;
      const label = `${heroName}: ${Math.max(0, Math.ceil(h.hp))} of ${h.maxHp} health${active ? ', active' : ''}${down ? ', down' : ''}${mark === 'crossed' ? ', crossed out: hits for half' : mark === 'underlined' ? ', underlined: hits harder' : ''}${swap > 0.005 ? `, swap cooldown ${swapText || Math.round(swap * 100) + ' percent'}` : ''}`;
      if (label !== refs.lastAria) {
        refs.lastAria = label;
        refs.root.setAttribute('aria-label', label);
      }
    }
    for (let i = heroes.length; i < this.heroSlots.length; i++) {
      this.heroSlots[i].root.hidden = true;
    }
    for (let i = 0; i < Math.min(heroes.length, this.heroSlots.length); i++) {
      this.heroSlots[i].root.hidden = false;
    }
    this.activeHeroId = activeId;
  }

  private updateAbilityAria(refs: AbilityRefs): void {
    if (!refs.lastHero) return;
    const keys = keysFor(this.touchMode ? 'touch' : this.aimMode).abilities;
    const key = refs.slot === 'q' ? keys[0] : keys[1];
    const cooling = refs.lastCooling === true;
    const cdText = refs.lastCdText ?? '';
    const state = cooling ? `cooling down${cdText ? `, ${cdText} seconds` : ''}` : 'ready';
    const label = `${key}: ${refs.lastName}, ${state}`;
    if (label !== refs.lastAria) {
      refs.lastAria = label;
      refs.root.setAttribute('aria-label', label);
      refs.root.title = `${refs.lastName} (${key})`;
    }
  }

  private updateAbilities(state: HudState): void {
    const active = state.heroes.find((h) => h.active) ?? state.heroes[0];
    if (!active || !PLAYABLES[active.id]) return;
    const info = PLAYABLES[active.id];
    const element = elementInfo(active.element ?? info.element);
    const qSec = active.cooldownSeconds?.q ?? 0;
    const eSec = active.cooldownSeconds?.e ?? 0;
    const denied = state.denied ?? { q: 0, e: 0, dodge: 0, swap: 0 };
    this.applyAbility(
      this.abilityQ,
      info.q.icon,
      info.q.name,
      active.cooldowns.q,
      qSec,
      active.id,
      element.color,
      element.light,
      denied.q
    );
    const copies = !!active.rewrite;
    if (copies !== this.lastRewrite) {
      this.lastRewrite = copies;
      this.abilityE.root.classList.toggle('is-rewrite', copies);
    }
    this.applyAbility(
      this.abilityE,
      isIconName(active.rewrite?.icon) ? active.rewrite.icon : info.e.icon,
      info.e.name,
      active.cooldowns.e,
      eSec,
      active.id,
      element.color,
      element.light,
      denied.e
    );
  }

  private applyAbility(
    refs: AbilityRefs,
    iconName: Parameters<typeof icon>[0],
    name: string,
    cooldown: number,
    seconds: number,
    heroId: PlayableId,
    color: string,
    lightColor: string,
    deniedCount: number
  ): void {
    const cd = Math.round(clamp(cooldown, 0, 1) * 1000) / 1000;
    const cooling = cd > 0.001;
    if (heroId !== refs.lastHero || iconName !== refs.lastIcon) {
      refs.icon.innerHTML = icon(iconName);
      refs.lastHero = heroId;
      refs.lastIcon = iconName;
      refs.lastCd = null;
      refs.lastCooling = null;
      refs.lastSweepDeg = null;
      refs.lastCdText = null;
    }
    if (name !== refs.lastName) refs.lastName = name;
    if (color !== refs.lastColor) {
      refs.lastColor = color;
      refs.root.style.setProperty('--el', color);
      refs.root.style.setProperty('--el-hi', lightColor);
    }
    if (refs.lastCooling !== cooling) {
      refs.lastCooling = cooling;
      refs.root.classList.toggle('is-cooling', cooling);
      refs.root.classList.toggle('is-ready', !cooling);
    }
    const prevCd = refs.lastCd;
    if (cd !== refs.lastCd) {
      refs.lastCd = cd;
      const clearDeg = Math.round(clamp(1 - cd, 0, 1) * 360);
      if (clearDeg !== refs.lastSweepDeg) {
        refs.lastSweepDeg = clearDeg;
        refs.box.style.setProperty('--ab-clear', `${clearDeg}deg`);
        refs.arc.style.strokeDashoffset = (ABILITY_C * (1 - clearDeg / 360)).toFixed(2);
      }
      if (prevCd !== null && prevCd > 0.001 && cd <= 0.001 && !this.reduced) {
        this.popAbility(refs);
      }
    }
    const cdText = cooling ? formatCooldown(seconds) : '';
    if (cdText !== refs.lastCdText) {
      refs.lastCdText = cdText;
      refs.cdEl.textContent = cdText;
      refs.cdEl.dataset.long = cdText.length > 1 ? '1' : '0';
      refs.root.classList.toggle('has-cd', cdText.length > 0);
    }
    this.updateAbilityAria(refs);
    if (refs.lastDenied === null) {
      refs.lastDenied = deniedCount;
    } else if (deniedCount > refs.lastDenied) {
      refs.lastDenied = deniedCount;
      this.triggerDenied(refs.slot);
    } else if (deniedCount < refs.lastDenied) {
      refs.lastDenied = deniedCount;
    }
  }

  private popAbility(refs: AbilityRefs): void {
    if (this.reduced) return;
    refs.box.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(1.24) rotate(-3deg)', offset: 0.34 },
        { transform: 'scale(0.94) rotate(1.5deg)', offset: 0.64 },
        { transform: 'scale(1) rotate(0deg)' },
      ],
      { duration: 480, easing: 'cubic-bezier(.34,1.56,.64,1)' }
    );
    refs.flash.animate(
      [
        { opacity: 0, transform: 'scale(.72)' },
        { opacity: 1, transform: 'scale(1.06)', offset: 0.32 },
        { opacity: 0, transform: 'scale(1.45)' },
      ],
      { duration: 520, easing: 'cubic-bezier(.2,.9,.3,1)' }
    );
    refs.readyMark.animate(
      [
        { transform: 'scale(.2) rotate(-40deg)' },
        { transform: 'scale(1.25) rotate(8deg)', offset: 0.6 },
        { transform: 'scale(1) rotate(0deg)' },
      ],
      { duration: 420, easing: 'cubic-bezier(.34,1.56,.64,1)' }
    );
  }

  private triggerDenied(kind: DeniedKind): void {
    let target: HTMLElement | null = null;
    let shakeEl: HTMLElement | null = null;
    if (kind === 'q' || kind === 'e') {
      const refs = kind === 'q' ? this.abilityQ : this.abilityE;
      target = refs.root;
      shakeEl = refs.box;
    } else if (kind === 'dodge') {
      target = this.dodgeBlock;
      shakeEl = this.dodgeBlock;
    } else {
      const refs = this.heroSlots.find((slot) => slot.heroId === this.activeHeroId) ?? null;
      if (refs) {
        target = refs.root;
        shakeEl = refs.medBody;
      }
    }
    if (!target || !shakeEl) return;
    window.clearTimeout(this.deniedTimers[kind]);
    target.classList.add('is-denied');
    this.deniedTimers[kind] = window.setTimeout(() => {
      target?.classList.remove('is-denied');
      this.deniedTimers[kind] = undefined;
    }, 380);
    if (this.reduced) return;
    this.deniedAnims[kind]?.cancel();
    const anim = shakeEl.animate(
      [
        { transform: 'translateX(0)' },
        { transform: 'translateX(-6px)', offset: 0.15 },
        { transform: 'translateX(6px)', offset: 0.32 },
        { transform: 'translateX(-4px)', offset: 0.52 },
        { transform: 'translateX(4px)', offset: 0.7 },
        { transform: 'translateX(-2px)', offset: 0.86 },
        { transform: 'translateX(0)' },
      ],
      { duration: 320, easing: 'ease-out' }
    );
    this.deniedAnims[kind] = anim;
    anim.onfinish = () => {
      if (this.deniedAnims[kind] === anim) this.deniedAnims[kind] = null;
    };
  }

  private updateSwapDenied(count: number): void {
    if (this.lastSwapDenied === null) {
      this.lastSwapDenied = count;
    } else if (count > this.lastSwapDenied) {
      this.lastSwapDenied = count;
      this.triggerDenied('swap');
    } else if (count < this.lastSwapDenied) {
      this.lastSwapDenied = count;
    }
  }

  private updateDodge(state: HudState): void {
    const dodge = Number.isFinite(state.dodge) ? state.dodge : 0;
    const dodgeSeconds = Number.isFinite(state.dodgeSeconds) ? Math.max(0, state.dodgeSeconds) : 0;
    const fills = dodgePipFills(dodge, dodgeSeconds);
    for (let i = 0; i < this.dodgeFills.length; i++) {
      const rounded = Math.round(fills[i] * 100) / 100;
      const prev = this.lastDodgeFills[i];
      if (rounded !== prev) {
        this.lastDodgeFills[i] = rounded;
        this.dodgeFills[i].style.transform = `scaleX(${rounded.toFixed(2)})`;
        const full = rounded >= 0.999;
        this.dodgeEls[i].classList.toggle('is-full', full);
        this.dodgeEls[i].classList.toggle('is-partial', !full && rounded > 0.001);
        if (full && prev !== null && prev < 0.999 && !this.reduced) {
          this.dodgeEls[i].animate(
            [
              { transform: 'scale(1) rotate(0deg)' },
              { transform: 'scale(1.35) rotate(-8deg)', offset: 0.4 },
              { transform: 'scale(1) rotate(0deg)' },
            ],
            { duration: 380, easing: 'cubic-bezier(.34,1.56,.64,1)' }
          );
        }
      }
    }
    const timerText = dodgeSeconds > 0.001 ? `${formatCooldown(dodgeSeconds)}s` : '';
    if (timerText !== this.lastDodgeSecText) {
      this.lastDodgeSecText = timerText;
      this.dodgeTimerEl.textContent = timerText;
      this.dodgeBlock.classList.toggle('has-timer', timerText.length > 0);
    }
    const empty = dodge <= 0.001;
    if (empty !== this.lastDodgeEmpty) {
      this.lastDodgeEmpty = empty;
      this.dodgeBlock.classList.toggle('is-empty', empty);
    }
    const charges = Math.floor(clamp(dodge, 0, 2) + 1e-4);
    const label = `Dodge: ${charges} of 2 charges ready${dodgeSeconds > 0.001 ? `, next in ${formatCooldown(dodgeSeconds)} seconds` : ''}`;
    if (label !== this.lastDodgeAria) {
      this.lastDodgeAria = label;
      this.dodgeBlock.setAttribute('aria-label', label);
    }
    const deniedDodge = state.denied?.dodge ?? 0;
    if (this.lastDodgeDenied === null) {
      this.lastDodgeDenied = deniedDodge;
    } else if (deniedDodge > this.lastDodgeDenied) {
      this.lastDodgeDenied = deniedDodge;
      this.triggerDenied('dodge');
    } else if (deniedDodge < this.lastDodgeDenied) {
      this.lastDodgeDenied = deniedDodge;
    }
  }

  private updateTop(state: HudState): void {
    const boss = state.boss;
    if (boss) {
      this.bossEl.hidden = false;
      this.objectiveEl.hidden = true;
      const name = boss.name || 'Guardian';
      if (name !== this.lastBossName) {
        this.bossNameEl.textContent = name;
        this.bossEl.setAttribute('aria-label', `${name} boss`);
        this.lastBossName = name;
      }
      const portrait = boss.portrait || './ui/meadowGuardian.webp';
      if (portrait !== this.lastBossPortrait) {
        this.lastBossPortrait = portrait;
        this.bossBadgeImg.src = portrait;
      }
      this.updateBossPlates(boss.plates);
      this.updateBossCrown((boss as HudBossExt).crown);
      this.updateBossMoon((boss as HudBossExt).moon);
      const thirst = (boss as HudBossExt).thirst;
      this.updateBossThirst(
        typeof thirst === 'number' && Number.isFinite(thirst) ? Math.max(0, Math.min(1, thirst)) : null
      );
      const pct = boss.maxHp > 0 ? clamp(boss.hp / boss.maxHp, 0, 1) : 0;
      const pctRounded = Math.round(pct * 10000) / 100;
      if (pctRounded !== this.lastBossPct) {
        const str = `${pctRounded}%`;
        this.bossFill.style.width = str;
        this.bossTrack.setAttribute('aria-valuenow', String(Math.round(pct * 100)));
        if (this.lastBossPct < 0) {
          this.bossTrail.style.transition = 'none';
          this.bossTrail.style.width = str;
          this.bossFill.style.transition = 'none';
          void this.bossTrack.offsetWidth;
          this.bossTrail.style.transition = '';
          this.bossFill.style.transition = '';
        } else {
          this.bossTrail.style.width = str;
        }
        this.lastBossPct = pctRounded;
      }
      const phase = Math.max(1, Math.round(boss.phase || 1));
      if (phase !== this.lastBossPhase) {
        this.bossPhaseEl.textContent = `Phase ${phase} / 3`;
        this.bossEl.dataset.phase = String(phase);
        this.lastBossPhase = phase;
      }
      const hpText = `${Math.max(0, Math.ceil(boss.hp))} / ${Math.ceil(boss.maxHp)}`;
      if (hpText !== this.lastBossHpText) {
        this.bossHpEl.textContent = hpText;
        this.lastBossHpText = hpText;
      }
      return;
    }

    if (!this.bossEl.hidden) this.bossEl.hidden = true;
    this.updateBossPlates(undefined);
    this.updateBossCrown(undefined);
    this.updateBossThirst(null);
    const arena = state.arena;
    const objective = state.objective || '';
    const hasContent = !!arena || objective.length > 0;
    this.objectiveEl.hidden = !hasContent;
    const key = `${arena ? `${arena.index}|${arena.total}|${arena.label}|${arena.enemiesLeft}` : ''}||${objective}`;
    if (key === this.lastObjectiveKey) return;
    this.lastObjectiveKey = key;
    if (arena) {
      this.objectiveArenaEl.textContent = `Arena ${arena.index + 1} / ${arena.total}`;
      this.objectiveArenaEl.hidden = false;
      this.objectiveLabelEl.textContent = arena.label;
      this.objectiveLabelEl.hidden = !arena.label;
      this.objectiveEnemiesEl.textContent = arena.enemiesLeft > 0 ? `${arena.enemiesLeft} left` : '';
      this.objectiveEnemiesEl.hidden = arena.enemiesLeft <= 0;
    } else {
      this.objectiveArenaEl.hidden = true;
      this.objectiveLabelEl.hidden = true;
      this.objectiveEnemiesEl.hidden = true;
    }
    this.objectiveTextEl.textContent = objective;
    this.objectiveSubEl.hidden = !objective;
  }

  private updateCrystals(state: HudState): void {
    const crystals = state.crystals;
    const total =
      crystals && Number.isFinite(crystals.total) ? Math.max(0, Math.min(8, Math.floor(crystals.total))) : 0;
    const lit =
      crystals && total > 0 && Number.isFinite(crystals.lit)
        ? Math.max(0, Math.min(total, Math.floor(crystals.lit)))
        : 0;
    const charge = crystals && Number.isFinite(crystals.charge) ? Math.max(0, Math.min(1, crystals.charge)) : 1;
    const rang = crystals?.rang ?? 0;
    const key = total > 0 ? `${lit}/${total}/${Math.floor(charge * 100)}/${rang}` : '';
    if (key === this.lastCrystalKey) return;
    const wasCharging = this.crystalsCharging;
    const prevRang = this.lastRang;
    this.lastCrystalKey = key;
    this.crystalsCharging = total > 0 && charge < 1;
    this.lastRang = rang;
    for (const el of [this.objectiveCrystals, this.bossCrystals]) {
      if (total <= 0) {
        el.hidden = true;
        el.innerHTML = '';
        el.classList.remove('is-full', 'is-charging');
        continue;
      }
      el.hidden = false;
      if (el.children.length !== total) {
        el.innerHTML = Array.from({ length: total }, () => CRYSTAL_PIP_MARKUP).join('');
      }
      for (let i = 0; i < total; i++) el.children[i].classList.toggle('is-lit', i < lit);
      el.classList.toggle('is-full', lit === total && charge >= 1);
      el.classList.toggle('is-charging', charge < 1);
      el.style.setProperty('--charge', charge.toFixed(2));
      el.dataset.lit = String(lit);
      el.dataset.total = String(total);
    }
    if (total > 0 && (rang > prevRang || (wasCharging && charge >= 1))) this.celebrateCrystals();
  }

  private celebrateCrystals(): void {
    if (this.reduced) return;
    const pips = [...Array.from(this.objectiveCrystals.children), ...Array.from(this.bossCrystals.children)];
    for (const pip of pips) {
      (pip as HTMLElement).animate(
        [
          { transform: 'scale(1)', filter: 'brightness(1)' },
          { transform: 'scale(1.45)', filter: 'brightness(1.9)', offset: 0.4 },
          { transform: 'scale(1)', filter: 'brightness(1)' },
        ],
        { duration: 720, easing: 'ease-out' }
      );
    }
  }

  private updateCombo(combo: number): void {
    const c = Math.max(0, Math.floor(Number.isFinite(combo) ? combo : 0));
    if (this.lastCombo === c) return;
    const prev = this.lastCombo;
    this.lastCombo = c;
    const visible = c > 0;
    this.comboEl.classList.toggle('is-hidden', !visible);
    if (!visible) return;
    this.comboNum.textContent = String(c);
    const scale = 1 + Math.min(c, 60) * 0.0075;
    const tier = c >= 25 ? 3 : c >= 10 ? 2 : 1;
    this.comboInner.style.setProperty('--combo-scale', scale.toFixed(2));
    this.comboEl.dataset.tier = String(tier);
    this.comboWord.textContent = tier >= 3 ? 'Blazing combo' : tier === 2 ? 'Great combo' : 'Combo';
    if (prev !== null && c > prev && !this.reduced) {
      this.comboInner.animate(
        [
          { transform: `scale(${(scale * 1.3).toFixed(2)}) rotate(-4deg)` },
          { transform: `scale(${(scale * 0.94).toFixed(2)}) rotate(2deg)`, offset: 0.55 },
          { transform: `scale(${scale.toFixed(2)}) rotate(0deg)` },
        ],
        { duration: 360, easing: 'cubic-bezier(.34,1.56,.64,1)' }
      );
      if (c >= 4) {
        this.comboEl.animate(
          [
            { transform: 'translateX(0) rotate(0deg)' },
            { transform: 'translateX(-6px) rotate(-1.2deg)', offset: 0.2 },
            { transform: 'translateX(5px) rotate(1deg)', offset: 0.45 },
            { transform: 'translateX(-4px) rotate(-.6deg)', offset: 0.7 },
            { transform: 'translateX(0) rotate(0deg)' },
          ],
          { duration: 300, easing: 'ease-out' }
        );
      }
    }
  }

  private setPulseClass(el: HTMLElement, cls: string, ref: { pulseTimer: number }): void {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    window.clearTimeout(ref.pulseTimer);
    ref.pulseTimer = window.setTimeout(() => el.classList.remove(cls), 520);
  }

  private updateAllies(
    allies: NonNullable<HudState['allies']>,
    kindred: boolean,
    fallbackAssist: HudState['assist']
  ): void {
    const list =
      allies.length > 0
        ? allies
        : fallbackAssist
          ? [{ id: 0, wild: fallbackAssist.id, name: fallbackAssist.name, level: 1, attackSeq: 0, isNew: false }]
          : [];
    const showEmpty = kindred && list.length === 1;
    const key = `${list.map((a) => `${a.id}:${a.wild}:${a.name}:${a.level}:${a.isNew ? 'n' : ''}`).join('|')}|${showEmpty ? '+' : ''}`;
    if (key !== this.lastAllyKey) {
      this.lastAllyKey = key;
      for (const ref of this.allyRefs.values()) window.clearTimeout(ref.pulseTimer);
      this.allyRefs.clear();
      this.allyOrder = [];
      this.alliesEl.innerHTML = '';
      for (const ally of list) {
        const root = document.createElement('div');
        root.className = 'hud-assist';
        root.dataset.testid = `hud-ally-${ally.id}`;
        root.dataset.wild = ally.wild;
        root.classList.toggle('is-new', !!ally.isNew);
        root.innerHTML = `<span class="assist-tag">${ally.isNew ? 'New' : 'Ally'}</span>
          <div class="assist-med">
            <img alt="" draggable="false">
            <span class="assist-star">${icon(ally.isNew ? 'home' : 'star')}</span>
          </div>
          <span class="assist-name"></span>`;
        const img = root.querySelector('img') as HTMLImageElement;
        const nameEl = root.querySelector('.assist-name') as HTMLElement;
        const med = root.querySelector('.assist-med') as HTMLElement;
        const wild = WILDS[ally.wild];
        if (wild) {
          img.src = wild.portrait;
          img.alt = '';
          med.style.setProperty('--el', wild.color);
        }
        const label = `${ally.name} · Lv ${ally.level}`;
        nameEl.textContent = label;
        root.setAttribute(
          'aria-label',
          ally.isNew ? `New friend, comes home if you complete the stage: ${label}` : `Ally: ${label}`
        );
        this.alliesEl.appendChild(root);
        this.allyOrder.push(ally.id);
        this.allyRefs.set(ally.id, {
          root,
          img,
          name: nameEl,
          med,
          lastAttackSeq: ally.attackSeq,
          pulseTimer: 0,
        });
      }
      if (showEmpty) {
        const empty = document.createElement('div');
        empty.className = 'hud-assist is-empty';
        empty.dataset.testid = 'hud-ally-empty';
        empty.setAttribute('aria-label', 'Kindred: second ally slot open');
        empty.innerHTML = `<span class="assist-tag">Kindred</span>
          <div class="assist-med"><span class="assist-empty-plus">+1</span></div>
          <span class="assist-name">Open slot</span>`;
        this.alliesEl.appendChild(empty);
      }
      this.alliesEl.hidden = list.length === 0 && !showEmpty;
    }
    for (const ally of list) {
      const ref = this.allyRefs.get(ally.id);
      if (!ref) continue;
      if (ally.attackSeq !== ref.lastAttackSeq) {
        ref.lastAttackSeq = ally.attackSeq;
        this.setPulseClass(ref.root, 'is-attacking', ref);
      }
    }
  }

  /** Pulses the newest ally when the UI is driven through the legacy single-ally callback. */
  pulseAssist(allyId?: number): void {
    const id = allyId ?? this.allyOrder[this.allyOrder.length - 1];
    if (id === undefined) return;
    const ref = this.allyRefs.get(id);
    if (!ref) return;
    this.setPulseClass(ref.root, 'is-attacking', ref);
  }

  private positionBoonTooltip(anchor: HTMLElement): void {
    this.boonTooltip.hidden = false;
    const rect = anchor.getBoundingClientRect();
    const tip = this.boonTooltip.getBoundingClientRect();
    let x = rect.left + rect.width / 2 - tip.width / 2;
    let y = rect.top - tip.height - 8;
    if (y < 8) y = rect.bottom + 8;
    x = Math.max(8, Math.min(window.innerWidth - tip.width - 8, x));
    y = Math.max(8, Math.min(window.innerHeight - tip.height - 8, y));
    this.boonTooltip.style.left = `${Math.round(x)}px`;
    this.boonTooltip.style.top = `${Math.round(y)}px`;
  }

  private showBoonTooltip(boon: HudBoon, anchor: HTMLElement, pinned: boolean): void {
    window.clearTimeout(this.boonTipTimer);
    const info = elementInfo(boon.element);
    this.boonTipId = boon.id;
    this.boonTipIco.innerHTML = icon(boonIconName(boon.id));
    this.boonTipIco.style.setProperty('--el', info.color);
    this.boonTipIco.style.setProperty('--el-hi', info.light);
    this.boonTipName.textContent = boon.name;
    this.boonTipMeta.textContent = `${RARITY_LABEL[boon.rarity] ?? 'Common'} · ${info.label}`;
    this.boonTipDesc.textContent = boon.description;
    this.boonTooltip.style.setProperty('--el', info.color);
    this.boonTooltip.style.setProperty('--el-hi', info.light);
    this.positionBoonTooltip(anchor);
    if (pinned) {
      this.boonTipTimer = window.setTimeout(() => this.hideBoonTooltip(), 4200);
    }
  }

  private hideBoonTooltip(): void {
    window.clearTimeout(this.boonTipTimer);
    this.boonTipTimer = 0;
    this.boonTipId = null;
    if (!this.boonTooltip.hidden) this.boonTooltip.hidden = true;
  }

  private updateBoons(boons: HudBoon[]): void {
    const key = boons.map((b) => b.id).join('|');
    this.boonSnapshot.clear();
    for (const b of boons) this.boonSnapshot.set(b.id, b);
    if (key !== this.lastBoonKey) {
      this.lastBoonKey = key;
      for (const ref of this.boonRefs.values()) window.clearTimeout(ref.pulseTimer);
      this.boonRefs.clear();
      this.boonOrder = [];
      this.boonsEl.innerHTML = '';
      if (this.boonTipId && !boons.some((b) => b.id === this.boonTipId)) this.hideBoonTooltip();
      for (const boon of boons) {
        const info = elementInfo(boon.element);
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'hud-boon';
        button.dataset.boonId = boon.id;
        button.dataset.testid = `hud-boon-${boon.id}`;
        button.setAttribute('aria-label', `${boon.name}: ${boon.description}`);
        button.style.setProperty('--el', info.color);
        button.style.setProperty('--el-hi', info.light);
        button.innerHTML = `<span class="hud-boon-ico">${icon(boonIconName(boon.id))}</span>`;
        const getBoon = (): HudBoon | undefined => this.boonSnapshot.get(boon.id);
        button.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const b = getBoon();
          if (b) {
            const same = this.boonTipId === b.id && !this.boonTooltip.hidden;
            this.showBoonTooltip(b, button, true);
            if (same) this.boonTipTimer = window.setTimeout(() => this.hideBoonTooltip(), 4200);
          }
        });
        button.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const b = getBoon();
          if (b && this.boonTipId !== b.id) this.showBoonTooltip(b, button, true);
        });
        button.addEventListener('pointerenter', (e) => {
          if (e.pointerType !== 'mouse') return;
          const b = getBoon();
          if (b) this.showBoonTooltip(b, button, false);
        });
        button.addEventListener('pointerleave', (e) => {
          if (e.pointerType !== 'mouse') return;
          if (this.boonTipTimer === 0) this.hideBoonTooltip();
        });
        this.boonsEl.appendChild(button);
        this.boonOrder.push(boon.id);
        this.boonRefs.set(boon.id, { button, lastProcs: boon.procs, pulseTimer: 0 });
      }
      this.lastBoonKey = key;
      this.boonsEl.hidden = boons.length === 0;
    }
    for (const boon of boons) {
      const ref = this.boonRefs.get(boon.id);
      if (!ref) continue;
      if (boon.procs > ref.lastProcs) this.setPulseClass(ref.button, 'is-proccing', ref);
      ref.lastProcs = boon.procs;
    }
  }

  private updateEnemies(enemies: HudState['enemies']): void {
    const count = enemies.length;
    while (this.enemyMarkers.length < count) {
      const m = document.createElement('div');
      m.className = 'enemy-marker';
      m.innerHTML = `<span class="enemy-target" aria-hidden="true"><svg viewBox="0 0 80 44" preserveAspectRatio="xMidYMid meet">
          <path d="M15 8H6V24H15M65 8H74V24H65" fill="none" stroke="#1E1B4B" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M15 8H6V24H15M65 8H74V24H65" fill="none" stroke="#FFF8F0" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M34 27L40 38L46 27Z" fill="#1E1B4B" stroke="#1E1B4B" stroke-width="3" stroke-linejoin="round"/>
          <path d="M36.2 28L40 34.4L43.8 28Z" fill="#FBBF24"/>
        </svg></span><div class="enemy-pip"><span class="enemy-pip-fill"></span><span class="enemy-waver-ring"></span><svg class="enemy-freeze-ring" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><rect x="2" y="2" width="96" height="26" rx="13" pathLength="100"/></svg></div><span class="enemy-frost" aria-hidden="true"><i class="enemy-frost-pip"></i><i class="enemy-frost-pip"></i><i class="enemy-frost-pip"></i></span><span class="enemy-mark"></span><span class="enemy-lost" aria-hidden="true">?</span><span class="enemy-away"></span>`;
      this.enemyLayer.appendChild(m);
      this.enemyMarkers.push({
        el: m,
        fill: m.querySelector('.enemy-pip-fill') as HTMLElement,
        mark: m.querySelector('.enemy-mark') as HTMLElement,
        frost: m.querySelector('.enemy-frost') as HTMLElement,
        frostPips: Array.from(m.querySelectorAll('.enemy-frost-pip')) as HTMLElement[],
        freezeRing: m.querySelector('.enemy-freeze-ring rect') as SVGGeometryElement,
        visible: true,
        lastX: NaN,
        lastY: NaN,
        lastHp: -1,
        lastMark: undefined,
        lastWaver: null,
        lastAway: false,
        lastLost: false,
        lastTargeted: null,
        lastFrost: null,
        lastFrostShown: null,
        lastFrozen: null,
      });
    }
    for (let i = 0; i < this.enemyMarkers.length; i++) {
      const ref = this.enemyMarkers[i];
      if (i >= count) {
        if (ref.visible) {
          ref.el.style.display = 'none';
          ref.visible = false;
        }
        continue;
      }
      const e = enemies[i];
      const away = e.hp < 0;
      if (away !== ref.lastAway) {
        ref.el.classList.toggle('is-away', away);
        ref.lastAway = away;
      }
      const lost = !!e.lost && !away;
      if (lost !== ref.lastLost) {
        ref.el.classList.toggle('is-lost', lost);
        ref.lastLost = lost;
      }
      const targeted = !!e.targeted && !away;
      if (targeted !== ref.lastTargeted) {
        ref.el.classList.toggle('is-targeted', targeted);
        ref.lastTargeted = targeted;
      }
      if (!ref.visible) {
        ref.el.style.display = '';
        ref.visible = true;
      }
      const x = Math.round(e.screenX * 10) / 10;
      const y = Math.round(e.screenY * 10) / 10;
      if (x !== ref.lastX || y !== ref.lastY) {
        ref.el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, calc(-100% - 16px))`;
        if (away) {
          const angle = Math.atan2(y - window.innerHeight / 2, x - window.innerWidth / 2);
          ref.el.style.setProperty('--away-angle', `${angle.toFixed(2)}rad`);
        }
        ref.lastX = x;
        ref.lastY = y;
      }
      const hp = Math.round(clamp(e.hp, 0, 1) * 1000) / 1000;
      if (hp !== ref.lastHp) {
        ref.fill.style.transform = `scaleX(${hp.toFixed(3)})`;
        ref.lastHp = hp;
      }
      if (e.mark !== ref.lastMark) {
        ref.mark.innerHTML = e.mark ? gemMarkup(e.mark) : '';
        ref.mark.classList.toggle('is-on', !!e.mark);
        ref.lastMark = e.mark;
      }
      if (e.wavering !== ref.lastWaver) {
        ref.el.classList.toggle('is-wavering', e.wavering);
        ref.lastWaver = e.wavering;
      }
      const frostRaw = (e as HudEnemyExt).frost;
      const hasFrost = typeof frostRaw === 'number' && Number.isFinite(frostRaw);
      if (hasFrost !== ref.lastFrostShown) {
        ref.frost.classList.toggle('is-on', hasFrost);
        ref.lastFrostShown = hasFrost;
        ref.lastFrost = null;
      }
      if (hasFrost) {
        const n = Math.max(0, Math.min(FROST_PIP_COUNT, Math.floor(frostRaw)));
        if (n !== ref.lastFrost) {
          for (let k = 0; k < ref.frostPips.length; k++) ref.frostPips[k].classList.toggle('is-lit', k < n);
          ref.frost.dataset.marks = String(n);
          ref.frost.setAttribute('aria-label', n > 0 ? `Frost: ${FROST_NAMES[n]}` : 'Frost: none');
          ref.lastFrost = n;
        }
      }
      const frozenRaw = (e as HudEnemyExt).frozen;
      const frozen =
        typeof frozenRaw === 'number' && Number.isFinite(frozenRaw) ? Math.max(0, Math.min(1, frozenRaw)) : null;
      if (frozen !== ref.lastFrozen) {
        ref.el.classList.toggle('is-frozen', frozen !== null);
        if (frozen !== null) ref.freezeRing.style.strokeDashoffset = (100 - frozen * 100).toFixed(1);
        ref.lastFrozen = frozen;
      }
    }
  }

  private buildPlatePip(): HTMLElement {
    const pip = document.createElement('span');
    pip.className = 'plate-pip';
    pip.innerHTML = `<svg viewBox="0 0 18 26" aria-hidden="true">
      <path class="plate-glow" d="M9 1.6l6.4 5.4-1.9 12.8L9 24.4l-4.5-4.6-1.9-12.8z"/>
      <path class="plate-body" d="M9 1.4l6.3 5.3-1.9 12.7L9 24.1l-4.4-4.7L2.7 6.7z" stroke-linejoin="round"/>
      <path class="plate-facet" d="M9 1.4v22.7M2.7 6.7L9 10l6.3-3.3" fill="none" stroke-linejoin="round"/>
      <path class="plate-crack" d="M9 4.5L7.2 9l2.6 2.5-1.9 4.3 2.1 2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
    return pip;
  }

  private updateBossThirst(thirst: number | null): void {
    if (thirst === null) {
      if (!this.bossThirstEl.hidden) this.bossThirstEl.hidden = true;
      this.lastBossThirstShown = false;
      this.lastBossThirst = -1;
      return;
    }
    if (!this.lastBossThirstShown) {
      this.bossThirstEl.hidden = false;
      this.lastBossThirstShown = true;
    }
    const rounded = Math.round(thirst * 200) / 2;
    if (rounded === this.lastBossThirst) return;
    this.lastBossThirst = rounded;
    this.bossThirstFill.style.width = `${rounded}%`;
    this.bossThirstEl.setAttribute('aria-valuenow', String(Math.round(rounded)));
    this.bossThirstEl.classList.toggle('is-hot', rounded >= 80);
  }

  private updateBossPlates(plates: { left: number; total: number } | undefined): void {
    if (!plates) {
      if (!this.bossPlatesEl.hidden) this.bossPlatesEl.hidden = true;
      this.bossTrack.setAttribute('aria-label', 'Boss health');
      if (this.lastPlateTotal !== -1) {
        for (const t of this.plateTimers) window.clearTimeout(t);
        this.plateTimers = [];
        this.plateEls = [];
        this.bossPlatesEl.innerHTML = '';
        this.lastPlateTotal = -1;
        this.lastPlateLeft = -1;
      }
      return;
    }
    const total = Math.max(1, Math.round(plates.total));
    const left = Math.max(0, Math.min(total, Math.round(plates.left)));
    if (total !== this.lastPlateTotal) {
      for (const t of this.plateTimers) window.clearTimeout(t);
      this.plateTimers = [];
      this.bossPlatesEl.innerHTML = '';
      this.plateEls = [];
      for (let i = 0; i < total; i++) {
        const pip = this.buildPlatePip();
        this.bossPlatesEl.appendChild(pip);
        this.plateEls.push(pip);
      }
      this.lastPlateTotal = total;
      this.lastPlateLeft = -1;
    }
    this.bossPlatesEl.hidden = false;
    const prevLeft = this.lastPlateLeft;
    for (let i = 0; i < this.plateEls.length; i++) {
      const pip = this.plateEls[i];
      const broken = i >= left;
      pip.classList.toggle('is-broken', broken);
      pip.dataset.state = broken ? 'broken' : 'whole';
    }
    if (prevLeft >= 0 && left < prevLeft) {
      for (let i = left; i < Math.min(prevLeft, this.plateEls.length); i++) {
        const pip = this.plateEls[i];
        pip.classList.remove('is-cracking', 'is-refilled');
        void pip.offsetWidth;
        pip.classList.add('is-cracking');
        if (!this.reduced) {
          pip.animate(
            [
              { transform: 'translate(0,0) rotate(0deg) scale(1)' },
              { transform: 'translate(-2px,1px) rotate(-11deg) scale(1.16)', offset: 0.22 },
              { transform: 'translate(2px,0) rotate(8deg) scale(0.94)', offset: 0.48 },
              { transform: 'translate(0,0) rotate(0deg) scale(1)' },
            ],
            { duration: 380, easing: 'ease-out' }
          );
        }
        const timer = window.setTimeout(() => pip.classList.remove('is-cracking'), 460);
        this.plateTimers.push(timer);
      }
    } else if (prevLeft >= 0 && left > prevLeft) {
      for (let i = prevLeft; i < Math.min(left, this.plateEls.length); i++) {
        const pip = this.plateEls[i];
        pip.classList.remove('is-refilled', 'is-cracking');
        void pip.offsetWidth;
        pip.classList.add('is-refilled');
        if (!this.reduced) {
          pip.animate(
            [
              { transform: 'scale(0.7)', opacity: 0.4 },
              { transform: 'scale(1.22)', opacity: 1, offset: 0.55 },
              { transform: 'scale(1)', opacity: 1 },
            ],
            { duration: 340, easing: 'cubic-bezier(.34,1.56,.64,1)' }
          );
        }
        const timer = window.setTimeout(() => pip.classList.remove('is-refilled'), 420);
        this.plateTimers.push(timer);
      }
    }
    this.lastPlateLeft = left;
    const plateLabel = `${left} of ${total} crystal plates`;
    const bossName = this.bossNameEl.textContent || 'Boss';
    this.bossTrack.setAttribute('aria-label', `${bossName} health, ${plateLabel}`);
    this.bossPlatesEl.setAttribute('aria-label', `Armour: ${plateLabel}`);
  }

  private buildCrownPip(): HTMLElement {
    const pip = document.createElement('span');
    pip.className = 'crown-pip';
    pip.innerHTML = `<svg viewBox="0 0 16 24" aria-hidden="true">
      <path class="crown-glow" d="M8 1.2 12.7 6.4 11 20.5H5L3.3 6.4z"/>
      <path class="crown-point" d="M8 1.2 12.6 6.4 10.9 20.4H5.1L3.4 6.4z" stroke-linejoin="round"/>
      <path class="crown-ridge" d="M8 1.7v18.5M3.9 7.1l4.1 2.5 4.1-2.5" fill="none" stroke-linejoin="round"/>
      <path class="crown-crack" d="M8 4.4 6.6 8.2l2.2 2.3-1.5 3.8 1.8 2.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
    return pip;
  }

  /** The Queen's crown: three crown-point pips that crack on a hit and grow back whole. */
  private updateBossCrown(crown: { left: number; total: number } | undefined): void {
    if (!crown) {
      if (!this.bossCrownEl.hidden) this.bossCrownEl.hidden = true;
      if (this.lastCrownTotal !== -1) {
        for (const t of this.crownTimers) window.clearTimeout(t);
        this.crownTimers = [];
        this.crownEls = [];
        this.bossCrownPipsEl.innerHTML = '';
        this.lastCrownTotal = -1;
        this.lastCrownLeft = -1;
      }
      return;
    }
    const total = Math.max(1, Math.round(crown.total));
    const left = Math.max(0, Math.min(total, Math.round(crown.left)));
    if (total !== this.lastCrownTotal) {
      for (const t of this.crownTimers) window.clearTimeout(t);
      this.crownTimers = [];
      this.bossCrownPipsEl.innerHTML = '';
      this.crownEls = [];
      for (let i = 0; i < total; i++) {
        const pip = this.buildCrownPip();
        this.bossCrownPipsEl.appendChild(pip);
        this.crownEls.push(pip);
      }
      this.lastCrownTotal = total;
      this.lastCrownLeft = -1;
    }
    this.bossCrownEl.hidden = false;
    const prevLeft = this.lastCrownLeft;
    for (let i = 0; i < this.crownEls.length; i++) {
      const pip = this.crownEls[i];
      const broken = i >= left;
      pip.classList.toggle('is-broken', broken);
      pip.dataset.state = broken ? 'broken' : 'whole';
    }
    if (prevLeft >= 0 && left < prevLeft) {
      for (let i = left; i < Math.min(prevLeft, this.crownEls.length); i++) {
        const pip = this.crownEls[i];
        pip.classList.remove('is-cracking', 'is-refilled');
        void pip.offsetWidth;
        pip.classList.add('is-cracking');
        if (!this.reduced) {
          pip.animate(
            [
              { transform: 'translate(0,0) rotate(0deg) scale(1)' },
              { transform: 'translate(-2px,1px) rotate(-12deg) scale(1.2)', offset: 0.22 },
              { transform: 'translate(2px,0) rotate(9deg) scale(0.94)', offset: 0.5 },
              { transform: 'translate(0,0) rotate(0deg) scale(1)' },
            ],
            { duration: 400, easing: 'ease-out' }
          );
        }
        const timer = window.setTimeout(() => pip.classList.remove('is-cracking'), 480);
        this.crownTimers.push(timer);
      }
    } else if (prevLeft >= 0 && left > prevLeft) {
      for (let i = prevLeft; i < Math.min(left, this.crownEls.length); i++) {
        const pip = this.crownEls[i];
        pip.classList.remove('is-refilled', 'is-cracking');
        void pip.offsetWidth;
        pip.classList.add('is-refilled');
        if (!this.reduced) {
          pip.animate(
            [
              { transform: 'scale(0.65)', opacity: 0.4 },
              { transform: 'scale(1.22)', opacity: 1, offset: 0.55 },
              { transform: 'scale(1)', opacity: 1 },
            ],
            { duration: 360, easing: 'cubic-bezier(.34,1.56,.64,1)' }
          );
        }
        const timer = window.setTimeout(() => pip.classList.remove('is-refilled'), 440);
        this.crownTimers.push(timer);
      }
    }
    this.lastCrownLeft = left;
    const label = `Crown: ${left} of ${total} points whole`;
    const bossName = this.bossNameEl.textContent || 'Boss';
    this.bossTrack.setAttribute('aria-label', `${bossName} health, ${label}`);
    this.bossCrownEl.setAttribute('aria-label', label);
  }

  private syncTouchTameButton(): void {
    const active = this.lastTameActive || this.curio.active;
    this.touchTameBtn.hidden = !(this.touchMode && active);
    const kind: 'tame' | 'curio' | null = active
      ? this.curio.active && !this.lastTameActive
        ? 'curio'
        : 'tame'
      : null;
    if (kind === this.touchTameKind) return;
    this.touchTameKind = kind;
    if (kind === 'curio') {
      this.touchTameBtn.innerHTML = `${icon('sparkle')}<span>Hold</span>`;
      this.touchTameBtn.setAttribute('aria-label', 'Hold');
      this.touchTameBtn.classList.add('is-curio');
    } else {
      this.touchTameBtn.innerHTML = `${icon('heart')}<span>Hold to tame</span>`;
      this.touchTameBtn.setAttribute('aria-label', 'Hold to tame');
      this.touchTameBtn.classList.remove('is-curio');
    }
  }

  private updateTame(tame: HudState['tamePrompt']): void {
    const labelSpan = this.tame.el.querySelector('.tame-label span') as HTMLElement | null;
    if (labelSpan) {
      const text = this.touchMode ? keysFor('touch').texts.tamePrompt : 'Hold F to tame';
      if (labelSpan.textContent !== text) labelSpan.textContent = text;
    }
    if (!tame) {
      this.touchTameBtn.classList.remove('is-pressed');
      if (this.lastTameActive) {
        this.tame.el.hidden = true;
        this.lastTameActive = false;
      }
      this.syncTouchTameButton();
      return;
    }
    if (!this.lastTameActive) {
      this.tame.el.hidden = false;
      this.lastTameActive = true;
      this.lastTameX = NaN;
      this.lastTameY = NaN;
    }
    this.syncTouchTameButton();
    const replaces = tame.replaces ? `Replaces ${tame.replaces}` : '';
    if (this.tame.replaces.textContent !== replaces) {
      this.tame.replaces.textContent = replaces;
      this.tame.replaces.hidden = replaces === '';
    }
    const x = Math.round(tame.screenX);
    const y = Math.round(tame.screenY);
    if (x !== this.lastTameX || y !== this.lastTameY) {
      this.tame.el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, calc(-100% - 44px))`;
      this.lastTameX = x;
      this.lastTameY = y;
    }
    const p = Math.round(clamp(tame.progress, 0, 1) * 1000) / 1000;
    if (p !== this.lastTamePct) {
      this.tame.ring.style.strokeDashoffset = (TAME_C * (1 - p)).toFixed(2);
      this.tame.el.classList.toggle('is-holding', p > 0.01);
      this.tame.el.setAttribute('role', 'progressbar');
      this.tame.el.setAttribute('aria-label', `Tame ${tame.name}: ${Math.round(p * 100)} percent`);
      this.lastTamePct = p;
    }
    if (tame.name !== this.lastTameName) {
      this.tame.name.textContent = tame.name;
      this.lastTameName = tame.name;
    }
  }

  private curioMode(): KeyMode {
    return this.touchMode ? 'touch' : this.aimMode;
  }

  private refreshCurioText(): void {
    const c = this.curio;
    const sentence = curioPromptSentence(c.lastRawText, this.curioMode());
    if (c.text.textContent !== sentence) c.text.textContent = sentence;
    const label = `${c.lastRawName}: ${sentence}`;
    if (label !== c.lastAria) {
      c.lastAria = label;
      c.el.setAttribute('aria-label', label);
      c.el.setAttribute('role', 'progressbar');
      c.el.setAttribute('aria-valuemin', '0');
      c.el.setAttribute('aria-valuemax', '100');
    }
  }

  private updateCurio(curio: NonNullable<HudState['curioPrompt']> | null): void {
    const c = this.curio;
    if (!curio) {
      if (c.active) {
        c.el.hidden = true;
        c.active = false;
      }
      this.syncTouchTameButton();
      return;
    }
    if (!c.active) {
      c.el.hidden = false;
      c.active = true;
      c.lastX = NaN;
      c.lastY = NaN;
      c.lastPct = -1;
    }
    this.syncTouchTameButton();
    const x = Math.round(curio.screenX);
    const y = Math.round(curio.screenY);
    if (x !== c.lastX || y !== c.lastY) {
      c.el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, calc(-100% - 48px))`;
      c.lastX = x;
      c.lastY = y;
    }
    const p = Math.round(clamp(curio.progress, 0, 1) * 1000) / 1000;
    if (p !== c.lastPct) {
      c.ring.style.strokeDashoffset = (TAME_C * (1 - p)).toFixed(2);
      c.el.classList.toggle('is-holding', p > 0.01);
      c.el.setAttribute('aria-valuenow', String(Math.round(p * 100)));
      c.lastPct = p;
    }
    const rawName = curio.name ?? '';
    const rawText = curio.text ?? '';
    const changed = rawName !== c.lastRawName || rawText !== c.lastRawText;
    if (changed) {
      c.lastRawName = rawName;
      c.lastRawText = rawText;
      c.name.textContent = rawName;
      c.lastAria = '';
    }
    if (changed || c.lastAria === '') this.refreshCurioText();
    const valueText = `${Math.round(p * 100)} percent`;
    if (c.el.getAttribute('aria-valuetext') !== valueText) c.el.setAttribute('aria-valuetext', valueText);
  }
}
