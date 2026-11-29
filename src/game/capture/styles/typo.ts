/**
 * 纸板捕获块 catch (TypoError)（U3 B3）：最寒酸。像扔纸团一样飘过去，合上是对折，晃的时候掉纸屑，
 * 挣脱时被撕开、碎纸满天飞，抓到只盖一个小章。
 */
import { CAPTURE_DEPTH, capturePaint, quad, type CaptureKit } from '../kit';
import type { BlockStyle } from './types';

/** 撒纸屑：米色小纸片，带一点墨线边，飘落、打转、淡出。burst 时先往上崩再落。 */
export function paperScraps(
  kit: CaptureKit,
  x: number,
  y: number,
  count: number,
  burst = false,
): Promise<void> {
  const jobs: Promise<void>[] = [];
  for (let i = 0; i < count; i++) {
    const w = 9 + kit.look.next() * 9;
    const h = 7 + kit.look.next() * 6;
    const scrap = kit.particle(() =>
      kit.scene.add
        .rectangle(x, y, w, h, i % 3 === 0 ? capturePaint.manilaDark : capturePaint.manila, 1)
        .setStrokeStyle(1.5, capturePaint.ink, 0.8)
        .setAngle(kit.look.next() * 360)
        .setDepth(CAPTURE_DEPTH.front),
    );
    if (scrap === null) {
      continue;
    }
    const side = kit.look.next() * 2 - 1;
    const rise = burst ? 40 + kit.look.next() * 60 : 0;
    const fall = 90 + kit.look.next() * 90;
    const drift = side * (30 + kit.look.next() * 70);
    const ms = 700 + kit.look.next() * 400;
    const start = { x, y };
    jobs.push(
      kit
        .progress(ms, 'Linear', (t) => {
          // 先崩起来（burst），再像纸一样左右摆着落下
          const sway = Math.sin(t * Math.PI * 3 + i) * 10;
          scrap.setPosition(
            start.x + drift * t + sway,
            quad(start.y, start.y - rise * 2, start.y + fall, t),
          );
          scrap.setAngle(scrap.angle + side * 9);
          scrap.setAlpha(t < 0.7 ? 1 : (1 - t) / 0.3);
        })
        .then(() => scrap.destroy()),
    );
  }
  return Promise.all(jobs).then(() => undefined);
}

export const typoStyle: BlockStyle = {
  sealScale: 0.7,

  async throwIn(kit, piece, { from, to }, ms) {
    const c = piece.container;
    c.setPosition(from.x, from.y).setScale(0.55).setAngle(-30);
    const apex = Math.min(from.y, to.y) - 110;
    await kit.progress(ms, 'Sine.easeInOut', (t) => {
      // 纸团飘着走：抛物线上叠一段越来越小的抖动，边飞边乱转
      const flutter = Math.sin(t * Math.PI * 5) * 16 * (1 - t);
      c.setPosition(
        quad(from.x, (from.x + to.x) / 2, to.x, t),
        quad(from.y, apex, to.y, t) + flutter,
      );
      c.setAngle(Math.sin(t * Math.PI * 3) * 40 * (1 - t));
      c.setScale(0.55 + 0.45 * t);
    });
    c.setAngle(0).setScale(1);
  },

  async close(kit, piece, ms) {
    // 对折：两半往中线压扁（像翻过去），掉两片纸屑，再展平扣上
    const s = piece.halfScale;
    await kit.tween({
      targets: [piece.left, piece.right],
      x: 0,
      scaleX: s * 0.1,
      duration: ms * 0.5,
      ease: 'Quad.easeIn',
    });
    void paperScraps(kit, piece.x, piece.y + piece.px * 0.2, 3);
    await kit.tween({
      targets: [piece.left, piece.right],
      scaleX: s,
      duration: ms * 0.5,
      ease: 'Back.easeOut',
    });
  },

  async wobble(kit, piece, index, ms) {
    const dir = index % 2 === 0 ? -1 : 1;
    void paperScraps(
      kit,
      piece.x + dir * piece.px * 0.35,
      piece.y - piece.px * 0.15,
      1 + (index % 2),
    );
    // 纸的晃：歪得多、回得软
    await kit.tween({
      targets: piece.container,
      angle: dir * 12,
      duration: ms / 2,
      yoyo: true,
      ease: 'Sine.easeInOut',
    });
  },

  async celebrate(kit, piece, ms) {
    void paperScraps(kit, piece.x, piece.y - piece.px * 0.3, 6, true);
    await kit.tween({
      targets: piece.container,
      scaleX: 1.12,
      scaleY: 1.12,
      duration: ms / 2,
      yoyo: true,
      ease: 'Quad.easeOut',
    });
  },

  async breakOut(kit, piece, ms) {
    // 撕：先往两边扯一下（抖），再一撕两半，碎纸满天飞
    kit.shake(90, 0.003);
    await kit.tween({
      targets: piece.left,
      x: -piece.px * 0.08,
      duration: ms * 0.15,
      ease: 'Quad.easeOut',
    });
    void paperScraps(kit, piece.x, piece.y, 14, true);
    await Promise.all([
      kit.tween({
        targets: piece.left,
        x: -piece.px * 1.2,
        y: piece.px * 0.7,
        angle: -230,
        alpha: 0,
        duration: ms * 0.85,
        ease: 'Cubic.easeOut',
      }),
      kit.tween({
        targets: piece.right,
        x: piece.px * 1.1,
        y: piece.px * 0.55,
        angle: 210,
        alpha: 0,
        duration: ms * 0.85,
        ease: 'Cubic.easeOut',
      }),
    ]);
  },
};
