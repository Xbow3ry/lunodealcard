import { ReactNode, useEffect, useRef } from 'react';

interface Props {
  label: string;
  onClose?: () => void; // undefined = not dismissible
  children: ReactNode;
  className?: string;
  initialFocus?: string; // selector
  sheet?: boolean; // bottom sheet on small screens (one-hand reach)
  backdropCloses?: boolean;
}

const FOCUSABLE = 'button:not([disabled]),[href],input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])';

export function Modal({ label, onClose, children, className = '', initialFocus, sheet, backdropCloses }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    const items = () => Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null || n === document.activeElement);
    const target = (initialFocus ? el.querySelector<HTMLElement>(initialFocus) : null) ?? items()[0] ?? el;
    target.focus();
    const onKey = (e: KeyboardEvent) => {
      // only the top-most dialog reacts
      const all = document.querySelectorAll('[role="dialog"]');
      if (all[all.length - 1] !== el) return;
      if (e.key === 'Escape' || e.code === 'Escape') {
        if (closeRef.current) {
          e.preventDefault();
          e.stopPropagation();
          closeRef.current();
        } else e.preventDefault();
      } else if (e.key === 'Tab') {
        const list = items();
        if (list.length === 0) {
          e.preventDefault();
          return;
        }
        const first = list[0];
        const last = list[list.length - 1];
        const active = document.activeElement;
        if (!el.contains(active)) {
          e.preventDefault();
          first.focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (prev && document.contains(prev)) prev.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className={`modal-backdrop ${sheet ? 'sheet' : ''}`}
      onClick={(e) => {
        if (backdropCloses && e.target === e.currentTarget) onClose?.();
      }}
    >
      <div ref={ref} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} className={`modal ${className}`}>
        {children}
      </div>
    </div>
  );
}
