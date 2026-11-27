import type { TeamMember } from '../core/battle';
import type { SaveV2 } from '../core/save';

/**
 * 队伍成员，按 save.team 的顺序（第一只先上场）；技能用每只个体自己的出战技能（loadout，D17）。
 * 收藏里找不到的 uid 跳过（parseSave 已经保证不会有）。不修改存档。
 */
export function teamMembers(save: SaveV2): TeamMember[] {
  return save.team.flatMap((uid) => {
    const item = save.collection.find((ind) => ind.uid === uid);
    if (item === undefined) {
      return [];
    }
    return [
      {
        uid: item.uid,
        creatureId: item.creatureId,
        level: item.level,
        skills: [...item.loadout],
      },
    ];
  });
}
