import { Check } from 'lucide-react';
import type { GameEngineAPI, SaveData } from '../shared';
import { ACHIEVEMENTS } from '../shared';
import { CandyButton, CoinAmount, Sheet, isClaimable } from './common';
import type { PlaySound } from './common';
import { SpriteIcon } from './SpriteIcon';

interface MissionsProps {
  engine: GameEngineAPI;
  save: Readonly<SaveData>;
  play: PlaySound;
  onClose: () => void;
}

export function MissionsSheet({ engine, save, play, onClose }: MissionsProps) {
  const rank = (id: (typeof ACHIEVEMENTS)[number]['id']): number =>
    isClaimable(save, id) ? 0 : save.claimedAchievements.includes(id) ? 2 : 1;
  const list = [...ACHIEVEMENTS].sort((a, b) => rank(a.id) - rank(b.id));
  return (
    <Sheet title="ミッション" emblem={<SpriteIcon sprite={{ type: 'pickup', id: 'chest' }} size={38} />} coins={save.coins} onClose={onClose} testId="missions-sheet">
      <ul className="missions">
        {list.map((a) => {
          const progress = Math.min(a.target, save.achievementProgress[a.id] ?? 0);
          const claimed = save.claimedAchievements.includes(a.id);
          const ready = isClaimable(save, a.id);
          return (
            <li key={a.id} className={claimed ? 'is-claimed' : ready ? 'is-ready' : ''}>
              <span className="mission-icon" aria-hidden="true">{a.icon}</span>
              <div className="mission-text">
                <h3>{a.title}</h3>
                <p>{a.description}</p>
                <div className="mission-progress">
                  <div className="bar bar-mission"><i style={{ transform: `scaleX(${progress / a.target})` }} /></div>
                  <span>{progress}/{a.target}</span>
                </div>
              </div>
              {claimed
                ? <span className="mission-done"><Check size={20} strokeWidth={4} /><span className="sr-only">受け取り済み</span></span>
                : ready
                  ? <CandyButton size="sm" tone="lemon" data-testid={`claim-${a.id}`} onClick={() => { if (engine.claimAchievement(a.id)) play('claim'); }}><CoinAmount value={a.rewardCoins} size={18} />もらう</CandyButton>
                  : <span className="mission-reward"><CoinAmount value={a.rewardCoins} size={18} /></span>}
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}
