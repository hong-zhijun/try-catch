import type { KeyValueStorage } from './storage';

/** 玩法说明看过没有，按账号分开记在浏览器里（不进存档）：同一台电脑换个账号登录，第一次也会弹。 */
export function guideSeenKey(userId: number): string {
  return `tc.guide.${userId}`;
}

export function hasSeenGuide(storage: KeyValueStorage, userId: number): boolean {
  return storage.get(guideSeenKey(userId)) !== null;
}

/** 记下看过了。写不进去（存储满了、隐私模式）就算了，下次再弹一次而已。 */
export function markGuideSeen(storage: KeyValueStorage, userId: number): void {
  try {
    storage.set(guideSeenKey(userId), '1');
  } catch {
    // 忽略
  }
}
