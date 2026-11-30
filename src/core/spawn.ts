import { creatures } from '../data/creatures';
import { spawnConfig } from '../data/spawn-config';
import type { CreatureDef, LocationId, RarityId, SpecialId } from '../data/types';
import type { Rng } from './rng';
import { isHabitatActiveAt } from './time';

const RARITY_IDS = Object.keys(spawnConfig.rarityWeights) as RarityId[];

/** 按编号找精灵。找不到说明数据或存档有问题，直接报错。 */
export function findCreature(id: string, catalog: readonly CreatureDef[] = creatures): CreatureDef {
  const found = catalog.find((c) => c.id === id);
  if (!found) {
    throw new Error(`找不到精灵 ${id}`);
  }
  return found;
}

/** 按 special 找精灵。配置缺失时返回 undefined，由调用方决定怎么处理。 */
export function findCreatureBySpecial(
  special: SpecialId,
  catalog: readonly CreatureDef[] = creatures,
): CreatureDef | undefined {
  return catalog.find((creature) => creature.special === special);
}

/** 候选池：野外刷新（wild）且在该地点、该时刻出没的精灵。 */
export function candidatePool(
  location: LocationId,
  ms: number,
  catalog: readonly CreatureDef[] = creatures,
): CreatureDef[] {
  return catalog.filter((c) => c.wild && isHabitatActiveAt(c, location, ms));
}

/**
 * 一次刷新，返回精灵编号；候选池为空返回 null。严格按 01 文档 3.1 的五步：
 * 1. 取候选池，为空返回 null；
 * 2. 空指针单独判定（不计入候选池，任意地点都可能刷出）；
 * 3. 按稀有度权重抽稀有度，只在候选池里有的稀有度之间按原比例分配；
 * 4. 在该稀有度里按精灵权重抽一只。
 * catalog 默认是全部精灵，测试里可以换成小数据。
 */
export function rollSpawn(
  location: LocationId,
  ms: number,
  rng: Rng,
  catalog: readonly CreatureDef[] = creatures,
): string | null {
  const pool = candidatePool(location, ms, catalog);
  if (pool.length === 0) {
    return null;
  }

  const nullPointer = catalog.find((c) => c.special === 'null-pointer');
  if (nullPointer && rng.chance(spawnConfig.nullPointerChance)) {
    return nullPointer.id;
  }

  const present = RARITY_IDS.filter((r) => pool.some((c) => c.rarity === r));
  const rarity = pickWeighted(present, (r) => spawnConfig.rarityWeights[r], rng);

  const inRarity = pool.filter((c) => c.rarity === rarity);
  return pickWeighted(inRarity, (c) => c.weight, rng).id;
}

/**
 * 脏读狐（084，11 文档 2.2）的伪装：同地点出没的其他普通精灵（wild 为 true、没有 special）。这个地点没有就从所有
 * 普通精灵里选。只看出没地点，不看时段。没有可选的返回 undefined。
 */
export function rollDisguise(
  creature: CreatureDef,
  location: LocationId,
  rng: Rng,
  catalog: readonly CreatureDef[] = creatures,
): CreatureDef | undefined {
  const plain = catalog.filter((c) => c.wild && c.special === undefined && c.id !== creature.id);
  const here = plain.filter((c) => c.habitats.some((h) => h.location === location));
  const pool = here.length > 0 ? here : plain;
  return pool.length === 0 ? undefined : rng.pick(pool);
}

function pickWeighted<T>(items: readonly T[], weightOf: (item: T) => number, rng: Rng): T {
  const total = items.reduce((sum, item) => sum + weightOf(item), 0);
  let roll = rng.next() * total;
  for (const item of items) {
    roll -= weightOf(item);
    if (roll < 0) {
      return item;
    }
  }
  return items[items.length - 1];
}
