import { useState } from 'react';
import { FlaskConical, Play, RotateCcw, Settings2, SlidersHorizontal } from 'lucide-react';
import type { BatchSimulationReport, CharacterId, MatchConfig, MatchRules } from '../shared/types';
import { BALANCE_PATCH_PRESETS, CHARACTER_IDS, CHARACTERS } from '../shared/characters';
import { cloneMatchConfig, PRESET_PLAYERS, RULE_PRESETS } from '../shared/presets';
import { fixed, LabHeader, type LabProps, Portrait, sides, Slider, teamKey, WatchButton } from './common';

export type BatchResult = { report: BatchSimulationReport; config: MatchConfig };

function resize(config: MatchConfig, rules: MatchRules) {
  const n = rules.teamSize;
  config.rules = { ...rules, goalWidth: Math.min(rules.goalWidth, rules.fieldHeight - 100) };
  const used = new Set([...config.teamA.lineup, ...config.teamB.lineup].map((slot) => slot.player.id));
  for (const side of sides) {
    const t = config[teamKey(side)];
    t.lineup = t.lineup.slice(0, n);
    while (t.lineup.length < n) {
      const player = PRESET_PLAYERS.find((p) => !used.has(p.id)) ?? t.lineup[0].player;
      used.add(player.id);
      const characterId = CHARACTER_IDS.reduce((best, id) =>
        player.mastery[id] > player.mastery[best] ? id : best,
      );
      t.lineup.push({ player: structuredClone(player), characterId, role: 'auto' });
    }
    if (t.tactics.aceSlotIndex !== null)
      t.tactics.aceSlotIndex = Math.max(0, Math.min(n - 1, t.tactics.aceSlotIndex));
  }
}
const ruleInputs = [
  ['matchDurationSec', '試合時間', 30, 600, 5, '秒'],
  ['scoreLimit', '先取点（0で無制限）', 0, 20, 1, ''],
  ['fieldWidth', 'コート幅', 800, 1800, 10, ''],
  ['fieldHeight', 'コート高さ', 480, 1080, 10, ''],
  ['goalWidth', 'ゴール幅', 100, 450, 5, ''],
  ['respawnSec', '復帰時間', 1, 12, 0.1, '秒'],
  ['hpScale', '耐久力', 0.5, 2, 0.01, '×'],
  ['knockbackScale', '吹き飛ばし', 0.25, 2, 0.01, '×'],
  ['ballSpeedScale', 'ボール速度', 0.5, 2, 0.01, '×'],
  ['skillCooldownScale', 'スキル再使用時間', 0.25, 2, 0.01, '×'],
  ['staminaRegenScale', 'スタミナ回復', 0.25, 2, 0.01, '×'],
] as const;
const patchInputs = [
  ['moveSpeedMult', '移動速度'],
  ['attackPowerMult', '攻撃力'],
  ['durabilityMult', '耐久力'],
  ['ballControlMult', 'ボール制御'],
  ['evasionMult', '回避性能'],
  ['skillCooldownMult', 'スキル再使用時間'],
] as const;

function BatchReport({ batch, watch }: { batch: BatchResult; watch: LabProps['watch'] }) {
  const { report: r, config } = batch;
  const a = (r.winsA * 100) / r.matchCount,
    b = (r.winsB * 100) / r.matchCount;
  const [chosen, setChosen] = useState(0);
  const selected = r.matches[chosen] ?? r.matches[0];
  return (
    <div className="batch-report">
      <div className="spread">
        <h3>勝率 ・ {r.matchCount} 試合</h3>
        <small>
          SEED {config.seed} ／ {config.patch.name}
        </small>
      </div>
      <div className="spread split-data">
        <b className="A">
          {config.teamA.shortName}　{r.winsA}勝 ・ {fixed(a)}%
        </b>
        <span>引き分け {r.draws}</span>
        <b className="B">
          {fixed(b)}% ・ {r.winsB}勝　{config.teamB.shortName}
        </b>
      </div>
      <div className="split-bar">
        <i style={{ width: a + '%' }} />
        <i style={{ width: b + '%' }} />
      </div>
      <div className="kpis">
        {[
          ['平均ゴール', r.avgTotalGoals],
          ['平均 K.O.', r.avgKnockdowns],
          ['平均パス', r.avgPassesPerMatch],
          ['平均奪取', r.avgStealsPerMatch],
        ].map(([l, n]) => (
          <span key={l}>
            {l}
            <b>{fixed(Number(n))}</b>
          </span>
        ))}
      </div>
      <h3>選手別平均成績 ・ MVP ランキング</h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {[
                '順位',
                '選手',
                'キャラ',
                'MVP回数',
                'MVP点',
                'ゴール',
                'アシスト',
                '奪取',
                'K.O.',
                'セーブ',
                '基礎',
                '熟練度',
                '実効',
              ].map((l) => (
                <th key={l}>{l}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...r.playerAggregates]
              .sort((x, y) => y.mvpCount - x.mvpCount || y.avgMvpScore - x.avgMvpScore)
              .map((p, i) => (
                <tr key={p.key}>
                  <td>{i + 1}</td>
                  <td className={p.team}>{p.playerHandle}</td>
                  <td>{CHARACTERS[p.characterId].name}</td>
                  <td>{p.mvpCount}</td>
                  {[
                    p.avgMvpScore,
                    p.avgGoals,
                    p.avgAssists,
                    p.avgSteals,
                    p.avgKnockdowns,
                    p.avgSaves,
                    p.baseOvr,
                    p.mastery,
                    p.effectiveOvr,
                  ].map((v, k) => (
                    <td key={k}>{fixed(v)}</td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <h3>試合別シード</h3>
      <div className="seed-list">
        {r.matches.map((m, i) => (
          <button key={m.seed} aria-pressed={selected === m} onClick={() => setChosen(i)}>
            <span>#{m.seed}</span>
            <b className={m.winner}>
              {m.scoreA} – {m.scoreB}
            </b>
          </button>
        ))}
      </div>
      {selected && (
        <div className="spread seed-summary">
          <span>
            SEED {selected.seed}　／　MVP {selected.mvpHandle}　／　{selected.totalKnockdowns} K.O.
          </span>
          <button className="primary" onClick={() => watch({ ...config, seed: selected.seed })}>
            <Play size={16} />
            この試合を観戦
          </button>
        </div>
      )}
    </div>
  );
}

export function RulesLabView({
  engine,
  draft,
  edit,
  watch,
  batch,
  setBatch,
}: LabProps & { batch?: BatchResult; setBatch: (next: BatchResult) => void }) {
  const { rules, patch } = draft;
  const [id, select] = useState<CharacterId>('kaze');
  const [count, setCount] = useState(10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function update(change: Partial<MatchRules>) {
    edit((c) => resize(c, { ...c.rules, ...change }));
  }
  function applyPatch(patchId: string) {
    edit((c) => {
      c.patch = structuredClone(BALANCE_PATCH_PRESETS.find((p) => p.id === patchId)!);
    });
  }
  function run() {
    const config = cloneMatchConfig(draft);
    setBusy(true);
    setError('');
    window.setTimeout(() => {
      try {
        const report = engine.runBatchSimulation(cloneMatchConfig(config), count, config.seed);
        setBatch({ config, report });
      } catch (err) {
        setError('検証を完了できませんでした。 ' + String(err));
      } finally {
        setBusy(false);
      }
    }, 50);
  }
  return (
    <>
      <LabHeader
        title="ルール＆検証ラボ"
        subtitle="RULES & SIMULATION"
        action={<WatchButton onClick={() => watch(draft)} />}
      />
      <h2>ルールプリセット</h2>
      <div className="rule-presets">
        {RULE_PRESETS.map((p) => (
          <button
            className="scenario"
            key={p.id}
            aria-pressed={JSON.stringify(rules) === JSON.stringify(p.rules)}
            onClick={() => update(p.rules)}
          >
            <strong>{p.label}</strong>
            <p>{p.description}</p>
          </button>
        ))}
      </div>
      <div className="dual">
        <section className="panel">
          <h2>
            <Settings2 />
            試合ルール
          </h2>
          <div className="pair">
            <label>
              チーム人数
              <select
                value={rules.teamSize}
                onChange={(e) => update({ teamSize: Number(e.target.value) as MatchRules['teamSize'] })}
              >
                {[2, 3, 4].map((n) => (
                  <option key={n} value={n}>
                    {n} vs {n}
                  </option>
                ))}
              </select>
            </label>
            <label>
              延長方式
              <select
                value={rules.overtimeMode}
                onChange={(e) => update({ overtimeMode: e.target.value as MatchRules['overtimeMode'] })}
              >
                <option value="golden_goal">ゴールデンゴール</option>
                <option value="draw">引き分け終了</option>
              </select>
            </label>
          </div>
          <div className="attributes">
            {ruleInputs.map(([key, label, min, max, step, unit]) => (
              <Slider
                key={key}
                name={label}
                value={rules[key]}
                min={min}
                max={key === 'goalWidth' ? Math.min(max, rules.fieldHeight - 100) : max}
                step={step}
                unit={unit}
                onChange={(v) => update({ [key]: v })}
              />
            ))}
          </div>
        </section>
        <section className="panel">
          <h2>
            <SlidersHorizontal />
            メタバランス調整
          </h2>
          <div className="inline patch">
            <select aria-label="バランスパッチ" value={patch.id} onChange={(e) => applyPatch(e.target.value)}>
              {BALANCE_PATCH_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button onClick={() => applyPatch(patch.id)}>
              <RotateCcw size={15} />
              初期化
            </button>
          </div>
          <p>{patch.notes}</p>
          <div className="slots patch-slots">
            {CHARACTER_IDS.map((cid) => (
              <button key={cid} aria-pressed={id === cid} onClick={() => select(cid)}>
                <Portrait id={cid} size={40} />
                {CHARACTERS[cid].name}
              </button>
            ))}
          </div>
          <h3>{CHARACTERS[id].name} の性能倍率</h3>
          <div className="attributes">
            {patchInputs.map(([key, label]) => (
              <Slider
                name={label}
                key={key}
                value={patch.overrides[id]?.[key] ?? 1}
                min={0.5}
                max={1.5}
                step={0.01}
                unit="×"
                onChange={(v) =>
                  edit((c) => {
                    c.patch.overrides[id] = { ...c.patch.overrides[id], [key]: v };
                  })
                }
              />
            ))}
          </div>
        </section>
      </div>
      <section className="panel batch" aria-busy={busy}>
        <h2>
          <FlaskConical />
          連続検証シミュレーター
        </h2>
        <div className="batch-tools">
          <label>
            開始シード
            <input
              type="number"
              min={0}
              max={2147483647}
              value={draft.seed}
              onChange={(e) => {
                const v = Math.min(2147483647, Math.max(0, Math.floor(e.target.valueAsNumber || 0)));
                edit((c) => {
                  c.seed = v;
                });
              }}
            />
          </label>
          <div className="segments">
            {[10, 25, 50].map((n) => (
              <button key={n} aria-pressed={count === n} onClick={() => setCount(n)}>
                {n} 試合
              </button>
            ))}
          </div>
          <button className="primary" disabled={busy} onClick={run}>
            <Play size={15} />
            {busy ? '検証中…' : '連続検証を実行'}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {batch && (
          <BatchReport key={batch.config.seed + '-' + batch.report.matchCount} batch={batch} watch={watch} />
        )}
      </section>
    </>
  );
}
