import type { GraphicsQuality, MapId } from '../types/contracts';

export interface LoadingPreset {
  kicker: string;
  title: string;
  message: string;
  progress?: number;
  tip?: string;
}

const TIPS: readonly string[] = [
  'TIP: コーラルコーブの警備隊は視界も足もゆるめ。走って逃げ切ろう！',
  'TIP: [M] でマスク、[Q] で威嚇。店内の警備は焦らなくて大丈夫。',
  'TIP: 盗んだお宝はマップの $ マーク（故買屋）で現金に換えよう。',
  'TIP: カジノのゴールデンパームで一攫千金も狙える。',
  'TIP: おうちのノートPCと整備台で装備・車・金庫をアップグレードしよう。'
];

export function nextPaint(frames = 1): Promise<void> {
  return new Promise((resolve) => {
    const step = (remaining: number): void => {
      if (remaining <= 0) {
        resolve();
        return;
      }
      window.requestAnimationFrame(() => step(remaining - 1));
    };
    step(Math.max(1, frames));
  });
}

export function loadingForMap(map: MapId, isContinue = false): LoadingPreset {
  switch (map) {
    case 'city':
      return {
        kicker: 'MOVING TO CORAL COVE',
        title: 'CORAL COVE',
        message: isContinue
          ? 'Coral Cove のセーブデータを読み込み中…'
          : '街の建物・住民・のんびり警備隊を読み込んでいます…'
      };
    case 'casino':
      return {
        kicker: 'ENTERING CASINO',
        title: 'GOLDEN PALM',
        message: 'スロット・ブラックジャック・ルーレットを準備しています…'
      };
    case 'home':
      return {
        kicker: 'RETURNING TO SAFEHOUSE',
        title: 'SAFEHOUSE',
        message: 'おうちとガレージを読み込んでいます…'
      };
  }
}

export function loadingForContinue(): LoadingPreset {
  return {
    kicker: 'LOADING SAVE DATA',
    title: 'BREEZE BANDIT',
    message: 'セーブデータとワールドを復元しています…'
  };
}

export function loadingForQuality(_quality: GraphicsQuality): LoadingPreset {
  return {
    kicker: 'GRAPHICS SETTINGS',
    title: 'QUALITY UPDATE',
    message: 'ライティングとポストプロセスを再構築しています…'
  };
}

export class LoadingScreen {
  private readonly root: HTMLElement | null;
  private readonly kicker: HTMLElement | null;
  private readonly title: HTMLElement | null;
  private readonly bar: HTMLElement | null;
  private readonly text: HTMLElement | null;
  private readonly tip: HTMLElement | null;
  private tipIndex = 0;

  constructor() {
    this.root = document.getElementById('bb-loading');
    this.kicker = document.getElementById('bb-loading-kicker');
    this.title = document.getElementById('bb-loading-title');
    this.bar = document.getElementById('bb-loading-bar');
    this.text = document.getElementById('bb-loading-text');
    this.tip = document.getElementById('bb-loading-tip');
  }

  show(opts: LoadingPreset): void {
    if (!this.root) return;
    if (this.kicker) this.kicker.textContent = opts.kicker;
    if (this.title) this.title.textContent = opts.title;
    if (this.text) this.text.textContent = opts.message;
    if (this.tip) {
      const selected = opts.tip ?? TIPS[this.tipIndex % TIPS.length];
      this.tipIndex = (this.tipIndex + 1) % TIPS.length;
      this.tip.textContent = selected;
    }
    this.setProgress(opts.progress ?? 12);
    this.root.classList.remove('is-hidden');
    this.root.setAttribute('aria-busy', 'true');
  }

  setProgress(percent: number, message?: string): void {
    if (this.bar) {
      const clamped = Math.max(0, Math.min(100, percent));
      this.bar.style.width = `${clamped}%`;
    }
    if (message !== undefined && this.text) {
      this.text.textContent = message;
    }
  }

  hide(): void {
    if (!this.root) return;
    this.root.classList.add('is-hidden');
    this.root.setAttribute('aria-busy', 'false');
  }

  isVisible(): boolean {
    if (!this.root) return false;
    return !this.root.classList.contains('is-hidden');
  }
}

export function createLoadingScreen(): LoadingScreen {
  return new LoadingScreen();
}
