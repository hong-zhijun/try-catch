import { FX_DEPTH, quadratic, tweenAsync, type FxContext, type FxSpec } from './context';
import { makePayload } from './glyph';

/** 连发时每颗错开的时间（毫秒）。 */
const STAGGER_MS = 70;
/** 弧顶比两端高出的量，相对施法者的尺寸。 */
const ARC = 0.5;

/**
 * 投射：物体从施法者飞向目标，带一点弧度，到达后结束（默认 300ms）。
 * count 大于 1 时（全员回复的多个弹窗）依次错开发射。第一颗是本体，多出来的才登记为粒子。
 */
export async function playProjectile(ctx: FxContext, spec: FxSpec): Promise<void> {
  const { scene, from, to } = ctx;
  const tasks: Promise<void>[] = [];
  for (let i = 0; i < spec.count; i++) {
    if (i > 0 && !ctx.budget.acquire()) {
      break;
    }
    const payload = makePayload(ctx, spec.step, spec.paint, from.size * 0.45, 'glow');
    payload.setDepth(FX_DEPTH.projectile).setAlpha(0);
    const progress = { t: 0 };
    const place = (): void => {
      const t = progress.t;
      const controlX = (from.x + to.x) / 2;
      const controlY = (from.y + to.y) / 2 - from.size * ARC;
      payload.setPosition(
        quadratic(from.x, controlX, to.x, t),
        quadratic(from.y, controlY, to.y, t),
      );
    };
    place();
    tasks.push(
      tweenAsync(
        scene,
        {
          targets: progress,
          t: 1,
          duration: spec.durationMs,
          delay: i * STAGGER_MS,
          ease: 'Sine.easeIn',
          onStart: () => payload.setAlpha(1),
          onUpdate: place,
        },
        () => {
          payload.destroy();
          if (i > 0) {
            ctx.budget.release();
          }
        },
      ),
    );
  }
  await Promise.all(tasks);
}
