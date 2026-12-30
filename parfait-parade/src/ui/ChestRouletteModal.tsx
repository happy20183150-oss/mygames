import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChestRouletteState, SlotSymbolId } from '../shared';
import { SLOT_SYMBOLS, SLOT_SYMBOL_BY_ID } from '../shared';
import { CandyButton, CoinAmount } from './common';
import type { PlaySound } from './common';
import { ItemIcon, SpriteIcon } from './SpriteIcon';

const REELS = 3;
const LOCK_MS = [850, 1400, 1950] as const;
/** Extra breath before the last reel when the first two agree. */
const REACH_HOLD_MS = 450;
const CELL = 84;

const lockAt = (i: number, reach: boolean): number => LOCK_MS[i] + (reach && i === REELS - 1 ? REACH_HOLD_MS : 0);

function Reel({ symbol, index, ms, locked, reaching }: { symbol: SlotSymbolId; index: number; ms: number; locked: boolean; reaching: boolean }) {
  const strip = useMemo(
    () => Array.from({ length: 10 + index * 5 }, (_, i) => SLOT_SYMBOLS[(i * 5 + index * 2) % SLOT_SYMBOLS.length].id),
    [index],
  );
  const [rolling, setRolling] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setRolling(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const def = SLOT_SYMBOL_BY_ID[symbol];
  // The drawn symbol sits at the end of the strip, so the reel genuinely stops on it.
  return (
    <div
      className={`reel${locked ? ' is-locked' : ''}${reaching ? ' is-reaching' : ''}`}
      style={{ '--tint': def.color } as React.CSSProperties}
      data-testid={`reel-${index}`} data-symbol={locked ? symbol : undefined}
      role="img" aria-label={locked ? def.name : 'まわっているよ'}
    >
      <div
        className="reel-strip"
        style={{
          transform: `translateY(${rolling || locked ? -strip.length * CELL : 0}px)`,
          // Dropping the transition is what actually cancels a spin that is still in flight.
          transition: locked ? 'none' : `transform ${ms}ms cubic-bezier(0.2, 0.6, 0.35, 1)`,
        }}
      >
        {[...strip, symbol].map((id, i) => (
          <span key={i} className="reel-cell"><SpriteIcon sprite={{ type: 'symbol', id }} size={74} /></span>
        ))}
      </div>
    </div>
  );
}

const SPARKS = Array.from({ length: 12 }, (_, i) => ({
  '--a': `${i * 30 + (i % 2) * 9}deg`, '--d': `${(i % 3) * 30 + 104}px`, animationDelay: `${(i % 4) * 0.12}s`,
}) as React.CSSProperties);

interface ChestProps {
  chest: ChestRouletteState;
  play: PlaySound;
  onConfirm: () => void;
}

export function ChestRouletteModal({ chest, play, onConfirm }: ChestProps) {
  const [locked, setLocked] = useState(0);
  const lockedRef = useRef(0);
  const armed = useRef(false);
  const playRef = useRef(play);
  playRef.current = play;
  const done = locked >= REELS;
  const reaching = chest.isReach && locked === REELS - 1;
  const win = done && chest.won;
  const miss = done && !chest.won;
  const jackpot = chest.slotCount === 5;

  const lock = useCallback((n: number) => {
    if (n <= lockedRef.current) return;
    lockedRef.current = n;
    setLocked(n);
    if (n >= REELS) playRef.current(!chest.won ? 'miss' : chest.slotCount === 5 ? 'jackpot5' : 'jackpot3');
    else playRef.current(chest.isReach && n === REELS - 1 ? 'reach' : 'lock');
  }, [chest.isReach, chest.slotCount, chest.won]);

  useEffect(() => {
    const timers = LOCK_MS.map((_, i) => window.setTimeout(() => lock(i + 1), lockAt(i, chest.isReach)));
    // Ticks decelerate with the reels.
    const end = lockAt(REELS - 1, chest.isReach) - 60;
    for (let t = 60, gap = 52; t < end; t += gap, gap *= 1.09) {
      timers.push(window.setTimeout(() => { if (lockedRef.current < REELS) playRef.current('tick'); }, t));
    }
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [chest.isReach, lock]);

  return (
    <div className="scrim" data-testid="chest-modal" onPointerDown={() => lock(REELS)}>
      <div className={`chest${win ? ' is-win' : ''}${miss ? ' is-miss' : ''}`} role="dialog" aria-modal="true" aria-label="スロット宝箱">
        {win && <div className="chest-rays" aria-hidden="true" />}
        <div className="chest-crest">
          <SpriteIcon sprite={{ type: 'pickup', id: 'chest', boss: win && jackpot }} size={104} />
          {win && SPARKS.map((style, i) => <i key={i} className="spark" style={style} aria-hidden="true">✦</i>)}
        </div>

        <div className="chest-headline" role="status">
          {win ? (
            <>
              <h2 className="chest-title is-rainbow" data-testid="chest-title">1/{chest.oddsDenominator} 大当たり！！</h2>
              <span className="chest-badge">{jackpot ? '5-SLOT RAINBOW JACKPOT!!' : '3-SLOT'}</span>
            </>
          ) : miss ? (
            <h2 className="chest-title" data-testid="chest-title">ハズレ…！</h2>
          ) : reaching ? (
            <h2 className="chest-title is-reach" data-testid="chest-reach">リーチ!!</h2>
          ) : (
            <h2 className="chest-title">スロット まわるよ♪</h2>
          )}
        </div>

        <div className={`machine${reaching ? ' is-reaching' : ''}`}>
          <span className="odds" data-testid="chest-odds">確率 1/{chest.oddsDenominator}</span>
          {Array.from({ length: 22 }, (_, i) => {
            const top = i < 11;
            // The odds plate covers the middle of the upper row.
            if (top && i > 2 && i < 8) return null;
            return (
              <i key={i} className="bulb" style={{ left: `${4 + (i % 11) * 8.9}%`, [top ? 'top' : 'bottom']: 5, animationDelay: `${(i % 4) * -0.16}s` } as React.CSSProperties} />
            );
          })}
          <div className="reels">
            {chest.reels.map((s, i) => (
              <Reel key={i} symbol={s} index={i} ms={lockAt(i, chest.isReach)} locked={locked > i} reaching={reaching && i === REELS - 1} />
            ))}
          </div>
        </div>

        {win ? (
          <>
            <ul className="loot" data-testid="chest-loot">
              {chest.rewards.map((r, i) => (
                <li key={r.id} className={r.kind === 'evolution' ? 'is-evo' : ''} style={{ animationDelay: `${0.12 + i * 0.09}s` }}>
                  <ItemIcon item={r} size={30} />
                  <span><b>{r.title}</b><small>{r.subtitle}</small></span>
                </li>
              ))}
            </ul>
            <div className="chest-bonus" data-testid="chest-bonus">ボーナス <CoinAmount value={chest.bonusCoins} size={28} /></div>
          </>
        ) : (
          <p className="chest-note">{miss ? 'そろわなかったよ… またね！' : '3つ そろったら 大当たり！'}</p>
        )}

        <CandyButton
          size="lg" tone={miss ? 'cream' : 'pink'} disabled={!done} data-testid="chest-confirm"
          // A tap that skips the spin must not also dismiss the result it reveals.
          onPointerDown={() => { armed.current = lockedRef.current >= REELS; }}
          onClick={(e) => { if (armed.current || e.detail === 0) onConfirm(); }}
        >
          {win ? 'ぜんぶ受け取る！' : miss ? 'つぎへ進む' : 'くるくる…'}
        </CandyButton>
      </div>
    </div>
  );
}
