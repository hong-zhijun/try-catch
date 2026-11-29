import type { LocationId } from './types';

/** 区域编号（07 文档第 1 节）。 */
export type AreaId = 'floor-3' | 'ide' | 'browser' | 'cloud' | 'startup' | 'legacy';

/** 通用平面图里一个房间的矩形（SVG 视窗 1040 × 470）。 */
export interface AreaBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 一张地图（区域）。地点的玩法和 3F 一样；解锁门槛和野生等级加成只从这里读（07 E1、E3）。
 */
export interface AreaDef {
  id: AreaId;
  /** 界面名称。 */
  name: string;
  /** 区域便签上的一句简介，口吻轻松，不超过 24 个字（E1 第 4.2 节，通用平面图右上角）。 */
  blurb: string;
  /** 图鉴「已捕获」种类数达到这个数就永久解锁（07 E1）。第一个区域是 0，开局就有。 */
  unlockAt: number;
  /** 野生等级加成（07 E3）：遭遇等级 = 原来的野生等级 + 这个值，不超过等级上限。 */
  levelBonus: number;
  /** 地点，顺序即平面图和登记表的显示顺序。 */
  locations: LocationId[];
  /** 通用平面图的房间框。floor-3 用手绘平面图，不需要。 */
  layout?: Partial<Record<LocationId, AreaBox>>;
}

// 通用平面图的四个房间框：左上、右上、左下、右下，按 locations 的顺序放。右侧 790–1020 留给图签。
const LEFT_TOP: AreaBox = { x: 20, y: 20, width: 370, height: 210 };
const RIGHT_TOP: AreaBox = { x: 390, y: 20, width: 370, height: 210 };
const LEFT_BOTTOM: AreaBox = { x: 20, y: 250, width: 370, height: 200 };
const RIGHT_BOTTOM: AreaBox = { x: 390, y: 250, width: 370, height: 200 };

/** 区域的顺序就是区域标签的顺序。 */
export const areas: AreaDef[] = [
  {
    id: 'floor-3',
    name: '3F 研发部',
    blurb: '研发部的老地方，摸鱼和加班都在这。',
    unlockAt: 0,
    levelBonus: 0,
    locations: ['meeting-room', 'workspace', 'pantry', 'server-room', 'rooftop'],
  },
  {
    id: 'ide',
    name: 'IDE 内部',
    blurb: '写代码的地方，补全狐和括号蟹最爱逛。',
    unlockAt: 5,
    levelBonus: 2,
    locations: ['editor', 'terminal', 'debugger', 'plugin-market'],
    layout: {
      editor: LEFT_TOP,
      terminal: RIGHT_TOP,
      debugger: LEFT_BOTTOM,
      'plugin-market': RIGHT_BOTTOM,
    },
  },
  {
    id: 'browser',
    name: '浏览器',
    blurb: '网页的世界，日志乱飞，缓存满仓，还有404。',
    unlockAt: 12,
    levelBonus: 4,
    locations: ['devtools-console', 'tab-sea', 'cache', 'page-404'],
    layout: {
      'devtools-console': LEFT_TOP,
      'tab-sea': RIGHT_TOP,
      cache: LEFT_BOTTOM,
      'page-404': RIGHT_BOTTOM,
    },
  },
  {
    id: 'cloud',
    name: '云上数据中心',
    blurb: '集装箱堆成山，信件满天飞，数据沉在井底。',
    unlockAt: 20,
    levelBonus: 7,
    locations: ['container-port', 'message-queue', 'database', 'load-balancer'],
    layout: {
      'container-port': LEFT_TOP,
      'message-queue': RIGHT_TOP,
      database: LEFT_BOTTOM,
      'load-balancer': RIGHT_BOTTOM,
    },
  },
  {
    id: 'startup',
    name: '隔壁创业公司 18F',
    blurb: '隔壁公司的路演和零食，比我们的多一倍。',
    unlockAt: 30,
    levelBonus: 10,
    locations: ['open-office', 'roadshow', 'nap-pod', 'snack-bar'],
    layout: {
      'open-office': LEFT_TOP,
      roadshow: RIGHT_TOP,
      'nap-pod': LEFT_BOTTOM,
      'snack-bar': RIGHT_BOTTOM,
    },
  },
  {
    id: 'legacy',
    name: '祖传系统 B2',
    blurb: '没人敢动的老系统，注释比代码还多。',
    unlockAt: 42,
    levelBonus: 14,
    locations: ['cobol-vault', 'doc-ruins', 'comment-graveyard', 'monolith-core'],
    layout: {
      'cobol-vault': LEFT_TOP,
      'doc-ruins': RIGHT_TOP,
      'comment-graveyard': LEFT_BOTTOM,
      'monolith-core': RIGHT_BOTTOM,
    },
  },
];
