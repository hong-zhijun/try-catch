import { describe, expect, it } from 'vitest';
import { captureConfig } from '../data/capture-config';
import { createRng } from './rng';
import {
  captureParams,
  displayInfo,
  hitZone,
  isHidden,
  onPageHidden,
  onPageVisible,
} from './specials';
import { createEncounter, type Encounter } from './world';

const NOW = new Date(2026, 10, 26, 11, 20).getTime();
const SEC = 1000;
const MIN = 60_000;

function encounter(creatureId: string, overrides: Partial<Encounter> = {}): Encounter {
  return {
    id: '0123456789ab',
    creatureId,
    location: 'workspace',
    level: 3,
    traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
    shiny: false,
    createdAt: NOW,
    attemptsLeft: 3,
    ...overrides,
  };
}

describe('普通精灵的钩子', () => {
  it('captureParams 按稀有度取 captureConfig，显示缩放为 1', () => {
    expect(captureParams(encounter('001'), NOW)).toEqual({
      ...captureConfig.debug,
      displayScale: 1,
    });
    expect(captureParams(encounter('034'), NOW)).toEqual({
      ...captureConfig.fatal,
      displayScale: 1,
    });
  });

  it('hitZone 原样返回显示判定区', () => {
    const zone = { start: 0.4, width: 0.2 };
    expect(hitZone(zone, encounter('001'))).toBe(zone);
  });

  it('isHidden 为 false', () => {
    expect(isHidden(encounter('001'))).toBe(false);
  });

  it('displayInfo 显示真实名称，unknown 为 false', () => {
    expect(displayInfo(encounter('001'))).toEqual({ name: '警告虫', unknown: false });
    expect(displayInfo(encounter('001')).rarityText).toBeUndefined();
  });

  it('createEncounter 不会给普通精灵加隐身字段', () => {
    const created = createEncounter('001', 'workspace', NOW, createRng(1));
    expect(created.hidden).toBeUndefined();
    expect(created.hiddenAccumMs).toBeUndefined();
    expect(created.origin).toBeUndefined();
  });
});

describe('海森堡虫', () => {
  it('生成遭遇时默认隐身，后台累计从 0 开始', () => {
    const created = createEncounter('004', 'workspace', NOW, createRng(2));
    expect(created.hidden).toBe(true);
    expect(created.hiddenAccumMs).toBe(0);
    expect(created.hiddenSince).toBeUndefined();
    expect(isHidden(created)).toBe(true);
  });

  it('切到后台时记下时刻；重复切到后台不覆盖第一次的时刻', () => {
    const hidden = encounter('004', { hidden: true, hiddenAccumMs: 0 });
    const first = onPageHidden(hidden, NOW + 1000);
    expect(first.hiddenSince).toBe(NOW + 1000);
    const second = onPageHidden(first, NOW + 2000);
    expect(second).toBe(first);
  });

  it('页面一直可见时不会现身', () => {
    const hidden = encounter('004', { hidden: true, hiddenAccumMs: 0 });
    const result = onPageVisible(hidden, NOW + 60 * MIN);
    expect(result.encounter).toBe(hidden);
    expect(result.revealed).toBe(false);
    expect(isHidden(hidden)).toBe(true);
  });

  it('不到 10 秒不现身，累计清掉切走时刻', () => {
    const hidden = encounter('004', { hidden: true, hiddenAccumMs: 0 });
    const left = onPageHidden(hidden, NOW);
    const result = onPageVisible(left, NOW + 9 * SEC);
    expect(result.revealed).toBe(false);
    expect(result.encounter.hidden).toBe(true);
    expect(result.encounter.hiddenAccumMs).toBe(9 * SEC);
    expect(result.encounter.hiddenSince).toBeUndefined();
  });

  it('满 10 秒回来才现身', () => {
    const hidden = encounter('004', { hidden: true, hiddenAccumMs: 0 });
    const left = onPageHidden(hidden, NOW);
    const result = onPageVisible(left, NOW + 10 * SEC);
    expect(result.revealed).toBe(true);
    expect(result.encounter.hidden).toBe(false);
    expect(result.encounter.hiddenAccumMs).toBe(10 * SEC);
    expect(isHidden(result.encounter)).toBe(false);
  });

  it('多次切走累加，够 10 秒才现身', () => {
    const hidden = encounter('004', { hidden: true, hiddenAccumMs: 0 });

    const firstLeave = onPageHidden(hidden, NOW);
    const firstBack = onPageVisible(firstLeave, NOW + 6 * SEC);
    expect(firstBack.revealed).toBe(false);
    expect(firstBack.encounter.hiddenAccumMs).toBe(6 * SEC);

    const secondLeave = onPageHidden(firstBack.encounter, NOW + 6 * SEC);
    const secondBack = onPageVisible(secondLeave, NOW + 11 * SEC);
    expect(secondBack.revealed).toBe(true);
    expect(secondBack.encounter.hidden).toBe(false);
    expect(secondBack.encounter.hiddenAccumMs).toBe(11 * SEC);
  });

  it('不是隐身状态时前后台切换没有作用', () => {
    const normal = encounter('001');
    expect(onPageHidden(normal, NOW)).toBe(normal);
    expect(onPageVisible(normal, NOW)).toEqual({ encounter: normal, revealed: false });
  });
});

describe('滴答姆', () => {
  function tickSlime(elapsedMs = 0): Encounter {
    return encounter('006', { createdAt: NOW - elapsedMs });
  }

  it('阶段 0：显示 1.0 倍，判定区 1.0 倍', () => {
    expect(captureParams(tickSlime(0), NOW)).toEqual({
      zoneWidth: captureConfig.info.zoneWidth,
      oneWayMs: captureConfig.info.oneWayMs,
      displayScale: 1,
    });
  });

  it('阶段 1：显示 1.2 倍，判定区 0.85 倍', () => {
    const params = captureParams(tickSlime(10 * MIN), NOW);
    expect(params.displayScale).toBe(1.2);
    expect(params.zoneWidth).toBeCloseTo(captureConfig.info.zoneWidth * 0.85);
  });

  it('阶段 2：显示 1.4 倍，判定区 0.7 倍', () => {
    const params = captureParams(tickSlime(20 * MIN), NOW);
    expect(params.displayScale).toBe(1.4);
    expect(params.zoneWidth).toBeCloseTo(captureConfig.info.zoneWidth * 0.7);
  });

  it('三个阶段的分界点：9:59 / 10:00 / 19:59 / 20:00', () => {
    expect(captureParams(tickSlime(10 * MIN - SEC), NOW).displayScale).toBe(1);
    expect(captureParams(tickSlime(10 * MIN), NOW).displayScale).toBe(1.2);
    expect(captureParams(tickSlime(20 * MIN - SEC), NOW).displayScale).toBe(1.2);
    expect(captureParams(tickSlime(20 * MIN), NOW).displayScale).toBe(1.4);
  });

  it('溢出姆按 ERROR 参数捕捉，显示缩放回到 1', () => {
    expect(captureParams(encounter('007'), NOW)).toEqual({
      ...captureConfig.error,
      displayScale: 1,
    });
  });
});

describe('差一虫', () => {
  it('实际判定区向右偏移一个判定区的宽度，宽度不变', () => {
    const zone = { start: 0.4, width: 0.2 };
    const hit = hitZone(zone, encounter('009'));
    expect(hit.start).toBeCloseTo(0.6);
    expect(hit.width).toBe(0.2);
  });

  it('右侧放不下时改为向左偏移', () => {
    const zone = { start: 0.7, width: 0.2 };
    const hit = hitZone(zone, encounter('009'));
    expect(hit.start).toBeCloseTo(0.5);
    expect(hit.width).toBe(0.2);
  });

  it('刚好放得下时仍然向右偏移', () => {
    const zone = { start: 0.6, width: 0.2 };
    expect(hitZone(zone, encounter('009'))).toEqual({ start: 0.8, width: 0.2 });
  });

  it('不影响其他精灵', () => {
    const zone = { start: 0.7, width: 0.2 };
    expect(hitZone(zone, encounter('001'))).toBe(zone);
  });
});

describe('空指针', () => {
  it('未抓到过时显示 null / undefined，unknown 为 true', () => {
    expect(displayInfo(encounter('010'))).toEqual({
      name: 'null',
      rarityText: 'undefined',
      unknown: true,
    });
    expect(displayInfo(encounter('010'), [])).toEqual({
      name: 'null',
      rarityText: 'undefined',
      unknown: true,
    });
  });

  it('抓到之后显示真实名称和稀有度', () => {
    expect(displayInfo(encounter('010'), ['010'])).toEqual({
      name: '空指针',
      unknown: false,
    });
    expect(displayInfo(encounter('010'), ['010']).rarityText).toBeUndefined();
  });

  it('其他精灵不受图鉴状态影响', () => {
    expect(displayInfo(encounter('004'), ['010']).name).toBe('海森堡虫');
  });
});

describe('竞态双子只剩一只（B8）', () => {
  it('两只都在时显示缩放为 1；只剩一只时缩小到 specialConfig.raceTwins.singleDisplayScale（0.8）', () => {
    const both = encounter('005', { twins: { left: 2 } });
    const one = encounter('005', { twins: { left: 1 } });
    expect(captureParams(both, NOW).displayScale).toBe(1);
    expect(captureParams(one, NOW).displayScale).toBe(0.8);
    // 判定区宽度不变
    expect(captureParams(one, NOW).zoneWidth).toBe(captureParams(both, NOW).zoneWidth);
  });
});
