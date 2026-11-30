import { breakpointConfig } from '../data/breakpoint-config';
import { captureConfig } from '../data/capture-config';
import { specialConfig } from '../data/special-config';
import type { CreatureDef } from '../data/types';
import { judge, rollZone, scrollPos, type Zone } from './capture';
import type { Rng } from './rng';
import { findCreature } from './spawn';
import { localParts } from './time';
import type { Encounter } from './world';

/** 一次尝试的捕捉参数。界面和场景只能从这里取。 */
export interface CaptureParams {
  zoneWidth: number;
  oneWayMs: number;
  displayScale: number;
}

export interface DisplayInfo {
  name: string;
  rarityText?: string;
  unknown: boolean;
  /** 脏读狐（084）抓到之前是伪装的：这是伪装成的精灵编号，name 也是它的名字。没有伪装时不给这个字段。 */
  disguisedAs?: string;
}

export interface VisibilityResult {
  encounter: Encounter;
  revealed: boolean;
}

type TickSlimeStage = (typeof specialConfig.tickSlime.stages)[number];

/**
 * 精灵自己的捕捉参数（不含闹钟鸡的整点加宽，见 captureParams）。默认按精灵稀有度取 captureConfig，显示缩放为 1。
 * 滴答姆按遭遇存在时长分阶段：显示变大、判定区变窄。
 * Vim 隐士（054）的判定区乘 specialConfig.vim.zoneWidthScale（更窄）。
 * 竞态双子只剩一只（B8）时显示缩小到 specialConfig.raceTwins.singleDisplayScale（立绘本来画的是两只）。
 * 页面用它判断「阶段有没有变」：整点那一分钟的加宽不算阶段变化，免得打断点时判定区被重置。
 */
export function spriteCaptureParams(encounter: Encounter, now: number): CaptureParams {
  const creature = findCreature(encounter.creatureId);
  const base = captureConfig[creature.rarity];
  const twinScale = encounter.twins?.left === 1 ? specialConfig.raceTwins.singleDisplayScale : 1;
  if (creature.special === 'tick-slime') {
    const stage = tickSlimeStage(now - encounter.createdAt);
    return {
      zoneWidth: base.zoneWidth * stage.zoneWidthScale,
      oneWayMs: base.oneWayMs,
      displayScale: stage.displayScale * twinScale,
    };
  }
  const zoneScale = creature.special === 'vim' ? specialConfig.vim.zoneWidthScale : 1;
  return {
    zoneWidth: base.zoneWidth * zoneScale,
    oneWayMs: base.oneWayMs,
    displayScale: twinScale,
  };
}

/**
 * 捕捉参数：在 spriteCaptureParams 上加闹钟鸡（103）的整点加宽。游戏时钟的本地时间分钟为 0（整点那一分钟）时，
 * 判定区乘 alarm.onTheHourZoneScale（12 文档 2.2）。判定区要在开始打断点时定，整点中途的变化由页面按开始时的参数算。
 * TODO(规则待定): 脏读狐伪装期间，判定区和打断点速度仍按真身的稀有度算（文档只写了捕获块的判定按真身），这里沿用。
 */
export function captureParams(encounter: Encounter, now: number): CaptureParams {
  const params = spriteCaptureParams(encounter, now);
  if (
    findCreature(encounter.creatureId).special !== 'alarm' ||
    localParts(now).minutes % 60 !== 0
  ) {
    return params;
  }
  return { ...params, zoneWidth: params.zoneWidth * specialConfig.alarm.onTheHourZoneScale };
}

/** 脏读狐（084）还没抓到（仍是伪装）。 */
export function isDisguised(encounter: Encounter): boolean {
  return encounter.disguise !== undefined;
}

/** 去掉伪装（开战或抓到时揭晓）。不修改入参。 */
export function withoutDisguise(encounter: Encounter): Encounter {
  return { ...encounter, disguise: undefined };
}

/**
 * 画面上显示的精灵（名字之外的立绘、稀有度、族群、编号都用它）：脏读狐抓到之前是伪装的那只，其余是真身。
 * 判定（judgeCatch、捕捉参数）和战斗仍用真身，见 captureParams 的注释。
 */
export function shownCreatureOf(encounter: Encounter): CreatureDef {
  return findCreature(encounter.disguise ?? encounter.creatureId);
}

/**
 * 显示判定区 → 实际判定区。默认原样返回。
 * 差一虫的实际判定区向右偏一格；右侧放不下时改为向左偏一格。
 */
export function hitZone(displayZone: Zone, encounter: Encounter): Zone {
  if (findCreature(encounter.creatureId).special !== 'off-by-one') {
    return displayZone;
  }
  const { start, width } = displayZone;
  if (start + width * 2 > 1) {
    return { start: start - width, width };
  }
  return { start: start + width, width };
}

/** 精灵是否隐身。海森堡虫在场且还没现身时为 true。 */
export function isHidden(encounter: Encounter): boolean {
  return encounter.hidden === true;
}

/** 打断点条的长相（12 文档 2.1）：normal 普通；nan 不画报错段、报错行写 NaN；white 代码窗口整片白。 */
export type BarLook = 'normal' | 'nan' | 'white';

/** 没中时结果行要写的特殊说法：回滚鼹鼠「rollback: 这次不算」，Vim 隐士「它也退不出去」。 */
export type MissNote = 'rollback' | 'vim-stuck';

/**
 * 没中的代价（missCost 的结果）：attemptsCost 是扣几次机会；refund 为 true 时这次接住用掉的捕获块退回来；
 * note 是结果行要写的特殊说法（没有就按普通的「断错行了」等写）。
 */
export interface MissCost {
  attemptsCost: 0 | 1;
  refund: boolean;
  note?: MissNote;
}

/**
 * 报错段的起点（直接捕捉和战斗共用）：默认随机（rollZone）；魔数黑猫（117）固定在 zoneStart，放不下时贴着底。
 */
export function rollAimZone(encounter: Encounter, width: number, rng: Rng): Zone {
  if (findCreature(encounter.creatureId).special !== 'magic-number') {
    return rollZone(width, rng);
  }
  if (!(width > 0) || width > 1) {
    throw new RangeError(`判定区宽度必须在 (0, 1] 之间，收到 ${width}`);
  }
  return { start: Math.min(specialConfig.magicNumber.zoneStart, 1 - width), width };
}

/**
 * 打断点条滚到的位置（0–1）：默认 scrollPos；单步蜗（046）按整行取整，每格一行，滚完一圈的总时间不变。
 */
export function barPos(encounter: Encounter, elapsedMs: number, oneWayMs: number): number {
  const pos = scrollPos(elapsedMs, oneWayMs);
  if (findCreature(encounter.creatureId).special !== 'single-step') {
    return pos;
  }
  const lines = breakpointConfig.trackLines;
  return Math.floor(pos * lines) / lines;
}

/**
 * 报错段这一刻亮不亮：光标萤（035）按 onMs 亮、offMs 灭循环，从亮开始；其他精灵永远亮。
 * elapsedMs 是这一轮打断点条滚过的时间（暂停不计）。
 */
export function bandVisible(encounter: Encounter, elapsedMs: number): boolean {
  if (findCreature(encounter.creatureId).special !== 'cursor-blink') {
    return true;
  }
  const { onMs, offMs } = specialConfig.cursorBlink;
  const cycle = onMs + offMs;
  const t = ((elapsedMs % cycle) + cycle) % cycle;
  return t < onMs;
}

/**
 * 停笔是否打中（judgeCatch 的 zoneHit）：NaN 精（073）按 hitChance 掷，和位置无关；
 * 光标萤的报错段灭着时没打中；其余按 pos 是否落在实际判定区里（差一虫经 hitZone 偏一格）。
 */
export function zoneHitOf(
  encounter: Encounter,
  pos: number,
  elapsedMs: number,
  displayZone: Zone,
  rng: Rng,
): boolean {
  if (findCreature(encounter.creatureId).special === 'nan') {
    return rng.chance(specialConfig.nan.hitChance);
  }
  if (!bandVisible(encounter, elapsedMs)) {
    return false;
  }
  return judge(pos, hitZone(displayZone, encounter));
}

/** 打断点条的长相：NaN 精是 nan，白屏幽灵是 white，其余是 normal。 */
export function barLook(encounter: Encounter): BarLook {
  switch (findCreature(encounter.creatureId).special) {
    case 'nan':
      return 'nan';
    case 'white-screen':
      return 'white';
    default:
      return 'normal';
  }
}

/**
 * 没中的代价。回滚鼹鼠（085）：前 freeMisses 次没抓到不扣机会、捕获块退回（用掉的次数由 afterMiss 记下）；
 * Vim 隐士（054）：剩 1 次时没中不扣，剩余机会最少停在 1（它退不出去）；其余扣一次、不退。
 */
export function missCost(encounter: Encounter): MissCost {
  const special = findCreature(encounter.creatureId).special;
  if (special === 'rollback' && (encounter.rolledBack ?? 0) < specialConfig.rollback.freeMisses) {
    return { attemptsCost: 0, refund: true, note: 'rollback' };
  }
  if (special === 'vim' && encounter.attemptsLeft <= 1) {
    return { attemptsCost: 0, refund: false, note: 'vim-stuck' };
  }
  return { attemptsCost: 1, refund: false };
}

/** 没中之后遭遇上要记的状态：回滚鼹鼠用掉一次免费次数。不修改入参。 */
export function afterMiss(encounter: Encounter, cost: MissCost): Encounter {
  if (cost.note !== 'rollback') {
    return encounter;
  }
  return { ...encounter, rolledBack: (encounter.rolledBack ?? 0) + 1 };
}

/** 注释幽灵（114）还没取消注释：画面发灰半透明，「捕捉」「战斗」换成「取消注释」。 */
export function isCommented(encounter: Encounter): boolean {
  return (
    findCreature(encounter.creatureId).special === 'commented' && encounter.uncommented !== true
  );
}

/** 弹窗水母（060）的权限请求还没回答过：进遭遇页时要先弹。 */
export function isPopupPending(encounter: Encounter): boolean {
  return findCreature(encounter.creatureId).special === 'popup' && encounter.popupAnswered !== true;
}

/** 遭遇里「离开」按钮的文字：Vim 隐士（054）是 :q!，其余是「离开」。 */
export function leaveLabelOf(encounter: Encounter): string {
  return findCreature(encounter.creatureId).special === 'vim' ? ':q!' : '离开';
}

/**
 * 显示用的名称和稀有度。默认是真实名称，unknown = false。
 * 空指针在图鉴里还没抓到过时显示为 null / undefined。
 * 脏读狐（084）抓到之前显示成伪装的那只（disguisedAs 是它的编号）。
 */
export function displayInfo(encounter: Encounter, caughtIds: readonly string[] = []): DisplayInfo {
  const creature = findCreature(encounter.creatureId);
  if (isUnidentified(creature, caughtIds)) {
    return { name: 'null', rarityText: 'undefined', unknown: true };
  }
  if (encounter.disguise !== undefined) {
    return {
      name: findCreature(encounter.disguise).name,
      unknown: false,
      disguisedAs: encounter.disguise,
    };
  }
  return { name: creature.name, unknown: false };
}

/**
 * 名称还看不出来：空指针在图鉴里还没抓到过（displayInfo 和广播文案（C5）共用这一条规则）。
 */
export function isUnidentified(creature: CreatureDef, caughtIds: readonly string[]): boolean {
  return creature.special === 'null-pointer' && !caughtIds.includes(creature.id);
}

/** 页面切到后台：隐身中的遭遇记下切走的时刻。不修改入参。 */
export function onPageHidden(encounter: Encounter, now: number): Encounter {
  if (!isHidden(encounter) || encounter.hiddenSince !== undefined) {
    return encounter;
  }
  return { ...encounter, hiddenSince: now };
}

/**
 * 页面切回前台：累加这次在后台的时长，清掉切走时刻。
 * 累计满阈值时现身；没有在后台待过就原样返回。
 */
export function onPageVisible(encounter: Encounter, now: number): VisibilityResult {
  if (!isHidden(encounter) || encounter.hiddenSince === undefined) {
    return { encounter, revealed: false };
  }

  const hiddenAccumMs = (encounter.hiddenAccumMs ?? 0) + Math.max(0, now - encounter.hiddenSince);
  const revealed = hiddenAccumMs >= specialConfig.heisenberg.revealAfterMs;
  return {
    encounter: {
      ...encounter,
      hidden: !revealed,
      hiddenAccumMs,
      hiddenSince: undefined,
    },
    revealed,
  };
}

/** 滴答姆在当前存在时长下处于哪一阶段。 */
function tickSlimeStage(elapsedMs: number): TickSlimeStage {
  const elapsed = Math.max(0, elapsedMs);
  let current: TickSlimeStage = specialConfig.tickSlime.stages[0];
  for (const stage of specialConfig.tickSlime.stages) {
    if (elapsed >= stage.fromMs) {
      current = stage;
    }
  }
  return current;
}
