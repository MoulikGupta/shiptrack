import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export const TOAST_DURATION_MS = 2600; // IMPLEMENTATION.md §7.5

const ToastContext = createContext(null);

// One toast at a time; a new message replaces the current one.
export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const nextId = useRef(1);

  const showToast = useCallback((message) => {
    setToast({ id: nextId.current++, message });
  }, []);

  useEffect(() => {
    if (!toast) {
      return undefined;
    }
    const timer = setTimeout(() => setToast(null), TOAST_DURATION_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <ToastContext.Provider value={showToast}>
      {children}
      {/* The live region is always in the page so screen readers announce new text. */}
      <div className="toast-region" role="status" aria-live="polite">
        {toast && (
          <div key={toast.id} className="toast">
            {toast.message}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

/** @returns {(message: string) => void} */
export function useToast() {
  const showToast = useContext(ToastContext);
  if (!showToast) {
    throw new Error('useToast must be used inside <ToastProvider>');
  }
  return showToast;
}
