import { Play } from 'lucide-react';
import type { AppController } from '../shared/contracts';
import { TEST_IDS } from '../shared/testids';

export function TitleScreen({ controller }: { controller: AppController }) {
  return (
    <main className="title-screen" data-testid={TEST_IDS.titleScreen}>
      <div className="title-lockup">
        <p className="title-kicker">GRAVITY SLINGSHOT RHYTHM</p>
        <h1>
          <span className="wordmark">ORBITA</span>
          <svg className="wordmark-orbit" viewBox="0 0 400 110" aria-hidden="true">
            <path d="M392 38 C 402 72 300 100 186 101 C 74 102 2 84 8 56" pathLength="1" />
            <circle cx="392" cy="38" r="5" />
          </svg>
          <span className="title-jp">星弦スリング</span>
        </h1>
        <p className="title-tag">重力テザーで星を廻し、<wbr />ビートで解き放つ新感覚リズム</p>
      </div>
      <div className="title-actions">
        <button type="button" className="btn-primary btn-xl" data-testid={TEST_IDS.titlePlayBtn} onClick={() => controller.goToSelect()}>
          <Play size={22} fill="currentColor" strokeWidth={0} /><span>PLAY</span>
        </button>
        <button type="button" className="btn-ghost" data-testid={TEST_IDS.titleHowToBtn} onClick={() => controller.openHowToPlay()}>遊び方</button>
      </div>
    </main>
  );
}
