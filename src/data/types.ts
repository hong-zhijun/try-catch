export type FamilyId = 'bug' | 'stack' | 'office' | 'life' | 'mystic';
export type RarityId = 'debug' | 'info' | 'warn' | 'error' | 'fatal';
/** 地点编号。前五个是 3F 研发部，其余按 07 文档第 1 节的区域分组。 */
export type LocationId =
  | 'workspace'
  | 'server-room'
  | 'meeting-room'
  | 'pantry'
  | 'rooftop'
  // IDE 内部
  | 'editor'
  | 'terminal'
  | 'debugger'
  | 'plugin-market'
  // 浏览器
  | 'devtools-console'
  | 'tab-sea'
  | 'cache'
  | 'page-404'
  // 云上数据中心
  | 'container-port'
  | 'message-queue'
  | 'database'
  | 'load-balancer'
  // 隔壁创业公司 18F
  | 'open-office'
  | 'roadshow'
  | 'nap-pod'
  | 'snack-bar'
  // 祖传系统 B2
  | 'cobol-vault'
  | 'doc-ruins'
  | 'comment-graveyard'
  | 'monolith-core';
export type SizeId = 'small' | 'medium' | 'large';
/** 发布阶段（B5，01 文档 3.3）：alpha → beta → rc → stable → LTS。 */
export type StageId = 'alpha' | 'beta' | 'rc' | 'stable' | 'lts';
export type SpecialId =
  | 'heisenberg' // 004 海森堡虫
  | 'race-twins' // 005 竞态双子（v0.2 实现，v0.1 当普通精灵刷新）
  | 'tick-slime' // 006 滴答姆
  | 'overflow' // 007 溢出姆
  | 'deadlock' // 008 死锁双蛇（v0.3）
  | 'off-by-one' // 009 差一虫
  | 'null-pointer' // 010 空指针
  | 'cursor-blink' // 035 光标萤
  | 'single-step' // 046 单步蜗
  | 'vim' // 054 Vim 隐士
  | 'tab-litter' // 058 标签页仓鼠
  | 'popup' // 060 弹窗水母
  | 'lost-sheep' // 067 迷路羊
  | 'white-screen' // 070 白屏幽灵
  | 'nan' // 073 NaN 精
  | 'zombie' // 077 僵尸进程蟹
  | 'horn' // 081 广播喇叭花
  | 'dirty-read' // 084 脏读狐
  | 'rollback' // 085 回滚鼹鼠
  | 'alarm' // 103 闹钟鸡
  | 'commented' // 114 注释幽灵
  | 'magic-number' // 117 魔数黑猫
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
  /** 履历表「出没」里代替逐个列出时间窗口的一句话（窗口很多时用，例如闹钟鸡的 24 个整点窗口）。 */
  windowsLabel?: string;
}

export interface Evolution {
  from: string; // 进化来源的编号
  level?: number; // 进化等级
  note?: string; // 附加条件的文字说明，履历表照常显示
  /** 附加条件：需要在这个时间窗口内赢一场战斗（D23、D24）。 */
  winWindow?: TimeWindow;
  /** 附加条件：被交换过至少一次（C4，S5、S27，Code Review）。除等级外还要满足。 */
  review?: boolean;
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
  /** 头顶位置，相对 512×512 画布的比例（0–1）；alpha 阶段的锥桶按它摆放（03 文档 4.6）。没标注时用默认值。 */
  head?: { x: number; y: number };
  /** 被动（B6a）：写在精灵配置上，战斗逻辑只看 kind，不看编号。 */
  passives?: Passive[];
}

/** 战斗中的状态效果（B6a）。 */
export type StatusKind = 'slow' | 'stun' | 'nullify';
/** 挂在战斗中精灵身上的一个状态。turns：还剩几回合，每回合结束 −1，到 0 移除。 */
export interface Status {
  kind: StatusKind;
  turns: number;
}

/** 被动：B6a 的 7 种，B6b 再追加 7 种。 */
export type Passive =
  | { kind: 'nullify-on-hit'; chance: number } // 002：命中造成伤害后，有 chance 概率给对方挂 nullify
  | { kind: 'enter-slow-all'; turns: number } // 003：上场时双方在场精灵都挂 slow
  | { kind: 'enter-chaos'; min: number; max: number } // 033：上场时双方各受 [min,max] × 最大体力 的随机伤害
  | { kind: 'time-heal-team'; window: TimeWindow; ratio: number } // 028：战斗时间在窗口内，每回合结束己方全队（没倒下的）回复 最大体力 × ratio
  | { kind: 'time-atk'; window: TimeWindow; multiplier: number } // 029：战斗时间在窗口内，攻击 × multiplier
  | { kind: 'reflect-status' } // 032：别人要给它挂状态时，改为挂到对方身上
  | { kind: 'team-immune' } // 034：只要它在队伍里且没倒下，己方全队不会被挂上任何状态
  | { kind: 'revive'; chance: number } // 019：倒下时 chance 概率以 1 点体力复活，可以反复触发
  | { kind: 'self-hit'; chance: number } // 020：每次出招 chance 概率打到自己（伤害照算，不触发效果）
  | { kind: 'delayed-moves' } // 031：技能在下一回合结束时才结算
  | { kind: 'grow-each-turn'; atk: number; hp: number; spd: number; maxStacks: number } // 007：每回合结束攻击 ×atk，最大体力和当前体力各 +最大体力 × hp，速度 ×spd；整场最多长 maxStacks 次（D60）
  | { kind: 'ban-repeat' } // 014：它在场时，对方不能连续两回合用同一个技能
  | { kind: 'rest-after'; turns: number } // 027：连续行动 turns 回合后，下一回合强制休息
  | { kind: 'random-family' } // 017：每场战斗开始时随机一个族群当自己的族群（影响受到的克制）
  | { kind: 'indent-exp'; space: number; tab: number }; // 011、012：缩进流派的经验倍率（B8，D43）：空格派 × space，Tab 派 × tab

/** 四项基础值。 */
export interface BaseStats {
  hp: number;
  atk: number;
  def: number;
  spd: number;
}

/** 技能的附加效果（B6 扩展：B6a 加了 status，B6b 再加 decoy、field-drain）。 */
export type SkillEffect =
  | { kind: 'spare' } // 手下留情：最多把对手打到剩 1 点体力
  | { kind: 'drain'; ratio: number } // 回复自己「造成伤害 × ratio」的体力
  | { kind: 'heal'; ratio: number } // 回复自己「最大体力 × ratio」的体力，不造成伤害
  | { kind: 'status'; status: StatusKind; turns: number; chance: number } // 命中后按 chance 给对方挂状态
  | { kind: 'decoy'; ratio: number } // 召唤分身（小豆子）：体力 = 自己最大体力 × ratio，替本体挡伤害，打掉为止（B6b）
  | { kind: 'field-drain'; turns: number; ratio: number }; // 拖会：接下来 turns 回合，每回合结束双方在场精灵各掉 最大体力 × ratio（B6b，D39）

export interface SkillDef {
  id: string; // kebab-case，例如 'bug-typo'
  name: string; // 界面显示的名字
  family: FamilyId | null; // null 表示通用技能，不吃族群克制
  power: number; // 威力；0 表示不造成伤害
  accuracy: number; // 命中率，百分数 1–100
  effects?: SkillEffect[];
  /** 招牌技能（G1，K1、K2）：ultimate 是必杀（有演出），signature 是专属。没有这个字段的是普通技能，没有图标。 */
  highlight?: 'ultimate' | 'signature';
}

/** 学习表的一行：到这个等级学会这个技能。 */
export interface LearnEntry {
  level: number;
  skill: string; // SkillDef.id
}
