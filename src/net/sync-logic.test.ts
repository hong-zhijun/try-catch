import { describe, expect, it } from 'vitest';
import { createRng } from '../core/rng';
import { newSave, type SaveV10 } from '../core/save';
import type { SaveGetResponse } from '../shared/api';
import { isSignificantChange, planInitial, planPoll, summarize, type SyncMeta } from './sync-logic';

const NOW = 1_764_300_000_000;
const USER = 7;
const OTHER = 8;

/** 一份只有开局精灵的存档（收藏 1 只）。 */
function fresh(): SaveV10 {
  return newSave(NOW, createRng(1));
}

/** 收藏 n 只的存档：复制开局那只。 */
function withCollection(count: number): SaveV10 {
  const base = fresh();
  const item = base.collection[0];
  const collection = Array.from({ length: count }, (_, i) => ({ ...item, uid: `u${i}` }));
  return { ...base, collection };
}

const CLOUD_EMPTY: SaveGetResponse = { rev: 0, save: null };
const cloudWith = (rev: number): SaveGetResponse => ({ rev, save: { version: 4 } });

function meta(ownerId: number | null, rev: number, dirty: boolean): SyncMeta {
  return { ownerId, rev, dirty };
}

describe('planInitial（S13、S14）', () => {
  describe('本地存档属于这个账号', () => {
    it('云端比本地新，本地没有没传的改动 → 直接用云端的', () => {
      expect(planInitial(meta(USER, 3, false), USER, fresh(), cloudWith(5))).toBe('use-cloud');
    });

    it('云端比本地新，本地有没传的改动 → 问', () => {
      expect(planInitial(meta(USER, 3, true), USER, fresh(), cloudWith(5))).toBe('ask');
    });

    it('版本一样，本地有没传的改动 → 上传本地；没有 → 不动', () => {
      expect(planInitial(meta(USER, 5, true), USER, fresh(), cloudWith(5))).toBe('upload-local');
      expect(planInitial(meta(USER, 5, false), USER, fresh(), cloudWith(5))).toBe('none');
    });

    it('云端版本比本地记录的还小（云端被重置过）→ 上传本地', () => {
      expect(planInitial(meta(USER, 9, false), USER, fresh(), cloudWith(2))).toBe('upload-local');
    });

    it('云端没有存档（上次上传没成功）→ 上传本地，不管 dirty', () => {
      expect(planInitial(meta(USER, 0, false), USER, fresh(), CLOUD_EMPTY)).toBe('upload-local');
    });
  });

  describe('无主存档（v0.1 / v0.2 玩出来的）', () => {
    it('云端没有存档 → 上传本地', () => {
      expect(planInitial(meta(null, 0, true), USER, fresh(), CLOUD_EMPTY)).toBe('upload-local');
    });

    it('云端有、本地收藏不超过 1 只（全新的）→ 用云端的', () => {
      expect(planInitial(meta(null, 0, true), USER, fresh(), cloudWith(4))).toBe('use-cloud');
    });

    it('云端有、本地收藏超过 1 只 → 问', () => {
      expect(planInitial(meta(null, 0, true), USER, withCollection(3), cloudWith(4))).toBe('ask');
    });
  });

  describe('本地存档属于别的账号（同一台浏览器换人登录）', () => {
    it('云端有 → 用云端的，不上传本地', () => {
      expect(planInitial(meta(OTHER, 2, true), USER, withCollection(5), cloudWith(4))).toBe(
        'use-cloud',
      );
    });

    it('云端没有 → 新建一份再上传', () => {
      expect(planInitial(meta(OTHER, 2, true), USER, withCollection(5), CLOUD_EMPTY)).toBe(
        'new-then-upload',
      );
    });
  });
});

describe('planPoll（S14）', () => {
  it('服务器版本不比本地新 → 不动', () => {
    expect(planPoll(meta(USER, 5, true), 5)).toBe('none');
    expect(planPoll(meta(USER, 5, false), 4)).toBe('none');
  });

  it('服务器版本更新，本地没有没传的改动 → 拉取', () => {
    expect(planPoll(meta(USER, 5, false), 6)).toBe('pull');
  });

  it('服务器版本更新，本地有没传的改动 → 问', () => {
    expect(planPoll(meta(USER, 5, true), 6)).toBe('ask');
  });
});

describe('isSignificantChange（S14）', () => {
  it('收藏、图鉴、队伍、事件任一引用变了 → 是', () => {
    const base = fresh();
    expect(isSignificantChange(base, { ...base, collection: [...base.collection] })).toBe(true);
    expect(isSignificantChange(base, { ...base, dex: { ...base.dex } })).toBe(true);
    expect(isSignificantChange(base, { ...base, team: [...base.team] })).toBe(true);
    expect(isSignificantChange(base, { ...base, events: [...base.events] })).toBe(true);
  });

  it('捕获块、复用点和道馆的变化也是要尽快传的（09 R28、10 G24）', () => {
    const base = fresh();
    expect(isSignificantChange(base, { ...base, supplies: { ...base.supplies } })).toBe(true);
    expect(isSignificantChange(base, { ...base, gym: { ...base.gym } })).toBe(true);
  });

  it('派遣的变化也是要尽快传的（11 文档 W43）', () => {
    const base = fresh();
    expect(isSignificantChange(base, { ...base, dispatch: { ...base.dispatch } })).toBe(true);
  });

  it('只有世界、日志、更新时间变了 → 不是', () => {
    const base = fresh();
    expect(isSignificantChange(base, { ...base, updatedAt: NOW + 1000 })).toBe(false);
    expect(
      isSignificantChange(base, { ...base, log: [{ at: NOW, text: 'x', tone: 'plain' }] }),
    ).toBe(false);
    expect(isSignificantChange(base, { ...base, world: { ...base.world } })).toBe(false);
  });

  it('同一个对象（引用没变）→ 不是', () => {
    const base = fresh();
    expect(isSignificantChange(base, base)).toBe(false);
  });
});

describe('summarize', () => {
  it('收藏只数、图鉴已捕获种数、最后更新时间', () => {
    const save = { ...withCollection(3), updatedAt: NOW + 9 };
    expect(summarize(save)).toEqual({
      collection: 3,
      caught: save.dex.caught.length,
      updatedAt: NOW + 9,
    });
  });
});
