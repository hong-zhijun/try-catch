import type Phaser from 'phaser';
import { FX_DEPTH, tweenAsync, type FxContext, type FxSpec } from './context';
import { makePayload } from './glyph';
import { addTexture } from './texture';

/** 爆开的本体从 0.3 倍放大到 scale 倍。 */
const START_RATIO = 0.3;
/** 粒子飞散的距离：从这个比例起，再加一个随机的比例（相对目标尺寸）。 */
const SPREAD_MIN = 0.45;
const SPREAD_RANGE = 0.5;
/** 粒子的边长（相对目标尺寸）。 */
const PIECE_RATIO = 0.12;

/**
 * 范围：在目标位置爆开。贴图从 0.3 倍放大到 scale 倍并淡出，同时迸出 count 个粒子（默认 400ms）。
 */
export async function playBurst(ctx: FxContext, spec: FxSpec): Promise<void> {
  const { scene, to, look } = ctx;
  const scale = spec.step.scale ?? 1;
  const payload = makePayload(ctx, spec.step, spec.paint, to.size, 'glow');
  payload
    .setPosition(to.x, to.y)
    .setScale(scale * START_RATIO)
    .setDepth(FX_DEPTH.burst);
  const tasks: Promise<void>[] = [
    tweenAsync(scene, {
      targets: payload,
      scaleX: scale,
      scaleY: scale,
      alpha: 0,
      duration: spec.durationMs,
      ease: 'Quad.easeOut',
    }),
  ];

  const pieces: Phaser.GameObjects.Image[] = [];
  for (let i = 0; i < spec.count; i++) {
    if (!ctx.budget.acquire()) {
      break;
    }
    const angle = (Math.PI * 2 * i) / spec.count + (look.next() - 0.5) * 0.6;
    const distance = to.size * (SPREAD_MIN + look.next() * SPREAD_RANGE);
    const piece = addTexture(
      scene,
      spec.step.texture ?? 'debris',
      to.x,
      to.y,
      to.size * PIECE_RATIO,
      spec.paint,
    ).setDepth(FX_DEPTH.burst);
    pieces.push(piece);
    tasks.push(
      tweenAsync(scene, {
        targets: piece,
        x: to.x + Math.cos(angle) * distance,
        y: to.y + Math.sin(angle) * distance,
        angle: 180,
        alpha: 0,
        duration: spec.durationMs * (0.8 + look.next() * 0.2),
        ease: 'Quad.easeOut',
      }),
    );
  }

  await Promise.all(tasks);
  payload.destroy();
  for (const piece of pieces) {
    piece.destroy();
    ctx.budget.release();
  }
}
