import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { GameState } from '../shared/types';
import { P, pen, corners, stamp } from './pixel';
import { RoomControls } from './common';
import { SideDrawer } from './SideDrawer';
import { interior, landmarks, type Interior } from './roomArt';
import { drawFx, progress, type RoomFxEvent } from './roomFx';

export const roomTitles = {
  dungeon: '地下防衛',
  vault: '金庫・帳場',
  workshop: '工房・蔵',
  market: '交易所',
  quarters: '詰所・研究室',
  farm: '地下農園',
  shop: '表通り店舗',
};
type Props = {
  room: Interior;
  state: GameState;
  fx: RoomFxEvent | null;
  paused: boolean;
  children: ReactNode;
};
export function RoomStageCanvas({ room, state, fx, paused, children }: Props) {
  const spots = landmarks(room, state);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [page, setPage] = useState(spots[0].page);
  const [focus, select] = useState('');
  const [hover, point] = useState('');
  const selected =
    room === 'quarters'
      ? (state.staff.find((a) => a.id === focus) ?? state.staff[0])?.id
      : focus || '0';
  const over = spots.find((a) => a.id === hover);
  const tray = useRef<HTMLElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const current = useRef({ state, page, selected, over, spots, fx, paused });
  useLayoutEffect(() => {
    current.current = { state, page, selected, over, spots, fx, paused };
  });
  useLayoutEffect(() => {
    const p = pen(canvas.current!);
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let handle = 0,
      last = -1,
      lastEffect = -1,
      prev: typeof current.current | undefined;
    const tick = (now: number) => {
      const data = current.current;
      const { state, page, selected, over, spots, fx, paused } = data;
      const f = motion.matches ? 1 : progress(fx, now);
      const t = motion.matches ? 0 : Math.floor(now / 166);
      const effect = Math.floor(f * 12);
      if (prev !== data || (!paused && (last !== t || effect !== lastEffect))) {
        interior(p, room, state, t, page === '裏取引');
        for (const a of spots) {
          if (a.page !== page || (a.focus !== undefined && a.focus !== selected)) continue;
          corners(p, P.g, a.x, a.y, a.w, a.h);
        }
        if (over) {
          const y = Math.max(19, over.y - 7) - (t % 2);
          stamp(
            p,
            'kkkkkkkkkkk .kwwwwwwwk. ..kwwwwwk.. ...kwwwk... ....kwk.... .....k.....',
            over.x + Math.floor(over.w / 2) - 5,
            y,
          );
        }
        if (fx) drawFx(p, fx, f);
        prev = data;
        last = t;
        lastEffect = effect;
      }
      handle = requestAnimationFrame(tick);
    };
    tick(performance.now());
    return () => cancelAnimationFrame(handle);
  }, [room]);
  return (
    <RoomControls.Provider value={{ page, focus: selected ?? '' }}>
      <div className="chamber">
        <div className="illustration-frame">
          <canvas
            ref={canvas}
            width={240}
            height={180}
            data-testid="room-canvas"
            aria-label={roomTitles[room]}
          />
          {spots.map((a, i) => (
            <button
              key={a.id}
              type="button"
              className="stage-hotspot"
              data-testid={'hotspot-' + room + '-' + a.id}
              aria-pressed={a.page === page && (a.focus === undefined || a.focus === selected)}
              style={{
                left: (a.x / 240) * 100 + '%',
                top: (a.y / 180) * 100 + '%',
                width: (a.w / 240) * 100 + '%',
                height: (a.h / 180) * 100 + '%',
              }}
              onPointerEnter={(e) => {
                if (e.pointerType !== 'touch') point(a.id);
              }}
              onPointerLeave={() => point('')}
              onFocus={() => point(a.id)}
              onBlur={() => point('')}
              onKeyDown={(e) => {
                if (!e.key.startsWith('Arrow')) return;
                e.preventDefault();
                const next = (i + (/Left|Up/.test(e.key) ? -1 : 1) + spots.length) % spots.length;
                e.currentTarget
                  .parentElement!.querySelectorAll<HTMLButtonElement>('.stage-hotspot')
                  [next].focus();
              }}
              onClick={() => {
                if (a.focus !== undefined) select(a.focus);
                setPage(a.page);
                setDrawerOpen(true);
                if (tray.current) tray.current.scrollTop = 0;
              }}
            >
              <span className="visually-hidden">{a.name ?? a.page}</span>
            </button>
          ))}
          {over && (
            <span
              className="nameplate"
              style={{
                left: Math.min(80, Math.max(20, (over.x + over.w / 2) / 2.4)) + '%',
                bottom: (180 - Math.max(19, over.y - 7) + 1) / 1.8 + '%',
              }}
            >
              {over.name ?? over.page}
            </span>
          )}
          {room === 'shop' && !state.shop.isOpen && <span className="shutter">準備中</span>}
          <span className="prompt">絵の設備をクリック</span>
        </div>
      </div>
      <SideDrawer
        open={drawerOpen}
        toggle={() => setDrawerOpen(!drawerOpen)}
        testId="room-drawer-toggle-btn"
        title={page}
        handle="開く"
      >
        <aside className="drawer panel" ref={tray} aria-label={roomTitles[room]}>
          {children}
        </aside>
      </SideDrawer>
    </RoomControls.Provider>
  );
}
