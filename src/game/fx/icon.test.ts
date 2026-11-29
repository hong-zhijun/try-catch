import { describe, expect, it } from 'vitest';
import { findSkill } from '../../core/stats';
import type { FxSpec, FxContext } from './context';
import { playIcon } from './icon';
import { paintOf } from './paint';

describe('头顶图标（K8）', () => {
  it('图标没有贴图时直接结束，不创建任何画面对象（K4）', async () => {
    const scene = {
      textures: { exists: () => false },
      add: {
        image: () => {
          throw new Error('缺图时不应该创建图片');
        },
      },
    };
    const ctx = {
      scene,
      skill: findSkill('editor-vim'),
      from: { x: 0, y: 0, size: 100, sprite: null },
    } as unknown as FxContext;
    const spec: FxSpec = {
      step: { template: 'icon' },
      durationMs: 600,
      count: 1,
      paint: paintOf('ink'),
    };
    await expect(playIcon(ctx, spec)).resolves.toBeUndefined();
  });
});
