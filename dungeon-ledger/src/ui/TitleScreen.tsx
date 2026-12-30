import { useState } from 'react';
import { BookOpen, ChevronRight, FileJson, Play, Swords } from './pixelIcons';
import { SAVE_VERSION, STORAGE_KEY } from '../shared/api';
import type { SaveData } from '../shared/types';
import { ERA_DEFS } from '../shared/config';
import { Crest, Dialog } from './common';
import { Cavern } from './Frontispiece';

function savePreview() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const { version, state }: SaveData = JSON.parse(raw);
    if (
      version !== SAVE_VERSION ||
      !Number.isSafeInteger(state?.day) ||
      state.day < 1 ||
      !Number.isInteger(state.era) ||
      !Object.hasOwn(ERA_DEFS, state.era) ||
      !Number.isFinite(state.cash)
    )
      return null;
    return `第${state.day}日 ・ ${ERA_DEFS[state.era].name}`;
  } catch {
    return null;
  }
}

type TitleProps = {
  load: () => void;
  beginStory: () => void;
  quickStart: () => void;
  importJson: () => void;
  resume?: () => void;
};

export function TitleScreen({ load, beginStory, quickStart, importJson, resume }: TitleProps) {
  const [menu, openMenu] = useState(false);
  const [preview] = useState(savePreview);
  return (
    <div className="front title-screen" data-testid="title-screen">
      <Cavern />
      <section className="front-frame title-card" aria-label="タイトル">
        <div className="title-crest">
          <Crest />
        </div>
        <h1>境界砦の帳簿</h1>
        <div className="title-roman">BASTION LEDGER</div>
        <p className="tagline">灰嶺の地下砦・グレイル — 帳簿を閉じて、砦の一日が終わる。</p>
        <div className="title-actions">
          {resume && (
            <button className="accent" data-testid="title-resume-btn" onClick={resume}>
              <Play />
              プレイ中の砦に戻る
            </button>
          )}
          {preview && (
            <button className="primary" data-testid="title-continue-btn" onClick={load}>
              <Play />
              つづきから<span className="save-preview">{preview}</span>
            </button>
          )}
          <button
            className={preview ? '' : 'primary'}
            data-testid="title-new-btn"
            onClick={beginStory}
          >
            <BookOpen />
            はじめから
          </button>
          <button
            className={preview ? 'flat' : ''}
            data-testid="title-quick-start-btn"
            onClick={quickStart}
          >
            <Swords />
            序章と案内を省いて始める
            <ChevronRight />
          </button>
        </div>
        <button
          className="flat import-link"
          data-testid="system-menu-btn"
          onClick={() => openMenu(true)}
        >
          ≡ メニュー
        </button>
        {menu && (
          <Dialog label="メニュー" testId="system-menu-modal" close={() => openMenu(false)}>
            <div className="guide-menu">
              <h2>
                <Crest />
                境界砦の帳簿
              </h2>
              <button
                data-testid="title-import-btn"
                onClick={() => {
                  openMenu(false);
                  importJson();
                }}
              >
                <FileJson />
                JSON セーブ読込
              </button>
            </div>
          </Dialog>
        )}
        {resume && (
          <small className="session-note">新規開始・読込で未保存の進行は失われます。</small>
        )}
      </section>
    </div>
  );
}
