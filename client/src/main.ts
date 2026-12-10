import Phaser from 'phaser';
import './style.css';
import { restoreOwner } from './net/owner';
import { BootScene } from './scenes/BootScene';
import { OfficeScene } from './scenes/OfficeScene';

await restoreOwner();                                                // owner key on this device → verified before the first connection
const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'stage',
  width: 960, height: 540,
  pixelArt: true,
  backgroundColor: '#02060f',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [BootScene, OfficeScene],
  input: { keyboard: false },                                        // keys are read from window so typing in the UI never fights the game
});
// exposed for the end-to-end tests
(window as unknown as { __game: Phaser.Game }).__game = game;
