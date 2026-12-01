import { changelog, type ChangelogEntry } from '../data/changelog';
import type { KeyValueStorage } from './storage';

/**
 * 更新日志看过没有：按账号记在浏览器里（不进存档），记的是看过时最新那一条的指纹。
 * 最前面加了一条、或者改了最新那一条（AGENTS.md 允许改最新的），指纹就对不上，顶栏亮红点；打开更新日志后记下新的指纹。
 */
export function changelogSeenKey(userId: number): string {
  return `tc.changelog.${userId}`;
}

/** 一条更新的指纹：日期、标题、每一句连起来算个短哈希（djb2），内容改一个字也会变。 */
export function changelogFingerprint(entry: ChangelogEntry): string {
  const text = [entry.date, entry.title, ...entry.items].join('\n');
  let hash = 5381;
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  }
  return `${entry.date}:${(hash >>> 0).toString(36)}`;
}

/** 有没有没看过的更新：最新一条的指纹和记下的不一样（从来没看过也算）。更新日志是空的时为 false。 */
export function hasNewChangelog(
  storage: KeyValueStorage,
  userId: number,
  entries: readonly ChangelogEntry[] = changelog,
): boolean {
  const latest = entries.at(0);
  if (latest === undefined) return false;
  return storage.get(changelogSeenKey(userId)) !== changelogFingerprint(latest);
}

/** 记下看过了最新的一条。写不进去（存储满了、隐私模式）就算了，下次红点还亮着而已。 */
export function markChangelogSeen(
  storage: KeyValueStorage,
  userId: number,
  entries: readonly ChangelogEntry[] = changelog,
): void {
  const latest = entries.at(0);
  if (latest === undefined) return;
  try {
    storage.set(changelogSeenKey(userId), changelogFingerprint(latest));
  } catch {
    // 忽略
  }
}
