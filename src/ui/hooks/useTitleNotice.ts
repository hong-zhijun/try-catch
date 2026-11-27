import { useEffect } from 'react';
import { gameStore, useGame } from '../../state/game-store';
import { countUnseenEncounters } from '../../state/unseen';
import { useBossMode } from '../boss/boss-mode';

/** 没有未看遭遇时的标签页标题。 */
export const DEFAULT_TITLE = 'Try Catch';

/** 标签页标题：有未看的遭遇时写「(n) 新遭遇」。 */
export function pageTitle(unseen: number): string {
  return unseen > 0 ? `(${unseen}) 新遭遇` : DEFAULT_TITLE;
}

/** 当前未看的遭遇数，直接从 store 取一次。 */
export function currentUnseenCount(): number {
  const state = gameStore.getState();
  return countUnseenEncounters(state.save.world, state.viewedEncounterIds);
}

/** 按当前状态恢复标签页标题，退出老板模式时用。 */
export function restoreTitle(): void {
  document.title = pageTitle(currentUnseenCount());
}

/**
 * 静默通知：只在标签页标题上提示未处理的遭遇，不弹窗、不出声。在 App 里调用一次。
 * 老板模式期间由老板键接管标题，这里不改。
 */
export function useTitleNotice(): void {
  const unseen = useGame((s) => countUnseenEncounters(s.save.world, s.viewedEncounterIds));
  const boss = useBossMode();

  useEffect(() => {
    if (boss) {
      return;
    }
    // 用最新的 store 状态算：楼层页的 effect 可能刚把当前遭遇标成已看，
    // 这样首屏不会闪一下「(n) 新遭遇」。
    document.title = pageTitle(currentUnseenCount());
  }, [unseen, boss]);
}
