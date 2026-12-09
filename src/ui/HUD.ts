import { ParcelCategory } from '../core/constants';
import { SettlementReport } from '../systems/ScoreSystem';

export interface HudCallbacks {
  onKick: () => void;
  onCloseDoor: () => void;
  onRestart: () => void;
  onToggleMute: () => boolean;
  onRotateYaw: () => void;
  onRotateFlip: () => void;
  onCancelHeld: () => void;
}

export interface HudStats {
  remaining: number;
  loaded: number;
  broken: number;
  doorwayCount: number;
  kicksUsed: number;
  kickRecommended: boolean;
}

const CATEGORY_NAME: Record<ParcelCategory, string> = {
  small: '小件',
  standard: '标准件',
  flat: '扁长件',
  heavy: '大号重件',
  fragile: '易碎件 ⚠️'
};

export class HUD {
  private readonly root: HTMLElement;
  private readonly callbacks: HudCallbacks;

  private remainingEl!: HTMLElement;
  private loadedEl!: HTMLElement;
  private brokenEl!: HTMLElement;
  private doorwayBadgeEl!: HTMLElement;
  private muteBtn!: HTMLButtonElement;
  private kickBtn!: HTMLButtonElement;
  private closeBtn!: HTMLButtonElement;
  private heldBarEl!: HTMLElement;
  private heldLabelEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private modalEl!: HTMLElement;
  private toastTimer = 0;

  constructor(root: HTMLElement, callbacks: HudCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.render();
    this.bind();
  }

  private render(): void {
    this.root.innerHTML = `
      <div class="hud-top">
        <div class="hud-stats">
          <div class="stat-pill"><span class="stat-label">待装</span><strong id="stat-remaining">0</strong></div>
          <div class="stat-pill stat-ok"><span class="stat-label">车内</span><strong id="stat-loaded">0</strong></div>
          <div class="stat-pill stat-bad"><span class="stat-label">破损</span><strong id="stat-broken">0</strong></div>
          <div id="doorway-badge" class="stat-pill stat-warn hidden">门边卡箱！</div>
        </div>
        <div class="hud-top-actions">
          <button id="btn-mute" class="icon-btn" title="静音开关">🔊</button>
          <button id="btn-restart" class="icon-btn" title="重新开局">↻ 重来</button>
        </div>
      </div>

      <div id="hud-toast" class="hud-toast hidden"></div>

      <div id="held-bar" class="held-bar hidden">
        <span id="held-label" class="held-label">07号 标准件</span>
        <button id="btn-rot-yaw" class="mini-btn">Q 水平转90°</button>
        <button id="btn-rot-flip" class="mini-btn">E 翻面立起</button>
        <button id="btn-cancel-held" class="mini-btn mini-cancel">放回</button>
      </div>

      <div class="hud-bottom">
        <div class="main-actions">
          <button id="btn-kick" class="action-btn btn-kick hidden">
            🦵 踹一脚腾地方！
          </button>
          <button id="btn-close-door" class="action-btn btn-close">
            🚪 关门结算
          </button>
        </div>
        <div class="controls-hint">
          拖拽空白处 / 滚轮左右转头挑箱 · 点选箱子自动回正瞄准车厢 · <b>Q/E</b> 旋转
        </div>
      </div>

      <div id="settlement-modal" class="modal-backdrop hidden"></div>
    `;

    this.remainingEl = this.root.querySelector('#stat-remaining')!;
    this.loadedEl = this.root.querySelector('#stat-loaded')!;
    this.brokenEl = this.root.querySelector('#stat-broken')!;
    this.doorwayBadgeEl = this.root.querySelector('#doorway-badge')!;
    this.muteBtn = this.root.querySelector('#btn-mute')!;
    this.kickBtn = this.root.querySelector('#btn-kick')!;
    this.closeBtn = this.root.querySelector('#btn-close-door')!;
    this.heldBarEl = this.root.querySelector('#held-bar')!;
    this.heldLabelEl = this.root.querySelector('#held-label')!;
    this.toastEl = this.root.querySelector('#hud-toast')!;
    this.modalEl = this.root.querySelector('#settlement-modal')!;
  }

  private bind(): void {
    this.kickBtn.addEventListener('click', () => this.callbacks.onKick());
    this.closeBtn.addEventListener('click', () => this.callbacks.onCloseDoor());
    this.root.querySelector('#btn-restart')!.addEventListener('click', () => {
      this.callbacks.onRestart();
    });
    this.muteBtn.addEventListener('click', () => {
      const muted = this.callbacks.onToggleMute();
      this.muteBtn.textContent = muted ? '🔇' : '🔊';
    });

    this.root.querySelector('#btn-rot-yaw')!.addEventListener('click', () => {
      this.callbacks.onRotateYaw();
    });
    this.root.querySelector('#btn-rot-flip')!.addEventListener('click', () => {
      this.callbacks.onRotateFlip();
    });
    this.root.querySelector('#btn-cancel-held')!.addEventListener('click', () => {
      this.callbacks.onCancelHeld();
    });
  }

  public updateStats(stats: HudStats): void {
    this.remainingEl.textContent = String(stats.remaining);
    this.loadedEl.textContent = String(stats.loaded);
    this.brokenEl.textContent = String(stats.broken);

    if (stats.doorwayCount > 0) {
      this.doorwayBadgeEl.textContent = `门边卡箱 ×${stats.doorwayCount}`;
      this.doorwayBadgeEl.classList.remove('hidden');
    } else {
      this.doorwayBadgeEl.classList.add('hidden');
    }

    if (stats.kickRecommended) {
      this.kickBtn.classList.remove('hidden');
      this.kickBtn.textContent =
        stats.kicksUsed > 0
          ? `🦵 再踹一脚！(已踹${stats.kicksUsed}次)`
          : '🦵 踹一脚腾地方！';
    } else {
      this.kickBtn.classList.add('hidden');
    }

    if (stats.remaining === 0) {
      this.closeBtn.classList.add('btn-close-ready');
      this.closeBtn.textContent = '🚪 全部装完！关门发车';
    } else {
      this.closeBtn.classList.remove('btn-close-ready');
      this.closeBtn.textContent = '🚪 关门结算';
    }
  }

  public setHeldParcel(label: string | null, category?: ParcelCategory): void {
    if (!label || !category) {
      this.heldBarEl.classList.add('hidden');
      return;
    }
    this.heldLabelEl.textContent = `${label}号 · ${CATEGORY_NAME[category]}`;
    this.heldLabelEl.classList.toggle('is-fragile', category === 'fragile');
    this.heldBarEl.classList.remove('hidden');
  }

  public showToast(msg: string, durationMs = 2000): void {
    window.clearTimeout(this.toastTimer);
    this.toastEl.textContent = msg;
    this.toastEl.classList.remove('hidden');
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.add('hidden');
    }, durationMs);
  }

  public showSettlement(report: SettlementReport): void {
    const totalBroken = report.brokenNormal + report.brokenFragile;
    this.modalEl.innerHTML = `
      <div class="settlement-card">
        <div class="grade-badge grade-${report.grade}">${report.grade}</div>
        <h2 class="grade-title">${report.title}</h2>
        <p class="grade-comment">${report.comment}</p>

        <div class="score-hero">
          <span class="score-num">${report.finalScore}</span>
          <span class="score-max">/ ${report.maxScore} 分</span>
        </div>

        <div class="score-breakdown">
          <div class="row"><span>本局总货量（80% 货量）</span><strong>${report.totalBoxes} 件</strong></div>
          <div class="row ok"><span>完好装入车内</span><strong>${report.loadedIntact} 件</strong></div>
          <div class="row bad">
            <span>普通破损（-150/件）</span>
            <strong>${report.brokenNormal} 件</strong>
          </div>
          ${
            report.brokenFragile > 0
              ? `<div class="row bad"><span>易碎件破损（-300/件）</span><strong>${report.brokenFragile} 件</strong></div>`
              : ''
          }
          ${
            report.pinchedByDoor > 0
              ? `<div class="row warn"><span>↳ 其中被尾门夹烂</span><strong>${report.pinchedByDoor} 件</strong></div>`
              : ''
          }
          <div class="row muted">
            <span>地面剩余未装（-100/件）</span>
            <strong>${report.remainingGround} 件</strong>
          </div>
          <div class="row total">
            <span>坏箱合计 / 剩余</span>
            <strong>${totalBroken} 坏 · ${report.remainingGround} 剩</strong>
          </div>
        </div>

        <button id="btn-play-again" class="action-btn btn-again">📦 再来一车！</button>
      </div>
    `;
    this.modalEl.classList.remove('hidden');
    this.modalEl.querySelector('#btn-play-again')!.addEventListener('click', () => {
      this.hideSettlement();
      this.callbacks.onRestart();
    });
  }

  public hideSettlement(): void {
    this.modalEl.classList.add('hidden');
    this.modalEl.innerHTML = '';
  }

  public setActionsDisabled(disabled: boolean): void {
    this.kickBtn.disabled = disabled;
    this.closeBtn.disabled = disabled;
  }
}
