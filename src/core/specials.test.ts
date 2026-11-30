import { describe, expect, it } from 'vitest';
import { captureConfig } from '../data/capture-config';
import { specialConfig } from '../data/special-config';
import { rollZone } from './capture';
import { createRng } from './rng';
import {
  afterMiss,
  barLook,
  barPos,
  bandVisible,
  captureParams,
  displayInfo,
  hitZone,
  isCommented,
  isDisguised,
  isHidden,
  isPopupPending,
  leaveLabelOf,
  missCost,
  onPageHidden,
  onPageVisible,
  rollAimZone,
  shownCreatureOf,
  spriteCaptureParams,
  withoutDisguise,
  zoneHitOf,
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

describe('Vim 隐士（054）：判定区更窄', () => {
  it('判定区乘 vim.zoneWidthScale，其余参数照常', () => {
    const params = captureParams(encounter('054'), NOW);
    expect(params.zoneWidth).toBeCloseTo(
      captureConfig.warn.zoneWidth * specialConfig.vim.zoneWidthScale,
    );
    expect(params.oneWayMs).toBe(captureConfig.warn.oneWayMs);
    expect(params.displayScale).toBe(1);
  });

  it('离开按钮的文字是 :q!，其余精灵是「离开」', () => {
    expect(leaveLabelOf(encounter('054'))).toBe(':q!');
    expect(leaveLabelOf(encounter('001'))).toBe('离开');
  });
});

describe('打断点的花样（11 文档 2.1）', () => {
  it('光标萤：亮 700ms、灭 500ms，从亮开始；边界 699 / 700 / 1199 / 1200 ms', () => {
    const cursor = encounter('035');
    expect(bandVisible(cursor, 0)).toBe(true);
    expect(bandVisible(cursor, 699)).toBe(true);
    expect(bandVisible(cursor, 700)).toBe(false);
    expect(bandVisible(cursor, 1199)).toBe(false);
    expect(bandVisible(cursor, 1200)).toBe(true);
    expect(bandVisible(cursor, 2 * 1200 + 700)).toBe(false);
  });

  it('光标萤：灭着的时候打中位置也算没打中；亮着时按位置判', () => {
    const cursor = encounter('035');
    const zone = { start: 0.3, width: 0.2 };
    const rng = createRng(1);
    expect(zoneHitOf(cursor, 0.4, 100, zone, rng)).toBe(true);
    expect(zoneHitOf(cursor, 0.4, 800, zone, rng)).toBe(false);
    expect(zoneHitOf(cursor, 0.9, 100, zone, rng)).toBe(false);
  });

  it('其他精灵的报错段永远亮', () => {
    expect(bandVisible(encounter('001'), 800)).toBe(true);
  });

  it('单步蜗：位置按整行取整（每格一行），滚一圈的总时间不变', () => {
    const snail = encounter('046');
    const oneWayMs = 2400; // 24 格，每格 100ms
    expect(barPos(snail, 150, oneWayMs)).toBeCloseTo(1 / 24);
    expect(barPos(snail, 1190, oneWayMs)).toBeCloseTo(11 / 24);
    expect(barPos(snail, 2550, oneWayMs)).toBeCloseTo(1 / 24);
  });

  it('普通精灵的位置照常是连续的 scrollPos', () => {
    expect(barPos(encounter('001'), 800, 1600)).toBe(0.5);
  });

  it('魔数黑猫：报错段的起点固定在 42%，不再随机', () => {
    const zone = rollAimZone(encounter('117'), 0.18, createRng(1));
    expect(zone).toEqual({ start: 0.42, width: 0.18 });
    expect(rollAimZone(encounter('117'), 0.18, createRng(99))).toEqual(zone);
  });

  it('魔数黑猫：放不下时贴着底，start = min(0.42, 1 − width)', () => {
    const zone = rollAimZone(encounter('117'), 0.7, createRng(1));
    expect(zone.start).toBeCloseTo(0.3);
    expect(zone.width).toBe(0.7);
  });

  it('其他精灵的判定区照常随机（同一个种子和 rollZone 一样）', () => {
    expect(rollAimZone(encounter('001'), 0.3, createRng(5))).toEqual(rollZone(0.3, createRng(5)));
  });

  it('NaN 精：打中几率按种子稳定（0.3），和停的位置、判定区都无关', () => {
    const nan = encounter('073');
    const zone = { start: 0, width: 0.1 };
    const draws = createRng(7);
    const expected = Array.from({ length: 20 }, () => draws.chance(specialConfig.nan.hitChance));
    const rng = createRng(7);
    const actual = Array.from({ length: 20 }, (_, index) =>
      zoneHitOf(nan, index % 2 === 0 ? 0.05 : 0.95, 0, zone, rng),
    );
    expect(actual).toEqual(expected);
  });

  it('长相：NaN 精是 nan，白屏幽灵是 white，其余是 normal', () => {
    expect(barLook(encounter('073'))).toBe('nan');
    expect(barLook(encounter('070'))).toBe('white');
    expect(barLook(encounter('001'))).toBe('normal');
  });
});

describe('回滚鼹鼠（085）与 Vim 隐士（054）：没中的代价', () => {
  it('回滚鼹鼠：前 freeMisses（1）次没抓到不扣机会、捕获块退回，用掉一次免费次数', () => {
    const rollback = encounter('085', { rolledBack: 0 });
    expect(missCost(rollback)).toEqual({ attemptsCost: 0, refund: true, note: 'rollback' });
    const after = afterMiss(rollback, missCost(rollback));
    expect(after.rolledBack).toBe(1);
    expect(missCost(after)).toEqual({ attemptsCost: 1, refund: false });
  });

  it('回滚鼹鼠：没有 rolledBack 字段的老遭遇当作还没用过', () => {
    expect(missCost(encounter('085'))).toEqual({ attemptsCost: 0, refund: true, note: 'rollback' });
  });

  it('afterMiss 不修改入参；普通的没中原样返回', () => {
    const rollback = encounter('085');
    const next = afterMiss(rollback, missCost(rollback));
    expect(rollback.rolledBack).toBeUndefined();
    expect(next).not.toBe(rollback);
    const normal = encounter('001');
    expect(afterMiss(normal, missCost(normal))).toBe(normal);
  });

  it('Vim 隐士：剩 2 次以上没中照常扣；剩 1 次没中不扣，结果行写「它也退不出去」', () => {
    expect(missCost(encounter('054', { attemptsLeft: 2 }))).toEqual({
      attemptsCost: 1,
      refund: false,
    });
    expect(missCost(encounter('054', { attemptsLeft: 1 }))).toEqual({
      attemptsCost: 0,
      refund: false,
      note: 'vim-stuck',
    });
  });

  it('其他精灵没中照常扣一次，不退捕获块', () => {
    expect(missCost(encounter('001'))).toEqual({ attemptsCost: 1, refund: false });
  });
});

describe('注释幽灵（114）与弹窗水母（060）', () => {
  it('注释幽灵没点「取消注释」时是注释状态；取消后不是；老遭遇没有字段也算注释', () => {
    expect(isCommented(encounter('114', { uncommented: false }))).toBe(true);
    expect(isCommented(encounter('114'))).toBe(true);
    expect(isCommented(encounter('114', { uncommented: true }))).toBe(false);
    expect(isCommented(encounter('001'))).toBe(false);
  });

  it('弹窗水母没回答过就要弹；允许或拒绝之后不再弹', () => {
    expect(isPopupPending(encounter('060'))).toBe(true);
    expect(isPopupPending(encounter('060', { popupAnswered: false }))).toBe(true);
    expect(isPopupPending(encounter('060', { popupAnswered: true }))).toBe(false);
    expect(isPopupPending(encounter('001'))).toBe(false);
  });
});

describe('脏读狐（084）的伪装与揭晓（11 文档 2.2）', () => {
  it('displayInfo：有伪装时显示伪装的名字，并给出 disguisedAs；去掉伪装后是真名，没有 disguisedAs 字段', () => {
    const disguised = encounter('084', { disguise: '001' });
    expect(displayInfo(disguised)).toEqual({ name: '警告虫', unknown: false, disguisedAs: '001' });
    expect(isDisguised(disguised)).toBe(true);

    const revealed = withoutDisguise(disguised);
    expect(displayInfo(revealed)).toEqual({ name: '脏读狐', unknown: false });
    expect(displayInfo(revealed).disguisedAs).toBeUndefined();
    expect(isDisguised(revealed)).toBe(false);
    // 不修改入参
    expect(disguised.disguise).toBe('001');
  });

  it('shownCreatureOf：伪装时是伪装的那只（立绘、稀有度、族群、编号都按它），揭晓后和没有伪装的都是真身', () => {
    const disguised = encounter('084', { disguise: '001' });
    expect(shownCreatureOf(disguised).id).toBe('001');
    expect(shownCreatureOf(withoutDisguise(disguised)).id).toBe('084');
    expect(shownCreatureOf(encounter('084')).id).toBe('084');
  });

  it('伪装不改判定：捕捉参数仍按真身的稀有度算', () => {
    const disguised = encounter('084', { disguise: '034' });
    expect(captureParams(disguised, NOW)).toEqual({ ...captureConfig.info, displayScale: 1 });
  });
});

describe('闹钟鸡（103）的整点加宽（11 文档 2.2）', () => {
  const info = captureConfig.info.zoneWidth;
  const alarm = () => encounter('103');

  it('整点那一分钟（本地时间分钟为 0）判定区乘 onTheHourZoneScale，其余分钟不变', () => {
    const onHour = new Date(2026, 10, 26, 13, 0).getTime();
    const nextMinute = new Date(2026, 10, 26, 13, 1).getTime();
    expect(captureParams(alarm(), onHour).zoneWidth).toBeCloseTo(
      info * specialConfig.alarm.onTheHourZoneScale,
    );
    expect(captureParams(alarm(), nextMinute).zoneWidth).toBeCloseTo(info);
  });

  it('00:00 那一分钟宽度翻倍，00:01 不翻倍', () => {
    const midnight = new Date(2026, 10, 26, 0, 0).getTime();
    const oneMinuteLater = new Date(2026, 10, 26, 0, 1).getTime();
    expect(captureParams(alarm(), midnight).zoneWidth).toBeCloseTo(info * 2);
    expect(captureParams(alarm(), oneMinuteLater).zoneWidth).toBeCloseTo(info);
  });

  it('spriteCaptureParams 不含整点加宽（页面的阶段判断用它，免得打断点时被重置）；其他精灵整点不加宽', () => {
    const onHour = new Date(2026, 10, 26, 13, 0).getTime();
    expect(spriteCaptureParams(alarm(), onHour).zoneWidth).toBeCloseTo(info);
    expect(captureParams(encounter('001'), onHour)).toEqual({
      ...captureConfig.debug,
      displayScale: 1,
    });
  });
});
