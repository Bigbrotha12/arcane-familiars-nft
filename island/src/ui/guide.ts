import { STAGE_AFFINITY } from '../core/affinity.ts';
import type { PlayableId } from '../core/contracts.ts';
import { RELEASED_STAGES } from '../game/stages/index.ts';
import { PLAYABLES, STARTER_ORDER, attackText, elementInfo } from './data.ts';
import { emblemMarkup, gemMarkup, icon } from './icons.ts';
import { keysFor, type KeyMode } from './keys.ts';
import { LESSON_ORDER, REACTIONS, lessonContent, reactionFormula, reactionsForTeam } from './lessons.ts';
import { stageDisplayName } from './stage-meta.ts';

function caps(labels: string[]): string {
  return labels.map((l) => `<kbd class="keycap${l.length > 2 ? ' wide' : ''}">${l}</kbd>`).join('');
}

export function guideBackButtonMarkup(): string {
  return `<button type="button" class="btn btn-soft guide-back" data-testid="guide-back" aria-label="Back to pause menu">
    <span class="btn-ico guide-back-ico">${icon('arrowRight')}</span><span>Back</span>
  </button>`;
}

const AFFINITY_LINE = RELEASED_STAGES.flatMap((id) => {
  const rule = STAGE_AFFINITY[id];
  return rule
    ? [`${stageDisplayName(id)}: ${elementInfo(rule.strong).label} ▲, ${elementInfo(rule.soft).label} ▼.`]
    : [];
}).join(' ');

function reactionRowMarkup(r: (typeof REACTIONS)[number], teamHas: boolean): string {
  const f = reactionFormula(r);
  const side = (index: number) => {
    const el = f.elements[index];
    const label = f.labels[index];
    const gem = el ? `<span class="react-gem" aria-hidden="true">${gemMarkup(el)}</span>` : '';
    return `${gem}<span class="react-el">${label}</span>`;
  };
  return `<div class="guide-reaction-row${teamHas ? ' is-team' : ''}" data-reaction="${r.id}">
    <div class="guide-reaction-formula" aria-label="${r.rule} equals ${r.name}">
      ${side(0)}<span class="react-op" aria-hidden="true">+</span>${side(1)}<span class="react-eq" aria-hidden="true">=</span><span class="react-name">${r.name}</span>
      ${teamHas ? `<span class="react-team-mark">${icon('check')} Your team</span>` : ''}
    </div>
    <span class="guide-reaction-desc">${r.desc}</span>
  </div>`;
}

export function guideMarkup(mode: KeyMode, team: PlayableId[] = STARTER_ORDER): string {
  const keys = keysFor(mode);
  const validIds = Array.from(new Set((team.length > 0 ? team : STARTER_ORDER).filter((id) => PLAYABLES[id])));
  const teamIds = validIds.length > 0 ? validIds : [...STARTER_ORDER];
  const teamReactionIds = new Set(reactionsForTeam(teamIds.map((id) => PLAYABLES[id].element)).map((r) => r.id));

  const lessons = LESSON_ORDER.map((id) => {
    const c = lessonContent(id, mode);
    const keyRow = c.keyGroups
      .map(
        (g) => `${caps(g.keys)}${g.label && mode !== 'touch' ? `<span class="guide-key-label">${g.label}</span>` : ''}`
      )
      .join(' ');
    return `<li class="guide-lesson">
      <span class="guide-lesson-ico">${icon(c.icon)}</span>
      <div class="guide-lesson-text">
        <div class="guide-lesson-head"><strong>${c.title}</strong><span class="guide-lesson-keys">${keyRow}</span></div>
        <p>${c.body}</p>
      </div>
    </li>`;
  }).join('');

  const reactions = REACTIONS.map((r) => reactionRowMarkup(r, teamReactionIds.has(r.id))).join('');

  const heroes = teamIds
    .map((id) => {
      const h = PLAYABLES[id];
      const el = elementInfo(h.element);
      const ability = (slot: 'q' | 'e', key: string) => {
        const a = h[slot];
        return `<div class="guide-ability" data-testid="guide-ability-${id}-${slot}">
        <kbd class="keycap small">${key}</kbd>
        <span class="guide-ability-ico" style="--el:${el.color}; --el-hi:${el.light}">${icon(a.icon)}</span>
        <div class="guide-ability-text"><strong>${a.name}</strong><span>${a.desc}</span></div>
      </div>`;
      };
      return `<article class="guide-hero" data-hero="${id}" style="--el:${el.color}; --el-hi:${el.light}; --el-pale:${el.pale}">
      <div class="guide-hero-head">
        <div class="guide-hero-portrait"><img src="${h.portrait}" alt="" draggable="false"></div>
        <div class="guide-hero-name">
          <strong>${h.name}</strong>
          <span class="guide-hero-tag">${emblemMarkup(h.element, 'guide-hero-emblem')}${el.label} · ${attackText(id)}</span>
        </div>
      </div>
      <div class="guide-hero-abilities">
        ${ability('q', keys.abilities[0])}
        ${ability('e', keys.abilities[1])}
      </div>
    </article>`;
    })
    .join('');

  const aimLine = keys.texts.aimGuide;

  const teamLine = `Your team: ${teamIds.map((id) => PLAYABLES[id].name).join(', ')}.`;

  return `
    <div class="guide-grid">
      <section class="guide-col guide-col-left">
        <h2 class="guide-section-title">${icon('book')} The basics</h2>
        <ul class="guide-lessons">${lessons}</ul>
        <h2 class="guide-section-title">${icon('flame')} Element reactions</h2>
        <div class="guide-reactions">${reactions}</div>
        <p class="guide-gem-note">${gemMarkup(null, 'guide-note-gem')} The gem above an enemy’s bar shows the element left on it. Hit with a different element to react. Wind and Earth add Gale and Bloom to any team that mixes them in.</p>
        <p class="guide-gem-note" data-testid="guide-affinity">${icon('sparkle')} Some places favour an element. An arrow after a number shows it: ▲ hits harder, ▼ hits softer. ${AFFINITY_LINE} Combos always hit in full.</p>
        <p class="guide-aim-note">${icon('crosshair')} ${aimLine}</p>
      </section>
      <section class="guide-col guide-col-right">
        <h2 class="guide-section-title">${icon('sparkle')} Your team</h2>
        <p class="guide-team-line">${teamLine}</p>
        <div class="guide-heroes">${heroes}</div>
        <h2 class="guide-section-title">${icon('heart')} Field notes</h2>
        <p class="guide-gem-note">Tamed allies fight for you, and a new friend at your side when you complete the stage comes home. Taming a creature or clearing an islet brings fallen familiars back.</p>
        <p class="guide-gem-note">Walk near crystals to collect them. Full health or ready abilities leave them for later.</p>
      </section>
    </div>`;
}
