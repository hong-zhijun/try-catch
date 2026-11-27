import { captureConfig } from '../data/capture-config';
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

/**
 * 捕捉参数。默认按精灵稀有度取 captureConfig，显示缩放为 1。
 * 特殊的捕捉机制（M4）在这里按精灵配置的 special 字段分派。
 */
export function captureParams(encounter: Encounter, now: number): CaptureParams {
  // M2 的参数只由稀有度决定，与时间无关；M4 的滴答姆会用到 now。
  void now;
  const creature = findCreature(encounter.creatureId);
  const { zoneWidth, oneWayMs } = captureConfig[creature.rarity];
  return { zoneWidth, oneWayMs, displayScale: 1 };
}

/**
 * 显示判定区 → 实际判定区。默认原样返回。
 * 差一虫（M4）在这里把判定区偏移一格。
 */
export function hitZone(displayZone: Zone, encounter: Encounter): Zone {
  // M4 的差一虫会用到 encounter。
  void encounter;
  return displayZone;
}

/** 精灵是否隐身。默认 false；海森堡虫（M4）在这里实现。 */
export function isHidden(encounter: Encounter): boolean {
  // M4 的海森堡虫会用到 encounter。
  void encounter;
  return false;
}

/**
 * 显示用的名称和稀有度。默认是真实名称，unknown = false。
 * 空指针（M4）在这里返回未知的显示。
 */
export function displayInfo(encounter: Encounter): DisplayInfo {
  return { name: findCreature(encounter.creatureId).name, unknown: false };
}
