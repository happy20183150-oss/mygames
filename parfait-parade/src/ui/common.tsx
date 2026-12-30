import { useEffect, useRef } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { X } from 'lucide-react';
import type { AchievementId, SaveData } from '../shared';
import { ACHIEVEMENTS, ACHIEVEMENT_BY_ID } from '../shared';
import type { UiSound } from '../audio/synth';
import { SpriteIcon } from './SpriteIcon';

export type PlaySound = (sound: UiSound) => void;

type Tone = 'pink' | 'mint' | 'lemon' | 'sky' | 'grape' | 'cream';

interface CandyButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: Tone;
  size?: 'sm' | 'md' | 'lg';
}

export function CandyButton({ tone = 'pink', size = 'md', className = '', type = 'button', ...rest }: CandyButtonProps) {
  return <button type={type} className={`candy candy-${tone} candy-${size} ${className}`} {...rest} />;
}

export function CoinAmount({ value, size = 20 }: { value: number; size?: number }) {
  return (
    <span className="coin-amount">
      <SpriteIcon sprite={{ type: 'pickup', id: 'coin' }} size={size} />
      <b>{value.toLocaleString('ja-JP')}</b>
      <span className="sr-only">こんぺいとうコイン</span>
    </span>
  );
}

export function Pips({ value, max, gold = false }: { value: number; max: number; gold?: boolean }) {
  return (
    <span className={`pips${gold ? ' pips-gold' : ''}`} role="img" aria-label={`レベル ${value} / ${max}`}>
      {Array.from({ length: max }, (_, i) => (
        <i key={i} className={i < value ? 'on' : ''} />
      ))}
    </span>
  );
}

interface SheetProps {
  title: string;
  emblem: ReactNode;
  coins?: number;
  onClose: () => void;
  children: ReactNode;
  testId?: string;
}

/** Bottom sheet with a frosted scallop header, shared by all title-screen menus. */
export function Sheet({ title, emblem, coins, onClose, children, testId }: SheetProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="scrim scrim-sheet" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} data-testid={testId}>
        <header className="sheet-head">
          <span className="sheet-emblem">{emblem}</span>
          <h2>{title}</h2>
          {coins !== undefined && (
            <span className="pill"><CoinAmount value={coins} /></span>
          )}
          <button type="button" className="round-btn round-sm" onClick={onClose} aria-label="とじる">
            <X size={20} strokeWidth={3.4} />
          </button>
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function isClaimable(save: Readonly<SaveData>, id: AchievementId): boolean {
  return !save.claimedAchievements.includes(id) && (save.achievementProgress[id] ?? 0) >= ACHIEVEMENT_BY_ID[id].target;
}

export const claimableCount = (save: Readonly<SaveData>): number =>
  ACHIEVEMENTS.filter((a) => isClaimable(save, a.id)).length;

export function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
