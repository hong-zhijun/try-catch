/**
 * 发布阶段（B5）：等级上限、下一阶段、合并分支。纯函数，不碰界面和存储。
 * 规则见 docs/05-v0.2-decisions.md 第 6 节（D31–D36）和 01 文档 3.3。
 */
import { stageConfig } from '../data/stage-config';
import type { StageId } from '../data/types';
import { workingUids } from './dispatch';
import { versionOf } from './individual';
import { LOG_LIMIT, recordBestStage, type Individual, type LogEntry, type SaveV10 } from './save';
import { findCreature } from './spawn';

/**
 * 合并时不能动的个体：调用方给的（交换中，S23）加上打工中的（11 文档 W15）。
 * 打工中的在这里并进去，调用方不用记得传。
 */
function busyOf(save: SaveV10, excluded: readonly string[]): string[] {
  return [...excluded, ...workingUids(save)];
}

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
 * 这一只现在能不能当合并目标并且材料够（09 R52 的「可合并」）：还能升阶、不在防守队（C3）、不在交换中、不在打工中（W15），
 * 能当材料的同种个体不少于 mergeCostOf。和履历表里「合并分支」按钮可用的条件一致。
 */
export function canMergeNow(save: SaveV10, uid: string, excluded: readonly string[] = []): boolean {
  const busy = busyOf(save, excluded);
  const target = save.collection.find((item) => item.uid === uid);
  if (target === undefined || save.defense.includes(uid) || busy.includes(uid)) {
    return false;
  }
  const cost = mergeCostOf(target);
  return cost !== null && mergeCandidates(save, uid, busy).length >= cost;
}

/**
 * 这一只能给哪一只当合并材料（09 R51，单只归档时提醒）：同种的其他个体里，还能升阶、不在防守队、不在交换中、不在打工中，
 * 而且这一只在它的材料候选里的；挑阶段最高、同阶段等级最高的那只。没有返回 null。
 */
export function mergeTargetFor(
  save: SaveV10,
  uid: string,
  excluded: readonly string[] = [],
): Individual | null {
  const self = save.collection.find((item) => item.uid === uid);
  if (self === undefined) {
    return null;
  }
  const busy = busyOf(save, excluded);
  const targets = save.collection.filter(
    (item) =>
      item.creatureId === self.creatureId &&
      item.uid !== uid &&
      mergeCostOf(item) !== null &&
      !save.defense.includes(item.uid) &&
      !busy.includes(item.uid) &&
      mergeCandidates(save, item.uid, busy).some((cand) => cand.uid === uid),
  );
  const rank = (ind: Individual) => stageConfig.order.indexOf(ind.stage);
  return (
    targets.sort((a, b) => rank(b) - rank(a) || b.level - a.level || a.caughtAt - b.caughtAt)[0] ??
    null
  );
}

/**
 * 能当材料的个体（D35、D36）：同一个 creatureId、不是目标本身、不在队伍里、不在防守队里（C3）、不在 excluded 里（C4，交换中的个体）、
 * 不在打工中（W15）；按等级从低到高排。同等级保持收藏里的原顺序。目标不存在、或目标本身在 excluded 里或打工中
 * （交换中、打工中都不能当目标）时返回空数组。
 */
export function mergeCandidates(
  save: SaveV10,
  targetUid: string,
  excluded: readonly string[] = [],
): Individual[] {
  const busy = busyOf(save, excluded);
  const target = save.collection.find((item) => item.uid === targetUid);
  if (target === undefined || busy.includes(targetUid)) {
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
        !busy.includes(item.uid),
    )
    .sort((a, b) => a.level - b.level);
}

/**
 * 合并分支（D33、D36）：目标的 stage 升一阶，其他字段（等级、经验、个体差异、闪光、技能）不变；
 * 材料从收藏里删掉，它们的经验不转移。更新 bestStage，追加一条日志 `merged: {名} → v2.3-beta`。
 * materialUids 的数量必须正好等于 mergeCostOf，不能重复，且都在 mergeCandidates 里，否则抛错。
 */
export function mergeBranch(
  save: SaveV10,
  targetUid: string,
  materialUids: string[],
  now: number,
): SaveV10 {
  const target = save.collection.find((item) => item.uid === targetUid);
  if (target === undefined) {
    throw new Error(`找不到要升阶的个体 ${targetUid}`);
  }
  const working = workingUids(save);
  if (working.includes(targetUid)) {
    throw new Error('打工中的精灵不能合并');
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
  if (materialUids.some((uid) => working.includes(uid))) {
    throw new Error('打工中的精灵不能当材料');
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
  const merged: SaveV10 = {
    ...save,
    collection,
    log: [entry, ...save.log].slice(0, LOG_LIMIT),
  };
  return recordBestStage(merged, target.creatureId, next);
}

/** 一键合并里的一步：目标从 from 升到 to，用掉 materialUids。 */
export interface MergeStep {
  from: StageId;
  to: StageId;
  materialUids: string[];
}

/** 一键合并的计划：升哪一只、分几步升。steps 至少一步。 */
export interface MergePlan {
  targetUid: string;
  steps: MergeStep[];
}

/**
 * 一键合并（履历表）：把这种精灵里最好的那只一路升上去，材料够几阶升几阶。
 * 目标是能当目标的里面阶段最高、同阶段等级最高、同等级先抓到的那只（不在防守队、交换中、打工中，不是 LTS）。
 * 材料只从 mergeCandidates 里挑（不在队伍、防守队、交换中、打工中），闪光的不用，阶段比目标高的不用，
 * 先用阶段最低、同阶段等级最低的。这只一阶都升不了时返回 null（不换别的目标，免得差的吃掉好的）。
 * TODO(规则待定): 一键合并的目标挑法、闪光和阶段更高的不当材料、材料先用阶段低等级低的，都是 2026-12-01 负责人口头定的，文档里还没写。
 */
export function autoMergePlan(
  save: SaveV10,
  creatureId: string,
  excluded: readonly string[] = [],
): MergePlan | null {
  const busy = busyOf(save, excluded);
  const rank = (ind: Individual) => stageConfig.order.indexOf(ind.stage);
  const target = save.collection
    .filter(
      (item) =>
        item.creatureId === creatureId &&
        mergeCostOf(item) !== null &&
        !save.defense.includes(item.uid) &&
        !busy.includes(item.uid),
    )
    .sort((a, b) => rank(b) - rank(a) || b.level - a.level || a.caughtAt - b.caughtAt)[0];
  if (target === undefined) {
    return null;
  }
  const pool = mergeCandidates(save, target.uid, busy)
    .filter((item) => !item.shiny && rank(item) <= rank(target))
    .sort((a, b) => rank(a) - rank(b) || a.level - b.level || a.caughtAt - b.caughtAt);
  const steps: MergeStep[] = [];
  let stage: StageId = target.stage;
  let used = 0;
  for (;;) {
    const cost = mergeCostOf({ ...target, stage });
    const next = nextStage(stage);
    if (cost === null || next === null || pool.length - used < cost) {
      break;
    }
    steps.push({
      from: stage,
      to: next,
      materialUids: pool.slice(used, used + cost).map((item) => item.uid),
    });
    used += cost;
    stage = next;
  }
  return steps.length > 0 ? { targetUid: target.uid, steps } : null;
}

/** 按计划一步一步合并（每一步都走 mergeBranch 的检查，每一步一条日志）。不合法时抛错。 */
export function applyMergePlan(save: SaveV10, plan: MergePlan, now: number): SaveV10 {
  return plan.steps.reduce(
    (current, step) => mergeBranch(current, plan.targetUid, step.materialUids, now),
    save,
  );
}
