import { useEffect } from 'react';
import { gameStore, useGame } from '../../state/game-store';
import { sessionStore, useSession } from '../../state/session-store';
import { countUnseenEncounters } from '../../state/unseen';
import { useBossMode } from '../boss/boss-mode';

/** 没有未看遭遇和未读战报时的标签页标题。 */
export const DEFAULT_TITLE = 'Try Catch';

/**
 * 标签页标题（S21）：只有未看的遭遇是「(n) 新遭遇」，只有未读战报是「(n) 被挑战」；两者都有时合并成「(n) 新动静」，
 * n 是两者之和。
 * TODO(规则待定): 两者都有时的合并文案「新动静」和数字的算法，文档没写，这里按「两者之和」取。
 */
export function pageTitle(unseen: number, battles = 0): string {
  if (unseen > 0 && battles > 0) {
    return `(${unseen + battles}) 新动静`;
  }
  if (unseen > 0) {
    return `(${unseen}) 新遭遇`;
  }
  if (battles > 0) {
    return `(${battles}) 被挑战`;
  }
  return DEFAULT_TITLE;
}

/** 当前未看的遭遇数，直接从 store 取一次。 */
export function currentUnseenCount(): number {
  const state = gameStore.getState();
  return countUnseenEncounters(state.save.world, state.viewedEncounterIds);
}

/** 按当前状态恢复标签页标题，退出老板模式时用。 */
export function restoreTitle(): void {
  document.title = pageTitle(currentUnseenCount(), sessionStore.getState().unreadBattles);
}

/**
 * 静默通知：只在标签页标题上提示未处理的遭遇和未读战报，不弹窗、不出声。在 App 里调用一次。
 * 老板键模式期间由老板键接管标题，这里不改。
 */
export function useTitleNotice(): void {
  const unseen = useGame((s) => countUnseenEncounters(s.save.world, s.viewedEncounterIds));
  const battles = useSession((s) => s.unreadBattles);
  const boss = useBossMode();

  useEffect(() => {
    if (boss) {
      return;
    }
    // 用最新的 store 状态算：楼层页的 effect 可能刚把当前遭遇标成已看，
    // 这样首屏不会闪一下「(n) 新遭遇」。
    document.title = pageTitle(currentUnseenCount(), sessionStore.getState().unreadBattles);
  }, [unseen, battles, boss]);
}
