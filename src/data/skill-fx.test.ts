import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { theme } from '../ui/theme';
import { skills } from './skills';
import { familyFx, fxOf, fxTextureNames, skillFx, type FxStep } from './skill-fx';

/** B6b 点名的技能：配置里先写上，技能查不到也不报错，所以这里单独放行。 */
const b6bSkills = ['stack-summon-bean', 'office-realign'];

/** 任务说明里点名要单独配置的技能（B7 第 2 节表格）。 */
const named = [
  'bug-blue-screen',
  'bug-null-ref',
  'stack-rewrite-in-rust',
  'office-reply-all',
  'office-paper-jam',
  'office-sticky-trap',
  'life-all-nighter',
  'mystic-friday-deploy',
  'mystic-schrodinger',
  'common-slack',
  'common-spare',
  ...b6bSkills,
];

function allSteps(): FxStep[] {
  return [...Object.values(skillFx).flat(), ...Object.values(familyFx).flat()];
}

describe('技能特效配置', () => {
  it('skillFx 的键都是存在的技能 id，或是点名的 B6b 技能', () => {
    const ids = new Set(skills.map((skill) => skill.id));
    for (const key of Object.keys(skillFx)) {
      expect(ids.has(key) || b6bSkills.includes(key), key).toBe(true);
    }
  });

  it('任务说明点名的单独配置都有', () => {
    for (const id of named) {
      expect(skillFx[id], id).toBeDefined();
    }
  });

  it('每个写了的颜色名都是 theme 里的 --c- 颜色', () => {
    for (const step of allSteps()) {
      if (step.color !== undefined) {
        expect(theme[`--c-${step.color}` as keyof typeof theme], step.color).toBeDefined();
      }
    }
  });

  it('五个族群和 common 都有默认风格，每个默认风格 1–2 个步骤组（parallel 不另起一组）', () => {
    for (const family of ['bug', 'stack', 'office', 'life', 'mystic', 'common'] as const) {
      const steps = familyFx[family];
      expect(steps.length, family).toBeGreaterThan(0);
      const groups = steps.filter((step) => step.parallel !== true).length;
      expect(groups, family).toBeLessThanOrEqual(2);
    }
  });

  it('parallel 只写在第二步及以后，不能是第一步', () => {
    for (const steps of [...Object.values(skillFx), ...Object.values(familyFx)]) {
      expect(steps[0].parallel, JSON.stringify(steps[0])).not.toBe(true);
    }
  });

  it('贴图名都是 10 张特效贴图之一，并且文件都在 public/assets/fx 里', () => {
    expect(fxTextureNames).toHaveLength(10);
    for (const step of allSteps()) {
      if (step.texture !== undefined) {
        expect(fxTextureNames).toContain(step.texture);
      }
    }
    for (const name of fxTextureNames) {
      expect(existsSync(join(process.cwd(), 'public', 'assets', 'fx', `${name}.webp`)), name).toBe(
        true,
      );
    }
  });

  it('fxOf：查不到的技能按通用处理，不报错', () => {
    expect(fxOf('no-such-skill').family).toBe('common');
    expect(fxOf('no-such-skill').steps).toBe(familyFx.common);
  });

  it('fxOf：单独配置的技能用自己的步骤，没配的用族群默认', () => {
    expect(fxOf('bug-null-ref').steps).toBe(skillFx['bug-null-ref']);
    expect(fxOf('bug-null-ref').family).toBe('bug');
    expect(fxOf('bug-typo').steps).toBe(familyFx.bug);
  });
});
