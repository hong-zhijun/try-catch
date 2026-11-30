import { creatures } from '../data/creatures';
import type { CreatureDef } from '../data/types';
import type { SaveV10 } from './save';

export type DexStatus = 'caught' | 'seen' | 'unseen';

/** 图鉴里一只精灵的状态：抓到 / 遇到未抓 / 未遇到。 */
export function dexStatus(save: SaveV10, creatureId: string): DexStatus {
  if (save.dex.caught.includes(creatureId)) {
    return 'caught';
  }
  if (save.dex.seen.includes(creatureId)) {
    return 'seen';
  }
  return 'unseen';
}

/** 是否拥有过闪光个体。 */
export function hasShiny(save: SaveV10, creatureId: string): boolean {
  return save.collection.some((ind) => ind.creatureId === creatureId && ind.shiny);
}

/** 图鉴的「LTS 收集」数（B5）：每种精灵达到过 LTS 的种数。 */
export function ltsCollected(save: SaveV10): number {
  return Object.values(save.dex.bestStage).filter((stage) => stage === 'lts').length;
}

/**
 * 进化链：从没有 evolution.from 的根开始，每条链按进化顺序排列；
 * 没有进化关系的精灵单独成链。按根的编号排序。
 */
export function evolutionChains(catalog: readonly CreatureDef[] = creatures): string[][] {
  const byId = new Map(catalog.map((c) => [c.id, c]));
  const children = new Map<string, string[]>();
  for (const creature of catalog) {
    const from = creature.evolution?.from;
    if (from === undefined) {
      continue;
    }
    const siblings = children.get(from);
    if (siblings === undefined) {
      children.set(from, [creature.id]);
    } else {
      siblings.push(creature.id);
    }
  }
  for (const list of children.values()) {
    list.sort();
  }

  const roots = catalog
    .filter((c) => c.evolution?.from === undefined)
    .map((c) => c.id)
    .sort();

  const chains: string[][] = [];
  const walk = (id: string, path: string[]): void => {
    const next = children.get(id);
    if (next === undefined || next.length === 0) {
      chains.push(path);
      return;
    }
    for (const child of next) {
      // 配置里出现环时停下来，避免死循环；配置测试会拦住这种情况。
      if (path.includes(child) || !byId.has(child)) {
        chains.push(path);
        continue;
      }
      walk(child, [...path, child]);
    }
  };

  for (const root of roots) {
    walk(root, [root]);
  }
  return chains;
}
