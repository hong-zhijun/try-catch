import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { skills } from '../../data/skills';
import type { SkillDef } from '../../data/types';
import { SkillIcon } from './SkillIcon';

function skillOf(id: string): SkillDef {
  const skill = skills.find((item) => item.id === id);
  if (skill === undefined) {
    throw new Error(`没有技能 ${id}`);
  }
  return skill;
}

describe('SkillIcon', () => {
  it('必杀和专属技能渲染图标，地址按技能 id 取，无障碍名称为空', () => {
    const html = renderToStaticMarkup(<SkillIcon skill={skillOf('bug-blue-screen')} />);
    expect(html).toContain('src="/assets/skills/bug-blue-screen.webp"');
    expect(html).toContain('alt=""');
    expect(html).toContain('aria-hidden="true"');
  });

  it('普通技能不渲染任何东西（K3：不放占位图标）', () => {
    expect(renderToStaticMarkup(<SkillIcon skill={skillOf('common-poke')} />)).toBe('');
  });
});
