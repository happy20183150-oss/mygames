import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronsRight } from './pixelIcons';
import { StoryArt } from './Frontispiece';

const scenes = [
  {
    title: '灰嶺の地下砦、グレイル',
    body: (
      <>
        <p>
          ヴァルグ鉄鋼帝国とソルナ連合王国の戦は、父の代から終わらない。国境の灰嶺山脈に掘られたグレイル砦の底で、青白い希少鉱石
          <b>「蒼脈核」</b>が低く脈打つ。
        </p>
        <p>帝国の軍靴が、この冬も峠を越えてくる。</p>
      </>
    ),
  },
  {
    title: '食扶持の約定と、一冊の帳簿',
    body: (
      <>
        <p>
          朝、ソルナ連合の荷馬車が粉と塩を降ろしていく。<b>「食扶持の約定」</b>
          で届くのは、一家が飢えずに暮らすための食い扶持だけだ。
        </p>
        <p>
          砦を直す金も、雇い人の日当も、一銭たりとも下りない。当主カレン＝グレイは鉄の金庫を開け、古い出納帳に今日の日付を記した。
        </p>
      </>
    ),
  },
  {
    title: '拾い、鍛え、明日へつなぐ',
    body: (
      <>
        <p>
          昨夜、通路で拾った帝国の槍を街道で売り、今朝はその代金で鉄杭を打たせた。強い仕掛けほど維持に金が掛かり、戦利品も目利きを誤れば元が取れない。
        </p>
        <p>灯りを手に、カレンは地下の防衛線へ降りていった。</p>
      </>
    ),
  },
];

type StoryProps = { back: () => void; start: (guided: boolean) => void; replay: boolean };

export function StoryScreen({ back, start, replay }: StoryProps) {
  const [scene, setScene] = useState(0);
  const last = scene === scenes.length - 1;
  const previous = () => (scene ? setScene(scene - 1) : back());
  const finish = () => (replay ? back() : start(true));
  const advance = () => (last ? finish() : setScene(scene + 1));
  useEffect(() => {
    function navigate(event: KeyboardEvent) {
      if (event.altKey || event.metaKey || event.ctrlKey || event.repeat) return;
      if (event.key === 'Enter' && event.target instanceof HTMLButtonElement) return;
      switch (event.key) {
        case 'ArrowRight':
        case 'Enter':
          advance();
          break;
        case 'ArrowLeft':
          previous();
          break;
        case 'Escape':
          finish();
          break;
        default:
          return;
      }
      event.preventDefault();
    }
    window.addEventListener('keydown', navigate);
    return () => window.removeEventListener('keydown', navigate);
  });
  return (
    <div className="front story-screen" data-testid="story-screen">
      <section className="front-frame story-card" aria-label="導入ストーリー">
        <div className="story-bar">
          <span className="gold-text">序章</span>
          <span className="story-progress">
            {scene + 1} / {scenes.length}
          </span>
          <button className="flat" data-testid="story-skip-btn" onClick={finish}>
            スキップ
            <ChevronsRight />
          </button>
        </div>
        <div key={scene} className="scene" aria-live="polite">
          <StoryArt scene={scene} />
          <div className="story-copy">
            <div className="act">第{scene + 1}幕</div>
            <h1>{scenes[scene].title}</h1>
            {scenes[scene].body}
          </div>
        </div>
        <div className="story-actions">
          <button className="flat" data-testid="story-back-btn" onClick={previous}>
            <ChevronLeft />
            戻る
          </button>
          {!last ? (
            <button className="primary" data-testid="story-next-btn" onClick={advance}>
              次へ
              <ChevronRight />
            </button>
          ) : replay ? (
            <button className="primary" onClick={back}>
              砦に戻る
              <ChevronRight />
            </button>
          ) : (
            <>
              <button data-testid="story-start-plain-btn" onClick={() => start(false)}>
                チュートリアルなしで開始
              </button>
              <button className="primary" data-testid="story-start-tutorial-btn" onClick={finish}>
                チュートリアル付きで第1日へ
                <ChevronRight />
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
