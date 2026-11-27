import type Phaser from 'phaser';
import { FX_DEPTH, tweenAsync, type FxContext, type FxSpec } from './context';
import { makePayload } from './glyph';
import { addTexture } from './texture';

/** 光环从 0.6 倍扩到 1.2 倍（乘 scale）。 */
const HALO_START = 0.6;
const HALO_END = 1.2;
/** 上升的粒子：从施法者身上起飞，升起的高度是这个比例加一个随机比例（相对施法者尺寸）。 */
const RISE_MIN = 0.5;
const RISE_RANGE = 0.3;
/** 粒子的边长（相对施法者尺寸）。 */
const SPARK_RATIO = 0.16;

/**
 * 增益：在施法者身上。光环扩开淡出，上升的粒子从身上飘起来淡出（默认 500ms）。
 */
export async function playBuff(ctx: FxContext, spec: FxSpec): Promise<void> {
  const { scene, from, look } = ctx;
  const scale = spec.step.scale ?? 1;
  const halo = makePayload(ctx, spec.step, spec.paint, from.size * 0.9, 'glow');
  halo
    .setPosition(from.x, from.y)
    .setScale(scale * HALO_START)
    .setDepth(FX_DEPTH.buffHalo);
  const tasks: Promise<void>[] = [
    tweenAsync(scene, {
      targets: halo,
      scaleX: scale * HALO_END,
      scaleY: scale * HALO_END,
      alpha: 0,
      duration: spec.durationMs,
      ease: 'Sine.easeOut',
    }),
  ];

  const sparks: Phaser.GameObjects.Image[] = [];
  for (let i = 0; i < spec.count; i++) {
    if (!ctx.budget.acquire()) {
      break;
    }
    const startX = from.x + (look.next() - 0.5) * from.size * 0.6;
    const startY = from.y + from.size * 0.3;
    const spark = addTexture(
      scene,
      spec.step.texture ?? 'sparkle',
      startX,
      startY,
      from.size * SPARK_RATIO,
      spec.paint,
    )
      .setDepth(FX_DEPTH.buffSpark)
      .setAlpha(0);
    sparks.push(spark);
    tasks.push(
      tweenAsync(scene, {
        targets: spark,
        x: startX + (look.next() - 0.5) * from.size * 0.2,
        y: startY - from.size * (RISE_MIN + look.next() * RISE_RANGE),
        alpha: 0,
        delay: look.next() * spec.durationMs * 0.4,
        duration: spec.durationMs * 0.8,
        ease: 'Sine.easeOut',
        onStart: () => spark.setAlpha(1),
      }),
    );
  }

  await Promise.all(tasks);
  halo.destroy();
  for (const spark of sparks) {
    spark.destroy();
    ctx.budget.release();
  }
}
