import raw from './changelog.json';

/**
 * 更新日志（顶栏「更新日志」）：内容在 changelog.json，新的写在最前面。
 * 每次推送代码前都要在最前面加一条，或者改最新的那一条（AGENTS.md）。
 */
export interface ChangelogEntry {
  /** 日期，YYYY-MM-DD。 */
  date: string;
  /** 这次更新的一句话标题。 */
  title: string;
  /** 改了什么，一条一句，写给玩家看的白话。 */
  items: string[];
}

/** 弹窗里显示最近几次。 */
export const CHANGELOG_SHOWN = 3;

export const changelog: readonly ChangelogEntry[] = raw;

/** 最近 n 次更新，新的在前。 */
export function latestChangelog(n = CHANGELOG_SHOWN): ChangelogEntry[] {
  return changelog.slice(0, n);
}
