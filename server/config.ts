/**
 * 服务端配置。业务数字（时区、备份时刻、保留份数、请求体上限）都写在这里，
 * 规则见 docs/06-v0.3-decisions.md 的 S7、S8、S15。
 */

export const APP_VERSION = '0.6.0';

export const serverConfig = {
  /** 服务器时区相对 UTC 的分钟数（S7），「每天」「每周」都按它算。默认 UTC+8。 */
  utcOffsetMinutes: 480,
  /** 每日备份的时刻（服务器时区的小时，S8）。 */
  backupHour: 4,
  /** 保留最近几份备份（S8）。 */
  backupKeep: 7,
  /** 请求体上限（字节），存档最大 2 MB（S15），留一点余量。 */
  maxBodyBytes: 2.5 * 1024 * 1024,
  /** 存档上限（字节，S15）：存档 JSON 超过这个大小返回 413。 */
  maxSaveBytes: 2 * 1024 * 1024,
  /** 最后在线时间的写入间隔（毫秒）：距上次写入不到这么久就不写数据库（requireUser）。 */
  lastSeenWriteMs: 10 * 60 * 1000,
  /** 异步 PvP（C3，S20）：每人每天最多发起几次挑战；同一个对手每天最多几次；收件箱最多列出最近几场。 */
  pvp: {
    dailyChallenges: 10,
    dailyPerOpponent: 3,
    listLimit: 30,
  },
  /**
   * 交换（C4，S23、S24）：请求多久没回应就自动取消（毫秒）；每人同时最多挂几个发出的请求；
   * 已经结束的请求在收件箱里保留最近几天（recentDays）。
   */
  trade: {
    expireMs: 24 * 60 * 60 * 1000,
    maxPendingOutgoing: 5,
    recentDays: 7,
  },
  /**
   * 社交（C5，S28–S31）：稀有广播的稀有度（ERROR、FATAL）；只广播捕捉时间在收到前这么久以内的（毫秒）；
   * 广播列表最多几条。客户端的显示条数（src/shared/api.ts 的 BROADCAST_LIST）要和这里一致。
   */
  social: {
    broadcastRarities: ['error', 'fatal'],
    broadcastMaxAgeMs: 60 * 60 * 1000,
    broadcastList: 10,
  },
} as const;

export interface ServerEnv {
  port: number; // PORT，默认 8790
  /** HOST：监听的地址，默认 null（所有网卡）；服务器上设为 127.0.0.1，只让本机的 nginx 访问。 */
  host: string | null;
  dbPath: string; // DB_PATH，默认 data/try-catch.db
  staticDir: string | null; // STATIC_DIR，默认 dist；设为空字符串时为 null（不提供静态文件）
  backupDir: string; // BACKUP_DIR，默认 data/backups
}

/** 从环境变量读配置；PORT 不是 1–65535 的整数时抛错。参数是 process.env，测试里传普通对象。变量没设置时用默认值。 */
export function readEnv(env: Record<string, string | undefined>): ServerEnv {
  // TODO(规则待定): PORT、DB_PATH、BACKUP_DIR 设成空字符串时按「没设置」处理（STATIC_DIR 的空字符串有专门含义）
  return {
    port: parsePort(nonEmpty(env.PORT)),
    host: nonEmpty(env.HOST) ?? null,
    dbPath: nonEmpty(env.DB_PATH) ?? 'data/try-catch.db',
    staticDir: staticDirFrom(env.STATIC_DIR),
    backupDir: nonEmpty(env.BACKUP_DIR) ?? 'data/backups',
  };
}

/**
 * --dev 模式的默认值：数据库用 data/dev.db，不提供静态文件（页面由 Vite 提供）。
 * 环境变量里已经设置的值优先。由 main.ts、admin.ts 在带 --dev 时调用，再交给 readEnv。
 */
export function withDevDefaults(
  env: Record<string, string | undefined>,
): Record<string, string | undefined> {
  return {
    ...env,
    DB_PATH: nonEmpty(env.DB_PATH) ?? 'data/dev.db',
    STATIC_DIR: env.STATIC_DIR === undefined ? '' : env.STATIC_DIR,
  };
}

function nonEmpty(value: string | undefined): string | undefined {
  return value === undefined || value === '' ? undefined : value;
}

function parsePort(raw: string | undefined): number {
  if (raw === undefined) return 8790;
  const port = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!(port >= 1 && port <= 65535)) {
    throw new RangeError(`PORT 必须是 1–65535 的整数，收到 ${raw}`);
  }
  return port;
}

function staticDirFrom(raw: string | undefined): string | null {
  if (raw === undefined) return 'dist';
  return raw === '' ? null : raw;
}
