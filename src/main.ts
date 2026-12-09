import './style.css';
import { GameManager } from './core/GameManager';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;

const game = new GameManager(canvas, hudRoot);
game.start().catch((err) => {
  console.error('Failed to initialize DeliveryBox:', err);
  hudRoot.innerHTML = `<div class="error-banner">游戏初始化失败：${String(err)}</div>`;
});
