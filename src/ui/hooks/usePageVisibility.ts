import { useEffect } from 'react';
import { setPaused } from '../pause';

/**
 * 标签页不可见时把「hidden」原因设为暂停，可见时恢复。在 App 里调用一次。
 * 海森堡虫的后台计时是另一套（game store 的 pageVisibility），两者互不影响。
 */
export function usePageVisibility(): void {
  useEffect(() => {
    const sync = (): void => {
      setPaused('hidden', document.hidden);
    };
    // 打开页面时标签页可能就在后台
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      setPaused('hidden', false);
    };
  }, []);
}
