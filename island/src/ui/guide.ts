import type { AimMode } from '../core/contracts.ts';
import { HEROES, HERO_ORDER, elementInfo } from './data.ts';
import { emblemMarkup, gemMarkup, icon } from './icons.ts';
import { keysFor } from './keys.ts';
import { LESSON_ORDER, REACTIONS, lessonContent } from './lessons.ts';

function caps(labels: string[]): string {
  return labels.map((l) => `<kbd class="keycap${l.length > 2 ? ' wide' : ''}">${l}</kbd>`).join('');
}

export function guideBackButtonMarkup(): string {
  return `<button type="button" class="btn btn-soft guide-back" data-testid="guide-back" aria-label="Back to pause menu">
    <span class="btn-ico guide-back-ico">${icon('arrowRight')}</span><span>Back</span>
  </button>`;
}

export function guideMarkup(mode: AimMode): string {
  const keys = keysFor(mode);
  const lessons = LESSON_ORDER.map((id) => {
    const c = lessonContent(id, mode);
    const keyRow = c.keyGroups.map((g) => `${caps(g.keys)}${g.label ? `<span class="guide-key-label">${g.label}</span>` : ''}`).join(' ');
    return `<li class="guide-lesson">
      <span class="guide-lesson-ico">${icon(c.icon)}</span>
      <div class="guide-lesson-text">
        <div class="guide-lesson-head"><strong>${c.title}</strong><span class="guide-lesson-keys">${keyRow}</span></div>
        <p>${c.body}</p>
      </div>
    </li>`;
  }).join('');

  const reactions = REACTIONS.map((r) => {
    const a = elementInfo(r.a);
    const b = elementInfo(r.b);
    return `<div class="guide-reaction-row">
      <div class="guide-reaction-formula" aria-label="${a.label} plus ${b.label} equals ${r.name}">
        <span class="react-gem" aria-hidden="true">${gemMarkup(r.a)}</span><span class="react-el">${a.label}</span>
        <span class="react-op" aria-hidden="true">+</span>
        <span class="react-gem" aria-hidden="true">${gemMarkup(r.b)}</span><span class="react-el">${b.label}</span>
        <span class="react-eq" aria-hidden="true">=</span><span class="react-name">${r.name}</span>
      </div>
      <span class="guide-reaction-desc">${r.desc}</span>
    </div>`;
  }).join('');

  const heroes = HERO_ORDER.map((id) => {
    const h = HEROES[id];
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
          <span class="guide-hero-tag">${emblemMarkup(h.element, 'guide-hero-emblem')}${el.label} · ${h.attack}</span>
        </div>
      </div>
      <div class="guide-hero-abilities">
        ${ability('q', keys.abilities[0])}
        ${ability('e', keys.abilities[1])}
      </div>
    </article>`;
  }).join('');

  const aimLine = mode === 'auto'
    ? 'Aim is set to Auto: your familiar faces where you move and attacks lock onto the nearest foe.'
    : 'Aim is set to Mouse: your familiar attacks toward the cursor. J still attacks toward the cursor.';

  return `
    <div class="guide-grid">
      <section class="guide-col guide-col-left">
        <h2 class="guide-section-title">${icon('book')} The basics</h2>
        <ul class="guide-lessons">${lessons}</ul>
        <h2 class="guide-section-title">${icon('flame')} Element reactions</h2>
        <div class="guide-reactions">${reactions}</div>
        <p class="guide-gem-note">${gemMarkup(null, 'guide-note-gem')} The gem above an enemy’s bar shows the element left on it. Hit with a different element to react.</p>
        <p class="guide-aim-note">${icon('crosshair')} ${aimLine}</p>
      </section>
      <section class="guide-col guide-col-right">
        <h2 class="guide-section-title">${icon('sparkle')} Your familiars</h2>
        <div class="guide-heroes">${heroes}</div>
        <h2 class="guide-section-title">${icon('heart')} Field notes</h2>
        <p class="guide-gem-note">Tamed allies fight for you. Taming a creature or clearing an islet brings fallen familiars back.</p>
        <p class="guide-gem-note">Walk near crystals to collect them. Full health or ready abilities leave them for later.</p>
      </section>
    </div>`;
}
