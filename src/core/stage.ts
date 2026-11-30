/**
 * 发布阶段（B5）：等级上限、下一阶段、合并分支。纯函数，不碰界面和存储。
 * 规则见 docs/05-v0.2-decisions.md 第 6 节（D31–D36）和 01 文档 3.3。
 */
import { stageConfig } from '../data/stage-config';
import type { StageId } from '../data/types';
import { versionOf } from './individual';
import { LOG_LIMIT, recordBestStage, type Individual, type LogEntry, type SaveV9 } from './save';
import { findCreature } from './spawn';

/** 还能升阶的阶段（lts 之外）。 */
type UpgradableStage = Exclude<StageId, 'lts'>;

function canUpgrade(stage: StageId): stage is UpgradableStage {
  return stage !== 'lts';
}

/** 这只个体的等级上限：stageConfig.levelCap[stage]（D31）。 */
export function levelCapOf(ind: Individual): number {
  return stageConfig.levelCap[ind.stage];
}

/** 下一阶段；lts 返回 null。 */
export function nextStage(stage: StageId): StageId | null {
  if (!canUpgrade(stage)) {
    return null;
  }
  return stageConfig.order[stageConfig.order.indexOf(stage) + 1];
}

/** 升到下一阶需要几只材料（D33）；lts 返回 null。 */
export function mergeCostOf(ind: Individual): number | null {
  return canUpgrade(ind.stage) ? stageConfig.mergeCost[ind.stage] : null;
}

/**
 * 能当材料的个体（D35、D36）：同一个 creatureId、不是目标本身、不在队伍里、不在防守队里（C3）、不在 excluded 里（C4，交换中的个体）；按等级从低到高排。
 * 同等级保持收藏里的原顺序。目标不存在、或目标本身在 excluded 里（交换中不能当目标）时返回空数组。
 */
export function mergeCandidates(
  save: SaveV9,
  targetUid: string,
  excluded: readonly string[] = [],
): Individual[] {
  const target = save.collection.find((item) => item.uid === targetUid);
  if (target === undefined || excluded.includes(targetUid)) {
    return [];
  }
  // TODO(规则待定): 同等级的材料按收藏里的原顺序排，文档只写了按等级从低到高。
  return save.collection
    .filter(
      (item) =>
        item.creatureId === target.creatureId &&
        item.uid !== targetUid &&
        !save.team.includes(item.uid) &&
        !save.defense.includes(item.uid) &&
        !excluded.includes(item.uid),
    )
    .sort((a, b) => a.level - b.level);
}

/**
 * 合并分支（D33、D36）：目标的 stage 升一阶，其他字段（等级、经验、个体差异、闪光、技能）不变；
 * 材料从收藏里删掉，它们的经验不转移。更新 bestStage，追加一条日志 `merged: {名} → v2.3-beta`。
 * materialUids 的数量必须正好等于 mergeCostOf，不能重复，且都在 mergeCandidates 里，否则抛错。
 */
export function mergeBranch(
  save: SaveV9,
  targetUid: string,
  materialUids: string[],
  now: number,
): SaveV9 {
  const target = save.collection.find((item) => item.uid === targetUid);
  if (target === undefined) {
    throw new Error(`找不到要升阶的个体 ${targetUid}`);
  }
  const cost = mergeCostOf(target);
  const next = nextStage(target.stage);
  if (cost === null || next === null) {
    throw new Error(`${target.stage} 已经是最高阶段，不能再合并`);
  }
  if (materialUids.length !== cost) {
    throw new Error(`${target.stage} 升阶需要 ${cost} 只材料，收到 ${materialUids.length} 只`);
  }
  if (new Set(materialUids).size !== materialUids.length) {
    throw new Error('材料不能重复');
  }
  const candidates = mergeCandidates(save, targetUid);
  if (!materialUids.every((uid) => candidates.some((item) => item.uid === uid))) {
    throw new Error('材料必须是同种、不在队伍里、不是目标本身的个体');
  }

  const upgraded: Individual = { ...target, stage: next };
  const collection = save.collection
    .filter((item) => !materialUids.includes(item.uid))
    .map((item) => (item.uid === targetUid ? upgraded : item));
  const entry: LogEntry = {
    at: now,
    text: `merged: ${findCreature(target.creatureId).name} → ${versionOf(target.level, next)}`,
    tone: 'ok',
  };
  const merged: SaveV9 = {
    ...save,
    collection,
    log: [entry, ...save.log].slice(0, LOG_LIMIT),
  };
  return recordBestStage(merged, target.creatureId, next);
}
