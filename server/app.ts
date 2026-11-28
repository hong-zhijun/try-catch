import type Database from 'better-sqlite3';
import type { Clock } from '../src/core/clock';
import type { Rng } from '../src/core/rng';
import { registerHealthRoutes } from './health';
import { createRouter, type ApiRequest, type ApiResponse } from './http';

export interface AppDeps {
  db: Database.Database; // better-sqlite3
  clock: Clock; // src/core/clock.ts
  rng: Rng; // src/core/rng.ts
}

export interface App {
  handle(req: ApiRequest): Promise<ApiResponse>;
}

/**
 * 创建应用，注册所有 /api 路由。以后每个里程碑按功能另建文件，
 * 导出 registerXxxRoutes(router, deps)，在这里调用。
 */
export function createApp(deps: AppDeps): App {
  const router = createRouter();
  registerHealthRoutes(router, deps);
  return {
    handle: (req) => router.handle(req),
  };
}
