import type { Element, PlayableId, StageId, WildId } from '../core/contracts.ts';
import { ABILITY_DEFS } from '../game/abilities.ts';
import { allyRole } from '../game/assist.ts';
// Registers the cave allies; the other stages register theirs themselves.
import '../game/caves/enemies.ts';
import { BOND, MAX_BOND_LEVEL } from '../game/bond.ts';
import { SAVE_KEY, STAGES_KEY } from '../game/save.ts';
import { RELEASED_STAGES, stageById, stageOrder } from '../game/stages/index.ts';
import type { StageDef } from '../game/stages/types.ts';
import type { AbilityId } from '../game/tuning.ts';
import { HERO_ORDER, HEROES, TUNING, dodgeRecharge } from '../game/tuning.ts';
import { RARITY_LABEL } from '../ui/boonMeta.ts';
import { ELEMENTS, PLAYABLES, STAGE_WILD_ORDERS, type AbilityInfo } from '../ui/data.ts';
import { gemMarkup, icon } from '../ui/icons.ts';
import { ABILITIES } from './abilities.ts';
import { attackDps, attackPage, attackReach } from './attack.ts';
import { chargedPages } from './charged.ts';
import { comboPages } from './combos.ts';
import { outlineHeight } from './heights.ts';
import { PLACE_NOTES, foesPerIslet, guardianPage } from './places.ts';
import { powerPages } from './powers.ts';
import { fact, percent, say } from './shapes.ts';
import type { AbilityPage, CodexData, ElementInk, FamiliarPage, PlacePage, WildPage } from './types.ts';
import { VOICES } from './voices.ts';
import { WILD_LIFE, allyPage } from './wilds.ts';

/** The site serves the game's files under this path. */
export const GAME_PATH = '/skybound/';

export const slugOf = (id: string): string => id.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

const served = (path: string): string => GAME_PATH + path.replace(/^\.\//, '');

function abilityPage(slot: 'K' | 'L', id: AbilityId, info: AbilityInfo): AbilityPage {
  const { facts, ...rest } = ABILITIES[id];
  return {
    id,
    slot,
    name: info.name,
    icon: icon(info.icon),
    description: info.desc,
    ...rest,
    facts: [...facts, fact('Cooldown', ABILITY_DEFS[id].cooldown, 's')],
  };
}

function wildPage(id: WildId, stages: readonly StageDef[], home: StageId): WildPage {
  const found = stages
    .map((stage) => ({
      stage: stage.id,
      islets: foesPerIslet(stage)
        .filter((islet) => islet.foes.some((f) => f.id === id))
        .map((islet) => islet.name),
    }))
    .filter((place) => place.islets.length > 0)
    .sort((a, b) => Number(b.stage === home) - Number(a.stage === home));
  return { found, ...WILD_LIFE[id] };
}

function familiarPage(id: PlayableId, home: StageId | null, stages: readonly StageDef[]): FamiliarPage {
  const def = HEROES[id];
  const info = PLAYABLES[id];
  return {
    id,
    slug: slugOf(id),
    name: def.name,
    element: def.element,
    role: info.role,
    intro: VOICES[id],
    home,
    portrait: served(info.portrait),
    height: outlineHeight(id),
    stats: {
      attack: attackDps(def),
      defense: def.defense,
      speed: def.speed,
      arcane: def.arcane,
      health: def.hp,
      reach: attackReach(def),
    },
    dodgeBack: dodgeRecharge(def.speed),
    attack: attackPage(def, info.attack),
    charged: chargedPages(def),
    abilities: [abilityPage('K', def.qId, info.q), abilityPage('L', def.eId, info.e)],
    ally: home ? allyPage(id as WildId, allyRole(id as WildId)) : null,
    wild: home ? wildPage(id as WildId, stages, home) : null,
  };
}

function placePage(def: StageDef): PlacePage {
  return {
    id: def.id,
    slug: slugOf(def.id),
    name: def.name,
    ...PLACE_NOTES[def.id],
    natives: STAGE_WILD_ORDERS[def.id],
    islets: foesPerIslet(def),
    enemyHealth: def.enemyHpMul,
    guardian: guardianPage(def, served(def.boss.portrait)),
  };
}

function elementInk(id: Element): ElementInk {
  const { label, color, dark, pale } = ELEMENTS[id];
  return { label, color, dark, pale, gem: gemMarkup(id) };
}

export function buildCodex(released: readonly StageId[] = RELEASED_STAGES): CodexData {
  const stages = stageOrder().filter((s) => released.includes(s.id));
  const roster: { id: PlayableId; home: StageId | null }[] = [
    ...HERO_ORDER.map((id) => ({ id, home: null })),
    ...stages.flatMap((s) => STAGE_WILD_ORDERS[s.id].map((id) => ({ id, home: s.id }))),
  ];
  const ids = roster.map((r) => r.id);
  const E = TUNING.enemies;
  return {
    familiars: roster.map((r) => familiarPage(r.id, r.home, stages)),
    combos: comboPages(),
    powers: powerPages(released, ids),
    places: stages.map((s) => placePage(stageById(s.id))),
    elements: {
      fire: elementInk('fire'),
      water: elementInk('water'),
      light: elementInk('light'),
      wind: elementInk('wind'),
      earth: elementInk('earth'),
    },
    rarities: RARITY_LABEL,
    bench: [
      fact('Health back', TUNING.benchedRegen, 'health', 'every second'),
      fact(
        'Swapping in',
        TUNING.swap.damage,
        'damage',
        `to enemies within ${say(TUNING.swap.radius)} m, with its element`
      ),
      fact('Swap again after', TUNING.swap.cooldown, 's'),
    ],
    taming: [
      fact('Wavers at', percent(E.tameThreshold), '%', 'of its health, once'),
      fact('For', E.waverDuration, 's'),
      fact('Stand within', E.tameRange, 'm'),
      fact('Hold F or the tame button for', E.tameTime, 's'),
    ],
    bond: {
      maxLevel: MAX_BOND_LEVEL,
      pointLevels: BOND.pointLevels,
      choiceLevel: BOND.choiceLevel,
      pointValue: BOND.pointValue,
      titles: BOND.titles,
      winXp: BOND.winXp,
      arenaXp: BOND.arenaXp,
      lossMaxXp: BOND.lossMaxXp,
    },
    markSeconds: TUNING.markDuration,
    eliteHealth: TUNING.visual.eliteHpMul,
    starters: HERO_ORDER,
    save: { meadowKey: SAVE_KEY, stagesKey: STAGES_KEY, meadowWilds: STAGE_WILD_ORDERS.meadow },
  };
}

export const codex: CodexData = buildCodex();
