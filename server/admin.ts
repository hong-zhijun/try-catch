import type Database from 'better-sqlite3';
import { createSystemClock, type Clock } from '../src/core/clock';
import { runBackup } from './backup';
import { readEnv, withDevDefaults, type ServerEnv } from './config';
import { migrateDb, openDb, schemaMigrations } from './db';

// 运维命令入口。生产：npm run admin -- <命令>；开发：npm run admin:dev -- <命令>。

interface AdminContext {
  db: Database.Database;
  env: ServerEnv;
  clock: Clock;
}

interface AdminCommand {
  summary: string; // 用法里显示的一句话说明
  run(ctx: AdminContext): void | Promise<void>;
}

/** 命令名 → 处理函数。C2 起在这里加用户相关的命令（列出用户、重置密码、删除用户）。 */
const commands = new Map<string, AdminCommand>([
  ['info', { summary: '查看数据库路径、表结构版本、创建时间', run: showInfo }],
  ['backup', { summary: '立刻备份一次，打印备份文件路径', run: backupNow }],
]);

function showInfo({ db, env }: AdminContext): void {
  const created = db
    .prepare<[], { value: string }>("SELECT value FROM server_meta WHERE key = 'created_at'")
    .get();
  console.log(`数据库：${env.dbPath}`);
  console.log(`表结构版本：${String(db.pragma('user_version', { simple: true }))}`);
  console.log(`创建时间：${created === undefined ? '未知' : formatMs(created.value)}`);
}

async function backupNow({ db, env, clock }: AdminContext): Promise<void> {
  console.log(await runBackup(db, env.backupDir, clock.now()));
}

function formatMs(value: string): string {
  const date = new Date(Number(value));
  return Number.isNaN(date.getTime()) ? value : `${value}（${date.toISOString()}）`;
}

function usage(): string {
  const lines = ['用法：npm run admin -- <命令>（开发用 npm run admin:dev -- <命令>）', '命令：'];
  for (const [name, command] of commands) {
    lines.push(`  ${name.padEnd(8)}${command.summary}`);
  }
  return lines.join('\n');
}

async function main(argv: readonly string[]): Promise<number> {
  const dev = argv.includes('--dev');
  const name = argv.find((arg) => arg !== '--dev');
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
    await command.run({ db, env, clock });
    return 0;
  } finally {
    db.close();
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  },
);
