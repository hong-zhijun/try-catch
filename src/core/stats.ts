import { baseStats } from '../data/base-stats';
import { battleConfig } from '../data/battle-config';
import { creatures } from '../data/creatures';
import { learnsetOf } from '../data/learnsets';
import { skills } from '../data/skills';
import type { BaseStats, SkillDef } from '../data/types';

function baseOf(creatureId: string): BaseStats {
  const b: BaseStats | undefined = baseStats[creatureId];
  if (!b) throw new Error(`找不到精灵 ${creatureId} 的基础值`);
  return b;
}

/** 实际属性（D12）。等级 L、基础值 b：
 *  体力 = floor(b.hp × 2 × L / 100) + L + 10
 *  其他 = floor(b.x × 2 × L / 100) + 5 */
export function calcStats(creatureId: string, level: number): BaseStats {
  const b = baseOf(creatureId);
  const other = (base: number): number => Math.floor((base * 2 * level) / 100) + 5;
  return {
    hp: Math.floor((b.hp * 2 * level) / 100) + level + 10,
    atk: other(b.atk),
    def: other(b.def),
    spd: other(b.spd),
  };
}

/** 从 level 升到 level + 1 需要的经验：(level + 1)³ − level³。level ≥ maxLevel 时返回 Infinity。 */
export function expToNext(level: number): number {
  if (level >= battleConfig.maxLevel) return Infinity;
  return (level + 1) ** 3 - level ** 3;
}

/**
 * 打倒（或在战斗中抓到）一只野生精灵获得的经验：
 * floor(expYield[稀有度] × 野生等级 / expLevelDivisor)，至少 1。
 */
export function expGain(wildCreatureId: string, wildLevel: number): number {
  const c = creatures.find((x) => x.id === wildCreatureId);
  if (!c) throw new Error(`找不到精灵 ${wildCreatureId}`);
  const base = battleConfig.expYield[c.rarity];
  return Math.max(1, Math.floor((base * wildLevel) / battleConfig.expLevelDivisor));
}

/**
 * 加经验并处理连续升级。Individual.exp 的含义是「当前等级内已经攒了多少经验」（v0.1 存档里都是 0，兼容）。
 * 到 maxLevel 后经验清零、不再增长。返回新等级、新经验和这次升过的所有等级（例如 [12, 13]）。
 */
export function addExp(
  level: number,
  exp: number,
  gained: number,
): { level: number; exp: number; levelsGained: number[] } {
  const max = battleConfig.maxLevel;
  const levelsGained: number[] = [];
  let lv = level;
  let pool = exp + gained;
  while (lv < max && pool >= expToNext(lv)) {
    pool -= expToNext(lv);
    lv += 1;
    levelsGained.push(lv);
  }
  if (lv >= max) return { level: max, exp: 0, levelsGained };
  return { level: lv, exp: pool, levelsGained };
}

/** 到某个等级为止能学会的全部技能 id，按学习顺序，去重。 */
export function skillsKnownAt(creatureId: string, level: number): string[] {
  const known: string[] = [];
  for (const entry of learnsetOf(creatureId)) {
    if (entry.level > level || known.includes(entry.skill)) continue;
    known.push(entry.skill);
  }
  return known;
}

/** 默认出战技能：skillsKnownAt 的最后 loadoutSize 个（D17、D18）。 */
export function defaultLoadout(creatureId: string, level: number): string[] {
  return skillsKnownAt(creatureId, level).slice(-battleConfig.loadoutSize);
}

/**
 * 新个体（抓到、开局赠送、迁移、换算）的技能字段：到这个等级为止学会的全部技能，出战带默认的 4 个（D17）。
 * 所有新建个体都用它，不要各写一份。
 */
export function skillFieldsOf(
  creatureId: string,
  level: number,
): { learned: string[]; loadout: string[] } {
  return { learned: skillsKnownAt(creatureId, level), loadout: defaultLoadout(creatureId, level) };
}

/** 按 id 查技能，找不到抛错。 */
export function findSkill(id: string): SkillDef {
  const skill = skills.find((s) => s.id === id);
  if (!skill) throw new Error(`找不到技能 ${id}`);
  return skill;
}
