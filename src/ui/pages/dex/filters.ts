import type { AreaId } from '../../../data/areas';
import { families } from '../../../data/families';
import type { FamilyId } from '../../../data/types';

/** 图鉴的族群，按配置里的顺序。 */
export const FAMILY_IDS = Object.keys(families) as FamilyId[];

/** 图鉴的三组筛选（U1 5）：族群勾选、区域（单选，'all' 是全部）、按进化链分组。 */
export interface DexFilterState {
  families: Record<FamilyId, boolean>;
  areaId: AreaId | 'all';
  grouped: boolean;
}

/** 默认的筛选：族群全勾，区域全部，不按进化链分组。 */
export function defaultFilters(): DexFilterState {
  const selected = {} as Record<FamilyId, boolean>;
  for (const id of FAMILY_IDS) {
    selected[id] = true;
  }
  return { families: selected, areaId: 'all', grouped: false };
}

/**
 * 生效的筛选条件数（U1 5.2，手机端「筛选 · n」）：
 * 族群没全选 +1，区域不是全部 +1，按进化链分组 +1。
 */
export function activeFilterCount(state: DexFilterState): number {
  const allFamilies = FAMILY_IDS.every((id) => state.families[id]);
  return (allFamilies ? 0 : 1) + (state.areaId === 'all' ? 0 : 1) + (state.grouped ? 1 : 0);
}
