import { describe, expect, it, vi } from 'vitest';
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
    const body = {
      players: [{ id: 2, name: '乙', caught: 3, defense: [fighter], challengesLeftVs: 3 }],
      challengesLeft: 10,
    };
    const api = createApiClient({ getToken: () => 't', fetch: vi.fn<FetchLike>(async () => jsonResponse(200, body)) });
    expect(await api.players()).toEqual(body);

    const broken = { ...body, players: [{ ...body.players[0], defense: [{ uid: 'x' }] }] };
    const bad = createApiClient({ getToken: () => 't', fetch: vi.fn<FetchLike>(async () => jsonResponse(200, broken)) });
    await expect(bad.players()).rejects.toMatchObject({ code: 'bad_response' });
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
