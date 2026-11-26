import { useSyncExternalStore } from 'react';

/** M0 只有一个路由：素材检查页。访问其他路径会跳转到这里。 */
export const ASSETS_ROUTE = '/dev/assets';

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

function readHash(): string {
  return window.location.hash.replace(/^#/, '');
}

/** 返回 # 后面的路径，例如 '#/dev/assets' 得到 '/dev/assets'。 */
export function useHashRoute(): string {
  return useSyncExternalStore(subscribe, readHash, () => '');
}
