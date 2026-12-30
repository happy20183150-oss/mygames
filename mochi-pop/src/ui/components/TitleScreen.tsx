import type { CSSProperties } from 'react';
import { BookHeart, Gift, Music, Volume2, VolumeX } from 'lucide-react';
import { DISCOVERY_TOTAL } from '../constants';
import type { HudState } from '../useGame';
import { StarGlyph } from './Hud';

const PUNI = ['#FF6FA3', '#FF9446', '#F2AE1C', '#3FC08F', '#4FA9F0'];

function LogoLine({ text, className, colors }: { text: string; className: string; colors: string[] }) {
  // The white sticker outline is its own layer so no letter's border can cover its neighbour.
  const chars = [...text];
  const layer = (kind: string) => (
    <span className={`logo-layer ${kind}`}>
      {chars.map((c, i) => (
        <span key={i} style={{ '--i': i, color: colors[i % colors.length] } as CSSProperties}>
          {c}
        </span>
      ))}
    </span>
  );
  return (
    <span className={`logo-line ${className}`} aria-hidden="true">
      {layer('logo-outline')}
      {layer('logo-fill')}
    </span>
  );
}

interface TitleHeroProps {
  hud: HudState;
  onToggleMute: () => void;
  onToggleBgm: () => void;
}

export function TitleHero({ hud, onToggleMute, onToggleBgm }: TitleHeroProps) {
  const { profile } = hud;
  return (
    <div className="title-hero">
      <div className="title-tools">
        <button type="button" className="round-btn" aria-label="サウンド" aria-pressed={!profile.muted} onClick={onToggleMute}>
          {profile.muted ? <VolumeX size={19} strokeWidth={2.8} /> : <Volume2 size={19} strokeWidth={2.8} />}
        </button>
        <button
          type="button"
          className={`round-btn ${profile.bgmEnabled ? '' : 'is-off'}`}
          aria-label="BGM"
          aria-pressed={profile.bgmEnabled}
          onClick={onToggleBgm}
        >
          <Music size={18} strokeWidth={2.8} />
        </button>
      </div>
      <div className="logo-card">
        <h1 aria-label="ぷにぷに！もちふわパラダイス">
          <LogoLine text="ぷにぷに！" className="logo-big" colors={PUNI} />
          <LogoLine text="もちふわパラダイス" className="logo-small" colors={['#EE4381']} />
        </h1>
        <i className="logo-deco deco-star" aria-hidden="true">
          ★
        </i>
        <i className="logo-deco deco-heart" aria-hidden="true">
          ♥
        </i>
        <i className="logo-deco deco-star2" aria-hidden="true">
          ★
        </i>
        <div className="title-badges">
          <span className="badge">
            ベスト <b>{profile.bestScore.toLocaleString()}</b>
          </span>
          <span className="badge">
            <StarGlyph /> <b>{profile.starCandies.toLocaleString()}</b>
          </span>
        </div>
      </div>
    </div>
  );
}

interface TitleActionsProps {
  hud: HudState;
  onPlay: () => void;
  onZukan: () => void;
  onGacha: () => void;
}

export function TitleActions({ hud, onPlay, onZukan, onGacha }: TitleActionsProps) {
  const { profile } = hud;
  return (
    <div className="title-actions">
      <button type="button" className="cta" onClick={onPlay}>
        <span>あそぶ！</span>
      </button>
      <div className="title-secondary">
        <button type="button" className="pill-btn is-mint" aria-label="もち図鑑" onClick={onZukan}>
          <BookHeart size={21} strokeWidth={2.6} aria-hidden="true" />
          <span>
            もち図鑑
            <small>
              {profile.discoveredTiers.length}/{DISCOVERY_TOTAL}
            </small>
          </span>
        </button>
        <button type="button" className="pill-btn is-lilac" aria-label="ガチャ＆きせかえ" onClick={onGacha}>
          <Gift size={21} strokeWidth={2.6} aria-hidden="true" />
          <span>
            ガチャ＆
            <wbr />
            きせかえ
          </span>
        </button>
      </div>
    </div>
  );
}
