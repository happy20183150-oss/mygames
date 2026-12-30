import { useEffect, useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import {
  GACHA_COST_STARS,
  HAT_CATALOG,
  THEME_CATALOG,
  getHatSpec,
  getThemeSpec,
  type GachaItem,
  type HatId,
  type MochiGameEngine,
  type ThemeId,
  type TierId,
} from '../../shared';
import type { SoundEngine } from '../../audio/sound';
import { GACHA_H, GACHA_W, drawGachaMachine, type GachaStage } from '../../render/gacha';
import { RARITY_LABEL } from '../constants';
import type { HudState } from '../useGame';
import { CritterCanvas, MiniCanvas, ThemeCanvas } from './canvas';
import { StarGlyph } from './Hud';
import { Modal } from './Modal';

type Tab = 'gacha' | 'theme' | 'hat';
const TABS: [Tab, string][] = [
  ['gacha', 'ガチャ'],
  ['theme', 'テーマきせかえ'],
  ['hat', 'ぼうしきせかえ'],
];

/** A different model for each hat so the wardrobe feels like a fashion show. */
const HAT_MODELS: Record<HatId, TierId> = {
  none: 0,
  ribbon: 3,
  strawberry_leaf: 1,
  star_clip: 5,
  flower_crown: 6,
  crown: 4,
  angel_halo: 7,
};

interface Props {
  engine: MochiGameEngine;
  hud: HudState;
  sound: SoundEngine;
  sync: () => void;
  onClose: () => void;
}

export function GachaModal({ engine, hud, sound, sync, onClose }: Props) {
  const [tab, setTab] = useState<Tab>('gacha');
  return (
    <Modal title="ガチャ＆きせかえ" onClose={onClose} className="modal-gacha">
      <div className="tabs" role="tablist" aria-label="ガチャときせかえ">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls="gacha-panel"
            onClick={() => {
              sound.play('tap');
              setTab(id);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div id="gacha-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="tab-panel">
        {tab === 'gacha' && <GachaTab engine={engine} hud={hud} sound={sound} sync={sync} />}
        {tab === 'theme' && <ThemeTab engine={engine} hud={hud} sound={sound} sync={sync} />}
        {tab === 'hat' && <HatTab engine={engine} hud={hud} sound={sound} sync={sync} />}
      </div>
    </Modal>
  );
}

type TabProps = Omit<Props, 'onClose'>;

function equip({ engine, sound, sync }: TabProps, item: { kind: 'theme'; id: ThemeId } | { kind: 'hat'; id: HatId }): void {
  const ok = item.kind === 'theme' ? engine.selectTheme(item.id) : engine.selectHat(item.id);
  sound.play(ok ? 'equip' : 'nope');
  sync();
}

function GachaTab(props: TabProps) {
  const { engine, hud, sound, sync } = props;
  const [stage, setStage] = useState<GachaStage | 'reveal'>('idle');
  const [item, setItem] = useState<GachaItem | null>(null);
  const [heldStars, setHeldStars] = useState(0);
  const [nope, setNope] = useState(0);
  const startedAt = useRef(0);
  const length = useRef(1);
  const timers = useRef<number[]>([]);
  useEffect(
    () => () => {
      timers.current.forEach((id) => window.clearTimeout(id));
    },
    [],
  );

  const enter = (next: GachaStage, ms: number): void => {
    startedAt.current = performance.now();
    length.current = ms;
    setStage(next);
  };

  const rolling = stage === 'spinning' || stage === 'capsule';
  const stars = rolling ? heldStars : hud.profile.starCandies;
  const missing = GACHA_COST_STARS - hud.profile.starCandies;

  const roll = (): void => {
    if (rolling) return;
    const before = engine.getState().profile.starCandies;
    const result = engine.rollGacha();
    if (!result.ok) {
      sound.play('nope');
      setNope((n) => n + 1);
      return;
    }
    // The refund is part of the surprise, so the balance only shows the cost until the reveal.
    setHeldStars(before - GACHA_COST_STARS);
    setItem(result.item);
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const spinMs = calm ? 350 : 1450;
    const openMs = calm ? 200 : 900;
    enter('spinning', spinMs);
    sound.play('gacha_spin');
    timers.current = [
      window.setTimeout(() => enter('capsule', openMs), spinMs),
      window.setTimeout(() => {
        sound.play(result.item.rarity === 'common' ? 'gacha_open' : 'gacha_rare');
        setStage('reveal');
        sync();
      }, spinMs + openMs),
    ];
  };

  const rollButton = (
    <button
      key={nope}
      type="button"
      className={`cta cta-gacha ${nope > 0 ? 'is-nope' : ''}`}
      aria-disabled={rolling || missing > 0}
      onClick={roll}
    >
      {rolling ? 'まわしてるよ…' : `★${GACHA_COST_STARS} でまわす！`}
    </button>
  );

  return (
    <div className="gacha">
      <div className="balance" aria-label={`星キャンディ ${stars}`}>
        <StarGlyph /> <b>{stars.toLocaleString()}</b>
      </div>
      {stage === 'reveal' && item ? (
        <div className={`reveal rarity-${item.rarity}`} aria-live="polite">
          <i className="rays" aria-hidden="true" />
          <span className="rarity">{RARITY_LABEL[item.rarity]}</span>
          <div className="reveal-art">
            {item.kind === 'theme' ? (
              <span className="reveal-theme">
                <ThemeCanvas themeId={item.id} width={164} height={112} />
              </span>
            ) : (
              <CritterCanvas tier={HAT_MODELS[item.id]} hatId={item.id} size={124} />
            )}
            {item.isNew ? (
              <span className="stamp stamp-new">NEW!</span>
            ) : (
              <span className="stamp stamp-refund">+{item.duplicateRefundStars}★ かんげん</span>
            )}
          </div>
          <b className="reveal-name">{item.nameJa}</b>
          <small>
            {item.kind === 'theme' ? getThemeSpec(item.id).descriptionJa : getHatSpec(item.id).descriptionJa}
          </small>
          <button
            type="button"
            className="pill-btn is-mint"
            onClick={() => {
              equip(props, item);
              setStage('idle');
            }}
          >
            いますぐきせかえ！
          </button>
        </div>
      ) : (
        <MiniCanvas
          width={GACHA_W}
          height={GACHA_H}
          fps={60}
          className="machine"
          draw={(ctx, _w, _h, t) => {
            const k = Math.min(1, (performance.now() - startedAt.current) / length.current);
            drawGachaMachine(ctx, stage === 'reveal' ? 'idle' : stage, k, t);
          }}
        />
      )}
      {rollButton}
      <p className="hint">
        {!rolling && missing > 0 ? `あと★${missing}！ ミッションやゲームでもらえるよ` : 'ダブっても★15もどってくるよ'}
      </p>
    </div>
  );
}

function ThemeTab(props: TabProps) {
  const { unlockedThemes, selectedTheme } = props.hud.profile;
  return (
    <div className="theme-grid">
      {THEME_CATALOG.map((theme) => {
        const open = unlockedThemes.includes(theme.id);
        const on = selectedTheme === theme.id;
        return (
          <button
            key={theme.id}
            type="button"
            className={`wear-card ${on ? 'is-on' : ''} ${open ? '' : 'is-locked'}`}
            aria-label={theme.nameJa}
            aria-pressed={on}
            aria-disabled={!open}
            onClick={() => equip(props, { kind: 'theme', id: theme.id })}
          >
            <span className="wear-art">
              <ThemeCanvas themeId={theme.id} width={150} height={92} />
            </span>
            <b>{theme.nameJa}</b>
            <WearState on={on} open={open} />
          </button>
        );
      })}
    </div>
  );
}

function HatTab(props: TabProps) {
  const { unlockedHats, selectedHat } = props.hud.profile;
  return (
    <div className="hat-grid">
      {HAT_CATALOG.map((hat) => {
        const open = unlockedHats.includes(hat.id);
        const on = selectedHat === hat.id;
        return (
          <button
            key={hat.id}
            type="button"
            className={`wear-card ${on ? 'is-on' : ''} ${open ? '' : 'is-locked'}`}
            aria-label={hat.nameJa}
            aria-pressed={on}
            aria-disabled={!open}
            onClick={() => equip(props, { kind: 'hat', id: hat.id })}
          >
            <span className="wear-art">
              <CritterCanvas tier={HAT_MODELS[hat.id]} hatId={hat.id} size={72} />
            </span>
            <b>{hat.nameJa}</b>
            <WearState on={on} open={open} />
          </button>
        );
      })}
    </div>
  );
}

function WearState({ on, open }: { on: boolean; open: boolean }) {
  if (on) return <small className="wear-state is-on">きせかえ中♡</small>;
  if (open) return <small className="wear-state">きせかえる</small>;
  return (
    <small className="wear-state is-locked">
      <Lock size={11} strokeWidth={3.4} aria-hidden="true" /> ガチャで出るよ
    </small>
  );
}
