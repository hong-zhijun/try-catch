/**
 * 线上事故的攻略（纯函数）：按族群克制算出 Boss 怕什么、它的招打谁疼，再从自己的收藏里挑几只推荐上阵。
 * 克制关系只读 battleConfig，和对战引擎（effectivenessAgainst）一致。
 */
import { workingUids } from '../../../core/dispatch';
import type { Individual, SaveV10 } from '../../../core/save';
import { findCreature } from '../../../core/spawn';
import { findSkill } from '../../../core/stats';
import { battleConfig } from '../../../data/battle-config';
import type { FamilyId } from '../../../data/types';

const FAMILY_IDS = Object.keys(battleConfig.strongAgainst) as FamilyId[];

/** 克制 target 的族群：用这一系的技能打它 ×strong。 */
export function counterOf(target: FamilyId): FamilyId | null {
  return FAMILY_IDS.find((family) => battleConfig.strongAgainst[family] === target) ?? null;
}

/** 打 target 不疼的技能族群：target 克制的那一系，打它只有 ×weak。 */
export function resistedBy(target: FamilyId): FamilyId {
  return battleConfig.strongAgainst[target];
}

/** Boss 的招里带族群的那几系（通用技能不算），按出现顺序去重。 */
export function skillFamilies(skillIds: readonly string[]): FamilyId[] {
  const out: FamilyId[] = [];
  for (const id of skillIds) {
    const family = findSkill(id).family;
    if (family !== null && !out.includes(family)) out.push(family);
  }
  return out;
}

/** 挨 Boss 的招会 ×strong 的精灵族群（它的招克制的）。 */
export function threatenedBy(skillIds: readonly string[]): FamilyId[] {
  return skillFamilies(skillIds).map((family) => battleConfig.strongAgainst[family]);
}

/** 挨 Boss 的招只有 ×weak 的精灵族群（克制它的招的那一系）。 */
export function sturdyAgainst(skillIds: readonly string[]): FamilyId[] {
  const out: FamilyId[] = [];
  for (const family of skillFamilies(skillIds)) {
    const sturdy = counterOf(family);
    if (sturdy !== null && !out.includes(sturdy)) out.push(sturdy);
  }
  return out;
}

/** 出战确认里一只队员的标记：带着的克制技能名（没有为 null）、怕不怕 Boss 的招。 */
export interface MemberMark {
  counterSkill: string | null;
  threatened: boolean;
}

/** 给一只队员打标记：出战技能里第一个克制 Boss 的技能，以及它的族群是不是挨 Boss 的招 ×strong。 */
export function memberMark(
  individual: Pick<Individual, 'creatureId' | 'loadout'>,
  bossFamily: FamilyId,
  bossSkills: readonly string[],
): MemberMark {
  const counter = counterOf(bossFamily);
  const skill =
    counter === null
      ? undefined
      : individual.loadout.find((id) => findSkill(id).family === counter);
  return {
    counterSkill: skill === undefined ? null : findSkill(skill).name,
    threatened: threatenedBy(bossSkills).includes(findCreature(individual.creatureId).family),
  };
}

/** 一只推荐上阵的：个体、带着的克制技能名、是不是已经在出战队伍里。 */
export interface IncidentPick {
  individual: Individual;
  skill: string;
  inTeam: boolean;
}

/**
 * 推荐上阵：收藏里出战技能带着克制 Boss 那一系技能的（打工中的不算），
 * 不怕 Boss 招式的排前面，再按等级从高到低，取前 count 只。没有克制的那一系时返回空。
 */
export function recommendPicks(
  save: SaveV10,
  bossFamily: FamilyId,
  bossSkills: readonly string[],
  count: number,
): IncidentPick[] {
  const counter = counterOf(bossFamily);
  if (counter === null) return [];
  const working = new Set(workingUids(save));
  const threatened = threatenedBy(bossSkills);
  const picks: (IncidentPick & { safe: boolean })[] = [];
  for (const individual of save.collection) {
    if (working.has(individual.uid)) continue;
    const skill = individual.loadout.find((id) => findSkill(id).family === counter);
    if (skill === undefined) continue;
    picks.push({
      individual,
      skill: findSkill(skill).name,
      inTeam: save.team.includes(individual.uid),
      safe: !threatened.includes(findCreature(individual.creatureId).family),
    });
  }
  picks.sort((a, b) => Number(b.safe) - Number(a.safe) || b.individual.level - a.individual.level);
  return picks
    .slice(0, count)
    .map(({ individual, skill, inTeam }) => ({ individual, skill, inTeam }));
}
