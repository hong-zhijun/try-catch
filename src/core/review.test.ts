import { describe, expect, it } from 'vitest';
import { creatures } from '../data/creatures';
import { findReviewPr, reviewConfig, type ReviewPrDef } from '../data/review-config';
import {
  initialReviewDay,
  parseReviewPrStates,
  pickDailyPrs,
  submitReviewVerdict,
  toReviewPrView,
  type ReviewDayState,
} from './review';

const NOW = 1_764_700_000_000;

describe('reviewConfig 题库合法性', () => {
  it('至少 20 道题，兼有 Bug 题与干净题，编号唯一且行号与作者精灵均合法', () => {
    expect(reviewConfig.prs.length).toBeGreaterThanOrEqual(20);

    const creatureIds = new Set(creatures.map((c) => c.id));
    const seenIds = new Set<string>();
    let buggyCount = 0;
    let cleanCount = 0;

    for (const pr of reviewConfig.prs) {
      expect(seenIds.has(pr.id), `重复题目 id: ${pr.id}`).toBe(false);
      seenIds.add(pr.id);

      expect(pr.title.trim().length).toBeGreaterThan(0);
      expect(pr.branch.trim().length).toBeGreaterThan(0);
      expect(pr.verdictNote.trim().length).toBeGreaterThan(0);
      expect(creatureIds.has(pr.authorCreatureId), `未知精灵编号: ${pr.authorCreatureId}`).toBe(
        true,
      );
      expect(pr.lines.length).toBeGreaterThanOrEqual(5);
      expect(pr.lines.length).toBeLessThanOrEqual(8);

      if (pr.bugLine === null) {
        cleanCount += 1;
      } else {
        buggyCount += 1;
        expect(Number.isInteger(pr.bugLine)).toBe(true);
        expect(pr.bugLine).toBeGreaterThanOrEqual(0);
        expect(pr.bugLine).toBeLessThan(pr.lines.length);
      }
    }

    expect(buggyCount).toBeGreaterThanOrEqual(16);
    expect(cleanCount).toBeGreaterThanOrEqual(4);
  });
});

describe('pickDailyPrs 与防剧透视图', () => {
  it('同一玩家同一天抽题确定且不重复，每天至少有 1 道 Bug 题', () => {
    const first = pickDailyPrs(20790, 42);
    const second = pickDailyPrs(20790, 42);
    expect(first.map((p) => p.id)).toEqual(second.map((p) => p.id));
    expect(new Set(first.map((p) => p.id)).size).toBe(reviewConfig.dailyCount);

    for (let day = 20700; day < 20760; day++) {
      const picked = pickDailyPrs(day, 7);
      expect(picked).toHaveLength(reviewConfig.dailyCount);
      expect(new Set(picked.map((p) => p.id)).size).toBe(reviewConfig.dailyCount);
      expect(picked.some((p) => p.bugLine !== null)).toBe(true);
    }
  });

  it('当干净题占比极高时，依然兜底保证每天至少有 1 道 Bug 题', () => {
    const cleanPool = reviewConfig.prs.filter((p) => p.bugLine === null).slice(0, 4);
    const oneBuggy = reviewConfig.prs.find((p) => p.bugLine !== null) as ReviewPrDef;
    const tinyPool = [...cleanPool, oneBuggy];

    for (let day = 1; day <= 50; day++) {
      const picked = pickDailyPrs(day, 1, tinyPool, 3);
      expect(picked).toHaveLength(3);
      expect(new Set(picked.map((p) => p.id)).size).toBe(3);
      expect(picked.some((p) => p.bugLine !== null)).toBe(true);
    }
  });

  it('pending 时隐藏 bugLine 与 verdictNote，审完后才揭晓', () => {
    const day = initialReviewDay(1, 20790);
    for (const prState of day.prs) {
      const view = toReviewPrView(prState);
      expect(view.bugLine).toBeNull();
      expect(view.verdictNote).toBeNull();
    }

    const buggy = reviewConfig.prs.find((p) => p.bugLine !== null) as ReviewPrDef;
    const passedView = toReviewPrView({
      id: buggy.id,
      status: 'passed',
      triesLeft: 2,
      perfect: true,
    });
    expect(passedView.bugLine).toBe(buggy.bugLine);
    expect(passedView.verdictNote).toBe(buggy.verdictNote);
  });
});

describe('submitReviewVerdict 评审判定与奖励', () => {
  function makeDay(ids: [string, string, string]): ReviewDayState {
    return {
      userId: 9,
      dayKey: 20800,
      prs: ids.map((id) => ({
        id,
        status: 'pending',
        triesLeft: reviewConfig.maxTries,
        perfect: false,
      })),
      passed: 0,
      perfect: 0,
      bonusClaimed: false,
    };
  }

  it('首次答对给 firstTryPoints 并记 perfect，二次答对给 secondTryPoints，三单全过叠加全通奖励', () => {
    let day = makeDay(['pr-assign-admin', 'pr-array-sort', 'pr-clean-clamp']);

    // 第 1 单：一次找准 Bug 行（第 2 行，0-based）
    const r1 = submitReviewVerdict(day, 'pr-assign-admin', 2, NOW);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.verdict).toMatchObject({
      correct: true,
      status: 'passed',
      hint: null,
      delivery: {
        id: 'review-9-20800-pr-assign-admin',
        kind: 'review',
        allPassedBonus: false,
        points: reviewConfig.firstTryPoints,
        blocks: {},
      },
    });
    expect(r1.day.passed).toBe(1);
    expect(r1.day.perfect).toBe(1);
    day = r1.day;

    // 第 2 单：第 1 次误点 LGTM -> 提示藏雷，扣 1 次机会；第 2 次点对第 3 行 -> 给 secondTryPoints
    const r2Wrong = submitReviewVerdict(day, 'pr-array-sort', null, NOW + 1000);
    expect(r2Wrong.ok).toBe(true);
    if (!r2Wrong.ok) return;
    expect(r2Wrong.verdict).toEqual({
      correct: false,
      status: 'pending',
      hint: reviewConfig.hints.missedBug,
      delivery: null,
    });
    day = r2Wrong.day;

    const r2Right = submitReviewVerdict(day, 'pr-array-sort', 3, NOW + 2000);
    expect(r2Right.ok).toBe(true);
    if (!r2Right.ok) return;
    expect(r2Right.verdict.delivery).toMatchObject({
      id: 'review-9-20800-pr-array-sort',
      allPassedBonus: false,
      points: reviewConfig.secondTryPoints,
      blocks: {},
    });
    expect(r2Right.day.passed).toBe(2);
    expect(r2Right.day.perfect).toBe(1);
    day = r2Right.day;

    // 第 3 单（干净 PR）：点 LGTM 合入，触发三单全通额外奖励
    const r3 = submitReviewVerdict(day, 'pr-clean-clamp', null, NOW + 3000);
    expect(r3.ok).toBe(true);
    if (!r3.ok) return;
    expect(r3.verdict.delivery).toMatchObject({
      id: 'review-9-20800-pr-clean-clamp',
      allPassedBonus: true,
      points: reviewConfig.firstTryPoints + reviewConfig.allPassedPoints,
      blocks: reviewConfig.allPassedBlocks,
    });
    expect(r3.day.passed).toBe(3);
    expect(r3.day.perfect).toBe(2);
    expect(r3.day.bonusClaimed).toBe(true);
  });

  it('区分点错行与干净 PR 误打回的提示，机会用尽变 failed 且不发全通奖', () => {
    let day = makeDay(['pr-assign-admin', 'pr-clean-clamp', 'pr-clean-dedup']);

    // 有 Bug 的 PR 点错行
    const wrongLine = submitReviewVerdict(day, 'pr-assign-admin', 0, NOW);
    expect(wrongLine.ok).toBe(true);
    if (!wrongLine.ok) return;
    expect(wrongLine.verdict.hint).toBe(reviewConfig.hints.wrongLine);
    day = wrongLine.day;

    // 第 2 次再错 -> failed，不给提示，揭晓答案
    const failed = submitReviewVerdict(day, 'pr-assign-admin', 1, NOW + 1000);
    expect(failed.ok).toBe(true);
    if (!failed.ok) return;
    expect(failed.verdict).toEqual({
      correct: false,
      status: 'failed',
      hint: null,
      delivery: null,
    });
    const failedView = toReviewPrView(failed.day.prs[0]);
    expect(failedView.bugLine).toBe(findReviewPr('pr-assign-admin')?.bugLine);
    expect(failedView.verdictNote).toBe(findReviewPr('pr-assign-admin')?.verdictNote);
    day = failed.day;

    // 干净 PR 乱点某行打回 -> cleanPr 提示
    const nitpick = submitReviewVerdict(day, 'pr-clean-clamp', 1, NOW + 2000);
    expect(nitpick.ok).toBe(true);
    if (!nitpick.ok) return;
    expect(nitpick.verdict.hint).toBe(reviewConfig.hints.cleanPr);
    day = nitpick.day;

    // 后面两单就算都审过，因为第 1 单 failed，也不会拿全通奖
    const p2 = submitReviewVerdict(day, 'pr-clean-clamp', null, NOW + 3000);
    if (!p2.ok) return;
    const p3 = submitReviewVerdict(p2.day, 'pr-clean-dedup', null, NOW + 4000);
    expect(p3.ok).toBe(true);
    if (!p3.ok) return;
    expect(p3.verdict.delivery?.allPassedBonus).toBe(false);
    expect(p3.day.bonusClaimed).toBe(false);
  });

  it('拒绝未知 PR、重复提交与越界行号，并校验存储解析', () => {
    const day = makeDay(['pr-assign-admin', 'pr-array-sort', 'pr-clean-clamp']);
    expect(submitReviewVerdict(day, 'unknown-pr', null, NOW)).toMatchObject({
      ok: false,
      code: 'not_found',
    });
    expect(submitReviewVerdict(day, 'pr-assign-admin', -1, NOW)).toMatchObject({
      ok: false,
      code: 'bad_line',
    });
    expect(submitReviewVerdict(day, 'pr-assign-admin', 99, NOW)).toMatchObject({
      ok: false,
      code: 'bad_line',
    });

    const first = submitReviewVerdict(day, 'pr-assign-admin', 2, NOW);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(submitReviewVerdict(first.day, 'pr-assign-admin', 2, NOW)).toMatchObject({
      ok: false,
      code: 'already_reviewed',
    });

    expect(parseReviewPrStates(JSON.parse(JSON.stringify(first.day.prs)))).toEqual(first.day.prs);
    expect(parseReviewPrStates('bad')).toBeNull();
    expect(parseReviewPrStates([{ id: 'x', status: 'weird', triesLeft: 1, perfect: false }])).toBeNull();
  });
});
