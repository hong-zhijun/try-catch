/**
 * 线上事故（全楼一起打的 Boss）：Boss 名单和各种数字。逻辑里只读这里，不写死精灵编号和数字。
 * 代码里叫 incident，避开已有的「老板键」（src/ui/boss/）。
 * 2026-12-01 负责人定了「全楼一起打、共用一条血条」，其余数字是先定的默认值，待试玩后调。
 */
import type { BlockBundle } from './supply-config';
import type { StageId } from './types';

export interface IncidentBossDef {
  /** 编号，存进数据库（不要改已经用过的）。 */
  id: string;
  /** 事故的名字，界面和广播里用：「P0 生产环境起火」。 */
  title: string;
  /** 出场的精灵（立绘、属性、技能都按它）。 */
  creatureId: string;
  level: number;
  stage: StageId;
}

/** 一档奖励：捕获块和复用点。 */
export interface IncidentReward {
  blocks: BlockBundle;
  points: number;
}

/**
 * Boss 名单，按出场顺序轮流（第 n 次事故用第 n % 长度 只）。
 * TODO(规则待定): 名单、等级是 2026-12-01 先定的。按对战模拟：40 级、三条命时，35 级的队伍一场大约打掉 0.7–1 条命，
 * 45 级的能打掉 2 条多；冗长会议魔偏弱，提到 45 级。
 * 2026-12-01 负责人定：名单别老是 Bug 系，内存饕餮换成 OKR 鹰、洪流蝗群换成超级用户狮（模拟强度和事故龙差不多）。
 * 换下来的两只还没出过场（线上只开过第一次「生产环境起火」），所以直接换掉编号。
 */
export const incidentBosses: readonly IncidentBossDef[] = [
  { id: 'prod-fire', title: 'P0 生产环境起火', creatureId: '003', level: 40, stage: 'stable' },
  { id: 'okr-drift', title: 'P1 季度目标对不齐', creatureId: '107', level: 40, stage: 'stable' },
  { id: 'god-class', title: 'P2 上帝类失控', creatureId: '119', level: 40, stage: 'stable' },
  { id: 'all-hands', title: 'P2 全员复盘会', creatureId: '024', level: 45, stage: 'stable' },
  { id: 'legacy', title: 'P1 祖传代码炸了', creatureId: '032', level: 40, stage: 'stable' },
  { id: 'rm-rf', title: 'P0 有人在生产库上 rm -rf', creatureId: '043', level: 40, stage: 'stable' },
];

export const incidentConfig = {
  /** Boss 有几条命：一场里倒下了换下一条命上来（对战引擎的替补席，最多 3）。 */
  lives: 3,
  /** 每人每天能出战几次（服务器时区的「今天」，和 PvP 一样）。 */
  dailyAttacks: 3,
  /** 一次事故持续多久，到点没打空就算没修好。 */
  durationMs: 3 * 24 * 60 * 60_000,
  /** 上一次事故结束后，至少隔多久才来下一次。 */
  gapMs: 24 * 60 * 60_000,
  /** 下一次事故在服务器时区的几点开始（隔够 gapMs 之后的第一个这个钟点）。 */
  startHour: 10,
  /**
   * 血条有多长：一条命的体力 × 这个数 × 参与人数。参与人数按最近 activeDays 天上过线的人算，不少于 minPlayers。
   * TODO(规则待定): 先按「每人三天里大约打掉 4 条命」定，人少时按 minPlayers 人算。
   */
  livesPerPlayer: 4,
  minPlayers: 3,
  activeDays: 7,
  /** 贡献榜显示前几名。 */
  boardSize: 10,
  /**
   * 事故解决（血条打空）后的奖励：参与过的人都有 participant；贡献前几名另外再加 top 里对应的一档。
   * 没在期限内打空的不发。
   * TODO(规则待定): 奖励的数量、没打空发不发，都是先定的。
   */
  rewards: {
    participant: { blocks: { runtime: 5, exception: 3, throwable: 1 }, points: 20 },
    top: [
      { blocks: { 'catch-all': 1 }, points: 30 },
      { blocks: { throwable: 2 }, points: 20 },
      { blocks: { throwable: 1 }, points: 10 },
    ],
  } satisfies { participant: IncidentReward; top: IncidentReward[] },
} as const;
