import { describe, expect, it } from 'vitest';
import { BOON_ICONS, boonIconName } from './boonMeta.ts';
import { FOREST_WILD_ORDER, PLAYABLES, PLAYABLE_ORDER, WILDS, visiblePlayableOrder } from './data.ts';
import { icon } from './icons.ts';
import { pauseSubtitle, stageDisplayName, stageSummaryCopy } from './stage-meta.ts';

describe('Shadow Forest interface data', () => {
  it('offers the three forest familiars with names, portraits and drawn ability icons', () => {
    expect(PLAYABLE_ORDER).toHaveLength(21);
    expect(visiblePlayableOrder([], ['forest'])).toEqual(expect.arrayContaining([...FOREST_WILD_ORDER]));
    for (const id of FOREST_WILD_ORDER) {
      const h = PLAYABLES[id];
      expect(WILDS[id].name).toBe(h.name);
      expect(h.portrait).toBe(`./ui/${id}.webp`);
      expect(icon(h.q.icon)).toContain('<svg');
      expect(icon(h.e.icon)).toContain('<svg');
    }
  });

  it('gives each forest power-up its own icon', () => {
    const ids = ['longDusk', 'mothSwarm', 'patientPaws', 'nightWalker'];
    expect(new Set(ids.map((id) => BOON_ICONS[id])).size).toBe(4);
    for (const id of ids) expect(icon(boonIconName(id))).not.toBe(icon('sparkle'));
  });

  it('has its own stage name, pause line and summary', () => {
    expect(stageDisplayName('forest')).toBe('Shadow Forest');
    expect(pauseSubtitle('forest')).not.toBe(pauseSubtitle('meadow'));
    expect(stageSummaryCopy('forest').storyWon).not.toBe(stageSummaryCopy('frost').storyWon);
  });
});
