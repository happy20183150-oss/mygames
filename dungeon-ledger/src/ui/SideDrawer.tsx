import type { ReactNode } from 'react';

type Props = {
  open: boolean;
  toggle: () => void;
  testId: string;
  title: string;
  handle: ReactNode;
  children: ReactNode;
};

export function SideDrawer({ open, toggle, testId, title, handle, children }: Props) {
  return (
    <div className={'side-drawer' + (open ? ' open' : '')}>
      <div className="drawer-head">
        {open && (
          <h2 className="plaque" aria-live="polite">
            ▸ {title}
          </h2>
        )}
        <button
          className="pull-tab"
          data-testid={testId}
          aria-expanded={open}
          aria-controls="drawer-content"
          onClick={toggle}
        >
          {open ? '▶ 閉じる' : <>◀ {handle}</>}
        </button>
      </div>
      <div id="drawer-content" hidden={!open}>
        {children}
      </div>
    </div>
  );
}
