const SITE_GAME = 'https://arcane-familiars.pages.dev/skybound/';

/** The itch.io edition: the first journey only, played inside a frame of the store page. */
const ITCH = import.meta.env?.VITE_EDITION === 'itch';

export const HAS_SECOND_JOURNEY = !ITCH;

/** What the ribbon under the logo says. */
export const EDITION_NAME = ITCH ? 'First Journey' : 'Skybound Meadow';
export const GAME_TITLE = `Arcane Familiars: ${EDITION_NAME}`;

/**
 * Where links for other people lead, without the page the game was opened with.
 * The address inside a store's frame is of no use to anybody else, so there it is the game's own site.
 */
export function gameAddress(): string {
  return ITCH ? SITE_GAME : location.origin + location.pathname.replace(/index\.html$/, '');
}

/** The address printed on pictures; empty while developing. */
export function printedAddress(): string {
  const { hostname, host } = new URL(gameAddress());
  return hostname === 'localhost' ? '' : host;
}
