import { isRecord } from '../core/world';
import type { HornItem } from '../shared/api';
import type { KeyValueStorage } from '../state/storage';
import { placeName } from '../ui/broadcast-text';
import type { ApiClient } from './api';
import type { SyncNotice } from './sync';

/**
 * 广播喇叭花（J3，12 文档 2.3）的网络小工具：水位的存取、要处理哪几条、Toast 的文案、自然刷出时告诉服务器。
 * 拉取和引来的时机在 sync.ts 里判断（水位、isQuiet）；store 里的 receiveHorn 决定能不能生成。
 */

/** 水位的存储键（照 tc.auth、tc.sync 的写法）。 */
export const HORN_KEY = 'tc.horn';

/**
 * 读这个账号的水位：处理过的最大喇叭花编号。这台设备上还没有这个账号的水位（第一次登录）返回 null；
 * 存的是别的账号的也当作没有（同一台设备换了账号，水位从头算）。
 * TODO(规则待定): 文档没写水位按账号还是按设备；这里按账号存，换账号从头算。
 */
export function readHornWatermark(storage: KeyValueStorage, userId: number): number | null {
  const raw = storage.get(HORN_KEY);
  if (raw === null) {
    return null;
  }
  try {
    const value: unknown = JSON.parse(raw);
    if (isRecord(value) && value.userId === userId && typeof value.seen === 'number') {
      return value.seen;
    }
  } catch {
    // 内容坏了按没有水位处理
  }
  return null;
}

export function writeHornWatermark(storage: KeyValueStorage, userId: number, seen: number): void {
  try {
    storage.set(HORN_KEY, JSON.stringify({ userId, seen }));
  } catch (error) {
    console.warn('广播喇叭花的水位写入失败', error);
  }
}

/** 这次要处理的喇叭花：编号比水位大、不是自己发的，按编号从小到大。 */
export function newHornsOf(items: readonly HornItem[], seen: number, meId: number): HornItem[] {
  return items.filter((item) => item.id > seen && item.userId !== meId).sort((a, b) => a.id - b.id);
}

/** 别人的喇叭花引来时的 Toast（J3）：info 类型。 */
export function hornNoticeOf(item: HornItem): SyncNotice {
  return {
    type: 'info',
    title: `📢 ${item.userName} 在${placeName(item.location)}遇到了广播喇叭花`,
  };
}

export interface HornSenderDeps {
  api: Pick<ApiClient, 'sendHorn'>;
  /** 没登录（离线玩）时不发。 */
  isLoggedIn(): boolean;
}

export interface HornSender {
  /** 自然刷出了一只喇叭花（at 是刷出的游戏时间）。发失败只记日志，不影响游戏。 */
  send(at: number): void;
}

export function createHornSender(deps: HornSenderDeps): HornSender {
  const { api, isLoggedIn } = deps;
  return {
    send(at) {
      if (!isLoggedIn()) {
        return;
      }
      api.sendHorn({ at }).catch((error: unknown) => {
        console.warn('广播喇叭花没发出去', error);
      });
    },
  };
}
