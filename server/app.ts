import type Database from 'better-sqlite3';
import type { Clock } from '../src/core/clock';
import type { Rng } from '../src/core/rng';
import { registerAccountRoutes } from './accounts';
import { registerCoopRoutes } from './coop';
import { registerDutyRoutes } from './duty';
import { registerHornRoutes } from './horns';
import { registerIncidentRoutes } from './incidents';
import { registerIterationRoutes } from './iterations';
import { registerPlayerRoutes } from './players';
import { registerPvpRoutes } from './pvp';
import { registerHealthRoutes } from './health';
import { createRouter, type ApiRequest, type ApiResponse } from './http';
import { registerReviewRoutes } from './review';
import { registerSaveRoutes } from './saves';
import { registerSocialRoutes } from './social';
import { registerStressRoutes } from './stress';
import { registerTradeRoutes } from './trades';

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
  registerAccountRoutes(router, deps);
  registerSaveRoutes(router, deps);
  registerPlayerRoutes(router, deps);
  registerPvpRoutes(router, deps);
  registerTradeRoutes(router, deps);
  registerSocialRoutes(router, deps);
  registerCoopRoutes(router, deps);
  registerHornRoutes(router, deps);
  registerIncidentRoutes(router, deps);
  registerIterationRoutes(router, deps);
  registerDutyRoutes(router, deps);
  registerReviewRoutes(router, deps);
  registerStressRoutes(router, deps);
  return {
    handle: (req) => router.handle(req),
  };
}
