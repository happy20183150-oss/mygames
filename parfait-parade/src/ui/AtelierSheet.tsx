import { useState } from 'react';
import type { AtelierUpgradeId, GameEngineAPI, SaveData } from '../shared';
import { ATELIER_UPGRADES } from '../shared';
import { CandyButton, CoinAmount, Pips, Sheet } from './common';
import type { PlaySound } from './common';
import { SpriteIcon } from './SpriteIcon';

interface AtelierProps {
  engine: GameEngineAPI;
  save: Readonly<SaveData>;
  play: PlaySound;
  onClose: () => void;
}

export function AtelierSheet({ engine, save, play, onClose }: AtelierProps) {
  const [bump, setBump] = useState<{ id: AtelierUpgradeId; ok: boolean; n: number } | null>(null);
  const buy = (id: AtelierUpgradeId): void => {
    const ok = engine.buyAtelierUpgrade(id);
    play(ok ? 'buy' : 'deny');
    setBump((b) => ({ id, ok, n: (b?.n ?? 0) + 1 }));
  };
  return (
    <Sheet title="アトリエ" emblem={<SpriteIcon sprite={{ type: 'weapon', id: 'pudding_bomb' }} size={38} />} coins={save.coins} onClose={onClose} testId="atelier-sheet">
      <p className="sheet-lead">ずっと続くパワーアップ。次のパレードから効くよ！</p>
      <div className="upgrades">
        {ATELIER_UPGRADES.map((u) => {
          const level = save.atelierLevels[u.id] ?? 0;
          const maxed = level >= u.maxLevel;
          const cost = maxed ? 0 : u.costs[level];
          const can = !maxed && save.coins >= cost;
          const active = bump?.id === u.id ? (bump.ok ? ' did-buy' : ' did-deny') : '';
          return (
            <article key={`${u.id}-${bump?.id === u.id ? bump.n : 0}`} className={`upgrade${active}`} style={{ '--tint': u.color } as React.CSSProperties}>
              <span className="upgrade-icon" aria-hidden="true">{u.icon}</span>
              <h3>{u.name}</h3>
              <Pips value={level} max={u.maxLevel} gold={maxed} />
              <p>{u.description}</p>
              <p className="upgrade-bonus">
                {level > 0 ? u.bonusText(level) : 'まだ強化していないよ'}
                {!maxed && <span>つぎ {u.bonusText(level + 1)}</span>}
              </p>
              {maxed
                ? <span className="upgrade-max">MAX！</span>
                : (
                  <CandyButton size="sm" tone={can ? 'pink' : 'cream'} aria-disabled={!can} onClick={() => buy(u.id)} data-testid={`buy-${u.id}`}>
                    <CoinAmount value={cost} size={18} />{can ? '強化' : 'コイン不足'}
                  </CandyButton>
                )}
            </article>
          );
        })}
      </div>
    </Sheet>
  );
}
