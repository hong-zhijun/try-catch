import type { Clock } from '../src/core/clock';
import { APP_VERSION } from './config';
import type { Router } from './http';

export interface HealthDeps {
  clock: Clock;
}

/** GET /api/health：版本号和服务器当前时间，用来确认服务是否活着。 */
export function registerHealthRoutes(router: Router, deps: HealthDeps): void {
  router.add('GET', '/api/health', () => ({
    status: 200,
    body: { ok: true, version: APP_VERSION, now: deps.clock.now() },
  }));
}
