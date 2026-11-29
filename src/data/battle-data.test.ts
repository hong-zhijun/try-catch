import { describe, expect, it } from 'vitest';
import { baseStats } from './base-stats';
import { creatures } from './creatures';
import { familyTemplate, learnsetOf } from './learnsets';
import { skills } from './skills';
import type { BaseStats, FamilyId, RarityId } from './types';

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
  it('每只精灵都有基础值，四项都是正整数', () => {
    expect(Object.keys(baseStats).sort()).toEqual(creatures.map((c) => c.id).sort());
    for (const c of creatures) {
      const b = baseStats[c.id];
      for (const v of [b.hp, b.atk, b.def, b.spd]) {
        expect(Number.isInteger(v) && v > 0, `${c.id} 的数值 ${v}`).toBe(true);
      }
    }
  });

  it('001–034 每只的总和等于第 3 节表里的「总和」', () => {
    expect(Object.keys(expectedTotals)).toHaveLength(34);
    for (const c of creatures.filter((x) => x.id <= '034')) {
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

/** G1 的招牌技能（10 文档第 3 节，K1）：必杀 5 个（每族群威力最高的那招），专属 12 个。 */
const ULTIMATE = [
  'bug-blue-screen',
  'stack-rewrite-in-rust',
  'office-reply-all',
  'life-all-nighter',
  'mystic-schrodinger',
];
const SIGNATURE = [
  'stack-abstract-factory',
  'stack-enterprise-bus',
  'stack-summon-bean',
  'office-paper-jam',
  'office-sticky-trap',
  'office-realign',
  'editor-vim',
  'editor-emacs',
  'editor-vscode',
  'editor-jetbrains',
  'editor-sublime',
  'editor-notepad',
];

describe('招牌技能（G1，K1、K2）', () => {
  it('恰好 5 个必杀、12 个专属，名单和配置里的 highlight 一致；没有 highlight 的不在名单里', () => {
    const idsOf = (level: 'ultimate' | 'signature') =>
      skills
        .filter((s) => s.highlight === level)
        .map((s) => s.id)
        .sort();
    expect(idsOf('ultimate')).toEqual([...ULTIMATE].sort());
    expect(idsOf('signature')).toEqual([...SIGNATURE].sort());
    expect(skills.filter((s) => s.highlight !== undefined)).toHaveLength(17);
  });

  it('每个族群一个必杀，且是该族群威力最高的一招', () => {
    for (const f of FAMILIES) {
      const ultimates = skills.filter((s) => s.highlight === 'ultimate' && s.family === f);
      expect(ultimates, f).toHaveLength(1);
      const own = skills.filter((s) => s.family === f && !EXTRA.includes(s.id));
      expect(ultimates[0].power, f).toBe(Math.max(...own.map((s) => s.power)));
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

/** 08 文档「数值倾向」列（E2 第 2 节），035–120 逐只核对基础值时用。 */
const TENDENCY: Record<string, string> = {
  '035': '速度高',
  '036': '速度高',
  '037': '速度高',
  '038': '速度高',
  '039': '防御高',
  '040': '防御高',
  '041': '均衡',
  '042': '均衡',
  '043': '攻击、防御高',
  '044': '速度高',
  '045': '均衡',
  '046': '防御高、速度低',
  '047': '防御高、速度低',
  '048': '均衡',
  '049': '体力高',
  '050': '均衡',
  '051': '体力高',
  '052': '速度高',
  '053': '速度高',
  '054': '防御高',
  '055': '均衡',
  '056': '体力高',
  '057': '速度高',
  '058': '体力高',
  '059': '体力高',
  '060': '均衡',
  '061': '防御高',
  '062': '体力高',
  '063': '体力高',
  '064': '速度高',
  '065': '均衡',
  '066': '速度高',
  '067': '均衡',
  '068': '体力高',
  '069': '攻击高',
  '070': '速度高',
  '071': '速度高',
  '072': '防御高',
  '073': '均衡',
  '074': '体力高',
  '075': '体力高',
  '076': '防御高',
  '077': '防御高',
  '078': '速度高',
  '079': '体力高',
  '080': '速度高',
  '081': '攻击高',
  '082': '防御高',
  '083': '防御高',
  '084': '速度高',
  '085': '均衡',
  '086': '体力高、速度低',
  '087': '均衡',
  '088': '攻击高',
  '089': '速度高',
  '090': '速度高',
  '091': '均衡',
  '092': '速度高',
  '093': '均衡',
  '094': '体力高',
  '095': '体力高',
  '096': '攻击、速度高',
  '097': '体力高',
  '098': '体力高',
  '099': '防御高',
  '100': '均衡',
  '101': '体力高',
  '102': '体力高',
  '103': '速度高',
  '104': '均衡',
  '105': '攻击高',
  '106': '速度高',
  '107': '攻击高',
  '108': '均衡',
  '109': '体力、防御高，速度低',
  '110': '攻击高',
  '111': '速度高',
  '112': '体力高',
  '113': '均衡',
  '114': '均衡',
  '115': '体力高',
  '116': '均衡',
  '117': '速度高',
  '118': '攻击高',
  '119': '体力、防御高',
  '120': '均衡',
};

const STAT_OF_NAME = new Map<string, keyof BaseStats>([
  ['体力', 'hp'],
  ['攻击', 'atk'],
  ['防御', 'def'],
  ['速度', 'spd'],
]);
const STAT_KEYS: (keyof BaseStats)[] = ['hp', 'atk', 'def', 'spd'];
/** 稀有度对应的基础值总和区间（E2 第 2 节，没有进化来源时用）。 */
const RARITY_TOTAL: Record<RarityId, [number, number]> = {
  debug: [195, 210],
  info: [235, 260],
  warn: [275, 300],
  error: [315, 340],
  fatal: [355, 370],
};

/** 解析「数值倾向」：「X 高」「X、Y 高」「X 高、Y 低」「体力、防御高，速度低」「均衡」。 */
function parseTendency(text: string): {
  balanced: boolean;
  high: (keyof BaseStats)[];
  low: (keyof BaseStats)[];
} {
  if (text === '均衡') return { balanced: true, high: [], low: [] };
  const high: (keyof BaseStats)[] = [];
  const low: (keyof BaseStats)[] = [];
  let pending: string[] = [];
  for (const token of text.split(/[、，]/)) {
    const m = /^(.*?)([高低])$/.exec(token);
    if (m === null) {
      pending.push(token);
      continue;
    }
    const target = m[2] === '高' ? high : low;
    for (const name of [...pending, m[1]]) {
      const key = STAT_OF_NAME.get(name);
      if (key === undefined) throw new Error(`未知的数值名「${name}」：${text}`);
      target.push(key);
    }
    pending = [];
  }
  if (pending.length > 0) throw new Error(`数值倾向解析不完整：${text}`);
  return { balanced: false, high, low };
}

describe('第二批基础值（035–120，08 文档，E2 第 2 节）', () => {
  const second = creatures.filter((c) => c.id >= '035');

  it('86 只都有数值倾向，且与精灵编号一一对应', () => {
    expect(second).toHaveLength(86);
    expect(Object.keys(TENDENCY).sort()).toEqual(second.map((c) => c.id).sort());
  });

  it('四项都是 30–130 之间的整数', () => {
    for (const c of second) {
      const b = baseStats[c.id];
      for (const k of STAT_KEYS) {
        expect(Number.isInteger(b[k]) && b[k] >= 30 && b[k] <= 130, `${c.id} ${k} = ${b[k]}`).toBe(
          true,
        );
      }
    }
  });

  it('没有进化来源的，总和落在所在稀有度的区间里', () => {
    for (const c of second) {
      if (c.evolution) continue;
      const [lo, hi] = RARITY_TOTAL[c.rarity];
      const sum = total(baseStats[c.id]);
      expect(sum >= lo && sum <= hi, `${c.id} ${c.rarity} 总和 ${sum}，应在 ${lo}–${hi}`).toBe(
        true,
      );
    }
  });

  it('有进化来源的，总和是来源总和的 1.25–1.35 倍', () => {
    let checked = 0;
    for (const c of second) {
      if (!c.evolution) continue;
      checked += 1;
      const ratio = total(baseStats[c.id]) / total(baseStats[c.evolution.from]);
      expect(ratio >= 1.25 && ratio <= 1.35, `${c.id} 相对 ${c.evolution.from} 为 ${ratio}`).toBe(
        true,
      );
    }
    expect(checked).toBe(17);
  });

  it('「数值倾向」：写「X 高」的是四项里最高的，写「X 低」的是最低的，「均衡」四项相差不超过 20', () => {
    for (const c of second) {
      const b = baseStats[c.id];
      const t = parseTendency(TENDENCY[c.id]);
      if (t.balanced) {
        const values = STAT_KEYS.map((k) => b[k]);
        expect(Math.max(...values) - Math.min(...values), `${c.id} 均衡`).toBeLessThanOrEqual(20);
      }
      for (const h of t.high) {
        for (const o of STAT_KEYS.filter((k) => !t.high.includes(k))) {
          expect(b[h] > b[o], `${c.id}「${TENDENCY[c.id]}」：${h} 应高于 ${o}`).toBe(true);
        }
      }
      for (const l of t.low) {
        for (const o of STAT_KEYS.filter((k) => !t.low.includes(k))) {
          expect(b[l] < b[o], `${c.id}「${TENDENCY[c.id]}」：${l} 应低于 ${o}`).toBe(true);
        }
      }
    }
  });

  it('会成长的 059、095 取所在区间的下限附近', () => {
    for (const [id, rarity] of [
      ['059', 'error'],
      ['095', 'warn'],
    ] as const) {
      const passive = creatures.find((c) => c.id === id)?.passives?.[0];
      expect(passive?.kind, id).toBe('grow-each-turn');
      expect(total(baseStats[id]) - RARITY_TOTAL[rarity][0], id).toBeLessThanOrEqual(10);
    }
  });

  it('学习表全部用族群模板，不加额外条目（E2 第 3 节）', () => {
    for (const c of second) {
      expect(learnsetOf(c.id), c.id).toEqual(familyTemplate[c.family]);
    }
  });
});
