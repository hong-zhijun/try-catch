import type { CreatureDef, StageId } from '../data/types';

/**
 * 按阶段挑立绘文件（B5，01 文档 3.3）：前面的优先，缺图时依次退回后面的。
 * alpha、beta → [基础]；rc、stable → [rc, 基础]；lts → [lts, rc, 基础]。
 * 运行时 URL 为 /assets/creatures/{编号}.webp、{编号}-rc.webp、{编号}-lts.webp（03 文档 4.5）。
 */
export function artCandidates(creatureId: string, stage: StageId): string[] {
  const base = `/assets/creatures/${creatureId}.webp`;
  const rc = `/assets/creatures/${creatureId}-rc.webp`;
  const lts = `/assets/creatures/${creatureId}-lts.webp`;
  switch (stage) {
    case 'alpha':
    case 'beta':
      return [base];
    case 'rc':
    case 'stable':
      return [rc, base];
    case 'lts':
      return [lts, rc, base];
  }
}

/** 头顶位置没标注时的默认值（相对 512×512 画布，0–1）。34 只都还没标注，全部用它。 */
const DEFAULT_HEAD = { x: 0.5, y: 0.12 }; // TODO(规则待定): 头顶位置待美术逐只标注

/** 头顶位置：精灵配置里标了用标的，没标用默认值。alpha 的锥桶按它摆放（03 文档 4.6）。 */
export function headOf(creature: Pick<CreatureDef, 'head'>): { x: number; y: number } {
  return creature.head ?? DEFAULT_HEAD;
}
