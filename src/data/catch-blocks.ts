/** 捕获块（精灵球）的编号，按异常范围从窄到宽（07 文档第 3 节）。 */
export type CatchBlockId = 'typo' | 'runtime' | 'exception' | 'throwable' | 'catch-all';

export interface CatchBlockDef {
  id: CatchBlockId;
  /** 界面上的中文名。 */
  name: string;
  /** 界面上的代码写法，用等宽字体显示。 */
  code: string;
  /** 托盘上的短名（U3），等宽字体显示。 */
  short: string;
  /** 等级 0–4，和稀有度的 order 对应：等级不低于稀有度序号才接得住（E20）。 */
  tier: number;
  /** 不限量（09 文档 R1）：只有拼写捕获块。其余的有数量，存在存档的 supplies 里。 */
  unlimited: boolean;
  /** 能不能越级硬接比自己高级的精灵（09 R37）。 */
  reachUp: boolean;
  /** 越级硬接时每差一级，按住概率乘这个数（09 R37）。 */
  underTierHoldMult: number;
  /** 越级硬接时每差一级，断点的判定区宽度乘这个数（2026-12-01 负责人定：拼写捕获块越级时断点变小）。 */
  underTierZoneMult: number;
}

/** 运行时及以上四种越级硬接时的代价（09 R37）：按住概率每差一级 × 0.2，判定区不变。 */
const REACH_UP_BY_HOLD = { reachUp: true, underTierHoldMult: 0.2, underTierZoneMult: 1 } as const;

/** 五级捕获块，按等级升序（07 文档第 3 节）。 */
export const catchBlocks: CatchBlockDef[] = [
  {
    id: 'typo',
    name: '拼写捕获块',
    code: 'catch (TypoError)',
    short: 'Typo',
    tier: 0,
    unlimited: true,
    // 2026-12-01 负责人改定（取代 09 R38）：拼写捕获块也能抓所有稀有度，代价是每差一级断点只剩 3 成、按住概率也只剩 3 成。
    // 按住打折是为了让免费的拼写块越级时比运行时捕获块还难抓（按 E28 的粗算，各稀有度都低于运行时）。
    // TODO(规则待定): 两个 0.3 是 2026-12-01 负责人先定的数（0.5 时打残的 INFO 用拼写块三次能抓到六成多，太松），待试玩后调
    reachUp: true,
    underTierHoldMult: 0.3,
    underTierZoneMult: 0.3,
  },
  {
    id: 'runtime',
    name: '运行时捕获块',
    code: 'catch (RuntimeError)',
    short: 'Runtime',
    tier: 1,
    unlimited: false,
    ...REACH_UP_BY_HOLD,
  },
  {
    id: 'exception',
    name: '异常捕获块',
    code: 'catch (Exception)',
    short: 'Exception',
    tier: 2,
    unlimited: false,
    ...REACH_UP_BY_HOLD,
  },
  {
    id: 'throwable',
    name: '全量捕获块',
    code: 'catch (Throwable)',
    short: 'Throwable',
    tier: 3,
    unlimited: false,
    ...REACH_UP_BY_HOLD,
  },
  {
    id: 'catch-all',
    name: '万能捕获块',
    code: 'catch (...)',
    short: '...',
    tier: 4,
    unlimited: false,
    ...REACH_UP_BY_HOLD,
  },
];

/**
 * 捕捉的数字（07 文档 E24、E25）。逻辑里只读这里。
 * 判定区体力系数 = hpZoneMin + hpZoneSpan × (1 − 剩余体力比例)。
 * 按住概率 = (baseHold[稀有度] + hpHoldBonus × (1 − 剩余体力比例) + 有状态时 statusHoldBonus)
 *   × overTierHoldMult^(高出的等级)，或越级硬接时 × 捕获块的 underTierHoldMult^(差的等级)（09 R37），最高 maxHold。
 */
export const captureBalance = {
  hpZoneMin: 0.6,
  hpZoneSpan: 1.0,
  baseHold: { debug: 0.6, info: 0.5, warn: 0.4, error: 0.3, fatal: 0.2 },
  hpHoldBonus: 0.5,
  statusHoldBonus: 0.1,
  overTierHoldMult: 0.9,
  maxHold: 0.95,
} as const;

/** 按编号取捕获块。编号不在配置里只可能是代码写错了，直接抛错。 */
export function findCatchBlock(id: CatchBlockId): CatchBlockDef {
  const block = catchBlocks.find((item) => item.id === id);
  if (block === undefined) {
    throw new RangeError(`没有捕获块 ${id}`);
  }
  return block;
}

/** 捕获块图标的运行时 URL（U3）：public/assets/items/catch-{编号}.webp，界面托盘和 Phaser 演出共用。 */
export function catchBlockIcon(id: CatchBlockId): string {
  return `/assets/items/catch-${id}.webp`;
}
