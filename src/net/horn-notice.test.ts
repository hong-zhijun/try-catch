import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HornItem } from '../shared/api';
import type { KeyValueStorage } from '../state/storage';
import type { ApiClient } from './api';
import {
  createHornSender,
  HORN_KEY,
  hornNoticeOf,
  newHornsOf,
  readHornWatermark,
  writeHornWatermark,
} from './horn-notice';

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: (key) => data.get(key) ?? null,
    set: (key, value) => {
      data.set(key, value);
    },
    remove: (key) => {
      data.delete(key);
    },
  };
}

function hornOf(id: number, userId: number, userName = `用户${userId}`): HornItem {
  return { id, userId, userName, location: 'message-queue', at: 1 };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('水位（P3）', () => {
  it('这台设备上还没有水位（第一次登录）返回 null；写了以后按账号读回来', () => {
    const storage = memoryStorage();
    expect(readHornWatermark(storage, 1)).toBeNull();

    writeHornWatermark(storage, 1, 7);
    expect(readHornWatermark(storage, 1)).toBe(7);
    expect(storage.get(HORN_KEY)).toBe(JSON.stringify({ userId: 1, seen: 7 }));
  });

  it('水位是别的账号的：当作没有（同一台设备换了账号，从头算）', () => {
    const storage = memoryStorage();
    writeHornWatermark(storage, 1, 7);
    expect(readHornWatermark(storage, 2)).toBeNull();
  });

  it('内容坏了：当作没有，不报错', () => {
    const storage = memoryStorage();
    storage.set(HORN_KEY, '{坏的');
    expect(readHornWatermark(storage, 1)).toBeNull();
  });

  it('写入失败：只记日志，不抛错', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage: KeyValueStorage = {
      get: () => null,
      set: () => {
        throw new Error('存储满了');
      },
      remove: () => undefined,
    };
    expect(() => writeHornWatermark(storage, 1, 3)).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('newHornsOf（P3）', () => {
  it('只要水位以后的、别人发的，按编号从小到大', () => {
    const items = [hornOf(3, 2), hornOf(1, 2), hornOf(2, 1), hornOf(4, 3)];
    expect(newHornsOf(items, 1, 1).map((item) => item.id)).toEqual([3, 4]);
    expect(newHornsOf(items, 4, 1)).toEqual([]);
  });
});

describe('hornNoticeOf（P3）', () => {
  it('Toast：📢 {用户名} 在消息队列遇到了广播喇叭花，info 类型', () => {
    expect(hornNoticeOf(hornOf(1, 2, '乙'))).toEqual({
      type: 'info',
      title: '📢 乙 在消息队列遇到了广播喇叭花',
    });
  });
});

describe('createHornSender（P3）', () => {
  it('没登录（离线玩）不发；登录后把刷出的游戏时间发给服务器', () => {
    const sendHorn = vi.fn<ApiClient['sendHorn']>(async () => ({ recorded: true }));
    let loggedIn = false;
    const sender = createHornSender({ api: { sendHorn }, isLoggedIn: () => loggedIn });

    sender.send(100);
    expect(sendHorn).not.toHaveBeenCalled();

    loggedIn = true;
    sender.send(200);
    expect(sendHorn).toHaveBeenCalledTimes(1);
    expect(sendHorn).toHaveBeenCalledWith({ at: 200 });
  });

  it('发失败只记日志，不影响游戏', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const sendHorn = vi.fn<ApiClient['sendHorn']>(async () => {
      throw new Error('断网');
    });
    const sender = createHornSender({ api: { sendHorn }, isLoggedIn: () => true });

    sender.send(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
