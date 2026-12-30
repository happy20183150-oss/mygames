import { useEffect, useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, Check, ChevronRight } from './pixelIcons';
import type { GameState } from '../shared/types';

const titles = ['金庫と帳場', '通路の設え', '初陣を迎える', '戦利品の扱い'];
const lessons = [
  '下の『▲ 移動』から『金庫・帳場』へ行き、金庫の扉を押して資金と維持費を確かめましょう。',
  '『地下防衛』に戻り、右端の『◀ 建設』を開いて岩盤を掘り、通路に罠をひとつ据えてみましょう。',
  '準備が整ったら『侵攻を迎える』でヴァルグ帝国の部隊を迎撃します。',
  '回収した品は『工房・蔵』で鑑定や手入れを、『交易所』で売却できます。絵の設備をクリックして各室を切り盛りしてください。',
];

export function useTutorial(state: GameState, atVault: boolean) {
  const [step, setStep] = useState<number | null>(null);
  const [collapsed, collapse] = useState(false);
  const { phase, day } = state;
  const traps = state.dungeon.tiles.reduce(
    (n, row) => n + row.filter((tile) => tile.trap).length,
    0,
  );
  // During review, wait for a new milestone on this page, ignoring unrelated room visits.
  const milestones = [
    atVault ? 'vault' : '',
    phase === 'battle' || phase === 'settlement' ? phase : traps >= 2 ? String(traps) : '',
    day >= 2 && phase === 'planning' ? String(day) : '',
    '',
  ];
  const [review, setReview] = useState<string[] | null>(null);
  const reached = step === null ? '' : milestones[step];
  useEffect(() => {
    if (step === null || review?.[step] === reached) return;
    if (review) setReview(null);
    if (reached) setStep(step + 1);
  }, [step, reached, review]);

  function show(page: number | null, reviewing: string[] | null = null) {
    setStep(page);
    setReview(reviewing);
    collapse(false);
  }
  return {
    start: () => show(0),
    restart: () => show(0, milestones),
    close: () => show(null),
    current:
      step === null
        ? null
        : {
            step,
            collapsed,
            toggle: () => collapse(!collapsed),
            back: () => show(step - 1, milestones),
            next: () => show(step + 1, review),
            close: () => show(null),
          },
  };
}

type GuideProps = { guide: NonNullable<ReturnType<typeof useTutorial>['current']> };

export function TutorialGuide(props: GuideProps) {
  const { step, collapsed, toggle, close, back, next } = props.guide;
  return (
    <aside className="tutorial" data-testid="tutorial-guide" aria-label="チュートリアル">
      <div className="tutorial-head">
        <button
          className="flat"
          data-testid="tutorial-toggle-btn"
          aria-expanded={!collapsed}
          onClick={toggle}
          aria-label={collapsed ? 'ガイドを開く' : 'ガイドを折りたたむ'}
        >
          {collapsed ? <ChevronDown /> : <ChevronUp />}
        </button>
        <span className="lesson-count">
          <BookOpen />
          {step + 1}/{titles.length}
        </span>
        <h2 aria-live="polite">{titles[step]}</h2>
        <button className="flat" data-testid="tutorial-skip-btn" onClick={close}>
          終了
        </button>
      </div>
      {!collapsed && (
        <div className="tutorial-body">
          <p key={step}>{lessons[step]}</p>
          <div className="row">
            {step > 0 && (
              <button data-testid="tutorial-back-btn" onClick={back}>
                戻る
              </button>
            )}
            {step === titles.length - 1 ? (
              <button className="primary" data-testid="tutorial-finish-btn" onClick={close}>
                <Check />
                案内を終える
              </button>
            ) : (
              <button className="primary" data-testid="tutorial-next-btn" onClick={next}>
                次へ
                <ChevronRight />
              </button>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}

export function SettlementTutorialTip() {
  return (
    <p className="settlement-tip" data-testid="settlement-tutorial-tip">
      帳簿を締めて、翌日へ進みます。
    </p>
  );
}
