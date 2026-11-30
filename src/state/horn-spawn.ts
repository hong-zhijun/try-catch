type Listener = (at: number) => void;

const listeners = new Set<Listener>();

/**
 * 一只广播喇叭花被刷出来了（自然刷出，或者调试面板强制刷出；别人的广播引来的不算）。at 是刷出的游戏时间。
 * state 层不碰网络：网络层（src/net/services.ts）订阅后告诉服务器（J3，12 文档 2.3）。
 */
export function notifyHornSpawn(at: number): void {
  for (const listener of listeners) {
    listener(at);
  }
}

export function subscribeHornSpawn(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
