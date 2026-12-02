import { describe, expect, it, vi } from 'vitest';
import { defaultLoadout, skillsKnownAt } from '../core/stats';
import {
  ApiError,
  asConflictBody,
  createApiClient,
  isUnreachable,
  NetworkError,
  type FetchLike,
} from './api';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('createApiClient', () => {
  it('带上令牌和 JSON 请求体，走同源路径', async () => {
    const fetch = vi.fn<FetchLike>(async () =>
      jsonResponse(200, { token: 't', user: { id: 1, name: '甲' } }),
    );
    const api = createApiClient({ getToken: () => 'abc', fetch });

    const res = await api.login({ name: '甲', password: '123456' });

    expect(res).toEqual({ token: 't', user: { id: 1, name: '甲' } });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('/api/login');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({
      Authorization: 'Bearer abc',
      'Content-Type': 'application/json',
    });
    expect(init?.body).toBe(JSON.stringify({ name: '甲', password: '123456' }));
  });

  it('没有令牌时不带 Authorization 头；baseUrl 加在前面', async () => {
    const fetch = vi.fn<FetchLike>(async () => jsonResponse(200, { rev: 0, save: null }));
    const api = createApiClient({ getToken: () => null, fetch, baseUrl: 'http://x.test' });

    await api.getSave();

    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('http://x.test/api/save');
    expect(init?.headers).toEqual({});
  });

  it('非 2xx 抛 ApiError，code 和 message 取自服务器的错误体', async () => {
    const fetch = vi.fn<FetchLike>(async () =>
      jsonResponse(409, { error: { code: 'name_taken', message: '这个用户名已经有人用了' } }),
    );
    const api = createApiClient({ getToken: () => null, fetch });

    const error: unknown = await api.register({ name: '甲', password: '123456' }).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    if (error instanceof ApiError) {
      expect(error.status).toBe(409);
      expect(error.code).toBe('name_taken');
      expect(error.message).toBe('这个用户名已经有人用了');
    }
  });

  it('错误体不认识时 code 为 http_<状态码>，message 为「服务器出错了」', async () => {
    const fetch = vi.fn<FetchLike>(async () => new Response('oops', { status: 500 }));
    const api = createApiClient({ getToken: () => null, fetch });

    const error: unknown = await api.me().catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    if (error instanceof ApiError) {
      expect(error.code).toBe('http_500');
      expect(error.message).toBe('服务器出错了');
    }
  });

  it('fetch 抛错（网络不通、超时）转成 NetworkError', async () => {
    const fetch = vi.fn<FetchLike>(async () => {
      throw new TypeError('Failed to fetch');
    });
    const api = createApiClient({ getToken: () => null, fetch });

    const error: unknown = await api.sync().catch((e) => e);
    expect(error).toBeInstanceOf(NetworkError);
    if (error instanceof NetworkError) {
      expect(error.message).toBe('连不上服务器，稍后再试');
    }
  });

  it('2xx 但内容不对：抛 bad_response', async () => {
    const fetch = vi.fn<FetchLike>(async () => jsonResponse(200, { rev: 'x' }));
    const api = createApiClient({ getToken: () => null, fetch });

    const error: unknown = await api.getSave().catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    if (error instanceof ApiError) {
      expect(error.code).toBe('bad_response');
    }
  });

  it('putSave、sync、me 的响应按类型收窄后返回', async () => {
    const fetch = vi
      .fn<FetchLike>()
      .mockResolvedValueOnce(jsonResponse(200, { rev: 4 }))
      .mockResolvedValueOnce(jsonResponse(200, { rev: 4, appVersion: '0.3.0', saveVersion: 4 }))
      .mockResolvedValueOnce(jsonResponse(200, { user: { id: 2, name: '乙' } }));
    const api = createApiClient({ getToken: () => 'x', fetch });

    expect(await api.putSave({ baseRev: 3, save: {} })).toEqual({ rev: 4 });
    expect(await api.sync()).toEqual({ rev: 4, appVersion: '0.3.0', saveVersion: 4 });
    expect(await api.me()).toEqual({ id: 2, name: '乙' });
  });
});

describe('asConflictBody', () => {
  it('认得 409 的错误体：带 error、rev、save', () => {
    const body = {
      error: { code: 'conflict', message: '存档已经在另一台设备更新过了' },
      rev: 5,
      save: { version: 4 },
    };
    expect(asConflictBody(body)).toEqual(body);
  });

  it('缺字段或不是对象返回 null', () => {
    expect(asConflictBody(undefined)).toBeNull();
    expect(asConflictBody({ error: { code: 'conflict', message: 'x' } })).toBeNull();
    expect(asConflictBody({ error: { code: 'conflict', message: 'x' }, rev: 1 })).toBeNull();
  });
});

describe('isUnreachable', () => {
  it('网络不通，以及反向代理在后端没起来时返回的 502 / 503 / 504 算连不上', async () => {
    expect(isUnreachable(new NetworkError())).toBe(true);
    for (const status of [502, 503, 504]) {
      const fetch = vi.fn<FetchLike>(async () => new Response('Bad Gateway', { status }));
      const api = createApiClient({ getToken: () => null, fetch });
      const error: unknown = await api.sync().catch((e) => e);
      expect(error, String(status)).toBeInstanceOf(ApiError);
      expect(isUnreachable(error), String(status)).toBe(true);
    }
  });

  it('服务器自己返回的错误（有错误体）不算连不上，500 也不算', () => {
    expect(isUnreachable(new ApiError(409, 'name_taken', '这个用户名已经有人用了'))).toBe(false);
    expect(isUnreachable(new ApiError(500, 'internal', '服务器出错了'))).toBe(false);
    expect(isUnreachable(new ApiError(500, 'http_500', '服务器出错了'))).toBe(false);
    expect(isUnreachable(new Error('其他'))).toBe(false);
  });
});

describe('createApiClient：C3 的同事、战报接口', () => {
  const record = { startedAt: 1, turns: 1, result: 'attacker', attacker: [], defender: [], steps: [] };
  const summary = {
    id: 5,
    at: 100,
    attacker: { id: 2, name: '乙' },
    defender: { id: 1, name: '甲' },
    result: 'draw',
    unread: true,
  };
  const fighter = {
    uid: 'aaaaaaaaaaaa',
    creatureId: '001',
    level: 5,
    stage: 'alpha',
    shiny: false,
    maxHp: 20,
  };

  it('players()：解析同事列表，防守队的每只都要完整', async () => {
    const badges = { qa: 1, ops: 0, pm: 0, architect: 0, cto: 0 };
    const body = {
      players: [{ id: 2, name: '乙', caught: 3, defense: [fighter], challengesLeftVs: 3, badges }],
      challengesLeft: 10,
    };
    const api = createApiClient({ getToken: () => 't', fetch: vi.fn<FetchLike>(async () => jsonResponse(200, body)) });
    expect(await api.players()).toEqual(body);

    const broken = { ...body, players: [{ ...body.players[0], defense: [{ uid: 'x' }] }] };
    const bad = createApiClient({ getToken: () => 't', fetch: vi.fn<FetchLike>(async () => jsonResponse(200, broken)) });
    await expect(bad.players()).rejects.toMatchObject({ code: 'bad_response' });

    // 道馆徽章（G21）：缺了、或者等级不是 0–3 的整数，都是坏响应
    const noBadges = { ...body, players: [{ ...body.players[0], badges: { qa: 1 } }] };
    const missing = createApiClient({
      getToken: () => 't',
      fetch: vi.fn<FetchLike>(async () => jsonResponse(200, noBadges)),
    });
    await expect(missing.players()).rejects.toMatchObject({ code: 'bad_response' });
    const outOfRange = {
      ...body,
      players: [{ ...body.players[0], badges: { ...badges, cto: 4 } }],
    };
    const high = createApiClient({
      getToken: () => 't',
      fetch: vi.fn<FetchLike>(async () => jsonResponse(200, outOfRange)),
    });
    await expect(high.players()).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('challenge()：201 返回战报详情；次数用完时抛 429 的 ApiError', async () => {
    const detail = { battle: { ...summary, record } };
    const fetch = vi.fn<FetchLike>(async () => jsonResponse(201, detail));
    const api = createApiClient({ getToken: () => 't', fetch });
    expect(await api.challenge(2)).toEqual({ ...summary, record });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('/api/challenges');
    expect(init?.body).toBe(JSON.stringify({ defenderId: 2 }));

    const limited = createApiClient({
      getToken: () => 't',
      fetch: vi.fn<FetchLike>(async () =>
        jsonResponse(429, { error: { code: 'daily_limit', message: '今天的挑战次数用完了' } }),
      ),
    });
    await expect(limited.challenge(2)).rejects.toMatchObject({
      status: 429,
      code: 'daily_limit',
      message: '今天的挑战次数用完了',
    });
  });

  it('battles() 返回列表；battle(id) 走 /api/battles/:id；markBattleSeen 走 POST', async () => {
    const fetch = vi.fn<FetchLike>(async (input) =>
      input.endsWith('/seen')
        ? jsonResponse(200, { ok: true })
        : input === '/api/battles'
          ? jsonResponse(200, { battles: [summary] })
          : jsonResponse(200, { battle: { ...summary, record } }),
    );
    const api = createApiClient({ getToken: () => 't', fetch });
    expect(await api.battles()).toEqual([summary]);
    expect(await api.battle(5)).toEqual({ ...summary, record });
    await api.markBattleSeen(5);
    expect(fetch.mock.calls.map((call) => [call[0], call[1]?.method])).toEqual([
      ['/api/battles', 'GET'],
      ['/api/battles/5', 'GET'],
      ['/api/battles/5/seen', 'POST'],
    ]);
  });

  it('sync() 的 unreadBattles：有就带上，老服务端没有就是 undefined', async () => {
    const withField = createApiClient({
      getToken: () => 't',
      fetch: vi.fn<FetchLike>(async () =>
        jsonResponse(200, { rev: 1, appVersion: '0.3.0', saveVersion: 5, unreadBattles: 2 }),
      ),
    });
    expect((await withField.sync()).unreadBattles).toBe(2);
    const without = createApiClient({
      getToken: () => 't',
      fetch: vi.fn<FetchLike>(async () => jsonResponse(200, { rev: 1, appVersion: '0.3.0', saveVersion: 5 })),
    });
    expect((await without.sync()).unreadBattles).toBeUndefined();
  });
});

describe('createApiClient：C4 的交换、收件箱接口', () => {
  const individual = {
    uid: 'aaaaaaaaaaaa',
    creatureId: '013',
    level: 40,
    stage: 'alpha',
    shiny: false,
    traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
  };
  const view = {
    id: 3,
    from: { id: 1, name: '甲' },
    to: { id: 2, name: '乙' },
    give: individual,
    want: null,
    status: 'pending',
    createdAt: 100,
    expiresAt: 100 + 86_400_000,
    resolvedAt: null,
  };
  const delivery = {
    id: 'd1',
    kind: 'trade',
    at: 100,
    remove: 'bbbbbbbbbbbb',
    add: {
      uid: 'aaaaaaaaaaaa',
      creatureId: '013',
      level: 40,
      exp: 0,
      stage: 'alpha',
      traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
      shiny: false,
      caughtAt: 1,
      location: 'workspace',
      reviewed: false,
      learned: skillsKnownAt('013', 40),
      loadout: defaultLoadout('013', 40),
    },
    from: '甲',
  };

  it('sync() 带上 pendingTrades、deliveries、locked，老服务端没有就是 undefined', async () => {
    const api = createApiClient({
      getToken: () => 't',
      fetch: vi.fn<FetchLike>(async () =>
        jsonResponse(200, {
          rev: 1,
          appVersion: '0.3.0',
          saveVersion: 6,
          pendingTrades: 1,
          deliveries: 2,
          locked: ['aaaaaaaaaaaa'],
        }),
      ),
    });
    expect(await api.sync()).toMatchObject({ pendingTrades: 1, deliveries: 2, locked: ['aaaaaaaaaaaa'] });
  });

  it('collection()：列出对方的精灵，格式不对抛 bad_response', async () => {
    const ok = createApiClient({
      getToken: () => 't',
      fetch: vi.fn<FetchLike>(async () => jsonResponse(200, { individuals: [individual] })),
    });
    expect(await ok.collection(2)).toEqual([individual]);
    const bad = createApiClient({
      getToken: () => 't',
      fetch: vi.fn<FetchLike>(async () => jsonResponse(200, { individuals: [{ uid: 1 }] })),
    });
    await expect(bad.collection(2)).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('createTrade() 发 POST 带 JSON，返回 201 里的请求', async () => {
    const fetch = vi.fn<FetchLike>(async () => jsonResponse(201, { trade: view }));
    const api = createApiClient({ getToken: () => 't', fetch });
    const created = await api.createTrade({ toId: 2, giveUid: 'aaaaaaaaaaaa', wantUid: 'bbbbbbbbbbbb' });
    expect(created).toEqual(view);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('/api/trades');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ toId: 2, giveUid: 'aaaaaaaaaaaa', wantUid: 'bbbbbbbbbbbb' }));
  });

  it('acceptTrade() 返回请求和交付单，交付单的结构不对抛 bad_response', async () => {
    const ok = createApiClient({
      getToken: () => 't',
      fetch: vi.fn<FetchLike>(async () => jsonResponse(200, { trade: view, delivery })),
    });
    expect(await ok.acceptTrade(3)).toEqual({ trade: view, delivery });
    const bad = createApiClient({
      getToken: () => 't',
      fetch: vi.fn<FetchLike>(async () => jsonResponse(200, { trade: view, delivery: { id: 1 } })),
    });
    await expect(bad.acceptTrade(3)).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('trades() 分开给 incoming 和 outgoing；inbox() 给交付单列表；ackDeliveries 发 ids', async () => {
    const api = createApiClient({
      getToken: () => 't',
      fetch: vi.fn<FetchLike>(async (url) =>
        url === '/api/trades'
          ? jsonResponse(200, { incoming: [view], outgoing: [] })
          : url === '/api/inbox'
            ? jsonResponse(200, { deliveries: [delivery] })
            : jsonResponse(200, { ok: true }),
      ),
    });
    expect(await api.trades()).toEqual({ incoming: [view], outgoing: [] });
    expect(await api.inbox()).toEqual([delivery]);
    await expect(api.ackDeliveries(['d1'])).resolves.toBeUndefined();
  });

  it('declineTrade / cancelTrade 走各自的路径', async () => {
    const fetch = vi.fn<FetchLike>(async () => jsonResponse(200, { trade: view }));
    const api = createApiClient({ getToken: () => 't', fetch });
    await api.declineTrade(3);
    await api.cancelTrade(3);
    expect(fetch.mock.calls.map((call) => call[0])).toEqual([
      '/api/trades/3/decline',
      '/api/trades/3/cancel',
    ]);
  });
});

describe('createApiClient：C5 的排行、广播、首抓接口', () => {
  it('leaderboard() 返回周榜；broadcasts(after) 带 after 查询参数；firstCatches() 返回列表', async () => {
    const fetch = vi.fn<FetchLike>(async (url) => {
      if (url === '/api/leaderboard') {
        return jsonResponse(200, {
          weekStart: 1,
          catches: [{ userId: 1, name: '甲', count: 2, rank: 1 }],
          pvpWins: [],
        });
      }
      if (url.startsWith('/api/broadcasts')) {
        return jsonResponse(200, {
          broadcasts: [
            { id: 3, userId: 2, userName: '乙', creatureId: '019', shiny: true, location: 'rooftop', at: 5 },
          ],
        });
      }
      return jsonResponse(200, { entries: [{ creatureId: '019', userId: 2, userName: '乙', at: 5 }] });
    });
    const api = createApiClient({ getToken: () => 't', fetch });

    expect(await api.leaderboard()).toEqual({
      weekStart: 1,
      catches: [{ userId: 1, name: '甲', count: 2, rank: 1 }],
      pvpWins: [],
    });
    expect(await api.broadcasts(2)).toEqual([
      { id: 3, userId: 2, userName: '乙', creatureId: '019', shiny: true, location: 'rooftop', at: 5 },
    ]);
    expect(fetch.mock.calls.map((call) => call[0])).toContain('/api/broadcasts?after=2');
    expect(await api.firstCatches()).toEqual([{ creatureId: '019', userId: 2, userName: '乙', at: 5 }]);
  });

  it('broadcasts() 不带 after 时不加查询参数；某一条的结构不对就抛 bad_response', async () => {
    const fetch = vi.fn<FetchLike>(async () =>
      jsonResponse(200, { broadcasts: [{ id: 1, userId: 2, userName: '乙' }] }),
    );
    const api = createApiClient({ getToken: () => null, fetch });

    const error: unknown = await api.broadcasts().catch((e) => e);
    expect(fetch.mock.calls[0][0]).toBe('/api/broadcasts');
    expect(error).toBeInstanceOf(ApiError);
    if (error instanceof ApiError) {
      expect(error.code).toBe('bad_response');
    }
  });

  it('sync() 带上 latestBroadcast，老服务端没有就是 undefined', async () => {
    const fetch = vi.fn<FetchLike>(async () =>
      jsonResponse(200, { rev: 1, appVersion: '0.3.0', saveVersion: 6, latestBroadcast: 7 }),
    );
    const api = createApiClient({ getToken: () => null, fetch });
    expect((await api.sync()).latestBroadcast).toBe(7);

    const old = vi.fn<FetchLike>(async () =>
      jsonResponse(200, { rev: 1, appVersion: '0.3.0', saveVersion: 6 }),
    );
    expect((await createApiClient({ getToken: () => null, fetch: old }).sync()).latestBroadcast).toBe(
      undefined,
    );
  });
});

describe('createApiClient：J3 的广播喇叭花接口', () => {
  it('sendHorn() 把 at 放进请求体，返回 recorded；horns(after) 带 after 查询参数并解析列表', async () => {
    const fetch = vi.fn<FetchLike>(async (_url, init) => {
      if (init?.method === 'POST') {
        return jsonResponse(201, { recorded: true });
      }
      return jsonResponse(200, {
        horns: [{ id: 3, userId: 2, userName: '乙', location: 'message-queue', at: 5 }],
      });
    });
    const api = createApiClient({ getToken: () => 't', fetch });

    expect(await api.sendHorn({ at: 5 })).toEqual({ recorded: true });
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({ at: 5 });
    expect(await api.horns(2)).toEqual([
      { id: 3, userId: 2, userName: '乙', location: 'message-queue', at: 5 },
    ]);
    expect(fetch.mock.calls[1][0]).toBe('/api/horns?after=2');
  });

  it('horns() 不带 after 时不加查询参数；某一条的结构不对就抛 bad_response；sync() 带上 latestHorn', async () => {
    const fetch = vi.fn<FetchLike>(async (url) => {
      if (url === '/api/horns') {
        return jsonResponse(200, { horns: [{ id: 1, userId: 2, userName: '乙' }] });
      }
      return jsonResponse(200, { rev: 1, appVersion: '0.3.0', saveVersion: 6, latestHorn: 4 });
    });
    const api = createApiClient({ getToken: () => null, fetch });

    const error: unknown = await api.horns().catch((e) => e);
    expect(fetch.mock.calls[0][0]).toBe('/api/horns');
    expect(error).toBeInstanceOf(ApiError);
    if (error instanceof ApiError) {
      expect(error.code).toBe('bad_response');
    }
    expect((await api.sync()).latestHorn).toBe(4);
  });
});

describe('createApiClient：v0.4 的迭代接口', () => {
  const view = {
    id: 1,
    label: 'v2026.W49',
    startsAt: 100,
    endsAt: 200,
    target: 45,
    commits: 7,
    participants: 1,
    status: 'open',
    achieved: null,
    endsInMs: 1000,
    nextInMs: 0,
    board: [{ rank: 1, userId: 1, name: '甲', commits: 7 }],
    mine: { commits: 7, rank: 1, catch: 2, pvpWin: 1, incident: 1, duty: 0 },
    rewarded: false,
    reward: null,
  };

  it('iteration() 解析周期、贡献榜和我的明细', async () => {
    const fetch = vi.fn<FetchLike>(async () => jsonResponse(200, { iteration: view }));
    const api = createApiClient({ getToken: () => 't', fetch });

    expect(await api.iteration()).toEqual({ iteration: view });
    expect(fetch.mock.calls[0][0]).toBe('/api/iteration');
  });

  it('结构不对抛 bad_response；没有周期时返回 null', async () => {
    const broken = vi.fn<FetchLike>(async () =>
      jsonResponse(200, { iteration: { ...view, mine: { commits: 7 } } }),
    );
    const error: unknown = await createApiClient({ getToken: () => null, fetch: broken })
      .iteration()
      .catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    if (error instanceof ApiError) {
      expect(error.code).toBe('bad_response');
    }

    const empty = vi.fn<FetchLike>(async () => jsonResponse(200, { iteration: null }));
    expect(await createApiClient({ getToken: () => null, fetch: empty }).iteration()).toEqual({
      iteration: null,
    });
  });

  it('sync() 带上迭代摘要', async () => {
    const fetch = vi.fn<FetchLike>(async () =>
      jsonResponse(200, {
        rev: 1,
        appVersion: '0.4.0',
        saveVersion: 10,
        iteration: { ...view, board: undefined, mine: undefined, rewarded: undefined, reward: undefined },
      }),
    );
    const body = await createApiClient({ getToken: () => null, fetch }).sync();
    expect(body.iteration).toMatchObject({ label: 'v2026.W49', target: 45, commits: 7 });
  });
});
