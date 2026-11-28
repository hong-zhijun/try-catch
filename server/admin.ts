import type Database from 'better-sqlite3';
import { createSystemClock, type Clock } from '../src/core/clock';
import { deleteUser, listUsers, resetPassword } from './accounts';
import { runBackup } from './backup';
import { readEnv, serverConfig, withDevDefaults, type ServerEnv } from './config';
import { migrateDb, openDb, schemaMigrations } from './db';

// 运维命令入口。生产：npm run admin -- <命令>；开发：npm run admin:dev -- <命令>。

interface AdminContext {
  db: Database.Database;
  env: ServerEnv;
  clock: Clock;
}

/** 命令返回的退出码；不返回（void）按 0 处理。 */
type AdminResult = number | void;

interface AdminCommand {
  summary: string; // 用法里显示的一句话说明
  /** args 是命令名后面的参数（已去掉 --dev）。 */
  run(ctx: AdminContext, args: readonly string[]): AdminResult | Promise<AdminResult>;
}

/** 命令名 → 处理函数。以后加命令在这里加一行。 */
const commands = new Map<string, AdminCommand>([
  ['info', { summary: '查看数据库路径、表结构版本、创建时间', run: showInfo }],
  ['backup', { summary: '立刻备份一次，打印备份文件路径', run: backupNow }],
  [
    'list-users',
    { summary: '列出用户：编号、用户名、注册时间、最后在线、存档版本、收藏数量', run: listAll },
  ],
  [
    'reset-password',
    {
      summary: '重置某人的密码：reset-password <用户名> <新密码>（所有设备重新登录）',
      run: resetPw,
    },
  ],
  ['delete-user', { summary: '删除用户及其存档：delete-user <用户名> --yes', run: removeUser }],
]);

function showInfo({ db, env }: AdminContext): void {
  const created = db
    .prepare<[], { value: string }>("SELECT value FROM server_meta WHERE key = 'created_at'")
    .get();
  console.log(`数据库：${env.dbPath}`);
  console.log(`表结构版本：${String(db.pragma('user_version', { simple: true }))}`);
  console.log(`创建时间：${created === undefined ? '未知' : formatRawMs(created.value)}`);
}

async function backupNow({ db, env, clock }: AdminContext): Promise<void> {
  console.log(await runBackup(db, env.backupDir, clock.now()));
}

function listAll({ db }: AdminContext): void {
  const users = listUsers(db);
  if (users.length === 0) {
    console.log('还没有用户');
    return;
  }
  const rows = users.map((user) => [
    String(user.id),
    user.name,
    formatMs(user.createdAt),
    formatMs(user.lastSeenAt),
    user.rev === null ? '—' : String(user.rev),
    user.collectionSize === null ? '—' : String(user.collectionSize),
  ]);
  console.log(formatTable(['编号', '用户名', '注册时间', '最后在线', '存档版本', '收藏'], rows));
}

function resetPw({ db }: AdminContext, args: readonly string[]): AdminResult {
  const [name, password] = args;
  if (name === undefined || password === undefined) {
    console.error('用法：reset-password <用户名> <新密码>');
    return 1;
  }
  resetPassword(db, name, password);
  console.log(`已重置「${name}」的密码，他所有设备都需要重新登录`);
  return;
}

function removeUser({ db }: AdminContext, args: readonly string[]): AdminResult {
  const name = args.find((arg) => arg !== '--yes');
  if (name === undefined) {
    console.error('用法：delete-user <用户名> --yes');
    return 1;
  }
  if (!args.includes('--yes')) {
    console.error(`将删除用户「${name}」及其存档，确认请加 --yes`);
    return 1;
  }
  deleteUser(db, name);
  console.log(`已删除用户「${name}」及其存档`);
  return;
}

/** info 命令用：保持 C1 的样子，原始毫秒后面跟 ISO 时间。 */
function formatRawMs(value: string): string {
  const date = new Date(Number(value));
  return Number.isNaN(date.getTime()) ? value : `${value}（${date.toISOString()}）`;
}

function formatMs(value: number | string): string {
  const ms = Number(value);
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }
  // 按服务器时区（UTC+8）显示；ISO 字符串形如 2026-11-28T12:00:00.000Z，取前 16 位
  const local = new Date(ms + serverConfig.utcOffsetMinutes * 60 * 1000);
  return local.toISOString().slice(0, 16).replace('T', ' ');
}

/** 按显示宽度对齐（中文按两个宽度算）。 */
function formatTable(header: string[], rows: string[][]): string {
  const all = [header, ...rows];
  const widths = header.map((_, column) =>
    Math.max(...all.map((row) => displayWidth(row[column]))),
  );
  return all
    .map((row) =>
      row
        .map((cell, column) => cell + ' '.repeat(widths[column] - displayWidth(cell)))
        .join('  ')
        .trimEnd(),
    )
    .join('\n');
}

function displayWidth(text: string): number {
  let width = 0;
  for (const char of text) {
    width += char.charCodeAt(0) > 0xff ? 2 : 1;
  }
  return width;
}

function usage(): string {
  const lines = ['用法：npm run admin -- <命令>（开发用 npm run admin:dev -- <命令>）', '命令：'];
  for (const [name, command] of commands) {
    lines.push(`  ${name.padEnd(15)}${command.summary}`);
  }
  return lines.join('\n');
}

async function main(argv: readonly string[]): Promise<number> {
  const dev = argv.includes('--dev');
  const rest = argv.filter((arg) => arg !== '--dev');
  const [name, ...args] = rest;
  const command = name === undefined ? undefined : commands.get(name);
  if (command === undefined) {
    console.error(usage());
    return 1;
  }

  const clock = createSystemClock();
  const env = readEnv(dev ? withDevDefaults(process.env) : process.env);
  const db = openDb(env.dbPath);
  try {
    migrateDb(db, schemaMigrations, clock.now());
    const code = await command.run({ db, env, clock }, args);
    return typeof code === 'number' ? code : 0;
  } finally {
    db.close();
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    // 命令里的业务错误（例如找不到用户）只打一行说明；其他意外错误打完整堆栈
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  },
);
