import { useEffect, useRef, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import {
  DISGUISE_BY_ID,
  type BalanceState,
  type BattleState,
  type DisguiseLoadout,
  type EngineInput,
  type GameSnapshot,
  type GazeState,
  type InterrogationState,
  type StageDef,
  type VoiceState,
} from '../shared';
import { FIX_LABEL, HOW_TO, INTROS, OUTCOME_COPY, TONE_LABEL, VOICE_ZONE_COPY } from './comedyCopy';
import { canUseGadget } from './gadget';
import type { HoldController } from './holdController';
import { TouchPanelView } from './TouchPanelView';

interface Props {
  battle: BattleState;
  stage: StageDef;
  loadout: DisguiseLoadout;
  holds: HoldController;
  /** Reads live engine state, which may be newer than the rendered `battle`. */
  getSnapshot: () => GameSnapshot;
  dispatch: (input: EngineInput) => void;
}

type Dispatch = Props['dispatch'];

const pct = (v: number): string => `${Math.min(100, Math.max(0, v * 100)).toFixed(1)}%`;

/** Fires on pointer-down for zero-latency taps; keyboard/AT activation still works. */
function press(fn: () => void) {
  return {
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>): void => {
      if (e.button > 0) return;
      e.preventDefault();
      fn();
    },
    onClick: (e: { detail: number }): void => {
      if (e.detail === 0) fn();
    },
  };
}

interface HoldButtonProps {
  className: string;
  active: boolean;
  onHold: (source: string) => void;
  holds: HoldController;
  label: string;
  testId: string;
  children: ReactNode;
}

/**
 * Pointer release is owned by window-level pointerup/cancel/blur, so it survives
 * unmounts. Enter/Space holds belong to the focused button and end with its focus;
 * blur leaves pointers alone, since a second finger may move focus mid-hold.
 */
function HoldButton({ className, active, onHold, holds, label, testId, children }: HoldButtonProps) {
  const keys = useRef(new Set<string>());
  const releaseKeys = (): void => {
    for (const source of keys.current) holds.release(source);
    keys.current.clear();
  };
  useEffect(() => {
    const held = keys.current;
    return () => {
      for (const source of held) holds.release(source);
      held.clear();
    };
  }, [holds]);

  const isHoldKey = (e: ReactKeyboardEvent): boolean => e.key === 'Enter' || e.key === ' ';
  const sourceOf = (e: ReactKeyboardEvent): string => `key:${testId}:${e.code}`;

  return (
    <button
      type="button"
      className={`${className} ${active ? 'is-held' : ''}`}
      aria-label={label}
      aria-pressed={active}
      data-testid={testId}
      onPointerDown={(e) => {
        if (e.button > 0) return;
        e.preventDefault();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Synthetic pointers cannot be captured; the window listeners still apply.
        }
        onHold(`p${e.pointerId}`);
      }}
      onPointerUp={(e) => holds.release(`p${e.pointerId}`)}
      onPointerCancel={(e) => holds.release(`p${e.pointerId}`)}
      onLostPointerCapture={(e) => holds.release(`p${e.pointerId}`)}
      onKeyDown={(e) => {
        if (!isHoldKey(e) || e.ctrlKey || e.metaKey || e.altKey) return;
        // Also tells the global key handler that this press is taken.
        e.preventDefault();
        if (e.repeat) return;
        keys.current.add(sourceOf(e));
        onHold(sourceOf(e));
      }}
      onKeyUp={(e) => {
        if (!isHoldKey(e)) return;
        e.preventDefault();
        keys.current.delete(sourceOf(e));
        holds.release(sourceOf(e));
      }}
      onBlur={releaseKeys}
    >
      {children}
    </button>
  );
}

/* ------------------------------ balance ------------------------------ */

function BalanceView({ mg, loadout, holds, dispatch }: { mg: BalanceState; loadout: DisguiseLoadout; holds: HoldController; dispatch: Dispatch }) {
  const fix = FIX_LABEL[loadout.head];
  const sneeze = mg.brotherSneezeWarningMs > 0;
  const inZone = Math.abs(mg.tilt) <= mg.sweetHalfWidth;
  const alert = sneeze ? '弟「ハ…ハ…ハックシ…」踏ん張れ！' : mg.mustacheNeedsFix ? fix.alarm : inZone ? 'いい姿勢だ。完全に大人。' : mg.tilt > 0 ? '右に傾いてる！左へ！' : '左に傾いてる！右へ！';
  return (
    <div className="mg mg--balance">
      <div className={`gauge ${inZone ? 'gauge--ok' : ''}`} role="meter" aria-label="傾き" aria-valuemin={-1} aria-valuemax={1} aria-valuenow={Number(mg.tilt.toFixed(2))}>
        <span className="gauge__zone" style={{ left: pct(0.5 - mg.sweetHalfWidth / 2), width: pct(mg.sweetHalfWidth) }} />
        <span className="gauge__mid" />
        <span className="gauge__pin" style={{ left: pct((mg.tilt + 1) / 2) }}>🥸</span>
        {Math.abs(mg.windForce) > 0.05 && (
          <span className={`gauge__wind ${mg.windForce < 0 ? 'gauge__wind--l' : ''}`} aria-hidden>風 {mg.windForce < 0 ? '≪≪' : '≫≫'}</span>
        )}
      </div>
      <p className={`mg__alert ${sneeze || mg.mustacheNeedsFix || !inZone ? 'mg__alert--hot' : ''}`}>{alert}</p>
      <div className="balance__pads">
        <HoldButton className="pad" active={mg.steerDir === -1} holds={holds} onHold={(s) => holds.pressSteer(s, -1)} label="左へ傾ける（長押し）" testId="steer-left">
          <ChevronLeft aria-hidden /><kbd>A</kbd>
        </HoldButton>
        <button type="button" className={`pad pad--fix ${mg.mustacheNeedsFix ? 'pad--hot' : ''}`} data-testid="fix-mustache" {...press(() => dispatch({ type: 'balance_fix_mustache' }))}>
          <span className="pad__peel" style={{ height: pct(mg.mustachePeel) }} aria-hidden />
          <strong>{fix.action}</strong>
          <kbd>Space</kbd>
        </button>
        <HoldButton className="pad" active={mg.steerDir === 1} holds={holds} onHold={(s) => holds.pressSteer(s, 1)} label="右へ傾ける（長押し）" testId="steer-right">
          <ChevronRight aria-hidden /><kbd>D</kbd>
        </HoldButton>
      </div>
    </div>
  );
}

/* ------------------------------- voice ------------------------------- */

function VoiceView({ mg, holds }: { mg: VoiceState; holds: HoldController }) {
  const copy = VOICE_ZONE_COPY[mg.zone];
  const progress = Math.min(1, Math.max(0, mg.spokenProgress));
  const chars = [...mg.targetLine];
  const said = Math.round(progress * chars.length);
  return (
    <div className={`mg mg--voice mg--${mg.zone}`}>
      <p className="voice__line" aria-label={mg.targetLine}>
        {chars.map((c, i) => (
          <span key={i} className={i < said ? 'said' : ''} aria-hidden>{c}</span>
        ))}
      </p>
      <div className="pitch" role="meter" aria-label="声の高さ" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(mg.pitch * 100)} aria-valuetext={copy.label}>
        <span className="pitch__side pitch__side--l">悪魔</span>
        <span className="pitch__zone" style={{ left: pct(mg.sweetMin), width: pct(mg.sweetMax - mg.sweetMin) }}>ダンディ帯</span>
        <span className="pitch__side pitch__side--r">裏声</span>
        <span className="pitch__pin" style={{ left: pct(mg.pitch) }}>{mg.zone === 'falsetto' ? '🐤' : mg.zone === 'dandy' ? '🎩' : '👹'}</span>
      </div>
      <HoldButton className="pad pad--wide pad--voice" active={mg.isHolding} holds={holds} onHold={(s) => holds.pressVoice(s)} label="長押しで声を低くする" testId="voice-hold">
        <strong>{mg.isHolding ? '低音キープ中…' : '長押しで低い声'}</strong>
        <small>{copy.hint}</small>
        <kbd>Space 長押し</kbd>
      </HoldButton>
    </div>
  );
}

/* --------------------------- interrogation --------------------------- */

function InterrogationView({ mg, dispatch }: { mg: InterrogationState; dispatch: Dispatch }) {
  const locked = mg.answeredIndex !== null || mg.lastOutcome !== null;
  const outcome = mg.lastOutcome ? OUTCOME_COPY[mg.lastOutcome] : null;
  return (
    <div className="mg mg--quiz">
      <p className="quiz__q">
        <span>{mg.roundIndex + 1}/{mg.totalRounds}</span>
        {mg.questionText}
      </p>
      <div className="quiz__choices">
        {mg.choices.map((c) => (
          <button
            type="button"
            key={`${mg.questionId}-${c.index}`}
            className={`choice ${mg.answeredIndex === c.index ? `choice--${outcome?.tone ?? 'ok'}` : ''}`}
            disabled={locked}
            data-testid={`choice-${c.index}`}
            {...press(() => dispatch({ type: 'interrogation_answer', choiceIndex: c.index }))}
          >
            <kbd>{c.index + 1}</kbd>
            <span>{c.text}</span>
            {c.tone === 'gamble' && <em>🎲{TONE_LABEL.gamble}</em>}
          </button>
        ))}
      </div>
      {outcome && <p className={`quiz__outcome quiz__outcome--${outcome.tone}`} role="status">{outcome.label}</p>}
    </div>
  );
}

/* -------------------------------- gaze -------------------------------- */

function GazeView({ mg, dispatch }: { mg: GazeState; dispatch: Dispatch }) {
  const hot = mg.scanPos >= mg.weakSpotStart && mg.scanPos <= mg.weakSpotEnd;
  const cooling = mg.cooldownMs > 0;
  return (
    <div className="mg mg--gaze">
      <div className="gaze__info">
        <span>かわした回数 <b>{mg.dodgesLanded}/{mg.dodgesRequired}</b></span>
        <span aria-label={`残りミス${mg.strikesRemaining}回`}>{'🧢'.repeat(Math.max(0, mg.strikesRemaining)) || '後がない！'}</span>
      </div>
      <div className={`scan ${hot ? 'scan--hot' : ''}`} aria-hidden>
        <span className="scan__zone" style={{ left: pct(mg.weakSpotStart), width: pct(mg.weakSpotEnd - mg.weakSpotStart) }}>咳払い</span>
        <span className="scan__eye" style={{ left: pct(mg.scanPos) }}>👁️</span>
      </div>
      <button type="button" className={`pad pad--wide pad--gaze ${hot && !cooling ? 'pad--go' : ''}`} data-cooling={cooling} data-testid="gaze-dodge" {...press(() => dispatch({ type: 'gaze_dodge' }))}>
        <strong>{hot && !cooling ? '今だ！ゴホン！！' : cooling ? '……スッ' : 'ゴホン！（咳払い）'}</strong>
        <small>緑のゾーンに眼光が来たら押せ</small>
        <kbd>Space</kbd>
      </button>
    </div>
  );
}

/* -------------------------------- shell -------------------------------- */

export function MinigamePanel({ battle, stage, loadout, holds, getSnapshot, dispatch }: Props) {
  const mg = battle.activeMinigame;
  const transition = battle.subPhase === 'wave_transition';
  const current = stage.waves[battle.waveIndex];
  // Between waves the panel announces what comes next; undefined = the store is cleared.
  const wave = transition ? stage.waves[battle.waveIndex + 1] : current;
  const cleared = battle.mode === 'endless' ? '次のコンビニへ移動中…' : '会計完了！レシート発券中…';
  const playing = battle.subPhase === 'minigame' && mg;
  const intro = INTROS[stage.id];
  const kind = mg?.kind ?? wave?.kind ?? current?.kind ?? 'balance';
  const how = HOW_TO[kind];
  const prop = DISGUISE_BY_ID[loadout.prop];
  const left = mg ? Math.max(0, mg.timeLeftMs) : 0;
  const ratio = mg ? left / Math.max(1, mg.durationMs) : 1;
  const heading =
    battle.subPhase === 'intro' ? stage.storeName
    : battle.subPhase === 'outro' ? 'お会計'
    : transition && !wave ? 'レジ突破！'
    : wave?.title ?? how.goal;

  let content: ReactNode;
  if (battle.subPhase === 'intro') {
    content = (
      <button type="button" className="intro" data-testid="skip-intro" {...press(() => dispatch({ type: 'skip_intro' }))}>
        <span className="intro__tag">{intro.tagline}</span>
        <span className="intro__narr">{intro.narration}</span>
        <span className="intro__clerk"><b>{stage.clerkName}</b>{intro.clerk}</span>
        <span className="intro__hero"><b>俺（38・設定）</b>{intro.hero}</span>
        <span className="intro__ctl">
          <span aria-hidden>{how.icon}</span> <span className="touch-only">{how.touch}</span><span className="mouse-only">{how.keys}</span>
        </span>
        <span className="intro__go"><span className="touch-only">タップで勝負！ ▶</span><span className="mouse-only">Space で勝負！ ▶</span></span>
      </button>
    );
  } else if (transition && !wave) {
    content = (
      <div className="howto" data-testid="store-cleared">
        <span className="howto__icon" aria-hidden>{battle.mode === 'endless' ? '🏪' : '🧾'}</span>
        <strong>{cleared}</strong>
      </div>
    );
  } else if (transition) {
    content = (
      <div className="howto" data-testid="wave-transition">
        <span className="howto__icon" aria-hidden>{how.icon}</span>
        <strong>{wave?.title}</strong>
        <p>{how.goal}</p>
        <p className="howto__ctl"><span className="touch-only">{how.touch}</span><span className="mouse-only">{how.keys}</span></p>
      </div>
    );
  } else if (battle.subPhase === 'outro') {
    content = (
      <div className="howto howto--outro">
        <span className="howto__icon" aria-hidden>🧾</span>
        <strong>レシート印刷中…</strong>
        <p>人生の精算をしています</p>
      </div>
    );
  } else if (mg) {
    content =
      mg.kind === 'balance' ? <BalanceView mg={mg} loadout={loadout} holds={holds} dispatch={dispatch} />
      : mg.kind === 'voice' ? <VoiceView mg={mg} holds={holds} />
      : mg.kind === 'interrogation' ? <InterrogationView mg={mg} dispatch={dispatch} />
      : mg.kind === 'gaze' ? <GazeView mg={mg} dispatch={dispatch} />
      : <TouchPanelView state={mg} getSnapshot={getSnapshot} dispatch={dispatch} />;
  }

  return (
    <section
      className="panel"
      data-kind={kind}
      data-sub={battle.subPhase}
      style={{ '--accent': stage.accentColor, '--accent2': stage.accentColor2 } as CSSProperties}
      data-testid="minigame-panel"
    >
      <div className="panel__box">
        <div className="panel__head">
          <strong>{heading}</strong>
          {playing && <b className={ratio < 0.3 ? 'is-low' : ''}>{(left / 1000).toFixed(1)}</b>}
        </div>
        {playing && <div className={`timebar ${ratio < 0.3 ? 'timebar--low' : ''}`} aria-hidden><i style={{ transform: `scaleX(${ratio})` }} /></div>}
        <div className="panel__content">{content}</div>
      </div>
      <div className="panel__foot">
        <button
          type="button"
          className={`gadget ${battle.gadgetActiveMs > 0 ? 'gadget--active' : ''}`}
          disabled={!canUseGadget(battle)}
          data-testid="gadget-button"
          {...press(() => {
            if (canUseGadget(getSnapshot().battle)) dispatch({ type: 'use_gadget' });
          })}
        >
          <Sparkles aria-hidden />
          <span>
            <small>ごまかす <kbd>Q / E</kbd></small>
            <strong>{prop.gadgetName ?? prop.name}</strong>
          </span>
          <b aria-label={`残り${battle.gadgetChargesLeft}回`}>×{battle.gadgetChargesLeft}</b>
        </button>
      </div>
    </section>
  );
}
