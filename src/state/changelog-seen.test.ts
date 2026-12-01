import { describe, expect, it } from 'vitest';
import type { ChangelogEntry } from '../data/changelog';
import {
  changelogFingerprint,
  changelogSeenKey,
  hasNewChangelog,
  markChangelogSeen,
} from './changelog-seen';
import type { KeyValueStorage } from './storage';

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: (key) => data.get(key) ?? null,
    set: (key, value) => void data.set(key, value),
    remove: (key) => void data.delete(key),
  };
}

const OLD: ChangelogEntry = { date: '2026-11-30', title: '旧的', items: ['一句'] };
const NEW: ChangelogEntry = { date: '2026-12-01', title: '新的', items: ['一句', '两句'] };

describe('更新日志的红点', () => {
  it('从来没看过：有红点；看过以后没有', () => {
    const storage = memoryStorage();
    expect(hasNewChangelog(storage, 1, [OLD])).toBe(true);
    markChangelogSeen(storage, 1, [OLD]);
    expect(hasNewChangelog(storage, 1, [OLD])).toBe(false);
  });

  it('最前面加了一条：又有红点', () => {
    const storage = memoryStorage();
    markChangelogSeen(storage, 1, [OLD]);
    expect(hasNewChangelog(storage, 1, [NEW, OLD])).toBe(true);
  });

  it('改了最新那一条（多了一句、改了一个字）：又有红点', () => {
    const storage = memoryStorage();
    markChangelogSeen(storage, 1, [NEW]);
    expect(hasNewChangelog(storage, 1, [{ ...NEW, items: [...NEW.items, '三句'] }])).toBe(true);
    expect(hasNewChangelog(storage, 1, [{ ...NEW, title: '新的！' }])).toBe(true);
    expect(changelogFingerprint(NEW)).toBe(changelogFingerprint({ ...NEW }));
  });

  it('按账号分开记；更新日志是空的没有红点', () => {
    const storage = memoryStorage();
    markChangelogSeen(storage, 1, [NEW]);
    expect(hasNewChangelog(storage, 2, [NEW])).toBe(true);
    expect(storage.data.has(changelogSeenKey(1))).toBe(true);
    expect(hasNewChangelog(storage, 1, [])).toBe(false);
  });
});
