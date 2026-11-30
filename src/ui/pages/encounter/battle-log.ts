import type { BattleEvent, BattleResult } from '../../../core/battle';
import { versionOf } from '../../../core/individual';
import type { GrowthReport } from '../../../core/growth';
import { findSkill } from '../../../core/stats';
import type { StageId } from '../../../data/types';

/** 双方当前在场精灵的显示名。 */
export interface BattleNames {
  player: string;
  wild: string;
  /** 这次捕捉用的捕获块代码写法（E3 3.3）：「挣脱了」的那一行用。 */
  block?: string;
  /** 这次没中要写的特殊说法（回滚鼹鼠、Vim 隐士，11 文档 2.2）：给了就替代普通的捕捉失败行。 */
  missLine?: string;
}

type MoveEvent = Extract<BattleEvent, { type: 'move' }>;

/**
 * 日志写给哪种战斗：遭遇野生精灵，同事对战的战报回放（C3），或道馆的馆主（G19）。结尾和替补上场的说法不同。
 */
export type LogKind = 'wild' | 'pvp' | 'gym';

/**
 * 把一个战斗事件写成一行日志（不含开头的 `> `）。names 是事件发生时双方在场精灵的显示名。
 * 抓到的那一下写 `caught:`（B8 起由 capture 事件写：竞态双子的替补接着上场时，战斗还没结束，所以不能等 end）；
 * end 事件的 caught 不再重复写。没有日志行的事件返回 null。
 */
export function formatBattleEvent(
  event: BattleEvent,
  names: BattleNames,
  kind: LogKind = 'wild',
): string | null {
  switch (event.type) {
    case 'switch':
      return `换上了 ${names.player}`;
    case 'capture':
      if (event.hit) {
        return `caught: ${names.wild}`;
      }
      if (names.missLine !== undefined) {
        return names.missLine;
      }
      if (event.brokeFree === true) {
        return `${names.wild} 挣脱了 ${names.block ?? '捕获块'}！`;
      }
      return `捕捉失败，还剩 ${event.attemptsLeft} 次机会`;
    case 'move':
      return formatMove(event, event.side === 'player' ? names.player : names.wild);
    case 'faint':
      return `${event.side === 'player' ? names.player : names.wild} 倒下了`;
    case 'effect':
      // 状态、被动的文案由引擎拼好（B6a），这里原样写
      return event.text;
    case 'wild-switch':
      // 竞态双子（B8）：另一只站到了野生的位置上；战报回放里是防守方的下一只顶上；道馆是馆主派下一只
      if (kind === 'pvp') return `防守方换上了 ${names.wild}`;
      if (kind === 'gym') return `馆主换上了 ${names.wild}`;
      return `另一只 ${names.wild} 冲了上来`;
    case 'end':
      if (kind === 'pvp') return pvpEndLine(event.result, names.wild);
      if (kind === 'gym') return gymEndLine(event.result, names.wild);
      return endLine(event.result, names.wild);
  }
}

/**
 * 道馆的结尾（G3、G19）：馆主的精灵全倒是赢；我方全倒、30 回合打不完、认输都算没过（G3 规则）。
 * TODO(规则待定): 道馆结尾的文案（「这场没过」「你认输了」）是临时写的，文档只定了结果，没定日志怎么说。
 */
function gymEndLine(result: BattleResult, wild: string): string | null {
  switch (result) {
    case 'win':
      return `defeated: ${wild}`;
    case 'caught':
      return null;
    case 'escaped':
      return `escaped: ${wild}`;
    case 'lose':
      return '我方全部倒下，这场没过';
    case 'timeout':
      return '回合用完了，这场没过';
    case 'fled':
      return '你认输了，这场没过';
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

/** 同事对战的结尾：只会是赢、输、超时（pvp.ts 的 resultOf），胜负另有印章，这里只写发生了什么。 */
function pvpEndLine(result: BattleResult, defender: string): string | null {
  switch (result) {
    case 'win':
      return `defeated: ${defender}`;
    case 'lose':
      return '挑战方全部倒下';
    case 'timeout':
      return '回合用完，平局';
    default:
      return null;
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

/**
 * 升级或学会技能时的一条提示（标题、正文）；只拿到经验时返回 null。
 * 战斗结束 1.2 秒就回楼层（D55），弹窗里的成长行来不及看，提示会跟到楼层上。
 */
export function growthNotice(
  report: GrowthReport,
  name: string,
  stage?: StageId,
): { title: string; text?: string } | null {
  const top = report.levelsGained.at(-1);
  if (top === undefined && report.newSkills.length === 0) {
    return null;
  }
  const skills = report.newSkills.map((id) => `「${findSkill(id).name}」`).join('');
  if (top === undefined) {
    return { title: `${name} 学会了${skills}` };
  }
  const title = `${name} 升到 ${versionOf(top, stage)}`;
  return skills === '' ? { title } : { title, text: `学会了${skills}` };
}
