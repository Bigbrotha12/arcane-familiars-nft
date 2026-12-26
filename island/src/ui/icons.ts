import type { Element } from '../core/contracts.ts';
import { elementInfo } from './data.ts';

export type IconName =
  | 'play'
  | 'clock'
  | 'sparkle'
  | 'star'
  | 'heart'
  | 'lock'
  | 'check'
  | 'arrowRight'
  | 'restart'
  | 'home'
  | 'volume'
  | 'fullscreen'
  | 'mouse'
  | 'leaf'
  | 'book'
  | 'pause'
  | 'x'
  | 'gamepad'
  | 'music'
  | 'sword'
  | 'trophy'
  | 'crosshair'
  | 'flower'
  | 'bolt'
  | 'dash'
  | 'ring'
  | 'dive'
  | 'shield'
  | 'wave'
  | 'spring'
  | 'dodge'
  | 'feather'
  | 'flame'
  | 'quill'
  | 'paw'
  | 'clover'
  | 'thorn'
  | 'blink'
  | 'whirlwind'
  | 'charge'
  | 'guard'
  | 'shellSpin'
  | 'tidalShell'
  | 'burrow'
  | 'geode'
  | 'swoop'
  | 'sonar'
  | 'boonWildfire'
  | 'boonUndertow'
  | 'boonAfterimage'
  | 'boonRelayRunner'
  | 'boonSupercell'
  | 'boonKindred'
  | 'boonSteamEngine'
  | 'boonShootingStars'
  | 'boonHearth'
  | 'boonCometTail'
  | 'boonRiptide'
  | 'boonGaleStep'
  | 'boonStoneheart'
  | 'boonBramblePact'
  | 'boonPrismHeart'
  | 'boonChainSpark'
  | 'boonLongEcho'
  | 'boonEchoChamber'
  | 'boonCaveIn'
  | 'boonLanternHeart'
  | 'boonSlowGlass'
  | 'boonBigBang'
  | 'boonFireWalker'
  | 'boonGlassblower'
  | 'boonCurlingStone'
  | 'boonAvalanche'
  | 'boonDeepFreeze'
  | 'boonColdSnap'
  | 'boonLongDusk'
  | 'boonMothSwarm'
  | 'boonPatientPaws'
  | 'boonNightWalker'
  | 'boonBoldInk'
  | 'boonFootnote'
  | 'boonRhyme'
  | 'boonAuthorsHand';

const PATHS: Record<IconName, string> = {
  play: '<path d="M8.2 5.1v13.8c0 .9 1 1.5 1.8 1L20 13c.8-.5.8-1.6 0-2.1L10 4.1c-.8-.5-1.8.1-1.8 1z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
  clock:
    '<circle cx="12" cy="12.2" r="8.6" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M12 7.4v5.1l3.3 2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12.2" r="1.3" fill="currentColor"/>',
  sparkle:
    '<path d="M12 2.4c.65 5.1 2.5 6.95 7.6 7.6-5.1.65-6.95 2.5-7.6 7.6-.65-5.1-2.5-6.95-7.6-7.6 5.1-.65 6.95-2.5 7.6-7.6z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M19 15.6c.3 2.2 1.1 3 3.3 3.3-2.2.3-3 1.1-3.3 3.3-.3-2.2-1.1-3-3.3-3.3 2.2-.3 3-1.1 3.3-3.3z" fill="currentColor" opacity=".8"/>',
  star: '<path d="M12 2.7l2.7 5.6 6.2.8-4.5 4.3 1.1 6.1L12 16.6l-5.5 2.9 1.1-6.1-4.5-4.3 6.2-.8L12 2.7z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
  heart:
    '<path d="M12 20.4S3.6 15.7 3.6 9.4A4.7 4.7 0 0 1 12 6.3a4.7 4.7 0 0 1 8.4 3.1c0 6.3-8.4 11-8.4 11z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
  lock: '<rect x="5" y="10.4" width="14" height="10.2" rx="3" fill="currentColor" opacity=".9"/><path d="M8 10.4V8a4 4 0 0 1 8 0v2.4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="15.2" r="1.7" fill="#FFF8F0"/><path d="M12 15.8v2.1" stroke="#FFF8F0" stroke-width="1.6" stroke-linecap="round"/>',
  check:
    '<path d="M4.5 12.6l4.8 4.8L19.5 6.8" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
  arrowRight:
    '<path d="M4 12h14.5M12.8 6.1L18.8 12l-6 5.9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  restart:
    '<path d="M19.2 12a7.2 7.2 0 1 1-2.1-5.1" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M17.6 3.4v4.3h-4.3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  home: '<path d="M3.6 11.4L12 3.8l8.4 7.6" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.8 10.4v9.2h12.4v-9.2" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linejoin="round"/><path d="M10 19.6v-5.2h4v5.2" fill="currentColor" opacity=".85"/>',
  volume:
    '<path d="M4 9.7h3.4L12 5.6v12.8l-4.6-4.1H4z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M15.4 9.1a4.2 4.2 0 0 1 0 5.8M17.8 6.7a7.7 7.7 0 0 1 0 10.6" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/>',
  fullscreen:
    '<path d="M4.5 9.5V4.5h5M19.5 9.5v-5h-5M4.5 14.5v5h5M19.5 14.5v5h-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  mouse:
    '<rect x="6.4" y="2.8" width="11.2" height="18.4" rx="5.6" fill="none" stroke="currentColor" stroke-width="2.1"/><path d="M12 3.4v6.2" stroke="currentColor" stroke-width="2.1"/><path d="M6.9 9.2h10.2" stroke="currentColor" stroke-width="2.1"/><path d="M7.2 4.9h4.2v4.3H7.2z" fill="currentColor" opacity=".8"/>',
  leaf: '<path d="M19.6 4.3C12 4.2 5.8 8 4.8 14.2c-.5 3.2 1.2 5 3.7 5 6.2-.2 10.5-6.2 11.1-14.9z" fill="currentColor" opacity=".9"/><path d="M5.2 19.6c2.8-3.3 5.8-6.1 9.7-8.6" fill="none" stroke="#FFF8F0" stroke-width="1.8" stroke-linecap="round" opacity=".85"/>',
  book: '<path d="M3.4 5.7c2.9-.8 5.8-.5 8.6 1.1 2.8-1.6 5.7-1.9 8.6-1.1v12.6c-2.9-.8-5.8-.5-8.6 1.1-2.8-1.6-5.7-1.9-8.6-1.1V5.7z" fill="currentColor" opacity=".85" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 6.8v12.5" stroke="#FFF8F0" stroke-width="1.7" opacity=".8"/>',
  pause:
    '<rect x="5.8" y="4.2" width="4.4" height="15.6" rx="2" fill="currentColor"/><rect x="13.8" y="4.2" width="4.4" height="15.6" rx="2" fill="currentColor"/>',
  x: '<path d="M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>',
  gamepad:
    '<path d="M7.4 7.3h9.2a4.6 4.6 0 0 1 4.5 3.6l.9 4.7c.4 2-1 3.5-2.7 3.1-1.4-.3-2.3-1.3-3.3-2.5H8c-1 1.2-1.9 2.2-3.3 2.5-1.7.4-3.1-1.1-2.7-3.1l.9-4.7a4.6 4.6 0 0 1 4.5-3.6z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M7.2 10.2v4.2M5.1 12.3h4.2" stroke="#FFF8F0" stroke-width="1.7" stroke-linecap="round"/><circle cx="15.9" cy="11.1" r="1.1" fill="#FFF8F0"/><circle cx="17.9" cy="13.4" r="1.1" fill="#FFF8F0"/>',
  music:
    '<path d="M9 17.8V6.4l9.4-2.2v11.2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><ellipse cx="6.6" cy="17.9" rx="3.1" ry="2.5" fill="currentColor"/><ellipse cx="16" cy="15.5" rx="3.1" ry="2.5" fill="currentColor"/>',
  sword:
    '<path d="M19.8 4.2l-1.2 4.4-9.4 9.4-3.2-3.2 9.4-9.4 4.4-1.2z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M5.8 14.2l4 4M4.2 19.8l3.4-3.4" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/>',
  trophy:
    '<path d="M7.2 4h9.6v4.4a4.8 4.8 0 0 1-9.6 0V4z" fill="currentColor"/><path d="M7.2 5.4H4a3.4 3.4 0 0 0 3.4 5M16.8 5.4H20a3.4 3.4 0 0 1-3.4 5M12 13.2v4M8.2 20h7.6l-.8-2.8H9z" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>',
  crosshair:
    '<circle cx="12" cy="12" r="6.6" fill="none" stroke="currentColor" stroke-width="2.1"/><path d="M12 2.6v4M12 17.4v4M2.6 12h4M17.4 12h4" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/>',
  flower:
    '<g fill="currentColor"><ellipse cx="12" cy="6.5" rx="3.1" ry="4.1"/><ellipse cx="12" cy="17.5" rx="3.1" ry="4.1"/><ellipse cx="6.5" cy="12" rx="4.1" ry="3.1"/><ellipse cx="17.5" cy="12" rx="4.1" ry="3.1"/></g><circle cx="12" cy="12" r="2.9" fill="#FFF8F0"/>',
  bolt: '<path d="M13.6 2.4L4.8 13.6h5.7l-1.2 8 8.9-11.3h-5.7l1.1-7.9z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
  dash: '<circle cx="16.3" cy="12.2" r="4.9" fill="currentColor"/><path d="M8.6 8.1C6.3 7.1 4 6.8 1.6 7.3c2 .8 3.4 1.9 4.4 3.2z" fill="currentColor" opacity=".9"/><path d="M9.8 11.1c-3.1-1.2-6.2-1.2-9.4 0 2.9.6 5.2 1.8 6.9 3.4z" fill="currentColor" opacity=".9"/><path d="M8.3 15.9c-2.1 1.1-4.3 1.5-6.7 1.2 1.8-.8 3.1-1.9 4-3.3z" fill="currentColor" opacity=".72"/><path d="M14.7 9.6c1.3.3 2.3 1.2 2.7 2.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" opacity=".4"/>',
  ring: '<g transform="translate(12 12.4)" fill="currentColor"><path d="M0 -3C-2.5-4.2-3.4-6.6-2.3-9.2-0.3-8.1 .8-6.2 .7-4.1Z"/><path d="M0 -3C-2.5-4.2-3.4-6.6-2.3-9.2-0.3-8.1 .8-6.2 .7-4.1Z" transform="rotate(60)"/><path d="M0 -3C-2.5-4.2-3.4-6.6-2.3-9.2-0.3-8.1 .8-6.2 .7-4.1Z" transform="rotate(120)"/><path d="M0 -3C-2.5-4.2-3.4-6.6-2.3-9.2-0.3-8.1 .8-6.2 .7-4.1Z" transform="rotate(180)"/><path d="M0 -3C-2.5-4.2-3.4-6.6-2.3-9.2-0.3-8.1 .8-6.2 .7-4.1Z" transform="rotate(240)"/><path d="M0 -3C-2.5-4.2-3.4-6.6-2.3-9.2-0.3-8.1 .8-6.2 .7-4.1Z" transform="rotate(300)"/><circle r="1.7" fill="currentColor"/></g>',
  dive: '<path d="M12 3.2l2.1 4.4 4.8.6-3.5 3.3.9 4.8-4.3-2.3-4.3 2.3.9-4.8-3.5-3.3 4.8-.6L12 3.2z" fill="currentColor"/><path d="M12 16.2v5.1M8.8 18.6L12 21.8l3.2-3.2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  shield:
    '<path d="M12 2.8l8 2.9v6c0 4.7-3.2 8-8 9.6-4.8-1.6-8-4.9-8-9.6v-6l8-2.9z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M12 6.6l1.4 3 3.2.4-2.4 2.2.6 3.2-2.8-1.6-2.8 1.6.6-3.2-2.4-2.2 3.2-.4 1.4-3z" fill="#FFF8F0" opacity=".9"/>',
  wave: '<path d="M2.8 16.6c2.2 0 3.2-2.2 4.6-4.6C9.1 9.3 11 5.8 14 5.8c2.4 0 4.2 1.6 4.2 3.7 0 1.7-1.2 2.9-2.7 2.9-1.3 0-2.2-.8-2.3-1.9 1 .4 1.9 0 2.1-.9.2-1-.5-1.7-1.5-1.7-1.9 0-3.4 2.8-4.8 5.5-1.6 3.1-3.4 5.3-6.2 5.3v-2.1z" fill="currentColor"/><path d="M2.8 20.2c3.7 0 5.8-2.7 8-6.3" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" opacity=".65"/>',
  spring:
    '<path d="M12 2.8c-2.6 4-6.6 6.4-6.6 10a6.6 6.6 0 0 0 13.2 0c0-3.6-4-6-6.6-10z" fill="currentColor"/><path d="M12 10.4v5.4M9.3 13.1h5.4" stroke="#FFF8F0" stroke-width="2" stroke-linecap="round"/><path d="M4.5 21c1.9 1.3 4.5 1.3 7.5 0 3 1.3 5.6 1.3 7.5 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity=".55"/>',
  dodge:
    '<path d="M3.2 8.4c4.6-.7 8.9.4 12.4 3.1l2.2 1.7-2.6 1.1c-3.9 1.4-7.9.9-11.7-1.5" fill="currentColor" opacity=".9"/><path d="M14.6 5.2c2.3.1 4.4 1.2 6 3.2M16.2 17.2c2.1-.2 4-1.2 5.2-3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  feather:
    '<path d="M19.8 4.1c-4.7-.3-8.9 1.2-11.4 4.4-1.9 2.5-2.4 5.5-1.7 8.6l4.6-4.4.9.9-4.4 4.6c3.1.8 6.1.2 8.6-1.7 3.2-2.5 4.7-6.7 4.4-11.4l-1-1z" fill="currentColor"/><path d="M5.1 20.2l6.2-6.2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  flame:
    '<path d="M12.6 2.6c.8 3.5 4.5 5.1 5.6 8.8 1.8 5.5-1.4 10.1-6.1 10.1-4.5 0-7.9-3.4-6.6-8 .7-2.6 2.9-3.8 3.8-6.5.8 2.2 1.8 2.9 2.5 2.9 0-2.4.2-4.6.8-7.3z" fill="currentColor" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M12.2 13.2c.5 2 2.4 3 2.2 5-.2 1.7-1.5 2.6-2.7 2.6-1.6 0-2.9-1.3-2.5-3 .3-1.4 1.5-1.9 1.7-3.4.5.6.9.9 1.3 1.2 0-.8 0-1.6 0-2.4z" fill="#FFF8F0" opacity=".5"/>',
  quill:
    '<path d="M20 3.4c-5.4.2-9.5 2.6-11.3 6.7-.7 1.6-.9 3.2-.8 4.8l-2.4 3.7 1 2.6 2.8-2.6c1.7.1 3.5-.2 5.1-1 4-1.9 5.8-8.2 5.6-14.2z" fill="currentColor"/><path d="M6.6 16.4l5.2-5.2" stroke="#FFF8F0" stroke-width="1.5" stroke-linecap="round" opacity=".8"/>',
  clover:
    '<g fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M12 10.6C9.2 7.8 9.2 4.2 12 2.2c2.8 2 2.8 5.6 0 8.4z"/><path d="M12 10.6c2.8-2.8 6.4-2.8 8.4 0-2 2.8-5.6 2.8-8.4 0z"/><path d="M12 10.6c2.8 2.8 2.8 6.4 0 8.4-2.8-2-2.8-5.6 0-8.4z"/><path d="M12 10.6c-2.8 2.8-6.4 2.8-8.4 0 2-2.8 5.6-2.8 8.4 0z"/></g><path d="M12 15.4c0 2.3.5 4.2 2 5.6" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/>',
  thorn:
    '<path d="M4.6 20.4c3-1.2 5.4-4.4 7.4-8.2 2-3.8 4.6-6.8 7.4-8.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><g fill="currentColor"><path d="M6.6 16.2l4.2.8-2.8 2.3z"/><path d="M10.2 10.8l4.2.2-2.5 2.6z"/><path d="M13.8 6.4l3.8-.6-2 2.9z"/><path d="M17.2 4.2l3 .8-1.8 2.1z"/><path d="M8 17.4c-1.6-.2-2.8.2-3.6 1.2 1.6.6 3 .4 4.2-.4z"/></g>',
  blink:
    '<path d="M17.8 4.2c-4.4-.2-8.2 1.4-10.4 4.4-1.4 2-1.7 4.2-1.1 6.2l3.6-3.4.8.8-3.4 3.6c2.4.5 4.7-.1 6.5-1.6 2.6-2.1 3.8-5.7 4-10z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M2.8 7.6h3.8M2.4 11h3M4 14.4h2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" opacity=".6"/><path d="M18.6 17.2c.3 1.8 1.1 2.6 2.9 2.9-1.8.3-2.6 1.1-2.9 2.9-.3-1.8-1.1-2.6-2.9-2.9 1.8-.3 2.6-1.1 2.9-2.9z" fill="currentColor" opacity=".8"/>',
  whirlwind:
    '<path d="M3.2 7.6c4.8-2.2 10-2.2 14.8 0 2.2 1 2.6 3.2.8 4.2-2 .9-4.6.2-4.8-1.4-.2-1.4 1.2-2 2.4-1.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M5 13.4c3.6-1.4 7.6-1.2 11 .6 1.8.9 2 2.6.7 3.4-1.6.9-3.8.2-3.8-1.2 0-1.1 1.1-1.5 2-1" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/><path d="M8.4 19.8c1.8-.6 3.7-.5 5.4.3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity=".75"/>',
  charge:
    '<path d="M3.4 12h9.2M9.8 7.2L14.6 12l-4.8 4.8" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M17.4 5.2l3.2 3.6-3.2 3.6M17.4 11.6l3.2 3.6-3.2 3.6" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" opacity=".8"/><path d="M2.8 8.4v7.2M5.6 9.6v4.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity=".55"/>',
  guard:
    '<path d="M12 2.6l8 2.8v6.1c0 4.8-3.2 8.2-8 9.9-4.8-1.7-8-5.1-8-9.9V5.4l8-2.8z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M7.6 9.4l1.5 3 2.9-2.8 2.9 2.8 1.5-3-.8 5.2H8.4l-.8-5.2z" fill="#FFF8F0" opacity=".92"/><circle cx="12" cy="16.4" r="1.3" fill="currentColor"/><path d="M6.2 9.4h11.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" opacity=".7"/>',
  shellSpin:
    '<path d="M3.2 8.2a9.4 9.4 0 0 1 4.6-4.6M20.8 15.8a9.4 9.4 0 0 1-4.6 4.6" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" opacity=".7"/><path d="M3.4 13.8c-.3-4.2 2.6-8 6.8-9 4.4-1.1 8.7 1.5 9.8 5.8 1.1 4.3-1.5 8.6-5.8 9.7-3.7 1-7.4-.9-8.9-4.2-1.3-2.7-.4-5.8 2.2-7.3 2.2-1.3 5-.8 6.5 1.2 1.3 1.7 1 3.9-.7 5.1-1.4 1-3.3.8-4.4-.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  tidalShell:
    '<circle cx="12" cy="12" r="8.2" fill="currentColor" opacity=".28"/><circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M5.4 12.4c1.8 0 2.4-1.5 3.7-2.7 1.1-1 2.5-1.4 4.1-1.1 1.3.2 2 1.1 1.8 2-.1.8-.8 1.2-1.6 1.1-.7-.1-1.1-.6-1.1-1.2M8 15.4c2.4 1.5 5.5 1.4 8.4-.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="16.8" cy="7.8" r="1.2" fill="currentColor"/>',
  burrow:
    '<path d="M3.2 19.6c1.2-4.4 4.4-7.1 8.8-7.1s7.6 2.7 8.8 7.1z" fill="currentColor"/><path d="M12 3.2v5.6M9.1 6.2L12 9.1l2.9-2.9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M7.2 21h9.6M12 15.6v2.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" opacity=".7"/>',
  geode:
    '<path d="M12 2.4l5.6 5.2-1.8 11-3.8 3-3.8-3-1.8-11z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M6.4 7.6h11.2M12 2.4v19.2M6.6 7.6l5.4 4 5.4-4M12 11.6v10" fill="none" stroke="#FFF8F0" stroke-width="1.5" stroke-linejoin="round" opacity=".85"/><path d="M4.2 10.2L2 12.4M19.8 10.2l2.2 2.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" opacity=".65"/>',
  swoop:
    '<path d="M3.2 6.8c4.7-.3 8.8 1.2 11.8 4.7 1.6 1.9 3.6 3 6 3.4-1.8 1.4-4 2.1-6.6 2.1-3.6 0-6.6-1.5-8.8-4.4L3.2 9.6l3 .6 1.4-2.2z" fill="currentColor" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M2.8 18.8c3.6-.6 7.2-.2 10.8 1M5 15l-2.2 1.6M9.4 16.8l-1.6 2.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity=".75"/>',
  sonar:
    '<circle cx="5" cy="12" r="2" fill="currentColor"/><path d="M9.2 8.4a5 5 0 0 1 0 7.2M12.4 5.6a8.8 8.8 0 0 1 0 12.8M15.8 3.2a12.2 12.2 0 0 1 0 17.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  boonWildfire:
    '<path d="M12.5 2.6c.7 3.1 4 4.6 5 7.9 1.4 4.8-1.1 8.8-5.4 8.8-4 0-7-3-5.9-7 .6-2.3 2.5-3.4 3.4-5.8.7 1.9 1.5 2.5 2.2 2.5 0-2.2.2-4.2.7-6.4z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M12 13.2c.4 1.7 2 2.6 1.9 4.3-.2 1.4-1.3 2.2-2.4 2.2-1.4 0-2.5-1.1-2.1-2.6.2-1.2 1.3-1.6 1.5-2.9.4.5.7.8 1.1 1 0-.7 0-1.4 0-2z" fill="#FFF8F0" opacity=".78"/><path d="M3.2 20.6c1.2-1.4 2.4-1.4 3.6 0 1.2-1.4 2.4-1.4 3.6 0M13.6 20.6c1.2-1.4 2.4-1.4 3.6 0 1.2-1.4 2.4-1.4 3.6 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" opacity=".65"/>',
  boonUndertow:
    '<path d="M3 12.8c2.3 0 3.2-1.6 4.5-3.4C8.8 7.2 10.4 5.2 12.8 5.2c2 0 3.5 1.3 3.5 3.1 0 1.3-.9 2.1-2 2.1-.9 0-1.6-.5-1.7-1.3.7.3 1.4 0 1.5-.7.2-.8-.4-1.3-1.2-1.3-1.4 0-2.5 1.8-3.6 3.7C8.1 13.1 6.5 15 3 15z" fill="currentColor"/><path d="M3 19.4c2.8 0 4.5-1.7 6.2-4.1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity=".65"/><path d="M19.6 4.4v9.2M16.6 7.2l3-3 3 3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  boonAfterimage:
    '<circle cx="8.6" cy="6.6" r="2.3" fill="currentColor"/><path d="M4.8 19.4V18c0-2.4 1.6-4 3.8-4s3.8 1.6 3.8 4v1.4z" fill="currentColor"/><circle cx="16.2" cy="7" r="1.9" fill="none" stroke="currentColor" stroke-width="1.7" stroke-dasharray="2 2"/><path d="M13.4 19.4v-1.2c0-2 1.3-3.3 2.9-3.3 1.7 0 2.9 1.3 2.9 3.3v1.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="2.2 2"/><path d="M18.8 3.2c.25 1.4 1 2.15 2.4 2.4-1.4.25-2.15 1-2.4 2.4-.25-1.4-1-2.15-2.4-2.4 1.4-.25 2.15-1 2.4-2.4z" fill="currentColor" opacity=".8"/>',
  boonRelayRunner:
    '<path d="M19.2 9.2A7.8 7.8 0 0 0 5 8.2M4.8 14.8a7.8 7.8 0 0 0 14.2 1" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M4.2 4.4v4.4h4.4M19.8 19.6v-4.4h-4.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M12.8 7.8l-3.1 4.5h2.5l-.6 3.5 3.2-4.6h-2.6z" fill="currentColor"/>',
  boonSupercell:
    '<path d="M12 3l7.2 5.5-2.8 8.5H7.6L4.8 8.5 12 3z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M12 7.2l3.7 2.8-1.4 4.4H9.7L8.3 10l3.7-2.8z" fill="#FFF8F0" opacity=".88"/><path d="M2.8 13.6l2.2 3.4M21.2 13.6L19 17M8.2 20.2l1.2-2.4M15.8 20.2l-1.2-2.4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M3.6 18.2l1.8 1.8M20.4 18.2l-1.8 1.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" opacity=".7"/>',
  boonKindred:
    '<path d="M8.6 20s-5.8-3.2-5.8-8.2A3.3 3.3 0 0 1 8.6 9.9a3.3 3.3 0 0 1 5.8 1.9c0 5-5.8 8.2-5.8 8.2z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M16.4 17.6s-3.8-2-3.8-5.2a2.2 2.2 0 0 1 3.8-1.3 2.2 2.2 0 0 1 3.8 1.3c0 3.2-3.8 5.2-3.8 5.2z" fill="currentColor" opacity=".7"/><path d="M12.2 3.2c.3 1.6 1.1 2.4 2.7 2.7-1.6.3-2.4 1.1-2.7 2.7-.3-1.6-1.1-2.4-2.7-2.7 1.6-.3 2.4-1.1 2.7-2.7z" fill="currentColor"/>',
  boonSteamEngine:
    '<path d="M7.2 8.6c-2.1 0-3.6 1.4-3.6 3.2 0 1.9 1.5 3.2 3.6 3.2h9.4c2.3 0 4-1.5 4-3.6 0-2-1.4-3.4-3.4-3.6-.7-2.4-2.8-4-5.4-4-2.8 0-5 1.9-5.3 4.8z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M10.8 9.8h2.4v2.2h2.2v2.4h-2.2v2.2h-2.4v-2.2H8.6v-2.4h2.2z" fill="#FFF8F0"/><path d="M4.6 20.2c1.4-1 2.6-1 4 0M15.4 20.2c1.4-1 2.6-1 4 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" opacity=".65"/>',
  boonShootingStars:
    '<path d="M15.2 3l1.8 3.7 4.1.6-3 2.9.7 4.1-3.6-2-3.6 2 .7-4.1-3-2.9 4.1-.6z" fill="currentColor" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M3.2 5.2l4.9 3.2M2.8 11l4.9 1.8M5.8 17.8l4.5-1.9" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" opacity=".72"/>',
  boonHearth:
    '<path d="M12 3.2c-.6 3.4-4.6 4.7-4.6 9.2a4.6 4.6 0 0 0 9.2 0c0-2-1.2-3.2-2-4.7-.5 1.4-1.3 2-2 2 0-2.1-.2-4.5-.6-6.5z" fill="currentColor" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M12 11.2c.3 1.8 1.8 2.6 1.6 4.3-.2 1.2-1.1 1.9-2 1.9-1.2 0-2.2-1-1.8-2.3.2-1 1-1.3 1.2-2.4.3.4.6.7.8.9 0-.8.1-1.6.2-2.4z" fill="#FFF8F0" opacity=".82"/><ellipse cx="12" cy="20" rx="7.2" ry="1.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-dasharray="2.4 2" opacity=".7"/>',
  boonCometTail:
    '<circle cx="16.4" cy="7.6" r="3.8" fill="currentColor" stroke="currentColor" stroke-width="1.3"/><path d="M13 10.5L3.2 17.2l6.4-1.1-2.1 3.7 6.8-5.4z" fill="currentColor" opacity=".72"/><path d="M4.2 6.2l2.2 1.4M8.4 14.4c.2-1.2-.2-2.2-1.1-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" opacity=".62"/><circle cx="19.6" cy="16" r="1.2" fill="currentColor"/><circle cx="16.2" cy="20" r="1" fill="currentColor" opacity=".72"/>',
  boonRiptide:
    '<path d="M12 21V11M12 12L4.4 5.4M12 12l7.6-6.6" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/><path d="M4.4 5.4L10.2 5.8 8.2 11zM19.6 5.4l-5.8.4L15.8 11zM12 2.2l2.7 4.4L12 9.1 9.3 6.6z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M3.8 19.4c2 0 2.7-1 4.1-1s2.1 1 4.1 1 2.7-1 4.1-1 2.1 1 4.1 1" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" opacity=".62"/>',
  boonGaleStep:
    '<path d="M4 8.4c5.4-2.4 11.4-2.4 15.8.2 2 1.1 2.2 3.3.5 4.3-2 .8-4.4-.1-4.6-1.6-.1-1.2 1-1.9 2.2-1.3M4.8 13.4c3.6-1.2 7.2-.8 10 1.1 1.8 1.2 1.5 3.1-.4 3.6-1.6.4-3.2-.5-3.2-1.8 0-1 1-1.5 1.9-1" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/><path d="M3 17.6h5.2M6 20.2h4M17.6 18.6l3.2-1.3-1.6-2.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" opacity=".75"/>',
  boonStoneheart:
    '<path d="M12 3.2l8.2 3v6.2c0 4.6-3.2 7.7-8.2 9.2-5-1.5-8.2-4.6-8.2-9.2V6.2L12 3.2z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M12 17.2s-4.2-2.4-4.2-5.4a2.5 2.5 0 0 1 4.2-1.6 2.5 2.5 0 0 1 4.2 1.6c0 3-4.2 5.4-4.2 5.4z" fill="#FFF8F0"/><path d="M12 4.6v2.2M5.6 6.8l2 1.5M18.4 6.8l-2 1.5" fill="none" stroke="#FFF8F0" stroke-width="1.5" stroke-linecap="round" opacity=".65"/>',
  boonBramblePact:
    '<path d="M5 20.4c2.7-1.2 4.6-3.8 6.4-7 1.6-2.9 3.8-5.3 6.4-6.8" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/><path d="M11.4 12.4C8.8 10.6 8.8 7.4 11.4 5.6c2.6 1.8 2.6 5 0 6.8z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M8 16.4l4 .4-2.4 2.4zM11.6 10.4l3.8-.4-1.6 2.6zM15.4 5.8l3.2-.6-1.4 2.6zM15.2 17.2c-.6-1.6.2-3 1.8-3.6.5 1.6-.2 3-1.8 3.6z" fill="currentColor"/><path d="M18.2 3.8c.3 1.5 1 2.2 2.5 2.5-1.5.3-2.2 1-2.5 2.5-.3-1.5-1-2.2-2.5-2.5 1.5-.3 2.2-1 2.5-2.5z" fill="currentColor" opacity=".75"/>',
  boonPrismHeart:
    '<path d="M12 20.2s-7-4.1-7-9.1A4.1 4.1 0 0 1 12 8.4a4.1 4.1 0 0 1 7 2.7c0 5-7 9.1-7 9.1z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M12 10.2l2.2 3.2L12 16.6l-2.2-3.2z" fill="#FFF8F0"/><path d="M3 4.2l2.3 2.3M21 4.2l-2.3 2.3M12 1.6v2.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  boonChainSpark:
    '<path d="M9.2 14.8l5.6-5.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M7.8 16.2l-1.7 1.7a3.1 3.1 0 0 1-4.4-4.4l3.2-3.2a3.1 3.1 0 0 1 4.4 0" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" transform="translate(1.8 0)"/><path d="M16.2 7.8l1.7-1.7a3.1 3.1 0 0 1 4.4 4.4l-3.2 3.2a3.1 3.1 0 0 1-4.4 0" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" transform="translate(-1.8 0)"/><path d="M12.4 3.8l-2.8 5.4h3.1l-1 4.9 3.9-6.1h-3.1l1.1-4.2z" fill="currentColor" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>',
  boonLongEcho:
    '<path d="M7 6.2l3.2 4.4-1.4 8.6H5.2l-1.4-8.6z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M14 8.6a7 7 0 0 1 0 8" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2"/><path d="M17.4 6.2a11 11 0 0 1 0 12.8" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" opacity=".75"/><path d="M20.8 4a15 15 0 0 1 0 17.2" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" opacity=".5"/>',
  boonEchoChamber:
    '<path d="M12 12L4.6 5M12 12l7.4-7M12 12l-7.4 7M12 12l7.4 7" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2"/><circle cx="4.4" cy="4.8" r="2.3" fill="currentColor"/><circle cx="19.6" cy="4.8" r="2.3" fill="currentColor"/><circle cx="4.4" cy="19.2" r="2.3" fill="currentColor"/><circle cx="19.6" cy="19.2" r="2.3" fill="currentColor"/><path d="M12 7.2l3.6 4.8-3.6 4.8L8.4 12z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M12 9.8l1.6 2.2-1.6 2.2-1.6-2.2z" fill="#FFF8F0"/>',
  boonCaveIn:
    '<path d="M2.6 2.8h18.8l-3 4.2-2.2-1.2L12 16.4 8 5.8 5.4 7.4z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M6 20.6l2.4-2M18 20.6l-2.4-2M12 21.4v-1.6" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.1"/><path d="M4.6 12.2v3M19.4 12.2v3" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.9" opacity=".6"/>',
  boonLanternHeart:
    '<path d="M8.4 5.6a3.6 3.6 0 0 1 7.2 0" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"/><path d="M6.4 6.8h11.2l1.4 12.4H5z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M12 16.4s-3.8-2.1-3.8-4.6a2.1 2.1 0 0 1 3.8-1.2 2.1 2.1 0 0 1 3.8 1.2c0 2.5-3.8 4.6-3.8 4.6z" fill="#FFF8F0"/><path d="M5.6 21.6h12.8" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"/><path d="M2 11.4l1.4.4M22 11.4l-1.4.4" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" opacity=".7"/>',
  boonSlowGlass:
    '<path d="M6.4 2.8h11.2v2.4c0 2.1-2.2 4-5.6 6.2 3.4 2.2 5.6 4.1 5.6 6.2v2.6H6.4v-2.6c0-2.1 2.2-4 5.6-6.2-3.4-2.2-5.6-4.1-5.6-6.2V2.8z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M9.2 5.4h5.6c-.9 1.4-2.8 2.6-2.8 4.1 0 1.3 1.9 2.5 2.8 3.9H9.2c.9-1.4 2.8-2.6 2.8-3.9 0-1.5-1.9-2.7-2.8-4.1z" fill="#FFF8F0" opacity=".82"/><path d="M12 7.2v2.6l1.7 1" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 14.2l1.4 2.2 2.2 1.1-2.4.5-1.2 1.6-1.1-1.8-1.8-.6 1.8-.8z" fill="currentColor" opacity=".8"/>',
  boonBigBang:
    '<path d="M12 1.8l2.3 5.3 5.7-1.5-2.3 5.1 4.5 3.5-5.8 1.2 1.1 5.7-5.5-2.7-5.5 2.7 1.1-5.7-5.8-1.2 4.5-3.5-2.3-5.1 5.7 1.5z" fill="currentColor" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><circle cx="12" cy="11" r="3.2" fill="#FFF8F0" opacity=".9"/><path d="M12 8.2l1 2.1 2.2.4-1.6 1.5.4 2.2-2-1.1-2 1.1.4-2.2-1.6-1.5 2.2-.4z" fill="currentColor"/><path d="M4.4 4.2l1.6 1.6M19.6 4.2l-1.6 1.6M2.6 12.8l1.8-.4M21.4 12.8l-1.8-.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" opacity=".75"/>',
  boonFireWalker:
    '<path d="M10.4 3.6h4.4v5.6c0 1.2.6 1.9 2 2.4 2 .7 3 1.7 3 3.3v1.5H8.8v-1.5c0-1.2.6-2 1.6-2.8.8-.7 1.2-1.4 1.2-2.4V3.6z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M10.2 16.4h9.1" stroke="#FFF8F0" stroke-width="1.5" stroke-linecap="round" opacity=".8"/><path d="M4.2 9.2c.4 2 2.2 2.8 2.2 4.8 0 1.4-1 2.4-2.4 2.4-1.4 0-2.4-1-2.4-2.5 0-1.4.9-2 1.3-3.2.5.8.9 1 1.3.9-.1-.8-.1-1.5 0-2.4z" fill="currentColor" opacity=".78"/><path d="M3.4 20.6c1.6-1.1 3.2-1.1 4.8 0 1.6-1.1 3.2-1.1 4.8 0 1.6-1.1 3.2-1.1 4.8 0" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" opacity=".65"/>',
  boonGlassblower:
    '<path d="M3.4 20.4l8.2-8.2" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M10.4 11.4l2.6 2.6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="16.2" cy="7.8" r="5.4" fill="currentColor" opacity=".3"/><circle cx="16.2" cy="7.8" r="5.4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M13.6 7.6a2.8 2.8 0 0 1 2.6-2.1" fill="none" stroke="#FFF8F0" stroke-width="1.8" stroke-linecap="round"/><path d="M19.4 14.6c.3 1.3.9 1.9 2.2 2.2-1.3.3-1.9.9-2.2 2.2-.3-1.3-.9-1.9-2.2-2.2 1.3-.3 1.9-.9 2.2-2.2z" fill="currentColor" opacity=".85"/><path d="M4.6 15.6c.3 1.1.8 1.6 1.9 1.9-1.1.3-1.6.8-1.9 1.9-.3-1.1-.8-1.6-1.9-1.9 1.1-.3 1.6-.8 1.9-1.9z" fill="currentColor" opacity=".6"/>',
  boonCurlingStone:
    '<path d="M2.8 17.4c2.8-1.8 6-2.2 9.2-1.6 3 .6 5.8.4 8.2-1" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" opacity=".72"/><path d="M6.4 14.8h11.2c1.9 0 3.2 1.5 3.2 3.4 0 1.9-1.3 3.4-3.2 3.4H6.4c-1.9 0-3.2-1.5-3.2-3.4 0-1.9 1.3-3.4 3.2-3.4z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M7.6 12.6c0-1.8 1.5-3.4 3.4-3.4h2.4c1.9 0 3.4 1.6 3.4 3.4v1.6H7.6z" fill="#FFF8F0" opacity=".88"/><path d="M9.6 9.4V5.8c0-.9.7-1.6 1.6-1.6h2c.9 0 1.6.7 1.6 1.6v3.6" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/><path d="M5.6 18.4h13" stroke="#FFF8F0" stroke-width="1.5" stroke-linecap="round" opacity=".78"/>',
  boonAvalanche:
    '<path d="M2.6 19.4l4.6-9.2 3.2 3.2 4-8.6 6.8 14.6z" fill="currentColor" opacity=".32"/><path d="M20.6 19.2c-2.6.9-5.4.5-7.2-1.1-1.4 1.3-3 2-4.8 1.7-1.8-.3-3.4-1.4-4.4-3.1 1.8.2 3.2-.1 4.4-1.1 1.4 1.2 3.2 1.6 4.8 1 1.8-.7 3.6-1.9 5.4-3.7.6 2 .8 4.1 1.8 6.3z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="8.4" cy="7.2" r="1.7" fill="currentColor"/><circle cx="16.4" cy="4.6" r="1.3" fill="currentColor" opacity=".8"/><circle cx="12.4" cy="9.4" r="1.1" fill="currentColor" opacity=".7"/><path d="M4.2 20.6h15.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" opacity=".6"/>',
  boonDeepFreeze:
    '<rect x="3" y="3.2" width="18" height="17.6" rx="3.4" fill="currentColor" opacity=".3" stroke="currentColor" stroke-width="1.8"/><path d="M12 6.2v11.6M7 9.1l10 5.8M17 9.1l-10 5.8" fill="none" stroke="#FFF8F0" stroke-width="1.7" stroke-linecap="round"/><path d="M12 6.2l-1.6 1.5M12 6.2l1.6 1.5M12 17.8l-1.6-1.5M12 17.8l1.6-1.5M7 9.1l2.1.2M7 9.1l.3 2M17 14.9l-2.1-.2M17 14.9l-.3-2M17 9.1l-1.1 1.8M17 9.1l-2 .7M7 14.9l1.1-1.8M7 14.9l2-.7" fill="none" stroke="#FFF8F0" stroke-width="1.5" stroke-linecap="round"/>',
  boonColdSnap:
    '<path d="M12 2.4v19.2M3.7 7.2l16.6 9.6M20.3 7.2L3.7 16.8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M12 2.4l-2 2M12 2.4l2 2M12 21.6l-2-2M12 21.6l2-2M4.9 10.4l2.6-.6M4.4 6.9l1.5 2.2M19.1 10.4l-2.6-.6M19.6 6.9l-1.5 2.2M4.9 13.6l2.6.6M4.4 17.1l1.5-2.2M19.1 13.6l-2.6.6M19.6 17.1l-1.5-2.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="12" r="2.2" fill="#FFF8F0"/>',
  boonLongDusk:
    '<ellipse cx="12" cy="17.2" rx="9.4" ry="3.8" fill="currentColor" opacity=".35" stroke="currentColor" stroke-width="1.8"/><path d="M15.6 3.2a6.2 6.2 0 1 0 3.6 9.6 5.2 5.2 0 0 1-3.6-9.6z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M6.4 17.2h11.2" stroke="#FFF8F0" stroke-width="1.6" stroke-linecap="round" opacity=".85"/>',
  boonMothSwarm:
    '<path d="M9.6 12.6C6.2 6.2 2.6 6.4 3 9.4c.3 2.6 2.4 3.6 4.6 3.8-2.2.5-3 2.6-1.6 4 1.5 1.4 3.2-.4 3.6-2.6.4 2.2 2.1 4 3.6 2.6 1.4-1.400.6-3.5-1.6-4 2.2-.2 4.3-1.2 4.6-3.8.4-3-3.2-3.2-6.6 3.2z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M9.6 12.2v4.2M9.6 12l-1.6-2.4M9.6 12l1.6-2.4" stroke="#FFF8F0" stroke-width="1.3" stroke-linecap="round"/><circle cx="18.6" cy="5" r="1.9" fill="currentColor"/><circle cx="19.4" cy="17.8" r="1.5" fill="currentColor" opacity=".75"/>',
  boonPatientPaws:
    '<path d="M2.4 9.2C5 5.6 8.3 3.8 12 3.8s7 1.8 9.6 5.4C19 12.8 15.7 14.6 12 14.6S5 12.8 2.4 9.2z" fill="currentColor" opacity=".32" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><ellipse cx="12" cy="9.2" rx="2" ry="3.8" fill="currentColor"/><circle cx="7.8" cy="18.4" r="1.4" fill="currentColor"/><circle cx="10.6" cy="17" r="1.4" fill="currentColor"/><circle cx="13.6" cy="17" r="1.4" fill="currentColor"/><circle cx="16.4" cy="18.4" r="1.4" fill="currentColor"/><ellipse cx="12.1" cy="20.8" rx="3.2" ry="2" fill="currentColor"/>',
  boonNightWalker:
    '<path d="M10.4 2.8a9.4 9.4 0 1 0 10.8 12.8 7.6 7.6 0 0 1-10.8-12.8z" fill="currentColor" opacity=".34" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><ellipse cx="14.4" cy="14" rx="3" ry="2.4" fill="currentColor"/><circle cx="10.6" cy="10.8" r="1.3" fill="currentColor"/><circle cx="13" cy="8.8" r="1.3" fill="currentColor"/><circle cx="16.2" cy="8.8" r="1.3" fill="currentColor"/><circle cx="18.4" cy="11" r="1.3" fill="currentColor"/>',
  boonBoldInk:
    '<path d="M6.6 9.4h10.8l1.8 3v6.2a2.4 2.4 0 0 1-2.4 2.4H7.2a2.4 2.4 0 0 1-2.4-2.4v-6.2z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8.6 6.2h6.8" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/><path d="M9.4 18.2l2.6-5.8 2.6 5.8M10.3 16.5h3.4" fill="none" stroke="#FFF8F0" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  boonFootnote:
    '<path d="M4 3.6h12.4v16.8H4z" fill="currentColor" opacity=".3" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M6.8 7.4h6.8M6.8 10.6h6.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M6.8 14.2h3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M17 11.6v8.4M13.4 13.7l7.2 4.2M20.6 13.7l-7.2 4.2" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>',
  boonRhyme:
    '<path d="M3.2 5.6c2-.7 3.9-.5 5.8.6 1.9-1.1 3.8-1.3 5.8-.6v8.8c-2-.6-3.9-.4-5.8.6-1.9-1-3.8-1.2-5.8-.6z" fill="currentColor"/><path d="M9 6.6v8" stroke="#FFF8F0" stroke-width="1.3"/><path d="M17.2 8.8c1.3-.2 2.5-.1 3.8.3v9.6c-2-.6-4.1-.4-6.2.7-2-1.1-4.1-1.3-6.2-.7" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" opacity=".75"/>',
  boonAuthorsHand:
    '<path d="M20.8 2.6C14.6 3.6 10 7.8 8.2 14.2l1.9 1.5C15.8 13.7 19.6 9 20.8 2.6z" fill="currentColor"/><path d="M8.9 15.4l7.2-8" stroke="#FFF8F0" stroke-width="1.2" stroke-linecap="round"/><path d="M8.6 15.2L6.4 18.4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M3 20.8c2.2-2.6 3.8 1 6 .1s3.2-1.9 5-.4 3.6.9 6.2-.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  paw: '<ellipse cx="6.4" cy="10.2" rx="2.1" ry="2.8" fill="currentColor"/><ellipse cx="17.6" cy="10.2" rx="2.1" ry="2.8" fill="currentColor"/><ellipse cx="9.8" cy="6.2" rx="2.1" ry="2.8" fill="currentColor"/><ellipse cx="14.2" cy="6.2" rx="2.1" ry="2.8" fill="currentColor"/><path d="M12 11.4c2.8 0 5.4 2.4 5.4 5 0 2-1.6 3.2-3.6 3.2-1 0-1.4-.4-1.8-.4s-.8.4-1.8.4c-2 0-3.6-1.2-3.6-3.2 0-2.6 2.6-5 5.4-5z" fill="currentColor"/>',
};

export function isIconName(name: string | null | undefined): name is IconName {
  return !!name && Object.hasOwn(PATHS, name);
}

export function icon(name: IconName, cls = ''): string {
  return `<svg class="af-icon ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${PATHS[name]}</svg>`;
}

/** Faceted gem used as a dot, element mark, or notch ornament. */
export function gemMarkup(el: Element | null | undefined, cls = ''): string {
  const info = elementInfo(el);
  return `<svg class="af-gem ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false" data-el="${info.key}">
    <path d="M7 3.4h10l4.2 5.9L12 21 2.8 9.3 7 3.4z" fill="${info.color}" stroke="#1E1B4B" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M7 3.4l2 5.9h6l2-5.9" fill="${info.light}" stroke="#1E1B4B" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M9 9.3L12 21l3-11.7" fill="none" stroke="#1E1B4B" stroke-width="1.4" stroke-linejoin="round" opacity=".55"/>
    <path d="M2.8 9.3h6.2M15 9.3h6.2" fill="none" stroke="#1E1B4B" stroke-width="1.4" opacity=".55"/>
    <path d="M9.4 5.2h2.2l-.9 2.6H8.4l1-2.6z" fill="#FFF8F0" opacity=".8"/>
  </svg>`;
}

/** Large custom emblem per element, used on boon cards and summary chips. */
export function emblemMarkup(el: Element | null | undefined, cls = ''): string {
  const info = elementInfo(el);
  const ink = '#1E1B4B';
  let art: string;
  switch (info.key) {
    case 'fire':
      art = `
        <path d="M33.5 5.5c1.8 8.8 12.4 12.8 15.2 22.7 4.7 13.7-4.2 28.2-16.6 28.2-11.4 0-20-9.2-18-21.4 1.4-8.4 7.9-11.8 10.9-18.9 1.6 5.3 4.4 7.2 6.4 7.2 0-6.3 1-12 2.1-17.8z" fill="${info.color}" stroke="${ink}" stroke-width="3.2" stroke-linejoin="round"/>
        <path d="M32.4 27.6c1.2 5 8.6 8.6 9.6 15.7 1 7.5-3.8 13-9.4 13-5.2 0-10.8-4.5-9.4-12 .9-4.8 4.4-6.8 5.6-11 1.8 2.8 2.9 3.7 4.3 3.7 0-3.6-.2-6.4-.7-9.4z" fill="${info.light}" stroke="${ink}" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M32 44.4c1.7 2.2 3.7 4.6 1.9 7.6-2.7.4-5-1.7-4.2-4.7.5-1.4 1.5-2.1 2.3-2.9z" fill="#FFF8F0"/>
        <path d="M48.5 12.6c.3 2.1 1.3 3.1 3.4 3.4-2.1.3-3.1 1.3-3.4 3.4-.3-2.1-1.3-3.1-3.4-3.4 2.1-.3 3.1-1.3 3.4-3.4z" fill="${info.light}" stroke="${ink}" stroke-width="1.8" stroke-linejoin="round"/>`;
      break;
    case 'water':
      art = `
        <path d="M32 6.4C25.2 17.6 12 27 12 39.6 12 50.8 20.9 58 32 58s20-7.2 20-18.4C52 27 38.8 17.6 32 6.4z" fill="${info.color}" stroke="${ink}" stroke-width="3.2" stroke-linejoin="round"/>
        <path d="M17.4 39.6c2.8-5 7.6-6.4 12.1-4.3 3.8 1.8 7.4 1.4 10.9-1.6" fill="none" stroke="${info.light}" stroke-width="3.4" stroke-linecap="round"/>
        <path d="M20.2 46.4c2.2 4 6.4 6.2 11.4 6.2 4.4 0 8.4-2 10.9-5.4" fill="none" stroke="#FFF8F0" stroke-width="2.8" stroke-linecap="round" opacity=".8"/>
        <circle cx="25.4" cy="29.6" r="3.4" fill="#FFF8F0" opacity=".85"/>
        <circle cx="40.6" cy="22.4" r="2.2" fill="#FFF8F0" opacity=".75"/>`;
      break;
    case 'light':
      art = `
        <g stroke="${ink}" stroke-width="2.8" stroke-linejoin="round">
          <path d="M32 3.4l4.4 9.6-4.4 3.4-4.4-3.4L32 3.4z" fill="${info.light}"/>
          <path d="M32 60.6L27.6 51l4.4-3.4 4.4 3.4-4.4 9.6z" fill="${info.light}"/>
          <path d="M3.4 32l9.6-4.4 3.4 4.4-3.4 4.4L3.4 32z" fill="${info.light}"/>
          <path d="M60.6 32L51 36.4 47.6 32l3.4-4.4L60.6 32z" fill="${info.light}"/>
          <path d="M11.8 11.8l9.4 4.4-1.4 5-5 1.4-3-10.8z" fill="${info.color}"/>
          <path d="M52.2 11.8l-9.4 4.4 1.4 5 5 1.4 3-10.8z" fill="${info.color}"/>
          <path d="M11.8 52.2l9.4-4.4-1.4-5-5-1.4-3 10.8z" fill="${info.color}"/>
          <path d="M52.2 52.2l-9.4-4.4 1.4-5 5-1.4 3 10.8z" fill="${info.color}"/>
          <circle cx="32" cy="32" r="15" fill="${info.color}"/>
        </g>
        <circle cx="32" cy="32" r="10.4" fill="${info.light}" stroke="${ink}" stroke-width="2.1"/>
        <path d="M32 23.4l2.2 5.4 5.6.5-4.3 3.8 1.3 5.5L32 35.8l-4.8 2.8 1.3-5.5-4.3-3.8 5.6-.5L32 23.4z" fill="#FFF8F0" stroke="${ink}" stroke-width="1.7" stroke-linejoin="round"/>`;
      break;
    case 'wind':
      art = `
        <g fill="none" stroke-linecap="round" stroke-linejoin="round">
          <path d="M8 22c7-7.4 18.6-8.6 27.4-3.7" stroke="${ink}" stroke-width="9.6"/>
          <path d="M31.6 13.2c4-4.2 10.6-3 12.4 2.2 1.6 4.6-2.6 8.6-7.2 7.4" stroke="${ink}" stroke-width="9.6"/>
          <path d="M10.4 34.4c8.8-5 20-3.8 28.2 2.6" stroke="${ink}" stroke-width="9.6"/>
          <path d="M32.8 31.4c5.4-2.8 11 .6 10.6 5.6-.4 4.8-6.2 7-10.4 4" stroke="${ink}" stroke-width="9.6"/>
          <path d="M8 46.2c6.2-3.4 13.4-3.4 20 0" stroke="${ink}" stroke-width="9.6"/>
          <path d="M8 22c7-7.4 18.6-8.6 27.4-3.7" stroke="${info.color}" stroke-width="4.6"/>
          <path d="M31.6 13.2c4-4.2 10.6-3 12.4 2.2 1.6 4.6-2.6 8.6-7.2 7.4" stroke="${info.light}" stroke-width="4.6"/>
          <path d="M10.4 34.4c8.8-5 20-3.8 28.2 2.6" stroke="${info.light}" stroke-width="4.6"/>
          <path d="M32.8 31.4c5.4-2.8 11 .6 10.6 5.6-.4 4.8-6.2 7-10.4 4" stroke="${info.color}" stroke-width="4.6"/>
          <path d="M8 46.2c6.2-3.4 13.4-3.4 20 0" stroke="${info.color}" stroke-width="4.6"/>
        </g>
        <path d="M48.4 44.4c.3 2.3 1.4 3.4 3.8 3.8-2.4.4-3.5 1.5-3.8 3.8-.4-2.3-1.5-3.4-3.8-3.8 2.3-.4 3.4-1.5 3.8-3.8z" fill="${info.light}" stroke="${ink}" stroke-width="1.7" stroke-linejoin="round"/>`;
      break;
    case 'earth':
      art = `
        <path d="M32 58V27" fill="none" stroke="${ink}" stroke-width="10" stroke-linecap="round"/>
        <path d="M32 58V27" fill="none" stroke="${info.dark}" stroke-width="5" stroke-linecap="round"/>
        <path d="M31.6 34.6C19.6 35.8 9.4 27.4 7.2 14.6c13-1.6 24 4.4 28 14.6l-3.6 5.4z" fill="${info.color}" stroke="${ink}" stroke-width="3.2" stroke-linejoin="round"/>
        <path d="M31.8 39.4c11.8-1.6 21.6-9.6 24.8-21.4-12.6-.6-23 5.4-27 15.4l2.2 6z" fill="${info.dark}" stroke="${ink}" stroke-width="3.2" stroke-linejoin="round"/>
        <path d="M13.4 19.4c7.6 1.6 13.4 5.8 17 11.4M39.4 35.4c5.8-3.6 10.6-8.6 13.6-14.8" fill="none" stroke="${info.light}" stroke-width="2.6" stroke-linecap="round" opacity=".85"/>
        <path d="M17.4 50c4.8-3 9.6-3 14.4-.2 4.2-2.8 8.6-3 13-1" fill="none" stroke="${info.dark}" stroke-width="3.2" stroke-linecap="round" opacity=".6"/>`;
      break;
    default:
      art = `
        <path d="M32 4.4c1.4 11.4 5.6 15.6 17 17-11.4 1.4-15.6 5.6-17 17-1.4-11.4-5.6-15.6-17-17 11.4-1.4 15.6-5.6 17-17z" fill="${info.color}" stroke="${ink}" stroke-width="3.2" stroke-linejoin="round"/>
        <path d="M32 18.5c.8 5.8 2.8 7.8 8.6 8.6-5.8.8-7.8 2.8-8.6 8.6-.8-5.8-2.8-7.8-8.6-8.6 5.8-.8 7.8-2.8 8.6-8.6z" fill="${info.light}"/>
        <path d="M49.6 39.4c.4 3.3 1.8 4.7 5 5.1-3.2.4-4.6 1.8-5 5.1-.5-3.3-1.9-4.7-5.1-5.1 3.2-.4 4.6-1.8 5.1-5.1z" fill="${info.light}" stroke="${ink}" stroke-width="2" stroke-linejoin="round"/>
        <path d="M14.2 39.4c.3 2.3 1.4 3.4 3.8 3.8-2.4.4-3.5 1.5-3.8 3.8-.4-2.3-1.5-3.4-3.8-3.8 2.3-.4 3.4-1.5 3.8-3.8z" fill="${info.light}" stroke="${ink}" stroke-width="1.8" stroke-linejoin="round"/>`;
  }
  return `<svg class="af-emblem ${cls}" viewBox="0 0 64 64" aria-hidden="true" focusable="false" data-el="${info.key}">${art}</svg>`;
}

/** Tiny elemental veneer lines for boon illustration backgrounds. */
export function boonBurstMarkup(el: Element | null | undefined): string {
  const info = elementInfo(el);
  const rays = Array.from({ length: 14 }, (_, i) => {
    const a = (i / 14) * Math.PI * 2;
    const x1 = 100 + Math.cos(a) * 44;
    const y1 = 100 + Math.sin(a) * 44;
    const x2 = 100 + Math.cos(a) * (i % 2 ? 78 : 94);
    const y2 = 100 + Math.sin(a) * (i % 2 ? 78 : 94);
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${info.light}" stroke-width="${i % 2 ? 4 : 6}" stroke-linecap="round" opacity="${i % 2 ? 0.55 : 0.38}"/>`;
  }).join('');
  return `<svg class="boon-rays" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient id="boon-glow-${info.key}" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stop-color="${info.light}" stop-opacity="0.95"/>
        <stop offset="0.55" stop-color="${info.color}" stop-opacity="0.32"/>
        <stop offset="1" stop-color="${info.pale}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <circle cx="100" cy="100" r="98" fill="url(#boon-glow-${info.key})"/>
    ${rays}
    <circle cx="100" cy="100" r="52" fill="${info.pale}" stroke="${info.color}" stroke-width="4" opacity=".9"/>
    <circle cx="100" cy="100" r="60" fill="none" stroke="${info.color}" stroke-width="2.5" stroke-dasharray="2 9" stroke-linecap="round" opacity=".7"/>
  </svg>`;
}
