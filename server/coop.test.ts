import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { createManualClock, type ManualClock } from '../src/core/clock';
import type { CoopDelivery } from '../src/core/delivery';
import { createRng } from '../src/core/rng';
import { coopConfig } from '../src/data/coop-config';
import type {
  CoopListResponse,
  CreateCoopResponse,
  JoinCoopResponse,
} from '../src/shared/api';
import { createApp, type App } from './app';
import { migrateDb, openDb, schemaMigrations } from './db';
import type { ApiRequest, ApiResponse } from './http';

const NOW = Date.UTC(2026, 10, 28, 12, 0);

const TRAITS = { indent: 'tab', schedule: 'night', editor: 'Emacs' };

const opened: Database.Database[] = [];

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

function setup() {
  const db = openDb(':memory:');
  opened.push(db);
  migrateDb(db, schemaMigrations, NOW);
  const clock: ManualClock = createManualClock(NOW);
  const app: App = createApp({ db, clock, rng: createRng(1) });
  return { db, clock, app };
}

function request(
  method: string,
  path: string,
  options: { body?: unknown; token?: string } = {},
): ApiRequest {
  return {
    method,
    path,
    query: new URLSearchParams(),
    headers: options.token === undefined ? {} : { authorization: `Bearer ${options.token}` },
    body: options.body,
  };
}

interface Account {
  token: string;
  id: number;
}

async function account(app: App, name: string): Promise<Account> {
  const res = await app.handle(
    request('POST', '/api/register', { body: { name, password: '123456' } }),
  );
  const body = res.body as { token: string; user: { id: number } };
  return { token: body.token, id: body.user.id };
}

/** 发起求助的请求体：在机房遇到了 Lv.18 的死锁双蛇（008）。 */
function startBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    encounterId: 'enc-1',
    creatureId: '008',
    level: 18,
    shiny: false,
    location: 'server-room',
    traits: TRAITS,
    ...overrides,
  };
}

async function start(
  app: App,
  token: string,
  overrides: Record<string, unknown> = {},
): Promise<ApiResponse> {
  return app.handle(request('POST', '/api/coop', { token, body: startBody(overrides) }));
}

async function listCoop(app: App, token: string): Promise<CoopListResponse> {
  const res = await app.handle(request('GET', '/api/coop', { token }));
  return res.body as CoopListResponse;
}

async function join(app: App, token: string, id: number): Promise<ApiResponse> {
  return app.handle(request('POST', `/api/coop/${id}/join`, { token }));
}

/** GET /api/sync 的 coopOpen（别人挂着的、没过期的求助数；没有时为 0）。 */
async function coopOpenOf(app: App, token: string): Promise<number> {
  const res = await app.handle(request('GET', '/api/sync', { token }));
  return (res.body as { coopOpen: number }).coopOpen;
}

function errorCodeOf(res: ApiResponse): string | undefined {
  const body = res.body as { error?: { code?: string } };
  return body.error?.code;
}

function createdOf(res: ApiResponse): number {
  return (res.body as CreateCoopResponse).request.id;
}

describe('协作捕捉：发起和列出（C6，S33）', () => {
  it('发起求助：201，挂着（open）、还有 60 秒；别人的 open 里能看到，自己的 mine 是它', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');

    const res = await start(app, a.token);
    expect(res.status).toBe(201);
    const created = (res.body as CreateCoopResponse).request;
    expect(created).toMatchObject({
      status: 'open',
      owner: { id: a.id, name: '甲' },
      creatureId: '008',
      level: 18,
      shiny: false,
      location: 'server-room',
      helper: null,
      expiresInMs: coopConfig.windowMs,
    });

    const seenByB = await listCoop(app, b.token);
    expect(seenByB.open.map((view) => view.id)).toEqual([created.id]);
    expect(seenByB.mine).toBeNull();

    const seenByA = await listCoop(app, a.token);
    expect(seenByA.open).toEqual([]);
    expect(seenByA.mine?.id).toBe(created.id);
  });

  it('同一个人同时只能挂一个求助：再喊 409 coop_open', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    expect((await start(app, a.token)).status).toBe(201);
    const again = await start(app, a.token);
    expect(again.status).toBe(409);
    expect(errorCodeOf(again)).toBe('coop_open');
  });

  it('不是死锁双蛇的精灵：400 not_coop（编号不存在也是）', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    expect(errorCodeOf(await start(app, a.token, { creatureId: '001' }))).toBe('not_coop');
    expect(errorCodeOf(await start(app, a.token, { creatureId: 'nnn' }))).toBe('not_coop');
  });

  it('请求格式不对：400 bad_request（缺个体差异、等级越界、地点不认识）', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const noTraits = await app.handle(
      request('POST', '/api/coop', { token: a.token, body: { ...startBody(), traits: undefined } }),
    );
    expect(noTraits.status).toBe(400);
    expect(errorCodeOf(noTraits)).toBe('bad_request');
    expect(errorCodeOf(await start(app, a.token, { level: 0 }))).toBe('bad_request');
    expect(errorCodeOf(await start(app, a.token, { location: 'nowhere' }))).toBe('bad_request');
  });

  it('没有登录：401', async () => {
    const { app } = setup();
    expect((await app.handle(request('GET', '/api/coop'))).status).toBe(401);
    expect((await app.handle(request('POST', '/api/coop', { body: startBody() }))).status).toBe(401);
  });
});

describe('协作捕捉：帮忙（C6，S34）', () => {
  it('别人帮忙：求助变成 done、帮忙的人是 helper；两个人各一张交付单，内容正确', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    const id = createdOf(await start(app, a.token));

    const joined = await join(app, b.token, id);
    expect(joined.status).toBe(200);
    const body = joined.body as JoinCoopResponse;
    expect(body.request).toMatchObject({
      id,
      status: 'done',
      helper: { id: b.id, name: '乙' },
      expiresInMs: 0,
    });
    // 帮忙的人那张：没有个体差异、没有遭遇编号，对方是发起人
    expect(body.delivery).toMatchObject({
      kind: 'coop',
      creatureId: '008',
      level: 18,
      shiny: false,
      location: 'server-room',
      traits: null,
      encounterId: null,
      partner: '甲',
    });

    // 发起人那张：带遭遇里的个体差异和遭遇编号，对方是帮忙的人
    const inboxA = (await app.handle(request('GET', '/api/inbox', { token: a.token }))).body as {
      deliveries: CoopDelivery[];
    };
    expect(inboxA.deliveries).toHaveLength(1);
    expect(inboxA.deliveries[0]).toMatchObject({
      kind: 'coop',
      creatureId: '008',
      level: 18,
      traits: TRAITS,
      encounterId: 'enc-1',
      partner: '乙',
    });

    // 帮忙的人的收件箱：就是接口返回的那张
    const inboxB = (await app.handle(request('GET', '/api/inbox', { token: b.token }))).body as {
      deliveries: CoopDelivery[];
    };
    expect(inboxB.deliveries).toEqual([body.delivery]);

    // 两边的 id 不一样（各自确认、各自应用）
    expect(inboxA.deliveries[0].id).not.toBe(body.delivery.id);

    // 求助结束：发起人看到 done，别人的 open 里没有了
    expect((await listCoop(app, a.token)).mine).toMatchObject({ status: 'done', helper: { id: b.id } });
    expect((await listCoop(app, b.token)).open).toEqual([]);
  });

  it('自己不能帮自己：400 self_join；不存在的编号 404；路径不是数字也 404', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const id = createdOf(await start(app, a.token));
    const self = await join(app, a.token, id);
    expect(self.status).toBe(400);
    expect(errorCodeOf(self)).toBe('self_join');
    expect((await join(app, a.token, 9999)).status).toBe(404);
    const junk = await app.handle(request('POST', '/api/coop/abc/join', { token: a.token }));
    expect(junk.status).toBe(404);
  });

  it('第二个人来晚了：409 coop_closed，只有第一个帮忙的人拿到交付单', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    const c = await account(app, '丙');
    const id = createdOf(await start(app, a.token));
    expect((await join(app, b.token, id)).status).toBe(200);

    const late = await join(app, c.token, id);
    expect(late.status).toBe(409);
    expect(errorCodeOf(late)).toBe('coop_closed');
    const inboxC = (await app.handle(request('GET', '/api/inbox', { token: c.token }))).body as {
      deliveries: unknown[];
    };
    expect(inboxC.deliveries).toEqual([]);
  });

  it('同一个人对同一条求助再点一次：也是 409 coop_closed（已经结束）', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    const id = createdOf(await start(app, a.token));
    expect((await join(app, b.token, id)).status).toBe(200);
    expect(errorCodeOf(await join(app, b.token, id))).toBe('coop_closed');
  });
});

describe('协作捕捉：过期和再喊（C6，S35）', () => {
  it('60 秒内能帮，满 60 秒就过期：别人看不到、帮不了（409 coop_closed），自己的 mine 是 expired', async () => {
    const { app, clock } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    const id = createdOf(await start(app, a.token));

    clock.advance(coopConfig.windowMs - 1);
    const almost = await listCoop(app, b.token);
    expect(almost.open).toHaveLength(1);
    expect(almost.open[0].expiresInMs).toBe(1);

    clock.advance(1);
    expect((await listCoop(app, b.token)).open).toEqual([]);
    expect((await listCoop(app, a.token)).mine).toMatchObject({ id, status: 'expired', expiresInMs: 0 });
    const late = await join(app, b.token, id);
    expect(late.status).toBe(409);
    expect(errorCodeOf(late)).toBe('coop_closed');
  });

  it('过期后可以再喊一次（201），之前那条不再算挂着的', async () => {
    const { app, clock } = setup();
    const a = await account(app, '甲');
    await start(app, a.token);
    clock.advance(coopConfig.windowMs);
    const again = await start(app, a.token);
    expect(again.status).toBe(201);
    expect((await listCoop(app, a.token)).mine?.status).toBe('open');
  });

  it('求助结束后（被帮了）也可以再喊（201）', async () => {
    const { app } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    const id = createdOf(await start(app, a.token));
    expect((await join(app, b.token, id)).status).toBe(200);
    expect((await start(app, a.token)).status).toBe(201);
  });
});

describe('协作捕捉：同步里的 coopOpen（C6，S33）', () => {
  it('只算别人挂着的、没过期的：发起人自己看到 0，别人看到 1；帮了或过期以后归零', async () => {
    const { app, clock } = setup();
    const a = await account(app, '甲');
    const b = await account(app, '乙');
    expect(await coopOpenOf(app, b.token)).toBe(0);

    const id = createdOf(await start(app, a.token));
    expect(await coopOpenOf(app, b.token)).toBe(1);
    expect(await coopOpenOf(app, a.token)).toBe(0);

    await join(app, b.token, id);
    expect(await coopOpenOf(app, b.token)).toBe(0);

    const c = await account(app, '丙');
    await start(app, c.token);
    clock.advance(coopConfig.windowMs);
    expect(await coopOpenOf(app, b.token)).toBe(0);
  });
});
