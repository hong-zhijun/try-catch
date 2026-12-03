import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { createManualClock, type ManualClock } from '../src/core/clock';
import type { ReviewDelivery } from '../src/core/delivery';
import { findReviewPr, reviewConfig } from '../src/data/review-config';
import {
  isReviewDelivery,
  type InboxResponse,
  type ReviewResponse,
  type ReviewSubmitResponse,
} from '../src/shared/api';
import { registerAccountRoutes } from './accounts';
import { migrateDb, openDb, schemaMigrations } from './db';
import { createRouter, type ApiRequest, type ApiResponse } from './http';
import { registerReviewRoutes, reviewSummary } from './review';
import { registerTradeRoutes } from './trades';

/** 北京时间 2026-12-01（周二）10:00。 */
const NOW = Date.UTC(2026, 11, 1, 10 - 8, 0);
const DAY = 24 * 60 * 60_000;

const opened: Database.Database[] = [];

afterEach(() => {
  for (const db of opened.splice(0)) {
    db.close();
  }
});

interface TestEnv {
  db: Database.Database;
  clock: ManualClock;
  handle: (req: ApiRequest) => Promise<ApiResponse>;
}

function setup(): TestEnv {
  const db = openDb(':memory:');
  opened.push(db);
  migrateDb(db, schemaMigrations, NOW);
  const clock = createManualClock(NOW);
  const router = createRouter();
  registerAccountRoutes(router, { db, clock });
  registerTradeRoutes(router, { db, clock });
  registerReviewRoutes(router, { db, clock });
  return { db, clock, handle: (req) => router.handle(req) };
}

function request(
  method: string,
  path: string,
  options: { body?: unknown; token?: string } = {},
): ApiRequest {
  return {
    method,
    path,
    query: new URLSearchParams(),
    headers: options.token === undefined ? {} : { authorization: `Bearer ${options.token}` },
    body: options.body,
  };
}

interface Account {
  id: number;
  token: string;
}

async function register(env: TestEnv, name: string): Promise<Account> {
  const res = await env.handle(
    request('POST', '/api/register', { body: { name, password: '123456' } }),
  );
  expect(res.status).toBe(201);
  const body = res.body as { token: string; user: { id: number } };
  return { id: body.user.id, token: body.token };
}

async function getReview(env: TestEnv, token: string): Promise<ReviewResponse> {
  const res = await env.handle(request('GET', '/api/review', { token }));
  expect(res.status).toBe(200);
  return res.body as ReviewResponse;
}

async function submit(
  env: TestEnv,
  token: string,
  prId: string,
  line: number | null,
): Promise<ReviewSubmitResponse> {
  const res = await env.handle(
    request('POST', '/api/review/submit', { token, body: { prId, line } }),
  );
  expect(res.status).toBe(200);
  return res.body as ReviewSubmitResponse;
}

function errorCodeOf(res: ApiResponse): string | undefined {
  const body = res.body as { error?: { code?: string } };
  return body.error?.code;
}

describe('评审台接口：防剧透、提交判定与交付单投递', () => {
  it('未登录返回 401；初始 GET 隐藏答案且 reviewSummary 为待审 3 单', async () => {
    const env = setup();
    const unauth = await env.handle(request('GET', '/api/review'));
    expect(unauth.status).toBe(401);

    const a = await register(env, '甲');
    expect(reviewSummary(env.db, a.id, env.clock.now())).toEqual({
      pending: reviewConfig.dailyCount,
      passedToday: 0,
    });

    const view = await getReview(env, a.token);
    expect(view.prs).toHaveLength(reviewConfig.dailyCount);
    expect(view.passedToday).toBe(0);
    expect(view.allPassedBonusClaimed).toBe(false);
    expect(view.board).toEqual([]);
    for (const pr of view.prs) {
      expect(pr.status).toBe('pending');
      expect(pr.triesLeft).toBe(reviewConfig.maxTries);
      expect(pr.bugLine).toBeNull();
      expect(pr.verdictNote).toBeNull();
    }
  });

  it('三单全过：投递 3 张 ReviewDelivery，第 3 张叠加全通奖，重复提交被拦', async () => {
    const env = setup();
    const a = await register(env, '甲');
    const initial = await getReview(env, a.token);

    // 第 1 单：故意先错一次，再答对（拿 secondTryPoints）
    const p0 = initial.prs[0];
    const def0 = findReviewPr(p0.id);
    expect(def0).toBeDefined();
    if (def0 === undefined) return;
    const wrongGuess = def0.bugLine === null ? 0 : def0.bugLine === 0 ? 1 : 0;

    const miss = await submit(env, a.token, p0.id, wrongGuess);
    expect(miss.verdict.correct).toBe(false);
    expect(miss.verdict.status).toBe('pending');
    expect(miss.verdict.hint).not.toBeNull();
    expect(miss.verdict.delivery).toBeNull();
    expect(miss.prs[0].bugLine).toBeNull();
    expect(miss.prs[0].verdictNote).toBeNull();

    const hit0 = await submit(env, a.token, p0.id, def0.bugLine);
    expect(hit0.verdict.correct).toBe(true);
    expect(hit0.verdict.delivery?.points).toBe(reviewConfig.secondTryPoints);
    expect(hit0.prs[0].verdictNote).toBe(def0.verdictNote);

    // 第 2 单、第 3 单：一次答对
    const def1 = findReviewPr(initial.prs[1].id)!;
    const def2 = findReviewPr(initial.prs[2].id)!;
    const hit1 = await submit(env, a.token, def1.id, def1.bugLine);
    expect(hit1.verdict.delivery?.points).toBe(reviewConfig.firstTryPoints);
    expect(hit1.verdict.delivery?.allPassedBonus).toBe(false);

    const hit2 = await submit(env, a.token, def2.id, def2.bugLine);
    expect(hit2.allPassedBonusClaimed).toBe(true);
    expect(hit2.passedToday).toBe(3);
    expect(hit2.verdict.delivery).not.toBeNull();
    expect(isReviewDelivery(hit2.verdict.delivery)).toBe(true);
    expect(hit2.verdict.delivery).toMatchObject({
      kind: 'review',
      allPassedBonus: true,
      points: reviewConfig.firstTryPoints + reviewConfig.allPassedPoints,
      blocks: reviewConfig.allPassedBlocks,
    });

    expect(reviewSummary(env.db, a.id, env.clock.now())).toEqual({
      pending: 0,
      passedToday: 3,
    });

    // 收件箱里有 3 张评审奖励单
    const inboxRes = await env.handle(request('GET', '/api/inbox', { token: a.token }));
    const inbox = (inboxRes.body as InboxResponse).deliveries as ReviewDelivery[];
    expect(inbox).toHaveLength(3);
    expect(inbox.every((d) => d.kind === 'review')).toBe(true);

    // 已审完的 PR 再交返回 409
    const dup = await env.handle(
      request('POST', '/api/review/submit', {
        token: a.token,
        body: { prId: def2.id, line: def2.bugLine },
      }),
    );
    expect(dup.status).toBe(409);
    expect(errorCodeOf(dup)).toBe('already_reviewed');
  });

  it('两次都错变为 failed 并揭晓答案，参数非法返回对应错误码', async () => {
    const env = setup();
    const a = await register(env, '甲');
    const initial = await getReview(env, a.token);
    const pr = initial.prs[0];
    const def = findReviewPr(pr.id)!;
    const wrongLine = def.bugLine === null ? 0 : def.bugLine === 0 ? 1 : 0;

    await submit(env, a.token, pr.id, wrongLine);
    const second = await submit(env, a.token, pr.id, wrongLine);
    expect(second.verdict).toEqual({
      correct: false,
      status: 'failed',
      hint: null,
      delivery: null,
    });
    expect(second.prs[0].status).toBe('failed');
    expect(second.prs[0].bugLine).toBe(def.bugLine);
    expect(second.prs[0].verdictNote).toBe(def.verdictNote);
    expect(reviewSummary(env.db, a.id, env.clock.now())).toEqual({
      pending: 2,
      passedToday: 0,
    });

    const badBody = await env.handle(
      request('POST', '/api/review/submit', { token: a.token, body: { prId: '', line: 'x' } }),
    );
    expect(badBody.status).toBe(400);
    expect(errorCodeOf(badBody)).toBe('bad_request');

    const badPr = await env.handle(
      request('POST', '/api/review/submit', {
        token: a.token,
        body: { prId: 'no-such-pr', line: null },
      }),
    );
    expect(badPr.status).toBe(404);
    expect(errorCodeOf(badPr)).toBe('not_found');

    const pendingPr = initial.prs[1];
    const badLine = await env.handle(
      request('POST', '/api/review/submit', {
        token: a.token,
        body: { prId: pendingPr.id, line: 999 },
      }),
    );
    expect(badLine.status).toBe(400);
    expect(errorCodeOf(badLine)).toBe('bad_line');
  });
});

describe('评审台周榜：跨天累计、perfect 决胜与先完成者优先', () => {
  it('按本周累计 passed 排，并列比 perfect，再并列比最早完成时间，换周清空', async () => {
    const env = setup();
    const a = await register(env, '甲');
    const b = await register(env, '乙');
    const c = await register(env, '丙');

    // 乙在 t0 先一次审过 1 单（passed=1, perfect=1, updated_at=NOW）
    const bView = await getReview(env, b.token);
    const bDef0 = findReviewPr(bView.prs[0].id)!;
    await submit(env, b.token, bDef0.id, bDef0.bugLine);

    // 丙在 t0+5s 一次审过 1 单（passed=1, perfect=1, updated_at=NOW+5000）
    env.clock.advance(5_000);
    const cView = await getReview(env, c.token);
    const cDef0 = findReviewPr(cView.prs[0].id)!;
    await submit(env, c.token, cDef0.id, cDef0.bugLine);

    // 甲在 t0+10s 审过 1 单但用了 2 次机会（passed=1, perfect=0）
    env.clock.advance(5_000);
    const aView = await getReview(env, a.token);
    const aDef0 = findReviewPr(aView.prs[0].id)!;
    const aWrong = aDef0.bugLine === null ? 0 : aDef0.bugLine === 0 ? 1 : 0;
    await submit(env, a.token, aDef0.id, aWrong);
    const afterDay1 = await submit(env, a.token, aDef0.id, aDef0.bugLine);

    // 三人都是 passed=1：乙（perfect=1，更早） > 丙（perfect=1，较晚） > 甲（perfect=0）
    expect(afterDay1.board.map((r) => r.name)).toEqual(['乙', '丙', '甲']);
    expect(afterDay1.board.map((r) => r.rank)).toEqual([1, 2, 3]);

    // 次日（同一周周三）：甲再审过 2 单，累计 passed=3 跃居榜首
    env.clock.advance(DAY);
    expect(reviewSummary(env.db, a.id, env.clock.now())).toEqual({
      pending: reviewConfig.dailyCount,
      passedToday: 0,
    });
    const aDay2 = await getReview(env, a.token);
    const d0 = findReviewPr(aDay2.prs[0].id)!;
    const d1 = findReviewPr(aDay2.prs[1].id)!;
    await submit(env, a.token, d0.id, d0.bugLine);
    const afterDay2 = await submit(env, a.token, d1.id, d1.bugLine);
    expect(afterDay2.board[0]).toMatchObject({
      rank: 1,
      userId: a.id,
      name: '甲',
      passed: 3,
      perfect: 2,
    });

    // 下周：周榜归零重新计算
    env.clock.advance(7 * DAY);
    const nextWeek = await getReview(env, a.token);
    expect(nextWeek.board).toEqual([]);
  });
});
