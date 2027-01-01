import { X } from 'lucide-react';
import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';

export function Toggle({ label, note, checked, onChange }: {
  label: string; note?: string; checked: boolean; onChange: (next: boolean) => void;
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="toggle-row" onClick={() => onChange(!checked)}>
      <span className="row-text">
        <b>{label}</b>
        {note && <small>{note}</small>}
      </span>
      <i className="switch" aria-hidden="true" />
    </button>
  );
}

export function Slider({ label, value, min, max, step, format, onChange }: {
  label: string; value: number; min: number; max: number; step: number;
  format: (v: number) => string; onChange: (v: number) => void;
}) {
  const fill = { '--fill': `${((value - min) / (max - min)) * 100}%` } as CSSProperties;
  return (
    <label className="slider-row">
      <span><b>{label}</b><output>{format(value)}</output></span>
      <input type="range" min={min} max={max} step={step} value={value} style={fill} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

export function Segmented<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; options: ReadonlyArray<{ value: T; label: string }>; onChange: (v: T) => void;
}) {
  return (
    <div className="seg-row">
      <b>{label}</b>
      <div className="segmented" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
        ))}
      </div>
    </div>
  );
}

/** Frosted dialog: bottom sheet in portrait, centred panel in landscape. */
export function Sheet({ title, kicker, testId, closeTestId, onClose, children }: {
  title: string; kicker: string; testId: string; closeTestId: string; onClose: () => void; children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => panel.current?.focus({ preventScroll: true }), []);
  const onKeyDown = (e: KeyboardEvent): void => {
    // keep keys away from the game's window listeners while a dialog is up
    e.stopPropagation();
    if (e.key === 'Escape') onClose();
  };
  return (
    <div className="sheet-layer" onKeyDown={onKeyDown}>
      <div className="sheet-scrim" onClick={onClose} />
      <div ref={panel} className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} data-testid={testId}>
        <header className="sheet-head">
          <div><small>{kicker}</small><h2>{title}</h2></div>
          <button type="button" className="icon-btn" aria-label="閉じる" data-testid={closeTestId} onClick={onClose}><X size={20} /></button>
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}
