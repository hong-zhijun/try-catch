import { baseStats } from '../data/base-stats';
import { battleConfig } from '../data/battle-config';
import { creatures } from '../data/creatures';
import { learnsetOf } from '../data/learnsets';
import { skills } from '../data/skills';
import { stageConfig } from '../data/stage-config';
import { traitConfig } from '../data/traits';
import type { BaseStats, SkillDef, StageId } from '../data/types';
import type { Traits } from './individual';

function baseOf(creatureId: string): BaseStats {
  const b: BaseStats | undefined = baseStats[creatureId];
  if (!b) throw new Error(`找不到精灵 ${creatureId} 的基础值`);
  return b;
}

/**
 * 实际属性（D12）。等级 L、基础值 b：
 *  体力 = floor(b.hp × 2 × L / 100) + L + 10
 *  其他 = floor(b.x × 2 × L / 100) + 5
 * 发布阶段（B5，D34）：四项都乘 1 + statBonusPerStage × 阶段序号，再向下取整。stage 不传按 alpha。
 * 缩进流派（B8，D43）：阶段算完之后，再乘缩进流派的四项倍率，向下取整。traits 不传则不乘。
 * 作息（D44）不在这里算：它按战斗开始的时间判断，见 battle.ts 的 startBattle。
 */
export function calcStats(
  creatureId: string,
  level: number,
  stage: StageId = 'alpha',
  traits?: Traits,
): BaseStats {
  const b = baseOf(creatureId);
  const other = (base: number): number => Math.floor((base * 2 * level) / 100) + 5;
  const rate = 1 + stageConfig.statBonusPerStage * stageConfig.order.indexOf(stage);
  const stats: BaseStats = {
    hp: scaleStat(Math.floor((b.hp * 2 * level) / 100) + level + 10, rate),
    atk: scaleStat(other(b.atk), rate),
    def: scaleStat(other(b.def), rate),
    spd: scaleStat(other(b.spd), rate),
  };
  if (traits === undefined) {
    return stats;
  }
  const indent = traitConfig.indent[traits.indent];
  return {
    hp: scaleStat(stats.hp, indent.hp),
    atk: scaleStat(stats.atk, indent.atk),
    def: scaleStat(stats.def, indent.def),
    spd: scaleStat(stats.spd, indent.spd),
  };
}

/** 乘阶段倍率后向下取整。加一个极小的数，免得 113 × 1.2 这类浮点误差把整数压到下面去。 */
function scaleStat(value: number, rate: number): number {
  return Math.floor(value * rate + 1e-9);
}

/**
 * 从 level 升到 level + 1 需要的经验：(level + 1)³ − level³。
 * level ≥ cap 时返回 Infinity（满级，界面显示 MAX）。cap 默认是 battleConfig.maxLevel，B5 里传阶段上限。
 */
export function expToNext(level: number, cap: number = battleConfig.maxLevel): number {
  if (level >= cap) return Infinity;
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
 * cap 是等级上限（B5：阶段上限，默认 battleConfig.maxLevel）。升到上限为止，到上限时经验清零、不再增长。
 * 已经在上限或以上（野生抓来的高等级个体）：等级不变、经验不变，什么都不加（D32）。
 * 返回新等级、新经验和这次升过的所有等级（例如 [12, 13]）。
 */
export function addExp(
  level: number,
  exp: number,
  gained: number,
  cap: number = battleConfig.maxLevel,
): { level: number; exp: number; levelsGained: number[] } {
  const levelsGained: number[] = [];
  if (level >= cap) return { level, exp, levelsGained };
  let lv = level;
  let pool = exp + gained;
  while (lv < cap && pool >= expToNext(lv)) {
    pool -= expToNext(lv);
    lv += 1;
    levelsGained.push(lv);
  }
  if (lv >= cap) return { level: lv, exp: 0, levelsGained };
  return { level: lv, exp: pool, levelsGained };
}

/**
 * 到某个等级为止能学会的全部技能 id，按学习顺序，去重。
 * traits 带来编辑器（B8，D45）：Lv.20 时按学习顺序插进编辑器技能；不传则没有编辑器技能（旧数据迁移用）。
 */
export function skillsKnownAt(creatureId: string, level: number, traits?: Traits): string[] {
  const known: string[] = [];
  for (const entry of learnsetOf(creatureId, traits?.editor)) {
    if (entry.level > level || known.includes(entry.skill)) continue;
    known.push(entry.skill);
  }
  return known;
}

/** 默认出战技能：skillsKnownAt 的最后 loadoutSize 个（D17、D18）。 */
export function defaultLoadout(creatureId: string, level: number, traits?: Traits): string[] {
  return skillsKnownAt(creatureId, level, traits).slice(-battleConfig.loadoutSize);
}

/**
 * 新个体（抓到、开局赠送、迁移、换算）的技能字段：到这个等级为止学会的全部技能，出战带默认的 4 个（D17）。
 * 所有新建个体都用它，不要各写一份。traits 带编辑器技能（B8）。
 */
export function skillFieldsOf(
  creatureId: string,
  level: number,
  traits?: Traits,
): { learned: string[]; loadout: string[] } {
  return {
    learned: skillsKnownAt(creatureId, level, traits),
    loadout: defaultLoadout(creatureId, level, traits),
  };
}

/** 按 id 查技能，找不到抛错。 */
export function findSkill(id: string): SkillDef {
  const skill = skills.find((s) => s.id === id);
  if (!skill) throw new Error(`找不到技能 ${id}`);
  return skill;
}
