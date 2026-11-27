import { useSyncExternalStore } from 'react';

/**
 * 老板模式开关。老板键、假表格、「不改标签页标题」的静默通知共用这一份状态。
 * 和暂停总线分开：暂停总线只关心「是否暂停」，这里额外记住是不是老板模式。
 */
const listeners = new Set<() => void>();

let bossMode = false;

export function setBossMode(on: boolean): void {
  if (bossMode === on) {
    return;
  }
  bossMode = on;
  for (const listener of listeners) {
    listener();
  }
}

export function isBossMode(): boolean {
  return bossMode;
}

export function subscribeBossMode(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useBossMode(): boolean {
  return useSyncExternalStore(subscribeBossMode, isBossMode, () => false);
}
