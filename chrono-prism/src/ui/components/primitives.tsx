import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { layoutGlyphs } from '../glyphs';

export function GlyphText({ text, stroke = 7, gap = 18, className, fill = 'currentColor' }: {
  text: string; stroke?: number; gap?: number; className?: string; fill?: string;
}) {
  const { glyphs, width } = layoutGlyphs(text, gap);
  const pad = stroke;
  return (
    <svg className={className} viewBox={`${-pad} ${-pad} ${width + pad * 2} ${60 + pad * 2}`} aria-hidden="true" focusable="false">
      <g fill="none" stroke={fill} strokeWidth={stroke} strokeLinejoin="miter" strokeMiterlimit={3} strokeLinecap="butt">
        {glyphs.map((g, i) => <path key={i} d={g.d} transform={`translate(${g.x} 0)`} />)}
      </g>
    </svg>
  );
}

export function Modal({ title, testId, closeTestId, onClose, children, wide }: {
  title: string; testId: string; closeTestId: string; onClose: () => void; children: ReactNode; wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      close.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  return (
    <div className="modal-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={ref} className={`modal glass ${wide ? 'modal--wide' : ''}`} role="dialog" aria-modal="true"
        aria-label={title} tabIndex={-1} data-testid={testId}
      >
        <header className="modal__head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="閉じる" data-testid={closeTestId}>
            <X size={18} />
          </button>
        </header>
        <div className="modal__body">{children}</div>
      </div>
    </div>
  );
}

export function Toggle({ on, label, testId, onChange }: {
  on: boolean; label: string; testId: string; onChange: (next: boolean) => void;
}) {
  return (
    <button type="button" role="switch" aria-checked={on} className="toggle" data-on={on} data-testid={testId} onClick={() => onChange(!on)}>
      <span className="toggle__track"><span className="toggle__dot" /></span>
      {label}
    </button>
  );
}
