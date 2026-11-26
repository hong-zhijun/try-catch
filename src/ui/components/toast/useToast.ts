import { useContext } from 'react';
import type { ToastFn } from './toast-context';
import { ToastContext } from './toast-context';

/** 在组件里取得 toast({ type, title, text? })。必须在 ToastProvider 内使用。 */
export function useToast(): ToastFn {
  const fn = useContext(ToastContext);
  if (!fn) {
    throw new Error('useToast 必须在 ToastProvider 内使用');
  }
  return fn;
}
