import { spawnConfig } from './spawn-config';
import type { BlockBundle } from './supply-config';
import type { Indent, Schedule } from './traits';
import type { FamilyId, RarityId, SpecialId, StageId } from './types';

/** 悬赏栏位：每日固定刷新 1 张普通抓捕单、1 张进阶抓捕单、1 张样本征集单。 */
export type BountySlot = 'basic' | 'advanced' | 'submit';

/** 悬赏通缉单模板（生成 SaveV10.bounty.orders 里的 BountyOrder）。 */
export interface BountyTemplate {
  id: string;
  slot: BountySlot;
  title: string;
  kind: 'catch-any' | 'catch-family' | 'catch-rarity' | 'submit';
  target: number;
  family?: FamilyId;
  minRarity?: RarityId;
  minLevel?: number;
  indent?: Indent;
  schedule?: Schedule;
  editor?: string;
  minStage?: StageId;
  points: number;
  blocks: BlockBundle;
}

/**
 * 悬赏看板与 git bisect 二分追踪雷达的全部参数。
 * 逻辑层（src/core/bounty.ts）与界面只读这里，不写死业务数值。
 * TODO(规则待定): 悬赏奖励数值、样本征集条件池、bisect 费用与未收录加权倍数为 v0.6 初版配置，待试玩调整。
 */
export const bountyConfig = {
  /** 每日悬赏栏位顺序：普通抓捕、进阶抓捕、样本征集各 1 张。 */
  dailySlots: ['basic', 'advanced', 'submit'] as readonly BountySlot[],
  /** 每日 git bisect 最多可用次数。 */
  dailyBisects: 3,
  /** 每日免费 git bisect 次数（第 1 次 0 复用点）。 */
  freeBisects: 1,
  /** 免费次数用完后每次 git bisect 消耗的复用点。 */
  bisectCost: 25,
  /** 图鉴尚未捕获（不在 save.dex.caught 中）的物种在 git bisect 中的抽取权重倍率。 */
  unseenWeightMultiplier: 4,
  /**
   * git bisect 基础稀有度权重（与精灵自身 weight 相乘后，未收录物种再乘 unseenWeightMultiplier）。
   * TODO(规则待定): 先沿用野外刷新的稀有度权重比例，待确认是否需要单独拉平高稀有度权重。
   */
  rarityWeights: spawnConfig.rarityWeights,
  /**
   * git bisect 排除的特殊机制标识（wild 为 false 的精灵本身已排除；horn 需要广播触发，不进雷达池）。
   */
  excludedSpecials: ['horn'] as readonly SpecialId[],
  /** 悬赏栏位在界面上的印章文字与对应章色（复用稀有度章配色）。 */
  slotMeta: {
    basic: { label: '普通抓捕', rarity: 'info' as RarityId },
    advanced: { label: '进阶抓捕', rarity: 'warn' as RarityId },
    submit: { label: '样本征集', rarity: 'error' as RarityId },
  },
  /** 日志文案模板。 */
  text: {
    logClaim: 'bounty: 领赏「{title}」',
    logSubmit: 'bounty: 领赏「{title}」（移交 {creature}）',
    logBisect: 'bisect: 定位信号 @{location}',
  },
} as const;

/** 每日悬赏通缉单模板池。 */
export const bountyTemplates: readonly BountyTemplate[] = [
  // ── 栏位 1：普通抓捕单（basic） ──
  {
    id: 'basic-any-2',
    slot: 'basic',
    title: '日常巡检清障',
    kind: 'catch-any',
    target: 2,
    points: 15,
    blocks: { runtime: 2 },
  },
  {
    id: 'basic-any-3',
    slot: 'basic',
    title: '工位例行排查',
    kind: 'catch-any',
    target: 3,
    points: 20,
    blocks: { runtime: 3 },
  },
  {
    id: 'basic-bug-2',
    slot: 'basic',
    title: '前端报错清理',
    kind: 'catch-family',
    family: 'bug',
    target: 2,
    points: 18,
    blocks: { runtime: 2 },
  },
  {
    id: 'basic-stack-2',
    slot: 'basic',
    title: '技术栈巡检采样',
    kind: 'catch-family',
    family: 'stack',
    target: 2,
    points: 18,
    blocks: { runtime: 2 },
  },
  {
    id: 'basic-office-2',
    slot: 'basic',
    title: '办公耗材清点',
    kind: 'catch-family',
    family: 'office',
    target: 2,
    points: 18,
    blocks: { runtime: 2 },
  },
  {
    id: 'basic-life-2',
    slot: 'basic',
    title: '茶水间续命普查',
    kind: 'catch-family',
    family: 'life',
    target: 2,
    points: 18,
    blocks: { runtime: 2 },
  },
  {
    id: 'basic-mystic-2',
    slot: 'basic',
    title: '玄学波动记录',
    kind: 'catch-family',
    family: 'mystic',
    target: 2,
    points: 20,
    blocks: { runtime: 2 },
  },

  // ── 栏位 2：进阶抓捕单（advanced） ──
  {
    id: 'adv-info-2',
    slot: 'advanced',
    title: '二级日志围捕',
    kind: 'catch-rarity',
    minRarity: 'info',
    target: 2,
    points: 28,
    blocks: { exception: 2 },
  },
  {
    id: 'adv-warn-1',
    slot: 'advanced',
    title: '高危告警拦截',
    kind: 'catch-rarity',
    minRarity: 'warn',
    target: 1,
    points: 32,
    blocks: { exception: 2 },
  },
  {
    id: 'adv-warn-2',
    slot: 'advanced',
    title: '重点隐患专项整治',
    kind: 'catch-rarity',
    minRarity: 'warn',
    target: 2,
    points: 42,
    blocks: { exception: 2, throwable: 1 },
  },
  {
    id: 'adv-error-1',
    slot: 'advanced',
    title: '生产故障紧急制动',
    kind: 'catch-rarity',
    minRarity: 'error',
    target: 1,
    points: 48,
    blocks: { throwable: 2 },
  },
  {
    id: 'adv-any-5',
    slot: 'advanced',
    title: '全楼大扫除行动',
    kind: 'catch-any',
    target: 5,
    points: 35,
    blocks: { runtime: 2, exception: 2 },
  },
  {
    id: 'adv-bug-3',
    slot: 'advanced',
    title: '顽固缺陷集中清零',
    kind: 'catch-family',
    family: 'bug',
    target: 3,
    points: 32,
    blocks: { exception: 2 },
  },
  {
    id: 'adv-mystic-3',
    slot: 'advanced',
    title: '灵异现场深度取证',
    kind: 'catch-family',
    family: 'mystic',
    target: 3,
    points: 35,
    blocks: { exception: 2 },
  },

  // ── 栏位 3：样本征集上交单（submit） ──
  {
    id: 'sub-bug-lv10',
    slot: 'submit',
    title: '复现样本征集：Bug 系',
    kind: 'submit',
    target: 1,
    family: 'bug',
    minLevel: 10,
    points: 42,
    blocks: { exception: 2 },
  },
  {
    id: 'sub-stack-lv10',
    slot: 'submit',
    title: '底座样本征集：技术栈系',
    kind: 'submit',
    target: 1,
    family: 'stack',
    minLevel: 10,
    points: 42,
    blocks: { exception: 2 },
  },
  {
    id: 'sub-office-lv10',
    slot: 'submit',
    title: '行政样本征集：办公物件系',
    kind: 'submit',
    target: 1,
    family: 'office',
    minLevel: 10,
    points: 42,
    blocks: { exception: 2 },
  },
  {
    id: 'sub-life-lv10',
    slot: 'submit',
    title: '补给样本征集：续命系',
    kind: 'submit',
    target: 1,
    family: 'life',
    minLevel: 10,
    points: 42,
    blocks: { exception: 2 },
  },
  {
    id: 'sub-mystic-lv10',
    slot: 'submit',
    title: '异常样本征集：玄学系',
    kind: 'submit',
    target: 1,
    family: 'mystic',
    minLevel: 10,
    points: 45,
    blocks: { exception: 2 },
  },
  {
    id: 'sub-indent-tab',
    slot: 'submit',
    title: '缩进普查：Tab 派样本',
    kind: 'submit',
    target: 1,
    indent: 'tab',
    points: 35,
    blocks: { exception: 2 },
  },
  {
    id: 'sub-indent-space',
    slot: 'submit',
    title: '缩进普查：空格派样本',
    kind: 'submit',
    target: 1,
    indent: 'space',
    points: 35,
    blocks: { exception: 2 },
  },
  {
    id: 'sub-schedule-early',
    slot: 'submit',
    title: '作息调研：早起型样本',
    kind: 'submit',
    target: 1,
    schedule: 'early',
    points: 35,
    blocks: { exception: 2 },
  },
  {
    id: 'sub-schedule-night',
    slot: 'submit',
    title: '作息调研：夜猫型样本',
    kind: 'submit',
    target: 1,
    schedule: 'night',
    points: 35,
    blocks: { exception: 2 },
  },
  {
    id: 'sub-editor-vim',
    slot: 'submit',
    title: '键位归档：Vim 个体样本',
    kind: 'submit',
    target: 1,
    editor: 'Vim',
    points: 48,
    blocks: { exception: 1, throwable: 1 },
  },
  {
    id: 'sub-editor-vscode',
    slot: 'submit',
    title: '键位归档：VS Code 个体样本',
    kind: 'submit',
    target: 1,
    editor: 'VS Code',
    points: 48,
    blocks: { exception: 1, throwable: 1 },
  },
  {
    id: 'sub-editor-jetbrains',
    slot: 'submit',
    title: '键位归档：JetBrains 个体样本',
    kind: 'submit',
    target: 1,
    editor: 'JetBrains',
    points: 48,
    blocks: { exception: 1, throwable: 1 },
  },
  {
    id: 'sub-stage-beta',
    slot: 'submit',
    title: '封版留档：beta 及以上样本',
    kind: 'submit',
    target: 1,
    minStage: 'beta',
    points: 60,
    blocks: { exception: 2, throwable: 2 },
  },
];
