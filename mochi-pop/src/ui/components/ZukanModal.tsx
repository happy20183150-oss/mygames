import type { CSSProperties } from 'react';
import { CRITTER_CATALOG, type TierId } from '../../shared';
import { DISCOVERY_TOTAL } from '../constants';
import type { HudState } from '../useGame';
import { CritterCanvas } from './canvas';
import { Modal } from './Modal';

/** Milk-white bodies need a tinted card to stand out from the page. */
const PALE = new Set<TierId>([3, 9]);

export function ZukanModal({ hud, onClose }: { hud: HudState; onClose: () => void }) {
  const { profile } = hud;
  const found = new Set(profile.discoveredTiers);
  const records: [string, string][] = [
    ['ベスト', profile.bestScore.toLocaleString()],
    ['最大連鎖', profile.bestCombo.toLocaleString()],
    ['累計合体', profile.lifetimeMerges.toLocaleString()],
    ['遊んだ回数', profile.lifetimeGames.toLocaleString()],
  ];
  return (
    <Modal title="もち図鑑" onClose={onClose} className="modal-zukan">
      <div className="zukan-progress">
        <b>
          {found.size} / {DISCOVERY_TOTAL} 発見
        </b>
        <i className="bar">
          <i style={{ '--fill': found.size / DISCOVERY_TOTAL } as CSSProperties} />
        </i>
      </div>
      <ol className="zukan-grid">
        {CRITTER_CATALOG.map((c) => {
          const known = found.has(c.tier);
          const legend = c.tier === 9;
          return (
            <li
              key={c.id}
              className={`zukan-card ${known ? '' : 'is-unknown'} ${legend ? 'is-legend' : ''}`}
              style={{ '--tint': known ? (PALE.has(c.tier) ? c.accentColor : c.bodyColor) : '#F1E8F6' } as CSSProperties}
            >
              <span className="zukan-no">{c.tier + 1}</span>
              <CritterCanvas tier={c.tier} size={legend ? 84 : 66} silhouette={!known} />
              <span className="zukan-text">
                <b>{known ? c.nameJa : '???'}</b>
                <small>{known ? c.subtitleJa : legend ? 'でんせつのもち…？' : 'まだひみつ'}</small>
              </span>
            </li>
          );
        })}
      </ol>
      <dl className="records">
        {records.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}
