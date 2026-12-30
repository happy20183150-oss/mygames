import type { CSSProperties, ReactNode } from 'react';
import type { AppController } from '../shared/contracts';
import { DIFFICULTY_META, DIFFICULTY_ORDER, JUDGMENT_META, TIMING_WINDOWS_MS, formatKeyCode } from '../shared/constants';
import { TEST_IDS } from '../shared/testids';
import type { GameSettings, InputChannel, Judgment } from '../shared/types';
import { Modal } from './components/primitives';

const WINDOWS: readonly Judgment[] = ['prism', 'perfect', 'great', 'good'];

/** Miniature of the 3D stage in the same colours as the real notes. */
function Diagram({ kind }: { kind: 'lanes' | 'slam' | 'rails' }) {
  const x = (lane: number, y: number): number => 80 + (lane - 2) * (6 + (y / 84) * 22);
  const note = (lane: number, y: number, cls: string, w = 1) => (
    <polygon className={cls} points={`${x(lane + 0.08, y)},${y} ${x(lane + w - 0.08, y)},${y} ${x(lane + w - 0.05, y + 9)},${y + 9} ${x(lane + 0.05, y + 9)},${y + 9}`} />
  );
  return (
    <svg viewBox="0 0 160 92" className="diagram" aria-hidden="true">
      <polygon className="d-floor" points={`${x(0, 4)},4 ${x(4, 4)},4 ${x(4, 88)},88 ${x(0, 88)},88`} />
      {[1, 2, 3].map((l) => <line key={l} className="d-line" x1={x(l, 4)} y1={4} x2={x(l, 88)} y2={88} />)}
      <line className="d-judge" x1={x(0, 74)} x2={x(4, 74)} y1={74} y2={74} />
      {kind === 'lanes' && <>{note(0, 50, 'd-outer')}{note(2, 26, 'd-inner')}{note(3, 60, 'd-outer')}<polygon className="d-hold" points={`${x(1.3, 12)},12 ${x(1.7, 12)},12 ${x(1.7, 40)},40 ${x(1.3, 40)},40`} />{note(1, 40, 'd-inner')}</>}
      {kind === 'slam' && note(0, 48, 'd-slam', 4)}
      {kind === 'rails' && <>
        <line className="d-rail d-rail--l" x1={x(-0.9, 6)} y1={6} x2={x(-0.7, 84)} y2={70} />
        <line className="d-rail d-rail--r" x1={x(4.9, 6)} y1={6} x2={x(4.7, 84)} y2={70} />
        <polygon className="d-gem d-gem--l" points="20,42 27,49 20,56 13,49" /><polygon className="d-gem d-gem--r" points="128,20 133,25 128,30 123,25" />
      </>}
    </svg>
  );
}

export function HelpModal({ controller, settings }: { controller: AppController; settings: GameSettings }) {
  const key = (c: InputChannel): ReactNode => <kbd key={c} data-ch={c}>{formatKeyCode(settings.keyBindings[c])}</kbd>;
  return (
    <Modal title="HOW TO PLAY" testId={TEST_IDS.helpModal} closeTestId={TEST_IDS.helpCloseBtn} onClose={() => controller.closeHelp()} wide>
      <div className="help">
        <article><Diagram kind="lanes" /><h3>CORE LANES</h3><div className="help__keys">{(['lane0', 'lane1', 'lane2', 'lane3'] as const).map(key)}</div><p>光のバーに重なる瞬間に叩く。リボン付きは最後まで長押し。</p></article>
        <article><Diagram kind="slam" /><h3>PRISM SLAM</h3><div className="help__keys">{key('slam')}</div><p>全幅の金色ゲート。PULSE以上で登場。</p></article>
        <article><Diagram kind="rails" /><h3>FLUX RAILS</h3><div className="help__keys">{key('railL')}{key('railR')}</div><p>左右の浮遊レールに流れる光を押し続ける。HYPER以上で登場。</p></article>
      </div>
      <div className="help__lower">
        <section>
          <h3>DIFFICULTY</h3>
          <ol className="ladder">
            {DIFFICULTY_ORDER.map((d) => {
              const m = DIFFICULTY_META[d];
              return <li key={d} style={{ '--d': m.color } as CSSProperties}><b>{m.label}</b><span>{m.subtitleJa}</span><small>{m.keyScheme}</small></li>;
            })}
          </ol>
        </section>
        <section>
          <h3>TIMING</h3>
          <ul className="windows">
            {WINDOWS.map((j) => (
              <li key={j} style={{ '--j': JUDGMENT_META[j].color, '--w': `${(TIMING_WINDOWS_MS[j] / TIMING_WINDOWS_MS.good) * 100}%` } as CSSProperties}>
                <span>{JUDGMENT_META[j].label}</span><i /><b>±{TIMING_WINDOWS_MS[j]} ms</b>
              </li>
            ))}
          </ul>
          <p>ゲージが満タンになると8秒間OVERDRIVE。コンボ倍率が2倍になる。</p>
        </section>
      </div>
    </Modal>
  );
}
