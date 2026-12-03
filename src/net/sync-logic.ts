import type { SaveV10 } from '../core/save';
import type { SaveGetResponse } from '../shared/api';
import type { SaveSummary } from '../state/session-store';

/**
 * 本机的同步状态（存在 tc.sync 里，C2 3.3）。
 * ownerId：这份本地存档属于哪个账号；rev：本地存档基于云端的哪个版本；
 * dirty：有没有没传上去的收藏、图鉴、队伍、事件变化（S14）。
 */
export interface SyncMeta {
  ownerId: number | null;
  rev: number;
  dirty: boolean;
}

/** 没有 tc.sync 这个键时：无主存档（v0.1 / v0.2 玩出来的，还没绑定过账号）。 */
export const NO_SYNC_META: SyncMeta = { ownerId: null, rev: 0, dirty: true };

/** 登录后第一次拉到云端存档时怎么办。 */
export type InitialPlan = 'none' | 'upload-local' | 'use-cloud' | 'ask' | 'new-then-upload';

/**
 * 登录后第一次拉到云端存档时怎么办（S13、S14）：
 * - meta.ownerId === userId：cloud.rev > meta.rev → dirty ? 'ask' : 'use-cloud'；cloud.rev === meta.rev → dirty ? 'upload-local' : 'none'；
 *   cloud.rev < meta.rev（云端被重置过）→ 'upload-local'。
 * - meta.ownerId === null（无主）：云端没有 → 'upload-local'；云端有、本地收藏 ≤ 1 只（全新的）→ 'use-cloud'；否则 'ask'。
 * - meta.ownerId 是别人：云端有 → 'use-cloud'；云端没有 → 'new-then-upload'。
 *
 * 补充（不在上面的规则里，见 C2 汇报）：ownerId 是这个账号，但云端没有存档时直接 'upload-local'，
 * 不管 dirty 是什么（否则第一次上传失败后，本地存档永远传不上去）。
 */
export function planInitial(
  meta: SyncMeta,
  userId: number,
  local: SaveV10,
  cloud: SaveGetResponse,
): InitialPlan {
  const hasCloud = cloud.save !== null;
  if (meta.ownerId === userId) {
    // TODO(规则待定): 这个账号的本地存档、云端却没有存档（上次上传没成功）：文档没写，这里直接上传本地，不管 dirty。
    if (!hasCloud) return 'upload-local';
    if (cloud.rev > meta.rev) return meta.dirty ? 'ask' : 'use-cloud';
    if (cloud.rev === meta.rev) return meta.dirty ? 'upload-local' : 'none';
    return 'upload-local';
  }
  if (meta.ownerId === null) {
    if (!hasCloud) return 'upload-local';
    return local.collection.length <= 1 ? 'use-cloud' : 'ask';
  }
  return hasCloud ? 'use-cloud' : 'new-then-upload';
}

export type PollPlan = 'none' | 'pull' | 'ask';

/** 轮询发现云端 rev 变了：serverRev > meta.rev → dirty ? 'ask' : 'pull'；否则 'none'。 */
export function planPoll(meta: SyncMeta, serverRev: number): PollPlan {
  if (serverRev <= meta.rev) return 'none';
  return meta.dirty ? 'ask' : 'pull';
}

/**
 * S14：两份存档之间是不是「要尽快传」的变化：收藏、图鉴、队伍、防守队（C3）、事件、捕获块和复用点（09 R28）、道馆（10 G24）、
 * 派遣（11 W43）任一引用不同。只有世界（遭遇、倒计时）、日志变了返回 false。
 */
export function isSignificantChange(prev: SaveV10, next: SaveV10): boolean {
  return (
    prev.collection !== next.collection ||
    prev.dex !== next.dex ||
    prev.team !== next.team ||
    prev.defense !== next.defense ||
    prev.events !== next.events ||
    prev.supplies !== next.supplies ||
    prev.gym !== next.gym ||
    prev.gifts !== next.gifts ||
    prev.dispatch !== next.dispatch ||
    prev.refactor !== next.refactor ||
    prev.bounty !== next.bounty ||
    prev.archeology !== next.archeology
  );
}

/** 冲突弹窗上的摘要。 */
export function summarize(save: SaveV10): SaveSummary {
  return {
    collection: save.collection.length,
    caught: save.dex.caught.length,
    updatedAt: save.updatedAt,
  };
}
