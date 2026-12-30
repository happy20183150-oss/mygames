import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  CalendarDays,
  ChevronRight,
  Diamond,
  Swords,
  X,
  Anvil,
  Landmark,
  Shield,
  Sprout,
  Store,
  Users,
  Vault,
  ScrollText,
} from './pixelIcons';
import type { GameEngine } from '../shared/api';
import { STORAGE_KEY } from '../shared/api';
import { ENEMY_DEFS, ERA_DEFS } from '../shared/config';
import type { ActionResult, GameAction, GridPos } from '../shared/types';
import { Crest, Dialog, gold, Heading, Meter } from './common';
import { BuildPalette, ToolHandle } from './BuildPalette';
import { SideDrawer } from './SideDrawer';
import { DungeonCanvas } from './DungeonCanvas';
import { RoomStageCanvas, roomTitles } from './RoomStageCanvas';
import { actionFx, type RoomFxEvent } from './roomFx';
import { SystemMenu, SaveDialog } from './SystemMenu';
import { WorkshopPanel } from './WorkshopPanel';
import { VaultPanel } from './VaultPanel';
import { MarketPanel } from './MarketPanel';
import { SettlementModal } from './SettlementModal';
import { FarmPanel } from './FarmPanel';
import { ShopPanel } from './ShopPanel';
import { StaffPanel } from './StaffPanel';
import { StoryScreen } from './StoryScreen';
import { TitleScreen } from './TitleScreen';
import { SettlementTutorialTip, TutorialGuide, useTutorial } from './TutorialGuide';
import type { Tool } from './tools';

const rooms = [
  ['dungeon', Shield],
  ['vault', Vault],
  ['workshop', Anvil],
  ['market', Landmark],
  ['quarters', Users],
  ['farm', Sprout],
  ['shop', Store],
] as const;
type Room = (typeof rooms)[number][0];
const shortNames: Record<Room, string> = {
  dungeon: '防衛',
  vault: '金庫',
  workshop: '工房',
  market: '交易',
  quarters: '詰所',
  farm: '農園',
  shop: '店舗',
};
const phases = {
  planning: '準備中',
  battle: '侵攻戦',
  settlement: '日次決算',
  collapsed: '防衛崩壊',
  bankrupt: '破産',
};
export function App({ engine }: { engine: GameEngine }) {
  const state = engine.getState(),
    f = engine.getFinancialForecast();
  const { phase, day, era, cash, coreHp, coreMaxHp, battle, nextRaidForecast: raid } = state;
  const [screen, setScreen] = useState<'title' | 'story' | 'game' | 'replay'>('title');
  const [hasSession, setHasSession] = useState(false);
  const [room, setRoom] = useState<Room>('dungeon');
  const [dockOpen, setDockOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const tutorial = useTutorial(state, room === 'vault');
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [screen]);
  const [tool, choose] = useState<Tool>('inspect');
  const [direction, slide] = useState('east');
  const [fx, emit] = useState<RoomFxEvent | null>(null);
  const lastBalance = useRef(0);
  useEffect(() => {
    if (room === 'vault') lastBalance.current = cash;
  }, [room, cash]);
  const [selection, select] = useState<GridPos | null>(null);
  const [toast, notify] = useState<ActionResult | null>(null);
  const [modal, open] = useState<'json' | 'reset' | 'menu' | null>(null);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => notify(null), 4200);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  const resetView = () => {
    slide('west');
    emit(null);
    setRoom('dungeon');
    setDockOpen(false);
    setPaletteOpen(false);
    choose('inspect');
    select(null);
    open(null);
  };
  const send = (a: GameAction) => {
    const before = engine.getState();
    const result = engine.dispatch(a);
    if (result.ok && before.phase === 'planning') {
      const event = actionFx(a, before, engine.getState(), room);
      if (event) emit(event);
    }
    if (a.type !== 'SET_BATTLE_SPEED') notify({ ...result });
    if (result.ok && a.type === 'START_DAY') resetView();
    if (result.ok && (a.type === 'FINISH_SETTLEMENT' || a.type === 'EMERGENCY_REBUILD'))
      setPaletteOpen(false);
    return result;
  };
  const save = () => {
    try {
      localStorage.setItem(STORAGE_KEY, engine.exportSave());
      notify({ ok: true, message: 'この端末に保存しました。' });
    } catch {
      notify({ ok: false, message: '保存できません。メニューから JSON を書き出してください。' });
    }
  };
  const restore = (json: string) => {
    let result: ActionResult;
    try {
      result = engine.importSave(json);
    } catch {
      result = { ok: false, message: 'セーブデータが不正です。' };
    }
    if (result.ok) {
      resetView();
      tutorial.close();
      setScreen('game');
    }
    notify({ ...result });
    return result;
  };
  const load = () => {
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      if (data) restore(data);
      else notify({ ok: false, message: 'この端末にセーブデータがありません。' });
    } catch {
      notify({ ok: false, message: '端末から読み込めませんでした。' });
    }
  };
  const reset = () => {
    lastBalance.current = 0;
    engine.resetGame();
    tutorial.close();
    resetView();
    notify({ ok: true, message: '新しい砦で経営を始めました。' });
  };
  const start = (guided: boolean) => {
    lastBalance.current = 0;
    engine.resetGame(20260401);
    resetView();
    notify(null);
    if (guided) tutorial.start();
    else tutorial.close();
    setScreen('game');
  };
  const ui = { engine, state, send },
    editor = {
      ...ui,
      fx,
      paused: modal !== null,
      tool,
      choose,
      selection,
      select: (pos: GridPos) => {
        select(pos);
        if (tool === 'inspect') setPaletteOpen(true);
      },
    };
  const battleOn = phase === 'battle';
  const menu = () => {
    notify(null);
    open('menu');
  };
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (
        e.key !== 'Escape' ||
        e.repeat ||
        screen !== 'game' ||
        modal ||
        document.querySelector('dialog[open]')
      )
        return;
      if (dockOpen) {
        e.preventDefault();
        setDockOpen(false);
      } else if (tool === 'inspect' && !document.querySelector('.enlarged')) {
        e.preventDefault();
        menu();
      }
    };
    // Handle the dock before the map's shortcut for cancelling placement.
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [screen, modal, tool, dockOpen]);
  const go = (next: Room) => {
    setDockOpen(false);
    if (room === next) return;
    setPaletteOpen(false);
    const index = (id: Room) => rooms.findIndex(([key]) => key === id);
    notify(null);
    slide(index(next) > index(room) ? 'east' : 'west');
    emit(null);
    setRoom(next);
    choose('inspect');
  };
  const json = () => open('json');
  const message = toast && (
    <button
      key={toast.message}
      className={'toast ' + (toast.ok ? '' : 'error')}
      role="status"
      onClick={() => notify(null)}
    >
      {toast.message}
      <X />
    </button>
  );
  const saveDialog = modal === 'json' && (
    <SaveDialog engine={engine} restore={restore} close={() => open(null)} />
  );
  if (screen === 'title') {
    return (
      <>
        <TitleScreen
          load={load}
          beginStory={() => setScreen('story')}
          quickStart={() => start(false)}
          importJson={json}
          resume={hasSession ? () => setScreen('game') : undefined}
        />
        {message}
        {saveDialog}
      </>
    );
  }
  if (screen === 'story' || screen === 'replay') {
    const replay = screen === 'replay';
    return (
      <StoryScreen
        replay={replay}
        start={start}
        back={() => setScreen(replay ? 'game' : 'title')}
      />
    );
  }
  const guide = tutorial.current;
  const alerts: Partial<Record<Room, ReactNode>> = {
    vault: (cash < 0 || f.liquidityWarning) && (
      <i className="seal" aria-label="帳場確認" title="帳場確認" />
    ),
    workshop: state.workshopJobs.length > 0 && (
      <i className="seal amber" aria-label="作業中" title="作業中" />
    ),
    farm: state.farm.plots.some((p) => p.readyToHarvest) && (
      <i className="seal green" aria-label="収穫可" title="収穫可" />
    ),
  };
  return (
    <div className="game">
      <header className="mast">
        <div className="clock">
          <button data-testid="system-menu-btn" aria-haspopup="dialog" onClick={menu}>
            ≡ メニュー
          </button>
          <Crest />
          <b data-testid="hud-day">
            第 <em>{day}</em> 日
          </b>
          <span className="era">{ERA_DEFS[era].name}</span>
          <span className={'phase ' + phase}>{phases[phase]}</span>
        </div>
        <div className="watch">
          <h1>{roomTitles[room]}</h1>
          <div className="core-status">
            <Diamond />
            蒼脈核{' '}
            <b data-testid="hud-core-hp">
              {Math.ceil(coreHp)}/{coreMaxHp}
            </b>
            <Meter value={coreHp} max={coreMaxHp} color="var(--sky)" />
          </div>
        </div>
        <div className="commands">
          {phase === 'planning' && (
            <button
              className="primary"
              data-testid="start-day-btn"
              onClick={() => send({ type: 'START_DAY' })}
            >
              {raid.isRaidDay ? <Swords /> : <CalendarDays />}
              {raid.isRaidDay ? '侵攻を迎える' : '1日を進める'}
              <ChevronRight />
            </button>
          )}
          {battleOn && (
            <>
              {([0, 1, 2, 4] as const).map((speed) => (
                <button
                  key={speed}
                  aria-pressed={battle?.speed === speed}
                  onClick={() => send({ type: 'SET_BATTLE_SPEED', speed })}
                >
                  {speed ? speed + 'x' : '一時停止'}
                </button>
              ))}
              <button
                className="primary"
                data-testid="skip-battle-btn"
                onClick={() => {
                  notify(null);
                  engine.skipToSettlement();
                }}
              >
                スキップして決算へ
              </button>
            </>
          )}
        </div>
      </header>
      {guide && (phase === 'planning' || battleOn) && <TutorialGuide guide={guide} />}
      <main>
        <div key={room} className={'room-stage ' + direction + ' ' + room}>
          {room === 'dungeon' && (
            <div className={'layout ' + (battleOn ? 'fighting' : '')}>
              <div className="map-column">
                {phase === 'planning' && (
                  <div className="dispatch">
                    <ScrollText />
                    <b>偵察報</b>
                    {raid.isRaidDay ? (
                      <>
                        <span>
                          {raid.raidName.replace(/（\d+日目）$/, '')}　約{raid.estimatedCount}名
                        </span>
                        <small>
                          {raid.archetypes
                            .map((a) => ENEMY_DEFS[a].name.replace(/（.*）/, ''))
                            .join('・')}
                        </small>
                      </>
                    ) : (
                      <>
                        本日は静穏
                        <button onClick={() => send({ type: 'START_DAY', provokeRaid: true })}>
                          偵察隊を誘引
                        </button>
                      </>
                    )}
                  </div>
                )}
                <DungeonCanvas {...editor} />
              </div>
              <SideDrawer
                open={paletteOpen}
                toggle={() => setPaletteOpen(!paletteOpen)}
                testId="palette-toggle-btn"
                title={battleOn ? '戦況' : '建設'}
                handle={battleOn ? '戦況' : <ToolHandle state={state} tool={tool} />}
              >
                {battleOn && battle ? (
                  <section className="panel pad battle-data">
                    <Heading>
                      <Swords />
                      {battle.raidName}
                    </Heading>
                    <p>
                      撃破　{battle.stats.defeated} / {battle.stats.totalEnemies}　 核損害　
                      {battle.stats.coreDamage}
                    </p>
                    <p>
                      回収　{gold(battle.stats.cashLooted)} ・ {battle.stats.itemsCollected} 点　
                      罠発動　
                      {battle.stats.trapsTriggered} 回
                    </p>
                    {battle.defenders.map((a) => (
                      <div className="entry" key={a.staffId}>
                        {a.name}　{Math.ceil(a.hp)} / {a.maxHp} {a.carryingLootId ? '運搬中' : ''}
                        <Meter value={a.hp} max={a.maxHp} />
                      </div>
                    ))}
                    <Heading>戦闘記録</Heading>
                    {battle.log
                      .slice(-12)
                      .reverse()
                      .map((l, i) => (
                        <p key={i} className={l.severity}>
                          {l.time.toFixed(1)}秒　{l.text}
                        </p>
                      ))}
                  </section>
                ) : (
                  <BuildPalette {...editor} />
                )}
              </SideDrawer>
            </div>
          )}
          {room !== 'dungeon' && (
            <RoomStageCanvas state={state} room={room} fx={fx} paused={!!modal}>
              {room === 'vault' && (
                <VaultPanel {...ui} forecast={f} previous={lastBalance.current} />
              )}
              {room === 'workshop' && <WorkshopPanel {...ui} />}
              {room === 'market' && <MarketPanel {...ui} />}
              {room === 'quarters' && (
                <StaffPanel
                  {...ui}
                  deploy={(id) => {
                    go('dungeon');
                    choose(`assign:${id}`);
                  }}
                />
              )}
              {room === 'farm' && <FarmPanel {...ui} />}
              {room === 'shop' && <ShopPanel {...ui} />}
            </RoomStageCanvas>
          )}
        </div>
      </main>
      <nav className="dock" aria-label="砦の各室">
        <button
          className="pull-tab"
          data-testid="dock-toggle-btn"
          disabled={battleOn}
          aria-expanded={dockOpen}
          aria-controls="room-buttons"
          onClick={() => setDockOpen(!dockOpen)}
        >
          {dockOpen ? (
            '▼ 閉じる'
          ) : (
            <>
              ▲ 移動：{roomTitles[room]}
              {alerts.vault}
              {alerts.workshop}
              {alerts.farm}
            </>
          )}
        </button>
        <div id="room-buttons" className="fortress-dock" hidden={!dockOpen}>
          {rooms.map(([id, Icon]) => (
            <button
              key={id}
              data-testid={'tab-' + id}
              aria-label={roomTitles[id]}
              aria-current={room === id ? 'page' : undefined}
              disabled={battleOn}
              onClick={() => go(id)}
            >
              <Icon />
              <span data-short={shortNames[id]}>{roomTitles[id]}</span>
              {alerts[id]}
            </button>
          ))}
        </div>
      </nav>
      {phase === 'planning' || battleOn ? (
        !modal && message
      ) : (
        <SettlementModal
          {...ui}
          menu={menu}
          message={!modal && !toast?.ok && message}
          tutorial={guide && <SettlementTutorialTip />}
        />
      )}
      {saveDialog}
      {modal === 'menu' && (
        <SystemMenu
          close={() => open(null)}
          save={save}
          load={load}
          json={json}
          restart={() => {
            open(null);
            tutorial.restart();
          }}
          replay={() => {
            open(null);
            notify(null);
            setScreen('replay');
          }}
          title={() => {
            open(null);
            setHasSession(true);
            setScreen('title');
            notify(null);
          }}
          reset={() => open('reset')}
          message={message}
        />
      )}
      {modal === 'reset' && (
        <Dialog label="リセット" close={() => open(null)}>
          <h2>新規ゲームを開始しますか？</h2>
          <p>未保存の進行は失われます。端末のセーブデータは残ります。</p>
          <div className="row">
            <button onClick={() => open(null)}>戻る</button>
            <button className="primary" onClick={reset}>
              新規ゲーム開始
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
