import type { FxColor } from '../../data/skill-fx';
import { theme } from '../../ui/theme';

/** 一种颜色的几种写法：图形用的数字（0xRRGGBB）、文字用的 CSS 字符串、透明度。颜色都从 theme 来。 */
export interface FxPaint {
  readonly num: number;
  readonly css: string;
  readonly alpha: number;
}

const HEX = /^#([0-9a-fA-F]{6})$/;
const RGBA = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/;

/** 解析 theme 里的颜色字符串：#RRGGBB 或 rgba(r,g,b,a)。 */
export function parsePaint(value: string): FxPaint {
  const hex = HEX.exec(value);
  if (hex !== null) {
    return { num: parseInt(hex[1], 16), css: value, alpha: 1 };
  }
  const rgba = RGBA.exec(value);
  if (rgba !== null) {
    const r = Number(rgba[1]);
    const g = Number(rgba[2]);
    const b = Number(rgba[3]);
    return { num: (r << 16) | (g << 8) | b, css: value, alpha: Number(rgba[4]) };
  }
  throw new Error(`特效无法解析的颜色：${value}`);
}

/** 颜色名对应的 theme 颜色（'seal' 即 --c-seal）。 */
export function paintOf(name: FxColor): FxPaint {
  const value = (theme as Record<string, string>)[`--c-${name}`];
  if (value === undefined) {
    throw new Error(`theme 里没有颜色 --c-${name}`);
  }
  return parsePaint(value);
}
