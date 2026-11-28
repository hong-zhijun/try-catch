import { mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import type { Clock } from '../src/core/clock';
import { serverConfig } from './config';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const BACKUP_FILE = /^try-catch-.*\.db$/;

/** 下一次备份的时间：服务器时区（utcOffsetMinutes）下、晚于 now 的最近一个 hour:00。 */
export function nextBackupAt(now: number, hour: number, utcOffsetMinutes: number): number {
  const offset = utcOffsetMinutes * MINUTE_MS;
  // 服务器本地时间 = now + 偏移：先取本地当天零点，加上 hour 小时，再换回真正的时间戳
  const localDayStart = Math.floor((now + offset) / DAY_MS) * DAY_MS;
  let at = localDayStart + hour * HOUR_MS - offset;
  if (at <= now) at += DAY_MS;
  return at;
}

/** 备份文件名：try-catch-YYYYMMDD.db，日期按服务器时区。 */
export function backupFileName(now: number, utcOffsetMinutes: number): string {
  const local = new Date(now + utcOffsetMinutes * MINUTE_MS);
  const year = String(local.getUTCFullYear()).padStart(4, '0');
  const month = String(local.getUTCMonth() + 1).padStart(2, '0');
  const day = String(local.getUTCDate()).padStart(2, '0');
  return `try-catch-${year}${month}${day}.db`;
}

/** 删掉 dir 里多出来的备份（按文件名排序，只保留最新 keep 份；只处理 try-catch-*.db）。 */
export function pruneBackups(dir: string, keep: number): void {
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && BACKUP_FILE.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  for (const name of names.slice(0, Math.max(0, names.length - keep))) {
    unlinkSync(join(dir, name));
  }
}

/** 立刻备份一次：db.backup 写到 dir，然后 prune。返回备份文件路径。 */
export async function runBackup(db: Database.Database, dir: string, now: number): Promise<string> {
  // TODO(规则待定): 文件名只按日期，同一天再备份一次（手动 backup）会覆盖当天已有的备份文件
  mkdirSync(dir, { recursive: true });
  const file = join(dir, backupFileName(now, serverConfig.utcOffsetMinutes));
  await db.backup(file);
  pruneBackups(dir, serverConfig.backupKeep);
  return file;
}

/** 按 nextBackupAt 用 setTimeout 排下一次，每次跑完再排下一次；返回取消函数。时间只从 clock 取。 */
export function scheduleDailyBackup(db: Database.Database, dir: string, clock: Clock): () => void {
  // TODO(规则待定): 服务器启动时如果已经过了当天的备份时刻，目前不补做，等下一次（第二天 04:00）
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const schedule = (): void => {
    if (stopped) return;
    const now = clock.now();
    const at = nextBackupAt(now, serverConfig.backupHour, serverConfig.utcOffsetMinutes);
    timer = setTimeout(() => {
      if (stopped) return;
      if (clock.now() < at) {
        // 定时器比时钟早到了一点点，重新排
        schedule();
        return;
      }
      runBackup(db, dir, clock.now())
        .then((file) => {
          console.log(`每日备份完成：${file}`);
        })
        .catch((error: unknown) => {
          console.error('每日备份失败', error);
        })
        .finally(schedule);
    }, at - now);
  };

  schedule();
  return () => {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
  };
}
