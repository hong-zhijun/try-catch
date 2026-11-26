import type { FamilyId } from './types';

export interface FamilyDef {
  id: FamilyId;
  name: string;
}

/** 五个族群，顺序与 AGENTS.md 一致。族群色在 src/ui/theme.ts 里定义。 */
export const families: Record<FamilyId, FamilyDef> = {
  bug: { id: 'bug', name: 'Bug 系' },
  stack: { id: 'stack', name: '技术栈系' },
  office: { id: 'office', name: '办公物件系' },
  life: { id: 'life', name: '续命系' },
  mystic: { id: 'mystic', name: '玄学系' },
};
