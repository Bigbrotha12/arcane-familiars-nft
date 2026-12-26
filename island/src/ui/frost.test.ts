import { describe, expect, it } from 'vitest';
import type { StageCard } from '../core/contracts.ts';
import { BOON_ICONS, boonIconName } from './boonMeta.ts';
import { FROST_WILD_ORDER, PLAYABLES, PLAYABLE_ORDER, WILD_ORDER, WILDS, visiblePlayableOrder } from './data.ts';
import { CANONICAL_COMBOS, comboCountLabel } from './combo-logic.ts';
import { icon } from './icons.ts';
import { buildMapSlots, initialMapFocus } from './map-logic.ts';
import { pauseSubtitle, stageDisplayName, stageGuardian, stageSummaryCopy } from './stage-meta.ts';

describe('Frostpeak Summit interface data', () => {
  it('offers the three frost familiars once the stage is unlocked or one is tamed, and keeps the forest ones to itself', () => {
    expect(WILD_ORDER.slice(9, 12)).toEqual(FROST_WILD_ORDER);
    expect(PLAYABLE_ORDER).toHaveLength(21);
    expect(visiblePlayableOrder([], [])).toHaveLength(6);
    expect(visiblePlayableOrder([], ['frost'])).toEqual([...visiblePlayableOrder([], []), ...FROST_WILD_ORDER]);
    expect(visiblePlayableOrder(['glinthare'])).toEqual([...visiblePlayableOrder([], []), ...FROST_WILD_ORDER]);
    expect(visiblePlayableOrder(['hushowl'])).toContain('mammoss');
    expect(visiblePlayableOrder(['hushowl'])).not.toContain('foxfire');
    expect(visiblePlayableOrder([], ['caves', 'ember', 'frost'])).toHaveLength(15);
  });

  it('names and describes each playable frost familiar', () => {
    expect(PLAYABLES.glinthare.name).toBe('Glinthare');
    expect(PLAYABLES.glinthare.element).toBe('light');
    expect(PLAYABLES.glinthare.role).toBe('Quick trickster');
    expect(PLAYABLES.glinthare.q.name).toBe('Snow Double');
    expect(PLAYABLES.glinthare.e.name).toBe('Glitter Run');
    expect(PLAYABLES.hushowl.name).toBe('Hushowl');
    expect(PLAYABLES.hushowl.element).toBe('wind');
    expect(PLAYABLES.hushowl.role).toBe('Silent hunter');
    expect(PLAYABLES.hushowl.q.name).toBe('Silent Dive');
    expect(PLAYABLES.hushowl.e.name).toBe('Blizzard Wings');
    expect(PLAYABLES.mammoss.name).toBe('Mammoss');
    expect(PLAYABLES.mammoss.element).toBe('earth');
    expect(PLAYABLES.mammoss.role).toBe('Gentle bulwark');
    expect(PLAYABLES.mammoss.q.name).toBe('Snowball');
    expect(PLAYABLES.mammoss.e.name).toBe('Woolly Huddle');
    for (const id of FROST_WILD_ORDER) {
      const h = PLAYABLES[id];
      expect(WILDS[id].name).toBe(h.name);
      expect(WILDS[id].color).toBe(h.color);
      expect(h.portrait).toBe(`./ui/${id}.webp`);
      expect(h.attack.length).toBeGreaterThan(12);
      expect(h.q.desc.endsWith('.')).toBe(true);
      expect(h.e.desc.endsWith('.')).toBe(true);
      expect(icon(h.q.icon)).toContain('<svg');
      expect(icon(h.e.icon)).toContain('<svg');
    }
  });

  it('gives each frost power-up its own icon, not the generic sparkle', () => {
    const ids = ['curlingStone', 'avalanche', 'deepFreeze', 'coldSnap'];
    const names = new Set(ids.map((id) => BOON_ICONS[id]));
    expect(names.size).toBe(4);
    for (const id of ids) {
      expect(boonIconName(id)).toBe(BOON_ICONS[id]);
      const svg = icon(boonIconName(id));
      expect(svg).toContain('<svg');
      expect(svg).not.toBe(icon('sparkle'));
    }
    expect(boonIconName('curlingStone')).toBe('boonCurlingStone');
    expect(boonIconName('coldSnap')).toBe('boonColdSnap');
    expect(boonIconName('missing-boon')).toBe('sparkle');
  });

  it('describes the Frostpeak Summit summary, pause subtitle and guardian', () => {
    expect(stageDisplayName('frost')).toBe('Frostpeak Summit');
    expect(stageGuardian('frost')).toBe('Queen of Frostpeak');
    const won = stageSummaryCopy('frost');
    expect(won.kickerWon).toBe('The dawn returns');
    expect(won.storyWon).toContain('Queen of Frostpeak');
    expect(won.storyWon).toContain('sun rises');
    expect(won.emblem).toBe('water');
    expect(won.moreSoon).toContain('Shadow Forest');
    const lost = stageSummaryCopy('frost');
    expect(lost.kickerLost).toBe('The winter holds on');
    expect(lost.storyLost).toContain('Frostpeak Summit');
    expect(pauseSubtitle('frost')).toBe('Take a breath. The peak will wait.');
    expect(pauseSubtitle('meadow')).toBe('Take a breath. The meadow will wait.');
  });

  it('lists all ten combos in the book, the five new pairs included', () => {
    expect(CANONICAL_COMBOS).toHaveLength(10);
    const names = CANONICAL_COMBOS.map((c) => c.name);
    for (const name of ['Firestorm', 'Maelstrom', 'Aurora', 'Magma Burst', 'Crystal Bloom']) {
      expect(names).toContain(name);
    }
    for (const combo of CANONICAL_COMBOS) {
      expect(combo.found).toBe(false);
      expect(combo.description.length).toBeGreaterThan(10);
      expect(combo.elements).toHaveLength(2);
      expect(combo.elements[0]).not.toBe(combo.elements[1]);
    }
    expect(comboCountLabel(0)).toBe('0 of 10 found');
    expect(comboCountLabel(10)).toBe('10 of 10 found');
  });

  it('places Frostpeak Summit on the stage map once built and focuses it when current', () => {
    const cards: StageCard[] = [
      { id: 'meadow', name: 'Skybound Meadow', unlocked: true, bestSeconds: 500, found: [], wilds: [] },
      { id: 'caves', name: 'Crystal Caves', unlocked: true, bestSeconds: 600, found: [], wilds: [] },
      { id: 'ember', name: 'Ember Hollow', unlocked: true, bestSeconds: 700, found: [], wilds: [] },
      {
        id: 'frost',
        name: 'Frostpeak Summit',
        unlocked: true,
        bestSeconds: null,
        found: ['glinthare'],
        wilds: [...FROST_WILD_ORDER],
      },
    ];
    const slots = buildMapSlots(cards, 'frost');
    expect(slots).toHaveLength(6);
    expect(slots[3].kind).toBe('stage');
    expect(slots[3].name).toBe('Frostpeak Summit');
    expect(slots[3].canChoose).toBe(true);
    expect(slots[3].current).toBe(true);
    expect(slots[3].wilds).toEqual(FROST_WILD_ORDER);
    expect(slots[3].found).toEqual(['glinthare']);
    expect(slots[4].kind).toBe('silhouette');
    expect(slots[4].lockText).toBe('Not yet awake');
    expect(initialMapFocus(slots, 'frost')).toBe(3);

    const locked = buildMapSlots(
      [
        cards[0],
        cards[1],
        cards[2],
        { id: 'frost', name: 'Frostpeak Summit', unlocked: false, bestSeconds: null, found: [], wilds: [] },
      ],
      'ember'
    );
    expect(locked[3].canChoose).toBe(false);
    expect(locked[3].lockText).toBe('Free the Ember Titan first');
  });
});
