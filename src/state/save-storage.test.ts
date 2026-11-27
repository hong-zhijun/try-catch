import { describe, expect, it, vi } from 'vitest';
import { createRng } from '../core/rng';
import { newSave, SAVE_VERSION } from '../core/save';
import { defaultLoadout, skillsKnownAt } from '../core/stats';
import { createWorld } from '../core/world';
import { traitConfig } from '../data/traits';
import {
  LEGACY_COLLECTION_KEY,
  LEGACY_WORLD_KEY,
  loadSave,
  SAVE_KEY,
  writeSave,
} from './save-storage';
import type { KeyValueStorage } from './storage';

const NOW = new Date(2026, 10, 27, 11, 30).getTime();
const MIN = 60_000;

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

function rng() {
  return createRng(12);
}

describe('loadSave', () => {
  it('没有任何存档时返回新存档，但不写存储', () => {
    const storage = memoryStorage();
    const { save, migratedLegacy } = loadSave(storage, NOW, rng());

    expect(migratedLegacy).toBe(false);
    expect(save.collection).toHaveLength(1);
    expect(save.collection[0].location).toBe('starter');
    expect(storage.get(SAVE_KEY)).toBeNull();
  });

  it('有 tc.save 时按版本迁移并保留存档内容', () => {
    const storage = memoryStorage();
    const first = newSave(NOW, rng());
    storage.set(SAVE_KEY, JSON.stringify(first));

    const { save, migratedLegacy } = loadSave(storage, NOW + MIN, rng());
    expect(migratedLegacy).toBe(false);
    expect(save.playerId).toBe(first.playerId);
    expect(save.collection).toEqual(first.collection);
  });

  it('tc.save 坏了就当新存档，不抛错', () => {
    const storage = memoryStorage();
    storage.set(SAVE_KEY, '{不是 JSON');
    const { save } = loadSave(storage, NOW, rng());
    expect(save.collection).toHaveLength(1);
  });

  it('旧世界、日志和收集并进 tc.save，然后删掉旧键', () => {
    const storage = memoryStorage();
    const world = createWorld(NOW);
    world.locations.pantry.nextRefreshAt = NOW + 5 * MIN;
    storage.set(
      LEGACY_WORLD_KEY,
      JSON.stringify({
        version: 1,
        world,
        log: [{ at: NOW - MIN, text: 'caught: 警告虫 @工位区', tone: 'ok' }],
      }),
    );
    storage.set(
      LEGACY_COLLECTION_KEY,
      JSON.stringify({
        version: 1,
        items: [
          {
            uid: 'aaaaaaaaaaaa',
            creatureId: '001',
            level: 3,
            traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
            shiny: true,
            caughtAt: NOW - 30 * MIN,
            location: 'workspace',
          },
        ],
      }),
    );

    const onError = vi.fn();
    const { save, migratedLegacy } = loadSave(storage, NOW, rng(), onError);

    expect(migratedLegacy).toBe(true);
    expect(onError).not.toHaveBeenCalled();
    expect(save.collection).toHaveLength(2);
    expect(save.collection[1]).toMatchObject({
      creatureId: '001',
      exp: 0,
      stage: 'alpha',
      shiny: true,
      location: 'workspace',
    });
    expect(save.dex.seen).toEqual(['001', '030']);
    expect(save.dex.caught).toEqual(['001', '030']);
    expect(save.world.locations.pantry.nextRefreshAt).toBe(NOW + 5 * MIN);
    expect(save.log[0]).toMatchObject({ text: 'caught: 警告虫 @工位区' });
    expect(storage.get(LEGACY_WORLD_KEY)).toBeNull();
    expect(storage.get(LEGACY_COLLECTION_KEY)).toBeNull();
    expect(storage.get(SAVE_KEY)).not.toBeNull();
  });

  it('旧键里已删除的精灵编号会被跳过', () => {
    const storage = memoryStorage();
    storage.set(
      LEGACY_COLLECTION_KEY,
      JSON.stringify({
        version: 1,
        items: [
          {
            uid: 'bbbbbbbbbbbb',
            creatureId: '999',
            level: 3,
            traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
            shiny: false,
            caughtAt: NOW,
            location: 'workspace',
          },
        ],
      }),
    );

    const { save } = loadSave(storage, NOW, rng());
    expect(save.collection).toHaveLength(1);
    expect(save.dex.caught).toEqual(['030']);
  });

  it('迁移写入失败时保留旧键，下次还能再迁', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage: KeyValueStorage = {
      get: (key) => {
        if (key === LEGACY_COLLECTION_KEY) {
          return JSON.stringify({
            version: 1,
            items: [
              {
                uid: 'cccccccccccc',
                creatureId: '001',
                level: 3,
                traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
                shiny: false,
                caughtAt: NOW,
                location: 'workspace',
              },
            ],
          });
        }
        return null;
      },
      set: () => {
        throw new Error('quota exceeded');
      },
      remove: vi.fn(),
    };
    const onError = vi.fn();

    const { save, migratedLegacy } = loadSave(storage, NOW, rng(), onError);
    expect(migratedLegacy).toBe(true);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(save.collection).toHaveLength(2);
    expect(storage.remove).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('B4 存档 v1 → v2', () => {
  /** 旧版（B3 之前）的个体：没有 learned、loadout。 */
  function oldItem(
    uid: string,
    creatureId: string,
    level: number,
    caughtAt: number,
    location: string,
  ) {
    return {
      uid,
      creatureId,
      level,
      exp: 0,
      stage: 'alpha',
      traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
      shiny: false,
      caughtAt,
      location,
    };
  }

  it('B3 之前的 v1 统一存档读进来：个体补上技能字段，队伍是等级最高的 3 只', () => {
    const storage = memoryStorage();
    const base = newSave(NOW, rng());
    const raw = {
      version: 1,
      playerId: base.playerId,
      createdAt: NOW,
      updatedAt: NOW,
      collection: [
        oldItem(base.collection[0].uid, '030', 5, NOW, 'starter'),
        oldItem('aaaaaaaaaaaa', '015', 20, NOW + 1, 'workspace'),
        oldItem('bbbbbbbbbbbb', '001', 9, NOW + 2, 'workspace'),
        oldItem('cccccccccccc', '002', 30, NOW + 3, 'workspace'),
      ],
      dex: { seen: ['001', '002', '015', '030'], caught: ['001', '002', '015', '030'] },
      world: base.world,
      log: [],
      events: [],
    };
    storage.set(SAVE_KEY, JSON.stringify(raw));

    const { save, migratedLegacy } = loadSave(storage, NOW + MIN, rng());

    expect(migratedLegacy).toBe(false);
    expect(save.version).toBe(SAVE_VERSION);
    expect(save.playerId).toBe(base.playerId);
    // 30、20、9 级排前三；开局的 5 级蛋不在队伍里
    expect(save.team).toEqual(['cccccccccccc', 'aaaaaaaaaaaa', 'bbbbbbbbbbbb']);
    expect(save.collection).toHaveLength(4);
    // 3 → 4（B8）会给等级 ≥ 20 的补上编辑器技能（追加在 learned 末尾），出战技能不动
    const editorSkills: Record<string, string> = traitConfig.editorSkill;
    for (const item of save.collection) {
      const editorSkill = item.level >= 20 ? [editorSkills[item.traits.editor]] : [];
      expect(item.learned).toEqual([...skillsKnownAt(item.creatureId, item.level), ...editorSkill]);
      expect(item.loadout).toEqual(defaultLoadout(item.creatureId, item.level));
    }
  });

  it('旧键迁移后队伍是等级最高的 3 只，个体带上技能字段', () => {
    const storage = memoryStorage();
    storage.set(
      LEGACY_COLLECTION_KEY,
      JSON.stringify({
        version: 1,
        items: [
          {
            uid: 'aaaaaaaaaaaa',
            creatureId: '001',
            level: 3,
            traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
            shiny: false,
            caughtAt: NOW,
            location: 'workspace',
          },
          {
            uid: 'bbbbbbbbbbbb',
            creatureId: '015',
            level: 20,
            traits: { indent: 'tab', schedule: 'night', editor: 'Emacs' },
            shiny: false,
            caughtAt: NOW + 1,
            location: 'workspace',
          },
          {
            uid: 'cccccccccccc',
            creatureId: '002',
            level: 12,
            traits: { indent: 'tab', schedule: 'night', editor: 'Emacs' },
            shiny: false,
            caughtAt: NOW + 2,
            location: 'workspace',
          },
        ],
      }),
    );

    const { save } = loadSave(storage, NOW, rng());

    const starter = save.collection[0];
    expect(save.team).toEqual(['bbbbbbbbbbbb', 'cccccccccccc', starter.uid]);
    expect(save.collection[1]).toMatchObject({
      uid: 'aaaaaaaaaaaa',
      learned: skillsKnownAt('001', 3),
      loadout: defaultLoadout('001', 3),
    });
    expect(JSON.parse(storage.get(SAVE_KEY) ?? '{}')).toMatchObject({ version: SAVE_VERSION });
  });
});

describe('writeSave', () => {
  it('把存档写成 JSON 放进 tc.save', () => {
    const storage = memoryStorage();
    writeSave(storage, newSave(NOW, rng()));
    const raw = storage.get(SAVE_KEY);
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw ?? '{}')).toMatchObject({ version: SAVE_VERSION, collection: expect.any(Array) });
  });
});
