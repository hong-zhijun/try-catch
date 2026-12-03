import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';

/**
 * 打开数据库文件（目录不存在时创建）；':memory:' 用于测试。
 * 打开后设置 journal_mode = WAL、foreign_keys = ON。
 */
export function openDb(path: string): Database.Database {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  return db;
}

/**
 * 一条迁移：SQL 字符串（用 db.exec 执行，可以是多条语句），
 * 或者一个函数（需要参数时用，例如下面的 now）。
 */
export type Migration = string | ((db: Database.Database, now: number) => void);

/**
 * 表结构迁移。schemaMigrations[i] 是从版本 i 升到 i + 1 的迁移。
 * **以后的里程碑在数组末尾追加，不许改已有的迁移。**
 */
export const schemaMigrations: readonly Migration[] = [
  // 版本 0 → 1：服务端元数据表。created_at 是迁移执行时的时间（毫秒），由调用方传入 now。
  (db, now) => {
    db.exec('CREATE TABLE server_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    db.prepare<{ now: string }>(
      "INSERT INTO server_meta (key, value) VALUES ('created_at', @now)",
    ).run({ now: String(now) });
  },
  // 版本 1 → 2（C2）：账号、登录令牌（数据库只存哈希）、云端存档（每人一份，rev 是版本号）。时间都是毫秒。
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL UNIQUE,
    pass_hash TEXT NOT NULL,
    pass_salt TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL
  );
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE saves (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    rev INTEGER NOT NULL,
    data TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  `,
  // 版本 2 → 3（C3）：异步 PvP 的对战记录。record 是 PvpRecord 的 JSON；defender_seen 为 1 表示防守方已经看过（未读红点）。
  `
  CREATE TABLE battles (
    id INTEGER PRIMARY KEY,
    attacker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    defender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    result TEXT NOT NULL,
    record TEXT NOT NULL,
    defender_seen INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX battles_attacker ON battles(attacker_id, created_at);
  CREATE INDEX battles_defender ON battles(defender_id, created_at);
  `,
  // 版本 3 → 4（C4）：交换请求（status 是 pending / accepted / declined / cancelled / expired / failed，时间都是毫秒）和交付单
  // （payload 是 TradeDelivery 的 JSON；acked_at 为空表示还没确认应用）。
  `
  CREATE TABLE trades (
    id INTEGER PRIMARY KEY,
    from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    give_uid TEXT NOT NULL,
    want_uid TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    resolved_at INTEGER
  );
  CREATE INDEX trades_to ON trades(to_id, status);
  CREATE INDEX trades_from ON trades(from_id, status);
  CREATE TABLE deliveries (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    payload TEXT NOT NULL,
    acked_at INTEGER
  );
  CREATE INDEX deliveries_user ON deliveries(user_id, acked_at);
  `,
  // 版本 4 → 5（C5）：抓到记录（每次上传时从存档的「抓到」事件里收进来，S28），broadcast 为 1 的要广播（S30）；
  // 用户表加抓到水位 catch_watermark（只收比它更新的事件）。at 是存档里的捕捉时间，received_at 是服务器收到的时间（毫秒）。
  `
  CREATE TABLE catches (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    creature_id TEXT NOT NULL,
    shiny INTEGER NOT NULL,
    location TEXT NOT NULL,
    at INTEGER NOT NULL,
    received_at INTEGER NOT NULL,
    broadcast INTEGER NOT NULL
  );
  CREATE INDEX catches_at ON catches(at);
  CREATE INDEX catches_creature ON catches(creature_id, at);
  CREATE INDEX catches_broadcast ON catches(broadcast, id);
  ALTER TABLE users ADD COLUMN catch_watermark INTEGER NOT NULL DEFAULT 0;
  `,
  // 版本 5 → 6（C6）：协作捕捉的求助（S33–S35）。status 是 open / done / expired；时间都是毫秒；
  // traits 是发起人遭遇的个体差异 JSON；helper_id 是帮忙的人（没人帮为空）。
  `
  CREATE TABLE coop_requests (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    creature_id TEXT NOT NULL,
    level INTEGER NOT NULL,
    shiny INTEGER NOT NULL,
    location TEXT NOT NULL,
    traits TEXT NOT NULL,
    encounter_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    status TEXT NOT NULL,
    helper_id INTEGER REFERENCES users(id) ON DELETE SET NULL
  );
  `,
  // 版本 6 → 7（J3）：广播喇叭花（12 文档 2.3）。at 是喇叭花刷出的游戏时间，received_at 是服务器收到的时间（毫秒）。
  `
  CREATE TABLE horns (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    location TEXT NOT NULL,
    at INTEGER NOT NULL,
    received_at INTEGER NOT NULL
  );
  CREATE INDEX horns_user ON horns(user_id, received_at);
  CREATE INDEX horns_at ON horns(at);
  `,
  // 版本 7 → 8：线上事故（全楼一起打的 Boss）。traits 是 Boss 的个体差异 JSON；resolved_at 是血条打空的时刻（没打空为空）；
  // 出战记录里 damage 是算进血条的体力，record 是回放（PvpRecord 的 JSON）。时间都是毫秒。
  `
  CREATE TABLE incidents (
    id INTEGER PRIMARY KEY,
    boss_id TEXT NOT NULL,
    traits TEXT NOT NULL,
    max_hp INTEGER NOT NULL,
    started_at INTEGER NOT NULL,
    ends_at INTEGER NOT NULL,
    resolved_at INTEGER
  );
  CREATE TABLE incident_attacks (
    id INTEGER PRIMARY KEY,
    incident_id INTEGER NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    damage INTEGER NOT NULL,
    record TEXT NOT NULL
  );
  CREATE INDEX incident_attacks_incident ON incident_attacks(incident_id, user_id);
  CREATE INDEX incident_attacks_user ON incident_attacks(user_id, created_at);
  `,
  // 版本 8 → 9（v0.4）：迭代周期（全楼周目标）和贡献流水。
  // iterations.week_start 是周期起点（服务器时区周一 10:00）；settled_at 为空表示还没结算，achieved 结算后才有。
  // iteration_commits 的 ref 是来源记录的编号（catches.id / battles.id / incident_attacks.id）：
  // 同一个人、同一个来源、同一条记录只入账一次（UNIQUE）。created_at 是来源记录发生的时间，不是入账的时间。
  `
  CREATE TABLE iterations (
    id INTEGER PRIMARY KEY,
    week_start INTEGER NOT NULL UNIQUE,
    ends_at INTEGER NOT NULL,
    target INTEGER NOT NULL,
    settled_at INTEGER,
    achieved INTEGER
  );
  CREATE TABLE iteration_commits (
    id INTEGER PRIMARY KEY,
    iteration_id INTEGER NOT NULL REFERENCES iterations(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    amount INTEGER NOT NULL,
    ref INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE (user_id, source, ref)
  );
  CREATE INDEX iteration_commits_iteration ON iteration_commits(iteration_id, user_id);
  CREATE INDEX battles_created ON battles(created_at);
  CREATE INDEX incident_attacks_created ON incident_attacks(created_at);
  `,
  // 版本 9 → 10（v0.5）：值班室（PvE 副本）。一局一行；hp / fallen / buff / offer / choices / lineup 都是 JSON。
  // week_key 是 gameWeek 的周编号；hp_percent 是结算时的剩余体力百分比（周榜用）；finished_at 为空表示还在打。
  // duty_clears 记每个账号首次通过的是第几关（下标），首通奖励只发一次。
  `
  CREATE TABLE duty_runs (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    week_key INTEGER NOT NULL,
    seed INTEGER NOT NULL,
    lineup TEXT NOT NULL,
    hp TEXT NOT NULL,
    fallen TEXT NOT NULL,
    alert_index INTEGER NOT NULL DEFAULT 0,
    pending_choice INTEGER NOT NULL DEFAULT 0,
    buff TEXT,
    offer TEXT NOT NULL,
    choices TEXT NOT NULL,
    status TEXT NOT NULL,
    cleared INTEGER NOT NULL DEFAULT 0,
    rounds INTEGER NOT NULL DEFAULT 0,
    hp_percent INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    finished_at INTEGER
  );
  CREATE INDEX duty_runs_user ON duty_runs(user_id, week_key);
  CREATE INDEX duty_runs_week ON duty_runs(week_key, finished_at);
  CREATE TABLE duty_clears (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tier INTEGER NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (user_id, tier)
  );
  `,
  // 版本 10 → 11（v0.6）：评审台（每日 Code Review 找茬 + 周榜）。prs 是今日 3 张 PR 的状态 JSON。
  `
  CREATE TABLE review_days (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day_key INTEGER NOT NULL,
    week_key INTEGER NOT NULL,
    prs TEXT NOT NULL,
    passed INTEGER NOT NULL DEFAULT 0,
    perfect INTEGER NOT NULL DEFAULT 0,
    bonus_claimed INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, day_key)
  );
  CREATE INDEX review_days_week ON review_days(week_key, passed);
  `,
  // 版本 11 → 12（v0.6）：压测演练场（无限 QPS 波次 + 里程碑首通 + 周榜）。
  `
  CREATE TABLE stress_runs (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day_key INTEGER NOT NULL,
    week_key INTEGER NOT NULL,
    seed INTEGER NOT NULL,
    lineup TEXT NOT NULL,
    hp TEXT NOT NULL,
    fallen TEXT NOT NULL,
    waves INTEGER NOT NULL DEFAULT 0,
    qps INTEGER NOT NULL DEFAULT 0,
    rounds INTEGER NOT NULL DEFAULT 0,
    hp_percent INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    finished_at INTEGER
  );
  CREATE INDEX stress_runs_user_day ON stress_runs(user_id, day_key);
  CREATE INDEX stress_runs_week ON stress_runs(week_key, finished_at);
  CREATE TABLE stress_milestones (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    wave INTEGER NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (user_id, wave)
  );
  `,
];

/**
 * 表结构迁移：按顺序执行还没执行过的迁移，每一步放在一个事务里，执行完把 user_version 更新到这一步。
 * 当前版本记在 PRAGMA user_version 里。返回迁移后的版本；重复调用不重复执行。
 * 数据库版本比迁移表还新（旧程序连上了新库）时直接抛错，不做任何改动。
 */
export function migrateDb(
  db: Database.Database,
  migrations: readonly Migration[] = schemaMigrations,
  now: number,
): number {
  const current = readUserVersion(db);
  if (current > migrations.length) {
    throw new Error(`数据库版本 ${current} 比程序支持的 ${migrations.length} 新，请先升级程序`);
  }
  for (let version = current; version < migrations.length; version++) {
    const migration = migrations[version];
    db.transaction(() => {
      if (typeof migration === 'string') {
        db.exec(migration);
      } else {
        migration(db, now);
      }
      db.pragma(`user_version = ${version + 1}`);
    })();
  }
  return migrations.length;
}

function readUserVersion(db: Database.Database): number {
  const version = db.pragma('user_version', { simple: true });
  if (typeof version !== 'number') {
    throw new Error(`读取 user_version 失败：${String(version)}`);
  }
  return version;
}
