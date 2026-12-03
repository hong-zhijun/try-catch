import type { CatchBlockId } from './catch-blocks';
import type { BlockBundle } from './supply-config';
import type { LocationId, RarityId } from './types';

export interface WeightedBlockEntry {
  readonly id: CatchBlockId;
  readonly weight: number;
}

/**
 * 祖传考古（v0.6）的全部数值与文案池配置。
 * 逻辑层（src/core/archeology.ts）只读这里，不写死数字或精灵编号。
 */
export const archeologyConfig = {
  /** 盘面边长：5 × 5 = 25 格。 */
  gridSize: 5,
  /** 短 commit hash 长度（十六进制字符数）。 */
  hashLength: 7,
  /** 每张盘面初始配发的 git blame 探针数。 */
  initialProbes: 12,
  /** 每天额外开启新盘面的复用点花费。 */
  extraBoardCost: 30,
  /** 每天最多可额外开启几张盘面（不含每日免费第 1 张）。 */
  maxExtraBoards: 2,
  /** 普通挖掘消耗的探针数。 */
  digCost: 1,
  /** 挖到屎山陷阱额外再扣的探针数（共扣 digCost + trapExtraCost，最低扣到 0）。 */
  trapExtraCost: 1,
  /** 每张 25 格盘面里各类格子的固定数量（合计必须等于 gridSize * gridSize = 25）。 */
  counts: {
    points: 3,
    block: 2,
    fossil: 1,
    trap: 4,
    empty: 15,
  },
  /** 复用点遗物格随机给的复用点区间（两端包含）。 */
  pointsRange: { min: 10, max: 20 },
  /**
   * 封存捕获块格的抽取权重。
   * TODO(规则待定): 封存捕获块的具体权重未定细则，先按 runtime 60 / exception 32 / throwable 8 配置。
   */
  blockWeights: [
    { id: 'runtime', weight: 60 },
    { id: 'exception', weight: 32 },
    { id: 'throwable', weight: 8 },
  ] as readonly WeightedBlockEntry[],
  /** 远古精灵胶囊候选池允许的野生稀有度。 */
  fossilRarities: ['warn', 'error'] as readonly RarityId[],
  /** 远古精灵解封时的初始等级。 */
  fossilLevel: 15,
  /** 远古精灵解封时的发布阶段。 */
  fossilStage: 'alpha' as const,
  /** 远古精灵解封记录的合法地点（对应 locations.ts 里的 COBOL 金库）。 */
  fossilLocation: 'cobol-vault' as LocationId,
  /** 本盘全部遗产挖齐后自动发放的完美考古全清奖。 */
  perfectReward: {
    points: 25,
    blocks: { exception: 1 } as BlockBundle,
  },
  /** 按格子类型配置的搞笑前辈 commit 消息池。 */
  messages: {
    empty: [
      'fix',
      'update',
      'wip',
      'final_v3_真最终版',
      'final_v3_打死不改版_2',
      '先这样明天再改（2019）',
      '不知道为什么加个空行就好了',
      '老板站在后面先提交一下',
      '格式化代码，顺便修了个小问题',
      '合并冲突手解，应该没漏吧',
      '去掉调试用的 console.log("111111")',
      '兼容 IE6 的神秘补丁（已无人看懂）',
      '周五 18:59 紧急热修',
      '把魔法数字 42 抽成了常量 FORTY_TWO',
      '注释掉了报错的那行，测试全绿',
      '临时绕过，下个迭代一定重构',
      '抄自 StackOverflow 高赞回答',
      '产品改回第一版方案了',
      '修好了，别问原理',
      'chore: 升级版本号祈求平安',
    ],
    points: [
      '前辈藏在注释里的私房钱',
      '未走完报销流程的复用预算包',
      '离职交接文档夹层里的遗产点券',
      '废弃特性分支里没花完的配额',
      '2018 年团建结余经费 hash 凭证',
      '老架构师留下的隐藏彩蛋奖励',
    ],
    block: [
      '未拆封的远古备份包',
      '机房搬迁时遗落在机柜底下的补给盒',
      '上古版本发布前囤积的应急捕获块',
      '封存在 vendor 目录里的绝版异常处理库',
      '容灾演练剩下来的高阶捕获容器',
    ],
    fossil: [
      'COBOL 金库休眠仓：低温封存活体样本',
      '1999 千年虫应急封存胶囊（请勿断电）',
      '祖传核心模块深处的远古琥珀镜像',
      '创世提交 init commit 封印的初代个体',
    ],
    trap: [
      '删了一行没人用的注释，全崩了',
      '循环依赖炸弹：A 引 B，B 引 C，C 引 A',
      'DO NOT TOUCH：动了这行财务对账全错',
      '祖传全局单例：改一个字段塌半座楼',
      '正则回溯深渊：CPU 瞬间飙到 100%',
      '七层嵌套三元表达式（写的人已跑路）',
      '睡眠 300ms 镇住的竞态幽灵，删掉必炸',
      '把生产库连接串硬编码在测试脚本里',
    ],
  },
} as const;
