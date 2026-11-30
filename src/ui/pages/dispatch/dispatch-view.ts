/**
 * 派遣界面的文案和小计算（11 文档第 10 节 W33–W36）：纯函数，时间由参数传入（游戏时钟），不碰 DOM。
 * 数字在 src/data/dispatch.ts，规则在 src/core/dispatch.ts；这里只把它们拼成界面上的字。
 */
import {
  chanceOf,
  reqMet,
  workingUids,
  type Job,
  type Requirement,
  type Ticket,
  type TraitReq,
  type WorkRecord,
} from '../../../core/dispatch';
import type { GrowthReport } from '../../../core/growth';
import type { Individual, SaveV10 } from '../../../core/save';
import { findCreature } from '../../../core/spawn';
import { formatCountdown } from '../../../core/time';
import {
  dispatchCombos,
  dispatchConfig,
  type ComboDef,
  type DispatchDifficulty,
} from '../../../data/dispatch';
import { supplyConfig } from '../../../data/supply-config';
import { indentLabels, scheduleLabels, type Indent } from '../../../data/traits';
import type { RarityId } from '../../../data/types';
import type { EvolutionNotice } from '../../../state/evolution-queue';

/** 今天的工单都接完了时写的字（W34）：明天几点刷新读配置里的 dayStartHour。 */
export const ALL_TAKEN_TEXT = `今天的工单都接了，明天 ${supplyConfig.dayStartHour}:00 刷新`;

const DIFFICULTY_NAMES: Record<DispatchDifficulty, string> = {
  easy: '简单',
  normal: '普通',
  hard: '难',
};

/**
 * 难度章的配色（W34）：章本身用 RarityStamp，颜色借稀有度的章色（简单蓝笔、普通黄、难印章红），不另写颜色。
 */
const DIFFICULTY_RARITY: Record<DispatchDifficulty, RarityId> = {
  easy: 'info',
  normal: 'warn',
  hard: 'error',
};

/** 难度的中文名：简单、普通、难。 */
export function difficultyName(difficulty: DispatchDifficulty): string {
  return DIFFICULTY_NAMES[difficulty];
}

/** 难度章用的稀有度章色（RarityStamp 的 rarity）。 */
export function difficultyRarity(difficulty: DispatchDifficulty): RarityId {
  return DIFFICULTY_RARITY[difficulty];
}

function percent(ratio: number): number {
  return Math.round(ratio * 100);
}

/** 时长：「2 小时」（W2）。 */
export function hoursText(difficulty: DispatchDifficulty): string {
  return `${dispatchConfig.hours[difficulty]} 小时`;
}

/** 工单的时长和人数：「2 小时 · 要 2 只」。 */
export function slotsLine(ticket: Ticket): string {
  return `${hoursText(ticket.difficulty)} · 要 ${ticket.slots} 只`;
}

/** 派出去时的提示（W38 的界面版）：「派出去了，2 小时后回来收工」。 */
export function startedTitle(difficulty: DispatchDifficulty): string {
  return `派出去了，${hoursText(difficulty)}后回来收工`;
}

/** 奖励一行（W19）：「+6 复用点 · 每只经验 50% · 15% 带东西回来」。 */
export function rewardLine(difficulty: DispatchDifficulty): string {
  const exp = percent(dispatchConfig.expRatio[difficulty]);
  const drop = percent(dispatchConfig.dropChance[difficulty]);
  return `+${dispatchConfig.points[difficulty]} 复用点 · 每只经验 ${exp}% · ${drop}% 带东西回来`;
}

/** 等级要求（W10 ②）：「全员 Lv.12 以上」。 */
export function levelText(level: number): string {
  return `全员 Lv.${level} 以上`;
}

/** 缩进的要求写法（W10 ④）：Tab 派前面留一个空格，照 11 文档的写法。 */
const INDENT_REQ_TEXT: Record<Indent, string> = {
  space: '要一只空格派',
  tab: '要一只 Tab 派',
};

/** 个体特点要求（W10 ④）：「要一只夜猫型」「要一只 Tab 派」「要一只用 Vim 的」。 */
export function traitText(trait: TraitReq): string {
  if ('schedule' in trait) {
    return `要一只${scheduleLabels[trait.schedule]}`;
  }
  if ('indent' in trait) {
    return INDENT_REQ_TEXT[trait.indent];
  }
  return `要一只用 ${trait.editor} 的`;
}

/** 个体的特点一行（候选名单）：「夜猫型 · Tab 派 · Vim」。 */
export function traitsLine(traits: Individual['traits']): string {
  return `${scheduleLabels[traits.schedule]} · ${indentLabels[traits.indent]} · ${traits.editor}`;
}

/**
 * 要求清单每一条满不满足（W10、W35）：没有人的时候全部不满足（reqMet 对空名单会把等级判成满足，这里不让它判）。
 */
export function requirementMarks(
  reqs: readonly Requirement[],
  members: readonly Individual[],
): boolean[] {
  return reqs.map((req) => members.length > 0 && reqMet(req, members));
}

/**
 * 派人弹窗里的成功率（W13、W35）：按现在选的人算，百分数取整；还没有人时返回 null（界面写「—」）。
 */
export function chanceNow(ticket: Ticket, members: readonly Individual[]): number | null {
  return members.length === 0 ? null : percent(chanceOf(ticket, members));
}

/** 成功率的写法：「85%」。 */
export function chanceText(chance: number): string {
  return `${percent(chance)}%`;
}

/** 手上的活满了（W3）：进行中的已经到上限，不能再接。 */
export function handsFull(save: SaveV10): boolean {
  return save.dispatch.jobs.length >= dispatchConfig.maxJobs;
}

/** 进行中的工单派出去的几只（按 uid 从收藏里找，找不到的跳过）。 */
export function crewOf(save: SaveV10, job: Job): Individual[] {
  const members: Individual[] = [];
  for (const uid of job.uids) {
    const found = save.collection.find((item) => item.uid === uid);
    if (found !== undefined) {
      members.push(found);
    }
  }
  return members;
}

/** 到点了能收工（W2）：游戏时钟走到 endsAt。 */
export function isReady(job: Job, now: number): boolean {
  return now >= job.endsAt;
}

/**
 * 派人弹窗的候选名单（W35）：不在出战队伍、防守队、交换中、打工中，也不在这张工单别的格子里（picked 是已经选上的）。
 */
export function dispatchCandidates(
  save: SaveV10,
  locked: readonly string[],
  picked: readonly string[],
): Individual[] {
  const out = new Set([...save.team, ...save.defense, ...locked, ...picked]);
  const working = new Set(workingUids(save));
  return save.collection.filter((item) => !out.has(item.uid) && !working.has(item.uid));
}

/** 工作台「派遣」区块的状态（W33）：有能收工的写可以收工；否则有进行中的写进度和最早一张的倒计时；否则是剩下的工单数。 */
export type DispatchBlockView =
  | { kind: 'ready'; ready: number }
  | { kind: 'working'; jobs: number; countdown: string }
  | { kind: 'board'; left: number }
  | { kind: 'done' };

export function dispatchBlockView(save: SaveV10, now: number): DispatchBlockView {
  const { jobs, board } = save.dispatch;
  const ready = jobs.filter((job) => isReady(job, now)).length;
  if (ready > 0) {
    return { kind: 'ready', ready };
  }
  if (jobs.length > 0) {
    const earliest = Math.min(...jobs.map((job) => job.endsAt));
    return { kind: 'working', jobs: jobs.length, countdown: formatCountdown(earliest - now) };
  }
  if (board.length > 0) {
    return { kind: 'board', left: board.length };
  }
  return { kind: 'done' };
}

/** 履历表上打工中的一行（W37）：「打工中 · 还有 2:13:05」，到点了写「打工中 · 可以收工」。 */
export function workingLabel(job: Job, now: number): string {
  return isReady(job, now)
    ? '打工中 · 可以收工'
    : `打工中 · 还有 ${formatCountdown(job.endsAt - now)}`;
}

/** 这只精灵正在打工的那张工单（没有就是 undefined）。 */
export function jobOfUid(save: SaveV10, uid: string): Job | undefined {
  return save.dispatch.jobs.find((job) => job.uids.includes(uid));
}

/**
 * 履历表的打工经历一行（W28 的收工、通宵、救火次数）：「打工 3 次 · 通宵 1 次 · 救火 2 次」，
 * 为 0 的不写；全为 0（或没有经历）返回 null，整行不显示。
 */
export function workLine(work: WorkRecord | undefined): string | null {
  if (work === undefined) {
    return null;
  }
  const parts: string[] = [];
  if (work.shifts > 0) {
    parts.push(`打工 ${work.shifts} 次`);
  }
  if (work.overnight > 0) {
    parts.push(`通宵 ${work.overnight} 次`);
  }
  if (work.incidents > 0) {
    parts.push(`救火 ${work.incidents} 次`);
  }
  return parts.length === 0 ? null : parts.join(' · ');
}

/** 一项成员的名字：每一项的几只用「 / 」连，项与项之间用「、」连（W26 的「成员名字」）。 */
export function membersText(combo: ComboDef): string {
  return combo.members
    .map((slot) => slot.map((id) => findCreature(id).name).join(' / '))
    .join('、');
}

/** 组合彩蛋的一格（W26）：发现过的写名字、成员和描述；没发现的写「？？？」和要几只。 */
export interface ComboView {
  id: string;
  found: boolean;
  title: string;
  /** 成员的名字（没发现的为 null）。 */
  members: string | null;
  /** 要几只（凑齐需要的项数）。 */
  need: number;
  /** 日志里的那一句（没发现的为 null）。 */
  text: string | null;
}

export function comboView(combo: ComboDef, found: boolean): ComboView {
  if (!found) {
    return {
      id: combo.id,
      found,
      title: '？？？',
      members: null,
      need: combo.members.length,
      text: null,
    };
  }
  return {
    id: combo.id,
    found,
    title: combo.name,
    members: membersText(combo),
    need: combo.members.length,
    text: combo.text,
  };
}

/** 「已发现 N / 总数」（W26）。只数配置里有的组合。 */
export function foundCount(found: readonly string[]): { found: number; total: number } {
  return {
    found: dispatchCombos.filter((combo) => found.includes(combo.id)).length,
    total: dispatchCombos.length,
  };
}

/** 收工的章（W36）：干成是蓝笔章「干成了」，没干成是印章红「没干成」。 */
export function settleStamp(success: boolean): { result: 'win' | 'lose'; label: string } {
  return success ? { result: 'win', label: '干成了' } : { result: 'lose', label: '没干成' };
}

/** 奖励那一行的名字（W20）：干成是复用点，没干成是辛苦费。 */
export function pointsName(success: boolean): string {
  return success ? '复用点' : '辛苦费';
}

/** 这只这次有没有得到经验或升级、学技能（只有这些才写进奖励清单）。 */
export function grewOf(report: GrowthReport): boolean {
  return report.expGained > 0 || report.levelsGained.length > 0 || report.newSkills.length > 0;
}

/**
 * 收工时进化了的个体（W19）：交给全局的进化队列依次弹（和交换换到手的进化同一套）。
 * 找不到个体的（不应该发生）跳过。
 */
export function evolutionNotices(
  growth: readonly GrowthReport[],
  collection: readonly Individual[],
): EvolutionNotice[] {
  const notices: EvolutionNotice[] = [];
  for (const item of growth) {
    if (item.evolvedFrom === null || item.evolvedTo === null) {
      continue;
    }
    const ind = collection.find((member) => member.uid === item.uid);
    if (ind !== undefined) {
      notices.push({
        from: item.evolvedFrom,
        to: item.evolvedTo,
        shiny: ind.shiny,
        stage: ind.stage,
      });
    }
  }
  return notices;
}

/** 新称号一行（W31）：「警告虫 升为 正式员工」。 */
export function titleLine(name: string, title: string): string {
  return `${name} 升为 ${title}`;
}
