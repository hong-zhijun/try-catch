import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Toast, type ToastEntry } from './Toast';
import { subscribeToasts, toast } from './toast-bus';
import { ToastContext } from './toast-context';
import styles from './ToastProvider.module.css';

/** 同时最多显示的提示条数，多出的挤掉最旧的。 */
const MAX_VISIBLE = 4;

/** 放在应用根部。提供 useToast()，并渲染提示容器。 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<ToastEntry[]>([]);
  const nextId = useRef(0);

  useEffect(
    () =>
      subscribeToasts((input) => {
        nextId.current += 1;
        const id = nextId.current;
        // 新的放在最上面
        setEntries((prev) => [{ ...input, id }, ...prev].slice(0, MAX_VISIBLE));
      }),
    [],
  );

  const remove = useCallback((id: number) => {
    setEntries((prev) => prev.filter((e) => e.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className={styles.toasts} aria-live="polite">
        {entries.map((entry) => (
          <Toast key={entry.id} entry={entry} onRemove={remove} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}
