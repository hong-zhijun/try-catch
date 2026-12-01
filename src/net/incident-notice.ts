import type { DeliveryOutcome } from '../core/delivery';
import { incidentTitleOf } from '../core/incident';
import { bundleText } from '../core/supply';
import { isRecord } from '../core/world';
import type { IncidentSummary } from '../shared/api';
import type { KeyValueStorage } from '../state/storage';
import type { SyncNotice } from './sync';

/**
 * 线上事故（全楼 Boss）的提示：
 * - 来了新事故：「线上事故：P0 生产环境起火」（warn）。每次事故在这台设备上、这个账号只提示一次；水位记在本机（tc.incident）。
 * - 事故解决、奖励单应用成功：「P0 生产环境起火 解决了！贡献第 2 名」，正文写拿到了什么（success）。
 */

/** 水位的存储键（照 tc.horn 的写法）：提示过的最大事故编号，按账号存。 */
export const INCIDENT_KEY = 'tc.incident';

/** 读这个账号提示过的最大事故编号；没有（第一次、或存的是别的账号）返回 0。 */
export function readIncidentWatermark(storage: KeyValueStorage, userId: number): number {
  const raw = storage.get(INCIDENT_KEY);
  if (raw === null) {
    return 0;
  }
  try {
    const value: unknown = JSON.parse(raw);
    if (isRecord(value) && value.userId === userId && typeof value.seen === 'number') {
      return value.seen;
    }
  } catch {
    // 内容坏了按没有水位处理
  }
  return 0;
}

export function writeIncidentWatermark(storage: KeyValueStorage, userId: number, seen: number): void {
  try {
    storage.set(INCIDENT_KEY, JSON.stringify({ userId, seen }));
  } catch (error) {
    console.warn('线上事故的水位写入失败', error);
  }
}

/** 来了新事故的提示。 */
export function incidentStartNoticeOf(summary: IncidentSummary): SyncNotice {
  return {
    type: 'warn',
    title: `线上事故：${incidentTitleOf(summary.bossId)}`,
    text: '全楼一起去处理，工作台点「线上事故」。',
  };
}

/** 奖励单应用成功后的提示。没有真正应用（已经应用过）的不提示。 */
export function incidentRewardNoticesOf(outcomes: readonly DeliveryOutcome[]): SyncNotice[] {
  const notices: SyncNotice[] = [];
  for (const outcome of outcomes) {
    const delivery = outcome.delivery;
    if (!outcome.applied || delivery.kind !== 'incident') continue;
    const blocks = bundleText(delivery.blocks);
    notices.push({
      type: 'success',
      title: `${incidentTitleOf(delivery.bossId)} 解决了！贡献第 ${delivery.rank} 名`,
      text: `拿到 ${blocks === '' ? '' : `${blocks}、`}复用点 ×${delivery.points}`,
    });
  }
  return notices;
}
