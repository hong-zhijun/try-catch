export type FamilyId = 'bug' | 'stack' | 'office' | 'life' | 'mystic';
export type RarityId = 'debug' | 'info' | 'warn' | 'error' | 'fatal';
export type LocationId = 'workspace' | 'server-room' | 'meeting-room' | 'pantry' | 'rooftop';
export type SizeId = 'small' | 'medium' | 'large';
export type SpecialId =
  | 'heisenberg' // 004 海森堡虫
  | 'race-twins' // 005 竞态双子（v0.2 实现，v0.1 当普通精灵刷新）
  | 'tick-slime' // 006 滴答姆
  | 'overflow' // 007 溢出姆
  | 'deadlock' // 008 死锁双蛇（v0.3）
  | 'off-by-one' // 009 差一虫
  | 'null-pointer' // 010 空指针
  | 'starter'; // 030 Hello World 蛋

/** 时间窗口。'HH:MM'，左闭右开；end <= start 表示跨到次日；end 可以是 '24:00'。
 *  days 是窗口开始那天的星期（0 = 周日 … 6 = 周六），省略表示每天。 */
export interface TimeWindow {
  start: string;
  end: string;
  days?: number[];
}

export interface Habitat {
  location: LocationId;
  windows: TimeWindow[];
}

export interface Evolution {
  from: string; // 进化来源的编号
  level?: number; // 进化等级
  note?: string; // 附加条件的文字说明，v0.2 实现
}

export interface CreatureDef {
  id: string; // '001'
  name: string;
  family: FamilyId;
  rarity: RarityId;
  size: SizeId;
  description: string; // 02 文档「外形」原文
  habitats: Habitat[]; // 出没地点和时段；不在野外刷新的为空数组
  wild: boolean; // 是否进入野外刷新候选池
  weight: number; // 同稀有度内的抽取权重
  evolution?: Evolution;
  special?: SpecialId;
  mechanicNote?: string; // 02 文档「特殊机制」原文，没有则省略
}
