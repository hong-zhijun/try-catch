/**
 * 轻提示的发布通道。不依赖 React：Phaser 场景、Zustand 等地方都可以直接调用 toast()。
 * ToastProvider 挂载后订阅这里；还没有 Provider 时，提示先排队，订阅后再显示。
 */
export type ToastType = 'info' | 'success' | 'warn' | 'error';

export interface ToastInput {
  type: ToastType;
  title: string;
  text?: string;
}

type ToastListener = (input: ToastInput) => void;

const listeners = new Set<ToastListener>();
const pending: ToastInput[] = [];

/** 弹出一条轻提示（3 秒后自动收起，最多同时显示 4 条）。 */
export function toast(input: ToastInput): void {
  if (listeners.size === 0) {
    pending.push(input);
    return;
  }
  for (const listener of listeners) {
    listener(input);
  }
}

/** 给 ToastProvider 用：订阅提示，返回取消订阅的函数。 */
export function subscribeToasts(listener: ToastListener): () => void {
  listeners.add(listener);
  while (pending.length > 0) {
    const next = pending.shift();
    if (next) listener(next);
  }
  return () => {
    listeners.delete(listener);
  };
}
