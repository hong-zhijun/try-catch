import { createSystemClock } from '../src/core/clock';
import { createRng } from '../src/core/rng';
import { createApp } from './app';
import { scheduleDailyBackup } from './backup';
import { APP_VERSION, readEnv, serverConfig, withDevDefaults } from './config';
import { migrateDb, openDb, schemaMigrations } from './db';
import { createNodeServer } from './node-server';

// 生产：npm start。开发：npm run dev:server（带 --dev：数据库 data/dev.db，不提供静态文件）。
const dev = process.argv.includes('--dev');
const env = readEnv(dev ? withDevDefaults(process.env) : process.env);
const clock = createSystemClock();

const db = openDb(env.dbPath);
migrateDb(db, schemaMigrations, clock.now());

const app = createApp({ db, clock, rng: createRng() });
const server = createNodeServer(app, {
  staticDir: env.staticDir,
  maxBodyBytes: serverConfig.maxBodyBytes,
});
const stopBackup = scheduleDailyBackup(db, env.backupDir, clock);

const onListening = (): void => {
  console.log(
    `try-catch server v${APP_VERSION} listening on ${env.host ?? ''}:${env.port} (db: ${env.dbPath}, static: ${env.staticDir ?? '无'})`,
  );
};
// HOST 没设置时监听所有网卡（同以前）；设了就只监听那个地址
if (env.host === null) {
  server.listen(env.port, onListening);
} else {
  server.listen(env.port, env.host, onListening);
}

// 收到 SIGINT / SIGTERM：关闭 HTTP 服务、取消备份定时器、关闭数据库，再退出。
let stopping = false;
const shutdown = (): void => {
  if (stopping) return;
  stopping = true;
  stopBackup();
  server.close(() => {
    db.close();
    process.exit(0);
  });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
