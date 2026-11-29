import { FX_DEPTH, tweenAsync, type FxContext, type FxSpec } from './context';
import { skillTextureKey } from './texture';

/** 图标的边长，相对出招方的尺寸（K8：0.35 倍左右）。step.scale 可以改它。 */
const ICON_SCALE = 0.35;
/** 往上飘的距离（像素），同时淡出。 */
const RISE_PX = 40;
/** 冒出来：从 0.5 倍长到 1 倍，占总时长的前 POP_SHARE。 */
const POP_FROM = 0.5;
const POP_SHARE = 0.25;

/**
 * 专属技能的头顶小图标（K8）：技能图标在出招方头顶冒出来，往上飘约 40px 并淡出（默认 600ms）。
 * 没有贴图时直接结束（返回已完成的 Promise），不报错。不是粒子，不占粒子预算。
 * TODO(规则待定): 「0.35 倍」我按出招方精灵的尺寸算（文档没说是相对精灵还是相对图标原图）；冒出的 0.5 倍起点是我目测定的。
 */
export async function playIcon(ctx: FxContext, spec: FxSpec): Promise<void> {
  const { scene, from } = ctx;
  const key = skillTextureKey(ctx.skill.id);
  if (!scene.textures.exists(key)) {
    return;
  }
  const basePx = from.size * (spec.step.scale ?? ICON_SCALE);
  const image = scene.add.image(from.x, from.y, key).setDepth(FX_DEPTH.headIcon);

  const progress = { t: 0 };
  const place = (): void => {
    const t = progress.t;
    const pop = Math.min(1, t / POP_SHARE);
    const size = basePx * (POP_FROM + (1 - POP_FROM) * pop);
    // 图标底边贴着头顶（精灵上边缘），之后整体往上飘
    const top = from.y - from.size / 2 - size / 2 - RISE_PX * t;
    image
      .setDisplaySize(size, size)
      .setPosition(from.x, top)
      .setAlpha(1 - t);
  };
  place();

  await tweenAsync(
    scene,
    { targets: progress, t: 1, duration: spec.durationMs, ease: 'Sine.easeOut', onUpdate: place },
    () => image.destroy(),
  );
}
