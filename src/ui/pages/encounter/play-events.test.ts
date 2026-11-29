import { describe, expect, it } from 'vitest';
import type { BattleEvent } from '../../../core/battle';
import type { Traits } from '../../../core/individual';
import { simulatePvp, type PvpEntrant, type PvpRecord } from '../../../core/pvp';
import { createRng } from '../../../core/rng';
import { defaultLoadout } from '../../../core/stats';
import { findCreature } from '../../../core/spawn';
import type { BattlePlayer, EncounterSceneData } from '../../../game/scenes/EncounterScene';
import {
  captureShowOf,
  playBattleEvents,
  type PlaybackHooks,
  type PlaybackScene,
} from './play-events';
import type { HpView } from './battle-view';
import { replayFinal, replayStart, type ReplayFrame } from './replay-frame';

const TRAITS: Traits = { indent: 'space', schedule: 'early', editor: 'Vim' };

/** 替补上场时画布上的野生方（数据随便填，假的画布不看它）。 */
const NEXT_WILD: EncounterSceneData = {
  creatureId: '002',
  location: 'meeting-room',
  shiny: false,
  displayScale: 1,
  hidden: false,
  unknown: false,
};

/** 假的画布：把每次演出记下来，不真的画。 */
function fakeHooks(options: { alive?: () => boolean } = {}) {
  const calls: string[] = [];
  const reveals: { view: HpView; line: string | null }[] = [];
  const scene: PlaybackScene = {
    switchPlayer: async () => {
      calls.push('switchPlayer');
    },
    playMove: async (side) => {
      calls.push(`move:${side}`);
    },
    playFaint: async (side) => {
      calls.push(`faint:${side}`);
    },
    playEffect: async () => {
      calls.push('effect');
    },
    playCapture: async () => {
      calls.push('capture');
    },
    switchWild: async () => {
      calls.push('switchWild');
    },
  };
  const sprite: BattlePlayer = { creatureId: '001', shiny: false, stage: 'alpha' };
  const hooks: PlaybackHooks = {
    alive: options.alive ?? (() => true),
    perform: async (run) => {
      await run(scene);
    },
    player: (index) => ({ name: `我${index}`, sprite }),
    wildName: () => '野',
    wildSwitch: () => ({ hp: 7, sprite: NEXT_WILD }),
    reveal: (view, line) => {
      reveals.push({ view, line });
    },
  };
  return { hooks, calls, reveals };
}

const START: HpView = { player: [10, 10], wild: 10, active: 0 };
const POKE: BattleEvent = {
  type: 'move',
  side: 'player',
  skill: 'common-poke',
  hit: true,
  damage: 3,
  crit: false,
  effectiveness: 1,
  healed: 0,
};

describe('playBattleEvents（遭遇页和战报回放共用）', () => {
  it('按事件顺序演出：换人、出招、倒下、替补上场、结束；end 之后不再播', async () => {
    const events: BattleEvent[] = [
      { type: 'switch', side: 'player', to: 1 },
      POKE,
      { type: 'faint', side: 'wild' },
      { type: 'wild-switch' },
      { type: 'end', result: 'win' },
      { type: 'faint', side: 'player' },
    ];
    const { hooks, calls, reveals } = fakeHooks();
    const outcome = await playBattleEvents(START, events, hooks);
    expect(outcome).toEqual({ kind: 'ended', result: 'win' });
    expect(calls).toEqual(['switchPlayer', 'move:player', 'faint:wild', 'switchWild']);
    // 换人、倒下、替补、结束的体力和日志立刻写出来；出招的在落地时写
    expect(reveals.map((r) => r.line)).toEqual([
      '换上了 我1',
      '我1 使用了「戳一下」，造成 3 点伤害',
      '野 倒下了',
      '另一只 野 冲了上来',
      'defeated: 野',
    ]);
    expect(reveals[1].view.wild).toBe(7);
  });

  it('替补上场时体力换成替补的，之后的伤害打在它身上', async () => {
    const { hooks } = fakeHooks();
    const outcome = await playBattleEvents(
      { player: [10], wild: 0, active: 0 },
      [{ type: 'wild-switch' }, POKE],
      hooks,
    );
    expect(outcome).toEqual({ kind: 'done', view: { player: [10], wild: 4, active: 0 } });
  });

  it('页面已经离开：不再播，返回 aborted', async () => {
    const { hooks, calls } = fakeHooks({ alive: () => false });
    const outcome = await playBattleEvents(START, [{ type: 'faint', side: 'wild' }], hooks);
    expect(outcome).toEqual({ kind: 'aborted' });
    expect(calls).toEqual([]);
  });

  it('播完（没有 end）：返回播完后的体力；只有文字的效果不改体力', async () => {
    const { hooks } = fakeHooks();
    const outcome = await playBattleEvents(
      START,
      [
        { type: 'effect', side: 'wild', text: '被粘住了' },
        { type: 'effect', side: 'wild', text: '拖会', damage: 4 },
      ],
      hooks,
    );
    expect(outcome).toEqual({ kind: 'done', view: { player: [10, 10], wild: 6, active: 0 } });
  });
});

/** 战报用的一只我方队员。 */
function entrant(
  uid: string,
  creatureId: string,
  level: number,
  stage: 'alpha' | 'lts' = 'alpha',
): PvpEntrant {
  return {
    member: {
      uid,
      creatureId,
      level,
      stage,
      traits: TRAITS,
      skills: defaultLoadout(creatureId, level, TRAITS),
    },
    shiny: false,
  };
}

/**
 * 用和回放页一样的 hooks 把整场一个事件一个事件地播一遍（不画面）。结果要和 replayFinal（跳过用）一样。
 */
async function playWholeRecord(record: PvpRecord): Promise<ReplayFrame | 'aborted'> {
  let frame = replayStart(record);
  let defender = 0;
  const hooks: PlaybackHooks = {
    alive: () => true,
    logKind: 'pvp',
    perform: async () => undefined,
    player: (index) => ({
      name: findCreature(record.attacker[index].creatureId).name,
      sprite: { creatureId: record.attacker[index].creatureId, shiny: false, stage: 'alpha' },
    }),
    wildName: () => findCreature(record.defender[defender].creatureId).name,
    wildSwitch: () => {
      defender += 1;
      return { hp: record.defender[defender].maxHp, sprite: null };
    },
    reveal: (view, line) => {
      frame = {
        ...frame,
        hp: view,
        defender,
        log: line === null ? frame.log : [...frame.log, line],
      };
    },
  };
  for (const step of record.steps) {
    // 每一步从界面上现在的体力开始；遇到 end 就停（和遭遇页一样，之后不再播）
    const outcome = await playBattleEvents(frame.hp, step.events, hooks);
    if (outcome.kind === 'aborted') return 'aborted';
    if (outcome.kind === 'ended') break;
  }
  return frame;
}

describe('战报回放：逐个播放和跳过得到的画面一样', () => {
  const cases: { name: string; attacker: PvpEntrant[]; defender: PvpEntrant[] }[] = [
    {
      name: '挑战方碾压',
      attacker: [entrant('a1', '001', 60, 'lts')],
      defender: [entrant('d1', '001', 3), entrant('d2', '002', 3), entrant('d3', '003', 3)],
    },
    {
      name: '防守方碾压',
      attacker: [entrant('a1', '001', 3), entrant('a2', '002', 3)],
      defender: [entrant('d1', '001', 60, 'lts')],
    },
    {
      name: '势均力敌（双方都会换人）',
      attacker: [entrant('a1', '003', 20), entrant('a2', '004', 20), entrant('a3', '005', 20)],
      defender: [entrant('d1', '006', 20), entrant('d2', '007', 20)],
    },
  ];

  for (const testCase of cases) {
    it(testCase.name, async () => {
      const record = simulatePvp(testCase.attacker, testCase.defender, 0, createRng(21));
      const played = await playWholeRecord(record);
      const skipped = replayFinal(record);
      expect(played).not.toBe('aborted');
      if (played === 'aborted') return;
      expect(played.hp).toEqual(skipped.hp);
      expect(played.defender).toBe(skipped.defender);
      expect(played.log).toEqual(skipped.log);
      expect(skipped.log.length).toBeGreaterThan(0);
    });
  }
});

describe('captureShowOf', () => {
  it('抓到 → caught，用这次的捕获块', () => {
    expect(captureShowOf({ hit: true }, 'throwable', '警告虫')).toEqual({
      block: 'throwable',
      result: 'caught',
      name: '警告虫',
    });
  });

  it('接住了没按住 → broke-free', () => {
    expect(captureShowOf({ hit: false, brokeFree: true }, 'runtime', 'x').result).toBe(
      'broke-free',
    );
  });

  it('没接住 → zone-miss', () => {
    expect(captureShowOf({ hit: false }, 'exception', 'x').result).toBe('zone-miss');
    expect(captureShowOf({ hit: false, brokeFree: false }, 'exception', 'x').result).toBe(
      'zone-miss',
    );
  });

  it('没给捕获块时按拼写捕获块播', () => {
    expect(captureShowOf({ hit: true }, undefined, 'x').block).toBe('typo');
  });
});
