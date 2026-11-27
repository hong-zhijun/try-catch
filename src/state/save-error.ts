type Listener = () => void;

const listeners = new Set<Listener>();

/**
 * 存档写入失败的通知。state 层不依赖 React，界面订阅后弹错误 Toast。
 * 节流（10 秒内只报一次）在 game store 里做。
 */
export function notifySaveError(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeSaveError(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
