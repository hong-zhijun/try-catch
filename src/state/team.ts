import type { TeamMember } from '../core/battle';
import { membersOf } from '../core/team';
import type { SaveV10 } from '../core/save';

/**
 * 出战队伍的成员，按 save.team 的顺序（第一只先上场）。真正的逻辑在 core/team.ts 的 membersOf（服务端也要用，C3）。
 * 收藏里找不到的 uid 跳过（parseSave 已经保证不会有）。不修改存档。
 */
export function teamMembers(save: SaveV10): TeamMember[] {
  return membersOf(save, save.team);
}
