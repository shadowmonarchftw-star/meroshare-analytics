import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import { IconClose } from './Icons';

interface ModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  wide?: boolean;
  onClose: () => void;
  children: ComponentChildren;
}

export function Modal({ open, title, subtitle, wide, onClose, children }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="ms-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`ms-modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true">
        <div className="ms-modal-header">
          <div>
            <h2>{title}</h2>
            {subtitle && (
              <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                {subtitle}
              </p>
            )}
          </div>
          <button type="button" className="ms-btn sm icon-only" onClick={onClose} aria-label="Close">
            <IconClose size={15} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

interface DrawerProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ComponentChildren;
}

export function Drawer({ open, title, subtitle, onClose, children }: DrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="ms-drawer-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ms-drawer" role="dialog" aria-modal="true">
        <div className="ms-modal-header">
          <div>
            <h2>{title}</h2>
            {subtitle && (
              <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                {subtitle}
              </p>
            )}
          </div>
          <button type="button" className="ms-btn sm icon-only" onClick={onClose} aria-label="Close">
            <IconClose size={15} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
