import type { AreaDef } from '../../../data/areas';

/** 切换区域时显示屏上的箭头：▲ 往上，▼ 往下。 */
export type Arrow = 'up' | 'down';

/** 电梯面板的一组：实体楼层或虚拟空间。 */
export interface ElevatorGroup {
  group: AreaDef['group'];
  title: string;
  areas: AreaDef[];
}

const GROUP_TITLE: Record<AreaDef['group'], string> = {
  building: '实体楼层',
  virtual: '虚拟空间',
};

/**
 * 电梯面板的分组和排序（U1 4.2「排序」）：
 * 电脑端竖排，每组按 rank 从大到小（上面的在上）；手机端横排，每组从小到大（左边的在左）。
 * 实体楼层在前，虚拟空间在后。
 */
export function elevatorGroups(list: readonly AreaDef[], horizontal: boolean): ElevatorGroup[] {
  return (['building', 'virtual'] as const).map((group) => ({
    group,
    title: GROUP_TITLE[group],
    areas: list
      .filter((area) => area.group === group)
      .sort((a, b) => (horizontal ? a.rank - b.rank : b.rank - a.rank)),
  }));
}

/**
 * 切换区域时的箭头：同一组内，目标比原来的区域 rank 高显示 ▲，低显示 ▼；
 * 跨组，或者没有原来的区域（第一次进页面），不显示箭头。
 */
export function switchArrow(from: AreaDef | undefined, to: AreaDef): Arrow | null {
  if (from === undefined || from.group !== to.group || from.rank === to.rank) {
    return null;
  }
  return to.rank > from.rank ? 'up' : 'down';
}
