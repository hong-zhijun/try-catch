import { describe, expect, it } from 'vitest';
import { skills } from '../../data/skills';
import { fxTemplates, skillFx, type FxStep } from '../../data/skill-fx';
import { firstActingStep, groupSteps, impactGroupIndex, markSeen, shortenCutin } from './play';

describe('落点（playFxSteps 的 onImpact）', () => {
  it('增益和必杀演出不算落点，落在第一个打到对方的组', () => {
    const steps: FxStep[] = [
      { template: 'cutin' },
      { template: 'buff', texture: 'glow' },
      { template: 'burst', texture: 'debris' },
    ];
    expect(impactGroupIndex(groupSteps(steps))).toBe(2);
  });

  it('头顶图标和同时播的第一步在同一组，那一组算落点', () => {
    const steps: FxStep[] = [{ template: 'icon' }, { template: 'projectile', parallel: true }];
    expect(impactGroupIndex(groupSteps(steps))).toBe(0);
  });

  it('只有图标和增益的（编辑器的装个插件）没有落点，返回 -1', () => {
    const steps: FxStep[] = [{ template: 'icon' }, { template: 'buff', parallel: true }];
    expect(impactGroupIndex(groupSteps(steps))).toBe(-1);
    expect(impactGroupIndex(groupSteps(skillFx['editor-vscode']))).toBe(-1);
  });

  it('每个必杀的落点都在演出之后（第 0 组是演出）', () => {
    for (const skill of skills.filter((item) => item.highlight === 'ultimate')) {
      expect(impactGroupIndex(groupSteps(skillFx[skill.id])), skill.id).toBeGreaterThan(0);
    }
  });
});

describe('K9：同一只精灵第二次起，必杀演出缩短', () => {
  it('只把演出的时长减半，其他步骤原样，配置本身不动', () => {
    const original = skillFx['bug-blue-screen'];
    const shortened = shortenCutin(original);
    expect(shortened[0].template).toBe('cutin');
    expect(shortened[0].durationMs).toBe(fxTemplates.cutin.durationMs / 2);
    expect(shortened[1]).toBe(original[1]);
    expect(original[0].durationMs).toBeUndefined();
  });
});

describe('K9：登记必杀的使用', () => {
  it('第一次登记返回 false，同一个 key 之后返回 true；不同的 key 互不影响；清空后重新算', () => {
    const seen = new Set<string>();
    expect(markSeen(seen, 'player:001:bug-blue-screen')).toBe(false);
    expect(markSeen(seen, 'player:001:bug-blue-screen')).toBe(true);
    expect(markSeen(seen, 'wild:001:bug-blue-screen')).toBe(false);
    expect(markSeen(seen, 'player:002:bug-blue-screen')).toBe(false);
    seen.clear();
    expect(markSeen(seen, 'player:001:bug-blue-screen')).toBe(false);
  });
});

describe('冲刺看的第一个出招步骤', () => {
  it('跳过开头的必杀演出和头顶图标', () => {
    expect(firstActingStep(skillFx['bug-blue-screen'])?.template).toBe('screen');
    expect(firstActingStep(skillFx['stack-abstract-factory'])?.template).toBe('projectile');
    expect(firstActingStep(skillFx['common-poke'])?.template).toBe('burst');
  });
});
