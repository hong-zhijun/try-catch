/**
 * 蓝塑料捕获块 catch (RuntimeError)（U3 B3）：弹。抛过去在精灵脚下弹两下，合上「啵」地压扁再弹回，
 * 晃得像果冻，挣脱时两半像弹簧一样蹦开滚走，抓到时原地蹦一下。
 */
import { capturePaint, quad } from '../kit';
import type { BlockStyle } from './types';

export const runtimeStyle: BlockStyle = {
  sealScale: 1,

  async throwIn(kit, piece, { from, to }, ms) {
    const c = piece.container;
    c.setPosition(from.x, from.y).setScale(0.7);
    // 1. 抛物线落到精灵脚下
    const ground = { x: to.x - piece.px * 0.35, y: to.y + piece.px * 0.9 };
    const apex = Math.min(from.y, ground.y) - 150;
    const first = ms * 0.5;
    await kit.progress(first, 'Quad.easeIn', (t) => {
      c.setPosition(
        quad(from.x, (from.x + ground.x) / 2, ground.x, t),
        quad(from.y, apex, ground.y, t),
      );
      c.setAngle(t * 360);
      c.setScale(0.7 + 0.3 * t);
    });
    c.setAngle(0);
    // 落地压扁一下
    await kit.tween({
      targets: c,
      scaleX: 1.25,
      scaleY: 0.75,
      duration: ms * 0.06,
      yoyo: true,
      ease: 'Quad.easeOut',
    });
    // 2. 弹起来，再在精灵位置弹两下停住
    await kit.tween({
      targets: c,
      x: to.x,
      y: to.y - 40,
      duration: ms * 0.2,
      ease: 'Quad.easeOut',
    });
    await kit.tween({ targets: c, y: to.y, duration: ms * 0.18, ease: 'Bounce.easeOut' });
  },

  async close(kit, piece, ms) {
    // 啵：两半猛地合上，整块压扁再弹回，外面扩一圈蓝环
    await piece.spread(kit, 0, ms * 0.35, 'Back.easeIn');
    void kit.ring(piece.x, piece.y, piece.px * 0.6, piece.px * 2, capturePaint.info, 420);
    const c = piece.container;
    await kit.tween({
      targets: c,
      scaleX: 1.28,
      scaleY: 0.74,
      duration: ms * 0.18,
      ease: 'Quad.easeOut',
    });
    await kit.tween({
      targets: c,
      scaleX: 1,
      scaleY: 1,
      duration: ms * 0.47,
      ease: 'Elastic.easeOut',
    });
  },

  async wobble(kit, piece, index, ms) {
    const dir = index % 2 === 0 ? -1 : 1;
    // 果冻：歪过去的同时一边鼓一边瘪
    await kit.tween({
      targets: piece.container,
      angle: dir * 13,
      scaleX: 1.1,
      scaleY: 0.9,
      duration: ms / 2,
      yoyo: true,
      ease: 'Sine.easeInOut',
    });
  },

  async celebrate(kit, piece, ms) {
    const c = piece.container;
    const y = c.y;
    // 原地蹦起来，落地压扁，一圈蓝色闪光
    await kit.tween({
      targets: c,
      y: y - 60,
      scaleX: 0.9,
      scaleY: 1.1,
      duration: ms * 0.4,
      ease: 'Quad.easeOut',
    });
    await kit.tween({
      targets: c,
      y,
      scaleX: 1,
      scaleY: 1,
      duration: ms * 0.35,
      ease: 'Bounce.easeOut',
    });
    void kit.sparkles(c.x, c.y, 10, capturePaint.info, piece.px * 1.1, 600);
    await kit.tween({
      targets: c,
      scaleX: 1.15,
      scaleY: 0.85,
      duration: ms * 0.125,
      yoyo: true,
      ease: 'Quad.easeOut',
    });
  },

  async breakOut(kit, piece, ms) {
    // 两半像弹簧一样蹦开：各自划一道弧落地，再弹一下滚出画面
    const ground = piece.px * 0.9;
    const jobs = [piece.left, piece.right].map((half, i) => {
      const dir = i === 0 ? -1 : 1;
      const startX = half.x;
      const landX = dir * piece.px * 1.4;
      return (async () => {
        await kit.progress(ms * 0.45, 'Linear', (t) => {
          half.setPosition(startX + (landX - startX) * t, quad(0, -piece.px * 1.1, ground, t));
          half.setAngle(dir * 220 * t);
        });
        await kit.tween({
          targets: half,
          x: landX + dir * piece.px * 1.6,
          y: ground - piece.px * 0.25,
          angle: dir * 520,
          duration: ms * 0.3,
          ease: 'Sine.easeOut',
        });
        await kit.tween({
          targets: half,
          x: landX + dir * piece.px * 2.6,
          y: ground,
          angle: dir * 700,
          alpha: 0,
          duration: ms * 0.25,
          ease: 'Quad.easeIn',
        });
      })();
    });
    void kit.ring(piece.x, piece.y, piece.px * 0.5, piece.px * 1.8, capturePaint.info, 380);
    await Promise.all(jobs);
  },
};
