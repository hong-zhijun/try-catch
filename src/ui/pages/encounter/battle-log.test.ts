import { describe, expect, it } from 'vitest';
import type { BattleEvent } from '../../../core/battle';
import type { GrowthReport } from '../../../core/growth';
import { formatBattleEvent, formatGrowth, growthNotice, type BattleNames } from './battle-log';

const names: BattleNames = { player: '警告虫', wild: '缺陷甲' };

/** 一次出招的事件，没写的字段取「没有任何效果」的默认值。 */
function move(
  patch: Partial<Extract<BattleEvent, { type: 'move' }>> &
    Pick<Extract<BattleEvent, { type: 'move' }>, 'skill'>,
): BattleEvent {
  return {
    type: 'move',
    side: 'player',
    hit: true,
    damage: 0,
    crit: false,
    effectiveness: 1,
    healed: 0,
    ...patch,
  };
}

describe('formatBattleEvent 战斗日志文案', () => {
  it('命中造成伤害：攻方名 使用了「技能」，造成 n 点伤害', () => {
    expect(
      formatBattleEvent(move({ skill: 'bug-typo', damage: 5 }), names),
    ).toBe('警告虫 使用了「拼写错误」，造成 5 点伤害');
  });

  it('攻方是野生精灵时用野生的名字', () => {
    expect(
      formatBattleEvent(move({ side: 'wild', skill: 'bug-typo', damage: 4 }), names),
    ).toBe('缺陷甲 使用了「拼写错误」，造成 4 点伤害');
  });

  it('克制大于 1 追加「效果拔群！」，小于 1 追加「效果一般……」', () => {
    expect(
      formatBattleEvent(move({ skill: 'life-splash', damage: 7, effectiveness: 1.5 }), names),
    ).toBe('警告虫 使用了「咖啡飞溅」，造成 7 点伤害 效果拔群！');
    expect(
      formatBattleEvent(move({ skill: 'bug-typo', damage: 3, effectiveness: 0.67 }), names),
    ).toBe('警告虫 使用了「拼写错误」，造成 3 点伤害 效果一般……');
  });

  it('暴击追加「暴击！」，和克制可以同时出现', () => {
    expect(
      formatBattleEvent(move({ skill: 'bug-typo', damage: 8, crit: true }), names),
    ).toBe('警告虫 使用了「拼写错误」，造成 8 点伤害 暴击！');
    expect(
      formatBattleEvent(
        move({ skill: 'life-splash', damage: 12, crit: true, effectiveness: 1.5 }),
        names,
      ),
    ).toBe('警告虫 使用了「咖啡飞溅」，造成 12 点伤害 效果拔群！ 暴击！');
  });

  it('没命中：攻方名 使用了「技能」，没打中', () => {
    expect(formatBattleEvent(move({ skill: 'bug-blue-screen', hit: false }), names)).toBe(
      '警告虫 使用了「蓝屏」，没打中',
    );
  });

  it('只回复的技能（如摸鱼）：回复了 n 点体力，不写伤害', () => {
    expect(formatBattleEvent(move({ skill: 'common-slack', healed: 12 }), names)).toBe(
      '警告虫 使用了「摸鱼」，回复了 12 点体力',
    );
  });

  it('吸血（drain）：伤害和回复两段都写', () => {
    expect(
      formatBattleEvent(move({ side: 'wild', skill: 'bug-memory-leak', damage: 6, healed: 3 }), names),
    ).toBe('缺陷甲 使用了「内存泄漏」，造成 6 点伤害，回复了 3 点体力');
  });

  it('命中但没有伤害也没有回复（手下留情把对方压到 1 点）：照常写造成 0 点伤害', () => {
    expect(formatBattleEvent(move({ skill: 'common-spare', damage: 0 }), names)).toBe(
      '警告虫 使用了「手下留情」，造成 0 点伤害',
    );
  });

  it('威力为 0 又没有回复的效果技能（召唤小豆子、再对齐一下）：只写使用了，不写造成 0 点伤害', () => {
    expect(formatBattleEvent(move({ skill: 'stack-summon-bean' }), names)).toBe('警告虫 使用了「召唤小豆子」');
    expect(formatBattleEvent(move({ skill: 'office-realign' }), names)).toBe('警告虫 使用了「再对齐一下」');
  });

  it('倒下：名字 倒下了，哪一方倒下用哪一方的名字', () => {
    expect(formatBattleEvent({ type: 'faint', side: 'player' }, names)).toBe('警告虫 倒下了');
    expect(formatBattleEvent({ type: 'faint', side: 'wild' }, names)).toBe('缺陷甲 倒下了');
  });

  it('换人：换上了新的精灵（names.player 由调用方给出新的名字）', () => {
    expect(
      formatBattleEvent({ type: 'switch', side: 'player', to: 1 }, { player: '冗长豆', wild: '缺陷甲' }),
    ).toBe('换上了 冗长豆');
  });

  it('捕捉没中写剩余次数，中了写 caught（B8：替补接着上场时战斗还没结束，所以由 capture 事件写）', () => {
    expect(formatBattleEvent({ type: 'capture', hit: false, attemptsLeft: 2 }, names)).toBe(
      '捕捉失败，还剩 2 次机会',
    );
    expect(formatBattleEvent({ type: 'capture', hit: true, attemptsLeft: 2 }, names)).toBe(
      'caught: 缺陷甲',
    );
  });

  it('挣脱了写「{名字} 挣脱了 {code}！」（E3 3.3），没有剩余次数', () => {
    expect(
      formatBattleEvent(
        { type: 'capture', hit: false, attemptsLeft: 2, brokeFree: true },
        { ...names, block: 'catch (Exception)' },
      ),
    ).toBe('缺陷甲 挣脱了 catch (Exception)！');
  });

  it('没中且给了特殊说法（回滚鼹鼠、Vim 隐士）：替代普通的捕捉失败行；抓到照常写 caught', () => {
    const withNote = { ...names, missLine: 'rollback: 这次不算' };
    expect(formatBattleEvent({ type: 'capture', hit: false, attemptsLeft: 3 }, withNote)).toBe(
      'rollback: 这次不算',
    );
    expect(
      formatBattleEvent(
        { type: 'capture', hit: false, attemptsLeft: 1, brokeFree: true },
        { ...names, block: 'catch (Exception)', missLine: '它也退不出去' },
      ),
    ).toBe('它也退不出去');
    expect(formatBattleEvent({ type: 'capture', hit: true, attemptsLeft: 2 }, withNote)).toBe(
      'caught: 缺陷甲',
    );
  });

  it('没接住的捕捉行不带 brokeFree，仍写剩余次数', () => {
    expect(
      formatBattleEvent({ type: 'capture', hit: false, attemptsLeft: 2 }, { ...names, block: 'catch (...)' }),
    ).toBe('捕捉失败，还剩 2 次机会');
  });

  it('替补上场写「另一只 X 冲了上来」（B8）', () => {
    expect(formatBattleEvent({ type: 'wild-switch' }, names)).toBe('另一只 缺陷甲 冲了上来');
  });

  it('效果（状态、被动，B6a）：原样输出引擎拼好的 text，有没有数字都一样', () => {
    expect(
      formatBattleEvent(
        { type: 'effect', side: 'player', text: '便利贴雀 被粘住了，速度下降' },
        names,
      ),
    ).toBe('便利贴雀 被粘住了，速度下降');
    expect(
      formatBattleEvent(
        { type: 'effect', side: 'wild', text: '缺陷甲 被周五上线鬼波及，受到 4 点伤害', damage: 4 },
        names,
      ),
    ).toBe('缺陷甲 被周五上线鬼波及，受到 4 点伤害');
  });

  it('结束：按结果写 defeated / caught / escaped / 离开 / 逃跑', () => {
    const end = (result: Extract<BattleEvent, { type: 'end' }>['result']) =>
      formatBattleEvent({ type: 'end', result }, names);
    expect(end('win')).toBe('defeated: 缺陷甲');
    // 抓到的那一行已经由 capture 事件写过，end 不再重复
    expect(end('caught')).toBeNull();
    expect(end('escaped')).toBe('escaped: 缺陷甲');
    expect(end('lose')).toBe('我方全部倒下，缺陷甲 离开了');
    expect(end('timeout')).toBe('拖得太久，缺陷甲 离开了');
    expect(end('fled')).toBe('你逃跑了');
  });

  it('战报回放（pvp）：结尾不写「离开了」，替补写防守方换上', () => {
    const end = (result: Extract<BattleEvent, { type: 'end' }>['result']) =>
      formatBattleEvent({ type: 'end', result }, names, 'pvp');
    expect(end('win')).toBe('defeated: 缺陷甲');
    expect(end('lose')).toBe('挑战方全部倒下');
    expect(end('timeout')).toBe('回合用完，平局');
    expect(formatBattleEvent({ type: 'wild-switch' }, names, 'pvp')).toBe('防守方换上了 缺陷甲');
  });

  it('道馆（gym，G3）：馆主派下一只；结尾写没过或认输，不写「离开了」「逃跑」', () => {
    const end = (result: Extract<BattleEvent, { type: 'end' }>['result']) =>
      formatBattleEvent({ type: 'end', result }, names, 'gym');
    expect(formatBattleEvent({ type: 'wild-switch' }, names, 'gym')).toBe('馆主换上了 缺陷甲');
    expect(end('win')).toBe('defeated: 缺陷甲');
    expect(end('lose')).toBe('我方全部倒下，这场没过');
    expect(end('timeout')).toBe('回合用完了，这场没过');
    expect(end('fled')).toBe('你认输了，这场没过');
  });
});

describe('formatGrowth 成长行（B4）', () => {
  /** 一份报告，没写的字段取「没有成长」的默认值。 */
  function report(patch: Partial<GrowthReport>): GrowthReport {
    return {
      uid: 'aaaaaaaaaaaa',
      expGained: 0,
      levelsGained: [],
      newSkills: [],
      evolvedFrom: null,
      evolvedTo: null,
      ...patch,
    };
  }

  it('只拿到经验：一行「获得 n 经验」', () => {
    expect(formatGrowth(report({ expGained: 42 }), '警告虫')).toEqual(['警告虫 获得 42 经验']);
  });

  it('升级：经验行末尾追加升到的版本号（取最后一级）', () => {
    expect(formatGrowth(report({ expGained: 300, levelsGained: [12, 13] }), '警告虫')).toEqual([
      '警告虫 获得 300 经验，升到 v1.3',
    ]);
  });

  it('我方个体升级时，版本号带阶段后缀（B5）；野生方不传阶段', () => {
    expect(
      formatGrowth(report({ expGained: 300, levelsGained: [12, 13] }), '警告虫', 'beta'),
    ).toEqual(['警告虫 获得 300 经验，升到 v1.3-beta']);
  });

  it('学会的技能每个一行，技能名带「」', () => {
    expect(
      formatGrowth(
        report({ expGained: 5, newSkills: ['bug-memory-leak', 'common-slack'] }),
        '警告虫',
      ),
    ).toEqual([
      '警告虫 获得 5 经验',
      '警告虫 学会了「内存泄漏」',
      '警告虫 学会了「摸鱼」',
    ]);
  });

  it('提示：只拿到经验没有提示；升级写版本号，学会的技能写在正文', () => {
    expect(growthNotice(report({ expGained: 42 }), '警告虫')).toBeNull();
    expect(growthNotice(report({ levelsGained: [12, 13] }), '警告虫', 'beta')).toEqual({
      title: '警告虫 升到 v1.3-beta',
    });
    expect(
      growthNotice(report({ levelsGained: [13], newSkills: ['bug-memory-leak', 'common-slack'] }), '警告虫'),
    ).toEqual({ title: '警告虫 升到 v1.3', text: '学会了「内存泄漏」「摸鱼」' });
  });
});
