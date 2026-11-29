/**
 * 竞态双子（B8，05 文档 D41、D42）的纯逻辑：另一只的个体，以及开战时的野生方。纯函数，随机数只通过 rng 取得。
 */
import type { LocationId } from '../data/types';
import type { Schedule } from '../data/traits';
import { encounterLevel } from './areas';
import { oppositeSchedule, rollTraits, type Traits } from './individual';
import type { WildSpec } from './battle';
import type { Rng } from './rng';
import { findCreature } from './spawn';
import type { Encounter } from './world';

/** 另一只的个体数据（等级和个体差异）。 */
export interface SecondTwin {
  level: number;
  traits: Traits;
}

/**
 * 另一只（D42）：个体差异重新生成，作息改成和先抓的那只相反；等级按所在地点重新生成（E3，同遭遇等级）。
 * firstSchedule 是先抓到的那只的作息。
 */
export function rollSecondTwin(
  creatureId: string,
  firstSchedule: Schedule,
  rng: Rng,
  location: LocationId,
): SecondTwin {
  const traits = { ...rollTraits(rng), schedule: oppositeSchedule(firstSchedule) };
  return { level: encounterLevel(findCreature(creatureId), location, rng), traits };
}

/**
 * 开战时的野生方（B8）：遭遇里当前显示的那只在前；两只都在（twins.left 为 2）时，另一只也在，
 * 进替补席。另一只在开战时生成：它只在前一只被抓到或倒下后才上场，生成的时机不影响结果。
 * name 是界面给的显示名（空指针没抓到时为 null，两只一样）。
 */
export function battleWildSpecs(
  encounter: Encounter,
  name: string | undefined,
  rng: Rng,
): WildSpec[] {
  const first: WildSpec = {
    creatureId: encounter.creatureId,
    level: encounter.level,
    traits: encounter.traits,
    name,
  };
  if (encounter.twins?.left !== 2) {
    return [first];
  }
  // TODO(规则待定): 另一只在开战时就生成（它只在前一只被抓到或倒下后才上场，生成时机不影响结果）；
  // 闪光沿用遭遇的（两只「一模一样」），文档没写。

  const second = rollSecondTwin(
    encounter.creatureId,
    encounter.traits.schedule,
    rng,
    encounter.location,
  );
  return [first, { creatureId: encounter.creatureId, level: second.level, traits: second.traits, name }];
}
