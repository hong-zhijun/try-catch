/**
 * 评审台（Code Review，v0.6）的纯逻辑：每日确定性抽题、防剧透视图转换、评审判定与交付单生成。
 * 不碰 DOM、不碰 Node 模块，时间和随机数完全由参数或确定性种子决定。
 */
import {
  findReviewPr,
  reviewConfig,
  type ReviewPrDef,
} from '../data/review-config';
import type { BlockBundle } from '../data/supply-config';
import type { ReviewDelivery } from './delivery';
import { createRng } from './rng';
import { isRecord } from './world';

export type ReviewPrStatus = 'pending' | 'passed' | 'failed';

/** 数据库 review_days.prs 里存的一张 PR 状态。 */
export interface ReviewPrState {
  id: string;
  status: ReviewPrStatus;
  triesLeft: number;
  perfect: boolean;
}

/** 玩家某一游戏日的评审台状态。 */
export interface ReviewDayState {
  userId: number;
  dayKey: number;
  prs: ReviewPrState[];
  passed: number;
  perfect: number;
  bonusClaimed: boolean;
}

/** 单张 PR 对外展示的视图（pending 时隐藏 bugLine 与 verdictNote 防看包作弊）。 */
export interface ReviewPrViewData {
  id: string;
  title: string;
  branch: string;
  authorCreatureId: string;
  lines: string[];
  status: ReviewPrStatus;
  triesLeft: number;
  maxTries: number;
  bugLine: number | null;
  verdictNote: string | null;
}

/** 一次提交的判定结果。 */
export interface ReviewVerdict {
  correct: boolean;
  status: ReviewPrStatus;
  hint: string | null;
  delivery: ReviewDelivery | null;
}

export type ReviewSubmitResult =
  | { ok: true; day: ReviewDayState; verdict: ReviewVerdict }
  | { ok: false; code: 'not_found' | 'already_reviewed' | 'bad_line'; message: string };

/** 由游戏日编号和玩家 ID 派生确定性 32 位无符号种子。 */
export function reviewDaySeed(dayKey: number, userId: number): number {
  return (dayKey * 1_000_003 + userId) >>> 0;
}

/**
 * 为某位玩家抽取某天不重复的 dailyCount 张 PR，保证至少包含 1 张有 Bug 的 PR。
 */
export function pickDailyPrs(
  dayKey: number,
  userId: number,
  pool: readonly ReviewPrDef[] = reviewConfig.prs,
  dailyCount: number = reviewConfig.dailyCount,
): ReviewPrDef[] {
  const count = Math.min(dailyCount, pool.length);
  if (count <= 0) {
    return [];
  }
  const rng = createRng(reviewDaySeed(dayKey, userId));
  const items = [...pool];
  for (let i = 0; i < count; i++) {
    const pickIndex = rng.int(i, items.length - 1);
    const picked = items[pickIndex];
    items[pickIndex] = items[i];
    items[i] = picked;
  }
  const chosen = items.slice(0, count);
  if (!chosen.some((pr) => pr.bugLine !== null)) {
    const buggyRest = items.slice(count).filter((pr) => pr.bugLine !== null);
    if (buggyRest.length > 0) {
      const replaceAt = rng.int(0, chosen.length - 1);
      chosen[replaceAt] = rng.pick(buggyRest);
    }
  }
  return chosen;
}

/** 生成玩家当天的初始待审状态。 */
export function initialReviewDay(userId: number, dayKey: number): ReviewDayState {
  const picked = pickDailyPrs(dayKey, userId);
  return {
    userId,
    dayKey,
    prs: picked.map((pr) => ({
      id: pr.id,
      status: 'pending',
      triesLeft: reviewConfig.maxTries,
      perfect: false,
    })),
    passed: 0,
    perfect: 0,
    bonusClaimed: false,
  };
}

/** 转换成返回给客户端的视图；pending 状态下隐藏答案与批注。 */
export function toReviewPrView(state: ReviewPrState): ReviewPrViewData {
  const def = findReviewPr(state.id);
  if (def === undefined) {
    throw new Error(`找不到题目配置：${state.id}`);
  }
  const revealed = state.status !== 'pending';
  return {
    id: def.id,
    title: def.title,
    branch: def.branch,
    authorCreatureId: def.authorCreatureId,
    lines: [...def.lines],
    status: state.status,
    triesLeft: state.triesLeft,
    maxTries: reviewConfig.maxTries,
    bugLine: revealed ? def.bugLine : null,
    verdictNote: revealed ? def.verdictNote : null,
  };
}

/** 校验并解析数据库里存的 prs JSON。 */
export function parseReviewPrStates(value: unknown): ReviewPrState[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const result: ReviewPrState[] = [];
  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      (item.status !== 'pending' && item.status !== 'passed' && item.status !== 'failed') ||
      typeof item.triesLeft !== 'number' ||
      !Number.isInteger(item.triesLeft) ||
      typeof item.perfect !== 'boolean'
    ) {
      return null;
    }
    result.push({
      id: item.id,
      status: item.status,
      triesLeft: item.triesLeft,
      perfect: item.perfect,
    });
  }
  return result;
}

/** 答错还有剩余机会时的点拨文案（不剧透具体行号）。 */
function hintForWrongGuess(def: ReviewPrDef, line: number | null): string {
  if (line === null) {
    return reviewConfig.hints.missedBug;
  }
  if (def.bugLine === null) {
    return reviewConfig.hints.cleanPr;
  }
  return reviewConfig.hints.wrongLine;
}

/**
 * 提交一次 PR 评审结论：
 * - line 为 0 起的行号表示打回该行，为 null 表示 LGTM 合入。
 * - 答对即 passed，按首次或二次给复用点；若当天全部 PR 均 passed 且未领过全通奖，叠加全通奖。
 * - 答错且 triesLeft > 1：扣 1 次机会，保持 pending，返回幽默提示。
 * - 答错且 triesLeft === 1：机会归零，变为 failed。
 */
export function submitReviewVerdict(
  day: ReviewDayState,
  prId: string,
  line: number | null,
  now: number,
): ReviewSubmitResult {
  const index = day.prs.findIndex((item) => item.id === prId);
  const def = findReviewPr(prId);
  if (index < 0 || def === undefined) {
    return { ok: false, code: 'not_found', message: '找不到这张待审 PR' };
  }
  const current = day.prs[index];
  if (current.status !== 'pending') {
    return { ok: false, code: 'already_reviewed', message: '这张 PR 已经审完了' };
  }
  if (line !== null && (!Number.isInteger(line) || line < 0 || line >= def.lines.length)) {
    return { ok: false, code: 'bad_line', message: '行号超出范围' };
  }

  if (line === def.bugLine) {
    const firstTry = current.triesLeft >= reviewConfig.maxTries;
    const nextPr: ReviewPrState = {
      ...current,
      status: 'passed',
      perfect: firstTry,
    };
    const prs = day.prs.map((item, i) => (i === index ? nextPr : item));
    const passed = prs.filter((item) => item.status === 'passed').length;
    const perfect = prs.filter((item) => item.status === 'passed' && item.perfect).length;
    const allPassedBonus =
      !day.bonusClaimed && prs.length > 0 && prs.every((item) => item.status === 'passed');
    const basePoints = firstTry ? reviewConfig.firstTryPoints : reviewConfig.secondTryPoints;
    const points = basePoints + (allPassedBonus ? reviewConfig.allPassedPoints : 0);
    const blocks: BlockBundle = allPassedBonus ? { ...reviewConfig.allPassedBlocks } : {};
    const delivery: ReviewDelivery = {
      id: `review-${day.userId}-${day.dayKey}-${def.id}`,
      kind: 'review',
      at: now,
      prTitle: def.title,
      allPassedBonus,
      blocks,
      points,
    };
    return {
      ok: true,
      day: {
        ...day,
        prs,
        passed,
        perfect,
        bonusClaimed: day.bonusClaimed || allPassedBonus,
      },
      verdict: {
        correct: true,
        status: 'passed',
        hint: null,
        delivery,
      },
    };
  }

  if (current.triesLeft > 1) {
    const nextPr: ReviewPrState = {
      ...current,
      triesLeft: current.triesLeft - 1,
      status: 'pending',
    };
    const prs = day.prs.map((item, i) => (i === index ? nextPr : item));
    return {
      ok: true,
      day: { ...day, prs },
      verdict: {
        correct: false,
        status: 'pending',
        hint: hintForWrongGuess(def, line),
        delivery: null,
      },
    };
  }

  const nextPr: ReviewPrState = {
    ...current,
    triesLeft: 0,
    status: 'failed',
  };
  const prs = day.prs.map((item, i) => (i === index ? nextPr : item));
  return {
    ok: true,
    day: { ...day, prs },
    verdict: {
      correct: false,
      status: 'failed',
      hint: null,
      delivery: null,
    },
  };
}
