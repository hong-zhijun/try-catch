import { battleConfig } from '../data/battle-config';
import type { TeamMember } from './battle';
import { workingUids } from './dispatch';
import type { Individual, SaveV10 } from './save';

/**
 * 队伍最多几只（D25）。放在这里而不是 battle-config，是为了不动 src/data 里已经定好的数值；
 * 要做成配置时挪到 src/data/battle-config.ts。防守队（C3）的上限也是它。
 */
export const TEAM_SIZE = 3;

/** 出战技能是否合法（D17）：1 到 loadoutSize 个、不重复、都在学会的技能里。 */
export function isValidLoadout(learned: readonly string[], loadout: readonly string[]): boolean {
  if (loadout.length < 1 || loadout.length > battleConfig.loadoutSize) {
    return false;
  }
  if (new Set(loadout).size !== loadout.length) {
    return false;
  }
  return loadout.every((id) => learned.includes(id));
}

/** 默认队伍（D26）：等级最高的 TEAM_SIZE 只，同等级按 caughtAt 早的在前。返回 uid。 */
export function defaultTeam(
  individuals: readonly Pick<Individual, 'uid' | 'level' | 'caughtAt'>[],
): string[] {
  return [...individuals]
    .sort((a, b) => b.level - a.level || a.caughtAt - b.caughtAt)
    .slice(0, TEAM_SIZE)
    .map((item) => item.uid);
}

/**
 * 一串 uid 能不能当队伍 / 防守队：0 到 TEAM_SIZE 个、不重复、都在收藏里，并且不在打工中（11 文档 W15）。
 */
function validUids(save: SaveV10, uids: readonly string[]): boolean {
  if (uids.length > TEAM_SIZE || new Set(uids).size !== uids.length) {
    return false;
  }
  const working = workingUids(save);
  return uids.every(
    (uid) => save.collection.some((item) => item.uid === uid) && !working.includes(uid),
  );
}

/**
 * 整队替换（D25）：uid 0 到 TEAM_SIZE 个、不重复、都在收藏里，顺序即上场顺序。
 * 不合法返回 null，调用方忽略这次操作。
 */
export function withTeam(save: SaveV10, uids: readonly string[]): SaveV10 | null {
  if (!validUids(save, uids)) {
    return null;
  }
  return { ...save, team: [...uids] };
}

/**
 * 整份防守队替换（C3，S17）：规则和 withTeam 一样（0 到 TEAM_SIZE 个、不重复、都在收藏里，有顺序）。
 * 不合法返回 null，调用方忽略这次操作。
 */
export function withDefense(save: SaveV10, uids: readonly string[]): SaveV10 | null {
  if (!validUids(save, uids)) {
    return null;
  }
  return { ...save, defense: [...uids] };
}

/**
 * 按 uid 顺序取出队员（C3，原来在 state/team.ts 的 teamMembers）：技能用每只个体自己的出战技能（loadout，D17），
 * 阶段决定属性倍率（B5），个体差异（B8）影响属性。收藏里找不到的 uid 跳过（parseSave 已经保证不会有）。不修改存档。
 * 出战队伍用 membersOf(save, save.team)，防守队用 membersOf(save, save.defense)。
 */
export function membersOf(save: SaveV10, uids: readonly string[]): TeamMember[] {
  return uids.flatMap((uid) => {
    const item = save.collection.find((ind) => ind.uid === uid);
    if (item === undefined) {
      return [];
    }
    return [
      {
        uid: item.uid,
        creatureId: item.creatureId,
        level: item.level,
        stage: item.stage,
        traits: item.traits,
        skills: [...item.loadout],
      },
    ];
  });
}

/**
 * 换技能（D17）：个体必须存在，skills 合法（见 isValidLoadout）。
 * 不合法返回 null，调用方忽略这次操作。
 */
export function withLoadout(save: SaveV10, uid: string, skills: readonly string[]): SaveV10 | null {
  const target = save.collection.find((item) => item.uid === uid);
  if (target === undefined || !isValidLoadout(target.learned, skills)) {
    return null;
  }
  return {
    ...save,
    collection: save.collection.map((item) =>
      item.uid === uid ? { ...item, loadout: [...skills] } : item,
    ),
  };
}
