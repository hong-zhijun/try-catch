/** 个体差异的选项（01 文档 3.4）。 */
export type Indent = 'space' | 'tab';
export type Schedule = 'early' | 'night';

export const indentLabels: Record<Indent, string> = { space: '空格派', tab: 'Tab 派' };
export const scheduleLabels: Record<Schedule, string> = { early: '早起型', night: '夜猫型' };
export const editors = ['Vim', 'Emacs', 'VS Code', 'JetBrains', 'Sublime', 'Notepad'] as const;

/**
 * 个体差异的效果参数（B8，05 文档 D43–D45）。逻辑只读这里，不写死数字。
 * editorSkill 的键必须和 editors 一一对应（traits.test.ts 有检查）。
 */
export const traitConfig = {
  /** 缩进流派（D43）：对所有精灵生效的属性倾向，乘在四项属性上。 */
  indent: {
    space: { hp: 1.05, def: 1.05, atk: 1, spd: 1 },
    tab: { hp: 1, def: 1, atk: 1.05, spd: 1.05 },
  },
  /** 作息（D44）：战斗开始时间在窗口内，四项属性 × multiplier。 */
  schedule: {
    early: { window: { start: '06:00', end: '12:00' }, multiplier: 1.1 },
    night: { window: { start: '19:00', end: '06:00' }, multiplier: 1.1 },
  },
  /** 编辑器隐藏技能（D45）：到这个等级学会。 */
  editorSkillLevel: 20,
  editorSkill: {
    Vim: 'editor-vim',
    Emacs: 'editor-emacs',
    'VS Code': 'editor-vscode',
    JetBrains: 'editor-jetbrains',
    Sublime: 'editor-sublime',
    Notepad: 'editor-notepad',
  },
} as const;
