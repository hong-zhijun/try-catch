import { afterEach, describe, expect, it } from 'vitest';
import { createManualClock } from '../src/core/clock';
import { createRng } from '../src/core/rng';
import { createApp } from './app';
import { migrateDb, openDb, schemaMigrations } from './db';
import type Database from 'better-sqlite3';
import type { ApiRequest } from './http';

const opened: Database.Database[] = [];

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

function request(method: string, path: string): ApiRequest {
  return { method, path, query: new URLSearchParams(), headers: {}, body: undefined };
}

describe('createApp', () => {
  it('GET /api/health 返回版本号和时钟时间', async () => {
    const db = openDb(':memory:');
    opened.push(db);
    migrateDb(db, schemaMigrations, 0);
    const clock = createManualClock(1_764_300_000_000);
    const app = createApp({ db, clock, rng: createRng(1) });

    expect(await app.handle(request('GET', '/api/health'))).toEqual({
      status: 200,
      body: { ok: true, version: '0.3.0', now: 1_764_300_000_000 },
    });

    clock.advance(60_000);
    expect(await app.handle(request('GET', '/api/health'))).toEqual({
      status: 200,
      body: { ok: true, version: '0.3.0', now: 1_764_300_060_000 },
    });
  });

  it('未注册的路径返回 404', async () => {
    const db = openDb(':memory:');
    opened.push(db);
    const app = createApp({ db, clock: createManualClock(0), rng: createRng(1) });
    expect((await app.handle(request('GET', '/api/nope'))).status).toBe(404);
  });
});
