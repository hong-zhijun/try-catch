import { describe, expect, it } from 'vitest';
import { activeFilterCount, defaultFilters, FAMILY_IDS } from './filters';

describe('activeFilterCount（手机端「筛选 · n」）', () => {
  it('默认筛选没有生效的条件', () => {
    expect(activeFilterCount(defaultFilters())).toBe(0);
  });

  it('族群没全选算 1 个条件，不管取消了几个', () => {
    const one = defaultFilters();
    one.families[FAMILY_IDS[0]] = false;
    expect(activeFilterCount(one)).toBe(1);

    const none = defaultFilters();
    for (const id of FAMILY_IDS) {
      none.families[id] = false;
    }
    expect(activeFilterCount(none)).toBe(1);
  });

  it('区域不是全部算 1 个条件', () => {
    expect(activeFilterCount({ ...defaultFilters(), areaId: 'ide' })).toBe(1);
  });

  it('按进化链分组算 1 个条件', () => {
    expect(activeFilterCount({ ...defaultFilters(), grouped: true })).toBe(1);
  });

  it('三组都生效时是 3', () => {
    const state = defaultFilters();
    state.families[FAMILY_IDS[1]] = false;
    expect(activeFilterCount({ ...state, areaId: 'cloud', grouped: true })).toBe(3);
  });
});

describe('defaultFilters', () => {
  it('族群全勾、区域全部、不分组', () => {
    const state = defaultFilters();
    expect(FAMILY_IDS.every((id) => state.families[id])).toBe(true);
    expect(state.areaId).toBe('all');
    expect(state.grouped).toBe(false);
  });
});
