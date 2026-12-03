import type { BlockBundle } from './supply-config';

/** 评审台（Code Review，v0.6）题库里的一张 PR。 */
export interface ReviewPrDef {
  id: string;
  title: string;
  branch: string;
  /** 提交这张 PR 的精灵编号（三位数字字符串，对应 creatures.ts）。 */
  authorCreatureId: string;
  /** 展示的代码行（5–8 行）。 */
  lines: readonly string[];
  /** 0 起的问题行下标；完全没毛病的干净 PR 为 null。 */
  bugLine: number | null;
  /** 审完后揭晓的复盘批注。 */
  verdictNote: string;
}

export interface ReviewHints {
  /** 有坑的 PR 被玩家点了 LGTM。 */
  missedBug: string;
  /** 有坑的 PR 被玩家点错了行。 */
  wrongLine: string;
  /** 干净的 PR 被玩家乱点某行打回。 */
  cleanPr: string;
}

export interface ReviewConfig {
  dailyCount: number;
  maxTries: number;
  firstTryPoints: number;
  secondTryPoints: number;
  allPassedPoints: number;
  allPassedBlocks: BlockBundle;
  boardSize: number;
  hints: ReviewHints;
  prs: readonly ReviewPrDef[];
}

export const reviewConfig: ReviewConfig = {
  dailyCount: 3,
  maxTries: 2,
  firstTryPoints: 12,
  secondTryPoints: 6,
  allPassedPoints: 10,
  allPassedBlocks: { exception: 1 },
  boardSize: 10,
  hints: {
    missedBug: '线上报警预备：再盯一眼，里面藏着雷',
    wrongLine: '这行是无辜的，问题在别处',
    cleanPr: '别吹毛求疵啦，人家写得挺规矩的？',
  },
  prs: [
    {
      id: 'pr-assign-admin',
      title: '修后台删除接口的管理员校验',
      branch: 'fix/admin-guard',
      authorCreatureId: '037',
      lines: [
        'export function canDropTable(user: User): boolean {',
        '  if (!user.active) return false;',
        "  if (user.role = 'admin') {",
        '    return true;',
        '  }',
        '  return false;',
        '}',
      ],
      bugLine: 2,
      verdictNote: '第 3 行把 === 写成了赋值 =，调一次就把路人提权成管理员了。',
    },
    {
      id: 'pr-delete-no-where',
      title: '清理已注销账号的会话记录',
      branch: 'chore/clean-sessions',
      authorCreatureId: '085',
      lines: [
        'export async function purgeUser(db: Db, userId: number) {',
        '  if (userId <= 0) return;',
        "  await db.exec('BEGIN');",
        "  await db.run('DELETE FROM sessions;');",
        "  await db.run('DELETE FROM users WHERE id = ?', [userId]);",
        "  await db.exec('COMMIT');",
        '}',
      ],
      bugLine: 3,
      verdictNote: '第 4 行 DELETE 忘了写 WHERE，一跑全楼同事集体掉线。',
    },
    {
      id: 'pr-array-sort',
      title: '按伤害从低到高排战斗结算榜',
      branch: 'feat/damage-rank',
      authorCreatureId: '017',
      lines: [
        'export function sortDamages(list: readonly number[]): number[] {',
        '  if (list.length <= 1) return [...list];',
        '  const copy = [...list];',
        '  copy.sort();',
        '  return copy;',
        '}',
      ],
      bugLine: 3,
      verdictNote: '第 4 行 Array.sort() 默认按字典序排，10 会排在 2 前面。',
    },
    {
      id: 'pr-float-sum',
      title: '校验两张凑单券是否刚好满 0.3 元',
      branch: 'fix/coupon-check',
      authorCreatureId: '073',
      lines: [
        'export function isExactThirtyCents(a: number, b: number): boolean {',
        '  if (!Number.isFinite(a) || !Number.isFinite(b)) {',
        '    return false;',
        '  }',
        '  return a + b === 0.3;',
        '}',
      ],
      bugLine: 4,
      verdictNote: '第 5 行浮点数 0.1 + 0.2 等于 0.30000000000000004，直接 === 永远判不过。',
    },
    {
      id: 'pr-missing-await',
      title: '捕获入库失败异常并记告警日志',
      branch: 'fix/save-try-catch',
      authorCreatureId: '086',
      lines: [
        'export async function safePersist(repo: Repo, doc: Doc) {',
        '  try {',
        '    return repo.saveAsync(doc);',
        '  } catch (err) {',
        "    logger.error('入库失败', err);",
        '    return null;',
        '  }',
        '}',
      ],
      bugLine: 2,
      verdictNote: '第 3 行在 try 里直接 return Promise 漏了 await，异常根本进不了 catch。',
    },
    {
      id: 'pr-off-by-one',
      title: '统计队伍里所有精灵的等级总和',
      branch: 'feat/sum-levels',
      authorCreatureId: '009',
      lines: [
        'export function totalLevel(levels: readonly number[]): number {',
        '  let sum = 0;',
        '  for (let i = 0; i <= levels.length; i++) {',
        '    sum += levels[i];',
        '  }',
        '  return sum;',
        '}',
      ],
      bugLine: 2,
      verdictNote: '第 3 行循环条件写成了 i <= levels.length，最后一轮越界读出 undefined 加成 NaN。',
    },
    {
      id: 'pr-useeffect-loop',
      title: '进页面时拉一次同事排行榜',
      branch: 'feat/fetch-board',
      authorCreatureId: '018',
      lines: [
        'export function BoardView() {',
        '  const [rows, setRows] = useState<Row[]>([]);',
        '  useEffect(() => { fetchBoard().then(setRows); });',
        '  if (rows.length === 0) return <Empty />;',
        '  return <Table rows={rows} />;',
        '}',
      ],
      bugLine: 2,
      verdictNote: '第 3 行 useEffect 漏传依赖数组 []，每次 setRows 重渲染又发请求，原地死循环把后端打挂。',
    },
    {
      id: 'pr-rm-rf-empty',
      title: '发布前清理构建临时目录脚本',
      branch: 'ci/clean-build',
      authorCreatureId: '033',
      lines: [
        '#!/usr/bin/env bash',
        'set -e',
        'BUILD_TMP="/tmp/try-catch-dist"',
        'mkdir -p "$BUILD_TMP"',
        'rm -rf $BUILD_DIR/*',
        'npm run build',
      ],
      bugLine: 4,
      verdictNote: '第 5 行把 $BUILD_TMP 拼成了未定义的 $BUILD_DIR，展开就是 rm -rf /*。',
    },
    {
      id: 'pr-json-parse',
      title: '从本地存储恢复上次打开的页签',
      branch: 'feat/restore-tab',
      authorCreatureId: '070',
      lines: [
        'export function readSavedTab(raw: string | null): string {',
        '  if (raw === null) {',
        "    return 'home';",
        '  }',
        '  const data = JSON.parse(raw) as { tab?: string };',
        "  return data.tab ?? 'home';",
        '}',
      ],
      bugLine: 4,
      verdictNote: '第 5 行裸调 JSON.parse 没包 try/catch，本地缓存一脏整页直接白屏崩掉。',
    },
    {
      id: 'pr-timeout-unit',
      title: '请求满 30 秒未响应时自动中止',
      branch: 'fix/request-timeout',
      authorCreatureId: '103',
      lines: [
        'export function fetchWithTimeout(url: string) {',
        '  const ctrl = new AbortController();',
        '  const timer = setTimeout(() => ctrl.abort(), 30);',
        '  return fetch(url, { signal: ctrl.signal })',
        '    .finally(() => clearTimeout(timer));',
        '}',
      ],
      bugLine: 2,
      verdictNote: '第 3 行 setTimeout 单位是毫秒，传 30 等于 30 毫秒就把正常请求全掐断了。',
    },
    {
      id: 'pr-sql-inject',
      title: '按昵称精确查找同事账号',
      branch: 'feat/search-user',
      authorCreatureId: '084',
      lines: [
        'export function findUserByName(db: Db, keyword: string) {',
        '  const trimmed = keyword.trim();',
        "  if (trimmed === '') return [];",
        "  const sql = `SELECT id, name FROM users WHERE name = '${trimmed}'`;",
        '  return db.all(sql);',
        '}',
      ],
      bugLine: 3,
      verdictNote: '第 4 行把用户输入直接拼进 SQL 字符串，标准 SQL 注入漏洞。',
    },
    {
      id: 'pr-log-password',
      title: '补充登录接口的排查日志',
      branch: 'chore/auth-debug-log',
      authorCreatureId: '055',
      lines: [
        'export async function login(req: AuthReq, auth: AuthSvc) {',
        '  const name = req.name.trim();',
        "  logger.info('login attempt', { name, password: req.password });",
        '  const token = await auth.verify(name, req.password);',
        "  if (!token) throw new AuthError('账号或密码错误');",
        '  return { token };',
        '}',
      ],
      bugLine: 2,
      verdictNote: '第 3 行把明文密码直接打进了日志系统，安全审计当场红牌。',
    },
    {
      id: 'pr-mutate-cache',
      title: '截取最近 3 条全楼广播展示',
      branch: 'feat/recent-broadcast',
      authorCreatureId: '064',
      lines: [
        'export function latestThree(cachedList: string[]): string[] {',
        '  if (cachedList.length === 0) return [];',
        '  const reversed = cachedList.reverse();',
        '  return reversed.slice(0, 3);',
        '}',
      ],
      bugLine: 2,
      verdictNote: '第 3 行 Array.reverse() 会原地翻转传入的缓存数组，调两次顺序又反回去了。',
    },
    {
      id: 'pr-infinite-recursion',
      title: '给用户模型加上展示昵称访问器',
      branch: 'refactor/user-display',
      authorCreatureId: '047',
      lines: [
        'export class Profile {',
        '  constructor(private readonly rawName: string) {}',
        '  get name(): string {',
        "    return this.name.trim() || '匿名同事';",
        '  }',
        '}',
      ],
      bugLine: 3,
      verdictNote: '第 4 行在 get name() 里读了 this.name 而不是 this.rawName，无限递归爆调用栈。',
    },
    {
      id: 'pr-deadlock-return',
      title: '加互斥锁串行执行归档任务',
      branch: 'fix/archive-mutex',
      authorCreatureId: '008',
      lines: [
        'export async function runLocked(mutex: Mutex, fn: () => Promise<void>) {',
        '  await mutex.acquire();',
        '  if (!mutex.ready) return;',
        '  try { await fn(); }',
        '  finally { mutex.release(); }',
        '}',
      ],
      bugLine: 2,
      verdictNote: '第 3 行在 acquire 拿锁后直接提前 return，没进 finally 放锁，后续请求永久死锁。',
    },
    {
      id: 'pr-date-month',
      title: '生成每日归档报表的日期文件名',
      branch: 'feat/daily-report-name',
      authorCreatureId: '110',
      lines: [
        'export function formatYmd(ts: number): string {',
        '  const d = new Date(ts);',
        '  const y = d.getUTCFullYear();',
        "  const m = String(d.getUTCMonth()).padStart(2, '0');",
        "  const day = String(d.getUTCDate()).padStart(2, '0');",
        '  return `${y}-${m}-${day}`;',
        '}',
      ],
      bugLine: 3,
      verdictNote: '第 4 行 getUTCMonth() 返回 0–11，漏了 + 1，一月份全写成了 00 月。',
    },
    {
      id: 'pr-falsy-zero-price',
      title: '计算商品最终结算价（支持特价）',
      branch: 'fix/discount-price',
      authorCreatureId: '010',
      lines: [
        'export function finalPrice(item: { price: number; salePrice?: number }) {',
        "  if (item.price < 0) throw new RangeError('价格不能为负');",
        '  const picked = item.salePrice || item.price;',
        '  return Math.round(picked * 100) / 100;',
        '}',
      ],
      bugLine: 2,
      verdictNote: '第 3 行用了 || 而不是 ??，0 元限免商品会被当成假值按原价扣钱。',
    },
    {
      id: 'pr-regex-anchor',
      title: '校验精灵编号是否为三位纯数字',
      branch: 'fix/creature-id-check',
      authorCreatureId: '020',
      lines: [
        'export function isCreatureId(input: string): boolean {',
        "  if (typeof input !== 'string') return false;",
        '  const pattern = /\\d{3}/;',
        '  return pattern.test(input);',
        '}',
      ],
      bugLine: 2,
      verdictNote: '第 3 行正则 /\\d{3}/ 漏了首尾锚点 ^ 和 $，传 "abc001xyz" 也能校验通过。',
    },
    {
      id: 'pr-clean-clamp',
      title: '限制分页每页条数在合法区间内',
      branch: 'feat/clamp-page-size',
      authorCreatureId: '014',
      lines: [
        'export function clampPageSize(raw: number, max = 50): number {',
        '  if (!Number.isInteger(raw) || raw < 1) {',
        '    return 1;',
        '  }',
        '  return Math.min(raw, max);',
        '}',
      ],
      bugLine: null,
      verdictNote: '边界检查齐全、无副作用，干净利落，直接 LGTM 合入！',
    },
    {
      id: 'pr-clean-dedup',
      title: '按出场顺序去重队伍里的精灵编号',
      branch: 'refactor/unique-uids',
      authorCreatureId: '061',
      lines: [
        'export function uniqueUids(uids: readonly string[]): string[] {',
        '  const seen = new Set<string>();',
        '  const result: string[] = [];',
        '  for (const uid of uids) {',
        '    if (!seen.has(uid)) { seen.add(uid); result.push(uid); }',
        '  }',
        '  return result;',
        '}',
      ],
      bugLine: null,
      verdictNote: '不改原数组、保序去重，没有任何暗坑，放心合入！',
    },
    {
      id: 'pr-clean-sql-param',
      title: '按周编号统计玩家的值班记录数',
      branch: 'feat/count-weekly-runs',
      authorCreatureId: '087',
      lines: [
        'export function countWeeklyRuns(db: Db, userId: number, week: number): number {',
        "  const sql = 'SELECT COUNT(*) AS n FROM duty_runs WHERE user_id = ? AND week_key = ?';",
        '  const row = db.prepare(sql).get(userId, week) as { n: number } | undefined;',
        '  return row?.n ?? 0;',
        '}',
      ],
      bugLine: null,
      verdictNote: '参数化查询加空值兜底，挑不出毛病，LGTM 合入！',
    },
    {
      id: 'pr-clean-backoff',
      title: '计算带上限的指数退避重试等待毫秒数',
      branch: 'feat/backoff-ms',
      authorCreatureId: '089',
      lines: [
        'export function backoffMs(attempt: number, baseMs = 500, capMs = 10_000): number {',
        '  const step = Math.max(0, Math.floor(attempt));',
        '  const delay = baseMs * 2 ** Math.min(step, 10);',
        '  return Math.min(delay, capMs);',
        '}',
      ],
      bugLine: null,
      verdictNote: '指数幂次和上限都锁死了不会溢出，标准的退避实现，合入！',
    },
  ],
};

export function findReviewPr(id: string): ReviewPrDef | undefined {
  return reviewConfig.prs.find((pr) => pr.id === id);
}
