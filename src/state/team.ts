import type { TeamMember } from '../core/battle';
import { defaultLoadout } from '../core/stats';
import type { SaveV1 } from '../core/save';

/** 队伍最多几只（D25）。B4 换成存档里的队伍后，这里的临时规则就不用了。 */
const TEMP_TEAM_SIZE = 3;

/**
 * 临时队伍（D26 的默认规则）：收藏里等级最高的 3 只，同等级按 caughtAt 早的在前；技能用 defaultLoadout。
 * B4 会换成存档里的队伍。不修改存档。
 */
export function currentTeam(save: SaveV1): TeamMember[] {
  return [...save.collection]
    .sort((a, b) => b.level - a.level || a.caughtAt - b.caughtAt)
    .slice(0, TEMP_TEAM_SIZE)
    .map((item) => ({
      uid: item.uid,
      creatureId: item.creatureId,
      level: item.level,
      skills: defaultLoadout(item.creatureId, item.level),
    }));
}
