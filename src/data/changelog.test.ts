import { describe, expect, it } from 'vitest';
import { CHANGELOG_SHOWN, changelog, latestChangelog } from './changelog';

describe('更新日志', () => {
  it('每条都有 YYYY-MM-DD 日期、标题和至少一条内容', () => {
    expect(changelog.length).toBeGreaterThan(0);
    for (const entry of changelog) {
      expect(entry.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.title.trim()).not.toBe('');
      expect(entry.items.length).toBeGreaterThan(0);
      for (const item of entry.items) {
        expect(item.trim()).not.toBe('');
      }
    }
  });

  it('新的在前：日期不往后排', () => {
    for (let i = 1; i < changelog.length; i += 1) {
      expect(changelog[i - 1].date >= changelog[i].date).toBe(true);
    }
  });

  it('弹窗只取最近 3 次', () => {
    expect(CHANGELOG_SHOWN).toBe(3);
    expect(latestChangelog()).toEqual(changelog.slice(0, 3));
  });
});
