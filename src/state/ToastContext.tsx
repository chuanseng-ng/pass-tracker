import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

interface ToastApi {
  showToast: (message: string) => void;
}

const NOOP_TOAST: ToastApi = { showToast: () => {} };
const ToastContext = createContext<ToastApi>(NOOP_TOAST);

const TOAST_DURATION_MS = 3500;

export function useToast(): ToastApi {
  return useContext(ToastContext);
}

/** Provides a brief, non-blocking confirmation toast across route transitions. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null);
  const nextId = useRef(0);

  const showToast = useCallback((message: string) => {
    nextId.current += 1;
    setToast({ id: nextId.current, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast && (
        <div className="toast-wrap">
          <div className="toast" role="region" aria-label="Notification" aria-live="polite" aria-atomic="true">
            <span>{toast.message}</span>
            <button type="button" className="toast-dismiss" aria-label="Dismiss notification" onClick={() => setToast(null)}>
              ×
            </button>
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
}
