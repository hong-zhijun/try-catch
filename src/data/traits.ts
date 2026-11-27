/** 个体差异的选项（01 文档 3.4）。 */
export type Indent = 'space' | 'tab';
export type Schedule = 'early' | 'night';

export const indentLabels: Record<Indent, string> = { space: '空格派', tab: 'Tab 派' };
export const scheduleLabels: Record<Schedule, string> = { early: '早起型', night: '夜猫型' };
export const editors = ['Vim', 'Emacs', 'VS Code', 'JetBrains', 'Sublime', 'Notepad'] as const;
