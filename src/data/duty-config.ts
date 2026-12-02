/**
 * 值班室（v0.5，PvE 副本）：5 关告警、敌方阵容、处理方案、每周次数和奖励。
 * 逻辑里只读这里，不写死精灵编号和数字。规则见 docs/v0.5-duty-prd.md。
 */
import type { BlockBundle } from './supply-config';
import type { StageId } from './types';

/** 告警等级，越高越靠后。 */
export type DutyAlertCode = 'P3' | 'P2' | 'P1' | 'P0';

export interface DutyEnemySpec {
  creatureId: string;
  level: number;
  stage: StageId;
}

export interface DutyAlertDef {
  /** 存进数据库的编号，别改已经用过的。 */
  id: string;
  code: DutyAlertCode;
  title: string;
  enemies: DutyEnemySpec[];
  /** 通过这一关给的复用点。 */
  points: number;
  /** 第一次通过这一关给的捕获块。 */
  firstClear: BlockBundle;
}

/** 处理方案。heal / revive 看 ratio，buff 看 stat 和 mult。 */
export type DutyCardEffect =
  | { kind: 'heal'; ratio: number }
  | { kind: 'revive'; ratio: number }
  | { kind: 'buff'; stat: 'atk' | 'def' | 'spd'; mult: number };

export interface DutyCardDef {
  id: string;
  name: string;
  text: string;
  effect: DutyCardEffect;
}

export const dutyConfig = {
  /** 每周几次。 */
  weeklyRuns: 3,
  /** 名单至少几只、最多几只。 */
  lineupMin: 3,
  lineupMax: 6,
  /** 一场上几只（取名单里前几只还活着的）。 */
  battleTeam: 3,
  /** 每赢一关抽几张处理方案。 */
  offerCount: 3,
  /** 同一张卡一局最多出现几次。 */
  maxCardCopies: 2,
  /** 榜上显示前几名。 */
  boardSize: 10,
  /**
   * 敌方精灵的个体差异：固定一套，等级和阶段写在告警表里。
   * TODO(规则待定): 敌方作息固定成早起型，上午打会比晚上难一点（作息加成看战斗开始时间）。
   */
  traits: { indent: 'space', schedule: 'early', editor: 'VS Code' },
  cards: [
    { id: 'hotfix', name: '热修复', text: '全体存活回复 40% 体力上限', effect: { kind: 'heal', ratio: 0.4 } },
    {
      id: 'rollback',
      name: '回滚',
      text: '复活 1 只倒下的，50% 体力',
      effect: { kind: 'revive', ratio: 0.5 },
    },
    {
      id: 'rush',
      name: '加急',
      text: '下一场全体攻击 +20%',
      effect: { kind: 'buff', stat: 'atk', mult: 1.2 },
    },
    {
      id: 'scale',
      name: '扩容',
      text: '下一场全体防御 +20%',
      effect: { kind: 'buff', stat: 'def', mult: 1.2 },
    },
    {
      id: 'coffee',
      name: '咖啡',
      text: '下一场全体速度 +20%',
      effect: { kind: 'buff', stat: 'spd', mult: 1.2 },
    },
  ] satisfies DutyCardDef[],
  /** 5 关，按顺序打。 */
  alerts: [
    {
      id: 'cache-avalanche',
      code: 'P3',
      title: '缓存雪崩',
      enemies: [
        { creatureId: '064', level: 30, stage: 'beta' },
        { creatureId: '065', level: 30, stage: 'beta' },
        { creatureId: '082', level: 30, stage: 'beta' },
      ],
      points: 5,
      firstClear: { runtime: 1 },
    },
    {
      id: 'queue-backlog',
      code: 'P2',
      title: '队列积压',
      enemies: [
        { creatureId: '078', level: 38, stage: 'beta' },
        { creatureId: '079', level: 38, stage: 'beta' },
        { creatureId: '080', level: 38, stage: 'beta' },
      ],
      points: 10,
      firstClear: { runtime: 2 },
    },
    {
      id: 'slow-query',
      code: 'P2',
      title: '慢查询拖垮数据库',
      enemies: [
        { creatureId: '086', level: 44, stage: 'rc' },
        { creatureId: '083', level: 44, stage: 'rc' },
        { creatureId: '082', level: 44, stage: 'rc' },
      ],
      points: 16,
      firstClear: { exception: 1 },
    },
    {
      id: 'gateway-502',
      code: 'P1',
      title: '网关 502',
      enemies: [
        { creatureId: '087', level: 46, stage: 'rc' },
        { creatureId: '089', level: 46, stage: 'rc' },
        { creatureId: '072', level: 46, stage: 'rc' },
      ],
      points: 24,
      firstClear: { exception: 2 },
    },
    {
      id: 'prod-fire',
      code: 'P0',
      title: '生产环境起火',
      enemies: [
        { creatureId: '091', level: 48, stage: 'rc' },
        { creatureId: '119', level: 48, stage: 'rc' },
        { creatureId: '110', level: 48, stage: 'rc' },
      ],
      points: 40,
      firstClear: { 'catch-all': 1 },
    },
  ] satisfies DutyAlertDef[],
} as const;

/** 按编号找告警；找不到抛错（配置被改坏了）。 */
export function findDutyAlert(id: string): DutyAlertDef {
  const alert = dutyConfig.alerts.find((item) => item.id === id);
  if (alert === undefined) {
    throw new Error(`找不到值班告警：${id}`);
  }
  return alert;
}

/** 按编号找处理方案；找不到返回 undefined。 */
export function findDutyCard(id: string): DutyCardDef | undefined {
  return dutyConfig.cards.find((card) => card.id === id);
}

/** 通过前 n 关一共给多少复用点。 */
export function dutyPointsFor(cleared: number): number {
  return dutyConfig.alerts.slice(0, cleared).reduce((sum, alert) => sum + alert.points, 0);
}
