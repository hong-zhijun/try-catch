import { describe, expect, it } from 'vitest';
import { skillIconUrl } from './skill-icon';

describe('skillIconUrl', () => {
  it('没有 highlight 的普通技能没有图标', () => {
    expect(skillIconUrl({ id: 'common-poke' })).toBeNull();
  });

  it('必杀和专属技能的图标地址是 /assets/skills/{技能 id}.webp', () => {
    expect(skillIconUrl({ id: 'bug-blue-screen', highlight: 'ultimate' })).toBe(
      '/assets/skills/bug-blue-screen.webp',
    );
    expect(skillIconUrl({ id: 'editor-vim', highlight: 'signature' })).toBe(
      '/assets/skills/editor-vim.webp',
    );
  });
});
