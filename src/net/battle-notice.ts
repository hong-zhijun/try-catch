import type { BattleSummary } from '../shared/api';
import type { ApiClient } from './api';
import type { SyncNotice } from './sync';

/**
 * 战报提示（C3，S21，4.1）：轮询发现未读战报数变大时，取战报列表，对每场还没提示过的弹一次 Toast。
 * 「还没提示过」记在内存里（刷新页面就清空）。页面刚打开、第一次轮询时只记下已有的未读战报，不弹，
 * 免得一打开就弹一堆旧的。
 */
export interface BattleNoticeDeps {
  api: Pick<ApiClient, 'battles'>;
  notify(notice: SyncNotice): void;
}

export interface BattleNotice {
  /** 每次轮询拿到的未读战报数调用一次（可以是 0）。 */
  observe(unread: number): void;
}

/** Toast 的文案（S21）：「{挑战方} 挑战了你，你赢了 / 你输了 / 打平了」（从防守方，也就是我的角度）。 */
export function challengeNoticeOf(battle: BattleSummary): SyncNotice {
  const outcome =
    battle.result === 'defender' ? '你赢了' : battle.result === 'attacker' ? '你输了' : '打平了';
  return { type: 'info', title: `${battle.attacker.name} 挑战了你，${outcome}` };
}

// TODO(规则待定): S21 写的是「打开游戏时弹一次 Toast」，而 C3 任务说明 4.1 写的是「刷新页面后第一次轮询不弹」。两者冲突，这里按任务说明（4.1）做：第一次轮询只记下已有的未读战报。
export function createBattleNotice(deps: BattleNoticeDeps): BattleNotice {
  const { api, notify } = deps;
  /** 已经提示过（或者刷新后第一次看到，记下不弹）的战报编号。 */
  const notified = new Set<number>();
  let primed = false;
  let last = 0;

  const check = async (silent: boolean): Promise<void> => {
    let battles: BattleSummary[];
    try {
      battles = await api.battles();
    } catch (error) {
      // 收件箱取不到不影响别的同步，下次轮询再试
      console.warn('战报列表取不到', error);
      return;
    }
    for (const battle of battles) {
      if (!battle.unread || notified.has(battle.id)) continue;
      notified.add(battle.id);
      if (!silent) notify(challengeNoticeOf(battle));
    }
  };

  return {
    observe(unread) {
      const first = !primed;
      const grew = unread > last;
      primed = true;
      last = unread;
      if (unread === 0) return;
      if (first) {
        void check(true);
      } else if (grew) {
        void check(false);
      }
    },
  };
}
