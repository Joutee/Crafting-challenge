'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ItemIcon } from './item-icon';

const ToastTarget = createContext<HTMLDivElement | null>(null);

export function Toaster({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  return (
    <ToastTarget.Provider value={target}>
      {children}
      <div className="toast-stack" ref={setTarget} />
    </ToastTarget.Provider>
  );
}

export function Toast({ title, message, iconPath, error = false, onDismiss, transient = false, children }: {
  title: string;
  message?: string;
  iconPath?: string;
  error?: boolean;
  onDismiss?: () => void;
  transient?: boolean;
  children?: ReactNode;
}) {
  const target = useContext(ToastTarget);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!transient || !onDismiss || hovered || focused) return;
    const timeout = window.setTimeout(onDismiss, 5000);
    return () => window.clearTimeout(timeout);
  }, [transient, onDismiss, hovered, focused]);

  if (!target) return null;
  return createPortal(
    <div className={error ? 'game-toast game-toast-error' : 'game-toast'}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)} onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}>
      <ItemIcon item={{ iconPath: iconPath ?? (error ? '/icons/minecraft_redstone_torch.png' : '/icons/minecraft_book.png') }} />
      <div className="toast-content">
        <div role={error ? 'alert' : 'status'}>
          <strong>{title}</strong>
          {message && <p>{message}</p>}
        </div>
        {children}
      </div>
      {onDismiss && <button type="button" className="toast-dismiss" aria-label="Dismiss notification" onClick={onDismiss}>×</button>}
    </div>, target);
}
