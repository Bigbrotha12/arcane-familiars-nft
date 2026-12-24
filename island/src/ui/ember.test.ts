import { describe, expect, it } from 'vitest';
import type { StageCard } from '../core/contracts.ts';
import { BOON_ICONS, boonIconName } from './boonMeta.ts';
import { EMBER_WILD_ORDER, PLAYABLES, PLAYABLE_ORDER, WILD_ORDER, WILDS, visiblePlayableOrder } from './data.ts';
import { icon } from './icons.ts';
import { buildMapSlots } from './map-logic.ts';
import { pauseSubtitle, stageDisplayName, stageSummaryCopy } from './stage-meta.ts';

describe('Ember Hollow interface data', () => {
  it('offers the three ember familiars once the stage is unlocked or one is tamed', () => {
    expect(WILD_ORDER.slice(-6, -3)).toEqual(['foxfire', 'basaltusk', 'kettletoad']);
    expect(PLAYABLE_ORDER).toHaveLength(15);
    expect(visiblePlayableOrder([], [])).not.toContain('foxfire');
    expect(visiblePlayableOrder([], ['ember'])).toEqual([...visiblePlayableOrder([], []), ...EMBER_WILD_ORDER]);
    expect(visiblePlayableOrder(['foxfire'])).toContain('kettletoad');
    expect(visiblePlayableOrder(['foxfire'])).not.toContain('geodig');
  });

  it('names and describes each playable ember familiar', () => {
    expect(PLAYABLES.foxfire.name).toBe('Foxfire');
    expect(PLAYABLES.foxfire.role).toBe('Sly mage');
    expect(PLAYABLES.foxfire.q.name).toBe('Foxfire Trio');
    expect(PLAYABLES.foxfire.e.name).toBe('Cinder Cloak');
    expect(PLAYABLES.basaltusk.role).toBe('Armoured charger');
    expect(PLAYABLES.basaltusk.q.name).toBe('Tusk Rush');
    expect(PLAYABLES.basaltusk.e.name).toBe('Basalt Hide');
    expect(PLAYABLES.kettletoad.role).toBe('Steamy support');
    expect(PLAYABLES.kettletoad.q.name).toBe('Big Hop');
    expect(PLAYABLES.kettletoad.e.name).toBe('Boil Over');
    for (const id of EMBER_WILD_ORDER) {
      expect(WILDS[id].name).toBe(PLAYABLES[id].name);
      expect(PLAYABLES[id].portrait).toBe(`./ui/${id}.webp`);
      expect(PLAYABLES[id].q.desc.length).toBeGreaterThan(8);
    }
  });

  it('gives each ember power-up its own icon and summary copy', () => {
    const ids = ['slowGlass', 'bigBang', 'fireWalker', 'glassblower'];
    const names = new Set(ids.map((id) => BOON_ICONS[id]));
    expect(names.size).toBe(4);
    for (const id of ids) {
      expect(boonIconName(id)).toBe(BOON_ICONS[id]);
      expect(icon(boonIconName(id))).toContain('<svg');
      expect(icon(boonIconName(id))).not.toBe(icon('sparkle'));
    }
    expect(boonIconName('missing-boon')).toBe('sparkle');
  });

  it('describes the Ember Hollow summary and pause subtitle', () => {
    const won = stageSummaryCopy('ember');
    expect(stageDisplayName('ember')).toBe('Ember Hollow');
    expect(won.kickerWon).toBe('The lava calms');
    expect(won.storyWon).toContain('Ember Titan');
    expect(won.emblem).toBe('fire');
    expect(won.moreSoon).toContain('Frostpeak Summit');
    const lost = stageSummaryCopy('ember');
    expect(lost.kickerLost).toBe('The fire holds on');
    expect(pauseSubtitle('ember')).toBe('Take a breath. The hollow will wait.');
  });

  it('lets the stage map choose Ember Hollow when it is released and unlocked', () => {
    const cards: StageCard[] = [
      { id: 'meadow', name: 'Skybound Meadow', unlocked: true, bestSeconds: 500, found: [], wilds: [] },
      { id: 'caves', name: 'Crystal Caves', unlocked: true, bestSeconds: 600, found: [], wilds: [] },
      { id: 'ember', name: 'Ember Hollow', unlocked: true, bestSeconds: null, found: [], wilds: [] },
    ];
    const slots = buildMapSlots(cards, 'ember');
    expect(slots[2].kind).toBe('stage');
    expect(slots[2].name).toBe('Ember Hollow');
    expect(slots[2].canChoose).toBe(true);
    expect(slots[2].lockText).toBeNull();
  });
});
