import type { BattleEvent, BattleResult } from '../../../core/battle';
import { versionOf } from '../../../core/individual';
import type { GrowthReport } from '../../../core/growth';
import { findSkill } from '../../../core/stats';
import type { StageId } from '../../../data/types';

/** 双方当前在场精灵的显示名。 */
export interface BattleNames {
  player: string;
  wild: string;
}

type MoveEvent = Extract<BattleEvent, { type: 'move' }>;

/**
 * 把一个战斗事件写成一行日志（不含开头的 `> `）。names 是事件发生时双方在场精灵的显示名。
 * 抓到的那一下写 `caught:`（B8 起由 capture 事件写：竞态双子的替补接着上场时，战斗还没结束，所以不能等 end）；
 * end 事件的 caught 不再重复写。没有日志行的事件返回 null。
 */
export function formatBattleEvent(event: BattleEvent, names: BattleNames): string | null {
  switch (event.type) {
    case 'switch':
      return `换上了 ${names.player}`;
    case 'capture':
      return event.hit
        ? `caught: ${names.wild}`
        : `捕捉失败，还剩 ${event.attemptsLeft} 次机会`;
    case 'move':
      return formatMove(event, event.side === 'player' ? names.player : names.wild);
    case 'faint':
      return `${event.side === 'player' ? names.player : names.wild} 倒下了`;
    case 'effect':
      // 状态、被动的文案由引擎拼好（B6a），这里原样写
      return event.text;
    case 'wild-switch':
      // 竞态双子（B8）：另一只站到了野生的位置上
      return `另一只 ${names.wild} 冲了上来`;
    case 'end':
      return endLine(event.result, names.wild);
  }
}

function formatMove(event: MoveEvent, attacker: string): string {
  const head = `${attacker} 使用了「${findSkill(event.skill).name}」`;
  if (!event.hit) {
    return `${head}，没打中`;
  }
  // TODO(规则待定): 命中但既没伤害也没回复（手下留情把对方压到 1 点）时，文案「造成 0 点伤害」是临时写的。

  const parts: string[] = [];
  // 只回复的技能（如摸鱼）不写伤害；威力为 0 又没有回复的（召唤小豆子、再对齐一下）也不写；
  // 其他情况（包括手下留情把对方打到 1 点）都写伤害
  const dealsDamage = findSkill(event.skill).power > 0;
  if (event.damage > 0 || (event.healed === 0 && dealsDamage)) {
    let damage = `造成 ${event.damage} 点伤害`;
    if (event.damage > 0) {
      if (event.effectiveness > 1) damage += ' 效果拔群！';
      if (event.effectiveness < 1) damage += ' 效果一般……';
      if (event.crit) damage += ' 暴击！';
    }
    parts.push(damage);
  }
  if (event.healed > 0) {
    parts.push(`回复了 ${event.healed} 点体力`);
  }
  return parts.length > 0 ? `${head}，${parts.join('，')}` : head;
}

function endLine(result: BattleResult, wild: string): string | null {
  switch (result) {
    case 'win':
      return `defeated: ${wild}`;
    case 'caught':
      // 抓到的那一行已经由 capture 事件写过
      return null;
    case 'escaped':
      return `escaped: ${wild}`;
    case 'lose':
      return `我方全部倒下，${wild} 离开了`;
    case 'timeout':
      return `拖得太久，${wild} 离开了`;
    case 'fled':
      return '你逃跑了';
  }
}

/**
 * 战斗结算后，遭遇弹窗日志里一只我方个体的成长行（不含开头的 `> `）（B4）：
 * 获得的经验，升级时追加升到的版本号（B5：带阶段后缀）；每学会一个技能一行。
 * name 是战斗开始时的名字（进化还没发生）。
 */
export function formatGrowth(report: GrowthReport, name: string, stage?: StageId): string[] {
  const top = report.levelsGained.at(-1);
  const exp = `${name} 获得 ${report.expGained} 经验${top === undefined ? '' : `，升到 ${versionOf(top, stage)}`}`;
  return [exp, ...report.newSkills.map((id) => `${name} 学会了「${findSkill(id).name}」`)];
}
