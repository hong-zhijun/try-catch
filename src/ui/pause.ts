import { useSyncExternalStore } from 'react';

/** 暂停原因：老板键、标签页不可见。 */
export type PauseReason = 'boss' | 'hidden';

/** 当前生效的暂停原因。任一原因为真即暂停。 */
const reasons = new Set<PauseReason>();
const listeners = new Set<(paused: boolean) => void>();

let paused = false;

/**
 * 设置某个原因的暂停状态。只有整体的暂停状态变化时才通知订阅者，
 * 两个原因同时生效时不会重复通知。
 */
export function setPaused(reason: PauseReason, on: boolean): void {
  if (on === reasons.has(reason)) {
    return;
  }
  if (on) {
    reasons.add(reason);
  } else {
    reasons.delete(reason);
  }

  const next = reasons.size > 0;
  if (next === paused) {
    return;
  }
  paused = next;
  syncBodyPaused();
  for (const listener of listeners) {
    listener(paused);
  }
}

/** 任一原因为真即暂停。 */
export function isPaused(): boolean {
  return paused;
}

/** 订阅整体暂停状态变化，返回取消订阅的函数。 */
export function subscribePause(listener: (paused: boolean) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 组件里读暂停状态。 */
export function usePaused(): boolean {
  return useSyncExternalStore(subscribePause, isPaused, () => false);
}

/** 暂停时给 body 加 data-paused，global.css 里据此停掉 CSS 动画。 */
function syncBodyPaused(): void {
  if (typeof document === 'undefined' || document.body === null) {
    return;
  }
  if (paused) {
    document.body.setAttribute('data-paused', '');
  } else {
    document.body.removeAttribute('data-paused');
  }
}
