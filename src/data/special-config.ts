import { coopConfig } from './coop-config';
import type { SpecialId } from './types';

/**
 * 特殊机制的参数，全部可配置（M4 起的，以及第二批特殊捕捉 11 文档的）。
 * 逻辑里只按精灵配置的 special 字段识别，不写死精灵编号。
 */
export const specialConfig = {
  heisenberg: {
    /** 页面切到后台累计满这么久，回来时现身。 */
    revealAfterMs: 10_000,
  },
  tickSlime: {
    /** 遭遇存在满这么久，原地变成溢出姆。 */
    overflowAfterMs: 30 * 60_000,
    /** 按遭遇存在时长分阶段；fromMs 是这一阶段的起点，按顺序覆盖。 */
    stages: [
      { fromMs: 0, displayScale: 1, zoneWidthScale: 1 },
      { fromMs: 10 * 60_000, displayScale: 1.2, zoneWidthScale: 0.85 },
      { fromMs: 20 * 60_000, displayScale: 1.4, zoneWidthScale: 0.7 },
    ],
  },
  raceTwins: {
    /** 竞态双子只剩一只时，画面里的立绘缩小到这个倍数（B8，立绘本来画的是两只，暂时这样表示）。 */
    singleDisplayScale: 0.8,
  },
  /** 光标萤（035）：报错段亮 onMs、灭 offMs，从亮开始；灭着的时候打断点算没打中（11 文档 2.1）。 */
  cursorBlink: { onMs: 700, offMs: 500 },
  /** 魔数黑猫（117）：报错段的起点固定在这个比例；放不下时贴着底（11 文档 2.1）。 */
  magicNumber: { zoneStart: 0.42 },
  /** NaN 精（073）：报错段看不见，打断点按这个几率算打中，和位置无关（11 文档 2.1）。 */
  nan: { hitChance: 0.3 },
  /** Vim 隐士（054）：判定区宽度乘这个系数（11 文档 2.2）。 */
  vim: { zoneWidthScale: 0.6 },
  /** 回滚鼹鼠（085）：每个遭遇里前这么多次没抓到，机会和捕获块都不扣（11 文档 2.2）。 */
  rollback: { freeMisses: 1 },
  /**
   * 僵尸进程蟹（077）：机会用完逃跑后，过 returnAfterMs 在同一地点再冒出来（新个体，机会重新给满），
   * 最多回来 maxReturns 次（11 文档 2.2）。
   */
  zombie: { returnAfterMs: 3 * 60_000, maxReturns: 2 },
  /** 标签页仓鼠（058）：抓到一只后原地再冒出一只，一窝最多 maxLitter 只（11 文档 2.2）。 */
  tabLitter: { maxLitter: 3 },
  /**
   * 闹钟鸡（103）：整点那一分钟判定区乘 onTheHourZoneScale；出没只在整点前后 aroundMs 之内
   * （时间窗口写在它的 habitats 里，这里的数字和文案共用，11 文档 2.2）。
   */
  alarm: { onTheHourZoneScale: 2, aroundMs: 5 * 60_000 },
  /** 广播喇叭花（081）：广播从发出起 windowMs 之内有效，超过的其他玩家不处理（11 文档 2.3）。 */
  horn: { windowMs: 10 * 60_000 },
} as const;

/**
 * 遭遇界面底部日志里的暗示文案：特殊精灵看起来「不太对劲」时，提醒玩家这是机制，不是坏了。
 * 只点到为止，不直接说出做法。按精灵配置的 special 字段取。
 */
export const specialHints = {
  /** 海森堡虫还没现身时显示（代替「一只野生的 … 出现了」）。 */
  heisenbergHidden: ['它好像在你看着的时候不会出现……', '也许该假装去忙点别的。'],
  /** 其他特殊精灵：显示在「一只野生的 … 出现了」下面。 */
  encounter: {
    'tick-slime': ['它好像在一点点变大……'],
    deadlock: ['它们互相咬着尾巴，一个人解不开'],
    'off-by-one': ['时机条上的高亮好像差了那么一点点……'],
    'null-pointer': ['那里明明什么都没有，可又确实有东西在。'],
    'cursor-blink': ['报错行一闪一闪的……'],
    'single-step': ['代码好像在一行一行地往上蹦。'],
    'magic-number': ['报错行好像总停在同一个地方……'],
    nan: ['代码里找不到报错行，只看到一个 NaN。'],
    'white-screen': ['屏幕一片白，只有右边的滚动条还亮着。'],
    commented: ['它整个被 // 注释掉了。'],
    popup: ['它好像不太喜欢被拒绝。'],
    rollback: ['它手里的铲子好像能把刚才的事挖回去。'],
    vim: ['它被困在终端里，看起来哪也去不了。'],
    zombie: ['它看起来怎么也杀不死……'],
    'tab-litter': ['旁边好像还藏着好几只……'],
    'lost-sheep': ['它东张西望，好像随时会走丢。'],
    'dirty-read': ['这只好像哪里不太对劲……'],
    alarm: ['它一直盯着钟，好像在等整点。'],
    horn: ['它一出来，整栋楼都听见了。'],
  } satisfies Partial<Record<SpecialId, readonly string[]>>,
  /**
   * 图鉴履历表「捕捉」一行的文案（11 文档 3.2）：遇到过或抓到过就显示。没有文案的（Hello World 蛋、普通精灵）不显示。
   * 文案里的数字用配置拼出来，改了配置文案跟着变。
   */
  dex: {
    heisenberg: '盯着它就不出来。切到别的标签页待一会儿，再回来看看。',
    'race-twins': '总是两只一起出现，先抓哪只，另一只的作息就和它相反。',
    'tick-slime': `放着不管会越长越大，越晚越难抓；放满 ${specialConfig.tickSlime.overflowAfterMs / 60_000} 分钟会变成溢出姆。`,
    overflow: '野外遇不到，滴答姆放久了会变成它。',
    deadlock: `一个人抓不了，要喊同事 ${coopConfig.windowMs / 60_000} 分钟内一起点。`,
    'off-by-one': '真正的报错行和看到的差一格。',
    'null-pointer': '哪里都可能冒出来，抓到之前不知道它长什么样。',
    'cursor-blink': '报错行一亮一灭，灭着的时候打断点不算。',
    'single-step': '代码一行一行跳着走，每行停一下，看准了再点。',
    'magic-number': `报错行永远在 ${Math.round(specialConfig.magicNumber.zoneStart * 100)}% 的位置。`,
    nan: '看不到报错行，什么时候打断点都一样，全看运气。',
    'white-screen': '代码窗口全白，看右边滚动条上的红标记来打断点。',
    commented: '被注释掉了，先点「取消注释」才能抓或开打。',
    popup: '一来就弹窗要权限，点「拒绝」才能抓，点「允许」它就跑了。',
    rollback: '每次遭遇第一次没抓到会回滚：机会不扣，捕获块退回。',
    vim: '机会用完也不会跑（它退不出去），就是特别难抓。离开要点 :q!。',
    zombie: `跑了还会在原地冒出来，最多回来 ${specialConfig.zombie.maxReturns} 次；点「离开」才算真走。`,
    'tab-litter': `抓到一只，原地马上再冒一只，一窝最多 ${specialConfig.tabLitter.maxLitter} 只。`,
    'lost-sheep': '没抓中它就跑到别的地点去，回楼层找找。',
    'dirty-read': '会装成别的精灵，抓到才露出真身。',
    alarm: `只在整点前后 ${specialConfig.alarm.aroundMs / 60_000} 分钟出现，正好整点那一分钟最好抓。`,
    horn: '谁遇到它全楼都会听到，这时去消息队列也能遇到一只。',
  } satisfies Partial<Record<SpecialId, string>>,
} as const;

/** 某种特殊机制在遭遇里的暗示文案；没有就返回空数组。 */
export function encounterHintsOf(special: SpecialId | undefined): readonly string[] {
  if (special === undefined) return [];
  const hints: Partial<Record<SpecialId, readonly string[]>> = specialHints.encounter;
  return hints[special] ?? [];
}

/** 某种特殊机制在图鉴履历表里「捕捉」一行的文案；没有（普通精灵、Hello World 蛋）返回 null。 */
export function dexHintOf(special: SpecialId | undefined): string | null {
  if (special === undefined) return null;
  const hints: Partial<Record<SpecialId, string>> = specialHints.dex;
  return hints[special] ?? null;
}
