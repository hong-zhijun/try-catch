import { describe, expect, it } from 'vitest';
import { creatures } from '../data/creatures';
import { dispatchTemplates } from '../data/dispatch';
import { refactorConfig } from '../data/refactor-config';
import { editors, traitConfig } from '../data/traits';
import type { Job, Ticket } from './dispatch';
import {
  busyReasonOf,
  editorEffectText,
  flipSchedule,
  flipScheduleBlockedReason,
  formatIndent,
  formatIndentBlockedReason,
  indentEffectText,
  pairBlockedReason,
  pairExpPreview,
  pairProgram,
  pairsLeft,
  reinstallEditor,
  reinstallEditorBlockedReason,
  scheduleEffectText,
} from './refactor';
import { createRng } from './rng';
import { newSave, parseSave, type Individual, type SaveV10 } from './save';
import { skillFieldsOf } from './stats';
import { gameDay } from './supply';

function at(month: number, day: number, hour: number, minute = 0): number {
  return new Date(2026, month - 1, day, hour, minute).getTime();
}

const DAY1_1000 = at(12, 3, 10, 0);
const DAY2_0559 = at(12, 4, 5, 59);
const DAY2_0600 = at(12, 4, 6, 0);

function makeInd(
  uid: string,
  creatureId: string,
  level = 10,
  overrides: Partial<Individual> = {},
): Individual {
  const traits = overrides.traits ?? { indent: 'space', schedule: 'early', editor: 'Vim' };
  const skills = skillFieldsOf(creatureId, level, traits);
  return {
    uid,
    creatureId,
    level,
    exp: 0,
    stage: 'alpha',
    traits,
    shiny: false,
    caughtAt: DAY1_1000,
    location: 'workspace',
    reviewed: false,
    learned: skills.learned,
    loadout: skills.loadout,
    ...overrides,
  };
}

function saveWith(points: number, ...collection: Individual[]): SaveV10 {
  const base = newSave(DAY1_1000, createRng(1));
  return {
    ...base,
    collection,
    team: collection.slice(0, 1).map((item) => item.uid),
    defense: collection.slice(0, 1).map((item) => item.uid),
    supplies: { ...base.supplies, points },
  };
}

function withWorkingJob(save: SaveV10, uids: string[]): SaveV10 {
  const tpl = dispatchTemplates[0];
  const ticket: Ticket = {
    id: 't1',
    templateId: tpl.id,
    difficulty: tpl.difficulty,
    slots: uids.length,
    level: 5,
    reqs: [],
  };
  const job: Job = {
    ticket,
    uids,
    startedAt: DAY1_1000,
    endsAt: DAY1_1000 + 3_600_000,
    chance: 0.9,
  };
  return {
    ...save,
    dispatch: { ...save.dispatch, dayKey: gameDay(DAY1_1000), jobs: [job] },
  };
}

describe('忙碌与存在性校验', () => {
  it('打工中或交换锁定中的个体不能重构或结对走查，出战与防守队中个体不受影响', () => {
    const a = makeInd('u1', '001', 15);
    const b = makeInd('u2', '004', 5);
    const idleSave = saveWith(100, a, b);

    // a 在出战队伍与防守队里，但未打工也未锁定，允许操作
    expect(busyReasonOf(idleSave, 'u1', [])).toBeNull();
    expect(formatIndentBlockedReason(idleSave, 'u1', [])).toBeNull();
    expect(pairBlockedReason(idleSave, 'u1', 'u2', DAY1_1000, [])).toBeNull();

    // 不存在的 uid
    expect(busyReasonOf(idleSave, 'missing', [])).toBe('收藏里没有这只');

    // 交换锁定中
    expect(busyReasonOf(idleSave, 'u1', ['u1'])).toBe('交换中');
    expect(formatIndentBlockedReason(idleSave, 'u1', ['u1'])).toBe('交换中');
    expect(flipScheduleBlockedReason(idleSave, 'u1', ['u1'])).toBe('交换中');
    expect(reinstallEditorBlockedReason(idleSave, 'u1', null, ['u1'])).toBe('交换中');
    expect(pairBlockedReason(idleSave, 'u1', 'u2', DAY1_1000, ['u1'])).toBe('导师交换中');
    expect(pairBlockedReason(idleSave, 'u1', 'u2', DAY1_1000, ['u2'])).toBe('新人交换中');
    expect(() => formatIndent(idleSave, 'u1', DAY1_1000, ['u1'])).toThrow('交换中');

    // 打工中
    const workingSave = withWorkingJob(idleSave, ['u2']);
    expect(busyReasonOf(workingSave, 'u2', [])).toBe('打工中');
    expect(formatIndentBlockedReason(workingSave, 'u2', [])).toBe('打工中');
    expect(pairBlockedReason(workingSave, 'u1', 'u2', DAY1_1000, [])).toBe('新人打工中');
    expect(() => pairProgram(workingSave, 'u1', 'u2', DAY1_1000, [])).toThrow('新人打工中');
  });
});

describe('三项词条重构', () => {
  it('Prettier 格式化消耗 15 复用点，在 space 与 tab 间切换并写日志', () => {
    const pet = makeInd('u1', '001', 10, {
      traits: { indent: 'tab', schedule: 'early', editor: 'Vim' },
    });
    const save = saveWith(40, pet);
    const name = creatures.find((c) => c.id === '001')!.name;

    const first = formatIndent(save, 'u1', DAY1_1000);
    expect(first.report).toEqual({
      kind: 'indent',
      uid: 'u1',
      cost: refactorConfig.costs.formatIndent,
      from: 'tab',
      to: 'space',
    });
    expect(first.save.supplies.points).toBe(25);
    expect(first.save.collection[0].traits.indent).toBe('space');
    expect(first.save.log[0].text).toBe(`refactor: ${name} Prettier 格式化 → 空格派`);

    const second = formatIndent(first.save, 'u1', DAY1_1000);
    expect(second.save.supplies.points).toBe(10);
    expect(second.save.collection[0].traits.indent).toBe('tab');
    expect(second.save.log[0].text).toBe(`refactor: ${name} Prettier 格式化 → Tab 派`);

    // 剩 10 点不足 15 点
    expect(formatIndentBlockedReason(second.save, 'u1')).toContain('复用点不足');
    expect(() => formatIndent(second.save, 'u1', DAY1_1000)).toThrow('复用点不足');
  });

  it('倒时差消耗 15 复用点，在 early 与 night 间切换并写日志', () => {
    const pet = makeInd('u1', '001', 10, {
      traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
    });
    const save = saveWith(20, pet);
    const name = creatures.find((c) => c.id === '001')!.name;

    const flipped = flipSchedule(save, 'u1', DAY1_1000);
    expect(flipped.report).toEqual({
      kind: 'schedule',
      uid: 'u1',
      cost: refactorConfig.costs.flipSchedule,
      from: 'early',
      to: 'night',
    });
    expect(flipped.save.supplies.points).toBe(5);
    expect(flipped.save.collection[0].traits.schedule).toBe('night');
    expect(flipped.save.log[0].text).toBe(`refactor: ${name} 倒时差 → 夜猫型`);

    expect(flipScheduleBlockedReason(flipped.save, 'u1')).toContain('复用点不足');
  });

  it('重装 IDE：随机换装消耗 20 点且不抽到当前编辑器；指定安装消耗 40 点且禁止选当前编辑器', () => {
    const pet = makeInd('u1', '001', 12, {
      traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
    });
    const save = saveWith(100, pet);
    const rng = createRng(42);

    // 随机换装多次，每次都和上一次不同
    let cur = save;
    for (let i = 0; i < 10; i++) {
      const prevEditor = cur.collection[0].traits.editor;
      cur = saveWith(100, cur.collection[0]);
      const res = reinstallEditor(cur, 'u1', null, DAY1_1000, rng);
      expect(res.report.cost).toBe(20);
      expect(res.report.mode).toBe('random');
      expect(res.report.to).not.toBe(prevEditor);
      expect(editors).toContain(res.report.to);
      // Lv.12 未满 20 级，不追加专属技能
      expect(res.report.learnedSkill).toBeNull();
      cur = res.save;
    }

    // 指定安装当前已有的编辑器应拒绝
    const currentEditor = cur.collection[0].traits.editor as (typeof editors)[number];
    expect(reinstallEditorBlockedReason(cur, 'u1', currentEditor)).toBe('已安装该编辑器');
    expect(() => reinstallEditor(cur, 'u1', currentEditor, DAY1_1000, rng)).toThrow(
      '已安装该编辑器',
    );

    // 指定安装别的编辑器消耗 40 点
    const otherEditor = editors.find((e) => e !== currentEditor)!;
    const with50 = saveWith(50, cur.collection[0]);
    const targeted = reinstallEditor(with50, 'u1', otherEditor, DAY1_1000, rng);
    expect(targeted.report.cost).toBe(40);
    expect(targeted.report.mode).toBe('target');
    expect(targeted.save.supplies.points).toBe(10);
    expect(targeted.save.collection[0].traits.editor).toBe(otherEditor);
    expect(targeted.save.log[0].text).toContain(`重装 IDE → ${otherEditor}`);
  });

  it('重装 IDE：Lv.20 及以上自动习得新编辑器专属技能，loadout 满 4 不动、未满自动带上，重复换回不重复学', () => {
    // 满 4 技能个体（Lv.20 Vim）
    const lv20Full = makeInd('u1', '001', 20, {
      traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
    });
    expect(lv20Full.loadout).toHaveLength(4);
    expect(lv20Full.learned).toContain(traitConfig.editorSkill.Vim);

    const save1 = saveWith(200, lv20Full);
    const toEmacs = reinstallEditor(save1, 'u1', 'Emacs', DAY1_1000, createRng(1));
    const afterEmacs = toEmacs.save.collection[0];

    expect(toEmacs.report.learnedSkill).toBe(traitConfig.editorSkill.Emacs);
    expect(toEmacs.report.autoEquipped).toBe(false);
    expect(afterEmacs.learned.at(-1)).toBe(traitConfig.editorSkill.Emacs);
    expect(afterEmacs.loadout).toEqual(lv20Full.loadout);

    // 再换回 Vim：learned 已有 editor-vim，不重复追加
    const backToVim = reinstallEditor(toEmacs.save, 'u1', 'Vim', DAY1_1000, createRng(1));
    expect(backToVim.report.learnedSkill).toBeNull();
    expect(new Set(backToVim.save.collection[0].learned).size).toBe(
      backToVim.save.collection[0].learned.length,
    );

    // loadout 未满 4 个时自动带上新技能
    const lv20Short = makeInd('u2', '001', 20, {
      traits: { indent: 'space', schedule: 'early', editor: 'Vim' },
      loadout: [lv20Full.learned[0], lv20Full.learned[1]],
    });
    const save2 = saveWith(100, lv20Short);
    const toVsCode = reinstallEditor(save2, 'u2', 'VS Code', DAY1_1000, createRng(1));
    expect(toVsCode.report.learnedSkill).toBe(traitConfig.editorSkill['VS Code']);
    expect(toVsCode.report.autoEquipped).toBe(true);
    expect(toVsCode.save.collection[0].loadout).toContain(traitConfig.editorSkill['VS Code']);
    expect(parseSave(toVsCode.save, DAY1_1000)).not.toBeNull();
  });
});

describe('结对走查（Pair Programming）', () => {
  const bugA = creatures.find((c) => c.family === 'bug')!;
  const bugB = creatures.find((c) => c.family === 'bug' && c.id !== bugA.id)!;
  const stackA = creatures.find((c) => c.family === 'stack')!;

  it('经验预览：基础经验 = mentor.level * 20 + stageBonus[stage]，同族群 ×1.5 向下取整', () => {
    const mentor = makeInd('m1', bugA.id, 15, { stage: 'beta' });
    const juniorDiff = makeInd('j1', stackA.id, 5);
    const juniorSame = makeInd('j2', bugB.id, 5);

    const expectedBase = 15 * refactorConfig.expPerMentorLevel + refactorConfig.stageBonus.beta;
    const diffPreview = pairExpPreview(mentor, juniorDiff);
    expect(diffPreview).toEqual({
      baseExp: expectedBase,
      sameFamily: false,
      exp: expectedBase,
    });

    const samePreview = pairExpPreview(mentor, juniorSame);
    expect(samePreview).toEqual({
      baseExp: expectedBase,
      sameFamily: true,
      exp: Math.floor(expectedBase * 1.5),
    });
  });

  it('校验自导自演、导师等级需严格高于新人、新人未达当前阶段等级上限', () => {
    const m10 = makeInd('m10', bugA.id, 10);
    const j10 = makeInd('j10', stackA.id, 10);
    const j20Cap = makeInd('j20', stackA.id, 20, { stage: 'alpha' });
    const m25 = makeInd('m25', bugA.id, 25, { stage: 'beta' });
    const save = saveWith(0, m10, j10, j20Cap, m25);

    expect(pairBlockedReason(save, 'm10', 'm10', DAY1_1000)).toBe('同一只精灵不能自导自演');
    expect(pairBlockedReason(save, 'm10', 'j10', DAY1_1000)).toBe('导师等级必须高于新人');
    expect(pairBlockedReason(save, 'm25', 'j20', DAY1_1000)).toBe('新人已达当前阶段等级上限');
  });

  it('每日免费 3 次，早上 6:00 切日自动归零，升级、学技能、无附加条件进化与存档校验全部生效', () => {
    // 找一只拥有纯等级进化（无 winWindow、无 review）的初始形态精灵
    const evoTarget = creatures.find(
      (c) =>
        c.evolution !== undefined &&
        c.evolution.level !== undefined &&
        c.evolution.winWindow === undefined &&
        c.evolution.review !== true,
    )!;
    const baseId = evoTarget.evolution!.from;
    const evoLevel = evoTarget.evolution!.level!;

    const mentor = makeInd('mentor', bugA.id, 30, { stage: 'beta' });
    const junior = makeInd('junior', baseId, evoLevel - 1, { stage: 'beta' });
    let save = saveWith(0, mentor, junior);

    expect(pairsLeft(save, DAY1_1000)).toBe(refactorConfig.dailyPairs);

    // 第 1 次走查：触发升级与进化
    const first = pairProgram(save, 'mentor', 'junior', DAY1_1000);
    expect(first.report.levelsGained.length).toBeGreaterThan(0);
    expect(first.report.evolvedFrom).toBe(baseId);
    expect(first.report.evolvedTo).toBe(evoTarget.id);
    expect(first.save.collection.find((i) => i.uid === 'junior')!.creatureId).toBe(evoTarget.id);
    expect(first.save.log[0].text).toContain('pair:');
    expect(pairsLeft(first.save, DAY1_1000)).toBe(2);

    // 再走查 2 次把当天额度用完
    const second = pairProgram(first.save, 'mentor', 'junior', DAY1_1000);
    expect(pairsLeft(second.save, DAY1_1000)).toBe(1);
    const third = pairProgram(second.save, 'mentor', 'junior', DAY1_1000);
    expect(pairsLeft(third.save, DAY1_1000)).toBe(0);

    // 第 4 次被拦下，次日 5:59 仍未切日
    expect(pairBlockedReason(third.save, 'mentor', 'junior', DAY1_1000)).toBe('今日结对次数已用完');
    expect(pairsLeft(third.save, DAY2_0559)).toBe(0);

    // 次日 6:00 切日恢复满额 3 次
    expect(pairsLeft(third.save, DAY2_0600)).toBe(3);

    // 时钟往回拨到记录日之前时返回 0 防刷
    expect(pairsLeft(third.save, DAY1_1000 - 86_400_000)).toBe(0);

    save = third.save;
    expect(parseSave(save, DAY1_1000)).not.toBeNull();
  });

  it('带附加条件（winWindow 或未 review）的进化在结对走查中不会误触发', () => {
    const winEvo = creatures.find(
      (c) => c.evolution?.level !== undefined && c.evolution.winWindow !== undefined,
    );
    if (winEvo !== undefined) {
      const evoLv = winEvo.evolution!.level!;
      const mentor = makeInd('m1', bugA.id, evoLv + 10, { stage: 'lts' });
      const junior = makeInd('j1', winEvo.evolution!.from, evoLv - 1, { stage: 'lts' });
      // 选周五下午 13:00 结对走查：因为 won=false，仍不应进化
      const friday1300 = at(11, 27, 13, 0);
      const res = pairProgram(saveWith(0, mentor, junior), 'm1', 'j1', friday1300);
      expect(res.report.evolvedTo).toBeNull();
    }
  });
});

describe('词条属性影响标签辅助函数', () => {
  it('按配置生成缩进、作息和编辑器标签', () => {
    expect(indentEffectText('space')).toBe('体力 +5% · 防御 +5%');
    expect(indentEffectText('tab')).toBe('攻击 +5% · 速度 +5%');
    expect(scheduleEffectText('early')).toBe('06:00–12:00 全属性 +10%');
    expect(scheduleEffectText('night')).toBe('19:00–06:00 全属性 +10%');
    expect(editorEffectText('Vim', 10)).toContain('Lv.20 技能：');
    expect(editorEffectText('Vim', 20)).toContain('专属技能：');
  });
});
