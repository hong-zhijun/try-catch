import { describe, expect, it } from 'vitest';
import { captureConfig } from '../data/capture-config';
import { captureParams, displayInfo, hitZone, isHidden } from './specials';
import type { Encounter } from './world';

const NOW = new Date(2026, 10, 26, 11, 20).getTime();

function encounter(creatureId: string): Encounter {
  return {
    id: '0123456789ab',
    creatureId,
    location: 'workspace',
    level: 3,
    traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
    shiny: false,
    createdAt: NOW,
    attemptsLeft: 3,
  };
}

describe('captureParams', () => {
  it('默认按精灵稀有度取 captureConfig，显示缩放为 1', () => {
    expect(captureParams(encounter('001'), NOW)).toEqual({
      ...captureConfig.debug,
      displayScale: 1,
    });
    expect(captureParams(encounter('034'), NOW)).toEqual({
      ...captureConfig.fatal,
      displayScale: 1,
    });
  });

  it('DEBUG 比 FATAL 好抓：判定区更宽、指针更慢', () => {
    const debug = captureParams(encounter('001'), NOW);
    const fatal = captureParams(encounter('034'), NOW);
    expect(debug.zoneWidth).toBeGreaterThan(fatal.zoneWidth);
    expect(debug.oneWayMs).toBeGreaterThan(fatal.oneWayMs);
  });
});

describe('hitZone', () => {
  it('默认原样返回显示判定区', () => {
    const zone = { start: 0.4, width: 0.2 };
    expect(hitZone(zone, encounter('009'))).toBe(zone);
  });
});

describe('isHidden', () => {
  it('默认不隐身', () => {
    expect(isHidden(encounter('004'))).toBe(false);
  });
});

describe('displayInfo', () => {
  it('默认显示真实名称，unknown 为 false', () => {
    expect(displayInfo(encounter('001'))).toEqual({ name: '警告虫', unknown: false });
  });

  it('没有覆盖稀有度文字时 rarityText 是 undefined', () => {
    expect(displayInfo(encounter('001')).rarityText).toBeUndefined();
  });
});
