/**
 * 云存档同步的时间参数（C2，规则见 docs/06-v0.3-decisions.md 的 S6、S12、S14）。
 * 全部是真实时间（毫秒），由 src/net/sync.ts 用 setTimeout 排期。
 */
export const syncConfig = {
  /** 收藏、图鉴、队伍、事件有变化后，等这么久再上传（毫秒）。期间再变化就重新计时。 */
  debounceMs: 2_000,
  /** 从第一次变化起，最多等这么久就上传（毫秒）。 */
  maxWaitMs: 10_000,
  /** 只有世界（遭遇、倒计时）和日志变化时，最多这么久传一次（毫秒）。 */
  worldIntervalMs: 5 * 60 * 1000,
  /** 上传失败（网络不通）后，这么久重试一次（毫秒）。 */
  retryMs: 30_000,
  /** 轮询：页面可见时每隔这么久问一次服务器（毫秒）。 */
  pollVisibleMs: 15_000,
  /** 轮询：页面在后台时每隔这么久问一次服务器（毫秒）。 */
  pollHiddenMs: 60_000,
  /** 接口请求超时（毫秒），超时按网络不通处理。 */
  requestTimeoutMs: 10_000,
} as const;
