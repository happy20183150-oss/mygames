import { useState, type CSSProperties } from 'react';
import { ArrowLeft, Check, Lock, Volume2, VolumeX } from 'lucide-react';
import {
  BODY_ITEMS,
  HEAD_ITEMS,
  PROP_ITEMS,
  STAGES,
  STAGE_BY_ID,
  SYNERGIES,
  type DisguiseItemDef,
  type DisguiseLoadout,
  type DisguiseSlot,
  type GameSnapshot,
  type StageId,
} from '../shared';
import type { KonbiniScene } from '../render/konbiniScene';
import { CLERK_SHORT, HOW_TO, LOCK_JOKE, NO_SYNERGY_HINT, SYNERGY_SHOUT } from './comedyCopy';
import { SceneCanvas } from './SceneCanvas';
import { useTip } from './TitleScreen';

interface Props {
  snap: GameSnapshot;
  scene: KonbiniScene;
  onBack: () => void;
  onSelectStage: (id: StageId) => void;
  onEquip: (partial: Partial<DisguiseLoadout>) => void;
  onLocked: () => void;
  onStart: () => void;
  onToggleMute: () => void;
}

const SLOTS: ReadonlyArray<{ slot: DisguiseSlot; label: string; items: DisguiseItemDef[] }> = [
  { slot: 'head', label: '頭', items: HEAD_ITEMS },
  { slot: 'body', label: '体', items: BODY_ITEMS },
  { slot: 'prop', label: '小道具', items: PROP_ITEMS },
];

const STATS = [
  { key: 'dandyPower', label: 'ダンディ', color: '#f59e0b' },
  { key: 'stability', label: '安定', color: '#00b86b' },
  { key: 'sweatResist', label: '汗耐性', color: '#38bdf8' },
  { key: 'stealth', label: '擬態', color: '#a855f7' },
] as const;

/** Best theoretical total per stat is ~120; the bar saturates there. */
const STAT_MAX = 120;

const shortName = (stageId: StageId): string => CLERK_SHORT[stageId];

export function PrepScreen({ snap, scene, onBack, onSelectStage, onEquip, onLocked, onStart, onToggleMute }: Props) {
  const [slot, setSlot] = useState<DisguiseSlot>('head');
  const tip = useTip();
  const { loadout, computedStats, selectedStageId, save } = snap;
  const stage = STAGE_BY_ID[selectedStageId];
  const synergy = SYNERGIES.find((s) => s.id === computedStats.activeSynergyId) ?? null;
  const active = SLOTS.find((s) => s.slot === slot) ?? SLOTS[0]!;

  return (
    <main className="prep" data-testid="prep-screen" style={{ '--accent': stage.accentColor, '--accent2': stage.accentColor2 } as CSSProperties}>
      <header className="prep__bar">
        <button type="button" className="btn btn--round" onClick={onBack} aria-label="タイトルへ戻る">
          <ArrowLeft aria-hidden />
        </button>
        <h2>38歳になる準備</h2>
        <p className="prep__tip">{tip}</p>
        <button type="button" className="btn btn--round" onClick={onToggleMute} aria-label={save.muted ? '音をオンにする' : '音をオフにする'} aria-pressed={save.muted}>
          {save.muted ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
        </button>
      </header>

      <section className="prep__preview" aria-label="変装プレビュー">
        <div className="prep__canvas">
          <SceneCanvas scene={scene} label="現在の変装プレビュー" />
        </div>
        <div className={`syn ${synergy ? 'syn--on' : ''}`} data-testid="synergy-card" aria-live="polite">
          {synergy ? (
            <>
              <span className="syn__badge">シナジー発動!!</span>
              <strong>{synergy.name}</strong>
              <em>{SYNERGY_SHOUT[synergy.id]}</em>
              <p>{synergy.description}</p>
            </>
          ) : (
            <p>{NO_SYNERGY_HINT}</p>
          )}
        </div>
      </section>

      <div className="prep__body">
        <section className="stages" aria-label="店員を選ぶ">
          <div className="stages__list" role="radiogroup" aria-label="対戦する店員">
            {STAGES.map((s) => {
              const rank = save.stageBestRanks[s.id];
              return (
                <button
                  type="button"
                  key={s.id}
                  role="radio"
                  aria-checked={s.id === selectedStageId}
                  className="stage-chip"
                  style={{ '--c': s.accentColor } as CSSProperties}
                  onClick={() => onSelectStage(s.id)}
                  data-testid={`select-${s.id}`}
                >
                  <b>{s.number}</b>
                  <span>{shortName(s.id)}</span>
                  <small aria-label={`難易度${s.difficultyStars}`}>{'★'.repeat(s.difficultyStars)}</small>
                  {rank && <i>{rank}</i>}
                </button>
              );
            })}
          </div>
          <div className="stage-info">
            <p>
              <b>{stage.clerkTitle}</b>
              <span>{stage.storeName} / {stage.shiftLabel}</span>
            </p>
            <p className="stage-info__waves" aria-label={`全${stage.waves.length}戦`}>
              {stage.waves.map((w, i) => (
                <span key={`${w.kind}-${i}`} title={w.title}>{HOW_TO[w.kind].icon}</span>
              ))}
            </p>
          </div>
        </section>

        <section className="wardrobe" aria-label="変装を選ぶ">
          <div className="tabs" role="tablist">
            {SLOTS.map((s) => (
              <button
                type="button"
                key={s.slot}
                role="tab"
                aria-selected={s.slot === slot}
                onClick={() => setSlot(s.slot)}
                data-testid={`tab-${s.slot}`}
              >
                {s.label}
              </button>
            ))}
          </div>
          <div className="items" role="tabpanel">
            {active.items.map((item) => {
              const unlocked = save.unlockedItems.includes(item.id);
              const on = loadout[item.slot] === item.id;
              return (
                <button
                  type="button"
                  key={item.id}
                  className={`item ${on ? 'item--on' : ''} ${unlocked ? '' : 'item--locked'}`}
                  style={{ '--c': item.accentColor } as CSSProperties}
                  aria-pressed={on}
                  aria-disabled={!unlocked}
                  onClick={() => (unlocked ? onEquip({ [item.slot]: item.id }) : onLocked())}
                  data-testid={`item-${item.id}`}
                >
                  <span className="item__mark" aria-hidden>{unlocked ? on ? <Check /> : null : <Lock />}</span>
                  <span className="item__text">
                    <strong>{item.name}</strong>
                    <small>{unlocked ? item.subtitle : `${item.unlockStageId ? shortName(item.unlockStageId) : ''}クリアで解放（${LOCK_JOKE}）`}</small>
                  </span>
                  {on && <span className="item__desc">{item.description}{item.gadgetName ? `【${item.gadgetName}×${computedStats.gadgetCharges}】` : ''}</span>}
                </button>
              );
            })}
          </div>
          <dl className="stats">
            {STATS.map((s) => {
              const v = Math.round(computedStats[s.key]);
              return (
                <div key={s.key}>
                  <dt>{s.label}</dt>
                  <dd>
                    <span className="stats__bar"><i style={{ width: `${Math.min(100, (v / STAT_MAX) * 100)}%`, background: s.color }} /></span>
                    <b>{v}</b>
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      </div>

      <footer className="prep__cta">
        <button type="button" className="btn btn--primary btn--xl" onClick={onStart} data-testid="start-battle">
          レジに並ぶ！
          <small>vs {shortName(selectedStageId)}{computedStats.scoreMultiplier > 1 ? ` ・ スコア×${computedStats.scoreMultiplier.toFixed(2)}` : ''}</small>
        </button>
      </footer>
    </main>
  );
}
