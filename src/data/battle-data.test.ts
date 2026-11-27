import { describe, expect, it } from 'vitest';
import { baseStats } from './base-stats';
import { creatures } from './creatures';
import { learnsetOf } from './learnsets';
import { skills } from './skills';
import type { BaseStats, FamilyId } from './types';

/** 第 3 节表里的「总和」列，用来核对基础值没有录错。 */
const expectedTotals: Record<string, number> = {
  '001': 200,
  '002': 260,
  '003': 338,
  '004': 320,
  '005': 280,
  '006': 230,
  '007': 290,
  '008': 320,
  '009': 190,
  '010': 360,
  '011': 200,
  '012': 260,
  '013': 240,
  '014': 312,
  '015': 200,
  '016': 260,
  '017': 240,
  '018': 312,
  '019': 320,
  '020': 320,
  '021': 200,
  '022': 260,
  '023': 240,
  '024': 312,
  '025': 200,
  '026': 200,
  '027': 260,
  '028': 240,
  '029': 280,
  '030': 200,
  '031': 260,
  '032': 338,
  '033': 320,
  '034': 360,
};

/** 冗长豆一系的专属技能（B1 第 2 节），不算在「每族群 5 个」里。 */
const EXCLUSIVE = ['stack-abstract-factory', 'stack-enterprise-bus'];
/** 办公物件系的状态技能（B6a），同样不算在「每族群 5 个」里，只出现在 022、025 的学习表里。 */
const STATUS_SKILLS = ['office-paper-jam', 'office-sticky-trap'];
/** B6b 的分身（016）和拖会（024）技能，同样不算在「每族群 5 个」里，各只出现在一只精灵的学习表里。 */
const BONUS_SKILLS = ['stack-summon-bean', 'office-realign'];
/** B8 的编辑器隐藏技能（每种编辑器一个，只有该编辑器的个体能在 Lv.20 学会），族群为 null，不算在族群的 5 个里。 */
const EDITOR = [
  'editor-vim',
  'editor-emacs',
  'editor-vscode',
  'editor-jetbrains',
  'editor-sublime',
  'editor-notepad',
];
const EXTRA = [...EXCLUSIVE, ...STATUS_SKILLS, ...BONUS_SKILLS, ...EDITOR];
const FAMILIES: FamilyId[] = ['bug', 'stack', 'office', 'life', 'mystic'];

function total(s: BaseStats): number {
  return s.hp + s.atk + s.def + s.spd;
}

describe('基础值', () => {
  it('34 只精灵都有基础值，四项都是正整数', () => {
    expect(Object.keys(baseStats).sort()).toEqual(creatures.map((c) => c.id).sort());
    for (const c of creatures) {
      const b = baseStats[c.id];
      for (const v of [b.hp, b.atk, b.def, b.spd]) {
        expect(Number.isInteger(v) && v > 0, `${c.id} 的数值 ${v}`).toBe(true);
      }
    }
  });

  it('每只的总和等于第 3 节表里的「总和」', () => {
    expect(Object.keys(expectedTotals)).toHaveLength(34);
    for (const c of creatures) {
      expect(total(baseStats[c.id]), c.id).toBe(expectedTotals[c.id]);
    }
  });

  it('等级进化的形态，基础值总和是前一形态的 1.2–1.4 倍', () => {
    let checked = 0;
    for (const c of creatures) {
      const ev = c.evolution;
      if (!ev || ev.level === undefined) continue;
      checked += 1;
      const ratio = total(baseStats[c.id]) / total(baseStats[ev.from]);
      expect(ratio >= 1.2 && ratio <= 1.4, `${c.id} 相对 ${ev.from} 为 ${ratio}`).toBe(true);
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('技能表', () => {
  it('共 41 个（B8 加了 6 个编辑器技能），id 唯一', () => {
    expect(skills).toHaveLength(41);
    expect(new Set(skills.map((s) => s.id)).size).toBe(41);
  });

  it('通用 4 个（编辑器技能 6 个也是通用，B8）；每个族群 5 个模板技能；专属 2 个都在技术栈系；状态技能 2 个都在办公物件系', () => {
    expect(skills.filter((s) => s.family === null && !EDITOR.includes(s.id))).toHaveLength(4);
    expect(skills.filter((s) => EDITOR.includes(s.id))).toHaveLength(6);
    for (const f of FAMILIES) {
      const own = skills.filter((s) => s.family === f && !EXTRA.includes(s.id));
      expect(own, f).toHaveLength(5);
    }
    const exclusive = skills.filter((s) => EXCLUSIVE.includes(s.id));
    expect(exclusive.map((s) => s.family)).toEqual(['stack', 'stack']);
    const status = skills.filter((s) => STATUS_SKILLS.includes(s.id));
    expect(status.map((s) => s.family)).toEqual(['office', 'office']);
    expect(skills.find((s) => s.id === 'stack-summon-bean')?.family).toBe('stack');
    expect(skills.find((s) => s.id === 'office-realign')?.family).toBe('office');
  });

  it('卡纸只在 022 的学习表里（Lv.32 学会），粘住只在 025 的学习表里（Lv.5 学会）', () => {
    const ownersOf = (id: string) =>
      creatures.filter((c) => learnsetOf(c.id).some((e) => e.skill === id)).map((c) => c.id);
    expect(ownersOf('office-paper-jam')).toEqual(['022']);
    expect(ownersOf('office-sticky-trap')).toEqual(['025']);
    expect(learnsetOf('022').find((e) => e.skill === 'office-paper-jam')?.level).toBe(32);
    expect(learnsetOf('025').find((e) => e.skill === 'office-sticky-trap')?.level).toBe(5);
  });

  it('命中在 1–100，威力不小于 0；威力为 0 的技能必须有附加效果（回复、分身或拖会）', () => {
    for (const s of skills) {
      expect(s.accuracy >= 1 && s.accuracy <= 100, `${s.id} 命中 ${s.accuracy}`).toBe(true);
      expect(s.power >= 0, `${s.id} 威力 ${s.power}`).toBe(true);
      if (s.power === 0) {
        expect(
          s.effects?.some(
            (e) => e.kind === 'heal' || e.kind === 'decoy' || e.kind === 'field-drain',
          ),
          `${s.id} 威力为 0 但没有附加效果`,
        ).toBe(true);
      }
    }
  });
});

describe('学习表', () => {
  it('引用的技能都存在，等级在 1–60，Lv.1 至少能学会 2 个技能', () => {
    const known = new Set(skills.map((s) => s.id));
    for (const c of creatures) {
      const entries = learnsetOf(c.id);
      for (const e of entries) {
        expect(known.has(e.skill), `${c.id} 引用了不存在的技能 ${e.skill}`).toBe(true);
        expect(e.level >= 1 && e.level <= 60, `${c.id} 的等级 ${e.level}`).toBe(true);
      }
      const lv1 = new Set(entries.filter((e) => e.level <= 1).map((e) => e.skill));
      expect(lv1.size, `${c.id} 在 Lv.1 能学会的技能数`).toBeGreaterThanOrEqual(2);
    }
  });

  it('两个冗长豆专属技能只出现在 015、016 的学习表里', () => {
    for (const id of EXCLUSIVE) {
      const owners = creatures
        .filter((c) => learnsetOf(c.id).some((e) => e.skill === id))
        .map((c) => c.id);
      expect(owners.length, `${id} 至少要有一个学习者`).toBeGreaterThan(0);
      expect(
        owners.every((o) => o === '015' || o === '016'),
        `${id} 出现在 ${owners.join('、')}`,
      ).toBe(true);
    }
  });

  it('召唤小豆子只在 016 的学习表里（Lv.34 学会），再对齐一下只在 024 的学习表里（Lv.38 学会）', () => {
    const ownersOf = (id: string) =>
      creatures.filter((c) => learnsetOf(c.id).some((e) => e.skill === id)).map((c) => c.id);
    expect(ownersOf('stack-summon-bean')).toEqual(['016']);
    expect(ownersOf('office-realign')).toEqual(['024']);
    expect(learnsetOf('016').find((e) => e.skill === 'stack-summon-bean')?.level).toBe(34);
    expect(learnsetOf('024').find((e) => e.skill === 'office-realign')?.level).toBe(38);
  });
});

describe('B6b 的被动配置（02 文档 4.2）', () => {
  it('七种被动配在对应精灵上，参数与任务说明一致', () => {
    const passivesOfId = (id: string) => creatures.find((c) => c.id === id)?.passives ?? [];
    expect(passivesOfId('007')).toEqual([{ kind: 'grow-each-turn', atk: 1.05, hp: 0.04, spd: 0.92, maxStacks: 5 }]);
    expect(passivesOfId('014')).toEqual([{ kind: 'ban-repeat' }]);
    expect(passivesOfId('017')).toEqual([{ kind: 'random-family' }]);
    expect(passivesOfId('019')).toEqual([{ kind: 'revive', chance: 0.5 }]);
    expect(passivesOfId('020')).toEqual([{ kind: 'self-hit', chance: 0.2 }]);
    expect(passivesOfId('027')).toEqual([{ kind: 'rest-after', turns: 3 }]);
    expect(passivesOfId('031')).toEqual([{ kind: 'delayed-moves' }]);
  });
});
