import { useState } from 'react';
import type { SaveData } from '../shared';
import { BOSSES, CHARM_BY_ID, ENEMIES, EVOLUTIONS, EVOLUTION_REQUIRED_CHARM_LEVEL, EVOLUTION_REQUIRED_WEAPON_LEVEL, WEAPON_BY_ID } from '../shared';
import { Sheet } from './common';
import type { PlaySound } from './common';
import { SpriteIcon } from './SpriteIcon';

interface EncyclopediaProps {
  save: Readonly<SaveData>;
  play: PlaySound;
  onClose: () => void;
}

function Recipes({ save }: { save: Readonly<SaveData> }) {
  return (
    <>
      <p className="sheet-lead">ぶき Lv.{EVOLUTION_REQUIRED_WEAPON_LEVEL} と チャーム Lv.{EVOLUTION_REQUIRED_CHARM_LEVEL} をそろえると、レベルアップや宝箱でミラクル進化！</p>
      <ul className="cookbook">
        {EVOLUTIONS.map((e) => {
          const found = save.discoveredEvolutions.includes(e.id);
          const weapon = WEAPON_BY_ID[e.weaponId];
          const charm = CHARM_BY_ID[e.charmId];
          return (
            <li key={e.id} className={found ? 'is-found' : ''} style={{ '--tint': e.color } as React.CSSProperties}>
              <div className="formula">
                <figure><SpriteIcon sprite={{ type: 'weapon', id: e.weaponId }} size={44} /><figcaption>{weapon.name}</figcaption></figure>
                <b aria-hidden="true">＋</b>
                <figure><span className="emoji-icon">{charm.icon}</span><figcaption>{charm.name}</figcaption></figure>
                <b aria-hidden="true">＝</b>
                <figure className={found ? '' : 'is-secret'}>
                  <SpriteIcon sprite={{ type: 'weapon', id: e.weaponId, evolved: true }} size={54} animate={found} />
                </figure>
              </div>
              <h3>{e.name}{!found && <small>みはっけん</small>}</h3>
              <p>{e.description}</p>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Friends({ save }: { save: Readonly<SaveData> }) {
  const entries = [
    ...ENEMIES.map((e) => ({
      key: e.kind, name: e.name, text: e.description, found: save.discoveredEnemies.includes(e.kind), boss: false,
      hint: `ACT ${e.actUnlock + 1} で会えるよ`, icon: <SpriteIcon sprite={{ type: 'enemy', id: e.kind }} size={78} />,
    })),
    ...BOSSES.map((b) => ({
      key: b.kind, name: b.name, text: b.title, found: save.discoveredBosses.includes(b.kind), boss: true,
      hint: 'たおすと とうろくされるよ', icon: <SpriteIcon sprite={{ type: 'boss', id: b.kind }} size={104} />,
    })),
  ];
  const found = entries.filter((e) => e.found).length;
  return (
    <>
      <p className="sheet-lead">であったスイーツたち {found} / {entries.length}</p>
      <ul className="friends">
        {entries.map((e) => (
          <li key={e.key} className={`${e.found ? '' : 'is-secret'}${e.boss ? ' is-boss' : ''}`}>
            {e.icon}
            <h3>{e.found ? e.name : '？？？'}</h3>
            <p>{e.found ? e.text : e.hint}</p>
          </li>
        ))}
      </ul>
    </>
  );
}

export function EncyclopediaSheet({ save, play, onClose }: EncyclopediaProps) {
  const [tab, setTab] = useState<'recipes' | 'friends'>('recipes');
  const tabs = [['recipes', '進化レシピ'], ['friends', 'スイーツ図鑑']] as const;
  return (
    <Sheet title="ずかん" emblem={<SpriteIcon sprite={{ type: 'enemy', id: 'donut' }} size={38} />} onClose={onClose} testId="encyclopedia-sheet">
      <div className="tabs" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setTab(id); play('boop'); }}>{label}</button>
        ))}
      </div>
      <div role="tabpanel">{tab === 'recipes' ? <Recipes save={save} /> : <Friends save={save} />}</div>
    </Sheet>
  );
}
