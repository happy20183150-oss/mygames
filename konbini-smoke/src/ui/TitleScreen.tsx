import { useEffect, useState } from 'react';
import { BookOpen, Infinity as InfinityIcon, Volume2, VolumeX } from 'lucide-react';
import { ENDINGS, STAGES, SYNERGIES, type SaveData } from '../shared';
import { CLERK_SHORT, DISCLAIMER, TIPS } from './comedyCopy';

interface Props {
  save: SaveData;
  onPlay: () => void;
  onEndless: () => void;
  onBook: () => void;
  onToggleMute: () => void;
}

export function useTip(ms = 4600): string {
  const [i, setI] = useState(() => Math.floor(Math.random() * TIPS.length));
  useEffect(() => {
    const id = window.setInterval(() => setI((n) => (n + 1) % TIPS.length), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return TIPS[i] ?? '';
}

export function TitleScreen({ save, onPlay, onEndless, onBook, onToggleMute }: Props) {
  const tip = useTip();
  return (
    <main className="title" data-testid="title-screen">
      <button
        type="button"
        className="btn btn--round title__mute"
        onClick={onToggleMute}
        aria-label={save.muted ? '音をオンにする' : '音をオフにする'}
        aria-pressed={save.muted}
        data-testid="mute-toggle"
      >
        {save.muted ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
      </button>

      <div className="title__head">
        <p className="title__kicker">コンビニ年齢確認バトル</p>
        <h1 className="logo" aria-label="はい、38歳（設定）です。">
          <span className="logo__a" aria-hidden>はい、</span>
          <span className="logo__b" aria-hidden>38<small>歳</small></span>
          <span className="logo__c" aria-hidden>（設定）</span>
          <span className="logo__d" aria-hidden>です。</span>
        </h1>
      </div>

      <div className="title__frame" data-scene-frame />

      <div className="title__actions">
        <ul className="ribbon" aria-label="登場店員">
          {STAGES.map((s) => (
            <li key={s.id} style={{ background: s.accentColor }}>
              <b>{s.number}</b>
              {CLERK_SHORT[s.id]}
              {save.clearedStages.includes(s.id) && <i aria-label="クリア済み">済</i>}
            </li>
          ))}
          <li className="ribbon__syn">変装シナジー全{SYNERGIES.length}種</li>
        </ul>
        <button type="button" className="btn btn--primary btn--xl" onClick={onPlay} data-testid="play-button">
          来店する！
        </button>
        <div className="title__row">
          <button type="button" className="btn btn--blue" onClick={onEndless} data-testid="endless-button">
            <InfinityIcon aria-hidden /> 連続来店
            {save.endlessBestStores > 0 && <small>最高{save.endlessBestStores}店</small>}
          </button>
          <button type="button" className="btn btn--cream" onClick={onBook} data-testid="encyclopedia-button">
            <BookOpen aria-hidden /> 図鑑
            <small>{save.unlockedEndings.length}/{ENDINGS.length}</small>
          </button>
        </div>
        <p className="title__tip" aria-live="off"><b>38歳の心得</b>{tip}</p>
        <p className="title__note">{DISCLAIMER}</p>
      </div>
    </main>
  );
}
