import { createContext } from 'react';
import type { ToastInput } from './toast-bus';

export type ToastFn = (input: ToastInput) => void;

/** 由 ToastProvider 提供；没有 Provider 时为 null。 */
export const ToastContext = createContext<ToastFn | null>(null);
