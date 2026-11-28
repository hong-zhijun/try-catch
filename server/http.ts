/**
 * HTTP 接口的请求 / 响应类型、业务错误、路由器。不依赖 node:http，测试里可以直接调用。
 */

export interface ApiRequest {
  method: string; // 大写，例如 'GET'
  path: string; // 不含查询串，例如 '/api/health'
  query: URLSearchParams;
  headers: Record<string, string | undefined>; // 键全部小写
  body: unknown; // 已解析的 JSON；没有请求体时为 undefined
}

export interface ApiResponse {
  status: number;
  body: unknown; // 会被序列化成 JSON
}

/** 业务错误：handler 里 throw，路由器转成 { status, body: { error: { code, message } } }。 */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

export type Handler = (
  req: ApiRequest,
  params: Record<string, string>,
) => ApiResponse | Promise<ApiResponse>;

export interface Router {
  /** pattern 例如 '/api/battles/:id'；:name 匹配一段不含 / 的内容，解码后放进 params。 */
  add(method: string, pattern: string, handler: Handler): void;
  handle(req: ApiRequest): Promise<ApiResponse>;
}

interface Route {
  method: string;
  segments: string[];
  handler: Handler;
}

/**
 * 把任意错误转成接口响应。HttpError 按它的 status 和 code；
 * 其他错误用 console.error 打出来，前端只看到固定的 500 信息。
 */
export function errorToResponse(error: unknown): ApiResponse {
  if (error instanceof HttpError) {
    return errorBody(error.status, error.code, error.message);
  }
  console.error(error);
  return errorBody(500, 'internal', '服务器出错了');
}

export function createRouter(): Router {
  const routes: Route[] = [];

  return {
    add(method, pattern, handler) {
      routes.push({ method: method.toUpperCase(), segments: pattern.split('/'), handler });
    },
    async handle(req) {
      const method = req.method.toUpperCase();
      let pathMatched = false;
      for (const route of routes) {
        const params = matchSegments(route.segments, req.path);
        if (params === null) continue;
        pathMatched = true;
        if (route.method !== method) continue;
        try {
          return await route.handler(req, params);
        } catch (error) {
          return errorToResponse(error);
        }
      }
      return pathMatched
        ? errorBody(405, 'method_not_allowed', '请求方法不对')
        : errorBody(404, 'not_found', '接口不存在');
    },
  };
}

function errorBody(status: number, code: string, message: string): ApiResponse {
  return { status, body: { error: { code, message } } };
}

/** 路径段和模式段逐段比较；:name 段必须非空，解码失败视为不匹配。 */
function matchSegments(
  patternSegments: readonly string[],
  path: string,
): Record<string, string> | null {
  const parts = path.split('/');
  if (parts.length !== patternSegments.length) return null;

  const params: Record<string, string> = {};
  for (let i = 0; i < parts.length; i++) {
    const segment = patternSegments[i];
    const part = parts[i];
    if (!segment.startsWith(':')) {
      if (segment !== part) return null;
      continue;
    }
    if (part === '') return null;
    const decoded = safeDecode(part);
    if (decoded === null) return null;
    params[segment.slice(1)] = decoded;
  }
  return params;
}

function safeDecode(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}
