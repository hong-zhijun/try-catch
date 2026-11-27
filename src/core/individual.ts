import { spawnConfig } from '../data/spawn-config';
import { stageConfig } from '../data/stage-config';
import { editors, indentLabels, scheduleLabels, type Indent, type Schedule } from '../data/traits';
import type { CreatureDef, StageId } from '../data/types';
import type { Rng } from './rng';

/** 个体差异，遭遇生成时确定，之后不变。 */
export interface Traits {
  indent: Indent;
  schedule: Schedule;
  editor: string;
}

const INDENTS = Object.keys(indentLabels) as Indent[];
const SCHEDULES = Object.keys(scheduleLabels) as Schedule[];
const HEX_DIGITS = '0123456789abcdef';

/** 缩进、作息、编辑器各自均匀随机。 */
export function rollTraits(rng: Rng): Traits {
  return {
    indent: rng.pick(INDENTS),
    schedule: rng.pick(SCHEDULES),
    editor: rng.pick(editors),
  };
}

/** 相反的作息（B8，D42：竞态双子的第二只和先抓的那只作息相反）。 */
export function oppositeSchedule(schedule: Schedule): Schedule {
  return schedule === 'early' ? 'night' : 'early';
}

/**
 * 等级。有进化等级的取 [level, level + evolvedLevelSpan]；
 * 其他按稀有度取野生等级区间。两端都包含。
 */
export function rollLevel(c: CreatureDef, rng: Rng): number {
  const evolveLevel = c.evolution?.level;
  if (evolveLevel !== undefined) {
    return rng.int(evolveLevel, evolveLevel + spawnConfig.evolvedLevelSpan);
  }
  const [min, max] = spawnConfig.wildLevel[c.rarity];
  return rng.int(min, max);
}

/** 是否闪光，按 spawnConfig.shinyChance。 */
export function rollShiny(rng: Rng): boolean {
  return rng.chance(spawnConfig.shinyChance);
}

/** 12 位十六进制随机 ID。 */
export function makeId(rng: Rng): string {
  let id = '';
  for (let i = 0; i < 12; i++) {
    id += HEX_DIGITS[rng.int(0, 15)];
  }
  return id;
}

/**
 * 等级换算成版本号：Lv.18 → v1.8，Lv.5 → v0.5。传了发布阶段时加后缀（B5）：
 * Lv.23 beta → v2.3-beta，stable 不带后缀，LTS → v6.0-LTS。不传（野生精灵）不加后缀。
 */
export function versionOf(level: number, stage?: StageId): string {
  const base = `v${Math.floor(level / 10)}.${level % 10}`;
  return stage === undefined ? base : `${base}${stageConfig.suffix[stage]}`;
}
