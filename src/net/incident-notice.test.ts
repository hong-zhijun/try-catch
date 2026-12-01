import { describe, expect, it } from 'vitest';
import type { DeliveryOutcome } from '../core/delivery';
import type { IncidentDelivery } from '../core/incident';
import { createRng } from '../core/rng';
import { newSave } from '../core/save';
import { incidentBosses } from '../data/incident-config';
import type { KeyValueStorage } from '../state/storage';
import {
  INCIDENT_KEY,
  incidentRewardNoticesOf,
  incidentStartNoticeOf,
  readIncidentWatermark,
  writeIncidentWatermark,
} from './incident-notice';

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: (key) => data.get(key) ?? null,
    set: (key, value) => void data.set(key, value),
    remove: (key) => void data.delete(key),
  };
}

const boss = incidentBosses[0];

function outcome(applied: boolean): DeliveryOutcome {
  const delivery: IncidentDelivery = {
    id: 'incident-1-1',
    kind: 'incident',
    at: 0,
    incidentId: 1,
    bossId: boss.id,
    rank: 2,
    blocks: { runtime: 5, throwable: 2 },
    points: 40,
  };
  return { save: newSave(0, createRng(1)), delivery, evolved: null, received: null, applied };
}

describe('线上事故的提示', () => {
  it('水位按账号存：没有或者是别的账号的都按 0；坏了也按 0', () => {
    const storage = memoryStorage();
    expect(readIncidentWatermark(storage, 1)).toBe(0);
    writeIncidentWatermark(storage, 1, 3);
    expect(readIncidentWatermark(storage, 1)).toBe(3);
    expect(readIncidentWatermark(storage, 2)).toBe(0);
    storage.set(INCIDENT_KEY, '{坏了');
    expect(readIncidentWatermark(storage, 1)).toBe(0);
  });

  it('来了新事故：写事故名', () => {
    const notice = incidentStartNoticeOf({ id: 1, bossId: boss.id, maxHp: 100, damage: 0 });
    expect(notice).toMatchObject({ type: 'warn', title: `线上事故：${boss.title}` });
  });

  it('奖励到账：写名次和拿到了什么；没有真正应用的不提示', () => {
    expect(incidentRewardNoticesOf([outcome(true)])).toEqual([
      {
        type: 'success',
        title: `${boss.title} 解决了！贡献第 2 名`,
        text: '拿到 Runtime ×5、Throwable ×2、复用点 ×40',
      },
    ]);
    expect(incidentRewardNoticesOf([outcome(false)])).toEqual([]);
  });
});
