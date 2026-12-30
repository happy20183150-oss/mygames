import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { DraftCard, DraftOffer } from '../shared';
import { CandyButton } from './common';
import { ItemIcon } from './SpriteIcon';

interface LevelUpModalProps {
  offer: DraftOffer;
  onPick: (index: number) => void;
  onReroll: () => void;
}

function Badge({ card }: { card: DraftCard }) {
  if (card.kind === 'evolution') return <span className="tag tag-evo">💖ミラクル進化！</span>;
  if (card.kind === 'treat') return <span className="tag tag-treat">ごほうび</span>;
  return (
    <>
      {card.isNew
        ? <span className="tag tag-new">NEW!</span>
        : <span className="tag tag-lv">Lv.{card.currentLevel} → {card.nextLevel}</span>}
      {card.rarity === 'ssr' && <span className="tag tag-ssr">★SSR</span>}
    </>
  );
}

export function LevelUpModal({ offer, onPick, onReroll }: LevelUpModalProps) {
  // The draft interrupts a thumb mid-drag, so taps only count once the cards have landed.
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setArmed(true), 420);
    return () => window.clearTimeout(id);
  }, []);
  const deal = offer.cards.map((c) => c.id).join('|');

  return (
    <div className="scrim" data-testid="levelup-modal">
      <div className="draft" role="dialog" aria-modal="true" aria-label="レベルアップ">
        <header className="burst-head">
          <p className="burst-kicker">Lv.{offer.levelReached}</p>
          <h2 className="burst-title">レベルアップ！</h2>
          <p className="burst-sub">すきなレシピをひとつ えらんでね</p>
        </header>
        <div className="draft-cards" key={deal}>
          {offer.cards.map((card, i) => {
            const evo = card.kind === 'evolution';
            return (
              <button
                key={card.id} type="button" disabled={!armed} data-testid={`draft-card-${i}`}
                className={`recipe recipe-${evo ? 'evolution' : card.rarity}`}
                style={{ '--tint': card.color, animationDelay: `${i * 85}ms` } as React.CSSProperties}
                onClick={() => onPick(i)}
              >
                <span className="recipe-icon"><ItemIcon item={card} size={62} animate={evo} /></span>
                <span className="recipe-text">
                  <span className="recipe-tags"><Badge card={card} /></span>
                  <strong>{card.title}</strong>
                  <span className="recipe-desc">{card.description}</span>
                  {card.synergyLabel && <span className="recipe-synergy">{card.synergyLabel}</span>}
                </span>
                <kbd className="recipe-key">{i + 1}</kbd>
              </button>
            );
          })}
        </div>
        {offer.rerollsLeft > 0 && (
          <CandyButton tone="sky" onClick={onReroll} disabled={!armed} data-testid="reroll-button">
            <RefreshCw size={17} strokeWidth={3.2} />べつのレシピにする（のこり{offer.rerollsLeft}回）
          </CandyButton>
        )}
      </div>
    </div>
  );
}
