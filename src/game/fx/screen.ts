import { FX_DEPTH, freezeFrame, tweenAsync, type FxContext, type FxSpec } from './context';

/** 闪色的透明度（半透明色块淡出）。 */
const FLASH_ALPHA = 0.45;
/** 扫描线的粗细和透明度。 */
const LINE_HEIGHT = 3;
const LINE_ALPHA = 0.6;
/** 卡顿时长（毫秒，03 文档 3.4：画面暂停 80ms）。 */
const FREEZE_MS = 80;

/**
 * 全屏：闪色（半透明色块淡出）、扫描线（几条横线扫过，count 条）、卡顿（画面暂停 80ms）。
 * 震屏由 play.ts 按 step.shake 处理。低画质时不画扫描线、不卡顿。
 */
export async function playScreen(ctx: FxContext, spec: FxSpec): Promise<void> {
  const { scene } = ctx;
  const width = scene.scale.width;
  const height = scene.scale.height;

  const flash = scene.add
    .rectangle(width / 2, height / 2, width, height, spec.paint.num, FLASH_ALPHA)
    .setDepth(FX_DEPTH.screen);
  const tasks: Promise<void>[] = [
    tweenAsync(
      scene,
      { targets: flash, alpha: 0, duration: spec.durationMs, ease: 'Quad.easeOut' },
      () => flash.destroy(),
    ),
  ];

  if (spec.step.glyph === 'scanline' && !ctx.lowQuality) {
    for (let i = 0; i < spec.count; i++) {
      if (!ctx.budget.acquire()) {
        break;
      }
      const line = scene.add
        .rectangle(width / 2, -LINE_HEIGHT, width, LINE_HEIGHT, spec.paint.num, LINE_ALPHA)
        .setDepth(FX_DEPTH.scanline);
      tasks.push(
        tweenAsync(
          scene,
          {
            targets: line,
            y: height + LINE_HEIGHT,
            duration: spec.durationMs,
            delay: (i * spec.durationMs) / (2 * spec.count),
            ease: 'Linear',
          },
          () => {
            line.destroy();
            ctx.budget.release();
          },
        ),
      );
    }
  }

  if (!ctx.lowQuality) {
    tasks.push(freezeFrame(scene, FREEZE_MS));
  }
  await Promise.all(tasks);
}
