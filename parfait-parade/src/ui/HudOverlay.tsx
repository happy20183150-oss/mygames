import { Pause, Volume2, VolumeX } from 'lucide-react';
import type { GameSnapshot } from '../shared';
import { CHARM_BY_ID, EVOLUTION_BY_ID, MAX_CHARM_SLOTS, MAX_ITEM_LEVEL, MAX_WEAPON_SLOTS, STAGE_BY_ID, WEAPON_BY_ID } from '../shared';
import { CoinAmount, Pips, formatTime } from './common';
import { Minimap } from './Minimap';
import { SpriteIcon } from './SpriteIcon';

interface HudProps {
  snap: Readonly<GameSnapshot>;
  onDash: () => void;
  onPause: () => void;
  onMute: () => void;
}

const pct = (v: number, max: number): number => (max > 0 ? Math.max(0, Math.min(1, v / max)) : 0);
const RING = 2 * Math.PI * 45;

function BossBars({ snap }: { snap: Readonly<GameSnapshot> }) {
  const boss = snap.boss;
  if (!boss) return null;
  const broken = boss.brokenSec > 0;
  return (
    <div className={`boss-hud${broken ? ' is-broken' : ''}`} data-testid="boss-hud">
      <SpriteIcon sprite={{ type: 'boss', id: boss.kind }} size={42} />
      <div className="boss-bars">
        <div className="boss-name">
          <b>{boss.name}</b>
          {broken
            ? <span className="boss-break">BREAK! ダメージ×2 <i>{boss.brokenSec.toFixed(1)}</i></span>
            : <span className="boss-guard-label">ガード</span>}
        </div>
        <div className="bar bar-boss" role="img" aria-label={`ボスHP ${Math.round(pct(boss.hp, boss.maxHp) * 100)}%`}>
          <i style={{ transform: `scaleX(${pct(boss.hp, boss.maxHp)})` }} />
        </div>
        <div className="bar bar-guard" role="img" aria-label="ガードゲージ">
          <i style={{ transform: `scaleX(${broken ? pct(boss.brokenSec, 5) : pct(boss.guard, boss.maxGuard)})` }} />
        </div>
      </div>
    </div>
  );
}

function Tray({ snap }: { snap: Readonly<GameSnapshot> }) {
  const { equippedWeapons: weapons, equippedCharms: charms } = snap.player;
  return (
    <div className="tray">
      <div className="tray-row">
        {Array.from({ length: MAX_WEAPON_SLOTS }, (_, i) => {
          const w = weapons[i];
          if (!w) return <span key={i} className="slot is-empty" />;
          const name = w.evolutionId ? EVOLUTION_BY_ID[w.evolutionId].name : WEAPON_BY_ID[w.id].name;
          return (
            <span key={w.id} className={`slot${w.evolved ? ' is-evolved' : ''}`} title={name}>
              <SpriteIcon sprite={{ type: 'weapon', id: w.id }} size={27} label={name} />
              <Pips value={w.level} max={MAX_ITEM_LEVEL} gold={w.evolved} />
            </span>
          );
        })}
      </div>
      <div className="tray-row tray-charms">
        {Array.from({ length: MAX_CHARM_SLOTS }, (_, i) => {
          const c = charms[i];
          if (!c) return <span key={i} className="slot slot-charm is-empty" />;
          return (
            <span key={c.id} className="slot slot-charm" title={CHARM_BY_ID[c.id].name}>
              <span className="emoji-icon" role="img" aria-label={CHARM_BY_ID[c.id].name}>{CHARM_BY_ID[c.id].icon}</span>
              <Pips value={c.level} max={MAX_ITEM_LEVEL} />
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function HudOverlay({ snap, onDash, onPause, onMute }: HudProps) {
  const p = snap.player;
  const hp = pct(p.hp, p.maxHp);
  const fever = snap.fever;
  const ready = p.dashCooldown <= 0;
  const cool = ready ? 1 : 1 - pct(p.dashCooldown, p.dashMaxCooldown);
  const muted = snap.save.soundMuted;
  const stage = STAGE_BY_ID[snap.stageId];

  return (
    <div className="hud" data-testid="hud">
      <div className="hud-top">
        <div className="hud-row">
          <div className={`hp${hp <= 0.3 ? ' is-low' : ''}`} role="img" aria-label={`HP ${Math.ceil(p.hp)} / ${p.maxHp}`}>
            <SpriteIcon sprite={{ type: 'pickup', id: 'heart' }} size={30} className="hp-heart" />
            <div className="bar bar-hp"><i style={{ transform: `scaleX(${hp})` }} /></div>
            <span className="hp-num">{Math.ceil(p.hp)}<small>/{p.maxHp}</small></span>
          </div>
          <div className="timer" data-testid="timer">
            <span className="stage-badge" data-testid="stage-badge" style={{ '--stage': stage.primaryColor } as React.CSSProperties}>{stage.shortName}</span>
            <span className="timer-now">
              <small>{snap.endlessMode ? 'おかわり' : `ACT ${snap.actId + 1}`}</small>
              <b>{formatTime(snap.elapsedSec)}</b>
            </span>
          </div>
          <div className="hud-btns">
            <button type="button" className="round-btn" onClick={onMute} aria-label={muted ? '音をオンにする' : '音をオフにする'} aria-pressed={muted}>
              {muted ? <VolumeX size={18} strokeWidth={2.8} /> : <Volume2 size={18} strokeWidth={2.8} />}
            </button>
            <button type="button" className="round-btn" onClick={onPause} aria-label="ポーズ" data-testid="pause-button">
              <Pause size={18} strokeWidth={3.2} fill="currentColor" />
            </button>
          </div>
        </div>

        <div className="xp" role="img" aria-label={`レベル ${p.level}`}>
          <span className="xp-lv">Lv.{p.level}</span>
          <div className="bar bar-xp"><i style={{ transform: `scaleX(${pct(p.xp, p.xpToNext)})` }} /></div>
        </div>

        <div className="hud-row hud-row-2">
          <div className={`fever${fever.active ? ' is-active' : ''}`} data-testid="fever-gauge">
            <span className="fever-label">{fever.active ? `FEVER ${Math.ceil(fever.remainingSec)}` : 'FEVER'}</span>
            <div className="bar bar-fever">
              <i style={{ transform: `scaleX(${fever.active ? pct(fever.remainingSec, fever.durationSec) : pct(fever.gauge, fever.maxGauge)})` }} />
            </div>
          </div>
          <div className="score">
            <span><small>SCORE</small><b data-testid="score">{Math.floor(snap.score).toLocaleString('ja-JP')}</b></span>
            <CoinAmount value={snap.runCoins} size={17} />
          </div>
        </div>
        <BossBars snap={snap} />
        <Minimap snap={snap} />
      </div>

      {snap.combo >= 3 && (
        <div className={`combo${snap.combo >= 50 ? ' is-hot' : ''}`} data-testid="combo">
          <b key={snap.combo}>{snap.combo}</b>
          <span>COMBO</span>
          <div className="bar bar-combo"><i style={{ transform: `scaleX(${pct(snap.comboTimer, snap.comboWindowSec)})` }} /></div>
        </div>
      )}

      <Tray snap={snap} />

      <button
        type="button" data-testid="dash-button" aria-label="ダッシュ"
        className={`dash${ready ? ' is-ready' : ''}${p.parryHintNearby && ready ? ' is-parry' : ''}`}
        onPointerDown={(e) => { e.preventDefault(); onDash(); }}
        onClick={(e) => { if (e.detail === 0) onDash(); }}
      >
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="45" className="dash-track" />
          <circle cx="50" cy="50" r="45" className="dash-ring" strokeDasharray={RING} strokeDashoffset={RING * (1 - cool)} />
        </svg>
        <span className="dash-face">
          {p.parryHintNearby && ready ? <b className="dash-parry">PARRY!</b> : <><em>✨</em><b>ダッシュ</b></>}
        </span>
      </button>
    </div>
  );
}
