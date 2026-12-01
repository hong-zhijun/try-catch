import { describe, expect, it } from 'vitest';
import { battleConfig } from '../data/battle-config';
import { spawnConfig } from '../data/spawn-config';
import { specialConfig } from '../data/special-config';
import type { LocationId } from '../data/types';
import { createRng } from './rng';
import { findCreature } from './spawn';
import {
  createEncounter,
  createWorld,
  endEncounter,
  forceSpawn,
  hornArrival,
  LOCATION_IDS,
  locationOfEncounter,
  lostSheepTarget,
  moveEncounter,
  nextLitter,
  parseWorld,
  refreshDelay,
  sanitizeWorld,
  tick,
  type Encounter,
  type WorldState,
} from './world';

function at(month: number, day: number, hour: number, minute = 0): number {
  return new Date(2026, month - 1, day, hour, minute).getTime();
}

const MIN = 60_000;
const WED_0930 = at(11, 25, 9, 30);
const WED_1100 = at(11, 25, 11, 0);
const LIFETIME = spawnConfig.encounterLifetimeMs;
const REFRESH = spawnConfig.refreshIntervalMs;

/** 刷新倒计时落在 base + 最短间隔 到 base + 最长间隔 之间。 */
function expectRefreshFrom(actual: number, base: number): void {
  expect(actual).toBeGreaterThanOrEqual(base + REFRESH.min);
  expect(actual).toBeLessThanOrEqual(base + REFRESH.max);
}

function encounterOf(world: WorldState, location: LocationId): Encounter {
  const e = world.locations[location].encounter;
  if (e === null) throw new Error(`${location} 没有遭遇`);
  return e;
}

describe('createWorld', () => {
  it('所有地点（含还没解锁的区域）都是空的，打开后马上刷一次（nextRefreshAt = now）', () => {
    const world = createWorld(WED_0930);
    expect(world.version).toBe(1);
    expect(LOCATION_IDS).toHaveLength(25);
    for (const loc of LOCATION_IDS) {
      expect(world.locations[loc]).toEqual({
        encounter: null,
        nextRefreshAt: WED_0930,
        empty: false,
      });
    }
  });
});

describe('tick 刷新与生命周期', () => {
  it('第一次 tick 在工位区刷出遭遇，出现时间、捕捉机会和等级都正确', () => {
    const now = WED_0930;
    const { world, events } = tick(createWorld(now), now, createRng(1));
    const e = encounterOf(world, 'workspace');
    expect(e.createdAt).toBe(now);
    expect(e.attemptsLeft).toBe(spawnConfig.attempts);
    expect(e.level).toBeGreaterThanOrEqual(2);
    expect(e.level).toBeLessThanOrEqual(25);
    expect(world.locations.workspace.empty).toBe(false);
    expect(events).toContainEqual({
      at: now,
      type: 'spawn',
      location: 'workspace',
      creatureId: e.creatureId,
    });
  });

  it('茶水间周三 11:00 没有候选：记为这会儿没人，过一个随机的刷新间隔再刷', () => {
    const { world, events } = tick(createWorld(WED_1100), WED_1100, createRng(2));
    expect(world.locations.pantry).toEqual({
      encounter: null,
      nextRefreshAt: expect.any(Number),
      empty: true,
    });
    expectRefreshFrom(world.locations.pantry.nextRefreshAt, WED_1100);
    expect(events).toContainEqual({ at: WED_1100, type: 'empty', location: 'pantry' });
  });

  it('遭遇 60 分钟后离开，事件时间为到期时刻，倒计时从到期时刻起算', () => {
    const rng = createRng(3);
    const start = tick(createWorld(WED_0930), WED_0930, rng).world;
    expect(encounterOf(start, 'workspace').createdAt).toBe(WED_0930);

    const beforeExpiry = tick(start, WED_0930 + LIFETIME - MIN, rng).world;
    expect(beforeExpiry.locations.workspace.encounter).not.toBeNull();

    const expiry = WED_0930 + LIFETIME;
    const atExpiry = tick(start, expiry, rng);
    expect(atExpiry.world.locations.workspace.encounter).toBeNull();
    expect(atExpiry.events).toContainEqual(
      expect.objectContaining({ at: expiry, type: 'left', location: 'workspace' }),
    );
    // 倒计时从到期时刻起算，不是从打开页面的时候起算
    const refreshAt = atExpiry.world.locations.workspace.nextRefreshAt;
    expectRefreshFrom(refreshAt, expiry);

    const midCountdown = tick(atExpiry.world, refreshAt - MIN, rng);
    expect(midCountdown.world.locations.workspace.encounter).toBeNull();
    expect(midCountdown.events.filter((e) => e.location === 'workspace')).toEqual([]);

    const refreshed = tick(atExpiry.world, refreshAt, rng);
    expect(refreshed.events.some((e) => e.location === 'workspace' && e.type !== 'left')).toBe(
      true,
    );
  });

  it('离线很久回来：每个地点只补一次，不会一次刷出一堆', () => {
    const rng = createRng(4);
    const start = tick(createWorld(WED_0930), WED_0930, rng).world;
    const later = WED_0930 + 10 * 24 * 60 * MIN;
    const { world, events } = tick(start, later, rng);
    for (const loc of LOCATION_IDS) {
      const spawns = events.filter((e) => e.location === loc && e.type === 'spawn');
      expect(spawns.length).toBeLessThanOrEqual(1);
    }
    expect(encounterOf(world, 'workspace').createdAt).toBe(later);
  });

  it('tick 不修改入参', () => {
    const rng = createRng(5);
    const world = createWorld(WED_0930);
    const snapshot = JSON.stringify(world);
    tick(world, WED_0930, rng);
    expect(JSON.stringify(world)).toBe(snapshot);
  });
});

describe('refreshDelay 刷新间隔', () => {
  it('每次在最短和最长之间随机，两端都包含，不是每次一样', () => {
    const rng = createRng(1);
    const delays = Array.from({ length: 500 }, () => refreshDelay(rng));
    for (const delay of delays) {
      expect(delay).toBeGreaterThanOrEqual(REFRESH.min);
      expect(delay).toBeLessThanOrEqual(REFRESH.max);
    }
    expect(new Set(delays).size).toBeGreaterThan(1);
  });
});

describe('endEncounter 结束遭遇', () => {
  it('结束后清空遭遇，开始下一轮倒计时，写入对应事件', () => {
    const rng = createRng(6);
    const world = tick(createWorld(WED_0930), WED_0930, rng).world;
    const now = WED_0930 + 5 * MIN;
    const result = endEncounter(world, 'workspace', now, 'caught', rng);
    expect(result.world.locations.workspace).toEqual({
      encounter: null,
      nextRefreshAt: expect.any(Number),
      empty: false,
    });
    expectRefreshFrom(result.world.locations.workspace.nextRefreshAt, now);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({ at: now, type: 'caught', location: 'workspace' });
  });

  it('没有遭遇时原样返回，不产生事件', () => {
    const world = createWorld(WED_0930);
    const result = endEncounter(world, 'pantry', WED_0930, 'left', createRng(6));
    expect(result.world).toBe(world);
    expect(result.events).toEqual([]);
  });
});

describe('forceSpawn 调试强制刷出', () => {
  it('直接替换该地点的遭遇，不检查出没时段', () => {
    const rng = createRng(7);
    const world = createWorld(WED_0930);
    // 周五上线鬼在茶水间不出没，但强制刷出不检查
    const result = forceSpawn(world, 'pantry', '033', WED_0930, rng);
    expect(encounterOf(result.world, 'pantry').creatureId).toBe('033');
    expect(result.world.locations.pantry.empty).toBe(false);
    expect(result.events).toEqual([
      { at: WED_0930, type: 'spawn', location: 'pantry', creatureId: '033' },
    ]);
  });

  it('可以指定闪光', () => {
    const rng = createRng(8);
    const shiny = createEncounter('001', 'workspace', WED_0930, rng, { shiny: true });
    const plain = createEncounter('001', 'workspace', WED_0930, rng, { shiny: false });
    expect(shiny.shiny).toBe(true);
    expect(plain.shiny).toBe(false);
  });
});

describe('M4 海森堡虫与滴答姆', () => {
  it('海森堡虫的遭遇默认隐身，后台累计从 0 开始', () => {
    const rng = createRng(11);
    const world = forceSpawn(createWorld(WED_0930), 'workspace', '004', WED_0930, rng).world;
    const hidden = encounterOf(world, 'workspace');
    expect(hidden.hidden).toBe(true);
    expect(hidden.hiddenAccumMs).toBe(0);
    expect(hidden.hiddenSince).toBeUndefined();
  });

  it('滴答姆存在满 30 分钟原地变成溢出姆：等级重掷、createdAt 不变、记录原本编号', () => {
    const rng = createRng(12);
    const world = forceSpawn(createWorld(WED_0930), 'server-room', '006', WED_0930, rng).world;
    const before = encounterOf(world, 'server-room');
    const now = WED_0930 + specialConfig.tickSlime.overflowAfterMs;

    const result = tick(world, now, rng);
    const after = encounterOf(result.world, 'server-room');

    expect(after.creatureId).toBe('007');
    expect(after.origin).toBe('006');
    expect(after.id).toBe(before.id);
    expect(after.createdAt).toBe(before.createdAt);
    expect(after.traits).toEqual(before.traits);
    expect(after.shiny).toBe(before.shiny);
    expect(after.attemptsLeft).toBe(before.attemptsLeft);
    expect(after.level).toBeGreaterThanOrEqual(spawnConfig.wildLevel.error[0]);
    expect(after.level).toBeLessThanOrEqual(spawnConfig.wildLevel.error[1]);
    expect(result.events).toContainEqual({
      at: now,
      type: 'overflow',
      location: 'server-room',
      creatureId: '007',
      fromCreatureId: '006',
    });
  });

  it('滴答姆不到 30 分钟不变身', () => {
    const rng = createRng(13);
    const world = forceSpawn(createWorld(WED_0930), 'server-room', '006', WED_0930, rng).world;
    const now = WED_0930 + specialConfig.tickSlime.overflowAfterMs - MIN;

    const result = tick(world, now, rng);
    expect(encounterOf(result.world, 'server-room').creatureId).toBe('006');
    expect(result.events.some((event) => event.type === 'overflow')).toBe(false);
  });

  it('滴答姆 60 分钟上限仍按最初的出现时间离开，不再写变身日志', () => {
    const rng = createRng(14);
    const world = forceSpawn(createWorld(WED_0930), 'server-room', '006', WED_0930, rng).world;
    const expiry = WED_0930 + spawnConfig.encounterLifetimeMs;

    const result = tick(world, expiry, rng);
    expect(result.world.locations['server-room'].encounter).toBeNull();
    expectRefreshFrom(result.world.locations['server-room'].nextRefreshAt, expiry);
    expect(result.events).toContainEqual({
      at: expiry,
      type: 'left',
      location: 'server-room',
      creatureId: '006',
    });
    expect(result.events.some((event) => event.type === 'overflow')).toBe(false);
  });

  it('滴答姆变身后仍按最初的出现时间离开', () => {
    const rng = createRng(16);
    const world = forceSpawn(createWorld(WED_0930), 'server-room', '006', WED_0930, rng).world;
    const transformed = tick(world, WED_0930 + 30 * MIN, rng).world;

    const expiry = WED_0930 + spawnConfig.encounterLifetimeMs;
    const result = tick(transformed, expiry, rng);
    expect(result.world.locations['server-room'].encounter).toBeNull();
    expect(result.events).toContainEqual({
      at: expiry,
      type: 'left',
      location: 'server-room',
      creatureId: '007',
    });
  });

  it('读档保留隐身字段；旧遭遇缺少这些字段也能读回来', () => {
    const rng = createRng(15);
    const world = createWorld(WED_0930);
    world.locations.workspace.encounter = createEncounter('004', 'workspace', WED_0930, rng);
    world.locations.pantry.encounter = createEncounter('026', 'pantry', WED_0930, rng);

    const restored = parseWorld(JSON.parse(JSON.stringify(world)));
    expect(restored).toEqual(world);
    expect(restored?.locations.workspace.encounter?.hidden).toBe(true);
    expect(restored?.locations.pantry.encounter?.hidden).toBeUndefined();
  });
});

describe('读档与时间戳修正', () => {
  it('存档 JSON 还原后与原世界相同', () => {
    const world = tick(createWorld(WED_0930), WED_0930, createRng(9)).world;
    const restored = parseWorld(JSON.parse(JSON.stringify(world)));
    expect(restored).toEqual(world);
  });

  it('结构不对的存档返回 null', () => {
    expect(parseWorld(null)).toBeNull();
    expect(parseWorld({ version: 2, locations: {} })).toBeNull();
    expect(parseWorld({ version: 1 })).toBeNull();
    const broken = JSON.parse(JSON.stringify(createWorld(WED_0930)));
    broken.locations.pantry.empty = 'yes';
    expect(parseWorld(broken)).toBeNull();
  });

  it('比当前时间还晚的时间戳被拉回到当前时间', () => {
    const now = WED_0930;
    const future = now + 24 * 60 * MIN;
    const world = createWorld(now);
    world.locations.workspace = {
      encounter: { ...createEncounter('001', 'workspace', future, createRng(10)) },
      nextRefreshAt: future,
      empty: false,
    };
    const fixed = sanitizeWorld(world, now);
    expect(encounterOf(fixed, 'workspace').createdAt).toBe(now);
    expect(fixed.locations.workspace.nextRefreshAt).toBe(now + REFRESH.max);
    // 没有超前的地点保持不变
    expect(fixed.locations.pantry).toEqual(world.locations.pantry);
  });
});

describe('tick 的 frozen（战斗中不判 60 分钟超时，D11）', () => {
  it('frozen 地点超过 60 分钟不离开，其他地点照常离开；解除冻结后按原时间离开', () => {
    const rng = createRng(17);
    let world = createWorld(WED_0930);
    world = forceSpawn(world, 'workspace', '001', WED_0930, rng).world;
    world = forceSpawn(world, 'pantry', '026', WED_0930, rng).world;
    const expiry = WED_0930 + LIFETIME;

    const frozen = tick(world, expiry + 5 * MIN, rng, 'workspace');
    expect(encounterOf(frozen.world, 'workspace').creatureId).toBe('001');
    expect(frozen.events.some((e) => e.location === 'workspace' && e.type === 'left')).toBe(false);
    expect(frozen.world.locations.pantry.encounter).toBeNull();
    expect(frozen.events).toContainEqual({
      at: expiry,
      type: 'left',
      location: 'pantry',
      creatureId: '026',
    });

    const released = tick(frozen.world, expiry + 5 * MIN, rng);
    expect(released.world.locations.workspace.encounter).toBeNull();
    expect(released.events).toContainEqual({
      at: expiry,
      type: 'left',
      location: 'workspace',
      creatureId: '001',
    });
  });

  it('不传 frozen 或传 null 时行为和原来一样', () => {
    const rng = createRng(18);
    const world = forceSpawn(createWorld(WED_0930), 'workspace', '001', WED_0930, rng).world;
    const expiry = WED_0930 + LIFETIME;
    expect(tick(world, expiry, rng).world.locations.workspace.encounter).toBeNull();
    expect(tick(world, expiry, rng, null).world.locations.workspace.encounter).toBeNull();
  });
});

describe('竞态双子的遭遇（B8）', () => {
  const NOW = new Date(2026, 10, 26, 11, 20).getTime();

  it('005 的遭遇带 twins: { left: 2 }；其他精灵没有 twins 字段', () => {
    expect(createEncounter('005', 'workspace', NOW, createRng(1)).twins).toEqual({ left: 2 });
    const plain = createEncounter('001', 'workspace', NOW, createRng(1));
    expect(plain).not.toHaveProperty('twins');
  });

  it('强制刷出的双子也是两只', () => {
    const forced = forceSpawn(createWorld(NOW), 'workspace', '005', NOW, createRng(1));
    expect(encounterOf(forced.world, 'workspace').twins).toEqual({ left: 2 });
  });

  it('读档时 twins 合法就保留，left 不是 1 或 2、firstSchedule 不合法则整份世界判为坏档', () => {
    const world = forceSpawn(createWorld(NOW), 'workspace', '005', NOW, createRng(1)).world;
    const restored = parseWorld(JSON.parse(JSON.stringify(world)));
    expect(restored && encounterOf(restored, 'workspace').twins).toEqual({ left: 2 });

    const bad = JSON.parse(JSON.stringify(world));
    bad.locations.workspace.encounter.twins = { left: 3 };
    expect(parseWorld(bad)).toBeNull();

    const badSchedule = JSON.parse(JSON.stringify(world));
    badSchedule.locations.workspace.encounter.twins = { left: 1, firstSchedule: 'noon' };
    expect(parseWorld(badSchedule)).toBeNull();
  });
});

describe('locationOfEncounter（C6，S34）', () => {
  it('按遭遇编号找到它所在的地点；没有这只遭遇返回 null', () => {
    const now = new Date(2026, 10, 26, 11, 20).getTime();
    const spawned = forceSpawn(createWorld(now), 'server-room', '008', now, createRng(3));
    const id = spawned.world.locations['server-room'].encounter?.id ?? '';
    expect(id).not.toBe('');
    expect(locationOfEncounter(spawned.world, id)).toBe('server-room');
    expect(locationOfEncounter(spawned.world, 'nope')).toBeNull();
    expect(locationOfEncounter(createWorld(now), id)).toBeNull();
  });
});

describe('地图区域：tick 只推进 active 的地点（E2）', () => {
  it('传了 active 只推进这些地点，其余地点原样保留', () => {
    const world = createWorld(WED_0930);
    const result = tick(world, WED_0930, createRng(21), null, ['workspace']);
    expect(encounterOf(result.world, 'workspace').createdAt).toBe(WED_0930);
    for (const loc of LOCATION_IDS) {
      if (loc !== 'workspace') {
        expect(result.world.locations[loc]).toBe(world.locations[loc]);
      }
    }
    expect(result.events.every((e) => e.location === 'workspace')).toBe(true);
  });

  it('不传 active 与传全部地点的结果一样（老调用不变）', () => {
    const all = tick(createWorld(WED_0930), WED_0930, createRng(22));
    const explicit = tick(createWorld(WED_0930), WED_0930, createRng(22), null, LOCATION_IDS);
    expect(explicit).toEqual(all);
  });
});

describe('地图区域：旧存档补地点（E8）', () => {
  /** 删掉一个地点的旧存档（没有新地点的那种）。 */
  function oldSave(location: LocationId): { version: number; locations: Record<string, unknown> } {
    const raw = JSON.parse(JSON.stringify(createWorld(WED_0930))) as {
      version: number;
      locations: Record<string, unknown>;
    };
    delete raw.locations[location];
    return raw;
  }

  it('缺的地点补成没有遭遇、立即可刷新的状态；不认识的地点丢掉；不判坏档', () => {
    const raw = oldSave('editor');
    raw.locations.atlantis = { encounter: null, nextRefreshAt: 0, empty: false };
    const restored = parseWorld(raw);
    expect(restored).not.toBeNull();
    expect(restored?.locations.editor).toEqual({ encounter: null, nextRefreshAt: 0, empty: false });
    expect(Object.keys(restored?.locations ?? {})).toHaveLength(LOCATION_IDS.length);
    expect(Object.keys(restored?.locations ?? {})).not.toContain('atlantis');
  });

  it('补上的地点在解锁后的第一次推进就刷新', () => {
    const restored = parseWorld(oldSave('editor'));
    expect(restored).not.toBeNull();
    if (restored === null) {
      return;
    }
    const result = tick(restored, WED_0930, createRng(24), null, ['editor']);
    expect(result.events).toContainEqual(expect.objectContaining({ location: 'editor' }));
    const state = result.world.locations.editor;
    expect(state.encounter !== null || state.empty).toBe(true);
  });

  it('存在但结构坏了的地点仍然判坏档', () => {
    const raw = JSON.parse(JSON.stringify(createWorld(WED_0930)));
    raw.locations.workspace.nextRefreshAt = 'soon';
    expect(parseWorld(raw)).toBeNull();
  });
});

describe('地图区域：遭遇等级加区域加成（E3）', () => {
  it('同一个随机数源下，所在区域的加成加到等级上', () => {
    const plain = createEncounter('001', 'workspace', WED_0930, createRng(25));
    const legacy = createEncounter('001', 'cobol-vault', WED_0930, createRng(25));
    expect(legacy.level).toBe(Math.min(battleConfig.maxLevel, plain.level + 14));
  });
});

describe('第二批特殊捕捉的遭遇字段（12 文档 2.2）', () => {
  it('注释幽灵刷出来时还没取消注释；弹窗水母没回答过；回滚鼹鼠的免费次数从 0 开始', () => {
    expect(createEncounter('114', 'comment-graveyard', WED_0930, createRng(3))).toMatchObject({
      uncommented: false,
    });
    expect(createEncounter('060', 'tab-sea', WED_0930, createRng(3))).toMatchObject({
      popupAnswered: false,
    });
    expect(createEncounter('085', 'database', WED_0930, createRng(3))).toMatchObject({
      rolledBack: 0,
    });
    const plain = createEncounter('001', 'workspace', WED_0930, createRng(3));
    expect(plain.uncommented).toBeUndefined();
    expect(plain.popupAnswered).toBeUndefined();
    expect(plain.rolledBack).toBeUndefined();
  });

  it('读档：字段类型对就保留；类型不对整份世界判为坏档；老遭遇没有这些字段也能读回来', () => {
    const world = createWorld(WED_0930);
    world.locations.database = {
      encounter: createEncounter('085', 'database', WED_0930, createRng(3)),
      nextRefreshAt: WED_0930,
      empty: false,
    };
    const restored = parseWorld(JSON.parse(JSON.stringify(world)));
    expect(restored?.locations.database.encounter?.rolledBack).toBe(0);

    const badCount = JSON.parse(JSON.stringify(world));
    badCount.locations.database.encounter.rolledBack = 'one';
    expect(parseWorld(badCount)).toBeNull();

    const badFlag = JSON.parse(JSON.stringify(world));
    badFlag.locations.database.encounter.uncommented = 'yes';
    expect(parseWorld(badFlag)).toBeNull();

    const legacy = JSON.parse(JSON.stringify(world));
    delete legacy.locations.database.encounter.rolledBack;
    const restoredLegacy = parseWorld(legacy);
    expect(restoredLegacy).not.toBeNull();
    expect(restoredLegacy?.locations.database.encounter?.rolledBack).toBeUndefined();
  });
});

/** 指定地点放一只遭遇（不经过 tick），其余地点保持新世界的样子。 */
function withEncounter(location: LocationId, creatureId: string, now: number): WorldState {
  const world = createWorld(now);
  world.locations[location] = {
    encounter: createEncounter(creatureId, location, now, createRng(7)),
    nextRefreshAt: now,
    empty: false,
  };
  return world;
}

describe('第二批特殊捕捉的世界规则（12 文档 2.2）', () => {
  const PORT = 'container-port';

  it('僵尸进程蟹机会用完逃跑：记下待回来的那只，3 分钟后在同一地点刷出（同一编号、新个体、记为第 1 次回来）', () => {
    const start = withEncounter(PORT, '077', WED_0930);
    expect(start.locations[PORT].encounter?.returns).toBe(0);
    const escaped = endEncounter(start, PORT, WED_0930, 'escaped', createRng(5));
    expect(escaped.events).toEqual([
      { at: WED_0930, type: 'escaped', location: PORT, creatureId: '077' },
    ]);
    expect(escaped.world.locations[PORT]).toEqual({
      encounter: null,
      nextRefreshAt: WED_0930 + 3 * MIN,
      empty: false,
      respawn: { creatureId: '077', returns: 0 },
    });

    const early = tick(escaped.world, WED_0930 + 3 * MIN - 1, createRng(5));
    expect(early.world.locations[PORT].encounter).toBeNull();

    const back = tick(escaped.world, WED_0930 + 3 * MIN, createRng(5));
    const returned = encounterOf(back.world, PORT);
    expect(returned.creatureId).toBe('077');
    expect(returned.returns).toBe(1);
    expect(returned.attemptsLeft).toBe(spawnConfig.attempts);
    expect(returned.createdAt).toBe(WED_0930 + 3 * MIN);
    expect(back.world.locations[PORT].respawn).toBeUndefined();
    expect(back.events).toContainEqual({
      at: WED_0930 + 3 * MIN,
      type: 'return',
      location: PORT,
      creatureId: '077',
    });
  });

  it('僵尸进程蟹回来两次后第 3 次逃跑就真走了：不再记回来，倒计时是普通的随机刷新间隔', () => {
    let world = withEncounter(PORT, '077', WED_0930);
    world = endEncounter(world, PORT, WED_0930, 'escaped', createRng(5)).world;
    world = tick(world, WED_0930 + 3 * MIN, createRng(5)).world;

    const second = WED_0930 + 10 * MIN;
    world = endEncounter(world, PORT, second, 'escaped', createRng(5)).world;
    expect(world.locations[PORT].respawn).toEqual({ creatureId: '077', returns: 1 });
    world = tick(world, second + 3 * MIN, createRng(5)).world;
    expect(encounterOf(world, PORT).returns).toBe(2);

    const third = second + 10 * MIN;
    world = endEncounter(world, PORT, third, 'escaped', createRng(5)).world;
    expect(world.locations[PORT].respawn).toBeUndefined();
    expectRefreshFrom(world.locations[PORT].nextRefreshAt, third);
  });

  it('僵尸进程蟹被放走、离开、打倒、抓到、清空都不回来；其他精灵逃跑也不回来', () => {
    for (const reason of ['released', 'left', 'defeated', 'caught', 'cleared'] as const) {
      const world = endEncounter(
        withEncounter(PORT, '077', WED_0930),
        PORT,
        WED_0930,
        reason,
        createRng(5),
      );
      expect(world.world.locations[PORT].respawn, reason).toBeUndefined();
    }
    const plain = endEncounter(
      withEncounter('workspace', '001', WED_0930),
      'workspace',
      WED_0930,
      'escaped',
      createRng(5),
    );
    expect(plain.world.locations.workspace.respawn).toBeUndefined();
  });

  it('僵尸的回来记录读档保留，结构不对判为坏档；老存档没有这个字段也能读回来；sanitizeWorld 不丢它', () => {
    const escaped = endEncounter(
      withEncounter(PORT, '077', WED_0930),
      PORT,
      WED_0930,
      'escaped',
      createRng(5),
    );
    const json = JSON.parse(JSON.stringify(escaped.world));
    expect(parseWorld(json)?.locations[PORT].respawn).toEqual({ creatureId: '077', returns: 0 });
    expect(sanitizeWorld(escaped.world, WED_0930).locations[PORT].respawn).toEqual({
      creatureId: '077',
      returns: 0,
    });

    const badReturns = JSON.parse(JSON.stringify(escaped.world));
    badReturns.locations[PORT].respawn.returns = -1;
    expect(parseWorld(badReturns)).toBeNull();

    const legacy = JSON.parse(JSON.stringify(escaped.world));
    delete legacy.locations[PORT].respawn;
    expect(parseWorld(legacy)?.locations[PORT].respawn).toBeUndefined();
  });

  it('回来次数、一窝序号、伪装的字段：类型对就保留，类型不对整份世界判为坏档', () => {
    const world = withEncounter('tab-sea', '058', WED_0930);
    const json = JSON.parse(JSON.stringify(world));
    expect(parseWorld(json)?.locations['tab-sea'].encounter?.litter).toBe(1);

    for (const [field, value] of [
      ['returns', 'one'],
      ['litter', null],
      ['disguise', 84],
    ] as const) {
      const bad = JSON.parse(JSON.stringify(world));
      bad.locations['tab-sea'].encounter[field] = value;
      expect(parseWorld(bad), field).toBeNull();
    }
  });

  it('标签页仓鼠：新刷的是第 1 只；nextLitter 给下一只（新个体、机会满、第 2 只），一窝最多 3 只', () => {
    const rng = createRng(9);
    const first = createEncounter('058', 'tab-sea', WED_0930, rng);
    expect(first.litter).toBe(1);

    const second = nextLitter(first, WED_0930 + MIN, rng);
    expect(second).not.toBeNull();
    expect(second).toMatchObject({
      creatureId: '058',
      location: 'tab-sea',
      litter: 2,
      attemptsLeft: spawnConfig.attempts,
      createdAt: WED_0930 + MIN,
    });
    expect(second?.id).not.toBe(first.id);

    const third = nextLitter(second ?? first, WED_0930 + 2 * MIN, rng);
    expect(third).toMatchObject({ litter: 3 });
    expect(nextLitter(third ?? first, WED_0930 + 3 * MIN, rng)).toBeNull();
    expect(
      nextLitter(createEncounter('001', 'workspace', WED_0930, rng), WED_0930, rng),
    ).toBeNull();
  });

  it('脏读狐刷出来时伪装成同地点的其他普通精灵：不是自己、没有 special、wild 为 true；同一个种子结果稳定', () => {
    const a = createEncounter('084', 'database', WED_0930, createRng(21));
    const b = createEncounter('084', 'database', WED_0930, createRng(21));
    expect(a.disguise).toBeDefined();
    expect(a.disguise).toBe(b.disguise);

    for (let seed = 1; seed <= 40; seed++) {
      const e = createEncounter('084', 'database', WED_0930, createRng(seed));
      const disguise = findCreature(e.disguise ?? '');
      expect(disguise.id).not.toBe('084');
      expect(disguise.special).toBeUndefined();
      expect(disguise.wild).toBe(true);
      // 数据库有普通精灵（082、083、086），伪装从这里面选
      expect(disguise.habitats.some((h) => h.location === 'database')).toBe(true);
    }
    expect(createEncounter('001', 'workspace', WED_0930, createRng(21)).disguise).toBeUndefined();
  });

  it('迷路羊没打中：搬到开放的、没有遭遇的地点（不含原地点）；没有候选返回 null；不是迷路羊也返回 null', () => {
    const rng = createRng(4);
    const world = withEncounter('page-404', '067', WED_0930);
    const open: LocationId[] = ['page-404', 'workspace', 'pantry'];
    const to = lostSheepTarget(world, 'page-404', open, rng);
    expect(to === 'workspace' || to === 'pantry').toBe(true);

    const busy = withEncounter('workspace', '001', WED_0930);
    busy.locations['page-404'] = world.locations['page-404'];
    busy.locations.pantry = withEncounter('pantry', '001', WED_0930).locations.pantry;
    expect(lostSheepTarget(busy, 'page-404', open, rng)).toBeNull();

    expect(lostSheepTarget(world, 'page-404', ['page-404'], rng)).toBeNull();
    expect(
      lostSheepTarget(withEncounter('workspace', '001', WED_0930), 'workspace', open, rng),
    ).toBeNull();
  });

  it('迷路羊搬走：原地点空、开始刷新倒计时；新地点有这只，剩余机会（已扣过）和出现时间不变；事件写 moved', () => {
    const now = WED_0930;
    const start = withEncounter('page-404', '067', now);
    const hit = start.locations['page-404'].encounter as Encounter;
    start.locations['page-404'] = {
      ...start.locations['page-404'],
      encounter: { ...hit, attemptsLeft: 2 },
    };

    const later = now + 5 * MIN;
    const moved = moveEncounter(start, 'page-404', 'pantry', later, createRng(5));
    expect(moved.world.locations['page-404']).toEqual({
      encounter: null,
      nextRefreshAt: expect.any(Number),
      empty: false,
    });
    expectRefreshFrom(moved.world.locations['page-404'].nextRefreshAt, later);
    expect(moved.world.locations.pantry.encounter).toMatchObject({
      id: hit.id,
      creatureId: '067',
      location: 'pantry',
      attemptsLeft: 2,
      createdAt: now,
    });
    expect(moved.events).toEqual([
      { at: later, type: 'moved', location: 'page-404', toLocation: 'pantry', creatureId: '067' },
    ]);
    // 目标地点已经有遭遇：不能搬过去
    const crowded = withEncounter('page-404', '067', now);
    crowded.locations.pantry = withEncounter('pantry', '001', now).locations.pantry;
    expect(() => moveEncounter(crowded, 'page-404', 'pantry', later, createRng(5))).toThrow();
  });
});

describe('广播喇叭花的引来（J3，12 文档 2.3）', () => {
  it('地点空着：生成一只新个体，机会满、标记 fromHorn，其他地点不变', () => {
    const now = WED_0930;
    const world = createWorld(now);
    const next = hornArrival(world, 'message-queue', '081', now, createRng(3));
    const encounter = next?.locations['message-queue'].encounter;
    expect(encounter).toMatchObject({
      creatureId: '081',
      location: 'message-queue',
      createdAt: now,
      attemptsLeft: spawnConfig.attempts,
      fromHorn: true,
    });
    expect(next?.locations.pantry).toEqual(world.locations.pantry);
  });

  it('地点上已经有遭遇：返回 null', () => {
    const now = WED_0930;
    const world = withEncounter('message-queue', '019', now);
    expect(hornArrival(world, 'message-queue', '081', now, createRng(3))).toBeNull();
  });

  it('地点上有等着回来的僵尸进程蟹：返回 null，不盖掉它的回来记录', () => {
    const now = WED_0930;
    const world = createWorld(now);
    world.locations['message-queue'] = {
      encounter: null,
      nextRefreshAt: now + MIN,
      empty: false,
      respawn: { creatureId: '077', returns: 1 },
    };
    expect(hornArrival(world, 'message-queue', '081', now, createRng(3))).toBeNull();
  });
});
