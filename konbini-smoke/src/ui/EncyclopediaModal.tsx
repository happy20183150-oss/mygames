import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Trash2, X } from 'lucide-react';
import { ENDINGS, STAGES, type SaveData } from '../shared';
import { ENDING_ICON, EPILOGUES } from './comedyCopy';
import { useDialog } from './useDialog';

interface Props {
  save: SaveData;
  onClose: () => void;
  onReset: () => void;
}

const ARM_MS = 6000;
/** The confirm button appears under the pointer; ignore the tail of a double-click. */
const ARM_GUARD_MS = 400;

/** A held Enter auto-repeats as clicks; only a fresh press may activate these buttons. */
function ignoreRepeat(e: ReactKeyboardEvent): void {
  if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
}

export function EncyclopediaModal({ save, onClose, onReset }: Props) {
  const ref = useDialog<HTMLDivElement>(onClose);
  const [armed, setArmed] = useState(false);
  const [wiped, setWiped] = useState(false);
  const resetRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const armedAt = useRef(0);

  useEffect(() => {
    if (!armed) return undefined;
    // Swapping the buttons drops focus, so park it on the harmless choice.
    cancelRef.current?.focus({ preventScroll: true });
    const id = window.setTimeout(() => setArmed(false), ARM_MS);
    return () => {
      window.clearTimeout(id);
      if (document.activeElement === document.body) resetRef.current?.focus({ preventScroll: true });
    };
  }, [armed]);

  const arm = (): void => {
    armedAt.current = performance.now();
    setArmed(true);
    setWiped(false);
  };
  const wipe = (): void => {
    if (performance.now() - armedAt.current < ARM_GUARD_MS) return;
    setArmed(false);
    setWiped(true);
    onReset();
  };

  return (
    <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal modal--book" role="dialog" aria-modal="true" aria-label="エンディング図鑑" tabIndex={-1} ref={ref} data-testid="encyclopedia-modal">
        <header className="book__head">
          <h2>38歳（設定）図鑑</h2>
          <b>{save.unlockedEndings.length}/{ENDINGS.length}</b>
          <button type="button" className="btn btn--round" onClick={onClose} aria-label="図鑑を閉じる" data-testid="close-encyclopedia"><X aria-hidden /></button>
        </header>
        <div className="book__scroll">
          <ul className="cards">
            {ENDINGS.map((e) => {
              const found = save.unlockedEndings.includes(e.id);
              return (
                <li key={e.id} className={`card ${found ? (e.victory ? 'card--win' : 'card--lose') : 'card--unknown'}`}>
                  <span className="card__icon" aria-hidden>{found ? ENDING_ICON[e.id] : '？'}</span>
                  <small>No.{String(e.number).padStart(2, '0')} {e.victory ? '成功' : '失敗'}</small>
                  <strong>{found ? e.title : '？？？'}</strong>
                  <p>{found ? e.summary : `ヒント：${e.tag}`}</p>
                  {found && <q>{EPILOGUES[e.id][EPILOGUES[e.id].length - 1]}</q>}
                </li>
              );
            })}
          </ul>
          <h3>対戦記録</h3>
          <table className="records">
            <tbody>
              {STAGES.map((s) => (
                <tr key={s.id}>
                  <th scope="row"><i style={{ background: s.accentColor }}>{s.number}</i>{s.clerkName}</th>
                  <td>{save.stageBestRanks[s.id] ?? '—'}</td>
                  <td>{save.stageBestScores[s.id]?.toLocaleString('ja-JP') ?? '未挑戦'}</td>
                </tr>
              ))}
              <tr>
                <th scope="row"><i>∞</i>連続来店</th>
                <td>{save.endlessBestStores}店</td>
                <td>{save.endlessBestScore.toLocaleString('ja-JP')}</td>
              </tr>
            </tbody>
          </table>
          <p className="book__runs">来店 {save.totalRuns}回 / お買い上げ {save.totalWins}回</p>
          {armed ? (
            <div className="book__confirm" role="group" aria-label="記録を初期化しますか？" key="confirm">
              <button type="button" className="btn btn--danger" onKeyDown={ignoreRepeat} onClick={wipe} data-testid="reset-confirm">
                <Trash2 aria-hidden /> 本当に初期化
              </button>
              <button type="button" className="btn btn--cream" ref={cancelRef} onKeyDown={ignoreRepeat} onClick={() => setArmed(false)} data-testid="reset-cancel">
                キャンセル
              </button>
            </div>
          ) : (
            <button type="button" className="btn btn--cream" key="reset" ref={resetRef} onKeyDown={ignoreRepeat} onClick={arm} data-testid="reset-save">
              <Trash2 aria-hidden /> {wiped ? '14歳に戻りました' : '記録をリセット'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
