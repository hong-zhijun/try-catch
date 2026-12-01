import type { BlockBundle } from './supply-config';

/**
 * 礼包：每份存档每个礼包只发一次（存档的 gifts 记着收过的编号），进游戏、云端存档同步完以后自动发。
 * 加新礼包就在列表里加一项，编号不要重复、发出去以后不要改。
 */
export interface GiftDef {
  /** 编号，记进存档，发出去以后不要改。 */
  id: string;
  /** 提示和日志里的名字。 */
  title: string;
  /** 发的捕获块。拼写捕获块不限量，不用发。 */
  blocks: BlockBundle;
  /** 发的复用点，不发就不写。 */
  points?: number;
}

export const gifts: GiftDef[] = [
  {
    // 庆祝开服（2026-11-30）：每级各发一些，越高级越少。万能块 1 个约等于 120 复用点，算是给大家一次抓 FATAL 的机会。
    // TODO(规则待定): 开服以后才注册的新号也照样能收到；要不要设截止日期，等负责人定。
    id: 'launch-2026-11',
    title: '庆祝开服',
    blocks: { runtime: 10, exception: 5, throwable: 3, 'catch-all': 1 },
  },
  {
    // 花名册改版补偿（2026-11-30）：去掉一键归档前，有人误把升阶材料一键归档了，负责人定每人补 120 复用点（约 1 个万能块）。
    id: 'roster-2026-11-30',
    title: '花名册改版补偿',
    blocks: {},
    points: 120,
  },
  {
    // 庆祝第二批精灵（035–120）补上 rc、LTS 立绘（2026-12-01），数量照线上事故参与奖，负责人定。
    id: 'stage-art-2026-12-01',
    title: '庆祝第二批精灵升阶变样',
    blocks: { runtime: 5, exception: 3, throwable: 1 },
  },
];
