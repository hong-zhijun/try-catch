import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGameClock, createManualClock } from '../core/clock';
import { resolveTurn, startBattle, type BattleResult, type BattleState } from '../core/battle';
import { displayInfo } from '../core/specials';
import { battleWildSpecs } from '../core/twins';
import { creatures } from '../data/creatures';
import { locations } from '../data/locations';
import { spawnConfig } from '../data/spawn-config';
import { specialConfig } from '../data/special-config';
import type { LocationId } from '../data/types';
import type { Encounter } from '../core/world';
import { defaultLoadout, expGain, skillsKnownAt } from '../core/stats';
import { gymOpponents } from '../core/gym';
import { teamMembers } from './team';
import { createRng, type Rng } from '../core/rng';
import { newSave } from '../core/save';
import { createWorld, LOCATION_IDS } from '../core/world';
import { COLLECTION_KEY } from './collection';
import { createGameStore } from './game-store';
import { LEGACY_COLLECTION_KEY, LEGACY_WORLD_KEY, SAVE_KEY } from './save-storage';
import type { KeyValueStorage } from './storage';

function at(month: number, day: number, hour: number, minute = 0): number {
  return new Date(2026, month - 1, day, hour, minute).getTime();
}

const MIN = 60_000;

/** 刷新倒计时落在 base + 最短间隔 到 base + 最长间隔 之间。 */
function expectRefreshFrom(actual: number, base: number): void {
  expect(actual).toBeGreaterThanOrEqual(base + spawnConfig.refreshIntervalMs.min);
  expect(actual).toBeLessThanOrEqual(base + spawnConfig.refreshIntervalMs.max);
}
const WED_0930 = at(11, 25, 9, 30);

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

/** 用手动时钟（真实时间）和 1 倍速搭一个游戏状态。 */
function setup(
  start: number,
  storage: KeyValueStorage = memoryStorage(),
  onSaveError?: () => void,
) {
  const base = createManualClock(start);
  const clock = createGameClock(base);
  const store = createGameStore({ clock, rng: createRng(12), storage, onSaveError });
  return { base, store, storage };
}

/** 读存储里的统一存档。 */
function saved(storage: KeyValueStorage): Record<string, unknown> {
  const raw = storage.get(SAVE_KEY);
  expect(raw).not.toBeNull();
  return JSON.parse(raw ?? '{}') as Record<string, unknown>;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('统一存档', () => {
  it('新浏览器开局：Hello World 蛋已捕获，图鉴 1 / 34，第一次 tick 写入 tc.save', () => {
    const { store, storage } = setup(WED_0930);
    const state = store.getState();

    expect(state.save.collection).toHaveLength(1);
    expect(state.save.collection[0]).toMatchObject({
      creatureId: '030',
      level: 5,
      location: 'starter',
    });
    expect(state.save.dex.caught).toEqual(['030']);
    expect(storage.get(SAVE_KEY)).toBeNull();

    store.getState().tick();
    const raw = saved(storage);
    expect(raw).toMatchObject({ version: 10, playerId: expect.any(String), updatedAt: WED_0930 });
    expect(raw.collection).toHaveLength(1);
  });

  it('tick 刷出遭遇，世界和日志都写进 tc.save', () => {
    const { store, storage } = setup(WED_0930);
    store.getState().tick();

    expect(store.getState().save.world.locations.workspace.encounter).not.toBeNull();
    const raw = saved(storage);
    expect(raw.world).toMatchObject({ version: 1 });
    expect(raw.log).toEqual(store.getState().save.log);
  });

  it('快进 1 小时，未处理的遭遇离开，日志写 left: ??? @工位区', () => {
    const { store } = setup(WED_0930);
    store.getState().tick();
    store.getState().debug.advance(60 * MIN);

    const state = store.getState();
    expect(state.save.log.some((e) => e.text === 'left: ??? @工位区' && e.tone === 'plain')).toBe(
      true,
    );
    const workspace = state.save.world.locations.workspace;
    expect(workspace.encounter).toBeNull();
    expectRefreshFrom(workspace.nextRefreshAt, WED_0930 + 60 * MIN);
  });

  it('刷新页面（重新创建状态）后，世界、日志、收集都还在', () => {
    const storage = memoryStorage();
    const first = setup(WED_0930, storage);
    first.store.getState().tick();
    const before = first.store.getState().save;

    const reopened = setup(WED_0930 + 5 * MIN, storage);
    expect(reopened.store.getState().save.world).toEqual(before.world);
    expect(reopened.store.getState().save.collection).toEqual(before.collection);
    expect(reopened.store.getState().save.log).toEqual(before.log);
  });

  it('存档损坏时从新存档开始，不报错', () => {
    const storage = memoryStorage();
    storage.set(SAVE_KEY, '{不是 JSON');
    const { store } = setup(WED_0930, storage);
    const state = store.getState();
    expect(state.save.world.locations.workspace).toEqual({
      encounter: null,
      nextRefreshAt: WED_0930,
      empty: false,
    });
    expect(state.save.collection).toHaveLength(1);
    expect(state.save.log).toEqual([]);
  });

  it('每次变化更新 updatedAt', () => {
    const { store } = setup(WED_0930);
    store.getState().tick();
    expect(store.getState().save.updatedAt).toBe(WED_0930);

    store.getState().debug.advance(MIN);
    expect(store.getState().save.updatedAt).toBe(WED_0930 + MIN);
  });
});

describe('存档写入失败', () => {
  it('游戏照常运行，同一错误 10 秒内只报一次', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const onSaveError = vi.fn();
    const failing: KeyValueStorage = {
      get: () => null,
      set: () => {
        throw new Error('quota exceeded');
      },
      remove: () => undefined,
    };
    const { store } = setup(WED_0930, failing, onSaveError);

    expect(() => store.getState().tick()).not.toThrow();
    expect(store.getState().save.world.locations.workspace.encounter).not.toBeNull();
    expect(onSaveError).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalled();

    store.getState().tick();
    expect(onSaveError).toHaveBeenCalledTimes(1);

    store.getState().debug.advance(10 * MIN);
    expect(onSaveError).toHaveBeenCalledTimes(2);
  });
});

describe('M1/M2 旧键迁移', () => {
  it('旧世界、日志、收集并进 tc.save，旧键被删除', () => {
    const storage = memoryStorage();
    const world = createWorld(WED_0930);
    world.locations.pantry.nextRefreshAt = WED_0930 + 5 * MIN;
    storage.set(
      LEGACY_WORLD_KEY,
      JSON.stringify({
        version: 1,
        world,
        log: [{ at: WED_0930 - MIN, text: 'caught: 警告虫 @工位区', tone: 'ok' }],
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
            shiny: false,
            caughtAt: WED_0930 - 30 * MIN,
            location: 'workspace',
          },
        ],
      }),
    );

    const { store } = setup(WED_0930, storage);
    const save = store.getState().save;

    expect(save.world.locations.pantry.nextRefreshAt).toBe(WED_0930 + 5 * MIN);
    expect(save.log[0]).toMatchObject({ text: 'caught: 警告虫 @工位区' });
    expect(save.collection).toHaveLength(2);
    expect(save.collection[1]).toMatchObject({
      uid: 'aaaaaaaaaaaa',
      creatureId: '001',
      exp: 0,
      stage: 'alpha',
      location: 'workspace',
    });
    expect(save.dex.seen).toEqual(['001', '030']);
    expect(save.dex.caught).toEqual(['001', '030']);

    expect(storage.get(LEGACY_WORLD_KEY)).toBeNull();
    expect(storage.get(LEGACY_COLLECTION_KEY)).toBeNull();
    expect(saved(storage).collection).toHaveLength(2);
  });

  it('只有旧收集也能迁移，旧键被删除', () => {
    const storage = memoryStorage();
    storage.set(
      COLLECTION_KEY,
      JSON.stringify({
        version: 1,
        items: [
          {
            uid: 'bbbbbbbbbbbb',
            creatureId: '026',
            level: 8,
            traits: { indent: 'tab', schedule: 'night', editor: 'Emacs' },
            shiny: true,
            caughtAt: WED_0930 - 10 * MIN,
            location: 'pantry',
          },
        ],
      }),
    );

    const { store } = setup(WED_0930, storage);
    expect(store.getState().save.collection).toHaveLength(2);
    expect(store.getState().save.dex.caught).toEqual(['026', '030']);
    expect(storage.get(LEGACY_COLLECTION_KEY)).toBeNull();
  });
});

describe('捕捉与收集', () => {
  /** 刷出工位区的一只警告虫，返回状态。 */
  function withEncounter(start = WED_0930, storage?: KeyValueStorage) {
    const context = setup(start, storage);
    context.store.getState().tick();
    context.store.getState().debug.forceSpawn('workspace', '001');
    return context;
  }

  it('抓到：个体写进存档和图鉴，日志 caught，遭遇结束', () => {
    const { store, storage } = withEncounter();
    const before = store.getState().save.world.locations.workspace.encounter;
    expect(before).not.toBeNull();

    expect(store.getState().attempt('workspace', true)).toBe('caught');

    const state = store.getState();
    expect(state.save.collection).toHaveLength(2);
    expect(state.save.collection[1]).toMatchObject({
      creatureId: '001',
      level: before?.level,
      exp: 0,
      stage: 'alpha',
      shiny: before?.shiny,
      traits: before?.traits,
      caughtAt: WED_0930,
      location: 'workspace',
    });
    expect(state.save.dex.seen).toContain('001');
    expect(state.save.dex.caught).toContain('001');
    expect(state.save.log[0]).toMatchObject({ text: 'caught: 警告虫 @工位区', tone: 'ok' });
    expect(state.save.world.locations.workspace.encounter).toBeNull();
    expectRefreshFrom(state.save.world.locations.workspace.nextRefreshAt, WED_0930);
    expect(state.save.events.at(-1)).toMatchObject({
      type: 'caught',
      creatureId: '001',
      shiny: before?.shiny,
      location: 'workspace',
    });

    expect(saved(storage).collection).toHaveLength(2);
    expect(storage.get(COLLECTION_KEY)).toBeNull();
  });

  it('没中：只减剩余次数，遭遇还在，不写日志', () => {
    const { store } = withEncounter();
    const logBefore = store.getState().save.log.length;

    expect(store.getState().attempt('workspace', false)).toBe('miss');

    const state = store.getState();
    expect(state.save.world.locations.workspace.encounter?.attemptsLeft).toBe(2);
    expect(state.save.collection).toHaveLength(1);
    expect(state.save.log).toHaveLength(logBefore);
    expect(state.save.events).toHaveLength(0);
  });

  it('三次没中：精灵逃跑，日志 escaped，事件流水写入', () => {
    const { store } = withEncounter();
    expect(store.getState().attempt('workspace', false)).toBe('miss');
    expect(store.getState().attempt('workspace', false)).toBe('miss');
    expect(store.getState().attempt('workspace', false)).toBe('escaped');

    const state = store.getState();
    expect(state.save.log[0]).toMatchObject({ text: 'escaped: 警告虫 @工位区', tone: 'bad' });
    expect(state.save.world.locations.workspace.encounter).toBeNull();
    expect(state.save.collection).toHaveLength(1);
    expect(state.save.events.at(-1)).toMatchObject({ type: 'escaped', creatureId: '001' });
  });

  it('放走：日志 released，事件流水写入', () => {
    const { store } = withEncounter();
    store.getState().release('workspace');

    const state = store.getState();
    expect(state.save.log[0]).toMatchObject({ text: 'released: 警告虫 @工位区', tone: 'bad' });
    expect(state.save.world.locations.workspace.encounter).toBeNull();
    expect(state.save.events.at(-1)).toMatchObject({ type: 'released', creatureId: '001' });
  });

  it('没有遭遇时尝试和放走都不改变状态', () => {
    const { store } = setup(WED_0930);
    const before = store.getState().save;
    expect(store.getState().attempt('pantry', true)).toBe('miss');
    store.getState().release('pantry');
    expect(store.getState().save).toBe(before);
    expect(store.getState().save.collection).toHaveLength(1);
  });

  it('markSeen 记录遇到，已经记过时不重复写', () => {
    const { store } = setup(WED_0930);
    store.getState().markSeen('001');
    expect(store.getState().save.dex.seen).toEqual(['001', '030']);
    expect(store.getState().save.dex.caught).toEqual(['030']);

    const seen = store.getState().save;
    store.getState().markSeen('001');
    expect(store.getState().save).toBe(seen);
  });

  it('清空遭遇：所有地点的遭遇结束，不写日志', () => {
    const { store } = setup(WED_0930);
    store.getState().tick();
    const logBefore = store.getState().save.log.length;
    store.getState().debug.clearEncounters();
    for (const loc of LOCATION_IDS) {
      expect(store.getState().save.world.locations[loc].encounter).toBeNull();
    }
    expect(store.getState().save.log).toHaveLength(logBefore);
  });

  it('强制刷出：指定地点换成指定精灵，不检查时段', () => {
    const { store } = setup(WED_0930);
    store.getState().tick();
    store.getState().debug.forceSpawn('pantry', '033');
    expect(store.getState().save.world.locations.pantry.encounter?.creatureId).toBe('033');
  });

  it('日志最多 20 条', () => {
    const { store } = setup(WED_0930);
    store.getState().tick();
    for (let i = 0; i < 12; i++) {
      store.getState().debug.advance(60 * MIN);
    }
    expect(store.getState().save.log.length).toBe(20);
  });
});

describe('M4 特殊精灵', () => {
  it('海森堡虫：后台累计满 10 秒回来才现身，返回现身的地点', () => {
    const { base, store } = setup(WED_0930);
    store.getState().debug.forceSpawn('workspace', '004');
    expect(store.getState().save.world.locations.workspace.encounter?.hidden).toBe(true);

    expect(store.getState().pageVisibility(false)).toEqual([]);
    base.advance(4_000);
    expect(store.getState().pageVisibility(true)).toEqual([]);
    expect(store.getState().save.world.locations.workspace.encounter).toMatchObject({
      hidden: true,
      hiddenAccumMs: 4_000,
    });

    expect(store.getState().pageVisibility(false)).toEqual([]);
    base.advance(6_000);
    expect(store.getState().pageVisibility(true)).toEqual([
      { location: 'workspace', creatureId: '004' },
    ]);
    const encounter = store.getState().save.world.locations.workspace.encounter;
    expect(encounter?.hidden).toBe(false);
    expect(encounter?.hiddenAccumMs).toBe(10_000);
    expect(encounter?.hiddenSince).toBeUndefined();
  });

  it('海森堡虫：页面一直可见时不会现身', () => {
    const { store } = setup(WED_0930);
    store.getState().debug.forceSpawn('workspace', '004');
    for (let i = 0; i < 12; i++) {
      expect(store.getState().pageVisibility(true)).toEqual([]);
    }
    expect(store.getState().save.world.locations.workspace.encounter?.hidden).toBe(true);
  });

  it('滴答姆满 30 分钟变成溢出姆，日志写 overflow', () => {
    const { store } = setup(WED_0930);
    store.getState().debug.forceSpawn('server-room', '006');
    store.getState().debug.advance(30 * MIN);

    const encounter = store.getState().save.world.locations['server-room'].encounter;
    expect(encounter?.creatureId).toBe('007');
    expect(encounter?.origin).toBe('006');
    expect(
      store
        .getState()
        .save.log.some(
          (entry) => entry.text === 'overflow: 滴答姆 → 溢出姆 @机房' && entry.tone === 'bad',
        ),
    ).toBe(true);
  });

  it('空指针抓到后日志仍写 caught: null', () => {
    const { store } = setup(WED_0930);
    store.getState().debug.forceSpawn('pantry', '010');
    expect(store.getState().attempt('pantry', true)).toBe('caught');
    expect(store.getState().save.log[0]).toMatchObject({
      text: 'caught: null @茶水间',
      tone: 'ok',
    });
    expect(store.getState().save.dex.caught).toContain('010');
  });

  it('空指针抓到之后，再放走一只同种精灵日志写真实名称', () => {
    const { store } = setup(WED_0930);
    store.getState().debug.forceSpawn('pantry', '010');
    expect(store.getState().attempt('pantry', true)).toBe('caught');

    store.getState().debug.forceSpawn('pantry', '010');
    store.getState().release('pantry');
    expect(store.getState().save.log[0]).toMatchObject({
      text: 'released: 空指针 @茶水间',
      tone: 'bad',
    });
  });
});

describe('闪光与重置', () => {
  it('下一只闪光：强制刷出用掉开关，遭遇为闪光', () => {
    const { store } = setup(WED_0930);
    store.getState().debug.setNextShiny(true);
    store.getState().debug.forceSpawn('workspace', '001');

    expect(store.getState().nextShiny).toBe(false);
    expect(store.getState().save.world.locations.workspace.encounter?.shiny).toBe(true);
  });

  it('下一只闪光：自然刷新只用一次，本轮其他遭遇不是闪光', () => {
    const { store } = setup(WED_0930);
    store.getState().debug.setNextShiny(true);
    store.getState().tick();

    const encounters = LOCATION_IDS.map(
      (loc) => store.getState().save.world.locations[loc].encounter,
    ).filter((encounter) => encounter !== null);
    expect(encounters.filter((encounter) => encounter.shiny)).toHaveLength(1);
    expect(store.getState().nextShiny).toBe(false);
  });

  it('重置存档回到初始状态并写入 tc.save', () => {
    const { store, storage } = setup(WED_0930);
    store.getState().tick();
    store.getState().debug.forceSpawn('workspace', '001');
    store.getState().attempt('workspace', true);
    store.getState().debug.setNextShiny(true);

    store.getState().debug.resetSave();

    const state = store.getState();
    expect(state.nextShiny).toBe(false);
    expect(state.save.collection).toHaveLength(1);
    expect(state.save.collection[0].location).toBe('starter');
    expect(state.save.dex).toEqual({ seen: ['030'], caught: ['030'], bestStage: { '030': 'alpha' } });
    expect(state.save.log).toEqual([]);
    expect(state.save.events).toEqual([]);
    expect(saved(storage).collection).toHaveLength(1);
  });
});

describe('战斗状态（B3）与成长（B4）', () => {
  /** 工位区刷出一只警告虫（001）。 */
  function withWarning(start = WED_0930) {
    const context = setup(start);
    context.store.getState().debug.forceSpawn('workspace', '001');
    return context;
  }

  /**
   * 开一场战斗的结算状态：我方是开战时存档里的队伍，野生是 001 Lv.5，结果直接定好。
   * finishBattle 只用其中的 result 和我方成员，所以不用真的打。
   */
  function fightWith(
    store: ReturnType<typeof setup>['store'],
    result: BattleResult,
    wild = { creatureId: '001', level: 5 },
  ): BattleState {
    const traits = { indent: 'space' as const, schedule: 'early' as const, editor: 'Vim' };
    const started = startBattle(
      teamMembers(store.getState().save),
      [{ ...wild, traits }],
      3,
      store.getState().now,
      createRng(1),
    );
    // 打倒或抓到的那只记在 wildDone 里，经验按它算（B8）
    const won = result === 'win' || result === 'caught';
    const wildDone = won
      ? [{ creatureId: wild.creatureId, level: wild.level, traits, captured: result === 'caught' }]
      : [];
    return { ...started, result, wildDone };
  }

  it('战斗中的遭遇不按 60 分钟超时；没有战斗时同样的时间后会离开', () => {
    const fighting = withWarning();
    fighting.store.getState().beginBattle('workspace');
    expect(fighting.store.getState().battling).toBe('workspace');
    // 超过 60 分钟但还没到下一次刷新（70 分钟），刷新不会干扰判断
    fighting.base.advance(61 * MIN);
    fighting.store.getState().tick();
    const during = fighting.store.getState().save;
    expect(during.world.locations.workspace.encounter?.creatureId).toBe('001');
    expect(during.log.some((entry) => entry.text.startsWith('left:'))).toBe(false);

    const idle = withWarning();
    idle.base.advance(61 * MIN);
    idle.store.getState().tick();
    expect(idle.store.getState().save.world.locations.workspace.encounter).toBeNull();
  });

  it('胜利：遭遇以 defeated 结束，日志写 defeated，战斗状态复位，不抓到', () => {
    const { store } = withWarning();
    store.getState().beginBattle('workspace');
    store.getState().finishBattle('workspace', 'win', fightWith(store, 'win'));

    const state = store.getState();
    expect(state.battling).toBeNull();
    expect(state.save.world.locations.workspace).toEqual({
      encounter: null,
      nextRefreshAt: expect.any(Number),
      empty: false,
    });
    expectRefreshFrom(state.save.world.locations.workspace.nextRefreshAt, WED_0930);
    expect(state.save.log[0]).toMatchObject({ text: 'defeated: 警告虫 @工位区', tone: 'plain' });
    expect(state.save.collection).toHaveLength(1);
  });

  it('胜利时名字用 displayInfo：空指针显示 null', () => {
    const { store } = setup(WED_0930);
    store.getState().debug.forceSpawn('pantry', '010');
    store.getState().beginBattle('pantry');
    const fight = fightWith(store, 'win', { creatureId: '010', level: 5 });
    store.getState().finishBattle('pantry', 'win', fight);
    expect(store.getState().save.log[0]).toMatchObject({
      text: 'defeated: null @茶水间',
      tone: 'plain',
    });
  });

  it('输了或超时：遭遇离开（left），战斗状态复位，没有成长', () => {
    for (const result of ['lose', 'timeout'] as const) {
      const { store } = withWarning();
      const before = store.getState().save.collection;
      store.getState().beginBattle('workspace');
      const reports = store.getState().finishBattle('workspace', result, fightWith(store, result));
      expect(reports).toEqual([]);
      expect(store.getState().battling).toBeNull();
      expect(store.getState().save.world.locations.workspace.encounter).toBeNull();
      expect(store.getState().save.collection).toEqual(before);
      expect(store.getState().save.log[0]).toMatchObject({
        text: 'left: ??? @工位区',
        tone: 'plain',
      });
    }
  });

  it('逃跑：和放走一样，日志 released，事件流水写入', () => {
    const { store } = withWarning();
    store.getState().beginBattle('workspace');
    store.getState().finishBattle('workspace', 'fled', fightWith(store, 'fled'));

    const state = store.getState();
    expect(state.battling).toBeNull();
    expect(state.save.world.locations.workspace.encounter).toBeNull();
    expect(state.save.log[0]).toMatchObject({ text: 'released: 警告虫 @工位区', tone: 'bad' });
    expect(state.save.events.at(-1)).toMatchObject({ type: 'released', creatureId: '001' });
  });

  it('战斗中抓到：遭遇已由 attempt 结束；经验只给上场的队员，抓到的新个体不拿经验', () => {
    const { store } = withWarning();
    store.getState().beginBattle('workspace');
    // 开战时队伍只有开局的蛋，抓到的个体是开战之后才进来的
    const fight = fightWith(store, 'caught');
    expect(store.getState().attempt('workspace', true)).toBe('caught');

    const reports = store.getState().finishBattle('workspace', 'caught', fight);
    const state = store.getState();
    expect(state.battling).toBeNull();
    expect(state.save.collection).toHaveLength(2);
    expect(reports.map((report) => report.uid)).toEqual([state.save.collection[0].uid]);
    expect(reports[0].expGained).toBe(expGain('001', 5));
    expect(state.save.collection[1]).toMatchObject({ creatureId: '001', exp: 0, level: 5 });
    expect(state.save.collection[0].level).toBe(5 + reports[0].levelsGained.length);
  });

  it('战斗中捕捉机会用完：遭遇已由 attempt 逃跑，finishBattle(escaped) 不改存档', () => {
    const { store } = withWarning();
    store.getState().beginBattle('workspace');
    const fight = fightWith(store, 'escaped');
    expect(store.getState().attempt('workspace', false)).toBe('miss');
    expect(store.getState().attempt('workspace', false)).toBe('miss');
    expect(store.getState().attempt('workspace', false)).toBe('escaped');

    const before = store.getState().save;
    expect(store.getState().finishBattle('workspace', 'escaped', fight)).toEqual([]);
    expect(store.getState().save).toBe(before);
    expect(store.getState().battling).toBeNull();
  });

  it('胜利：队伍成员拿到经验（报告和存档一致），升级时等级跟着涨', () => {
    const { store } = withWarning();
    const member = store.getState().save.collection[0];
    store.getState().beginBattle('workspace');
    const fight = fightWith(store, 'win', { creatureId: '001', level: 30 });

    const reports = store.getState().finishBattle('workspace', 'win', fight);

    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ uid: member.uid, expGained: expGain('001', 30) });
    const after = store.getState().save.collection[0];
    expect(after.level).toBe(member.level + reports[0].levelsGained.length);
    expect(after.level).toBeGreaterThanOrEqual(member.level);
  });

  it('周五下午赢一场：缺陷甲 Lv.36 进化成事故龙，图鉴记为已捕获，日志写 evolved', () => {
    const { store } = setup(at(11, 27, 13));
    store.getState().debug.forceSpawn('workspace', '002');
    expect(store.getState().attempt('workspace', true)).toBe('caught');
    store.getState().debug.setCollectionLevel(36);
    const caught = store.getState().save.collection[1];
    // 只让缺陷甲上场，好看清它的结果
    store.getState().setTeam([caught.uid]);

    store.getState().debug.forceSpawn('workspace', '001');
    store.getState().beginBattle('workspace');
    const fight = fightWith(store, 'win');
    const reports = store.getState().finishBattle('workspace', 'win', fight);

    const state = store.getState();
    expect(reports[0]).toMatchObject({ uid: caught.uid, evolvedFrom: '002', evolvedTo: '003' });
    expect(state.save.collection[1].creatureId).toBe('003');
    expect(state.save.dex.caught).toContain('003');
    expect(state.save.log[0]).toMatchObject({ text: 'evolved: 缺陷甲 → 事故龙', tone: 'ok' });
    expect(state.save.log[1]).toMatchObject({ text: 'defeated: 警告虫 @工位区', tone: 'plain' });
    expect(state.save.events.at(-1)).toMatchObject({ type: 'evolved', creatureId: '003' });
  });

  it('周四赢一场：缺陷甲不进化（附加条件没满足），队伍仍是它', () => {
    const { store } = setup(at(11, 26, 13));
    store.getState().debug.forceSpawn('workspace', '002');
    expect(store.getState().attempt('workspace', true)).toBe('caught');
    store.getState().debug.setCollectionLevel(36);
    const caught = store.getState().save.collection[1];
    store.getState().setTeam([caught.uid]);

    store.getState().debug.forceSpawn('workspace', '001');
    store.getState().beginBattle('workspace');
    const reports = store.getState().finishBattle('workspace', 'win', fightWith(store, 'win'));

    expect(reports[0].evolvedTo).toBeNull();
    expect(store.getState().save.collection[1].creatureId).toBe('002');
    expect(store.getState().save.log.some((entry) => entry.text.startsWith('evolved:'))).toBe(
      false,
    );
  });

  it('cancelBattle：只解除冻结，遭遇保留', () => {
    const { store } = withWarning();
    store.getState().beginBattle('workspace');
    const before = store.getState().save;
    store.getState().cancelBattle();
    expect(store.getState().battling).toBeNull();
    expect(store.getState().save).toBe(before);
  });

  it('调试：我方全部设为指定等级，经验清零，限制在 1 到 60 之间', () => {
    const { store } = withWarning();
    store.getState().attempt('workspace', true);
    const levels = () => store.getState().save.collection.map((item) => item.level);

    store.getState().debug.setCollectionLevel(30);
    expect(levels()).toEqual([30, 30]);
    expect(store.getState().save.collection.every((item) => item.exp === 0)).toBe(true);

    store.getState().debug.setCollectionLevel(99);
    expect(levels()).toEqual([60, 60]);
    store.getState().debug.setCollectionLevel(0);
    expect(levels()).toEqual([1, 1]);

    const before = store.getState().save;
    store.getState().debug.setCollectionLevel(Number.NaN);
    expect(store.getState().save).toBe(before);
  });

  it('调试：设等级时中间经过的等级学会的技能也补上（learnForLevels）', () => {
    const { store } = setup(WED_0930);
    const starter = store.getState().save.collection[0];
    store.getState().debug.setCollectionLevel(30);
    const after = store.getState().save.collection[0];
    // 越过 Lv.20 时，编辑器技能也按学习顺序补上（B8），所以用带个体差异的学习表算
    expect(after.learned).toEqual(skillsKnownAt(starter.creatureId, 30, starter.traits));
    expect(after.loadout).toEqual(defaultLoadout(starter.creatureId, 30, starter.traits));
  });

  it('调试：队伍第一只加经验，不算战斗胜利，所以周五下午的附加条件进化不触发', () => {
    const { store } = setup(at(11, 27, 13));
    store.getState().debug.forceSpawn('workspace', '002');
    store.getState().attempt('workspace', true);
    store.getState().debug.setCollectionLevel(36);
    const caught = store.getState().save.collection[1];
    store.getState().setTeam([caught.uid]);

    // Lv.36 的 alpha 已经超过 alpha 的上限 20，不再获得经验（B5）
    const reports = store.getState().debug.giveExp(50);
    expect(reports[0]).toMatchObject({ uid: caught.uid, expGained: 0, evolvedTo: null });
    expect(store.getState().save.collection[1].creatureId).toBe('002');
  });

  it('调试：队伍第一只加经验到 15 级，没有附加条件的进化照常发生', () => {
    const { store } = setup(WED_0930);
    const starter = store.getState().save.collection[0];
    const reports = store.getState().debug.giveExp(10_000);
    expect(reports[0]).toMatchObject({ uid: starter.uid, evolvedFrom: '030', evolvedTo: '031' });
    expect(store.getState().save.collection[0].creatureId).toBe('031');
    expect(store.getState().save.dex.caught).toContain('031');
  });

  it('调试：队伍为空或给的数不对时什么都不做', () => {
    const { store } = setup(WED_0930);
    const before = store.getState().save;
    expect(store.getState().debug.giveExp(0)).toEqual([]);
    expect(store.getState().debug.giveExp(Number.NaN)).toEqual([]);
    expect(store.getState().save).toBe(before);
    store.getState().setTeam([]);
    expect(store.getState().debug.giveExp(100)).toEqual([]);
  });

  it('setTeam：按给定顺序替换队伍并存档；不合法的忽略', () => {
    const { store, storage } = withWarning();
    store.getState().attempt('workspace', true);
    const [starter, caught] = store.getState().save.collection;

    store.getState().setTeam([caught.uid, starter.uid]);
    expect(store.getState().save.team).toEqual([caught.uid, starter.uid]);
    expect(saved(storage).team).toEqual([caught.uid, starter.uid]);

    const before = store.getState().save;
    store.getState().setTeam(['zzzzzzzzzzzz']);
    store.getState().setTeam([starter.uid, starter.uid]);
    expect(store.getState().save).toBe(before);
  });

  it('setDefense（C3，S17）：整份换防守队并存档，不改出战队伍；不合法的忽略', () => {
    const { store, storage } = withWarning();
    store.getState().attempt('workspace', true);
    const [starter, caught] = store.getState().save.collection;
    expect(store.getState().save.defense).toEqual([starter.uid]);

    store.getState().setDefense([caught.uid]);
    expect(store.getState().save.defense).toEqual([caught.uid]);
    expect(store.getState().save.team).toEqual([starter.uid, caught.uid]);
    expect(saved(storage).defense).toEqual([caught.uid]);

    const before = store.getState().save;
    store.getState().setDefense(['zzzzzzzzzzzz']);
    store.getState().setDefense([starter.uid, starter.uid]);
    expect(store.getState().save).toBe(before);
  });

  it('setLoadout：换成学会的技能并存档；没学会或数量不对的忽略', () => {
    const { store, storage } = setup(WED_0930);
    const starter = store.getState().save.collection[0];
    const picked = starter.learned.slice(0, 2);

    store.getState().setLoadout(starter.uid, picked);
    expect(store.getState().save.collection[0].loadout).toEqual(picked);
    expect(saved(storage).collection).toMatchObject([{ loadout: picked }]);

    const before = store.getState().save;
    store.getState().setLoadout(starter.uid, ['stack-refactor']);
    store.getState().setLoadout(starter.uid, []);
    store.getState().setLoadout('zzzzzzzzzzzz', picked);
    expect(store.getState().save).toBe(before);
  });

  it('抓到的个体在队伍不满时自动上阵（D27）', () => {
    const { store } = withWarning();
    store.getState().attempt('workspace', true);
    const [starter, caught] = store.getState().save.collection;
    expect(store.getState().save.team).toEqual([starter.uid, caught.uid]);
  });
});

describe('合并分支与复制（B5）', () => {
  it('复制队伍第一只：同种、Lv.5、alpha、不闪光、不进队伍，最多 10 只', () => {
    const { store } = setup(WED_0930);
    const starter = store.getState().save.collection[0];

    store.getState().debug.cloneTeamLeader(3);
    const { save } = store.getState();
    expect(save.collection).toHaveLength(4);
    expect(save.team).toEqual([starter.uid]);
    for (const copy of save.collection.slice(1)) {
      expect(copy).toMatchObject({
        creatureId: starter.creatureId,
        level: 5,
        stage: 'alpha',
        shiny: false,
        location: 'starter',
      });
    }

    store.getState().debug.cloneTeamLeader(50);
    expect(store.getState().save.collection).toHaveLength(14);
  });

  it('合并分支：目标升一阶、材料从收藏里消失，存档和日志写进去', () => {
    const { store, storage } = setup(WED_0930);
    const starter = store.getState().save.collection[0];
    store.getState().debug.cloneTeamLeader(1);
    const material = store.getState().save.collection[1];

    store.getState().mergeBranch(starter.uid, [material.uid]);

    const { save } = store.getState();
    expect(save.collection.map((item) => item.uid)).toEqual([starter.uid]);
    expect(save.collection[0].stage).toBe('beta');
    expect(save.dex.bestStage[starter.creatureId]).toBe('beta');
    expect(save.log[0].text).toMatch(/^merged: .+ → v0\.5-beta$/);
    expect(saved(storage).collection).toMatchObject([{ uid: starter.uid, stage: 'beta' }]);
  });

  it('合并分支的材料不合法时抛错，存档不变', () => {
    const { store } = setup(WED_0930);
    const starter = store.getState().save.collection[0];
    store.getState().debug.cloneTeamLeader(2);
    const before = store.getState().save;

    expect(() => store.getState().mergeBranch(starter.uid, [])).toThrow();
    expect(() => store.getState().mergeBranch(starter.uid, ['zzzzzzzzzzzz'])).toThrow();
    expect(store.getState().save).toBe(before);
  });
});

describe('竞态双子（B8）', () => {
  /** 工位区的当前遭遇；没有就抛错，免得测试里悄悄拿到 null。 */
  function encOf(store: ReturnType<typeof setup>['store']): Encounter {
    const found = store.getState().save.world.locations.workspace.encounter;
    if (found === null) throw new Error('工位区没有遭遇');
    return found;
  }

  /** 工位区刷出一只竞态双子（两只都在）。 */
  function withTwins() {
    const h = setup(at(11, 25, 10, 0));
    h.store.getState().debug.forceSpawn('workspace', '005');
    return h;
  }

  const other = (schedule: string) => (schedule === 'early' ? 'night' : 'early');

  it('直接抓到第一只：遭遇还在、只剩一只、捕捉机会重置，另一只的作息和先抓的相反；第二只抓到后遭遇结束', () => {
    const { store } = withTwins();
    const first = encOf(store);
    expect(first.twins).toEqual({ left: 2 });

    expect(store.getState().attempt('workspace', true)).toBe('caught');
    const remaining = encOf(store);
    expect(remaining.twins).toEqual({ left: 1, firstSchedule: first.traits.schedule });
    expect(remaining.traits.schedule).toBe(other(first.traits.schedule));
    expect(remaining.attemptsLeft).toBe(spawnConfig.attempts);
    expect(store.getState().save.log[0].text).toContain('caught: 竞态双子');

    expect(store.getState().attempt('workspace', true)).toBe('caught');
    expect(store.getState().save.world.locations.workspace.encounter).toBeNull();

    const caught = store.getState().save.collection.filter((item) => item.creatureId === '005');
    expect(caught).toHaveLength(2);
    expect(caught.map((item) => item.traits.schedule).sort()).toEqual(['early', 'night']);
  });

  it('双子没抓到：剩余次数减一，遭遇还在；机会用完两只一起跑掉', () => {
    const { store } = withTwins();
    expect(store.getState().attempt('workspace', false)).toBe('miss');
    expect(encOf(store).attemptsLeft).toBe(spawnConfig.attempts - 1);
    expect(encOf(store).twins).toEqual({ left: 2 });
    store.getState().attempt('workspace', false);
    expect(store.getState().attempt('workspace', false)).toBe('escaped');
    expect(store.getState().save.world.locations.workspace.encounter).toBeNull();
    expect(store.getState().save.collection).toHaveLength(1);
  });

  it('战斗中抓到在场的那只（替补接着上场）：入库，遭遇换成替补、只剩一只，捕捉机会重置，战斗不结束', () => {
    const { store } = withTwins();
    const enc = encOf(store);
    const member = teamMembers(store.getState().save);
    const rng = createRng(4);
    const started = startBattle(member, battleWildSpecs(enc, '竞态双子', rng), enc.attemptsLeft, store.getState().now, rng);

    const turn = resolveTurn(started, { kind: 'capture', hit: true }, rng);
    store.getState().battleCapture('workspace', true, turn.state);
    expect(turn.state.result).toBeNull();
    expect(store.getState().save.collection.filter((item) => item.creatureId === '005')).toHaveLength(1);
    expect(encOf(store).attemptsLeft).toBe(spawnConfig.attempts);
    expect(encOf(store).twins).toEqual({ left: 1, firstSchedule: enc.traits.schedule });
    // 遭遇立刻换成替补（不等画面播完），作息是相反的那只
    expect(encOf(store).traits).toEqual(turn.state.wild.traits);
    expect(encOf(store).traits.schedule).toBe(other(enc.traits.schedule));

    // 画面里替补站到野生的位置时再同步一次：结果不变
    store.getState().battleWildSwitch('workspace', turn.state.wild);
    expect(encOf(store).traits).toEqual(turn.state.wild.traits);
    expect(encOf(store).twins).toEqual({ left: 1, firstSchedule: enc.traits.schedule });
  });

  it('战斗中抓到在场的那只，没有替补：遭遇结束（caught）', () => {
    const { store } = setup(at(11, 25, 10, 0));
    store.getState().debug.forceSpawn('workspace', '001');
    const enc = encOf(store);
    const rng = createRng(4);
    const started = startBattle(teamMembers(store.getState().save), [{ creatureId: '001', level: enc.level, traits: enc.traits }], enc.attemptsLeft, store.getState().now, rng);
    const turn = resolveTurn(started, { kind: 'capture', hit: true }, rng);
    store.getState().battleCapture('workspace', true, turn.state);
    expect(store.getState().save.world.locations.workspace.encounter).toBeNull();
    expect(store.getState().save.collection).toHaveLength(2);
  });

  it('战斗中没中：只减剩余次数；最后一次没中：遭遇结束（escaped）', () => {
    const { store } = setup(at(11, 25, 10, 0));
    store.getState().debug.forceSpawn('workspace', '001');
    const enc = encOf(store);
    const rng = createRng(4);
    const started = startBattle(teamMembers(store.getState().save), [{ creatureId: '001', level: enc.level, traits: enc.traits }], enc.attemptsLeft, store.getState().now, rng);
    const miss = resolveTurn(started, { kind: 'capture', hit: false }, rng);
    store.getState().battleCapture('workspace', false, miss.state);
    expect(encOf(store).attemptsLeft).toBe(spawnConfig.attempts - 1);

    const last = { ...miss.state, attemptsLeft: 1 };
    const escaped = resolveTurn(last, { kind: 'capture', hit: false }, rng);
    store.getState().battleCapture('workspace', false, escaped.state);
    expect(store.getState().save.world.locations.workspace.encounter).toBeNull();
  });
});

describe('loadSave（C2 3.4）', () => {
  it('整份换掉存档，写进本地存储，清空已看遭遇和闪光', () => {
    const { store, storage } = setup(WED_0930);
    store.getState().debug.setNextShiny(true);
    const cloud = newSave(WED_0930, createRng(21));
    store.getState().loadSave(JSON.parse(JSON.stringify(cloud)));

    expect(store.getState().save.playerId).toBe(cloud.playerId);
    expect(store.getState().nextShiny).toBe(false);
    expect(store.getState().viewedEncounterIds).toEqual([]);
    expect(saved(storage).playerId).toBe(cloud.playerId);
  });

  it('坏的存档按 migrate 的规则返回新存档', () => {
    const { store } = setup(WED_0930);
    store.getState().loadSave('不是存档');
    expect(store.getState().save.collection).toHaveLength(1);
    expect(store.getState().save.collection[0].location).toBe('starter');
  });
});

describe('applyDeliveries（C4，S16）', () => {
  it('照单应用：拿走开局的蛋、得到一只警告虫，存档一次写入；同一张单再来不再应用', () => {
    const { store, storage } = setup(WED_0930);
    const starter = store.getState().save.collection[0];
    const incoming = {
      uid: 'gggggggggggg',
      creatureId: '001',
      level: 9,
      exp: 0,
      stage: 'alpha' as const,
      traits: { indent: 'tab' as const, schedule: 'night' as const, editor: 'Emacs' },
      shiny: false,
      caughtAt: WED_0930,
      location: 'pantry' as const,
      reviewed: false,
      learned: skillsKnownAt('001', 9),
      loadout: defaultLoadout('001', 9),
    };
    const delivery = { id: 'd-1', kind: 'trade' as const, at: WED_0930, remove: starter.uid, add: incoming, from: '乙' };

    const first = store.getState().applyDeliveries([delivery]);
    expect(first.map((outcome) => outcome.applied)).toEqual([true]);
    const save = store.getState().save;
    expect(save.collection.map((item) => item.uid)).toEqual(['gggggggggggg']);
    expect(save.collection[0].received).toEqual({ from: '乙', at: WED_0930 });
    expect(save.appliedDeliveries).toEqual(['d-1']);
    expect(saved(storage)).toMatchObject({ appliedDeliveries: ['d-1'] });

    const again = store.getState().applyDeliveries([delivery]);
    expect(again.map((outcome) => outcome.applied)).toEqual([false]);
    expect(store.getState().save).toBe(save);
  });
});

describe('地图区域（E1）', () => {
  it('开局只有 3F 刷新，还没开放的区域没有遭遇', () => {
    const { store } = setup(WED_0930);
    store.getState().tick();
    const { world } = store.getState().save;
    for (const location of ['editor', 'cache', 'monolith-core'] as const) {
      expect(world.locations[location].encounter).toBeNull();
      expect(world.locations[location].empty).toBe(false);
    }
    const workspace = world.locations.workspace;
    expect(workspace.encounter !== null || workspace.empty).toBe(true);
  });

  it('图鉴凑够门槛：区域进入通知，日志写「新区域开放」；解锁后第一次推进就刷新', () => {
    const { store } = setup(WED_0930);
    store.getState().tick();
    store.getState().debug.markAllCaught();

    expect(store.getState().save.dex.caught).toHaveLength(creatures.length);
    expect(store.getState().unlockedNotice).toEqual(
      expect.arrayContaining(['ide', 'browser', 'cloud', 'startup']),
    );
    expect(store.getState().unlockedNotice).not.toContain('floor-3');
    const notice = store.getState().save.log.find((entry) => entry.text === '新区域开放：IDE 内部');
    expect(notice?.tone).toBe('ok');

    store.getState().tick();
    const editor = store.getState().save.world.locations.editor;
    expect(editor.encounter !== null || editor.empty).toBe(true);
  });

  it('dismissUnlockNotice 只去掉指定的区域，其余的留着', () => {
    const { store } = setup(WED_0930);
    store.getState().debug.markAllCaught();
    const before = store.getState().unlockedNotice;
    store.getState().dismissUnlockNotice(['ide']);
    expect(store.getState().unlockedNotice).toEqual(before.filter((id) => id !== 'ide'));
  });

  it('图鉴已捕获种数没有增加时，不记通知也不写「新区域开放」', () => {
    const { store } = setup(WED_0930);
    const logBefore = store.getState().save.log;
    store.getState().markSeen('001');
    expect(store.getState().unlockedNotice).toEqual([]);
    expect(store.getState().save.log).toEqual(logBefore);
  });
});

describe('捕获块（09 文档）', () => {
  it('接住才扣：抓到和挣脱扣一个，没打中不扣；不限量的不扣', () => {
    const { store } = setup(WED_0930);
    const runtime = () => store.getState().save.supplies.blocks.runtime;
    const start = runtime();
    store.getState().debug.forceSpawn('workspace', '001');
    store.getState().attempt('workspace', false, null);
    expect(runtime()).toBe(start);
    store.getState().attempt('workspace', false, 'runtime');
    expect(runtime()).toBe(start - 1);
    store.getState().attempt('workspace', true, 'runtime');
    expect(runtime()).toBe(start - 2);
    expect(store.getState().save.supplies.blocks.typo).toBe(0);
  });

  it('领用：一天一次，写进存档', () => {
    const { store, storage } = setup(WED_0930);
    const report = store.getState().claimSupplies();
    expect(report?.days).toBe(1);
    expect(store.getState().claimSupplies()).toBeNull();
    const raw = saved(storage) as { supplies: { streak: number } };
    expect(raw.supplies.streak).toBe(1);
  });

  it('归档换复用点，再兑换捕获块', () => {
    const { store } = setup(WED_0930);
    store.getState().debug.cloneTeamLeader(3);
    const egg = store.getState().save.collection[0];
    const copies = store
      .getState()
      .save.collection.filter((item) => item.uid !== egg.uid)
      .map((item) => item.uid);
    const gained = store.getState().archive(copies, []);
    expect(gained).toBeGreaterThan(0);
    expect(store.getState().save.collection).toHaveLength(1);
    expect(() => store.getState().archive([egg.uid], [])).toThrow();
    store.getState().debug.addSupplies(0, 10);
    const before = store.getState().save.supplies.blocks.runtime;
    store.getState().exchangeBlocks('runtime', 1);
    expect(store.getState().save.supplies.blocks.runtime).toBe(before + 1);
  });
});

describe('道馆（10 文档第 5 节，G2、G4、G6、G12）', () => {
  /**
   * 一场道馆战斗的结算状态：我方是存档里的队伍，馆主 3 只里前 downed 只已经倒下（或被打倒的记入 wildDone）。
   * finishGym 只用其中的 result、wildDone 和我方成员，所以不用真的打。
   */
  function gymFight(
    store: ReturnType<typeof setup>['store'],
    result: BattleResult,
    downed: number,
  ): BattleState {
    const opponents = gymOpponents('qa', 1, createRng(2));
    const started = startBattle(
      teamMembers(store.getState().save),
      opponents,
      3,
      store.getState().now,
      createRng(2),
    );
    const wildDone = opponents.slice(0, downed).map((spec) => ({
      creatureId: spec.creatureId,
      level: spec.level,
      traits: spec.traits,
      captured: false,
    }));
    return { ...started, result, wildDone };
  }

  it('开打：扣一次次数、写「gym: 挑战」日志、返回馆主的 3 只，不设置战斗中（不影响楼层）', () => {
    const { store, storage } = setup(WED_0930);
    const begun = store.getState().beginGym('qa', 1);
    if ('error' in begun) {
      throw new Error(begun.error);
    }
    expect(begun.opponents.map((spec) => spec.creatureId)).toEqual(['001', '009', '002']);
    const state = store.getState();
    expect(state.save.gym).toMatchObject({ dayCount: 1, weekCount: 1 });
    expect(state.save.log[0]).toMatchObject({ text: 'gym: 挑战 测试 一面', tone: 'plain' });
    expect(state.battling).toBeNull();
    expect(saved(storage).gym).toMatchObject({ dayCount: 1, weekCount: 1 });
  });

  it('次数用完、道馆没开、队伍为空时返回 error，存档一点都不变', () => {
    const { store } = setup(WED_0930);
    for (let i = 0; i < 3; i++) {
      store.getState().beginGym('qa', 1);
    }
    const before = store.getState().save;
    expect(store.getState().beginGym('qa', 1)).toEqual({ error: '今天的挑战次数用完了' });
    expect(store.getState().save).toBe(before);
    expect(store.getState().beginGym('cto', 1)).toEqual({ error: '先拿到四座一面徽章' });
    expect(store.getState().save).toBe(before);
  });

  it('赢了：加复用点、第一次通过发首通捕获块、徽章升到铜，日志写通过和首通', () => {
    const { store } = setup(WED_0930);
    store.getState().beginGym('qa', 1);
    const before = store.getState().save;
    const { report } = store.getState().finishGym('qa', 1, 'win', gymFight(store, 'win', 3));

    expect(report).toMatchObject({ won: true, points: 5, badge: 1, badgeUpgraded: true });
    const save = store.getState().save;
    expect(save.supplies.points).toBe(before.supplies.points + 5);
    expect(save.supplies.blocks.exception).toBe(before.supplies.blocks.exception + 3);
    expect(save.gym.cleared.qa).toBe(1);
    expect(save.log.map((entry) => entry.text)).toContain(
      'gym: 通过 测试 一面 +5 复用点 · 首通：Exception ×3 · 徽章 铜',
    );
  });

  it('输了：不加复用点、不通过，但打倒的馆主精灵经验照算（同野战）', () => {
    const { store } = setup(WED_0930);
    store.getState().beginGym('qa', 1);
    const before = store.getState().save;
    const fight = gymFight(store, 'lose', 1);
    const { report, growth } = store.getState().finishGym('qa', 1, 'lose', fight);

    expect(report).toMatchObject({ won: false, points: 0, badge: 0 });
    const save = store.getState().save;
    expect(save.supplies.points).toBe(before.supplies.points);
    expect(save.gym.cleared.qa).toBe(0);
    expect(growth).toHaveLength(1);
    expect(growth[0].expGained).toBeGreaterThan(0);
    expect(save.log.map((entry) => entry.text)).toContain('gym: 没过 测试 一面');
  });

  it('再赢同一轮：只给复用点，不再发首通', () => {
    const { store } = setup(WED_0930);
    store.getState().beginGym('qa', 1);
    store.getState().finishGym('qa', 1, 'win', gymFight(store, 'win', 3));
    const afterFirst = store.getState().save;
    store.getState().beginGym('qa', 1);
    store.getState().finishGym('qa', 1, 'win', gymFight(store, 'win', 3));
    const save = store.getState().save;
    expect(save.supplies.points).toBe(afterFirst.supplies.points + 5);
    expect(save.supplies.blocks.exception).toBe(afterFirst.supplies.blocks.exception);
  });

  it('debug.resetGymUsage：只清次数，通过记录不动，清完又能开打', () => {
    const { store } = setup(WED_0930);
    store.getState().beginGym('qa', 1);
    store.getState().finishGym('qa', 1, 'win', gymFight(store, 'win', 3));
    for (let i = 0; i < 2; i++) {
      store.getState().beginGym('qa', 1);
    }
    expect(store.getState().beginGym('qa', 1)).toEqual({ error: '今天的挑战次数用完了' });

    store.getState().debug.resetGymUsage();
    const { gym } = store.getState().save;
    expect(gym).toEqual({
      cleared: { qa: 1, ops: 0, pm: 0, architect: 0, cto: 0 },
      dayKey: null,
      dayCount: 0,
      weekKey: null,
      weekCount: 0,
    });
    expect('opponents' in store.getState().beginGym('qa', 1)).toBe(true);
  });
});

describe('第二批特殊捕捉（12 文档 2.1、2.2）', () => {
  /** 指定地点的当前遭遇；没有就抛错，免得测试里悄悄拿到 null。 */
  function encAt(store: ReturnType<typeof setup>['store'], location: LocationId): Encounter {
    const found = store.getState().save.world.locations[location].encounter;
    if (found === null) throw new Error(`${location} 没有遭遇`);
    return found;
  }

  it('回滚鼹鼠：第一次没抓到不扣机会，挣脱时捕获块也退回；第二次起照常扣', () => {
    const { store } = setup(WED_0930);
    store.getState().debug.addSupplies(2, 0);
    store.getState().debug.forceSpawn('database', '085');
    const blocks = store.getState().save.supplies.blocks.runtime;

    // 第一次：接住了没按住（挣脱），这次不扣运行时捕获块，剩余次数不变
    expect(store.getState().attempt('database', false, 'runtime')).toBe('miss');
    expect(encAt(store, 'database')).toMatchObject({ attemptsLeft: 3, rolledBack: 1 });
    expect(store.getState().save.supplies.blocks.runtime).toBe(blocks);

    // 第二次：照常扣机会，挣脱也扣捕获块
    expect(store.getState().attempt('database', false, 'runtime')).toBe('miss');
    expect(encAt(store, 'database').attemptsLeft).toBe(2);
    expect(store.getState().save.supplies.blocks.runtime).toBe(blocks - 1);
  });

  it('Vim 隐士：机会用完也不逃跑，剩余停在 1，没中一直是 miss，没有事件', () => {
    const { store } = setup(WED_0930);
    store.getState().debug.forceSpawn('terminal', '054');
    for (let i = 0; i < 4; i++) {
      expect(store.getState().attempt('terminal', false)).toBe('miss');
    }
    expect(encAt(store, 'terminal').attemptsLeft).toBe(1);
    expect(store.getState().save.world.locations.terminal.encounter).not.toBeNull();
    expect(store.getState().save.events).toHaveLength(0);
  });

  it('战斗中的回滚鼹鼠与 Vim 隐士：免费的没中，引擎和存档的机会都不减，遭遇不结束', () => {
    const { store } = setup(at(11, 25, 10, 0));
    store.getState().debug.addSupplies(1, 0);
    store.getState().debug.forceSpawn('database', '085');
    const rng = createRng(4);
    const rollback = encAt(store, 'database');
    const started = startBattle(
      teamMembers(store.getState().save),
      [{ creatureId: '085', level: rollback.level, traits: rollback.traits }],
      rollback.attemptsLeft,
      store.getState().now,
      rng,
    );
    const miss = resolveTurn(started, { kind: 'capture', hit: false, free: true }, rng);
    store.getState().battleCapture('database', false, miss.state, 'runtime');
    expect(encAt(store, 'database')).toMatchObject({
      attemptsLeft: spawnConfig.attempts,
      rolledBack: 1,
    });

    store.getState().debug.forceSpawn('terminal', '054');
    const vim = encAt(store, 'terminal');
    const lastChance = startBattle(
      teamMembers(store.getState().save),
      [{ creatureId: '054', level: vim.level, traits: vim.traits }],
      1,
      store.getState().now,
      rng,
    );
    const vimMiss = resolveTurn(lastChance, { kind: 'capture', hit: false, free: true }, rng);
    expect(vimMiss.state.attemptsLeft).toBe(1);
    store.getState().battleCapture('terminal', false, vimMiss.state);
    expect(encAt(store, 'terminal').attemptsLeft).toBe(1);
  });

  it('注释幽灵：取消注释记在遭遇上，重新读档后仍是取消的；取消过的再点不改存档', () => {
    const { store, storage } = setup(WED_0930);
    store.getState().debug.forceSpawn('comment-graveyard', '114');
    expect(encAt(store, 'comment-graveyard').uncommented).toBe(false);

    store.getState().uncomment('comment-graveyard');
    expect(encAt(store, 'comment-graveyard').uncommented).toBe(true);
    const after = store.getState().save;
    store.getState().uncomment('comment-graveyard');
    expect(store.getState().save).toBe(after);

    // 刷新页面：用同一份存储重新创建状态
    const reloaded = createGameStore({
      clock: createGameClock(createManualClock(WED_0930)),
      rng: createRng(12),
      storage,
    });
    const reloadedSave = reloaded.getState().save;
    expect(reloadedSave.world.locations['comment-graveyard'].encounter?.uncommented).toBe(true);
  });

  it('取消注释只对注释幽灵有效：别的精灵不改存档', () => {
    const { store } = setup(WED_0930);
    store.getState().debug.forceSpawn('workspace', '001');
    const before = store.getState().save;
    store.getState().uncomment('workspace');
    expect(store.getState().save).toBe(before);
  });

  it('弹窗水母：拒绝后记下已回答，遭遇还在，之后可以正常抓', () => {
    const { store } = setup(WED_0930);
    store.getState().debug.forceSpawn('tab-sea', '060');
    store.getState().answerPopup('tab-sea', false);
    expect(encAt(store, 'tab-sea')).toMatchObject({ popupAnswered: true, attemptsLeft: 3 });
    expect(store.getState().attempt('tab-sea', true)).toBe('caught');
    expect(store.getState().save.collection.some((item) => item.creatureId === '060')).toBe(true);
  });

  it('弹窗水母：允许后水母跑了，遭遇按 escaped 结束，写事件流水和日志；再答不做事', () => {
    const { store } = setup(WED_0930);
    store.getState().debug.forceSpawn('tab-sea', '060');
    store.getState().answerPopup('tab-sea', true);

    const state = store.getState();
    expect(state.save.world.locations['tab-sea'].encounter).toBeNull();
    expect(state.save.log[0]).toMatchObject({ text: 'escaped: 弹窗水母 @标签页海', tone: 'bad' });
    expect(state.save.events.at(-1)).toMatchObject({
      type: 'escaped',
      creatureId: '060',
      location: 'tab-sea',
    });
    expect(state.save.dex.caught).not.toContain('060');

    store.getState().answerPopup('tab-sea', false);
    expect(store.getState().save).toBe(state.save);
  });
});

describe('第二批特殊捕捉的存档行为（12 文档 2.2）', () => {
  /** 指定地点的当前遭遇；没有就抛错，免得测试里悄悄拿到 null。 */
  function encOn(store: ReturnType<typeof setup>['store'], location: LocationId): Encounter {
    const found = store.getState().save.world.locations[location].encounter;
    if (found === null) throw new Error(`${location} 没有遭遇`);
    return found;
  }

  /** 日志文案（最新的在前）。 */
  function logTexts(store: ReturnType<typeof setup>['store']): string[] {
    return store.getState().save.log.map((entry) => entry.text);
  }

  it('僵尸进程蟹：机会用完逃跑后 3 分钟在同一地点回来（同一只、新个体，记为第 1 次回来），日志写「又回来了」', () => {
    const start = at(11, 25, 10, 0);
    const { store } = setup(start);
    // 解锁全部区域，容器码头才会参与刷新
    store.getState().debug.markAllCaught();
    store.getState().debug.forceSpawn('container-port', '077');
    const place = locations['container-port'].name;

    expect(store.getState().attempt('container-port', false)).toBe('miss');
    expect(store.getState().attempt('container-port', false)).toBe('miss');
    expect(store.getState().attempt('container-port', false)).toBe('escaped');
    expect(store.getState().save.world.locations['container-port']).toMatchObject({
      encounter: null,
      respawn: { creatureId: '077', returns: 0 },
      nextRefreshAt: start + 3 * MIN,
    });

    store.getState().debug.advance(3 * MIN);
    const back = encOn(store, 'container-port');
    expect(back).toMatchObject({
      creatureId: '077',
      returns: 1,
      attemptsLeft: spawnConfig.attempts,
    });
    expect(logTexts(store)[0]).toBe(`zombie: 僵尸进程蟹 又回来了 @${place}`);
    expect(store.getState().save.world.locations['container-port'].respawn).toBeUndefined();
  });

  it('僵尸进程蟹第 3 次逃跑就真走了：倒计时是普通的随机刷新间隔，之后不再回来', () => {
    const start = at(11, 25, 10, 0);
    const { store } = setup(start);
    store.getState().debug.markAllCaught();
    store.getState().debug.forceSpawn('container-port', '077');
    const escapeOnce = () => {
      for (let i = 0; i < spawnConfig.attempts - 1; i++) {
        store.getState().attempt('container-port', false);
      }
      return store.getState().attempt('container-port', false);
    };

    expect(escapeOnce()).toBe('escaped');
    store.getState().debug.advance(3 * MIN);
    expect(encOn(store, 'container-port').returns).toBe(1);
    expect(escapeOnce()).toBe('escaped');
    store.getState().debug.advance(3 * MIN);
    expect(encOn(store, 'container-port').returns).toBe(2);

    expect(escapeOnce()).toBe('escaped');
    const world = store.getState().save.world.locations['container-port'];
    expect(world.respawn).toBeUndefined();
    const now = store.getState().now;
    expect(world.nextRefreshAt).toBeGreaterThanOrEqual(now + spawnConfig.refreshIntervalMs.min);
    expect(world.nextRefreshAt).toBeLessThanOrEqual(now + spawnConfig.refreshIntervalMs.max);
  });

  it('标签页仓鼠直接捕捉：连抓 3 只，每抓到一只原地再冒出一只（新个体、机会满），第 3 只抓到后遭遇结束', () => {
    const { store } = setup(at(11, 25, 10, 0));
    store.getState().debug.forceSpawn('tab-sea', '058');
    const first = encOn(store, 'tab-sea');

    expect(store.getState().attempt('tab-sea', true)).toBe('caught');
    const second = encOn(store, 'tab-sea');
    expect(second).toMatchObject({
      creatureId: '058',
      litter: 2,
      attemptsLeft: spawnConfig.attempts,
    });
    expect(second.id).not.toBe(first.id);

    expect(store.getState().attempt('tab-sea', false)).toBe('miss');
    expect(store.getState().attempt('tab-sea', true)).toBe('caught');
    expect(encOn(store, 'tab-sea').litter).toBe(3);

    expect(store.getState().attempt('tab-sea', true)).toBe('caught');
    expect(store.getState().save.world.locations['tab-sea'].encounter).toBeNull();
    expect(
      store.getState().save.collection.filter((item) => item.creatureId === '058'),
    ).toHaveLength(3);
  });

  it('标签页仓鼠战斗里抓到：战斗以 caught 结束，原地留下下一只（新个体、机会满），只入库这一只', () => {
    const { store } = setup(at(11, 25, 10, 0));
    store.getState().debug.forceSpawn('tab-sea', '058');
    const enc = encOn(store, 'tab-sea');
    const rng = createRng(4);
    const started = startBattle(
      teamMembers(store.getState().save),
      [{ creatureId: '058', level: enc.level, traits: enc.traits }],
      enc.attemptsLeft,
      store.getState().now,
      rng,
    );
    const turn = resolveTurn(started, { kind: 'capture', hit: true }, rng);
    expect(turn.state.result).toBe('caught');

    store.getState().battleCapture('tab-sea', true, turn.state);
    expect(encOn(store, 'tab-sea')).toMatchObject({
      creatureId: '058',
      litter: 2,
      attemptsLeft: spawnConfig.attempts,
    });
    expect(
      store.getState().save.collection.filter((item) => item.creatureId === '058'),
    ).toHaveLength(1);
  });

  it('迷路羊直接捕捉没打中：搬到另一个开放、没有遭遇的地点（机会少 1、出现时间不变），原地点开始刷新倒计时，日志写搬去哪', () => {
    const start = at(11, 25, 10, 0);
    const { store } = setup(start);
    store.getState().debug.markAllCaught();
    store.getState().debug.forceSpawn('page-404', '067');
    const sheep = encOn(store, 'page-404');

    const outcome = store.getState().attempt('page-404', false);
    if (typeof outcome === 'string') throw new Error(`应该搬走，实际是 ${outcome}`);
    const to = outcome.moved;
    expect(to).not.toBe('page-404');

    const world = store.getState().save.world;
    expect(world.locations['page-404']).toEqual({
      encounter: null,
      nextRefreshAt: expect.any(Number),
      empty: false,
    });
    const refreshAt = world.locations['page-404'].nextRefreshAt;
    expect(refreshAt).toBeGreaterThanOrEqual(start + spawnConfig.refreshIntervalMs.min);
    expect(refreshAt).toBeLessThanOrEqual(start + spawnConfig.refreshIntervalMs.max);
    expect(world.locations[to].encounter).toMatchObject({
      id: sheep.id,
      creatureId: '067',
      location: to,
      attemptsLeft: sheep.attemptsLeft - 1,
      createdAt: sheep.createdAt,
    });
    expect(logTexts(store)[0]).toBe(
      `lost-sheep: 迷路羊 → ${locations[to].name} @${locations['page-404'].name}`,
    );
  });

  it('迷路羊没有空地点可去：留在原地，按普通没打中处理（机会少 1）', () => {
    const { store } = setup(at(11, 25, 10, 0));
    store.getState().debug.markAllCaught();
    for (const location of LOCATION_IDS) {
      if (location !== 'page-404') store.getState().debug.forceSpawn(location, '001');
    }
    store.getState().debug.forceSpawn('page-404', '067');

    expect(store.getState().attempt('page-404', false)).toBe('miss');
    expect(encOn(store, 'page-404')).toMatchObject({ creatureId: '067', attemptsLeft: 2 });
  });

  it('迷路羊在战斗里没抓到：不搬走，留在原地', () => {
    const { store } = setup(at(11, 25, 10, 0));
    store.getState().debug.markAllCaught();
    store.getState().debug.forceSpawn('page-404', '067');
    const enc = encOn(store, 'page-404');
    const rng = createRng(4);
    const started = startBattle(
      teamMembers(store.getState().save),
      [{ creatureId: '067', level: enc.level, traits: enc.traits }],
      enc.attemptsLeft,
      store.getState().now,
      rng,
    );
    const miss = resolveTurn(started, { kind: 'capture', hit: false }, rng);
    store.getState().battleCapture('page-404', false, miss.state);

    expect(encOn(store, 'page-404')).toMatchObject({
      creatureId: '067',
      attemptsLeft: spawnConfig.attempts - 1,
    });
    const elsewhere = LOCATION_IDS.filter((location) => location !== 'page-404');
    expect(
      elsewhere.some(
        (location) =>
          store.getState().save.world.locations[location].encounter?.creatureId === '067',
      ),
    ).toBe(false);
  });

  it('脏读狐抓到：日志、收藏记的都是真身；抓到之前显示的是伪装的那只', () => {
    const { store } = setup(at(11, 25, 10, 0));
    store.getState().debug.forceSpawn('database', '084');
    const fox = encOn(store, 'database');
    expect(fox.disguise).toBeDefined();
    expect(displayInfo(fox, store.getState().save.dex.caught).name).not.toBe('脏读狐');

    expect(store.getState().attempt('database', true)).toBe('caught');
    expect(store.getState().save.collection.some((item) => item.creatureId === '084')).toBe(true);
    expect(logTexts(store)[0]).toBe(`caught: 脏读狐 @${locations.database.name}`);
    expect(store.getState().save.world.locations.database.encounter).toBeNull();
  });

  it('脏读狐没抓到就逃跑：日志用伪装的名字（没有揭晓）', () => {
    const { store } = setup(at(11, 25, 10, 0));
    store.getState().debug.forceSpawn('database', '084');
    const disguised = displayInfo(encOn(store, 'database')).name;

    store.getState().attempt('database', false);
    store.getState().attempt('database', false);
    expect(store.getState().attempt('database', false)).toBe('escaped');
    expect(logTexts(store)[0]).toBe(`escaped: ${disguised} @${locations.database.name}`);
  });

  it('脏读狐开战时揭晓：revealDisguise 去掉伪装、名字按真身；已经揭晓的再调用不改存档', () => {
    const { store } = setup(at(11, 25, 10, 0));
    store.getState().debug.forceSpawn('database', '084');
    const before = store.getState().save;

    store.getState().revealDisguise('database');
    const revealed = encOn(store, 'database');
    expect(revealed.disguise).toBeUndefined();
    expect(displayInfo(revealed).name).toBe('脏读狐');
    const after = store.getState().save;
    expect(after).not.toBe(before);

    store.getState().revealDisguise('database');
    expect(store.getState().save).toBe(after);
  });
});

describe('广播喇叭花（J3，12 文档 2.3）', () => {
  const WINDOW = specialConfig.horn.windowMs;

  /** 带上刷出通知的游戏状态：onHornSpawn 记下每次通知的游戏时间。 */
  function setupWithHorn(start: number) {
    const clock = createGameClock(createManualClock(start));
    const onHornSpawn = vi.fn<(at: number) => void>();
    const store = createGameStore({
      clock,
      rng: createRng(12),
      storage: memoryStorage(),
      onHornSpawn,
    });
    return { store, onHornSpawn };
  }

  function encounterOf(store: ReturnType<typeof setupWithHorn>['store'], location: LocationId) {
    return store.getState().save.world.locations[location].encounter;
  }

  it('别人的广播引来：地点开放、没有遭遇、时间有效，就在消息队列生成一只（fromHorn），写日志，返回 true', () => {
    const { store } = setupWithHorn(WED_0930);
    store.getState().debug.markAllCaught();

    expect(store.getState().receiveHorn('message-queue', WED_0930, '乙')).toBe(true);
    expect(encounterOf(store, 'message-queue')).toMatchObject({
      creatureId: '081',
      location: 'message-queue',
      fromHorn: true,
    });
    expect(store.getState().save.log[0]?.text).toBe('horn: 乙 的广播把广播喇叭花引来了 @消息队列');
  });

  it('消息队列已经有遭遇：不覆盖，返回 false，存档一点都不变', () => {
    const { store } = setupWithHorn(WED_0930);
    store.getState().debug.markAllCaught();
    store.getState().debug.forceSpawn('message-queue', '019');
    const before = store.getState().save;

    expect(store.getState().receiveHorn('message-queue', WED_0930, '乙')).toBe(false);
    expect(store.getState().save).toBe(before);
    expect(encounterOf(store, 'message-queue')?.creatureId).toBe('019');
  });

  it('地点还没开放：不生成，返回 false', () => {
    const { store } = setupWithHorn(WED_0930);
    const before = store.getState().save;

    expect(store.getState().receiveHorn('message-queue', WED_0930, '乙')).toBe(false);
    expect(store.getState().save).toBe(before);
  });

  it('广播的时间超过有效期（太早或太晚）：不生成；刚好在有效期边界上的算有效', () => {
    const { store } = setupWithHorn(WED_0930);
    store.getState().debug.markAllCaught();

    expect(store.getState().receiveHorn('message-queue', WED_0930 - WINDOW - 1, '乙')).toBe(false);
    expect(store.getState().receiveHorn('message-queue', WED_0930 + WINDOW + 1, '乙')).toBe(false);
    expect(encounterOf(store, 'message-queue')).toBeNull();

    expect(store.getState().receiveHorn('message-queue', WED_0930 - WINDOW, '乙')).toBe(true);
  });

  it('调试强制刷出喇叭花：通知一次，参数是刷出的时间；强制刷出别的精灵不通知', () => {
    const { store, onHornSpawn } = setupWithHorn(WED_0930);

    store.getState().debug.forceSpawn('message-queue', '081');
    expect(onHornSpawn).toHaveBeenCalledTimes(1);
    expect(onHornSpawn).toHaveBeenLastCalledWith(WED_0930);

    store.getState().debug.forceSpawn('pantry', '033');
    expect(onHornSpawn).toHaveBeenCalledTimes(1);
  });

  it('别人的广播引来的喇叭花不再往外通知：receiveHorn 不通知，之后的刷新也不因为它通知', () => {
    const { store, onHornSpawn } = setupWithHorn(WED_0930);
    store.getState().debug.markAllCaught();
    expect(store.getState().receiveHorn('message-queue', WED_0930, '乙')).toBe(true);

    store.getState().tick();
    expect(onHornSpawn).not.toHaveBeenCalled();
  });

  it('自然刷出的喇叭花：tick 刷出它时通知一次（找一个会刷出它的随机种子）', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const clock = createGameClock(createManualClock(WED_0930));
      const onHornSpawn = vi.fn<(at: number) => void>();
      const store = createGameStore({
        clock,
        rng: createRng(seed),
        storage: memoryStorage(),
        onHornSpawn,
      });
      store.getState().debug.markAllCaught();
      store.getState().tick();
      if (encounterOf(store, 'message-queue')?.creatureId === '081') {
        expect(onHornSpawn).toHaveBeenCalledTimes(1);
        expect(onHornSpawn).toHaveBeenCalledWith(WED_0930);
        return;
      }
    }
    throw new Error('300 个种子里都没有刷出广播喇叭花，检查测试的前提');
  });
});

describe('派遣（11 文档 W1–W17、W38、W39）', () => {
  /**
   * 结果固定的随机数源：掷骰只在概率为 1 时中；抽签取第一项；取整数时轮流给（每只精灵的 uid 不一样）。
   */
  function rigged(): Rng {
    let turn = 0;
    return {
      next: () => 0,
      int: (min, max) => {
        turn += 1;
        return min + (turn % (max - min + 1));
      },
      pick: <T>(items: readonly T[]): T => items[0],
      chance: (p) => p >= 1,
    };
  }

  /** 收藏里有开局的蛋（在队伍里）和两只复制的（不在队伍里，可以派出去）。 */
  function withSpares() {
    const base = createManualClock(WED_0930);
    const store = createGameStore({
      clock: createGameClock(base),
      rng: rigged(),
      storage: memoryStorage(),
    });
    store.getState().debug.cloneTeamLeader(2);
    store.getState().refreshDispatch();
    return { base, store };
  }

  /** 把进行中的工单的成功率改成 chance（测试里固定干成或没干成）。 */
  function setChance(store: ReturnType<typeof withSpares>['store'], chance: number) {
    const { save } = store.getState();
    store.setState({
      save: {
        ...save,
        dispatch: {
          ...save.dispatch,
          jobs: save.dispatch.jobs.map((job) => ({ ...job, chance })),
        },
      },
    });
  }

  it('今天没有工单就抽 4 张（简单 2、普通 1、难 1）；同一天再刷新不变', () => {
    const { store } = withSpares();
    const { board, dayKey } = store.getState().save.dispatch;
    expect(board.map((item) => item.difficulty)).toEqual(['easy', 'easy', 'normal', 'hard']);
    expect(dayKey).not.toBeNull();
    const before = store.getState().save;
    store.getState().refreshDispatch();
    expect(store.getState().save).toBe(before);
  });

  it('派出去的错误原因不写存档；派出去后那只打工中、名单少一张、进行中多一张，日志写「派」', () => {
    const { store } = withSpares();
    const { board } = store.getState().save.dispatch;
    const [first] = board;
    const before = store.getState().save;
    expect(store.getState().startDispatch(first.id, [], [])).toEqual({
      error: `人数不对，要派 ${first.slots} 只`,
    });
    expect(store.getState().startDispatch('nope', [], [])).toEqual({
      error: '这张工单不在今天的名单里',
    });
    expect(store.getState().save).toBe(before);

    const crew = store.getState().save.collection.slice(1, 1 + first.slots).map((item) => item.uid);
    expect(store.getState().startDispatch(first.id, crew, [])).toBeNull();
    const started = store.getState().save;
    expect(started.dispatch.jobs).toHaveLength(1);
    expect(started.dispatch.board).toHaveLength(3);
    expect(started.log[0].text.startsWith('dispatch: 派 ')).toBe(true);
    // 打工中的不能归档（W15）
    expect(() => store.getState().archive(crew, [])).toThrow('打工中');
  });

  it('叫回来：什么都不给，工单作废；叫回一张不在进行中的返回原因', () => {
    const { store } = withSpares();
    const [first] = store.getState().save.dispatch.board;
    const crew = store.getState().save.collection.slice(1, 1 + first.slots).map((item) => item.uid);
    store.getState().startDispatch(first.id, crew, []);
    const points = store.getState().save.supplies.points;
    expect(store.getState().recallDispatch(first.id)).toBeNull();
    expect(store.getState().save.dispatch.jobs).toEqual([]);
    expect(store.getState().save.supplies.points).toBe(points);
    expect(store.getState().recallDispatch(first.id)).toEqual({ error: '这张工单不在进行中' });
  });

  it('没到点不能收工：返回原因，存档不变', () => {
    const { store } = withSpares();
    const [first] = store.getState().save.dispatch.board;
    const crew = store.getState().save.collection.slice(1, 1 + first.slots).map((item) => item.uid);
    store.getState().startDispatch(first.id, crew, []);
    const before = store.getState().save;
    expect(store.getState().settleDispatch(first.id)).toEqual({ error: '还没到收工的时间' });
    expect(store.getState().save).toBe(before);
  });

  it('收工干成：复用点加上，经验走战斗的成长（存档里的经验跟着变），日志写干成', () => {
    const { store } = withSpares();
    const [first] = store.getState().save.dispatch.board;
    const crew = store.getState().save.collection.slice(1, 1 + first.slots).map((item) => item.uid);
    store.getState().startDispatch(first.id, crew, []);
    setChance(store, 1);
    const points = store.getState().save.supplies.points;
    store.getState().debug.finishDispatchJobs();
    const result = store.getState().settleDispatch(first.id);
    if (!('report' in result)) throw new Error(result.error);
    expect(result.report.success).toBe(true);
    expect(result.report.points).toBe(3);
    expect(result.growth.map((item) => item.expGained)).toEqual(crew.map(() => 27));
    const after = store.getState().save;
    expect(after.supplies.points).toBe(points + 3);
    expect(after.dispatch.jobs).toEqual([]);
    for (const uid of crew) {
      expect(after.collection.find((item) => item.uid === uid)?.exp).toBe(27);
    }
    expect(after.log[0].text).toBe('dispatch: 「修个小 Bug」干成了 +3 复用点');
  });

  it('收工没干成：只给辛苦费（简单为 0），没有经验，经历记一次没干成', () => {
    const { store } = withSpares();
    const [first] = store.getState().save.dispatch.board;
    const crew = store.getState().save.collection.slice(1, 1 + first.slots).map((item) => item.uid);
    store.getState().startDispatch(first.id, crew, []);
    setChance(store, 0);
    store.getState().debug.finishDispatchJobs();
    const result = store.getState().settleDispatch(first.id);
    if (!('report' in result)) throw new Error(result.error);
    expect(result.report.success).toBe(false);
    expect(result.report.points).toBe(0);
    expect(result.growth).toEqual([]);
    const after = store.getState().save;
    expect(after.collection.find((item) => item.uid === crew[0])?.work).toMatchObject({
      shifts: 1,
      failed: 1,
    });
    expect(after.collection.find((item) => item.uid === crew[0])?.exp).toBe(0);
    expect(after.log[0].text).toBe('dispatch: 「修个小 Bug」没干成 +0 辛苦费');
  });

  it('调试按钮：重刷今天的工单换一批；进行中的工单立刻到点', () => {
    const { store } = withSpares();
    const [first] = store.getState().save.dispatch.board;
    const crew = store.getState().save.collection.slice(1, 1 + first.slots).map((item) => item.uid);
    store.getState().startDispatch(first.id, crew, []);
    store.getState().debug.rerollDispatchBoard();
    expect(store.getState().save.dispatch.board).toHaveLength(4);
    store.getState().debug.finishDispatchJobs();
    const job = store.getState().save.dispatch.jobs[0];
    expect(job.endsAt).toBe(store.getState().now);
  });
});
