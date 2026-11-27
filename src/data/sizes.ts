import type { SizeId } from './types';

/** 体型显示缩放（立绘按这个倍率缩放显示）。初始建议值见 docs/02-creatures.md 第 1 节，可配置。 */
export const sizeScale: Record<SizeId, number> = {
  small: 0.6,
  medium: 0.8,
  large: 1.0,
};

/** 体型在界面上的名字（履历表的「体型 · 小」）。 */
export const sizeLabels: Record<SizeId, string> = {
  small: '小',
  medium: '中',
  large: '大',
};
