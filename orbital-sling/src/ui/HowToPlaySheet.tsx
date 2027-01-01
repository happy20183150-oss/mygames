import type { ReactNode } from 'react';
import type { AppController } from '../shared/contracts';
import { TEST_IDS } from '../shared/testids';
import { Sheet } from './controls';

const Finger = ({ x, y, className }: { x: number; y: number; className?: string }) => (
  <g transform={`translate(${x} ${y})`}>
    <g className={className}>
      <circle r="13" className="touch-halo" />
      <circle r="7" className="touch-dot" />
    </g>
  </g>
);

const STAR = 'M0 -12 L2.6 -2.6 L12 0 L2.6 2.6 L0 12 L-2.6 2.6 L-12 0 L-2.6 -2.6Z';

const GESTURES: ReadonlyArray<{ kind: string; name: string; action: string; text: string; art: ReactNode }> = [
  {
    kind: 'tether', name: 'TETHER', action: '長押し→離す',
    text: 'リングが重なったら押し続け、光が出口に届いた瞬間に離す。',
    art: (
      <>
        <path d="M30 96 V60" className="rail" />
        <path d="M30 60 A28 28 0 0 1 86 60" className="arc" />
        <path d="M86 60 V92" className="rail dashed" />
        <circle cx="30" cy="60" r="6" className="node" />
        <path d="M80 82 l6 7 6 -7" className="arrow" />
        <path d={STAR} transform="translate(58 60)" className="star" />
        <path d="M58 60 L77.8 40.2" className="string" />
        <circle cx="77.8" cy="40.2" r="5" className="comet" />
        <Finger x={122} y={70} className="press-hold" />
      </>
    ),
  },
  {
    kind: 'pulse', name: 'PULSE', action: 'タップ',
    text: 'リングがひし形に重なる瞬間に、画面のどこかをタップ。',
    art: (
      <>
        <path d="M24 92 L64 54 L36 14" className="rail" />
        <circle cx="64" cy="54" r="24" className="approach" />
        <path d="M64 38 L75 54 L64 70 L53 54Z" className="gem" />
        <Finger x={122} y={60} className="press-tap" />
      </>
    ),
  },
  {
    kind: 'flick', name: 'FLICK', action: 'フリック',
    text: '矢印の方向へ素早くはらう。始める場所はどこでもOK。',
    art: (
      <>
        <circle cx="52" cy="55" r="26" className="approach" />
        <path d="M36 45 l10 10 -10 10 M48 45 l10 10 -10 10 M60 45 l10 10 -10 10" className="chev" />
        <path d="M98 78 H140" className="swipe" />
        <Finger x={100} y={78} className="press-flick" />
      </>
    ),
  },
  {
    kind: 'binary', name: 'BINARY', action: '2本指タップ',
    text: '双子の星は2本指で同時に。片手モードなら1本でOK。',
    art: (
      <>
        <path d="M54 98 V14" className="rail" />
        <path d="M24 55 H84" className="beam" />
        <path d={STAR} transform="translate(24 55)" className="star" />
        <path d={STAR} transform="translate(84 55)" className="star" />
        <Finger x={114} y={62} className="press-tap" />
        <Finger x={142} y={48} className="press-tap" />
      </>
    ),
  },
];

const KEYS: ReadonlyArray<readonly [string, string]> = [
  ['Z X F J K', 'タップ・長押し'], ['WASD / 矢印', 'フリック'], ['Space', '2本指タップ'],
];

export function HowToPlaySheet({ controller }: { controller: AppController }) {
  return (
    <Sheet title="遊び方" kicker="HOW TO PLAY" testId={TEST_IDS.howToSheet} closeTestId={TEST_IDS.howToCloseBtn} onClose={() => controller.closeHowToPlay()}>
      <p className="howto-lead">彗星は自動で進みます。<b>画面のどこを触ってもOK。</b>縮むリングが重なる瞬間を狙いましょう。</p>
      <div className="gesture-grid">
        {GESTURES.map((g) => (
          <article key={g.kind} className="gesture" data-kind={g.kind}>
            <svg viewBox="0 0 160 110" aria-hidden="true">{g.art}</svg>
            <div>
              <h3><span>{g.name}</span>{g.action}</h3>
              <p>{g.text}</p>
            </div>
          </article>
        ))}
      </div>
      <div className="key-hints">
        <b>PCキーボード</b>
        {KEYS.map(([k, v]) => <span key={k}><kbd>{k}</kbd>{v}</span>)}
      </div>
    </Sheet>
  );
}
