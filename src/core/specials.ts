import { captureConfig } from '../data/capture-config';
import { specialConfig } from '../data/special-config';
import type { CreatureDef } from '../data/types';
import type { Zone } from './capture';
import { findCreature } from './spawn';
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
}

export interface VisibilityResult {
  encounter: Encounter;
  revealed: boolean;
}

type TickSlimeStage = (typeof specialConfig.tickSlime.stages)[number];

/**
 * 捕捉参数。默认按精灵稀有度取 captureConfig，显示缩放为 1。
 * 滴答姆按遭遇存在时长分阶段：显示变大、判定区变窄。
 * 竞态双子只剩一只（B8）时显示缩小到 specialConfig.raceTwins.singleDisplayScale（立绘本来画的是两只）。
 */
export function captureParams(encounter: Encounter, now: number): CaptureParams {
  const creature = findCreature(encounter.creatureId);
  const base = captureConfig[creature.rarity];
  const twinScale = encounter.twins?.left === 1 ? specialConfig.raceTwins.singleDisplayScale : 1;
  if (creature.special !== 'tick-slime') {
    return { zoneWidth: base.zoneWidth, oneWayMs: base.oneWayMs, displayScale: twinScale };
  }

  const stage = tickSlimeStage(now - encounter.createdAt);
  return {
    zoneWidth: base.zoneWidth * stage.zoneWidthScale,
    oneWayMs: base.oneWayMs,
    displayScale: stage.displayScale * twinScale,
  };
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

/**
 * 显示用的名称和稀有度。默认是真实名称，unknown = false。
 * 空指针在图鉴里还没抓到过时显示为 null / undefined。
 */
export function displayInfo(encounter: Encounter, caughtIds: readonly string[] = []): DisplayInfo {
  const creature = findCreature(encounter.creatureId);
  if (isUnidentified(creature, caughtIds)) {
    return { name: 'null', rarityText: 'undefined', unknown: true };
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
