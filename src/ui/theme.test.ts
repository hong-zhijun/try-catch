import { describe, expect, it } from 'vitest';
import { theme, toPhaserColor } from './theme';

describe('道馆徽章的颜色（G3）', () => {
  const MEDAL_COLORS = [
    '--c-medal-bronze',
    '--c-medal-bronze-bg',
    '--c-medal-silver',
    '--c-medal-silver-bg',
    '--c-medal-gold',
    '--c-medal-gold-bg',
  ] as const;

  it('铜、银、金各有描边色和淡色底，都是 #RRGGBB 并且在 theme 里', () => {
    for (const name of MEDAL_COLORS) {
      expect(theme[name], name).toMatch(/^#[0-9A-F]{6}$/);
    }
  });
});

describe('toPhaserColor', () => {
  it('把 #RRGGBB 转成 0xRRGGBB', () => {
    expect(toPhaserColor('#E5484D')).toBe(0xe5484d);
    expect(toPhaserColor('#FFFFFF')).toBe(0xffffff);
    expect(toPhaserColor('#000000')).toBe(0);
  });

  it('非 #RRGGBB 格式直接报错', () => {
    expect(() => toPhaserColor('red')).toThrow();
    expect(() => toPhaserColor('#FFF')).toThrow();
    expect(() => toPhaserColor('rgba(0,0,0,.5)')).toThrow();
  });
});
