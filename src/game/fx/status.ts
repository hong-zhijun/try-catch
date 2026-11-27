import { FX_DEPTH, tweenAsync, type FxContext, type FxSpec } from './context';
import { makePayload } from './glyph';

/** 便利贴挂在目标的右上角：横向和纵向的偏移（相对目标尺寸）。 */
const STICKER_DX = 0.3;
const STICKER_DY = -0.38;
/** 波浪线贴在目标脚下（相对目标尺寸）。 */
const SQUIGGLE_DY = 0.42;
/** 出现时从 0.6 倍弹到 1 倍，占总时长的前 POP_SHARE；结束前占 FADE_SHARE 的时间淡出。 */
const POP_START = 0.6;
const POP_SHARE = 0.2;
const FADE_SHARE = 0.25;

/**
 * 状态：挂在目标身上的小图形（便利贴、波浪线），跟着目标，持续到这一步结束（默认 600ms）。
 */
export async function playStatus(ctx: FxContext, spec: FxSpec): Promise<void> {
  const { scene, to } = ctx;
  const scale = spec.step.scale ?? 1;
  const squiggle = spec.step.glyph === 'squiggle';
  const payload = makePayload(ctx, spec.step, spec.paint, to.size * 0.35, 'glow');
  payload.setDepth(FX_DEPTH.status);

  const progress = { t: 0 };
  const place = (): void => {
    const t = progress.t;
    payload.setPosition(
      to.x + (squiggle ? 0 : to.size * STICKER_DX),
      to.y + (squiggle ? to.size * SQUIGGLE_DY : to.size * STICKER_DY),
    );
    const pop = Math.min(1, t / POP_SHARE);
    payload.setScale(scale * (POP_START + (1 - POP_START) * pop));
    payload.setAlpha(t > 1 - FADE_SHARE ? (1 - t) / FADE_SHARE : 1);
  };
  place();

  await tweenAsync(
    scene,
    { targets: progress, t: 1, duration: spec.durationMs, ease: 'Linear', onUpdate: place },
    () => payload.destroy(),
  );
}
