import { getCritterSpec } from '../../shared';
import type { Toast } from '../useGame';
import { CritterCanvas } from './canvas';

/** At most two ribbons at a time; the rest wait their turn. */
export function Toasts({ toasts, onDone }: { toasts: Toast[]; onDone: (id: number) => void }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.slice(0, 2).map((t) => (
        <div
          key={t.id}
          className={`toast toast-${t.kind}`}
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget) onDone(t.id);
          }}
        >
          {t.kind === 'discovery' ? (
            <>
              <CritterCanvas tier={t.tier} size={34} />
              <span>
                <b>NEW!</b> {getCritterSpec(t.tier).nameJa} 誕生！
              </span>
            </>
          ) : (
            <span>
              ミッション達成！ <b>+{t.rewardStars}★</b>
              <small>{t.titleJa}</small>
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
