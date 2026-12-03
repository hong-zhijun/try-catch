/**
 * 评审台（Code Review，v0.6）的服务端：每日 3 单 PR 找茬、评审提交判定、奖励投递与本周首席 Reviewer 榜。
 * 日期走 gameDay（早上 6:00 换日），周榜走 gameWeek（周一 6:00 换周）。
 * 未审完（pending）的 PR 一律隐藏 bugLine 与 verdictNote，防看网络包作弊。
 */
import type Database from 'better-sqlite3';
import type { Clock } from '../src/core/clock';
import { gameWeek } from '../src/core/gym';
import {
  initialReviewDay,
  parseReviewPrStates,
  submitReviewVerdict,
  toReviewPrView,
  type ReviewDayState,
} from '../src/core/review';
import { gameDay } from '../src/core/supply';
import { isRecord } from '../src/core/world';
import { reviewConfig } from '../src/data/review-config';
import type {
  ReviewRankEntry,
  ReviewResponse,
  ReviewSubmitRequest,
  ReviewSubmitResponse,
  ReviewSummary,
} from '../src/shared/api';
import { requireUser } from './auth';
import { HttpError, type Router } from './http';
import { insertDelivery } from './trades';

export interface ReviewDeps {
  db: Database.Database;
  clock: Clock;
}

interface ReviewDayRow {
  prs: string;
  passed: number;
  perfect: number;
  bonusClaimed: number;
}

export function registerReviewRoutes(router: Router, deps: ReviewDeps): void {
  const { db, clock } = deps;

  router.add('GET', '/api/review', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const day = readDayState(db, me.id, gameDay(now));
    return { status: 200, body: buildReviewResponse(db, day, now) };
  });

  router.add('POST', '/api/review/submit', (req) => {
    const now = clock.now();
    const me = requireUser(req, db, now);
    const body = readSubmitBody(req.body);
    const dayKey = gameDay(now);
    const weekKey = gameWeek(now);

    const submitted = db.transaction((): ReviewSubmitResponse => {
      const current = readDayState(db, me.id, dayKey);
      const outcome = submitReviewVerdict(current, body.prId, body.line, now);
      if (!outcome.ok) {
        const status =
          outcome.code === 'not_found'
            ? 404
            : outcome.code === 'already_reviewed'
              ? 409
              : 400;
        throw new HttpError(status, outcome.code, outcome.message);
      }

      persistDayState(db, outcome.day, weekKey, now);
      if (outcome.verdict.delivery !== null) {
        insertDelivery(db, me.id, now, outcome.verdict.delivery);
      }

      return {
        ...buildReviewResponse(db, outcome.day, now),
        verdict: outcome.verdict,
      };
    })();

    return { status: 200, body: submitted };
  });
}

/** 同步响应里的评审台摘要（工作台区块用）：只做主键读取。 */
export function reviewSummary(db: Database.Database, userId: number, now: number): ReviewSummary {
  const dayKey = gameDay(now);
  const row = db
    .prepare<[number, number], { prs: string; passed: number }>(
      'SELECT prs, passed FROM review_days WHERE user_id = ? AND day_key = ?',
    )
    .get(userId, dayKey);
  if (row === undefined) {
    return { pending: reviewConfig.dailyCount, passedToday: 0 };
  }
  const prs = parseReviewPrStates(JSON.parse(row.prs));
  const pending = prs === null ? 0 : prs.filter((item) => item.status === 'pending').length;
  return { pending, passedToday: row.passed };
}

function readDayState(db: Database.Database, userId: number, dayKey: number): ReviewDayState {
  const row = db
    .prepare<[number, number], ReviewDayRow>(
      `SELECT prs, passed, perfect, bonus_claimed AS bonusClaimed
       FROM review_days
       WHERE user_id = ? AND day_key = ?`,
    )
    .get(userId, dayKey);
  if (row === undefined) {
    return initialReviewDay(userId, dayKey);
  }
  const prs = parseReviewPrStates(JSON.parse(row.prs));
  if (prs === null) {
    throw new Error('评审台记录的数据结构损坏');
  }
  return {
    userId,
    dayKey,
    prs,
    passed: row.passed,
    perfect: row.perfect,
    bonusClaimed: row.bonusClaimed === 1,
  };
}

function persistDayState(
  db: Database.Database,
  day: ReviewDayState,
  weekKey: number,
  now: number,
): void {
  db.prepare(
    `INSERT INTO review_days (user_id, day_key, week_key, prs, passed, perfect, bonus_claimed, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, day_key) DO UPDATE SET
       week_key = excluded.week_key,
       prs = excluded.prs,
       passed = excluded.passed,
       perfect = excluded.perfect,
       bonus_claimed = excluded.bonus_claimed,
       updated_at = CASE
         WHEN excluded.passed > review_days.passed THEN excluded.updated_at
         ELSE review_days.updated_at
       END`,
  ).run(
    day.userId,
    day.dayKey,
    weekKey,
    JSON.stringify(day.prs),
    day.passed,
    day.perfect,
    day.bonusClaimed ? 1 : 0,
    now,
  );
}

/**
 * 本周首席 Reviewer 榜：汇总本周 SUM(passed)，并列比 SUM(perfect) 从高到低，再比最早 MIN(updated_at)。
 */
function boardOf(db: Database.Database, week: number): ReviewRankEntry[] {
  const rows = db
    .prepare<[number, number], { userId: number; name: string; passed: number; perfect: number }>(
      `SELECT r.user_id AS userId,
              u.name AS name,
              SUM(r.passed) AS passed,
              SUM(r.perfect) AS perfect
       FROM review_days r
       JOIN users u ON u.id = r.user_id
       WHERE r.week_key = ? AND r.passed > 0
       GROUP BY r.user_id, u.name
       ORDER BY passed DESC, perfect DESC, MIN(r.updated_at) ASC, userId ASC
       LIMIT ?`,
    )
    .all(week, reviewConfig.boardSize);
  return rows.map((row, index) => ({
    rank: index + 1,
    userId: row.userId,
    name: row.name,
    passed: Number(row.passed),
    perfect: Number(row.perfect),
  }));
}

function buildReviewResponse(
  db: Database.Database,
  day: ReviewDayState,
  now: number,
): ReviewResponse {
  return {
    prs: day.prs.map(toReviewPrView),
    passedToday: day.passed,
    allPassedBonusClaimed: day.bonusClaimed,
    board: boardOf(db, gameWeek(now)),
  };
}

function readSubmitBody(body: unknown): ReviewSubmitRequest {
  if (
    isRecord(body) &&
    typeof body.prId === 'string' &&
    body.prId.length > 0 &&
    (body.line === null || (typeof body.line === 'number' && Number.isInteger(body.line)))
  ) {
    return { prId: body.prId, line: body.line };
  }
  throw new HttpError(400, 'bad_request', '请求格式不对');
}
