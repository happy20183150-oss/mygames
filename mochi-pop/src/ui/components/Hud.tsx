import { useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { Check, ChevronDown, Crown, Music, Pause, Volume2, VolumeX } from 'lucide-react';
import type { ActiveMission } from '../../shared';
import type { HudState } from '../useGame';
import { CountUp, DropCanvas, RainbowStarCanvas } from './canvas';

/** Mouse/touch users must not leave focus on a button, or Space would press it again. */
function releaseFocus(e: MouseEvent<HTMLButtonElement>): void {
  if (e.detail > 0) e.currentTarget.blur();
}

export function StarGlyph() {
  return (
    <span className="star-glyph" aria-hidden="true">
      ★
    </span>
  );
}

interface TopBarProps {
  hud: HudState;
  onToggleMute: () => void;
  onToggleBgm: () => void;
  onPause: () => void;
}

export function TopBar({ hud, onToggleMute, onToggleBgm, onPause }: TopBarProps) {
  const { profile, stats } = hud;
  return (
    <header className="topbar">
      <div className="score-card">
        <div className="score-main" aria-label={`スコア ${stats.score}`}>
          <span className="tiny-label">スコア</span>
          <CountUp value={stats.score} className="score-num" />
        </div>
        <div className="score-sub">
          <span aria-label={`ベスト ${profile.bestScore}`}>
            <span className="best-word">ベスト</span>
            <Crown className="best-icon" size={13} strokeWidth={3} aria-hidden="true" />{' '}
            <b>{Math.max(profile.bestScore, stats.score).toLocaleString()}</b>
          </span>
          <span className="stars-inline" aria-label={`星キャンディ ${profile.starCandies}`}>
            <StarGlyph />
            <CountUp value={profile.starCandies} />
          </span>
        </div>
      </div>
      <div className="next-bubble" role="img" aria-label="つぎのもち">
        <span className="next-label">NEXT</span>
        <DropCanvas drop={hud.nextDrop} size={46} hatId={profile.selectedHat} />
      </div>
      <div className="top-actions">
        <button
          type="button"
          className="round-btn"
          aria-label="サウンド"
          aria-pressed={!profile.muted}
          onClick={(e) => {
            releaseFocus(e);
            onToggleMute();
          }}
        >
          {profile.muted ? <VolumeX size={19} strokeWidth={2.8} /> : <Volume2 size={19} strokeWidth={2.8} />}
        </button>
        <button
          type="button"
          className={`round-btn ${profile.bgmEnabled ? '' : 'is-off'}`}
          aria-label="BGM"
          aria-pressed={profile.bgmEnabled}
          onClick={(e) => {
            releaseFocus(e);
            onToggleBgm();
          }}
        >
          <Music size={18} strokeWidth={2.8} />
        </button>
        <button type="button" className="round-btn is-accent" aria-label="ポーズ" onClick={onPause}>
          <Pause size={19} strokeWidth={3} fill="currentColor" />
        </button>
      </div>
    </header>
  );
}

const missionDone = (m: ActiveMission): number => Math.min(1, m.progress / m.target);

export function StatusStrip({ hud }: { hud: HudState }) {
  const [open, setOpen] = useState(false);
  const active = hud.missions.find((m) => !m.completed) ?? hud.missions[0];
  const fill = hud.feverActive ? hud.feverRemaining * 10 : hud.feverGauge;
  return (
    <div className="strip">
      <div
        className={`fever ${hud.feverActive ? 'is-active' : ''} ${hud.feverGauge >= 75 ? 'is-close' : ''}`}
        role="meter"
        aria-label="FEVERゲージ"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.round(fill))}
      >
        <i style={{ '--fill': Math.min(100, fill) / 100 } as CSSProperties} />
        <span>
          {hud.feverActive ? (
            <>
              FEVER x2.0 <b>{hud.feverRemaining.toFixed(1)}</b>
            </>
          ) : (
            'FEVER'
          )}
        </span>
      </div>
      {active && (
        <button
          type="button"
          className="ticker"
          aria-label="ミッション"
          aria-expanded={open}
          onClick={(e) => {
            releaseFocus(e);
            setOpen(!open);
          }}
        >
          <span className="ticker-title">{active.completed ? 'ミッション達成中！' : active.titleJa}</span>
          <span className="ticker-count">
            {Math.min(active.progress, active.target).toLocaleString()}/{active.target.toLocaleString()}
          </span>
          <ChevronDown size={15} strokeWidth={3.4} className={open ? 'flip' : ''} aria-hidden="true" />
        </button>
      )}
      {open && (
        <div className="mission-pop" role="region" aria-label="ミッション一覧">
          {hud.missions.map((m) => (
            <div key={m.id} className={`mission ${m.completed ? 'is-done' : ''}`}>
              <span className="mission-title">{m.titleJa}</span>
              <span className="mission-reward">
                {m.completed ? <Check size={16} strokeWidth={4} aria-label="たっせい" /> : <>+{m.rewardStars}★</>}
              </span>
              <i className="bar">
                <i style={{ '--fill': missionDone(m) } as CSSProperties} />
              </i>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ShakeIcon() {
  return (
    <svg viewBox="0 0 44 44" width="40" height="40" aria-hidden="true">
      <g fill="none" stroke="#5FA9E6" strokeWidth="3" strokeLinecap="round">
        <path d="M6 17q-3 6 0 12M38 17q3 6 0 12" />
      </g>
      <g transform="rotate(-9 22 23)" stroke="#6B5387" strokeWidth="2" strokeLinejoin="round">
        <path d="M12 14h20v18q0 7-7 7h-6q-7 0-7-7z" fill="#E4F5FF" />
        <path d="M12.8 26q4.500-3 9 0t9.400 0v6q0 6-6.200 6h-6q-6.200 0-6.200-6z" fill="#FFB5D0" stroke="none" />
        <rect x="10" y="8" width="24" height="7" rx="3.500" fill="#A8DCFF" />
      </g>
      <g fill="#5A3342">
        <circle cx="18.500" cy="29" r="1.700" />
        <circle cx="26" cy="27.800" r="1.700" />
      </g>
      <path d="M20.700 31q1.800 1.700 3.200-.5" fill="none" stroke="#5A3342" strokeWidth="1.600" strokeLinecap="round" />
    </svg>
  );
}

function PopIcon() {
  return (
    <svg viewBox="0 0 44 44" width="40" height="40" aria-hidden="true">
      <path d="M9 37 24 22" stroke="#8A4A6A" strokeWidth="7.500" strokeLinecap="round" />
      <path d="M9 37 24 22" stroke="#FFF" strokeWidth="4" strokeLinecap="round" />
      <path d="M9 37 24 22" stroke="#FF9EC4" strokeWidth="4" strokeDasharray="4 5" />
      <path
        d="m27 6 3.600 7.200 8 1.200-5.800 5.700 1.400 8L27 24.400l-7.200 3.700 1.400-8-5.800-5.700 8-1.200z"
        fill="#FFD95C"
        stroke="#8A4A6A"
        strokeWidth="2.200"
        strokeLinejoin="round"
      />
      <path d="M10 8q.6 4.400 5 5-4.400.6-5 5-.6-4.400-5-5 4.400-.6 5-5zM37 28q.5 3.500 4 4-3.500.5-4 4-.5-3.500-4-4 3.500-.5 4-4z" fill="#FFA6CB" />
      <circle cx="23.800" cy="17" r="1.500" fill="#5A3342" />
      <circle cx="30.200" cy="17" r="1.500" fill="#5A3342" />
    </svg>
  );
}

interface SkillButtonProps {
  id: string;
  label: string;
  hint: string;
  count: number;
  active?: boolean;
  icon: ReactNode;
  onUse: () => void;
}

function SkillButton({ id, label, hint, count, active = false, icon, onUse }: SkillButtonProps) {
  const empty = count <= 0 && !active;
  return (
    <button
      type="button"
      className={`skill skill-${id} ${active ? 'is-active' : ''} ${empty ? 'is-empty' : ''}`}
      aria-label={label}
      aria-describedby={`skill-hint-${id}`}
      aria-disabled={empty}
      aria-pressed={active}
      onClick={(e) => {
        releaseFocus(e);
        onUse();
      }}
    >
      <span className="skill-icon">{icon}</span>
      <span className="skill-text">
        <span className="skill-name">{label}</span>
        <span className="skill-hint" id={`skill-hint-${id}`}>
          {hint}
        </span>
      </span>
      <span className="skill-count" aria-hidden="true">
        {count}
      </span>
    </button>
  );
}

interface SkillBarProps {
  hud: HudState;
  onRainbow: () => void;
  onShake: () => void;
  onPop: () => void;
}

export function SkillBar({ hud, onRainbow, onShake, onPop }: SkillBarProps) {
  const { skills, stats, armed } = hud;
  return (
    <nav className="skills" aria-label="お助けスキル">
      <SkillButton
        id="rainbow"
        label="虹スター"
        count={skills.rainbowStarCharges}
        active={armed}
        hint={
          armed
            ? 'セットちゅう！'
            : skills.rainbowStarCharges > 0
              ? 'なんでも進化'
              : `あと${Math.max(0, skills.rainbowStarNextScore - stats.score).toLocaleString()}点`
        }
        icon={<RainbowStarCanvas size={44} />}
        onUse={onRainbow}
      />
      <SkillButton
        id="shake"
        label="ぷるシェイク"
        count={skills.shakeCharges}
        hint={skills.shakeCharges > 0 ? 'びんをゆらす' : `あと${skills.shakeCooldownDrops}回`}
        icon={<ShakeIcon />}
        onUse={onShake}
      />
      <SkillButton
        id="pop"
        label="きらポップ"
        count={skills.sparklePopCharges}
        active={skills.sparklePopTargeting}
        hint={
          skills.sparklePopTargeting
            ? 'えらんでね'
            : skills.sparklePopCharges > 0
              ? 'けすと+5★'
              : 'おしまい'
        }
        icon={<PopIcon />}
        onUse={onPop}
      />
    </nav>
  );
}
