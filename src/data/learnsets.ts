import { creatures } from './creatures';
import { traitConfig } from './traits';
import type { FamilyId, LearnEntry } from './types';

/**
 * 族群模板（B1 第 4 节，照表生成）：每只精灵默认按自己族群的模板学技能。
 * 通用技能的位置固定；t1–t5 由各族群传入，是该族群在 skills.ts 里的前 5 个非专属技能（按表中顺序）。
 */
function template(t: readonly [string, string, string, string, string]): LearnEntry[] {
  const [t1, t2, t3, t4, t5] = t;
  return [
    { level: 1, skill: 'common-poke' },
    { level: 1, skill: t1 },
    { level: 5, skill: 'common-spare' },
    { level: 9, skill: t2 },
    { level: 14, skill: 'common-slack' },
    { level: 20, skill: t3 },
    { level: 26, skill: 'common-blame' },
    { level: 33, skill: t4 },
    { level: 45, skill: t5 },
  ];
}

export const familyTemplate: Record<FamilyId, LearnEntry[]> = {
  bug: template([
    'bug-typo',
    'bug-memory-leak',
    'bug-null-ref',
    'bug-stack-overflow',
    'bug-blue-screen',
  ]),
  stack: template([
    'stack-hello-world',
    'stack-refactor',
    'stack-type-check',
    'stack-dependency-hell',
    'stack-rewrite-in-rust',
  ]),
  office: template([
    'office-paper-cut',
    'office-sticky-note',
    'office-stamp',
    'office-share-screen',
    'office-reply-all',
  ]),
  life: template([
    'life-splash',
    'life-straw',
    'life-sugar-high',
    'life-energy-drink',
    'life-all-nighter',
  ]),
  mystic: template([
    'mystic-restart',
    'mystic-legacy-curse',
    'mystic-incense',
    'mystic-friday-deploy',
    'mystic-schrodinger',
  ]),
};

/** 额外条目：加在族群模板之后，同一等级的按表中顺序。 */
const extras: Record<string, LearnEntry[]> = {
  // 缩进巨蟒：能学的技能最多，额外学会其他 4 个族群各 1 个技能（D46）
  '012': [
    { level: 31, skill: 'office-stamp' },
    { level: 34, skill: 'bug-null-ref' },
    { level: 37, skill: 'mystic-legacy-curse' },
    { level: 40, skill: 'life-sugar-high' },
  ],
  // 冗长豆一系专属技能
  // 打印魔王：卡纸（B6a）；便利贴雀：粘住（B6a）
  '022': [{ level: 32, skill: 'office-paper-jam' }],
  '025': [{ level: 5, skill: 'office-sticky-trap' }],
  // 冗长会议魔：再对齐一下（B6b，拖会）
  '024': [{ level: 38, skill: 'office-realign' }],
  '015': [{ level: 12, skill: 'stack-abstract-factory' }],
  // 企业级豆树：召唤小豆子（B6b，分身）
  '016': [
    { level: 12, skill: 'stack-abstract-factory' },
    { level: 34, skill: 'stack-summon-bean' },
    { level: 36, skill: 'stack-enterprise-bus' },
  ],
};

/** 编辑器名 → 隐藏技能 id（B8，D45）。没有这个编辑器（不该出现）时返回 undefined。 */
function editorSkillOf(editor: string | undefined): string | undefined {
  if (editor === undefined) return undefined;
  const table: Record<string, string> = traitConfig.editorSkill;
  return Object.hasOwn(table, editor) ? table[editor] : undefined;
}

/**
 * 某只精灵的完整学习表：模板 + 额外条目，按等级升序（等级相同保持原顺序）。
 * editor 是个体的编辑器（B8）：有对应的隐藏技能时，按 traitConfig.editorSkillLevel 插进学习顺序。
 * 不传 editor 时没有编辑器技能（旧数据迁移用）。只读配置，族群从 creatures 里按编号查。
 */
export function learnsetOf(creatureId: string, editor?: string): LearnEntry[] {
  const c = creatures.find((x) => x.id === creatureId);
  if (!c) throw new Error(`找不到精灵 ${creatureId}`);
  const editorSkill = editorSkillOf(editor);
  const editorEntries: LearnEntry[] =
    editorSkill === undefined ? [] : [{ level: traitConfig.editorSkillLevel, skill: editorSkill }];
  // Array.prototype.sort 是稳定排序，同一等级保持「模板在前、额外条目在后、编辑器技能最后」的顺序
  return [...familyTemplate[c.family], ...(extras[creatureId] ?? []), ...editorEntries].sort(
    (a, b) => a.level - b.level,
  );
}
