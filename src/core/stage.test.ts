import { describe, expect, it } from 'vitest';
import type { Job } from './dispatch';
import { createRng } from './rng';
import { newSave, type Individual, type SaveV10 } from './save';
import { skillFieldsOf } from './stats';
import {
  applyMergePlan,
  autoMergePlan,
  canMergeNow,
  levelCapOf,
  mergeBranch,
  mergeCandidates,
  mergeCostOf,
  mergeTargetFor,
  nextStage,
} from './stage';

const NOW = new Date(2026, 10, 28, 9, 0).getTime();

/** 手填一只个体；技能字段按等级算出来。 */
function ind(overrides: Partial<Individual> & Pick<Individual, 'uid'>): Individual {
  const creatureId = overrides.creatureId ?? '001';
  const level = overrides.level ?? 5;
  return {
    creatureId,
    level,
    exp: 0,
    stage: 'alpha',
    traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
    shiny: false,
    caughtAt: NOW,
    location: 'workspace',
    reviewed: false,
    ...skillFieldsOf(creatureId, level),
    ...overrides,
  };
}

/** 只替换收藏和队伍的存档（其余是新存档，图鉴里有开局的蛋）。 */
function saveWith(collection: Individual[], team: string[]): SaveV10 {
  return { ...newSave(NOW, createRng(3)), collection, team };
}

describe('levelCapOf（D31）', () => {
  it('alpha 20、beta 30、rc 40、stable 50、LTS 60', () => {
    const caps = (['alpha', 'beta', 'rc', 'stable', 'lts'] as const).map((stage) =>
      levelCapOf(ind({ uid: 'aaaaaaaaaaaa', stage })),
    );
    expect(caps).toEqual([20, 30, 40, 50, 60]);
  });
});

describe('nextStage / mergeCostOf（D33）', () => {
  it('按 alpha → beta → rc → stable → LTS 升，LTS 没有下一阶', () => {
    expect(nextStage('alpha')).toBe('beta');
    expect(nextStage('beta')).toBe('rc');
    expect(nextStage('rc')).toBe('stable');
    expect(nextStage('stable')).toBe('lts');
    expect(nextStage('lts')).toBeNull();
  });

  it('合并需要的数量：alpha 1、beta 2、rc 3、stable 4，LTS 为 null（共 10 只）', () => {
    const costs = (['alpha', 'beta', 'rc', 'stable', 'lts'] as const).map((stage) =>
      mergeCostOf(ind({ uid: 'aaaaaaaaaaaa', stage })),
    );
    expect(costs).toEqual([1, 2, 3, 4, null]);
    expect(costs.slice(0, 4).reduce<number>((sum, cost) => sum + (cost ?? 0), 0)).toBe(10);
  });
});

describe('mergeCandidates（D35、D36）', () => {
  const target = ind({ uid: 'tttttttttttt', creatureId: '001', level: 12 });

  it('只要同一个 creatureId，不要目标本身，不要队伍里的，按等级从低到高', () => {
    const save = saveWith(
      [
        target,
        ind({ uid: 'hhhhhhhhhhhh', creatureId: '001', level: 30 }),
        ind({ uid: 'llllllllllll', creatureId: '001', level: 3 }),
        ind({ uid: 'mmmmmmmmmmmm', creatureId: '001', level: 20 }),
        ind({ uid: 'oooooooooooo', creatureId: '002', level: 1 }),
        ind({ uid: 'ssssssssssss', creatureId: '001', level: 1 }),
      ],
      ['tttttttttttt', 'ssssssssssss'],
    );
    expect(mergeCandidates(save, 'tttttttttttt').map((item) => item.uid)).toEqual([
      'llllllllllll',
      'mmmmmmmmmmmm',
      'hhhhhhhhhhhh',
    ]);
  });

  it('同系的不同形态不算同种（D35）：警告虫和缺陷甲', () => {
    const save = saveWith(
      [target, ind({ uid: 'eeeeeeeeeeee', creatureId: '002', level: 16 })],
      ['tttttttttttt'],
    );
    expect(mergeCandidates(save, 'tttttttttttt')).toEqual([]);
  });

  it('目标不存在时返回空数组', () => {
    expect(mergeCandidates(saveWith([target], []), 'zzzzzzzzzzzz')).toEqual([]);
  });

  it('防守队成员也不能当材料（C3，和队伍成员一样排除）', () => {
    const save = {
      ...saveWith(
        [
          target,
          ind({ uid: 'dddddddddddd', creatureId: '001', level: 2 }),
          ind({ uid: 'eeeeeeeeeeee', creatureId: '001', level: 3 }),
        ],
        ['tttttttttttt'],
      ),
      defense: ['dddddddddddd'],
    };
    expect(mergeCandidates(save, 'tttttttttttt').map((item) => item.uid)).toEqual(['eeeeeeeeeeee']);
  });
});

describe('mergeBranch 合并分支（D33、D36）', () => {
  const target = ind({ uid: 'tttttttttttt', creatureId: '001', level: 12, exp: 40 });
  const material = ind({ uid: 'mmmmmmmmmmmm', creatureId: '001', level: 7 });
  const other = ind({ uid: 'oooooooooooo', creatureId: '001', level: 9 });

  it('数量不对、材料重复、材料不是同种或在队伍里、目标是 LTS 都抛错', () => {
    const save = saveWith([target, material, other], ['tttttttttttt']);
    expect(() => mergeBranch(save, 'tttttttttttt', [], NOW)).toThrow();
    expect(() =>
      mergeBranch(save, 'tttttttttttt', ['mmmmmmmmmmmm', 'oooooooooooo'], NOW),
    ).toThrow();
    expect(() => mergeBranch(save, 'tttttttttttt', ['zzzzzzzzzzzz'], NOW)).toThrow();
    expect(() => mergeBranch(save, 'tttttttttttt', ['tttttttttttt'], NOW)).toThrow();

    const inTeam = saveWith([target, material], ['tttttttttttt', 'mmmmmmmmmmmm']);
    expect(() => mergeBranch(inTeam, 'tttttttttttt', ['mmmmmmmmmmmm'], NOW)).toThrow();

    const lts = saveWith([{ ...target, stage: 'lts' }, material], ['tttttttttttt']);
    expect(() => mergeBranch(lts, 'tttttttttttt', ['mmmmmmmmmmmm'], NOW)).toThrow();
  });

  it('合法时：目标升一阶，其他字段不变，材料删掉，日志 tone 为 ok', () => {
    const save = saveWith([target, material], ['tttttttttttt']);
    const next = mergeBranch(save, 'tttttttttttt', ['mmmmmmmmmmmm'], NOW + 5);

    expect(next.collection).toEqual([{ ...target, stage: 'beta' }]);
    expect(next.collection[0]).toMatchObject({ level: 12, exp: 40, uid: 'tttttttttttt' });
    expect(next.team).toEqual(['tttttttttttt']);
    expect(next.log[0]).toEqual({
      at: NOW + 5,
      text: 'merged: 警告虫 → v1.2-beta',
      tone: 'ok',
    });
  });

  it('更新 bestStage：只升不降（图鉴里已经记过更高的阶段，升阶时不会被降回去）', () => {
    const base = saveWith([target, material], ['tttttttttttt']);
    const withRecord: SaveV10 = {
      ...base,
      dex: { ...base.dex, bestStage: { '001': 'rc' } },
    };
    const next = mergeBranch(withRecord, 'tttttttttttt', ['mmmmmmmmmmmm'], NOW);
    expect(next.dex.bestStage['001']).toBe('rc');

    const fresh = mergeBranch(base, 'tttttttttttt', ['mmmmmmmmmmmm'], NOW);
    expect(fresh.dex.bestStage['001']).toBe('beta');
  });

  it('一路从 alpha 合并到 LTS，共用掉 10 只，每一步的材料数量都对', () => {
    const copies = Array.from({ length: 10 }, (_, i) =>
      ind({ uid: `m${String(i).padStart(11, '0')}`, creatureId: '001', level: 5 + i }),
    );
    let save = saveWith([target, ...copies], ['tttttttttttt']);
    // alpha 合并 1 只 → beta，beta 2 只 → rc，rc 3 只 → stable，stable 4 只 → LTS
    for (const expected of ['beta', 'rc', 'stable', 'lts'] as const) {
      const current = save.collection.find((item) => item.uid === 'tttttttttttt');
      const cost = current === undefined ? null : mergeCostOf(current);
      const picked = mergeCandidates(save, 'tttttttttttt')
        .slice(0, cost ?? 0)
        .map((item) => item.uid);
      save = mergeBranch(save, 'tttttttttttt', picked, NOW);
      expect(save.collection.find((item) => item.uid === 'tttttttttttt')?.stage).toBe(expected);
    }

    expect(save.collection).toHaveLength(1);
    expect(save.dex.bestStage['001']).toBe('lts');
    expect(mergeCandidates(save, 'tttttttttttt')).toEqual([]);
    expect(() => mergeBranch(save, 'tttttttttttt', [], NOW)).toThrow();
  });
});

describe('mergeCandidates 的 excluded（C4，4.4：交换中的个体不能当目标也不能当材料）', () => {
  it('交换中的个体不能当材料', () => {
    const target = ind({ uid: 'tttttttttttt', creatureId: '001' });
    const locked = ind({ uid: 'llllllllllll', creatureId: '001', level: 3 });
    const free = ind({ uid: 'ffffffffffff', creatureId: '001', level: 4 });
    const save = saveWith([target, locked, free], ['tttttttttttt']);
    expect(mergeCandidates(save, 'tttttttttttt', ['llllllllllll']).map((item) => item.uid)).toEqual(
      ['ffffffffffff'],
    );
  });

  it('目标本身在 excluded 里（交换中）时没有候选', () => {
    const target = ind({ uid: 'tttttttttttt', creatureId: '001' });
    const other = ind({ uid: 'ffffffffffff', creatureId: '001' });
    const save = saveWith([target, other], ['tttttttttttt']);
    expect(mergeCandidates(save, 'tttttttttttt', ['tttttttttttt'])).toEqual([]);
  });
});

describe('canMergeNow / mergeTargetFor（09 R51、R52）', () => {
  // a：beta 要 2 只材料；b、c：alpha 各要 1 只；d：别的种
  const a = ind({ uid: 'a', stage: 'beta', level: 25 });
  const b = ind({ uid: 'b', level: 8 });
  const c = ind({ uid: 'c', level: 3 });
  const d = ind({ uid: 'd', creatureId: '002' });

  it('材料够才能合并；LTS、防守队、交换中的不能当目标', () => {
    const save = saveWith([a, b, c, d], []);
    expect(canMergeNow(save, 'a')).toBe(true);
    expect(canMergeNow(save, 'b')).toBe(true);
    expect(canMergeNow(save, 'd')).toBe(false);
    expect(canMergeNow({ ...save, defense: ['a'] }, 'a')).toBe(false);
    expect(canMergeNow(save, 'a', ['a'])).toBe(false);
    expect(canMergeNow(saveWith([ind({ uid: 'x', stage: 'lts' }), b], []), 'x')).toBe(false);
  });

  it('材料在队伍里不算', () => {
    expect(canMergeNow(saveWith([a, b, c], ['b']), 'a')).toBe(false);
  });

  it('能当材料时挑阶段最高的目标', () => {
    const save = saveWith([a, b, c, d], []);
    expect(mergeTargetFor(save, 'c')?.uid).toBe('a');
    expect(mergeTargetFor(save, 'a')?.uid).toBe('b');
  });

  it('同种只有自己、或者自己在队伍里不能当材料：null', () => {
    expect(mergeTargetFor(saveWith([a, b, c, d], []), 'd')).toBeNull();
    expect(mergeTargetFor(saveWith([a, b, c], ['c']), 'c')).toBeNull();
  });
});

describe('打工中的不能合并（11 文档 W15）', () => {
  /** 同种两只：t 是目标，m 是材料（alpha 合并只要 1 只）。 */
  const t = ind({ uid: 'tttttttttttt', creatureId: '001', level: 3 });
  const m = ind({ uid: 'mmmmmmmmmmmm', creatureId: '001', level: 4 });
  const free = saveWith([t, m], []);

  it('材料在打工中：不能当材料，也不能合并', () => {
    const busy: SaveV10 = { ...free, dispatch: { ...free.dispatch, jobs: [workingJob([m.uid])] } };
    expect(canMergeNow(free, t.uid)).toBe(true);
    expect(mergeCandidates(busy, t.uid)).toEqual([]);
    expect(canMergeNow(busy, t.uid)).toBe(false);
    expect(mergeTargetFor(busy, m.uid)).toBeNull();
    expect(() => mergeBranch(busy, t.uid, [m.uid], NOW)).toThrow('打工中的精灵不能当材料');
  });

  it('目标在打工中：不能当目标，也不能合并', () => {
    const busy: SaveV10 = { ...free, dispatch: { ...free.dispatch, jobs: [workingJob([t.uid])] } };
    expect(canMergeNow(busy, t.uid)).toBe(false);
    expect(mergeCandidates(busy, t.uid)).toEqual([]);
    expect(() => mergeBranch(busy, t.uid, [m.uid], NOW)).toThrow('打工中的精灵不能合并');
  });
});

describe('autoMergePlan / applyMergePlan（一键合并）', () => {
  it('挑阶段最高的那只当目标，材料先用阶段低、等级低的，能升几阶升几阶', () => {
    const save = saveWith(
      [
        ind({ uid: 'best', stage: 'beta', level: 25 }),
        ind({ uid: 'low1', level: 2 }),
        ind({ uid: 'low2', level: 3 }),
        ind({ uid: 'high', level: 18 }),
        ind({ uid: 'oth', creatureId: '002', level: 1 }),
      ],
      [],
    );
    const plan = autoMergePlan(save, '001');
    // beta → rc 要 2 只，rc → stable 要 3 只，只剩 1 只不够
    expect(plan).toEqual({
      targetUid: 'best',
      steps: [{ from: 'beta', to: 'rc', materialUids: ['low1', 'low2'] }],
    });
    const after = applyMergePlan(save, plan!, NOW);
    expect(after.collection.map((item) => item.uid)).toEqual(['best', 'high', 'oth']);
    expect(after.collection[0].stage).toBe('rc');
  });

  it('材料够时一路升到 LTS，每一步一条日志', () => {
    const others = Array.from({ length: 10 }, (_, i) => ind({ uid: `m${i}`, level: 1 + i }));
    const save = saveWith([ind({ uid: 'top', level: 20 }), ...others], []);
    const plan = autoMergePlan(save, '001');
    expect(plan?.steps.map((step) => step.to)).toEqual(['beta', 'rc', 'stable', 'lts']);
    expect(plan?.steps.map((step) => step.materialUids.length)).toEqual([1, 2, 3, 4]);
    const after = applyMergePlan(save, plan!, NOW);
    expect(after.collection).toHaveLength(1);
    expect(after.collection[0].stage).toBe('lts');
    expect(after.log.slice(0, 4).every((entry) => entry.text.startsWith('merged:'))).toBe(true);
  });

  it('闪光的、队伍里的、阶段比目标高的不当材料；最好那只凑不够就不合并，不换差的那只去吃好的', () => {
    const top = ind({ uid: 'top', level: 10 });
    const shiny = ind({ uid: 'shy', level: 1, shiny: true });
    const lts = ind({ uid: 'lts', stage: 'lts', level: 55 });
    const tm = ind({ uid: 'tm', level: 2 });
    expect(autoMergePlan(saveWith([top, shiny, lts, tm], ['tm']), '001')).toBeNull();
    expect(autoMergePlan(saveWith([top, shiny, lts, tm], []), '001')).toEqual({
      targetUid: 'top',
      steps: [{ from: 'alpha', to: 'beta', materialUids: ['tm'] }],
    });
  });

  it('防守队、交换中、打工中、LTS 的不当目标；一阶都升不了返回 null', () => {
    const a = ind({ uid: 'a', level: 10 });
    const b = ind({ uid: 'b', level: 5 });
    expect(autoMergePlan(saveWith([a, b], []), '001')?.targetUid).toBe('a');
    expect(autoMergePlan({ ...saveWith([a, b], []), defense: ['a'] }, '001')).toBeNull();
    expect(autoMergePlan(saveWith([a, b], []), '001', ['a'])).toBeNull();
    expect(autoMergePlan(saveWith([a, { ...b, shiny: true }], []), '001')).toBeNull();
    expect(autoMergePlan(saveWith([ind({ uid: 'x', stage: 'lts' }), a], []), '001')).toBeNull();
    expect(autoMergePlan(saveWith([a], []), '001')).toBeNull();
  });
});

/** 占位用的进行中工单：派出去的是 uids（只为让这些个体显示为打工中）。 */
function workingJob(uids: string[]): Job {
  return {
    ticket: { id: 'job-1', templateId: 'hotfix', difficulty: 'easy', slots: 1, level: 5, reqs: [] },
    uids,
    startedAt: NOW,
    endsAt: NOW + 1,
    chance: 0.9,
  };
}
