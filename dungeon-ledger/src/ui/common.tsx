import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { Castle, X } from './pixelIcons';
import type { GameEngine } from '../shared/api';
import type {
  ActionResult,
  GameAction,
  GameState,
  MaterialType,
  FarmState,
  ShopState,
} from '../shared/types';
import { MATERIAL_DEFS } from '../shared/config';

export type UI = {
  engine: GameEngine;
  state: GameState;
  send: (action: GameAction) => ActionResult;
};
export const num = (n: number) => n.toLocaleString('ja-JP', { maximumFractionDigits: 2 });
export const gold = (n: number) => num(n) + ' G';
export const signed = (n: number) => (n > 0 ? '+' : '') + gold(n);
export const tone = (n: number) => (n < 0 ? 'negative' : n > 0 ? 'positive' : '');
export const percent = (n: number) => num(n * 100) + '%';
export const rarity = { common: '並品', uncommon: '良品', rare: '希少', masterwork: '名品' };
export function materials(cost: Partial<Record<MaterialType, number>>) {
  return Object.values(MATERIAL_DEFS)
    .filter((m) => cost[m.id])
    .map((m) => m.name + ' ×' + cost[m.id])
    .join(' ・ ');
}
export function Meter({
  value,
  max = 100,
  color,
}: {
  value: number;
  max?: number;
  color?: string;
}) {
  return (
    <span className="meter" aria-hidden>
      {Array.from({ length: 24 }, (_, i) => (
        <i
          key={i}
          style={{
            backgroundColor:
              i < Math.ceil((24 * value) / (max || 1)) ? (color ?? 'var(--gold)') : undefined,
          }}
        />
      ))}
    </span>
  );
}
export function Heading({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="heading">
      <h2>{children}</h2>
      {aside}
    </div>
  );
}
export function Dialog({
  children,
  label,
  testId,
  close,
}: {
  children: ReactNode;
  label: string;
  testId?: string;
  close?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={ref}
      data-testid={testId}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        close?.();
      }}
    >
      {close && (
        <button className="close" aria-label="閉じる" onClick={close}>
          <X />
        </button>
      )}
      {children}
    </dialog>
  );
}

export function Crest() {
  return <Castle className="crest" />;
}

export const RoomControls = createContext<{ page: string; focus: string } | null>(null);
export function useRoom() {
  return useContext(RoomControls)!;
}

export function ActiveSection({ pages }: { pages: Record<string, ReactNode> }) {
  const { page } = useRoom();
  return (
    <div key={page} className="section-body">
      {pages[page]}
    </div>
  );
}

export function Balance({ data: d }: { data: FarmState | ShopState }) {
  return (
    <div className="balance">
      <div>
        累計売上 <b>{gold(d.totalRevenue)}</b>
      </div>
      <div>
        累計費用 <b>{gold(d.totalExpense)}</b>
      </div>
      <div>
        累計損益{' '}
        <b className={tone(d.totalRevenue - d.totalExpense)}>
          {signed(d.totalRevenue - d.totalExpense)}
        </b>
      </div>
      <div>
        前日損益 <b className={tone(d.lastDayNet)}>{signed(d.lastDayNet)}</b>
      </div>
    </div>
  );
}
