import { BookOpen, Lightbulb, Zap } from 'lucide-react';
import type { SportEngineApi } from '../shared/api';
import { CHARACTER_IDS, CHARACTERS, getCharacterList } from '../shared/characters';
import { SHOWCASE_SCENARIOS } from '../shared/presets';
import { LabHeader, Meter, Portrait, sides, teamKey } from './common';
import { getCharArt } from './careerCommon';
import { Profile } from './TeamLabView';

const stats = [
  ['moveSpeed', '移動'],
  ['attackPower', '攻撃'],
  ['durability', '耐久'],
  ['attackRange', '射程'],
  ['ballControl', '制御'],
  ['evasion', '回避'],
] as const;
export function EncyclopediaView({ engine }: { engine: SportEngineApi }) {
  const example = SHOWCASE_SCENARIOS.find((v) => v.id === 'specialist_vs_stars')!.config;
  return (
    <>
      <LabHeader title="競技・キャラ図鑑" subtitle="COMPETITION GUIDE" />
      <section className="panel explainer">
        <h2>
          <BookOpen />
          競技ルール
        </h2>
        <p>
          標準は4対4（1チーム2〜4人に変更可能）。試合は180秒、5点先取です。同点で時間を迎えると、先に得点したチームが勝つ延長戦へ進みます。K.O.
          は得点に含まれず、復帰までの間に数的優位が生まれます。
        </p>
        <p>
          選手は自律操作です。戦術オーバーレイで各選手の狙いと移動先、攻撃範囲を確認できます。足元の黄色いリングはボール保持者、選手名の横の★はエースを示します。
        </p>
        <h3>フライパスと浮き球の競り合い</h3>
        <p>
          フライパスは放物線を描き、相手や壁を飛び越えます。点線の円が着地点です。内側のリングが中心まで縮むと、円内に1人ならその選手が確保し、2人以上なら<strong>現在HPが最も多い選手</strong>が競り勝ちます。誰もいなければボールは地面で弾みます。
        </p>
        <p>
          HP比較の★と足元の金色の光は、今いちばん有利な選手の目印です。着地直前に相手のHPを削ったり、円外に吹き飛ばしたりすれば、形勢を逆転できます。
        </p>
        <p>
          味方がゴール前に上げたフライパス（クロス）を、ノーバウンドで直接シュートするのが<strong>ダイレクトボレー</strong>です。両者のキャラの高いボール制御に加え、上げ手のパス精度と打ち手のエイム精度が揃うと狙えます。着地円内で相手と競り合うと難度が上がります。
        </p>
      </section>
      <div className="characters">
        {getCharacterList().map((c) => (
          <section className="panel character" key={c.id}>
            <div
              className="char-hero"
              style={{ background: 'linear-gradient(115deg,' + c.primaryColor + '38, transparent)' }}
            >
              <img src={getCharArt(c.id)} alt={c.name} loading="lazy" /><Portrait id={c.id} animated size={84} />
              <div>
                <small style={{ color: c.primaryColor }}>{c.enName}</small>
                <h2>{c.name}</h2>
                <span>{c.archetype}</span>
              </div>
            </div>
            <p>{c.summary}</p>
            {stats.map(([key, label]) => (
              <div className="stat" key={key}>
                <span>{label}</span>
                <Meter value={c[key] / 100} color={c.primaryColor} />
                <b>{c[key]}</b>
              </div>
            ))}
            <div className="frames">
              <span>
                発生 {Math.round(c.attackWindupSec * 60)}F　 持続 {Math.round(c.attackActiveSec * 60)}F　 硬直{' '}
                {Math.round(c.attackRecoverySec * 60)}F
              </span>
              <span>
                攻撃角 {c.attackArcDeg}°　 再攻撃 {c.attackCooldownSec}秒　 強靭 {c.poise}
              </span>
            </div>
            <h3>
              <Zap />
              {c.skill.name}
              <small>CD {c.skill.cooldownSec}s</small>
            </h3>
            <p>{c.skill.description}</p>
            <p className="hint">
              <Lightbulb size={16} />
              {c.skill.tacticalHint}
            </p>
          </section>
        ))}
      </div>
      <section className="panel matrix">
        <h2>
          キャラ相性表 <small>行が自分 ／ 列が相手</small>
        </h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>VS</th>
                {CHARACTER_IDS.map((id) => (
                  <th key={id}>{CHARACTERS[id].name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {getCharacterList().map((c) => (
                <tr key={c.id}>
                  <th>{c.name}</th>
                  {CHARACTER_IDS.map((id) => (
                    <td key={id} data-edge={c.matchups[id]}>
                      {['不利', '互角', '有利'][c.matchups[id] + 1]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel explainer">
        <h2>選手能力 × キャラ熟練度</h2>
        <p>
          基礎 OVR
          は選手の6能力の平均です。キャラ別の熟練度が高いほど持ち味を発揮し、操作やスキルの効率が上がります。判断周期の数値が小さいほど、短い間隔で状況を読み直せます。実効
          OVR にはパッチの効果も反映されます。
        </p>
        <h3>4対4の編成例 ・ 両チームのストライカーを比較</h3>
        <div className="dual">
          {sides.map((side) => {
            const slot = example[teamKey(side)].lineup[0];
            return (
              <div key={side} className={side}>
                <h3>
                  <Portrait id={slot.characterId} side={side} size={44} />
                  {slot.player.handle} × {CHARACTERS[slot.characterId].name}
                </h3>
                <Profile
                  p={engine.evaluatePlayerForCharacter(slot.player, slot.characterId, example.patch)}
                />
              </div>
            );
          })}
        </div>
      </section>
      <section className="panel explainer">
        <h2>工程6 ・ チーム経営システムへの拡張</h2>
        <p>
          スカウト、育成、契約、移籍のシミュレーションは今後の工程です。以下のデータ項目を準備しています。
        </p>
        <h3>ProPlayer</h3>
        <p>
          識別情報（id, name, handle, tag）、能力（reaction, mechanics, decision, tactics, teamwork,
          mental）、キャラ別熟練度（mastery）、年齢・成長（age, potential, growthCurve）、契約・移籍（salary,
          marketValue, contractYears）、個性・経歴（trait, bio）
        </p>
        <h3>BalancePatch</h3>
        <p>
          更新情報（id, name,
          notes）、キャラ別の調整（overrides）に移動速度、攻撃力、耐久力、ボール制御、回避性能、スキル再使用時間の倍率を保持します。
        </p>
      </section>
    </>
  );
}
