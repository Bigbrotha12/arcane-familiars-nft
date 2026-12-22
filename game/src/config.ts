import Phaser from 'phaser';
import { BootScene } from './scenes/BootScene';
import { BattleScene } from './scenes/BattleScene';
import { ExplorationScene } from './scenes/ExplorationScene';
import { WorldMapScene } from './scenes/WorldMapScene';
import { PartySelectScene } from './scenes/PartySelectScene';
import { ShopScene } from './scenes/ShopScene';
import { DungeonFailScene } from './scenes/DungeonFailScene';
import { DESIGN_WIDTH, DESIGN_HEIGHT } from './ui/layout';

export const gameConfig: Phaser.Types.Core.GameConfig = {
  // The site's CSP blocks blob: images, which Phaser's default XHR image loading needs.
  loader: { imageLoadType: 'HTMLImageElement' },
  type: Phaser.AUTO,
  width: DESIGN_WIDTH,
  height: DESIGN_HEIGHT,
  parent: 'game-container',
  backgroundColor: '#0A0A0F',
  scale: {
    mode: Phaser.Scale.FIT,
    // Centre horizontally but pin to the top: on portrait phones the freed
    // space below the canvas is where tip/guide cards go.
    autoCenter: Phaser.Scale.CENTER_HORIZONTALLY,
    autoRound: true,
  },
  scene: [BootScene, BattleScene, ExplorationScene, WorldMapScene, PartySelectScene, ShopScene, DungeonFailScene],
};
