import { battleConfig } from '../data/battle-config';
import type { Individual, SaveV2 } from './save';

/**
 * 队伍最多几只（D25）。放在这里而不是 battle-config，是为了不动 src/data 里已经定好的数值；
 * 要做成配置时挪到 src/data/battle-config.ts。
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
 * 整队替换（D25）：uid 0 到 TEAM_SIZE 个、不重复、都在收藏里，顺序即上场顺序。
 * 不合法返回 null，调用方忽略这次操作。
 */
export function withTeam(save: SaveV2, uids: readonly string[]): SaveV2 | null {
  if (uids.length > TEAM_SIZE || new Set(uids).size !== uids.length) {
    return null;
  }
  if (!uids.every((uid) => save.collection.some((item) => item.uid === uid))) {
    return null;
  }
  return { ...save, team: [...uids] };
}

/**
 * 换技能（D17）：个体必须存在，skills 合法（见 isValidLoadout）。
 * 不合法返回 null，调用方忽略这次操作。
 */
export function withLoadout(save: SaveV2, uid: string, skills: readonly string[]): SaveV2 | null {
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
