/**
 * 派遣打工（docs/11-dispatch-decisions.md）：工单配置、工单模板、组合彩蛋、随机事件、称号和全部文案。
 * 逻辑里只读这里，不写死数字和文案。数字和文案逐字照 11 文档录入，改了数字直接改这里。
 */
import type { CatchBlockId } from './catch-blocks';
import type { FamilyId } from './types';

export type DispatchDifficulty = 'easy' | 'normal' | 'hard';

/** 事件和组合共用的效果（W25）。没写的字段就是不改。 */
export interface DispatchEffect {
  /** 复用点倍率（W22）。 */
  points?: number;
  /** 经验倍率（W22）。 */
  exp?: number;
  /** 强制结果（W25）：覆盖掷骰。 */
  result?: 'success' | 'fail';
  /** 带东西回来的概率改成这个数（W25）。 */
  dropChance?: number;
  /** 额外给一样东西（W25）：干成没干成都给。 */
  extra?: DispatchDrop;
  /** 算「救火」（W25、W28）。 */
  incident?: boolean;
}

/** 一样带回来的东西（W21）。creature 的种类在逻辑里挑（只挑图鉴里抓到过的）。 */
export type DispatchDrop =
  | { kind: 'block'; block: CatchBlockId; count: number }
  | { kind: 'points'; count: number }
  | { kind: 'creature' };

/** 工单模板（W9、第 7 节）。families 是族群要求：每个族群要几只（W10 ①）。 */
export interface TicketTemplate {
  id: string;
  name: string;
  difficulty: DispatchDifficulty;
  /** 人数（W12）：必须派满。 */
  slots: number;
  families: Partial<Record<FamilyId, number>>;
}

/** 组合彩蛋（W7、W23、第 8 节）。members 外层是要凑的几项，每项是其中任意一只，几项要由不同的几只来凑。 */
export interface ComboDef {
  id: string;
  name: string;
  members: string[][];
  effect: DispatchEffect;
  /** 日志里的那一句（W26、W27）。 */
  text: string;
}

/** 随机事件（W5、W24、第 9 节）。when：success 只在干成时进抽签，hard 只在难单。 */
export interface EventDef {
  id: string;
  weight: number;
  when?: 'success' | 'hard';
  effect: DispatchEffect;
  /** 日志文案，{name} 换成随机一只成员的名字（W27）。 */
  text: string;
}

/** 称号的线（W28、W29）：和存档里 WorkRecord 的计数一一对应。 */
export type TitleLine = 'shifts' | 'overnight' | 'incidents' | 'failed' | 'combos';

/**
 * 称号（W29、W30）：同一条线只显示最高的一个。bonus 只对派遣有效（W30）：
 * success 是成功率加成（加在一单里几只身上）；points 是复用点倍率（同一种取最高的一个）。
 * when：hard 只在难单，fail 只在没干成，combo 只在触发组合时。
 */
export interface TitleDef {
  id: string;
  name: string;
  line: TitleLine;
  /** 这一条线需要的次数（同一条线里按 need 从小到大排）。 */
  need: number;
  bonus: { success?: number; points?: number; when?: 'hard' | 'fail' | 'combo' };
}

/** 数字（W1–W3、W11、W13、W19–W21、W24、W10）。逻辑里只读这里。 */
export const dispatchConfig = {
  /** 每天各难度抽几张（W9）：简单 2 张，普通 1 张，难 1 张。 */
  ticketsPerDay: { easy: 2, normal: 1, hard: 1 },
  /** 同时进行中的工单上限（W3）。 */
  maxJobs: 2,
  /** 时长，单位小时（W2、W19）。 */
  hours: { easy: 2, normal: 4, hard: 12 },
  /** 干成的复用点（W19）。 */
  points: { easy: 3, normal: 6, hard: 12 },
  /** 干成后每只的经验：升到下一级所需经验的比例（W19）。 */
  expRatio: { easy: 0.3, normal: 0.5, hard: 1 },
  /** 干成后带东西回来的概率（W19）。 */
  dropChance: { easy: 0.05, normal: 0.15, hard: 0.4 },
  /** 没干成的辛苦费：干成时复用点的比例，向下取整（W20）。 */
  feeRatio: 0.3,
  /** 工单等级 = 参考等级 × 比例（W11）。 */
  levelRatio: { easy: 0.4, normal: 0.6, hard: 0.8 },
  /** 参考等级至少按这个算（W11）。 */
  refLevelFloor: 5,
  /**
   * 个体特点要求的概率（W10）：简单单没写，按 0；普通单一半概率有；难单一定有。
   * TODO(规则待定): 个体特点要求从早起夜猫、空格 Tab、编辑器（六选一）共 10 个选项里等概率抽，文档没写三类各占多少。
   */
  traitChance: { easy: 0, normal: 0.5, hard: 1 },
  /** 难单的稀有度要求：至少一只这个稀有度以上（W10 ③）。 */
  hardRarity: 'warn',
  /** 成功率（W13）：95% − 20% × 没满足的条数，最低 30%，再加称号加成，最高 95%。 */
  success: { base: 0.95, perUnmet: 0.2, min: 0.3, max: 0.95 },
  /** 没有组合时，碰上随机事件的概率（W24）。 */
  eventChance: 0.35,
  /** 带回来的精灵的稀有度上限（W21）：WARN 以下（含 WARN），没有 special 的。 */
  creatureRarityMax: 'warn',
  /** 没有可以带回来的精灵时，换成的复用点（W21）。 */
  creatureFallbackPoints: 10,
  /** 带东西回来的抽签（W21）：权重和东西。 */
  dropTable: [
    { weight: 40, drop: { kind: 'block', block: 'exception', count: 1 } },
    { weight: 20, drop: { kind: 'block', block: 'throwable', count: 1 } },
    { weight: 5, drop: { kind: 'block', block: 'catch-all', count: 1 } },
    { weight: 20, drop: { kind: 'points', count: 10 } },
    { weight: 15, drop: { kind: 'creature' } },
  ] satisfies { weight: number; drop: DispatchDrop }[],
  /** 平常的那一句（W27）：没有组合和事件时写一句，按干成 / 没干成各几句里随机一句。 */
  plainLines: {
    success: [
      '活干完了，没出什么岔子。',
      '{name} 准时交付，组长点了个赞。',
      '顺顺利利，到点下班。',
    ],
    fail: [
      '折腾了半天，还是没搞定。',
      '{name} 卡在一个奇怪的问题上，到点也没解决。',
      '需求没对齐，交上去被打回来了。',
    ],
  },
  /** 界面和日志的文案（W27、W36、W38）。{名} 形的占位符由逻辑替换。 */
  text: {
    /** 工作日志开头一句（W27）。 */
    journalStart: '{ticket}，{members} 出发了',
    /** 工作日志结尾写结果（W27）。TODO(规则待定): 结尾的字样文档没写，这两句是临时写的。 */
    journalOk: '结果：干成了',
    journalFail: '结果：没干成',
    /** 派出去（W38）。 */
    logStart: 'dispatch: 派 {members} 去「{ticket}」（成功率 {chance}%）',
    /** 叫回来（W38）。 */
    logRecall: 'dispatch: 叫回了「{ticket}」',
    /** 收工（W38）。 */
    logOk: 'dispatch: 「{ticket}」干成了 +{points} 复用点',
    logFail: 'dispatch: 「{ticket}」没干成 +{points} 辛苦费',
    /** 发现组合（W38）。 */
    logCombo: 'dispatch: 发现组合「{combo}」',
    /** 长出新称号（W32、W38）。 */
    logTitle: 'dispatch: {name} 升为 {title}',
  },
} as const;

/** 工单模板（W9、第 7 节）。 */
export const dispatchTemplates: TicketTemplate[] = [
  { id: 'hotfix', name: '修个小 Bug', difficulty: 'easy', slots: 1, families: { bug: 1 } },
  { id: 'minutes', name: '整理会议纪要', difficulty: 'easy', slots: 1, families: { office: 1 } },
  { id: 'onboard', name: '帮新人配环境', difficulty: 'easy', slots: 1, families: { stack: 1 } },
  { id: 'coffee-run', name: '给全组买咖啡', difficulty: 'easy', slots: 1, families: { life: 1 } },
  { id: 'pray', name: '去机房拜一拜', difficulty: 'easy', slots: 1, families: { mystic: 1 } },
  {
    id: 'code-review',
    name: '帮人看个 PR',
    difficulty: 'easy',
    slots: 2,
    families: { stack: 1, bug: 1 },
  },
  {
    id: 'printer',
    name: '修打印机',
    difficulty: 'easy',
    slots: 2,
    families: { office: 1, mystic: 1 },
  },
  {
    id: 'small-feature',
    name: '赶一个小需求',
    difficulty: 'normal',
    slots: 2,
    families: { stack: 1, office: 1 },
  },
  {
    id: 'day-oncall',
    name: '白天值班',
    difficulty: 'normal',
    slots: 2,
    families: { life: 1, bug: 1 },
  },
  { id: 'weekly-demo', name: '准备周会演示', difficulty: 'normal', slots: 2, families: { office: 2 } },
  {
    id: 'db-migrate',
    name: '数据库迁移',
    difficulty: 'normal',
    slots: 2,
    families: { stack: 1, mystic: 1 },
  },
  { id: 'bug-bash', name: '全组捉虫日', difficulty: 'normal', slots: 2, families: { bug: 2 } },
  {
    id: 'release-night',
    name: '通宵保障上线',
    difficulty: 'hard',
    slots: 3,
    families: { life: 1, mystic: 1, stack: 1 },
  },
  {
    id: 'incident',
    name: '处理线上事故',
    difficulty: 'hard',
    slots: 3,
    families: { bug: 1, stack: 1, life: 1 },
  },
  {
    id: 'legacy-rewrite',
    name: '重构祖传系统',
    difficulty: 'hard',
    slots: 3,
    families: { stack: 2, mystic: 1 },
  },
  {
    id: 'roadshow',
    name: '陪老板去路演',
    difficulty: 'hard',
    slots: 3,
    families: { office: 2, life: 1 },
  },
  {
    id: 'year-end-audit',
    name: '应付年底审计',
    difficulty: 'hard',
    slots: 3,
    families: { office: 1, bug: 1, mystic: 1 },
  },
];

/** 组合彩蛋（W7、W23、W26、第 8 节）。按这个顺序判断：同时凑齐几个时取第一个。 */
export const dispatchCombos: ComboDef[] = [
  {
    id: 'friday-legacy',
    name: '周五下午上线祖传代码',
    members: [['033'], ['032']],
    effect: { result: 'success', points: 2, exp: 1.5, incident: true },
    text: '周五上线鬼把祖传代码碑推上了线，线上炸了一整晚，回滚完天都亮了。加班费拿满。',
  },
  {
    id: 'format-war',
    name: '格式化大战',
    members: [
      ['011', '012'],
      ['039', '040'],
    ],
    effect: { exp: 1.5, points: 0.5 },
    text: '缩进和括号吵了一天该怎么排版，活没干多少，倒是都长了见识。',
  },
  {
    id: 'works-on-my-machine',
    name: '在我电脑上能跑',
    members: [['034'], ['070']],
    effect: { result: 'fail', exp: 2 },
    text: '白屏幽灵说页面白了，能跑神说我这能跑。吵到下班，谁也没说服谁。',
  },
  {
    id: 'caffeine-trio',
    name: '续命三件套',
    members: [['026', '027'], ['028'], ['029']],
    effect: { exp: 2 },
    text: '咖啡、奶茶、续命罐轮流上，通宵都不困。',
  },
  {
    id: 'nap-club',
    name: '午睡联盟',
    members: [['101', '102'], ['100']],
    effect: { points: 1.5 },
    text: '降噪兔把周围调成静音，午睡猫睡了一下午，醒来效率翻倍。',
  },
  {
    id: 'review-meeting',
    name: '需求评审会',
    members: [['023', '024'], ['092']],
    effect: { exp: 0.5, dropChance: 1 },
    text: '会议精拉着幻灯鹦鹉讲了一天 PPT，散会时顺手带回点东西。',
  },
  {
    id: 'big-pie',
    name: '画大饼',
    members: [['094'], ['095'], ['096']],
    effect: { points: 3 },
    text: '大饼精讲故事，估值泡泡吹泡泡，独角兽马一出场，钱就到账了。',
  },
  {
    id: 'cache-stampede',
    name: '缓存击穿',
    members: [['064', '065'], ['088']],
    effect: { points: 2, incident: true },
    text: '洪流蝗群一拥而上，缓存松鼠囤的货全被冲垮，抢修了一下午。',
  },
  {
    id: 'exit-vim',
    name: '怎么退出 Vim',
    members: [['054'], ['041']],
    effect: { exp: 2 },
    text: '提示符蜥打开了 Vim，Vim 隐士教了它一天怎么退出。',
  },
  {
    id: 'log-hunt',
    name: '顺着日志找 Bug',
    members: [['055', '056'], ['047']],
    effect: { result: 'success', points: 1.5 },
    text: '日志蚁顺着调用栈一路爬，一次就定位到了问题。',
  },
  {
    id: 'y2k',
    name: '千年虫复发',
    members: [['110'], ['108'], ['109']],
    effect: { points: 3, exp: 2, incident: true },
    text: '大型机象把打孔卡翻出来一看，千年虫又回来了。整个祖传系统大翻修。',
  },
  {
    id: 'rollback',
    name: '上线翻车，及时回滚',
    members: [['033'], ['085']],
    effect: { result: 'success' },
    text: '周五上线鬼又炸了，好在回滚鼹鼠手快，五分钟就恢复了。',
  },
  {
    id: 'next-meeting',
    name: '下次会上再说',
    members: [['023', '024'], ['031']],
    effect: { result: 'fail' },
    text: 'TODO 龟说「这个下次会上再说」，会议精说好。一天就这么过去了。',
  },
  {
    id: 'off-by-null',
    name: '数组越界',
    members: [['010'], ['009']],
    effect: { points: 2, incident: true },
    text: '差一虫多走了一步，正好踩中空指针。报错一大串，修完领了奖金。',
  },
];

/** 随机事件（W5、W24、第 9 节）。 */
export const dispatchEvents: EventDef[] = [
  { id: 'meeting', weight: 20, effect: { exp: 0.5 }, text: '{name} 被拉去开了两小时会，活没干多少。' },
  {
    id: 'incident',
    weight: 12,
    effect: { points: 2, exp: 1.5, incident: true },
    text: '半路撞上线上事故，{name} 顶上去救了火。',
  },
  { id: 'scope-change', weight: 6, effect: { result: 'fail' }, text: '需求又改了，前面全白干。' },
  {
    id: 'caught-slacking',
    weight: 12,
    effect: { points: 0.5 },
    text: '{name} 摸鱼被组长抓了个正着。',
  },
  { id: 'afternoon-tea', weight: 15, effect: { exp: 1.5 }, text: '老板请了下午茶，大家干劲十足。' },
  {
    id: 'green-build',
    weight: 12,
    when: 'success',
    effect: { points: 1.5 },
    text: '代码一次就跑通了，没人敢信。',
  },
  { id: 'overtime', weight: 10, when: 'hard', effect: { exp: 2 }, text: '加班到凌晨三点，{name} 眼睛都绿了。' },
  {
    id: 'found-block',
    weight: 8,
    effect: { extra: { kind: 'block', block: 'exception', count: 1 } },
    text: '在工位底下捡到一个没人要的 catch 块。',
  },
];

/**
 * 称号（W29、W30）。同一条线里按 need 从小到大排（dispatch.test.ts 有检查）。
 * 派遣的加成只管派遣，不影响战斗（W30）。
 */
export const dispatchTitles: TitleDef[] = [
  { id: 'intern', name: '实习生', line: 'shifts', need: 1, bonus: {} },
  { id: 'regular', name: '正式员工', line: 'shifts', need: 10, bonus: { success: 0.03 } },
  { id: 'senior', name: '老员工', line: 'shifts', need: 30, bonus: { success: 0.06 } },
  { id: 'veteran', name: '元老', line: 'shifts', need: 100, bonus: { success: 0.1 } },
  { id: 'night-owl', name: '卷王', line: 'overnight', need: 10, bonus: { points: 1.2, when: 'hard' } },
  {
    id: 'firefighter',
    name: '救火队员',
    line: 'incidents',
    need: 5,
    bonus: { success: 0.05, when: 'hard' },
  },
  { id: 'scapegoat', name: '背锅侠', line: 'failed', need: 5, bonus: { points: 2, when: 'fail' } },
  { id: 'hype', name: '气氛组', line: 'combos', need: 5, bonus: { points: 1.2, when: 'combo' } },
];
