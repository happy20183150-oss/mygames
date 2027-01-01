import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronsRight, Shield, Zap } from 'lucide-react';
import { Portrait } from './common';

const acts = [
  {
    title: '熱狂の立体アリーナ — STRIKE CLASH',
    art: './art/story-01-arena.png',
    lines: [
      '格闘アクションとサッカーが融合した4対4のプロeスポーツ『STRIKE CLASH』。立体フライパス、着地円の体力競り合い、クロスからのダイレクトボレーが超満員のドームを揺らす。',
      'だが国内トップ（Div.1）と世界大会の覇権を握るのは、巨額の資金で総合Sの万能スターを買い集める巨大クラブばかりだった。',
    ],
  },
  {
    title: 'Div.2 の小さなクラブハウスと原石たち',
    art: './art/story-02-clubhouse.png',
    lines: [
      '下部リーグ Div.2 の片隅に誕生した、ひとつの無名クラブ。手元資金はわずか ¥2,800万。',
      'それでもオーナー兼監督となったあなたの前に、常識を覆す5人が集う——総合55・潜在能力92の17歳『HINATA』、テラ熟練度93の職人『TETSU』、司令塔『MIO』、気鋭の『RIKU』、切り札『SHIORI』。',
    ],
  },
  {
    title: '熟練度と戦術が、格上を砕く',
    art: './art/story-03-clash.png',
    lines: [
      'ここでは単純な能力値の比較だけで勝敗は決まらない。キャラ別特訓で一芸を極め、戦術と空中戦の読み合いで格上を撃破する。',
      '毎シーズン変わるメタパッチ、移籍と世代交代を越え、無名の原石を世界最高峰へ育て上げろ。',
    ],
  },
  {
    title: 'トンネルの先に、世界の頂がある',
    art: './art/story-04-dawn.png',
    lines: [
      '発掘、育成、編成、資金繰り、そして全選手自律のリアルタイム観戦。経営室の決断すべてが、ピッチの上の1ゴールに繋がっていく。',
      'Div.2 の最下層から世界最強の王朝を築く物語が、いま幕を開ける。',
    ],
  },
  {
    title: 'オーナー就任・クラブ設立',
    art: './art/story-04-dawn.png',
    lines: [],
  },
];

const roster = [
  ['kaze', 'HINATA', '17歳原石・カゼ'],
  ['pulse', 'MIO', '司令塔・パルス'],
  ['volt', 'RIKU', '気鋭・ヴォルト'],
  ['terra', 'TETSU', 'M93職人・テラ'],
  ['nyx', 'SHIORI', '控え・ニクス'],
] as const;

const defaultName = 'KIBOU RISING';
const defaultShort = 'KBR';

interface StoryProps {
  replay: boolean;
  onExit: () => void;
  onStart: (options?: { clubName: string; shortName: string }) => void;
}

export function StoryScreen({ replay, onExit, onStart }: StoryProps) {
  const [index, setIndex] = useState(0);
  const [previousArt, setPreviousArt] = useState<string>();
  const [clubName, setClubName] = useState(defaultName);
  const [shortName, setShortName] = useState(defaultShort);
  const count = replay ? acts.length - 1 : acts.length;
  const act = acts[index];
  const founding = index === acts.length - 1;
  const longShortName = [...shortName.replace(/\s+/g, '').toUpperCase()].length > 4;

  function goTo(next: number) {
    if (next < 0 || next >= count) {
      onExit();
      return;
    }
    setPreviousArt(act.art);
    setIndex(next);
    window.scrollTo(0, 0);
  }
  function skip() {
    if (replay) onExit();
    else if (founding) onStart();
    else goTo(count - 1);
  }
  function advance() {
    if (founding) {
      onStart({ clubName: clubName.trim() || defaultName, shortName: shortName.trim() || defaultShort });
    } else goTo(index + 1);
  }

  useEffect(() => {
    const next = acts[index + 1];
    if (next && next.art !== act.art) new Image().src = next.art;
  }, [index, act.art]);

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.isComposing || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea')) return;
      if (event.key === 'Enter' && event.target instanceof HTMLElement && event.target.closest('button'))
        return;
      if (event.key === 'ArrowLeft') goTo(index - 1);
      else if (event.key === 'ArrowRight' || event.key === 'Enter') advance();
      else if (event.key === 'Escape') skip();
      else return;
      event.preventDefault();
    }
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  });

  return (
    <main
      className="cinema story-screen"
      data-testid="story-screen"
      style={{ backgroundImage: previousArt ? 'url(' + previousArt + ')' : undefined }}
    >
      <img className="cinema-art" key={act.art} src={act.art} alt="" />
      <div className="story-top">
        <span className="prologue">
          <Zap size={18} fill="currentColor" /> PROLOGUE
        </span>
        <div className="story-progress">
          <span className="story-dots" aria-hidden="true">
            {acts.slice(0, count).map((item, i) => (
              <i key={item.title} className={i === index ? 'current' : i < index ? 'past' : ''} />
            ))}
          </span>
          {index + 1} / {count}
        </div>
        <button data-testid="story-skip-btn" onClick={skip}>
          スキップ <ChevronsRight size={18} />
        </button>
      </div>
      <section className={'cinema-glass story-panel' + (founding ? ' founding' : '')}>
        <div key={index} className="story-copy" aria-live="polite">
          <h1>
            <span>第{index + 1}幕</span>
            {act.title}
          </h1>
          {act.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
        {founding && (
          <>
            <div className="founding-inputs">
              <label>
                クラブ名
                <input maxLength={22} value={clubName} onChange={(e) => setClubName(e.target.value)} />
              </label>
              <label>
                略称
                <input maxLength={5} value={shortName} onChange={(e) => setShortName(e.target.value)} />
              </label>
            </div>
            {longShortName && <p role="alert">略称が4文字を超える場合は「KBR」で登録されます。</p>}
            <ul className="founding-roster" aria-label="初期メンバー">
              {roster.map(([id, name, role]) => (
                <li key={id}>
                  <Portrait id={id} size={48} />
                  <div>
                    <b>{name}</b>
                    <span>{role}</span>
                  </div>
                </li>
              ))}
            </ul>
            <p className="founding-note">
              設立すると現在のセーブを上書きします。スキップの場合は初期設定で開幕します。
            </p>
          </>
        )}
        <div className="story-actions">
          <button data-testid="story-back-btn" onClick={() => goTo(index - 1)}>
            <ArrowLeft size={17} /> 戻る
          </button>
          {founding ? (
            <button className="luminous" data-testid="story-start-btn" onClick={advance}>
              <Shield size={18} /> クラブを設立して Div.2 開幕へ！
            </button>
          ) : (
            <button className="luminous" data-testid="story-next-btn" onClick={advance}>
              次へ <ArrowRight size={18} />
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
