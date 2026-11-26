import type { SizeId } from './types';

/** 体型显示缩放（立绘按这个倍率缩放显示）。初始建议值见 docs/02-creatures.md 第 1 节，可配置。 */
export const sizeScale: Record<SizeId, number> = {
  small: 0.6,
  medium: 0.8,
  large: 1.0,
};
