import { isKeyMode } from './keys.ts';
import type { StageCard, StageId, StagePick } from '../core/contracts.ts';
import type { KeyMode } from './keys.ts';
import { WILDS } from './data.ts';
import { formatTime } from './format.ts';
import { createPadListener } from './gamepad.ts';
import { icon } from './icons.ts';
import {
  buildMapSlots,
  buildSecondSlots,
  initialMapFocus,
  mapTravelStop,
  moveMapFocus,
  type MapSlot,
} from './map-logic.ts';

const SCENE_ART: readonly string[] = [
  `<svg class="map-art-svg" viewBox="0 0 240 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="mapArt0Sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#3f83f1"/><stop offset=".58" stop-color="#8ec2ff"/><stop offset="1" stop-color="#dff3ff"/>
      </linearGradient>
      <radialGradient id="mapArt0Sun" cx=".5" cy=".5" r=".5">
        <stop offset="0" stop-color="#fffbe8"/><stop offset=".5" stop-color="#fde68a"/><stop offset="1" stop-color="#fde68a" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="mapArt0Rock" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#8a78d8"/><stop offset="1" stop-color="#45368f"/>
      </linearGradient>
      <linearGradient id="mapArt0Water" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#f0fbff"/><stop offset=".45" stop-color="#8bdcff"/><stop offset="1" stop-color="#38bdf8"/>
      </linearGradient>
    </defs>
    <rect width="240" height="120" fill="url(#mapArt0Sky)"/>
    <circle cx="198" cy="22" r="34" fill="url(#mapArt0Sun)"/>
    <circle cx="198" cy="22" r="11" fill="#fff3bf"/>
    <g fill="#fffdf8">
      <ellipse cx="48" cy="26" rx="26" ry="8" opacity=".92"/>
      <ellipse cx="62" cy="21" rx="16" ry="10" opacity=".92"/>
      <ellipse cx="35" cy="23" rx="13" ry="7" opacity=".88"/>
      <ellipse cx="196" cy="66" rx="34" ry="9" opacity=".6"/>
      <ellipse cx="213" cy="61" rx="17" ry="9" opacity=".55"/>
      <ellipse cx="22" cy="86" rx="30" ry="8" opacity=".5"/>
    </g>
    <ellipse cx="114" cy="58" rx="58" ry="11" fill="#c7f9dc" opacity=".4"/>
    <path d="M52 58c4 15 16 23 33 28 10 3 17 11 25 20 9-9 18-16 33-20 17-5 30-14 33-28-15 7-39 10-62 10s-47-3-62-10z" fill="url(#mapArt0Rock)" stroke="#1e1b4b" stroke-width="2.4" stroke-linejoin="round"/>
    <ellipse cx="113" cy="57" rx="62" ry="12" fill="#5fd06a" stroke="#1e1b4b" stroke-width="2.4"/>
    <path d="M66 55c14-8 80-8 94 0-14 5-80 5-94 0z" fill="#a7f3a0" opacity=".55"/>
    <path d="M92 55V31" stroke="#1e1b4b" stroke-width="6" stroke-linecap="round"/>
    <path d="M92 55V31" stroke="#9a6b45" stroke-width="3" stroke-linecap="round"/>
    <circle cx="80" cy="30" r="9" fill="#46bf60" stroke="#1e1b4b" stroke-width="2.2"/>
    <circle cx="104" cy="30" r="9" fill="#46bf60" stroke="#1e1b4b" stroke-width="2.2"/>
    <circle cx="92" cy="24" r="13" fill="#34a853" stroke="#1e1b4b" stroke-width="2.4"/>
    <circle cx="88" cy="20" r="6" fill="#8be28a" opacity=".8"/>
    <path d="M146 58c4 17 2 34 5 48 1 6 6 6 7 0 3-14 1-31 4-48z" fill="url(#mapArt0Water)" stroke="#1e1b4b" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M150 64c1 14 0 26 1 38" fill="none" stroke="#fff" stroke-width="1.8" opacity=".8" stroke-linecap="round"/>
    <ellipse cx="154" cy="107" rx="13" ry="4.5" fill="#e0f7ff" stroke="#1e1b4b" stroke-width="1.8"/>
    <circle cx="108" cy="57" r="2.2" fill="#f9a8d4"/>
    <circle cx="126" cy="60" r="2.2" fill="#fff"/>
    <circle cx="76" cy="60" r="2" fill="#fde68a"/>
  </svg>`,
  `<svg class="map-art-svg" viewBox="0 0 240 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="mapArt1Bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#2a2168"/><stop offset="1" stop-color="#120e3a"/>
      </linearGradient>
      <linearGradient id="mapArt1Wall" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#5a4bb4"/><stop offset="1" stop-color="#2c236d"/>
      </linearGradient>
      <radialGradient id="mapArt1Lake" cx=".5" cy=".5" r=".5">
        <stop offset="0" stop-color="#e0fbff"/><stop offset=".4" stop-color="#5ee0ff" stop-opacity=".9"/><stop offset="1" stop-color="#2563eb" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="240" height="120" fill="url(#mapArt1Bg)"/>
    <g fill="#3c318c" opacity=".7">
      <path d="M22 0l6 18 5-18z"/><path d="M62 0l8 26 7-26z"/><path d="M104 0l6 20 6-20z"/><path d="M160 0l7 24 7-24z"/><path d="M206 0l5 16 6-16z"/>
    </g>
    <path d="M0 0h62c3 26-11 38-11 62 0 24 16 32 16 46H0z" fill="url(#mapArt1Wall)" stroke="#1e1b4b" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M240 0h-58c-3 26 11 36 11 60 0 24-14 32-14 48h61z" fill="url(#mapArt1Wall)" stroke="#1e1b4b" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M60 0h120c-5 24-28 34-60 34S65 24 60 0z" fill="url(#mapArt1Wall)" stroke="#1e1b4b" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M0 120V98c30-9 62-13 120-13s90 4 120 13v22z" fill="#19134a" stroke="#1e1b4b" stroke-width="2.4"/>
    <ellipse cx="120" cy="101" rx="72" ry="17" fill="url(#mapArt1Lake)"/>
    <ellipse cx="120" cy="101" rx="49" ry="11" fill="#38bdf8" opacity=".7"/>
    <ellipse cx="120" cy="101" rx="36" ry="6.5" fill="#a5f3fc" opacity=".55"/>
    <g stroke="#fff" stroke-width="1.8" opacity=".65" stroke-linecap="round">
      <path d="M94 99h10"/><path d="M130 98h17"/><path d="M112 104h14"/>
    </g>
    <g fill="#c4f8ff" opacity=".32">
      <circle cx="69" cy="45" r="14"/><circle cx="155" cy="48" r="15"/><circle cx="120" cy="98" r="22"/>
    </g>
    <g stroke="#1e1b4b" stroke-width="2.2" stroke-linejoin="round">
      <path d="M70 89l-5-30 9-12 10 12-5 30z" fill="#67e8f9"/>
      <path d="M65 52l9 8 7-8-7-5z" fill="#e0f7ff" stroke="none"/>
      <path d="M86 93l-3-20 6-8 6 8-3 20z" fill="#f9a8d4"/>
      <path d="M94 93l-2-14 5-7 5 7-3 14z" fill="#c4b5fd"/>
      <path d="M158 90l-4-26 8-10 8 10-4 26z" fill="#a78bfa"/>
      <path d="M153 58l9 8 7-8-7-5z" fill="#ede9fe" stroke="none"/>
      <path d="M142 94l-3-18 6-8 6 8-3 18z" fill="#67e8f9"/>
      <path d="M170 94l-2-14 5-6 5 6-3 14z" fill="#f9a8d4"/>
    </g>
  </svg>`,
  `<svg class="map-art-svg" viewBox="0 0 240 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="mapArt2Sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#6b2d5c"/><stop offset=".38" stop-color="#c2534c"/><stop offset=".72" stop-color="#f6a56b"/><stop offset="1" stop-color="#ffe2a8"/>
      </linearGradient>
      <linearGradient id="mapArt2Hollow" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#3a2038"/><stop offset="1" stop-color="#1c0f24"/>
      </linearGradient>
      <linearGradient id="mapArt2Lava" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#ffb347"/><stop offset=".5" stop-color="#ffe27a"/><stop offset="1" stop-color="#ff8a3c"/>
      </linearGradient>
      <radialGradient id="mapArt2Glow" cx=".5" cy=".5" r=".5">
        <stop offset="0" stop-color="#fff6cf"/><stop offset=".45" stop-color="#ffc46b" stop-opacity=".9"/><stop offset="1" stop-color="#ff7a3c" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="240" height="120" fill="url(#mapArt2Sky)"/>
    <ellipse cx="120" cy="34" rx="76" ry="26" fill="#ffe4b5" opacity=".35"/>
    <circle cx="120" cy="22" r="13" fill="#fff3d0" opacity=".9"/>
    <circle cx="120" cy="22" r="20" fill="#ffd27a" opacity=".28"/>
    <path d="M0 54L34 22l18 16 16-12 20 20 16-10 16 10 20-22 18 18 22-16 30 30v18H0z" fill="#4a2a44" opacity=".65"/>
    <path d="M0 62c24-12 44-16 70-12 28 4 46-8 74-8 26 0 44 12 68 8 12-2 20-2 28 0v70H0z" fill="url(#mapArt2Hollow)"/>
    <ellipse cx="120" cy="70" rx="92" ry="22" fill="url(#mapArt2Glow)" opacity=".9"/>
    <path d="M22 74c26-10 42-14 68-10 20 4 36 8 56 2 22-6 40-4 62 8v12c-26-8-44-10-66-4-22 6-40 4-62-2-22-4-38 0-58 8z" fill="#231428" stroke="#120a1c" stroke-width="2"/>
    <path d="M52 84c24-6 40-6 62-2 24 4 42 2 66-4v10c-24 6-44 8-68 4-22-4-38-4-60 2z" fill="#2e1a32"/>
    <ellipse cx="92" cy="76" rx="17" ry="4.5" fill="url(#mapArt2Lava)"/>
    <ellipse cx="152" cy="82" rx="21" ry="5" fill="url(#mapArt2Lava)"/>
    <ellipse cx="124" cy="90" rx="12" ry="3.2" fill="#ffcf6e" opacity=".9"/>
    <g fill="none" stroke="#ffb347" stroke-width="1.6" stroke-linecap="round" opacity=".8">
      <path d="M60 70l16-4 14 5"/><path d="M116 70l14 2 12-6"/><path d="M172 72l14-2 12 4"/>
    </g>
    <g fill="#1a0e22" stroke="#0f0818" stroke-width="1.4" stroke-linejoin="round">
      <path d="M28 58h9l3 22h-14z"/><path d="M40 62h7l2 18h-11z"/>
      <path d="M188 56h10l4 24h-16z"/><path d="M202 62h7l2 18h-11z"/>
    </g>
    <path d="M156 56h10l2-26h-14z" fill="#1b0f24" stroke="#0f0818" stroke-width="1.6"/>
    <ellipse cx="161" cy="30" rx="7" ry="3" fill="#ff9d4d"/>
    <g fill="#ffd27a">
      <circle cx="158" cy="24" r="1.6" opacity=".9"/><circle cx="166" cy="19" r="1.3" opacity=".75"/>
      <circle cx="154" cy="17" r="1.1" opacity=".7"/><circle cx="170" cy="14" r="1" opacity=".55"/>
      <circle cx="60" cy="44" r="1.4" opacity=".8"/><circle cx="84" cy="32" r="1.1" opacity=".6"/><circle cx="196" cy="42" r="1.2" opacity=".65"/>
    </g>
    <g fill="#7bd389"><path d="M72 68c-2-5 1-9 4-10 0 4 1 7-4 10z"/><path d="M126 64c-1-5 2-8 5-9 0 4 0 7-5 9z"/></g>
    <circle cx="104" cy="66" r="2.2" fill="#ffd1dc"/><circle cx="144" cy="66" r="2" fill="#ffd1dc"/>
    <path d="M0 120v-12c28-8 58-9 88-4 30 5 62 5 92-1 22-4 42-2 60 5v12z" fill="#140b1c"/>
  </svg>`,
  `<svg class="map-art-svg" viewBox="0 0 240 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="mapArt3Sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#3867c9"/><stop offset=".55" stop-color="#9cc9ff"/><stop offset="1" stop-color="#eef8ff"/>
      </linearGradient>
      <linearGradient id="mapArt3Peak" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#e8f6ff"/><stop offset=".45" stop-color="#7cc4f5"/><stop offset="1" stop-color="#3a6fc4"/>
      </linearGradient>
      <linearGradient id="mapArt3Back" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#8fb9f2"/><stop offset="1" stop-color="#5577c9"/>
      </linearGradient>
    </defs>
    <rect width="240" height="120" fill="url(#mapArt3Sky)"/>
    <circle cx="46" cy="24" r="13" fill="#fff8e1" opacity=".8"/>
    <g fill="#fff" opacity=".75">
      <ellipse cx="74" cy="38" rx="34" ry="8"/><ellipse cx="94" cy="32" rx="18" ry="8"/><ellipse cx="196" cy="50" rx="28" ry="7"/>
    </g>
    <path d="M0 120l58-58 22 22 20-26 24 32 30-12 86 42z" fill="url(#mapArt3Back)" opacity=".75"/>
    <path d="M20 120l44-40 16 14 34-58 30 44 18-18 58 58z" fill="url(#mapArt3Peak)" stroke="#1e1b4b" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M114 36l-20 32 12-8 7 10 9-12 9 12 7-10 10 8-18-32z" fill="#fff" opacity=".92"/>
    <path d="M114 36l-2 30 9-12 9 12 7-10 10 8-18-32z" fill="#dff3ff" opacity=".55"/>
    <g fill="#dff3ff" opacity=".85"><path d="M40 120l8-16 8 16z"/><path d="M186 120l10-20 10 20z"/></g>
    <g fill="#fff" opacity=".85">
      <circle cx="42" cy="56" r="1.8"/><circle cx="70" cy="44" r="1.5"/><circle cx="164" cy="34" r="1.7"/><circle cx="202" cy="68" r="1.6"/><circle cx="208" cy="24" r="1.4"/>
    </g>
  </svg>`,
  `<svg class="map-art-svg" viewBox="0 0 240 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="mapArt4Sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#151a4a"/><stop offset=".6" stop-color="#31408f"/><stop offset="1" stop-color="#5b7bc0"/>
      </linearGradient>
      <radialGradient id="mapArt4Moon" cx=".5" cy=".5" r=".5">
        <stop offset="0" stop-color="#fffdf0"/><stop offset=".42" stop-color="#dfe9ff" stop-opacity=".55"/><stop offset="1" stop-color="#a9c0ff" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="mapArt4Glade" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#5fa7a6"/><stop offset="1" stop-color="#24486b"/>
      </linearGradient>
    </defs>
    <rect width="240" height="120" fill="url(#mapArt4Sky)"/>
    <circle cx="124" cy="36" r="46" fill="url(#mapArt4Moon)"/>
    <circle cx="124" cy="36" r="17" fill="#fffbe6" stroke="#1e1b4b" stroke-width="2"/>
    <circle cx="118" cy="31" r="3.4" fill="#e4e4f5"/><circle cx="130" cy="41" r="2.4" fill="#e4e4f5"/>
    <g fill="#26316f" opacity=".85">
      <path d="M44 100V44c-9-4-14-14-9-23 6-11 24-11 31-1 6 9 1 20-9 24v56z"/>
      <path d="M176 100V50c-9-4-13-13-8-21 6-10 22-10 28-1 5 8 1 18-8 22v50z"/>
      <path d="M88 100V62c-6-3-9-9-6-15 4-7 15-7 19 0 4 6 1 12-5 15v38z"/>
    </g>
    <path d="M0 120V96c36-14 78-18 124-17 44 1 84 6 116 17v24z" fill="url(#mapArt4Glade)" stroke="#1e1b4b" stroke-width="2.4"/>
    <ellipse cx="124" cy="98" rx="50" ry="10" fill="#e8f0ff" opacity=".5"/>
    <g fill="#141a47" stroke="#1e1b4b" stroke-width="2.2" stroke-linejoin="round">
      <path d="M8 120c4-26 5-48 1-70C-8 48-14 30-4 16 6 2 34 0 46 14c11 13 4 30-13 35 0 22 3 44 12 71z"/>
      <path d="M232 120c-4-28-5-50-1-72 14-2 24-18 14-33-10-14-38-15-49-1-10 13-4 30 12 34 1 24-1 46-10 72z"/>
    </g>
    <path d="M22 50c-2 16-2 34 0 52M220 50c2 18 2 36 0 54" fill="none" stroke="#5b6fd0" stroke-width="1.8" stroke-linecap="round" opacity=".7"/>
    <g fill="#8fe3d2" stroke="#1e1b4b" stroke-width="1.6" stroke-linejoin="round">
      <path d="M50 106c-1-7 4-11 10-11s11 4 10 11z"/><path d="M180 108c-1-6 3-9 8-9s9 3 8 9z"/>
    </g>
    <path d="M57 106h6v8h-6zM185 108h6v7h-6z" fill="#f3f7ff" stroke="#1e1b4b" stroke-width="1.4"/>
    <g fill="#fde68a">
      <circle cx="82" cy="76" r="2.4"/><circle cx="104" cy="62" r="1.8"/><circle cx="156" cy="70" r="2.4"/><circle cx="168" cy="88" r="1.8"/><circle cx="142" cy="90" r="1.6"/><circle cx="72" cy="92" r="1.6"/>
    </g>
  </svg>`,
  `<svg class="map-art-svg" viewBox="0 0 240 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="mapArt5Sea" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#7be3d6"/><stop offset=".45" stop-color="#2a9aa8"/><stop offset="1" stop-color="#114a6d"/>
      </linearGradient>
      <linearGradient id="mapArt5Air" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#d9f6e8"/><stop offset="1" stop-color="#ffe9b8"/>
      </linearGradient>
    </defs>
    <rect width="240" height="120" fill="url(#mapArt5Sea)"/>
    <g fill="#e9fff6" opacity=".3">
      <path d="M52 0h22L46 96H8z"/><path d="M118 0h14l14 90h-40z"/><path d="M186 0h20l32 96h-38z"/>
    </g>
    <g fill="#14607c" opacity=".7">
      <path d="M0 120V76c8-10 26-10 34 0v44z"/><path d="M206 120V70c8-10 28-10 34 0v50z"/>
    </g>
    <path d="M58 104V66a62 52 0 0 1 124 0v38z" fill="url(#mapArt5Air)" stroke="#1e1b4b" stroke-width="2.6" stroke-linejoin="round"/>
    <g stroke="#1e1b4b" stroke-width="1.4" stroke-linejoin="round">
      <path d="M66 104V60h30v44z" fill="#8a5a3c"/><path d="M144 104V60h30v44z" fill="#8a5a3c"/>
      <path d="M69 64h4v14h-4zM75 66h4v12h-4zM81 63h5v15h-5zM88 66h5v12h-5z" fill="#d5574a"/>
      <path d="M69 84h5v15h-5zM76 86h4v13h-4zM82 83h4v16h-4zM88 85h5v14h-5z" fill="#2f8f8c"/>
      <path d="M147 65h5v13h-5zM154 63h4v15h-4zM160 66h4v12h-4zM166 64h5v14h-5z" fill="#f0b64a"/>
      <path d="M147 85h4v14h-4zM153 83h5v16h-5zM160 86h5v13h-5zM167 84h4v15h-4z" fill="#3f5bb5"/>
    </g>
    <g fill="none" stroke="#c9962f" stroke-width="2.4" opacity=".9">
      <path d="M120 14v26M82 28c8 10 22 14 38 14s30-4 38-14"/>
    </g>
    <path d="M120 84c-8-6-19-7-28-4v20c9-3 20-2 28 4 8-6 19-7 28-4V80c-9-3-20-2-28 4z" fill="#fff8e8" stroke="#1e1b4b" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M120 84v20" stroke="#1e1b4b" stroke-width="2"/>
    <path d="M98 86c6-1 11 0 16 3M98 92c6-1 11 0 16 3M142 86c-6-1-11 0-16 3M142 92c-6-1-11 0-16 3" fill="none" stroke="#2f8f8c" stroke-width="2" stroke-linecap="round"/>
    <path d="M120 46l3 9 9 3-9 3-3 9-3-9-9-3 9-3z" fill="#ffd24a" stroke="#1e1b4b" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M0 120v-13c30-7 74-8 120-4 44 4 88 2 120-5v22z" fill="#e8d5a4" stroke="#1e1b4b" stroke-width="2.4"/>
    <g fill="#f27f6b" stroke="#1e1b4b" stroke-width="1.6" stroke-linejoin="round">
      <path d="M22 110c-1-9-7-10-6-17 5 2 7 5 8 9 1-6 1-10 6-14 3 7-1 12-2 22z"/>
      <path d="M212 108c-1-8-6-9-5-15 4 2 6 4 7 8 1-6 2-9 6-12 2 6-1 11-2 19z"/>
    </g>
    <g fill="#ffb84a" stroke="#1e1b4b" stroke-width="1.5" stroke-linejoin="round">
      <path d="M26 46c7-6 16-5 21 0l7-5v11l-7-5c-5 5-14 5-21-1z"/><path d="M212 40c-6-5-13-4-18 0l-6-4v9l6-4c5 4 12 4 18-1z"/>
    </g>
    <g fill="none" stroke="#eafff8" stroke-width="1.5" opacity=".85">
      <circle cx="40" cy="66" r="3.4"/><circle cx="47" cy="24" r="2.4"/><circle cx="200" cy="66" r="3"/><circle cx="194" cy="20" r="2"/>
    </g>
  </svg>`,
];

const SLEEP_ART: Record<number, string> = {
  2: `<svg class="map-sleep-svg" viewBox="0 0 240 120" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <path d="M38 108L92 52c4-4 8-6 13-6h30c5 0 9 2 13 6l54 56z" fill="#130d2f"/>
    <path d="M98 46c5-5 12-8 22-8s17 3 22 8c-5 4-12 6-22 6s-17-2-22-6z" fill="#130d2f"/>
    <path d="M112 36c-2-10 4-15 4-24 9 5 11 12 8 19 5-3 9-8 10-14 5 9 2 17-5 22z" fill="#130d2f" opacity=".9"/>
    <path d="M92 64l-12 26M148 64l12 26" stroke="#a78bfa" stroke-width="2.4" stroke-linecap="round" opacity=".3"/>
    <path d="M104 46c5 2 10 3 16 3s11-1 16-3" fill="none" stroke="#fb923c" stroke-width="2.4" stroke-linecap="round" opacity=".55"/>
  </svg>`,
  3: `<svg class="map-sleep-svg" viewBox="0 0 240 120" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <path d="M8 112L62 56l18 16 34-52 24 36 16-18 68 74z" fill="#0d1638"/>
    <path d="M114 20l11 27-8 5 7 8-10 5" fill="none" stroke="#7dd3fc" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" opacity=".4"/>
    <path d="M62 56l12 16-7 6" fill="none" stroke="#7dd3fc" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" opacity=".32"/>
    <path d="M132 108l-10-22-8 22M40 112l10-18 9 18" fill="#0d1638" stroke="#0d1638" stroke-width="2" stroke-linejoin="round"/>
  </svg>`,
  4: `<svg class="map-sleep-svg" viewBox="0 0 240 120" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <g fill="#0b1030">
      <path d="M34 114c4-22 4-42 1-58-15-2-22-17-14-29 9-13 34-13 43 0 8 12 1 26-13 29-2 18 0 36 7 58z"/>
      <path d="M182 114c5-24 5-44 2-62-13-3-19-16-12-27 8-12 31-12 39 0 7 11 1 24-12 27-2 20 0 40 6 62z"/>
      <path d="M108 114c3-16 3-30 1-42-9-2-13-11-8-19 6-9 22-9 28 0 5 8 1 17-8 19-2 12 0 26 4 42z"/>
    </g>
    <path d="M118 12a14 14 0 1 0 14 20 12 12 0 0 1-14-20z" fill="#c7d2fe" opacity=".5"/>
    <g fill="#fde68a" opacity=".5"><circle cx="82" cy="84" r="2"/><circle cx="152" cy="74" r="2"/><circle cx="94" cy="100" r="1.6"/></g>
    <path d="M0 120v-9c40-7 80-9 122-8 44 0 84 3 118 9v8z" fill="#080b24"/>
  </svg>`,
  5: `<svg class="map-sleep-svg" viewBox="0 0 240 120" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <path d="M58 108V66a62 52 0 0 1 124 0v42z" fill="#0b1c38"/>
    <path d="M120 14v26M82 28c8 10 22 14 38 14s30-4 38-14" fill="none" stroke="#5eead4" stroke-width="2.2" opacity=".28"/>
    <path d="M120 84c-8-6-19-7-28-4v20c9-3 20-2 28 4 8-6 19-7 28-4V80c-9-3-20-2-28 4z" fill="#5eead4" opacity=".4"/>
    <g fill="#0b1c38"><path d="M6 114V78c8-10 24-10 32 0v36z"/><path d="M204 114V74c8-10 24-10 30 0v40z"/></g>
    <path d="M0 120v-11c36-6 78-7 120-3 42 4 84 2 120-4v18z" fill="#071328"/>
    <g fill="none" stroke="#99f6e4" stroke-width="1.6" opacity=".4"><circle cx="46" cy="54" r="3.4"/><circle cx="196" cy="48" r="2.8"/><circle cx="52" cy="38" r="2"/></g>
  </svg>`,
};

const MISSING_SHAPE =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6c1.3 2.2 2.8 2.7 4.4 2.1 2 .8 3.4 2.7 3.4 5.1 0 1.6-.6 2.9-1.5 4-.2 2.3-1.8 4.5-4.2 5.1-1 .3-2 .3-3 0-2.4-.6-4-2.8-4.2-5.1-.9-1.1-1.5-2.4-1.5-4 0-2.4 1.4-4.3 3.4-5.1 1.6.6 3.1.1 4.4-2.1z" fill="currentColor"/></svg>';

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Smooth curve through the card centres; each segment is a cubic with Catmull-Rom tangents. */
export function smoothTrail(points: readonly { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${round1(points[0].x)} ${round1(points[0].y)}`;
  let d = `M ${round1(points[0].x)} ${round1(points[0].y)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${round1(c1x)} ${round1(c1y)}, ${round1(c2x)} ${round1(c2y)}, ${round1(p2.x)} ${round1(p2.y)}`;
  }
  return d;
}

function isPhoneLayout(): boolean {
  return window.matchMedia('(max-width: 1000px) and (max-height: 520px)').matches;
}

export class StageMapScreen {
  readonly layer: HTMLElement;
  private board: HTMLElement;
  private nodesEl: HTMLElement;
  private trailSvg: SVGSVGElement;
  private marker: HTMLElement;
  private helpEl: HTMLElement;
  private backBtn: HTMLButtonElement;
  private endingBtn: HTMLButtonElement;
  private headOrn: HTMLElement;
  private playEnding: (() => Promise<void>) | null = null;
  private endingPlays = false;
  private sideBtn: HTMLButtonElement;
  private headingEl: HTMLElement;
  private stages: StageCard[] = [];
  private current: StageId = 'meadow';
  /** The other side of the map; null until the second journey is open. */
  private secondStages: StageCard[] | null = null;
  private onSecond = false;
  /** The side of the stage travelled last. */
  private travelledSecond = false;
  private nodes: HTMLButtonElement[] = [];
  private slots: MapSlot[] = [];
  private focusIndex = 0;
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;
  private stopPad: (() => void) | null = null;
  private resizeHandler: (() => void) | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private resolve: ((stage: StagePick | null) => void) | null = null;
  private mode: KeyMode = 'auto';

  constructor() {
    this.layer = document.createElement('section');
    this.layer.className = 'layer stage-map-layer';
    this.layer.dataset.testid = 'stage-map';
    this.layer.setAttribute('role', 'dialog');
    this.layer.setAttribute('aria-modal', 'true');
    this.layer.setAttribute('aria-labelledby', 'stage-map-heading');
    this.layer.tabIndex = -1;
    this.layer.hidden = true;
    this.layer.innerHTML = `
      <div class="map-sky" aria-hidden="true">
        <div class="map-sky-sun"></div>
        <svg class="map-bg map-bg-clouds-far" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
          <path d="M96 196c-14-38 22-68 58-56 10-46 76-58 104-18 38-20 86 6 80 50 36 4 56 30 46 56H132c-24-6-42-18-36-32z" fill="#fffdf8" opacity=".92"/>
          <path d="M150 176c16-30 52-38 78-22 20-24 60-22 72 4 24-6 48 8 52 30H170c-18-2-28-6-20-12z" fill="#dbe7ff" opacity=".5"/>
          <path d="M760 278c-12-34 20-60 54-50 10-42 70-52 96-14 34-16 80 8 74 46 32 4 50 26 42 50H792c-20-4-36-16-32-32z" fill="#fff" opacity=".82"/>
          <path d="M1250 218c-12-38 24-64 60-54 10-44 74-54 100-16 36-16 80 8 74 50 32 4 52 28 42 54h-250c-22-6-34-18-26-34z" fill="#fffdf8" opacity=".9"/>
          <path d="M1298 194c16-28 50-36 74-22 18-22 54-20 68 4 22-6 44 8 48 28h-206c-16-2-24-4-18-10z" fill="#dbe7ff" opacity=".45"/>
          <g fill="#c9b6f2" opacity=".32">
            <ellipse cx="360" cy="250" rx="150" ry="18"/><ellipse cx="1340" cy="268" rx="170" ry="20"/>
          </g>
        </svg>
        <div class="map-bg-haze"></div>
        <svg class="map-bg map-bg-clouds-near" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
          <g fill="#fff" opacity=".82">
            <path d="M-40 360c20-40 70-58 118-44 16-46 88-58 122-20 38-22 92 0 96 44 36 0 64 18 72 48H-40z"/>
            <path d="M1100 368c18-36 62-52 104-40 18-42 84-52 116-16 36-20 86 0 92 40 32 2 58 18 66 44h-400z" opacity=".9"/>
            <path d="M520 398c16-32 56-46 94-36 16-38 76-46 104-14 32-18 76 0 82 36 28 2 50 16 58 38H560c-24-4-46-12-40-24z" opacity=".72"/>
          </g>
          <g fill="#e2d4ff" opacity=".5">
            <path d="M300 354c40-28 100-26 138 6 36-20 88-12 104 22H280c6-10 10-18 20-28z"/>
            <path d="M1280 394c40-26 96-24 132 6 34-18 82-10 98 22h-250c6-10 10-18 20-28z"/>
          </g>
        </svg>
        <svg class="map-bg map-bg-cliffs" viewBox="0 0 1600 900" preserveAspectRatio="none">
          <path d="M0 640V520l120-64 96 70 110-98 128 110 96-56 142 96 128-74 104 82 140-116 138 98 118-86 180 116v42H0z" fill="#41358a" opacity=".6"/>
          <path d="M0 660l170-98 120 72 150-96 170 112 180-80 170 98 190-124 170 104 180-96 150 108v40H0z" fill="#2c2370" opacity=".75"/>
          <g fill="#7dd3fc" opacity=".45">
            <path d="M236 584l10-34 10 34-10 12z"/>
            <path d="M1188 520l12-40 12 40-12 14z"/>
          </g>
          <g fill="#f9a8d4" opacity=".4">
            <path d="M966 598l9-30 9 30-9 11z"/>
            <path d="M1484 562l11-36 11 36-11 13z"/>
          </g>
        </svg>
        <div class="map-glow map-glow-cyan"></div>
        <div class="map-glow map-glow-violet"></div>
        <svg class="map-bg map-bg-stars" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
          <g fill="#fff8f0">
            <circle cx="180" cy="640" r="2.2" opacity=".5"/><circle cx="420" cy="710" r="1.8" opacity=".45"/>
            <circle cx="700" cy="650" r="2.4" opacity=".40"/><circle cx="1010" cy="700" r="1.8" opacity=".45"/>
            <circle cx="1260" cy="640" r="2.2" opacity=".45"/><circle cx="1480" cy="730" r="1.6" opacity=".4"/>
            <circle cx="300" cy="820" r="1.8" opacity=".5"/><circle cx="880" cy="800" r="2" opacity=".35"/>
            <circle cx="1160" cy="846" r="1.8" opacity=".45"/><circle cx="620" cy="870" r="1.5" opacity=".4"/>
          </g>
          <g fill="#fde68a">
            <path d="M560 660l2.4 6.4 6.4 2.4-6.4 2.4-2.4 6.4-2.4-6.4-6.4-2.4 6.4-2.4z" opacity=".55"/>
            <path d="M1374 680l2 5.2 5.2 2-5.2 2-2 5.2-2-5.2-5.2-2 5.2-2z" opacity=".5"/>
          </g>
        </svg>
        <svg class="map-bg map-bg-deep" viewBox="0 0 1600 900" preserveAspectRatio="none">
          <path d="M0 900V770c150-60 330-70 500-30 170 40 380 40 600-10 190-44 360-30 500 30v140z" fill="#16123f" opacity=".8"/>
          <path d="M0 900V830c170-40 360-40 540-6 180 34 420 32 620-20 150-38 300-28 440 16v80z" fill="#0b0924"/>
          <g fill="#7dd3fc" opacity=".55">
            <path d="M1230 820l14-44 14 44-14 18z"/>
            <path d="M1272 838l10-30 10 30-10 12z" fill="#f9a8d4"/>
            <path d="M180 842l12-36 12 36-12 15z" fill="#c4b5fd"/>
            <path d="M1440 790l16-48 16 48-16 20z"/>
            <path d="M70 860l10-30 10 30-10 12z"/>
          </g>
        </svg>
        <div class="map-bg-vignette"></div>
      </div>
      <div class="map-inner">
        <header class="map-head">
          <button type="button" class="btn btn-soft map-back" data-testid="map-back" aria-label="Back">
            <span class="btn-ico map-back-ico">${icon('arrowRight')}</span><span>Back</span>
          </button>
          <div class="map-title-wrap">
            <span class="map-kicker">Choose a stage</span>
            <h1 class="map-heading" id="stage-map-heading">The Journey Down</h1>
          </div>
          <span class="map-head-orn" aria-hidden="true">${icon('sparkle')}</span>
          <button type="button" class="btn btn-soft map-ending" data-testid="map-ending" tabindex="-1" hidden>
            <span class="btn-ico">${icon('book')}</span><span>The ending</span>
          </button>
          <button type="button" class="btn map-ending map-side" data-testid="map-side" tabindex="-1" hidden>
            <span class="btn-ico"></span><span class="map-side-text"></span>
          </button>
        </header>
        <div class="map-board">
          <svg class="map-trail" aria-hidden="true"></svg>
          <div class="map-marker" data-testid="map-marker" aria-hidden="true" hidden>
            <img src="./ui/cinderKit.webp" alt="" draggable="false">
          </div>
          <div class="map-nodes" role="group" aria-label="Stages"></div>
        </div>
        <p class="map-help" data-testid="map-help"></p>
      </div>`;
    this.board = this.layer.querySelector('.map-board') as HTMLElement;
    this.nodesEl = this.layer.querySelector('.map-nodes') as HTMLElement;
    this.trailSvg = this.layer.querySelector('.map-trail') as SVGSVGElement;
    this.marker = this.layer.querySelector('.map-marker') as HTMLElement;
    this.helpEl = this.layer.querySelector('.map-help') as HTMLElement;
    this.backBtn = this.layer.querySelector('.map-back') as HTMLButtonElement;
    this.backBtn.addEventListener('click', () => this.finish(null));
    this.headOrn = this.layer.querySelector('.map-head-orn') as HTMLElement;
    this.endingBtn = this.layer.querySelector('.map-ending') as HTMLButtonElement;
    this.endingBtn.addEventListener('click', () => void this.replayEnding());
    this.headingEl = this.layer.querySelector('.map-heading') as HTMLElement;
    this.sideBtn = this.layer.querySelector('.map-side') as HTMLButtonElement;
    this.sideBtn.addEventListener('click', () => {
      this.turnMap(!this.onSecond);
      this.updateFocus(true);
      this.scheduleLayout();
    });
    for (const btn of [this.endingBtn, this.sideBtn]) {
      btn.addEventListener('focus', () => {
        const at = this.slots.length + this.extras().indexOf(btn);
        if (this.focusIndex === at) return;
        this.focusIndex = at;
        this.updateFocus(false);
      });
    }
    this.applyMode();
  }

  setAimMode(mode: KeyMode): void {
    if (!isKeyMode(mode)) return;
    this.mode = mode;
    this.applyMode();
  }

  private applyMode(): void {
    const touch = this.mode === 'touch';
    this.helpEl.textContent = touch
      ? 'Tap a stage to travel · Tap Back to return'
      : 'Arrows or WASD move · Enter, J or Space choose · Esc back';
  }

  setEndingReplay(play: (() => Promise<void>) | null): void {
    this.playEnding = play;
    this.endingBtn.hidden = play === null;
    this.headOrn.style.display = play ? 'none' : '';
  }

  private async replayEnding(): Promise<void> {
    if (!this.playEnding || this.endingPlays) return;
    this.endingPlays = true;
    try {
      await this.playEnding();
    } finally {
      this.endingPlays = false;
    }
    if (this.resolve) this.updateFocus(true);
  }

  /** Buttons in the head that the arrows reach after the last stage. */
  private extras(): HTMLButtonElement[] {
    return [this.sideBtn, this.endingBtn].filter((btn) => !btn.hidden);
  }

  private turnMap(second: boolean): void {
    this.onSecond = second && this.secondStages !== null;
    this.layer.classList.toggle('is-second', this.onSecond);
    this.headingEl.textContent = this.onSecond ? 'The Second Journey' : 'The Journey Down';
    (this.sideBtn.querySelector('.btn-ico') as HTMLElement).innerHTML = icon(this.onSecond ? 'star' : 'boonLongDusk');
    (this.sideBtn.querySelector('.map-side-text') as HTMLElement).textContent = this.onSecond
      ? 'First journey'
      : 'Second journey';
    this.sideBtn.hidden = this.secondStages === null;
    this.slots = this.onSecond
      ? buildSecondSlots(this.secondStages!, this.current)
      : buildMapSlots(this.stages, this.current);
    if (this.onSecond !== this.travelledSecond) this.slots = this.slots.map((slot) => ({ ...slot, current: false }));
    this.focusIndex = initialMapFocus(this.slots, this.current);
    this.renderNodes();
  }

  show(
    stages: StageCard[],
    current: StageId,
    second?: { stages: StageCard[]; shown: boolean }
  ): Promise<StagePick | null> {
    if (this.resolve) this.finish(null);
    this.stages = Array.isArray(stages) ? stages : [];
    this.current = current;
    this.secondStages = second?.stages ?? null;
    this.travelledSecond = second?.shown ?? false;
    this.turnMap(this.travelledSecond);
    this.layer.hidden = false;
    this.layer.classList.remove('is-open');
    void this.layer.offsetWidth;
    this.layer.classList.add('is-open');
    this.updateFocus(true);
    this.scheduleLayout();

    this.resizeHandler = () => this.scheduleLayout();
    window.addEventListener('resize', this.resizeHandler);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.scheduleLayout());
      this.resizeObserver.observe(this.board);
    }

    this.keyHandler = (e: KeyboardEvent) => {
      if (!this.resolve || this.endingPlays) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        if (!e.repeat) this.finish(null);
        return;
      }
      if (e.key === 'Tab') {
        if (!e.repeat) this.move(e.shiftKey ? -1 : 1);
        return;
      }
      const lower = e.key.toLowerCase();
      if (lower === 'arrowleft' || lower === 'arrowup' || lower === 'a' || lower === 'w') {
        this.move(-1);
        return;
      }
      if (lower === 'arrowright' || lower === 'arrowdown' || lower === 'd' || lower === 's') {
        this.move(1);
        return;
      }
      if (lower === 'j' || e.key === 'Enter' || e.key === ' ') {
        if (!e.repeat) this.chooseFocused();
      }
    };
    window.addEventListener('keydown', this.keyHandler, true);
    this.stopPad = createPadListener((action) => {
      if (!this.resolve || this.endingPlays) return;
      if (action === 'back') this.finish(null);
      else if (action === 'left' || action === 'up' || action === 'lb') this.move(-1);
      else if (action === 'right' || action === 'down' || action === 'rb') this.move(1);
      else if (action === 'select' || action === 'start') this.chooseFocused();
    });

    return new Promise<StagePick | null>((resolve) => {
      this.resolve = resolve;
    });
  }

  cancel(): void {
    if (this.resolve) this.finish(null);
  }

  private renderNodes(): void {
    this.nodesEl.innerHTML = '';
    this.nodes = [];
    this.slots.forEach((slot, index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'map-node';
      btn.dataset.index = String(index);
      btn.dataset.kind = slot.kind;
      btn.dataset.testid = slot.kind === 'stage' && slot.id ? `map-node-${slot.id}` : `map-node-silhouette-${index}`;
      btn.style.setProperty('--i', String(index));
      btn.classList.toggle('is-locked', slot.kind === 'stage' && !slot.unlocked);
      btn.classList.toggle('is-silhouette', slot.kind === 'silhouette');
      btn.classList.toggle('is-current', slot.current);
      if (slot.kind === 'silhouette') {
        const art = SLEEP_ART[index] ?? SLEEP_ART[5];
        const lockText = slot.lockText ?? 'Not yet awake';
        btn.innerHTML = `
          <span class="map-node-art map-silhouette-art" aria-hidden="true">${art}</span>
          <span class="map-node-body">
            ${slot.name ? '<span class="map-name-row"><strong class="map-name"></strong></span>' : ''}
            <span class="map-lock"><span class="map-lock-ico">${icon('lock')}</span><span class="map-lock-text"></span></span>
          </span>`;
        const nameEl = btn.querySelector('.map-name') as HTMLElement | null;
        if (nameEl) nameEl.textContent = slot.name;
        (btn.querySelector('.map-lock-text') as HTMLElement).textContent = lockText;
        btn.setAttribute(
          'aria-label',
          slot.name ? `${slot.name}. ${lockText} Not selectable.` : `${lockText}. Unnamed stage, not selectable.`
        );
      } else {
        const wilds = slot.wilds;
        const found = slot.found;
        const foundCount = wilds.filter((w) => found.includes(w)).length;
        const bestText = slot.bestSeconds != null ? formatTime(slot.bestSeconds) : '--:--';
        const art = SCENE_ART[index % SCENE_ART.length];
        btn.innerHTML = `
          <span class="map-node-art" aria-hidden="true">
            ${art}
            ${slot.current ? '<span class="map-current">Current</span>' : ''}
          </span>
          <span class="map-node-body">
            <span class="map-name-row"><strong class="map-name"></strong></span>
            <span class="map-best">${icon('clock')}<span class="map-best-text"></span></span>
            <span class="map-wilds"></span>
            ${
              slot.lockText
                ? `<span class="map-lock"><span class="map-lock-ico">${icon('lock')}</span><span class="map-lock-text"></span></span>`
                : ''
            }
          </span>`;
        (btn.querySelector('.map-name') as HTMLElement).textContent = slot.name;
        (btn.querySelector('.map-best-text') as HTMLElement).textContent = `Best ${bestText}`;
        const lockText = btn.querySelector('.map-lock-text') as HTMLElement | null;
        if (lockText) lockText.textContent = slot.lockText ?? '';
        const wildsEl = btn.querySelector('.map-wilds') as HTMLElement;
        for (const id of wilds) {
          const w = WILDS[id];
          if (!w) continue;
          const isFound = found.includes(id);
          const chip = document.createElement('span');
          chip.className = `map-wild ${isFound ? 'is-found' : 'is-missing'}`;
          chip.dataset.wild = id;
          chip.title = isFound ? `${w.name}, found` : 'Not found yet';
          if (isFound) {
            const img = document.createElement('img');
            img.src = w.portrait;
            img.alt = '';
            img.draggable = false;
            chip.appendChild(img);
          } else {
            chip.innerHTML = MISSING_SHAPE;
          }
          wildsEl.appendChild(chip);
        }
        const aria = `${slot.name}${slot.current ? ', current stage' : ''}. Best time ${bestText}. ${foundCount} of ${wilds.length} familiars found. ${slot.lockText ?? 'Available.'}`;
        btn.setAttribute('aria-label', aria);
      }
      btn.addEventListener('click', () => {
        this.focusIndex = index;
        this.updateFocus(true);
        if (slot.canChoose && slot.id) this.finish(this.onSecond ? `second:${slot.id}` : slot.id);
        else this.shakeNode(index);
      });
      btn.addEventListener('focus', () => {
        if (this.focusIndex !== index) {
          this.focusIndex = index;
          this.updateFocus(false);
        }
      });
      this.nodesEl.appendChild(btn);
      this.nodes.push(btn);
    });
  }

  private scheduleLayout(): void {
    window.requestAnimationFrame(() => this.layoutArt());
  }

  private layoutArt(): void {
    if (this.layer.hidden || this.nodes.length === 0) return;
    const width = this.board.clientWidth;
    const height = this.board.clientHeight;
    if (width <= 0 || height <= 0) return;
    const points = this.nodes.map((node) => ({
      x: node.offsetLeft + node.offsetWidth / 2,
      y: node.offsetTop + node.offsetHeight / 2,
    }));
    const stop = mapTravelStop(this.slots);
    const allD = smoothTrail(points);
    const travelD = stop >= 1 ? smoothTrail(points.slice(0, Math.min(stop + 1, points.length))) : '';
    const restD = stop < 0 ? allD : stop < points.length - 1 ? smoothTrail(points.slice(stop)) : '';
    const topY = round1(points[0]?.y ?? 0);
    const botY = round1(points[points.length - 1]?.y ?? height);
    this.trailSvg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    this.trailSvg.innerHTML = `
      <defs>
        <linearGradient id="mapTrailGrad" gradientUnits="userSpaceOnUse" x1="0" y1="${topY}" x2="0" y2="${botY}">
          <stop offset="0" stop-color="#fff7c2"/><stop offset=".45" stop-color="#fbbf24"/><stop offset="1" stop-color="#7dd3fc"/>
        </linearGradient>
        <filter id="mapTrailBlur" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="5"/>
        </filter>
      </defs>
      <path d="${allD}" fill="none" stroke="#1e1b4b" stroke-width="9" stroke-linecap="round" opacity=".24"/>
      ${restD ? `<path d="${restD}" fill="none" stroke="#fff8f0" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="0.1 13" opacity=".72"/>` : ''}
      ${
        travelD
          ? `<path d="${travelD}" fill="none" stroke="url(#mapTrailGrad)" stroke-width="11" stroke-linecap="round" opacity=".5" filter="url(#mapTrailBlur)"/>
             <path d="${travelD}" fill="none" stroke="url(#mapTrailGrad)" stroke-width="4.2" stroke-linecap="round"/>
             <path d="${travelD}" fill="none" stroke="#fffef5" stroke-width="1.5" stroke-linecap="round" opacity=".85"/>`
          : ''
      }`;
    this.layoutMarker();
  }

  private layoutMarker(): void {
    const node = this.nodes[this.focusIndex];
    if (!node) {
      this.marker.hidden = true;
      return;
    }
    this.marker.hidden = false;
    const phone = isPhoneLayout();
    const mw = this.marker.offsetWidth || (phone ? 24 : 64);
    const mh = this.marker.offsetHeight || (phone ? 34 : 72);
    const bw = this.board.clientWidth;
    const bh = this.board.clientHeight;
    const gap = phone ? 3 : 7;
    const nx = node.offsetLeft;
    const ny = node.offsetTop;
    const nw = node.offsetWidth;
    const nh = node.offsetHeight;
    let x: number;
    if (nx + nw + gap + mw <= bw - 2) x = nx + nw + gap;
    else if (nx - gap - mw >= 2) x = nx - gap - mw;
    else x = Math.max(0, Math.min(bw - mw, nx + nw - mw / 2));
    const y = Math.max(0, Math.min(bh - mh, ny + nh - mh + (phone ? 1 : 6)));
    this.marker.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  }

  private updateFocus(focusNode: boolean): void {
    this.nodes.forEach((node, i) => {
      const active = i === this.focusIndex;
      node.classList.toggle('is-focused', active);
      node.tabIndex = active ? 0 : -1;
    });
    const extra = this.extras()[this.focusIndex - this.slots.length];
    for (const btn of [this.endingBtn, this.sideBtn]) btn.classList.toggle('is-focused', btn === extra);
    if (focusNode) {
      const node = extra ?? this.nodes[this.focusIndex];
      if (node) {
        try {
          node.focus({ preventScroll: true });
        } catch {
          node.focus();
        }
      }
    }
    this.layoutMarker();
  }

  private move(delta: number): void {
    if (this.slots.length === 0) return;
    this.focusIndex = moveMapFocus(
      this.focusIndex,
      delta > 0 ? 'next' : 'prev',
      this.slots.length + this.extras().length
    );
    this.updateFocus(true);
  }

  private chooseFocused(): void {
    const extra = this.extras()[this.focusIndex - this.slots.length];
    if (extra) {
      extra.click();
      return;
    }
    const slot = this.slots[this.focusIndex];
    if (!slot) return;
    if (slot.canChoose && slot.id) this.finish(this.onSecond ? `second:${slot.id}` : slot.id);
    else this.shakeNode(this.focusIndex);
  }

  private shakeNode(index: number): void {
    const node = this.nodes[index];
    if (!node) return;
    node.classList.remove('is-denied');
    void node.offsetWidth;
    node.classList.add('is-denied');
    window.setTimeout(() => node.classList.remove('is-denied'), 380);
  }

  private finish(stage: StagePick | null): void {
    const resolve = this.resolve;
    if (!resolve) return;
    this.resolve = null;
    if (this.keyHandler) window.removeEventListener('keydown', this.keyHandler, true);
    this.keyHandler = null;
    if (this.stopPad) this.stopPad();
    this.stopPad = null;
    if (this.resizeHandler) window.removeEventListener('resize', this.resizeHandler);
    this.resizeHandler = null;
    if (this.resizeObserver) this.resizeObserver.disconnect();
    this.resizeObserver = null;
    this.layer.classList.remove('is-open');
    this.layer.hidden = true;
    resolve(stage);
  }
}
