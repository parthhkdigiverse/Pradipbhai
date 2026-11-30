import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  title?: string;
  message: string;
  variant: ToastVariant;
  durationMs: number;
}

export interface ToastApi {
  show: (message: string, variant?: ToastVariant, durationMs?: number, title?: string) => void;
  success: (message: string, title?: string, durationMs?: number) => void;
  error: (message: string, title?: string, durationMs?: number) => void;
  warning: (message: string, title?: string, durationMs?: number) => void;
  info: (message: string, title?: string, durationMs?: number) => void;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastApi | undefined>(undefined);

const MAX_TOASTS = 4;

const VARIANT_STYLES: Record<ToastVariant, { container: string; iconWrap: string; title: string; message: string }> = {
  success: {
    container: 'bg-white/95 border-emerald-200/90 shadow-emerald-500/10',
    iconWrap: 'bg-emerald-50 text-emerald-600 border-emerald-200/80',
    title: 'text-emerald-900',
    message: 'text-slate-700',
  },
  error: {
    container: 'bg-white/95 border-rose-200/90 shadow-rose-500/10',
    iconWrap: 'bg-rose-50 text-rose-600 border-rose-200/80',
    title: 'text-rose-900',
    message: 'text-slate-700',
  },
  warning: {
    container: 'bg-white/95 border-amber-200/90 shadow-amber-500/10',
    iconWrap: 'bg-amber-50 text-amber-600 border-amber-200/80',
    title: 'text-amber-900',
    message: 'text-slate-700',
  },
  info: {
    container: 'bg-white/95 border-sky-200/90 shadow-sky-500/10',
    iconWrap: 'bg-sky-50 text-sky-600 border-sky-200/80',
    title: 'text-slate-900',
    message: 'text-slate-700',
  },
};

function ToastIcon({ variant }: { variant: ToastVariant }) {
  switch (variant) {
    case 'success':
      return <CheckCircle2 className="w-4 h-4" />;
    case 'error':
      return <AlertCircle className="w-4 h-4" />;
    case 'warning':
      return <AlertTriangle className="w-4 h-4" />;
    default:
      return <Info className="w-4 h-4" />;
  }
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const clearTimer = useCallback((id: string) => {
    const t = timersRef.current.get(id);
    if (t) {
      clearTimeout(t);
      timersRef.current.delete(id);
    }
  }, []);

  const dismiss = useCallback((id: string) => {
    clearTimer(id);
    setToasts(prev => prev.filter(t => t.id !== id));
  }, [clearTimer]);

  const scheduleDismiss = useCallback((id: string, durationMs: number) => {
    clearTimer(id);
    if (durationMs <= 0) return;
    const handle = setTimeout(() => {
      dismiss(id);
    }, durationMs);
    timersRef.current.set(id, handle);
  }, [clearTimer, dismiss]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach(t => clearTimeout(t));
      timers.clear();
    };
  }, []);

  const show = useCallback(
    (rawMessage: string, variant: ToastVariant = 'info', durationMs?: number, title?: string) => {
      const message = String(rawMessage || '').trim();
      if (!message) return;
      const resolvedDuration = durationMs ?? (variant === 'error' || variant === 'warning' ? 6500 : 4200);

      setToasts(prev => {
        const duplicate = prev.find(t => t.message === message && t.variant === variant);
        if (duplicate) {
          scheduleDismiss(duplicate.id, resolvedDuration);
          return prev;
        }
        const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const next = [...prev, { id, title, message, variant, durationMs: resolvedDuration }];
        if (next.length > MAX_TOASTS) {
          const evicted = next.slice(0, next.length - MAX_TOASTS);
          evicted.forEach(e => clearTimer(e.id));
        }
        scheduleDismiss(id, resolvedDuration);
        return next.slice(-MAX_TOASTS);
      });
    },
    [clearTimer, scheduleDismiss]
  );

  const api = useMemo<ToastApi>(() => ({
    show,
    success: (message, title, durationMs) => show(message, 'success', durationMs, title),
    error: (message, title, durationMs) => show(message, 'error', durationMs, title),
    warning: (message, title, durationMs) => show(message, 'warning', durationMs, title),
    info: (message, title, durationMs) => show(message, 'info', durationMs, title),
    dismiss,
  }), [show, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {typeof document !== 'undefined' && toasts.length > 0 &&
        createPortal(
          <div
            className="fixed bottom-4 right-4 z-[10050] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
            aria-live="polite"
          >
            {toasts.map(item => {
              const style = VARIANT_STYLES[item.variant];
              return (
                <div
                  key={item.id}
                  role={item.variant === 'error' || item.variant === 'warning' ? 'alert' : 'status'}
                  onMouseEnter={() => clearTimer(item.id)}
                  onMouseLeave={() => scheduleDismiss(item.id, item.durationMs)}
                  className={`pointer-events-auto backdrop-blur-xl rounded-2xl border shadow-xl p-3.5 pr-9 relative flex items-start gap-3 animate-in slide-in-from-right-4 fade-in duration-200 ${style.container}`}
                >
                  <div className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${style.iconWrap}`}>
                    <ToastIcon variant={item.variant} />
                  </div>
                  <div className="min-w-0 flex-1">
                    {item.title && (
                      <p className={`text-xs font-extrabold tracking-tight mb-0.5 ${style.title}`}>
                        {item.title}
                      </p>
                    )}
                    <p className={`text-xs font-semibold leading-relaxed whitespace-pre-line break-words ${style.message}`}>
                      {item.message}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => dismiss(item.id)}
                    className="absolute top-2.5 right-2.5 p-1 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer"
                    aria-label="Dismiss notification"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>,
          document.body
        )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}
