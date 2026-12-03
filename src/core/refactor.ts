/**
 * 重构工坊（v0.6）：词条重构（Prettier 格式化、倒时差、重装 IDE）与结对走查（Pair Programming）。
 * 纯逻辑：不碰界面与存储，时间由参数 now 传入，随机数只通过 rng 取得，数字在 src/data/refactor-config.ts。
 */
import { battleConfig } from '../data/battle-config';
import { refactorConfig, type EditorName } from '../data/refactor-config';
import {
  editors,
  indentLabels,
  scheduleLabels,
  traitConfig,
  type Indent,
  type Schedule,
} from '../data/traits';
import type { StageId } from '../data/types';
import { workingUids } from './dispatch';
import { applyBattleGrowth } from './growth';
import { oppositeSchedule } from './individual';
import type { Rng } from './rng';
import {
  LOG_LIMIT,
  type Individual,
  type LogEntry,
  type RefactorState,
  type SaveV10,
} from './save';
import { findCreature } from './spawn';
import { levelCapOf } from './stage';
import { findSkill } from './stats';
import { gameDay } from './supply';

export interface IndentRefactorReport {
  kind: 'indent';
  uid: string;
  cost: number;
  from: Indent;
  to: Indent;
}

export interface ScheduleRefactorReport {
  kind: 'schedule';
  uid: string;
  cost: number;
  from: Schedule;
  to: Schedule;
}

export interface EditorRefactorReport {
  kind: 'editor';
  mode: 'random' | 'target';
  uid: string;
  cost: number;
  from: string;
  to: EditorName;
  /** Lv.20 及以上首次换到该编辑器时新追加进 learned 的专属技能 id；未触发为 null。 */
  learnedSkill: string | null;
  /** 新学的专属技能因 loadout 未满 4 个而自动带上出战时为 true。 */
  autoEquipped: boolean;
}

export type RefactorReport =
  | IndentRefactorReport
  | ScheduleRefactorReport
  | EditorRefactorReport;

export interface PairExpPreview {
  baseExp: number;
  sameFamily: boolean;
  exp: number;
}

export interface PairReport {
  mentorUid: string;
  juniorUid: string;
  /** 公式计算的结对经验。 */
  exp: number;
  /** 新人实际吸收的经验（受阶段上限或缩进被动影响）。 */
  expGained: number;
  /** 是否触发同族群 ×1.5 加成。 */
  sameFamily: boolean;
  /** 本次升过的等级列表，未升级为空数组。 */
  levelsGained: number[];
  /** 本次新学会的技能 id 列表。 */
  newSkills: string[];
  /** 进化前的精灵编号，未进化为 null。 */
  evolvedFrom: string | null;
  /** 进化后的精灵编号，未进化为 null。 */
  evolvedTo: string | null;
  /** 结算后新人的闪光标记（供进化演出使用）。 */
  shiny: boolean;
  /** 结算后新人的阶段（供进化演出使用）。 */
  stage: StageId;
}

/** 判断字符串是否为配置里的合法编辑器名。 */
export function isEditorName(value: string): value is EditorName {
  return (editors as readonly string[]).includes(value);
}

/** 相反的缩进流派。 */
export function oppositeIndent(indent: Indent): Indent {
  return indent === 'space' ? 'tab' : 'space';
}

/**
 * 忙碌与存在性校验：不在收藏里、正在打工中（workingUids）或正在交换锁定中（locked）时返回中文原因，否则返回 null。
 */
export function busyReasonOf(
  save: SaveV10,
  uid: string,
  locked: readonly string[] = [],
): string | null {
  if (!save.collection.some((item) => item.uid === uid)) {
    return '收藏里没有这只';
  }
  if (workingUids(save).includes(uid)) {
    return '打工中';
  }
  if (locked.includes(uid)) {
    return '交换中';
  }
  return null;
}

/** Prettier 格式化能否执行：可重构返回 null，否则返回中文原因。 */
export function formatIndentBlockedReason(
  save: SaveV10,
  uid: string,
  locked: readonly string[] = [],
): string | null {
  const busy = busyReasonOf(save, uid, locked);
  if (busy !== null) {
    return busy;
  }
  const cost = refactorConfig.costs.formatIndent;
  if (save.supplies.points < cost) {
    return `复用点不足（需 ${cost} 点）`;
  }
  return null;
}

/** 倒时差能否执行：可重构返回 null，否则返回中文原因。 */
export function flipScheduleBlockedReason(
  save: SaveV10,
  uid: string,
  locked: readonly string[] = [],
): string | null {
  const busy = busyReasonOf(save, uid, locked);
  if (busy !== null) {
    return busy;
  }
  const cost = refactorConfig.costs.flipSchedule;
  if (save.supplies.points < cost) {
    return `复用点不足（需 ${cost} 点）`;
  }
  return null;
}

/** 重装 IDE 能否执行：target 为 null 表示随机换装，非 null 表示指定安装。可重构返回 null，否则返回中文原因。 */
export function reinstallEditorBlockedReason(
  save: SaveV10,
  uid: string,
  target: EditorName | null,
  locked: readonly string[] = [],
): string | null {
  const busy = busyReasonOf(save, uid, locked);
  if (busy !== null) {
    return busy;
  }
  const ind = save.collection.find((item) => item.uid === uid);
  if (ind === undefined) {
    return '收藏里没有这只';
  }
  if (target !== null) {
    if (!isEditorName(target)) {
      return '未知的编辑器';
    }
    if (ind.traits.editor === target) {
      return '已安装该编辑器';
    }
  }
  const cost =
    target === null ? refactorConfig.costs.reinstallRandom : refactorConfig.costs.reinstallTarget;
  if (save.supplies.points < cost) {
    return `复用点不足（需 ${cost} 点）`;
  }
  return null;
}

/**
 * Prettier 格式化：消耗 15 复用点，切换个体的缩进流派（tab ↔ space），写一条日志。
 * 不满足条件时抛错。
 */
export function formatIndent(
  save: SaveV10,
  uid: string,
  now: number,
  locked: readonly string[] = [],
): { save: SaveV10; report: IndentRefactorReport } {
  const reason = formatIndentBlockedReason(save, uid, locked);
  if (reason !== null) {
    throw new Error(reason);
  }
  const ind = findOwned(save, uid);
  const from = ind.traits.indent;
  const to = oppositeIndent(from);
  const cost = refactorConfig.costs.formatIndent;
  const updated: Individual = {
    ...ind,
    traits: { ...ind.traits, indent: to },
  };
  const next = withLog(
    replaceIndividual(spendPoints(save, cost), updated),
    {
      at: now,
      text: fill(refactorConfig.text.logFormat, {
        name: findCreature(ind.creatureId).name,
        to: indentLabels[to],
      }),
      tone: 'plain',
    },
  );
  return {
    save: next,
    report: { kind: 'indent', uid, cost, from, to },
  };
}

/**
 * 倒时差：消耗 15 复用点，切换个体的作息时段（early ↔ night），写一条日志。
 * 不满足条件时抛错。
 */
export function flipSchedule(
  save: SaveV10,
  uid: string,
  now: number,
  locked: readonly string[] = [],
): { save: SaveV10; report: ScheduleRefactorReport } {
  const reason = flipScheduleBlockedReason(save, uid, locked);
  if (reason !== null) {
    throw new Error(reason);
  }
  const ind = findOwned(save, uid);
  const from = ind.traits.schedule;
  const to = oppositeSchedule(from);
  const cost = refactorConfig.costs.flipSchedule;
  const updated: Individual = {
    ...ind,
    traits: { ...ind.traits, schedule: to },
  };
  const next = withLog(
    replaceIndividual(spendPoints(save, cost), updated),
    {
      at: now,
      text: fill(refactorConfig.text.logSchedule, {
        name: findCreature(ind.creatureId).name,
        to: scheduleLabels[to],
      }),
      tone: 'plain',
    },
  );
  return {
    save: next,
    report: { kind: 'schedule', uid, cost, from, to },
  };
}

/**
 * 重装 IDE：
 * - target 为 null：消耗 20 复用点，从除当前编辑器外的其余编辑器中等概率抽取；
 * - target 非 null：消耗 40 复用点，指定安装目标编辑器（不能与当前相同）；
 * - 若个体等级 >= traitConfig.editorSkillLevel（20）且 learned 中尚无新编辑器的专属技能，自动追加到 learned 末尾；
 *   若 loadout 不足 4 个则自动带上，否则 loadout 保持不变。
 */
export function reinstallEditor(
  save: SaveV10,
  uid: string,
  target: EditorName | null,
  now: number,
  rng: Rng,
  locked: readonly string[] = [],
): { save: SaveV10; report: EditorRefactorReport } {
  const reason = reinstallEditorBlockedReason(save, uid, target, locked);
  if (reason !== null) {
    throw new Error(reason);
  }
  const ind = findOwned(save, uid);
  const from = ind.traits.editor;
  const candidates = editors.filter((editor) => editor !== from);
  const to: EditorName = target ?? rng.pick(candidates);
  const cost =
    target === null ? refactorConfig.costs.reinstallRandom : refactorConfig.costs.reinstallTarget;

  let learned = ind.learned;
  let loadout = ind.loadout;
  let learnedSkill: string | null = null;
  let autoEquipped = false;

  if (ind.level >= traitConfig.editorSkillLevel) {
    const editorSkill = traitConfig.editorSkill[to];
    if (!learned.includes(editorSkill)) {
      learned = [...learned, editorSkill];
      learnedSkill = editorSkill;
      if (loadout.length < battleConfig.loadoutSize && !loadout.includes(editorSkill)) {
        loadout = [...loadout, editorSkill];
        autoEquipped = true;
      }
    }
  }

  const updated: Individual = {
    ...ind,
    traits: { ...ind.traits, editor: to },
    learned,
    loadout,
  };

  const next = withLog(
    replaceIndividual(spendPoints(save, cost), updated),
    {
      at: now,
      text: fill(refactorConfig.text.logEditor, {
        name: findCreature(ind.creatureId).name,
        to,
      }),
      tone: 'plain',
    },
  );

  return {
    save: next,
    report: {
      kind: 'editor',
      mode: target === null ? 'random' : 'target',
      uid,
      cost,
      from,
      to,
      learnedSkill,
      autoEquipped,
    },
  };
}

/**
 * 今日剩余结对走查次数（每天 6:00 按 gameDay 切日）。
 * 老存档缺省或跨天时按满额 dailyPairs 算；时钟回拨到记录日之前时返回 0（同道馆防刷规则）。
 */
export function pairsLeft(save: SaveV10, now: number): number {
  const today = gameDay(now);
  const state = save.refactor;
  if (state === undefined || state.dayKey === null || state.dayKey < today) {
    return refactorConfig.dailyPairs;
  }
  if (state.dayKey > today) {
    return 0;
  }
  return Math.max(0, refactorConfig.dailyPairs - state.pairCount);
}

/** 计算导师带教新人的经验预览（基础经验与同栈 ×1.5 加成）。 */
export function pairExpPreview(mentor: Individual, junior: Individual): PairExpPreview {
  const baseExp =
    mentor.level * refactorConfig.expPerMentorLevel + refactorConfig.stageBonus[mentor.stage];
  const sameFamily =
    findCreature(mentor.creatureId).family === findCreature(junior.creatureId).family;
  const exp = sameFamily
    ? Math.floor(baseExp * refactorConfig.sameFamilyMultiplier)
    : baseExp;
  return { baseExp, sameFamily, exp };
}

/**
 * 结对走查能否开始：返回 null 表示可执行，否则返回清晰的中文原因（按钮 disabled + title 用）。
 */
export function pairBlockedReason(
  save: SaveV10,
  mentorUid: string | null,
  juniorUid: string | null,
  now: number,
  locked: readonly string[] = [],
): string | null {
  if (pairsLeft(save, now) <= 0) {
    return '今日结对次数已用完';
  }
  if (mentorUid === null || mentorUid === '') {
    return '请先选择导师';
  }
  if (juniorUid === null || juniorUid === '') {
    return '请先选择新人';
  }
  if (mentorUid === juniorUid) {
    return '同一只精灵不能自导自演';
  }
  const mentor = save.collection.find((item) => item.uid === mentorUid);
  if (mentor === undefined) {
    return '收藏里没有这只导师';
  }
  const junior = save.collection.find((item) => item.uid === juniorUid);
  if (junior === undefined) {
    return '收藏里没有这只新人';
  }
  const mentorBusy = busyReasonOf(save, mentorUid, locked);
  if (mentorBusy !== null) {
    return `导师${mentorBusy}`;
  }
  const juniorBusy = busyReasonOf(save, juniorUid, locked);
  if (juniorBusy !== null) {
    return `新人${juniorBusy}`;
  }
  if (mentor.level <= junior.level) {
    return '导师等级必须高于新人';
  }
  if (junior.level >= levelCapOf(junior)) {
    return '新人已达当前阶段等级上限';
  }
  return null;
}

/**
 * 结对走查：导师带教新人，按公式结算经验（同族群 ×1.5 向下取整），走 applyBattleGrowth 升级、学技能与无附加条件等级进化，
 * 写一条日志并递增今日 pairCount。不满足条件时抛错。
 */
export function pairProgram(
  save: SaveV10,
  mentorUid: string,
  juniorUid: string,
  now: number,
  locked: readonly string[] = [],
): { save: SaveV10; report: PairReport } {
  const reason = pairBlockedReason(save, mentorUid, juniorUid, now, locked);
  if (reason !== null) {
    throw new Error(reason);
  }
  const mentor = findOwned(save, mentorUid);
  const junior = findOwned(save, juniorUid);
  const preview = pairExpPreview(mentor, junior);

  const grown = applyBattleGrowth(save, [{ uid: juniorUid, exp: preview.exp }], false, now);
  const growth: GrowthReportFallback = grown.reports[0] ?? {
    expGained: 0,
    levelsGained: [],
    newSkills: [],
    evolvedFrom: null,
    evolvedTo: null,
  };
  const afterJunior = findOwned(grown.save, juniorUid);

  const today = gameDay(now);
  const prevCount =
    save.refactor !== undefined && save.refactor.dayKey === today ? save.refactor.pairCount : 0;
  const refactor: RefactorState = {
    dayKey: today,
    pairCount: prevCount + 1,
  };

  const logged = withLog(
    { ...grown.save, refactor },
    {
      at: now,
      text: fill(refactorConfig.text.logPair, {
        mentor: findCreature(mentor.creatureId).name,
        junior: findCreature(junior.creatureId).name,
        exp: String(preview.exp),
      }),
      tone: 'ok',
    },
  );

  return {
    save: logged,
    report: {
      mentorUid,
      juniorUid,
      exp: preview.exp,
      expGained: growth.expGained,
      sameFamily: preview.sameFamily,
      levelsGained: growth.levelsGained,
      newSkills: growth.newSkills,
      evolvedFrom: growth.evolvedFrom,
      evolvedTo: growth.evolvedTo,
      shiny: afterJunior.shiny,
      stage: afterJunior.stage,
    },
  };
}

/** 缩进流派的属性影响标签（由 traitConfig.indent 动态生成）。 */
export function indentEffectText(indent: Indent): string {
  const mult = traitConfig.indent[indent];
  const statNames: readonly [keyof typeof mult, string][] = [
    ['hp', '体力'],
    ['atk', '攻击'],
    ['def', '防御'],
    ['spd', '速度'],
  ];
  return statNames
    .filter(([key]) => mult[key] !== 1)
    .map(([key, label]) => `${label} +${Math.round((mult[key] - 1) * 100)}%`)
    .join(' · ');
}

/** 作息时段的属性影响标签（由 traitConfig.schedule 动态生成）。 */
export function scheduleEffectText(schedule: Schedule): string {
  const { window, multiplier } = traitConfig.schedule[schedule];
  const bonus = Math.round((multiplier - 1) * 100);
  return `${window.start}–${window.end} 全属性 +${bonus}%`;
}

/** 编辑器的专属技能标签（由 traitConfig.editorSkill 与技能表动态生成）。 */
export function editorEffectText(editor: string, level?: number): string {
  if (!isEditorName(editor)) {
    return editor;
  }
  const skill = findSkill(traitConfig.editorSkill[editor]);
  if (level !== undefined && level >= traitConfig.editorSkillLevel) {
    return `专属技能：${skill.name}`;
  }
  return `Lv.${traitConfig.editorSkillLevel} 技能：${skill.name}`;
}

interface GrowthReportFallback {
  expGained: number;
  levelsGained: number[];
  newSkills: string[];
  evolvedFrom: string | null;
  evolvedTo: string | null;
}

function findOwned(save: SaveV10, uid: string): Individual {
  const ind = save.collection.find((item) => item.uid === uid);
  if (ind === undefined) {
    throw new Error('收藏里没有这只');
  }
  return ind;
}

function spendPoints(save: SaveV10, cost: number): SaveV10 {
  return {
    ...save,
    supplies: {
      ...save.supplies,
      points: save.supplies.points - cost,
    },
  };
}

function replaceIndividual(save: SaveV10, updated: Individual): SaveV10 {
  return {
    ...save,
    collection: save.collection.map((item) => (item.uid === updated.uid ? updated : item)),
  };
}

function withLog(save: SaveV10, entry: LogEntry): SaveV10 {
  return { ...save, log: [entry, ...save.log].slice(0, LOG_LIMIT) };
}

function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => vars[key] ?? '');
}
