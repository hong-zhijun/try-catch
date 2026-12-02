/**
 * 值班室（v0.5，PvE 副本）的纯逻辑：一局的体力、处理方案、逐关战斗和计分。
 * 战斗复用异步 PvP 的引擎（双方 AI 代打）；随机数只从 rng 取，时间只用传入的 now。
 * 规则见 docs/v0.5-duty-prd.md。
 */
import { dutyConfig, dutyPointsFor, findDutyCard, type DutyAlertDef } from '../data/duty-config';
import type { BlockBundle } from '../data/supply-config';
import type { Traits } from './individual';
import { runPvp, type PvpEntrant, type PvpRecord } from './pvp';
import type { Rng } from './rng';
import { addBundle, APPLIED_DELIVERY_LIMIT, LOG_LIMIT, type LogEntry, type SaveV10 } from './save';
import { calcStats, defaultLoadout } from './stats';
import { membersOf } from './team';

/** 一局的状态：open 在打，cleared 全通，wiped 全灭/超时，left 提前下班。 */
export type DutyStatus = 'open' | 'cleared' | 'wiped' | 'left';

/** 下一场的属性加成（倍率），只作用于一场。 */
export interface DutyBuff {
  atk?: number;
  def?: number;
  spd?: number;
}

/**
 * 一局的存档无关状态（服务器存进数据库，客户端只读）。
 * hp 是每个个体当前的体力；fallen 按倒下的先后排；offer 是当前三选一；choices 是这一局选过的卡。
 */
export interface DutyState {
  alertIndex: number;
  hp: Record<string, number>;
  fallen: string[];
  buff: DutyBuff | null;
  pendingChoice: boolean;
  offer: string[];
  choices: string[];
  status: DutyStatus;
  cleared: number;
  rounds: number;
}

/** 个体的体力上限（等级、阶段、个体差异都算进去）。 */
export function dutyMaxHpOf(save: SaveV10, uid: string): number | null {
  const item = save.collection.find((ind) => ind.uid === uid);
  return item === undefined ? null : calcStats(item.creatureId, item.level, item.stage, item.traits).hp;
}

/** 开局：名单里每只记满体力。lineup 必须已经校验过（3–6 只、都属于自己）。 */
export function initialDutyState(save: SaveV10, lineup: readonly string[]): DutyState {
  const hp: Record<string, number> = {};
  for (const uid of lineup) {
    const max = dutyMaxHpOf(save, uid);
    if (max === null) {
      throw new Error(`值班名单里的个体不存在：${uid}`);
    }
    hp[uid] = max;
  }
  return {
    alertIndex: 0,
    hp,
    fallen: [],
    buff: null,
    pendingChoice: false,
    offer: [],
    choices: [],
    status: 'open',
    cleared: 0,
    rounds: 0,
  };
}

/** 这一场能上的个体：按名单顺序，跳过倒下的，最多 battleTeam 只。 */
export function activeUidsOf(state: DutyState, lineup: readonly string[]): string[] {
  return lineup
    .filter((uid) => !state.fallen.includes(uid) && (state.hp[uid] ?? 0) > 0)
    .slice(0, dutyConfig.battleTeam);
}

/** 敌方一只的出战参数。 */
function enemiesOf(alert: DutyAlertDef): PvpEntrant[] {
  return alert.enemies.map((spec, index) => ({
    member: {
      uid: `duty-${alert.id}-${index}`,
      creatureId: spec.creatureId,
      level: spec.level,
      stage: spec.stage,
      traits: dutyConfig.traits as Traits,
      skills: defaultLoadout(spec.creatureId, spec.level, dutyConfig.traits as Traits),
    },
    shiny: false,
  }));
}

/** 这一场打完的结果：回放（v1 不播，留着以后用）、新的状态、赢没赢。 */
export interface DutyFight {
  record: PvpRecord;
  state: DutyState;
  won: boolean;
}

/**
 * 打当前告警：用名单里前 3 只还活着的，对告警的 3 只，双方 AI 代打。
 * 赢了进入下一关并抽三选一；输了（或 30 回合打平）整局结束。
 * 体力按打完的剩余保存；buff 用完就清掉。
 */
export function runDutyAlert(
  save: SaveV10,
  lineup: readonly string[],
  state: DutyState,
  alert: DutyAlertDef,
  now: number,
  rng: Rng,
): DutyFight {
  if (state.status !== 'open' || state.pendingChoice) {
    throw new Error('现在不能打，先选处理方案或开新的一局');
  }
  const active = activeUidsOf(state, lineup);
  if (active.length === 0) {
    throw new Error('没有能上场的精灵');
  }
  const team: PvpEntrant[] = membersOf(save, active).map((member) => ({ member, shiny: false }));
  const enemies = enemiesOf(alert);

  const { record, final } = runPvp(team, enemies, now, rng, (battle) => {
    const buff = state.buff ?? {};
    return {
      ...battle,
      player: battle.player.map((fighter) => {
        const uid = fighter.uid ?? '';
        const hp = Math.max(1, Math.min(state.hp[uid] ?? fighter.stats.hp, fighter.stats.hp));
        return {
          ...fighter,
          hp,
          stats: {
            ...fighter.stats,
            atk: Math.round(fighter.stats.atk * (buff.atk ?? 1)),
            def: Math.round(fighter.stats.def * (buff.def ?? 1)),
            spd: Math.round(fighter.stats.spd * (buff.spd ?? 1)),
          },
        };
      }),
    };
  });

  const hp = { ...state.hp };
  for (const fighter of final.player) {
    if (fighter.uid !== null) {
      hp[fighter.uid] = Math.max(0, Math.floor(fighter.hp));
    }
  }
  const fainted = final.player
    .filter((fighter) => fighter.hp <= 0 && fighter.uid !== null)
    .map((fighter) => fighter.uid as string);
  const fallen = [...state.fallen, ...fainted.filter((uid) => !state.fallen.includes(uid))];

  const won = record.result === 'attacker';
  const next: DutyState = {
    ...state,
    hp,
    fallen,
    buff: null,
    rounds: state.rounds + record.turns,
  };
  if (!won) {
    return { record, state: { ...next, status: 'wiped' }, won: false };
  }
  const alertIndex = state.alertIndex + 1;
  const cleared = state.cleared + 1;
  const done = alertIndex >= dutyConfig.alerts.length;
  return {
    record,
    state: {
      ...next,
      alertIndex,
      cleared,
      status: done ? 'cleared' : 'open',
      pendingChoice: !done,
      offer: done ? [] : drawDutyCards(save, lineup, { ...next, fallen }, rng),
    },
    won: true,
  };
}

/** 这一局还有没有体力没满的存活个体（决定要不要抽「热修复」）。 */
function anyHurt(save: SaveV10, lineup: readonly string[], state: DutyState): boolean {
  return lineup.some((uid) => {
    if (state.fallen.includes(uid)) return false;
    const max = dutyMaxHpOf(save, uid);
    return max !== null && (state.hp[uid] ?? 0) < max;
  });
}

/**
 * 抽三张处理方案：排除已经用过两次的、没有目标可用的（没有倒下的人不抽回滚，全员满血不抽热修复）。
 * 可用卡不足三张时，退回「只用过两次」的过滤，保证一定能抽满。
 */
export function drawDutyCards(
  save: SaveV10,
  lineup: readonly string[],
  state: DutyState,
  rng: Rng,
): string[] {
  const used = new Map<string, number>();
  for (const id of state.choices) {
    used.set(id, (used.get(id) ?? 0) + 1);
  }
  const notExhausted = dutyConfig.cards.filter(
    (card) => (used.get(card.id) ?? 0) < dutyConfig.maxCardCopies,
  );
  const usable = notExhausted.filter((card) => {
    if (card.effect.kind === 'revive') return state.fallen.length > 0;
    if (card.effect.kind === 'heal') return anyHurt(save, lineup, state);
    return true;
  });
  const pool = [
    ...(usable.length >= dutyConfig.offerCount
      ? usable
      : notExhausted.length >= dutyConfig.offerCount
        ? notExhausted
        : dutyConfig.cards),
  ];
  const picked: string[] = [];
  while (picked.length < dutyConfig.offerCount && pool.length > 0) {
    const index = rng.int(0, pool.length - 1);
    picked.push(pool[index].id);
    pool.splice(index, 1);
  }
  return picked;
}

/** 选处理方案：必须是这次抽出来的三张之一。 */
export function applyDutyCard(
  save: SaveV10,
  lineup: readonly string[],
  state: DutyState,
  cardId: string,
): DutyState {
  if (state.status !== 'open' || !state.pendingChoice) {
    throw new Error('现在没有要选的处理方案');
  }
  if (!state.offer.includes(cardId)) {
    throw new Error('这张卡不在这次的三选一里');
  }
  const card = findDutyCard(cardId);
  if (card === undefined) {
    throw new Error(`找不到处理方案：${cardId}`);
  }
  const next: DutyState = {
    ...state,
    pendingChoice: false,
    offer: [],
    choices: [...state.choices, cardId],
  };
  if (card.effect.kind === 'heal') {
    const hp = { ...next.hp };
    for (const uid of lineup) {
      if (next.fallen.includes(uid)) continue;
      const max = dutyMaxHpOf(save, uid);
      if (max === null) continue;
      hp[uid] = Math.min(max, Math.floor((hp[uid] ?? 0) + max * card.effect.ratio));
    }
    return { ...next, hp };
  }
  if (card.effect.kind === 'revive') {
    const revive = lineup.find((uid) => next.fallen.includes(uid));
    if (revive === undefined) {
      return next;
    }
    const max = dutyMaxHpOf(save, revive) ?? 1;
    return {
      ...next,
      hp: { ...next.hp, [revive]: Math.max(1, Math.floor(max * card.effect.ratio)) },
      fallen: next.fallen.filter((uid) => uid !== revive),
    };
  }
  return { ...next, buff: { [card.effect.stat]: card.effect.mult } };
}

/** 计分：通过关数、剩余体力百分比（按名单算）、总回合数。 */
export function dutyScore(
  save: SaveV10,
  lineup: readonly string[],
  state: DutyState,
): { cleared: number; hpPercent: number; rounds: number } {
  let totalMax = 0;
  let totalHp = 0;
  for (const uid of lineup) {
    const max = dutyMaxHpOf(save, uid);
    if (max === null) continue;
    totalMax += max;
    totalHp += Math.max(0, Math.min(max, state.hp[uid] ?? 0));
  }
  return {
    cleared: state.cleared,
    hpPercent: totalMax === 0 ? 0 : Math.floor((totalHp / totalMax) * 100),
    rounds: state.rounds,
  };
}

/** 结算奖励：每关的复用点累加，加上这次新拿到的首通捕获块。 */
export function dutyReward(
  cleared: number,
  firstClearTiers: readonly number[],
): { blocks: BlockBundle; points: number } {
  const blocks: BlockBundle = {};
  for (const tier of firstClearTiers) {
    const alert = dutyConfig.alerts[tier];
    if (alert === undefined) continue;
    for (const [id, amount] of Object.entries(alert.firstClear) as [keyof BlockBundle, number][]) {
      blocks[id] = (blocks[id] ?? 0) + amount;
    }
  }
  return { blocks, points: dutyPointsFor(cleared) };
}

/** 值班室结算的交付单：一局结束时投一张。 */
export interface DutyDelivery {
  id: string;
  kind: 'duty';
  at: number;
  runId: number;
  cleared: number;
  /** 这次新拿到的首通关（下标），只用于文案。 */
  firstClear: number[];
  blocks: BlockBundle;
  points: number;
}

/** 应用值班的交付单：加捕获块和复用点，写一条日志 `duty: 值班到 P1，过了 4 关`。 */
export function applyDutyDelivery(save: SaveV10, delivery: DutyDelivery, now: number): SaveV10 {
  if (save.appliedDeliveries.includes(delivery.id)) {
    return save;
  }
  const code = dutyConfig.alerts[delivery.cleared - 1]?.code ?? 'P3';
  const entry: LogEntry = {
    at: now,
    text: `duty: 值班到 ${code}，过了 ${delivery.cleared} 关`,
    tone: 'ok',
  };
  return {
    ...save,
    supplies: {
      ...save.supplies,
      blocks: addBundle(save.supplies.blocks, delivery.blocks),
      points: save.supplies.points + delivery.points,
    },
    log: [entry, ...save.log].slice(0, LOG_LIMIT),
    appliedDeliveries: [...save.appliedDeliveries, delivery.id].slice(-APPLIED_DELIVERY_LIMIT),
  };
}
