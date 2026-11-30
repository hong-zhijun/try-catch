import { describe, expect, it } from 'vitest';
import { guideSeenKey, hasSeenGuide, markGuideSeen } from './guide-seen';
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

describe('玩法说明看过没有', () => {
  it('没记过就是没看过，记过之后就是看过', () => {
    const storage = memoryStorage();
    expect(hasSeenGuide(storage, 7)).toBe(false);
    markGuideSeen(storage, 7);
    expect(hasSeenGuide(storage, 7)).toBe(true);
  });

  it('按账号分开记', () => {
    const storage = memoryStorage();
    markGuideSeen(storage, 7);
    expect(hasSeenGuide(storage, 8)).toBe(false);
    expect(storage.data.has(guideSeenKey(7))).toBe(true);
  });

  it('写不进去也不报错', () => {
    const storage: KeyValueStorage = {
      get: () => null,
      set: () => {
        throw new Error('满了');
      },
      remove: () => undefined,
    };
    expect(() => markGuideSeen(storage, 1)).not.toThrow();
  });
});
