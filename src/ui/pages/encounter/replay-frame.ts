import type { PvpRecord } from '../../../core/pvp';
import { findCreature } from '../../../core/spawn';
import { formatBattleEvent, type BattleNames } from './battle-log';
import { hpAfterEvent, type HpView } from './battle-view';

/**
 * 战报回放的画面（C3，4.5）：回放时没有 BattleState，体力条按 record 的满血和事件累加。
 * 这里是纯函数：开战画面、整场一下子算完（跳过用），和防守方的替补顺序。
 */
export interface ReplayFrame {
  /** 挑战方（player）每只的体力、在场的下标；防守方（wild）在场那只的体力。 */
  hp: HpView;
  /** 防守方在场的那只的下标（record.defender 的顺序，倒下后替补依次顶上）。 */
  defender: number;
  /** 日志行（不含开头的 `> `）。 */
  log: string[];
}

/** 开战时的画面：双方满血，两边第一只在场（战斗开始前的 open 事件还没播）。 */
export function replayStart(record: PvpRecord): ReplayFrame {
  return {
    hp: {
      player: record.attacker.map((view) => view.maxHp),
      wild: record.defender[0].maxHp,
      active: 0,
    },
    defender: 0,
    log: [],
  };
}

/** 写日志用的双方显示名：精灵名（战报回放里的日志不写用户名）。 */
export function namesOf(record: PvpRecord, frame: ReplayFrame): BattleNames {
  return {
    player: nameOfCreature(record, 'attacker', frame.hp.active),
    wild: nameOfCreature(record, 'defender', frame.defender),
  };
}

function nameOfCreature(record: PvpRecord, side: 'attacker' | 'defender', index: number): string {
  const view = record[side][index];
  return view === undefined ? '' : findCreature(view.creatureId).name;
}

/**
 * 整场一下子算完（跳过用）：和逐个事件播放得到的画面一样。替补上场时防守方换成下一只，体力是它的满血。
 */
export function replayFinal(record: PvpRecord): ReplayFrame {
  let frame = replayStart(record);
  for (const step of record.steps) {
    for (const event of step.events) {
      if (event.type === 'wild-switch') {
        const defender = frame.defender + 1;
        const next = record.defender[defender];
        frame = {
          ...frame,
          defender,
          hp: { ...hpAfterEvent(frame.hp, event), wild: next.maxHp },
        };
      } else {
        frame = { ...frame, hp: hpAfterEvent(frame.hp, event) };
      }
      const line = formatBattleEvent(event, namesOf(record, frame), 'pvp');
      if (line !== null) {
        frame = { ...frame, log: [...frame.log, line] };
      }
    }
  }
  return frame;
}
