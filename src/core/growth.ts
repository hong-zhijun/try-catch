/**
 * 成长（B4）：经验、升级、学新技能、进化。纯函数，不碰界面和存储，时间由调用方传入。
 * 规则见 docs/05-v0.2-decisions.md 第 2、3 节（D17、D22–D24）。
 */
import { battleConfig } from '../data/battle-config';
import { creatures } from '../data/creatures';
import { learnsetOf } from '../data/learnsets';
import type { Passive } from '../data/types';
import {
  appendEvent,
  LOG_LIMIT,
  markCaught,
  recordBestStage,
  type Individual,
  type SaveV10,
} from './save';
import { findCreature } from './spawn';
import { levelCapOf } from './stage';
import { addExp } from './stats';
import { isWindowActive } from './time';

/** 一只个体在一次结算里的变化，界面用它写日志、弹进化窗口。 */
export interface GrowthReport {
  uid: string;
  expGained: number;
  /** 这次升过的所有等级，例如 [12, 13]；没升级为空数组。 */
  levelsGained: number[];
  /** 这次新学会的技能 id，按学会顺序。 */
  newSkills: string[];
  /** 进化前的编号，没进化为 null。 */
  evolvedFrom: string | null;
  /** 进化后的编号，没进化为 null。 */
  evolvedTo: string | null;
}

/**
 * 学会新技能（D17）：levels 里每个等级对应的学习表条目，没学过的追加到 learned。
 * 编辑器技能（B8，D45）也在学习表里（按个体的编辑器、在 Lv.20 插入），所以升到或越过 20 级时照常学会。
 * 新学会了技能时，loadout 换成 learned 的最后 loadoutSize 个。返回新个体和新学会的技能 id。
 * 没有新技能时原样返回入参。
 */
export function learnForLevels(
  ind: Individual,
  levels: number[],
): { individual: Individual; newSkills: string[] } {
  const learnset = learnsetOf(ind.creatureId, ind.traits.editor);
  const learned = [...ind.learned];
  const newSkills: string[] = [];
  for (const level of [...levels].sort((a, b) => a - b)) {
    for (const entry of learnset) {
      if (entry.level !== level || learned.includes(entry.skill)) {
        continue;
      }
      learned.push(entry.skill);
      newSkills.push(entry.skill);
    }
  }
  if (newSkills.length === 0) {
    return { individual: ind, newSkills };
  }
  return {
    individual: { ...ind, learned, loadout: learned.slice(-battleConfig.loadoutSize) },
    newSkills,
  };
}

/**
 * 这只个体现在能进化成谁：找 evolution.from 等于它的编号、且有 evolution.level 的精灵。
 * 等级够、并且（没有 winWindow，或 wonAt 不为 null 且 wonAt 落在 winWindow 里）、并且（没有 review，或 ind.reviewed 为 true）时返回目标编号，否则 null。
 * review 是 Code Review 条件（C4，S27）：被交换过至少一次才满足。
 * 溢出姆这种没有 level 的进化不在这里处理（只看有等级的进化）。
 */
export function evolutionTarget(ind: Individual, wonAt: number | null): string | null {
  for (const creature of creatures) {
    const evolution = creature.evolution;
    if (
      evolution === undefined ||
      evolution.from !== ind.creatureId ||
      evolution.level === undefined ||
      ind.level < evolution.level ||
      (evolution.review === true && !ind.reviewed)
    ) {
      continue;
    }
    const timeWindow = evolution.winWindow;
    if (timeWindow === undefined) {
      return creature.id;
    }
    if (wonAt !== null && isWindowActive(timeWindow, wonAt)) {
      return creature.id;
    }
  }
  return null;
}

/** 进化（D22）：换 creatureId，其他字段（uid、等级、经验、学会的技能、出战技能、个体差异、闪光）全部保留。 */
export function evolve(ind: Individual, targetId: string): Individual {
  return { ...ind, creatureId: targetId };
}

/**
 * 战斗结算（D19、D22、D23）：对 rewards 里每只个体加经验、学技能、判断进化。
 * 经验受阶段上限约束（B5，D32）：等级到上限为止，已经在上限或以上的不获得经验，expGained 记实际攒进去的部分。
 * 每只个体每场最多进化一次。won 为 true（结果是 win 或 caught）时把 now 当作 wonAt；否则传 null。
 * 进化后图鉴记为已捕获、追加 evolved 事件和日志。rewards 为空时原样返回 save。
 */
export function applyBattleGrowth(
  save: SaveV10,
  rewards: { uid: string; exp: number }[],
  won: boolean,
  now: number,
): { save: SaveV10; reports: GrowthReport[] } {
  if (rewards.length === 0) {
    return { save, reports: [] };
  }

  let current = save;
  const reports: GrowthReport[] = [];
  for (const reward of rewards) {
    const index = current.collection.findIndex((item) => item.uid === reward.uid);
    if (index < 0) {
      continue;
    }
    const before = current.collection[index];
    const leveled = addExp(
      before.level,
      before.exp,
      indentExpOf(before, reward.exp),
      levelCapOf(before),
    );
    // TODO(规则待定): 同一次结算里升级和进化一起发生时，学技能按进化前的学习表算，进化后的形态不补学这一次的技能。
    const learned = learnForLevels(
      { ...before, level: leveled.level, exp: leveled.exp },
      leveled.levelsGained,
    );

    let ind = learned.individual;
    const evolvedFrom = ind.creatureId;
    // TODO(规则待定): 等级已经超过阶段上限的个体（野生抓来的高等级）照常按等级进化，进化不受上限约束；文档只写了经验受上限约束（D32）。
    const target = evolutionTarget(ind, won ? now : null);
    if (target !== null) {
      ind = evolve(ind, target);
    }

    current = {
      ...current,
      collection: current.collection.map((item, i) => (i === index ? ind : item)),
    };
    if (target !== null) {
      current = appendEvolution(current, ind, evolvedFrom, target, now);
    }

    reports.push({
      uid: ind.uid,
      expGained: absorbedExp(before, leveled),
      levelsGained: leveled.levelsGained,
      newSkills: learned.newSkills,
      evolvedFrom: target === null ? null : evolvedFrom,
      evolvedTo: target,
    });
  }

  return { save: current, reports };
}

/**
 * 缩进流派的经验倍率（B8，D43）：有 indent-exp 被动的个体（缩进蛇、缩进巨蟒），经验 × 对应倍率，向下取整；
 * 其他精灵原样返回。倍率按个体的缩进流派取（空格派 space、Tab 派 tab）。
 */
function indentExpOf(ind: Individual, exp: number): number {
  const passive = (findCreature(ind.creatureId).passives ?? []).find(
    (p): p is Extract<Passive, { kind: 'indent-exp' }> => p.kind === 'indent-exp',
  );
  if (passive === undefined) {
    return exp;
  }
  const rate = ind.traits.indent === 'space' ? passive.space : passive.tab;
  return Math.floor(exp * rate + 1e-9);
}

/**
 * 这次实际攒进去的经验：等级 L、经验 e 的总进度是 L³ − 1 + e（每升一级正好是 (L+1)³ − L³），两次之差。
 * 升到上限时超出的部分被清掉，不算；已经在上限或以上时为 0。
 * TODO(规则待定): 超出上限被清掉的经验，expGained 是记实际攒进去的部分（现在）还是记满额；文档没写。
 */
function absorbedExp(
  before: { level: number; exp: number },
  after: { level: number; exp: number },
): number {
  const progress = (x: { level: number; exp: number }): number => x.level ** 3 - 1 + x.exp;
  return progress(after) - progress(before);
}

/**
 * 进化的图鉴、事件流水和日志（D22）。进化后的编号记入 bestStage（D38），阶段保留（D37）。
 * 导出给交付单用（C4，换到手的个体当场进化，写法和战斗进化一样）。
 */
export function appendEvolution(
  save: SaveV10,
  ind: Individual,
  fromId: string,
  toId: string,
  now: number,
): SaveV10 {
  const withDex = recordBestStage(markCaught(save, toId), toId, ind.stage);
  const withEvent = appendEvent(withDex, {
    at: now,
    type: 'evolved',
    creatureId: toId,
    uid: ind.uid,
    shiny: ind.shiny,
    location: ind.location,
  });
  const entry = {
    at: now,
    text: `evolved: ${findCreature(fromId).name} → ${findCreature(toId).name}`,
    tone: 'ok' as const,
  };
  return { ...withEvent, log: [entry, ...withEvent.log].slice(0, LOG_LIMIT) };
}
