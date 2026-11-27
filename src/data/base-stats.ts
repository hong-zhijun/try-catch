import type { BaseStats } from './types';

/**
 * 34 只精灵的四项基础值（B1 第 3 节，数值照任务说明录入，不自己改）。
 * 键是精灵编号。实际属性按等级 L 算（D12，由 src/core/stats.ts 的 calcStats 实现）：
 *   体力 = floor(基础值 × 2 × L / 100) + L + 10
 *   其他 = floor(基础值 × 2 × L / 100) + 5
 * 「总和」列不录进配置，测试里用对照表核对。
 */
export const baseStats: Record<string, BaseStats> = {
  // 体力、攻击、防御、速度
  '001': { hp: 45, atk: 50, def: 45, spd: 60 },
  '002': { hp: 60, atk: 70, def: 65, spd: 65 },
  '003': { hp: 80, atk: 100, def: 78, spd: 80 },
  '004': { hp: 60, atk: 80, def: 60, spd: 100 },
  '005': { hp: 60, atk: 75, def: 55, spd: 90 },
  '006': { hp: 70, atk: 50, def: 60, spd: 50 },
  '007': { hp: 110, atk: 95, def: 75, spd: 30 },
  '008': { hp: 80, atk: 80, def: 90, spd: 70 },
  '009': { hp: 45, atk: 50, def: 40, spd: 55 },
  '010': { hp: 80, atk: 100, def: 80, spd: 100 },
  '011': { hp: 50, atk: 50, def: 50, spd: 50 },
  '012': { hp: 85, atk: 75, def: 70, spd: 30 },
  '013': { hp: 50, atk: 55, def: 100, spd: 35 },
  '014': { hp: 75, atk: 80, def: 122, spd: 35 },
  '015': { hp: 55, atk: 45, def: 60, spd: 40 },
  '016': { hp: 80, atk: 65, def: 75, spd: 40 },
  '017': { hp: 55, atk: 65, def: 50, spd: 70 },
  '018': { hp: 70, atk: 85, def: 70, spd: 87 },
  '019': { hp: 75, atk: 85, def: 70, spd: 90 },
  '020': { hp: 60, atk: 115, def: 55, spd: 90 },
  '021': { hp: 55, atk: 50, def: 55, spd: 40 },
  '022': { hp: 80, atk: 75, def: 70, spd: 35 },
  '023': { hp: 60, atk: 55, def: 65, spd: 60 },
  '024': { hp: 95, atk: 80, def: 87, spd: 50 },
  '025': { hp: 40, atk: 50, def: 40, spd: 70 },
  '026': { hp: 45, atk: 55, def: 40, spd: 60 },
  '027': { hp: 55, atk: 75, def: 30, spd: 100 },
  '028': { hp: 75, atk: 55, def: 60, spd: 50 },
  '029': { hp: 60, atk: 90, def: 55, spd: 75 },
  '030': { hp: 55, atk: 45, def: 60, spd: 40 },
  '031': { hp: 70, atk: 60, def: 85, spd: 45 },
  '032': { hp: 100, atk: 80, def: 118, spd: 40 },
  '033': { hp: 65, atk: 95, def: 60, spd: 100 },
  '034': { hp: 90, atk: 90, def: 90, spd: 90 },
};
