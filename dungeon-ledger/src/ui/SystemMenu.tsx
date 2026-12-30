import { useState, type ReactNode } from 'react';
import { BookOpen, FolderOpen, Save, House, FileJson, Play, Plus } from './pixelIcons';
import type { GameEngine } from '../shared/api';
import type { ActionResult } from '../shared/types';
import { PROVISIONAL_CONFIG as C } from '../shared/config';
import { Dialog, Crest, gold } from './common';

export function SystemMenu({
  close,
  save,
  load,
  json,
  restart,
  replay,
  title,
  reset,
  message,
}: {
  close: () => void;
  save: () => void;
  load: () => void;
  json: () => void;
  restart: () => void;
  replay: () => void;
  title: () => void;
  reset: () => void;
  message: ReactNode;
}) {
  return (
    <Dialog testId="system-menu-modal" label="メニュー" close={close}>
      <div className="guide-menu">
        <h2 className="act">
          <Crest />
          境界砦の帳簿
        </h2>
        <button className="primary" onClick={close}>
          <Play />
          ゲームに戻る
        </button>
        <div className="save-pair">
          <button data-testid="save-btn" onClick={save}>
            <Save />
            保存
          </button>
          <button onClick={load}>
            <FolderOpen />
            読込
          </button>
        </div>
        <button onClick={json}>
          <FileJson />
          JSON 書出・読込
        </button>
        <button data-testid="guide-restart-btn" onClick={restart}>
          <BookOpen />
          チュートリアルを最初から
        </button>
        <button data-testid="guide-replay-btn" onClick={replay}>
          <Crest />
          導入ストーリーを再視聴
        </button>
        <button data-testid="back-title-btn" onClick={title}>
          <House />
          タイトルへ戻る
        </button>
        <button onClick={reset}>
          <Plus />
          新規ゲーム
        </button>
        <details className="panel pad">
          <summary>砦の規約</summary>
          <p>
            ソルナ連合との「食扶持の約定」により一家の食費は賄われます。蒼脈核の耐久が0になると防衛崩壊。債務は日利
            {C.debtInterestRate * 100}％、現金 {gold(C.bankruptDebtLimit)} 以下または債務が
            {C.maxDebtDaysBeforeBankrupt}日を超えると破産します。
          </p>
        </details>
        {message}
      </div>
    </Dialog>
  );
}

export function SaveDialog({
  engine,
  restore,
  close,
}: {
  engine: GameEngine;
  restore: (data: string) => ActionResult;
  close: () => void;
}) {
  const [data, edit] = useState(() => engine.exportSave());
  const [status, report] = useState('');
  return (
    <Dialog label="セーブデータの移行" close={close}>
      <h2>セーブデータの移行</h2>
      <p>
        現在のデータをコピーするか、読み込みたい JSON
        に置き換えてください。読み込み時に未保存の進行は失われます。
      </p>
      <textarea
        rows={10}
        aria-label="セーブデータ JSON"
        spellCheck={false}
        value={data}
        onChange={(e) => {
          edit(e.target.value);
          report('');
        }}
        onFocus={(e) => e.target.select()}
      />
      <p role="status">{status}</p>
      <div className="row">
        <button onClick={() => edit(engine.exportSave())}>現在のJSONを書き出す</button>
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(data);
              report('コピーしました。');
            } catch {
              report('テキストを選択して手動でコピーしてください。');
            }
          }}
        >
          コピー
        </button>
        <button
          className="primary"
          onClick={() => {
            const result = restore(data);
            if (!result.ok) report(result.message);
          }}
        >
          JSONを読み込む
        </button>
      </div>
    </Dialog>
  );
}
