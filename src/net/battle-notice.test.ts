import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BattleSummary } from '../shared/api';
import { challengeNoticeOf, createBattleNotice } from './battle-notice';

function battle(id: number, result: BattleSummary['result'], unread: boolean): BattleSummary {
  return {
    id,
    at: 0,
    attacker: { id: 2, name: '乙' },
    defender: { id: 1, name: '甲' },
    result,
    unread,
  };
}

/** 让进行中的异步检查跑完。 */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createBattleNotice（C3，S21）', () => {
  it('第一次轮询只记下已有的未读战报，不弹 Toast（刷新页面后不一下子弹一堆旧的）', async () => {
    const battles = vi.fn(async () => [battle(1, 'attacker', true)]);
    const notify = vi.fn();
    const notice = createBattleNotice({ api: { battles }, notify });
    notice.observe(1);
    await settle();
    expect(battles).toHaveBeenCalledTimes(1);
    expect(notify).not.toHaveBeenCalled();
  });

  it('未读数变大时，对没提示过的未读战报各弹一次；已经提示过的不再弹', async () => {
    let list: BattleSummary[] = [];
    const battles = vi.fn(async () => list);
    const notify = vi.fn();
    const notice = createBattleNotice({ api: { battles }, notify });

    notice.observe(0);
    list = [battle(1, 'attacker', true), battle(2, 'draw', true)];
    notice.observe(2);
    await settle();
    expect(notify).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenNthCalledWith(1, { type: 'info', title: '乙 挑战了你，你输了' });
    expect(notify).toHaveBeenNthCalledWith(2, { type: 'info', title: '乙 挑战了你，打平了' });

    // 数字没变：不再取列表、不再弹（只有数字变大时取过一次）
    notice.observe(2);
    await settle();
    expect(battles).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledTimes(2);

    // 又来一场：只弹新的那场
    list = [...list, battle(3, 'defender', true)];
    notice.observe(3);
    await settle();
    expect(notify).toHaveBeenCalledTimes(3);
    expect(notify).toHaveBeenLastCalledWith({ type: 'info', title: '乙 挑战了你，你赢了' });
  });

  it('未读数是 0 时不取列表；取列表失败不影响同步', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const battles = vi.fn(async (): Promise<BattleSummary[]> => {
      throw new Error('断网');
    });
    const notify = vi.fn();
    const notice = createBattleNotice({ api: { battles }, notify });
    notice.observe(0);
    await settle();
    expect(battles).not.toHaveBeenCalled();

    notice.observe(1);
    await settle();
    expect(warn).toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });
});

describe('challengeNoticeOf：Toast 的文案（从防守方的角度）', () => {
  it('挑战方、你赢了 / 你输了 / 打平了', () => {
    expect(challengeNoticeOf(battle(1, 'defender', true)).title).toBe('乙 挑战了你，你赢了');
    expect(challengeNoticeOf(battle(1, 'attacker', true)).title).toBe('乙 挑战了你，你输了');
    expect(challengeNoticeOf(battle(1, 'draw', true)).title).toBe('乙 挑战了你，打平了');
  });
});
