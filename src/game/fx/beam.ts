import type Phaser from 'phaser';
import { theme } from '../../ui/theme';
import { FX_DEPTH, tweenAsync, type FxContext, type FxSpec } from './context';
import { addTexture } from './texture';

/** 光束里滚动的代码片段。 */
const STREAM = ['{ }', '=>', '0 1', '</>', ';', '//'];
/** 光束最粗时的宽度，相对施法者的尺寸。 */
const BEAM_WIDTH = 0.3;
/** 光束最细时占最粗的比例：宽度从细到粗再收。 */
const THIN = 0.15;

/**
 * 光束：两点之间一条光束或滚动的代码流（默认 350ms）。宽度从细到粗再收。
 * 有 texture 就画贴图做的光束；glyph 为 code 时沿线滚动代码片段（count 个，计入粒子）。
 */
export async function playBeam(ctx: FxContext, spec: FxSpec): Promise<void> {
  const { scene, from, to } = ctx;
  const hasStream = spec.step.glyph === 'code';
  const hasBody = spec.step.texture !== undefined || !hasStream;
  const maxWidth = from.size * BEAM_WIDTH * (spec.step.scale ?? 1);

  const beam = scene.add.container(0, 0).setDepth(FX_DEPTH.beam);
  let body: Phaser.GameObjects.Image | null = null;
  if (hasBody) {
    body = addTexture(scene, spec.step.texture ?? 'glow', 0, 0, 1, spec.paint);
    beam.add(body);
  }
  const chunks: Phaser.GameObjects.Text[] = [];
  if (hasStream) {
    for (let i = 0; i < spec.count; i++) {
      if (!ctx.budget.acquire()) {
        break;
      }
      const chunk = scene.add
        .text(0, 0, STREAM[i % STREAM.length], {
          fontFamily: theme['--font-num'],
          fontSize: theme['--fs-18'],
          color: spec.paint.css,
        })
        .setOrigin(0.5);
      chunks.push(chunk);
      beam.add(chunk);
    }
  }

  const progress = { t: 0 };
  const place = (): void => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.max(1, Math.hypot(dx, dy));
    beam.setPosition((from.x + to.x) / 2, (from.y + to.y) / 2).setRotation(Math.atan2(dy, dx));
    const t = progress.t;
    body?.setDisplaySize(length, maxWidth * (THIN + (1 - THIN) * Math.sin(Math.PI * t)));
    chunks.forEach((chunk, i) => {
      const s = (i / chunks.length + t) % 1;
      chunk.setPosition((s - 0.5) * length, 0).setAlpha(Math.sin(Math.PI * s));
    });
  };
  place();

  await tweenAsync(
    scene,
    { targets: progress, t: 1, duration: spec.durationMs, ease: 'Linear', onUpdate: place },
    () => {
      beam.destroy();
      chunks.forEach(() => ctx.budget.release());
    },
  );
}
