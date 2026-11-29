import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { theme, toPhaserColor } from './theme';

/** 从样张的 :root 块里取出全部 --变量: 值 对。 */
function readSampleRootVars(): Map<string, string> {
  const html = readFileSync(
    fileURLToPath(new URL('../../design/ui-sample.html', import.meta.url)),
    'utf8',
  );
  const block = /:root\s*\{([\s\S]*?)\}/.exec(html);
  if (!block) throw new Error('样张里找不到 :root');
  const body = block[1].replace(/\/\*[\s\S]*?\*\//g, '');
  const vars = new Map<string, string>();
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    vars.set(m[1], m[2].trim());
  }
  return vars;
}

describe('theme 与样张 :root 一致', () => {
  it('样张 :root 的每个变量都在 theme 里，名字和值完全相同', () => {
    const sample = readSampleRootVars();
    expect(sample.size).toBe(46);
    for (const [name, value] of sample) {
      expect(theme, name).toHaveProperty(name);
      expect(theme[name as keyof typeof theme], name).toBe(value);
    }
  });
});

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
