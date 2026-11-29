/**
 * 黄铜捕获块 catch (Exception)（U3 B3）：金属。像硬币一样翻着直线飞过去、带金色残影；合上后四颗螺丝转一圈拧紧、
 * 迸火花；晃的时候一道反光扫过；挣脱时螺丝一颗颗崩飞、两半被撬开；抓到时一大道反光加金色闪光。
 */
import Phaser from 'phaser';
import { fxTextureKey } from '../../fx/texture';
import {
  CAPTURE_DEPTH,
  capturePaint,
  catchBlockTextureKey,
  type BlockPiece,
  type CaptureKit,
} from '../kit';
import type { BlockStyle } from './types';

/** 一颗一字螺丝：黄铜圆头、深色描边、一道槽。画在原点，旋转整个对象就是拧。 */
function screw(kit: CaptureKit, r: number): Phaser.GameObjects.Graphics {
  const g = kit.scene.add.graphics();
  g.fillStyle(capturePaint.warn, 1).fillCircle(0, 0, r);
  g.lineStyle(2, capturePaint.ink, 1).strokeCircle(0, 0, r);
  g.lineStyle(2.5, capturePaint.ink, 1).lineBetween(-r * 0.65, 0, r * 0.65, 0);
  g.fillStyle(capturePaint.sheet, 0.7).fillCircle(-r * 0.35, -r * 0.4, r * 0.22);
  return g;
}

/** 螺丝的位置（局部坐标）：每个括号的上端和下端。 */
function screwSpots(piece: BlockPiece): { x: number; y: number }[] {
  const dx = piece.px * 0.27;
  const dy = piece.px * 0.3;
  return [
    { x: -dx, y: -dy },
    { x: -dx, y: dy },
    { x: dx, y: -dy },
    { x: dx, y: dy },
  ];
}

/**
 * 一道反光：同形状的图标染成纯白，透明度先升后降（形状和块完全一样，不用遮罩）；
 * 同时几颗小亮星沿对角线从左上扫到右下。strength 是白光最亮时的透明度。
 */
async function glint(
  kit: CaptureKit,
  piece: BlockPiece,
  strength: number,
  ms: number,
): Promise<void> {
  const flash = kit.track(
    kit.scene.add
      .image(0, 0, catchBlockTextureKey(kit.block))
      .setScale(piece.halfScale)
      .setTint(capturePaint.sheet)
      .setTintMode(Phaser.TintModes.FILL)
      .setAlpha(0),
  );
  piece.container.add(flash);
  const r = piece.px * 0.42;
  const stars: Promise<void>[] = [];
  for (let i = 0; i < 3; i++) {
    const star = kit.particle(() =>
      kit.scene.add
        .image(piece.x - r + i * 10, piece.y - r - i * 6, fxTextureKey(kit.scene, 'sparkle'))
        .setDisplaySize(22 - i * 4, 22 - i * 4)
        .setTint(capturePaint.sheet)
        .setDepth(CAPTURE_DEPTH.spark),
    );
    stars.push(
      kit.fling(star, {
        x: piece.x + r - i * 10,
        y: piece.y + r - i * 6,
        angle: 180,
        alpha: 0,
        delay: i * ms * 0.08,
        duration: ms * 0.8,
        ease: 'Sine.easeInOut',
      }),
    );
  }
  await Promise.all([
    kit.tween({
      targets: flash,
      alpha: strength,
      duration: ms / 2,
      yoyo: true,
      ease: 'Sine.easeInOut',
    }),
    ...stars,
  ]);
  flash.destroy();
}

/** 金属火花：短亮线从 (x, y) 往外迸。 */
function sparks(kit: CaptureKit, x: number, y: number, count: number, reach: number): void {
  for (let i = 0; i < count; i++) {
    const angle = kit.look.next() * Math.PI * 2;
    const spark = kit.particle(() =>
      kit.scene.add
        .rectangle(x, y, 12, 2.5, i % 2 === 0 ? capturePaint.sheet : capturePaint.warn, 1)
        .setRotation(angle)
        .setDepth(CAPTURE_DEPTH.spark),
    );
    void kit.fling(spark, {
      x: x + Math.cos(angle) * reach * (0.6 + kit.look.next() * 0.6),
      y: y + Math.sin(angle) * reach * (0.6 + kit.look.next() * 0.6),
      scaleX: 0.2,
      alpha: 0,
      duration: 260 + kit.look.next() * 160,
      ease: 'Quad.easeOut',
    });
  }
}

export const exceptionStyle: BlockStyle = {
  sealScale: 1,

  async throwIn(kit, piece, { from, to }, ms) {
    const c = piece.container;
    c.setPosition(from.x, from.y).setScale(0.75);
    let lastGhost = 0;
    await kit.progress(ms, 'Cubic.easeOut', (t) => {
      c.setPosition(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t);
      // 硬币翻面：横向缩放按余弦来回，越飞越慢
      const flip = Math.cos(t * Math.PI * 7);
      c.setScale((0.75 + 0.25 * t) * (Math.abs(flip) < 0.08 ? 0.08 : flip), 0.75 + 0.25 * t);
      // 金色残影：每隔一小段留一个淡出的影子
      if (t - lastGhost > 0.09 && t < 0.92) {
        lastGhost = t;
        const ghost = kit.particle(() =>
          kit.scene.add
            .image(c.x, c.y, catchBlockTextureKey(kit.block))
            .setScale(piece.halfScale * Math.abs(c.scaleX), piece.halfScale * c.scaleY)
            .setTint(capturePaint.warn)
            .setAlpha(0.45)
            .setDepth(CAPTURE_DEPTH.behind),
        );
        void kit.fling(ghost, { alpha: 0, duration: 240, ease: 'Quad.easeOut' });
      }
    });
    c.setScale(1);
  },

  async close(kit, piece, ms) {
    // 咔哒：两半滑到一起，四颗螺丝从 0 长出来、转一圈拧紧，每颗迸一点火花
    await piece.spread(kit, 0, ms * 0.35, 'Cubic.easeIn');
    kit.shake(60, 0.002);
    const r = Math.max(6, piece.px * 0.055);
    const screws = screwSpots(piece).map((spot) => {
      const g = kit.track(screw(kit, r).setPosition(spot.x, spot.y).setScale(0));
      piece.container.add(g);
      return g;
    });
    kit.keep('screws', screws);
    await Promise.all(
      screws.map(async (g, i) => {
        await kit.wait(i * ms * 0.08);
        await kit.tween({
          targets: g,
          scaleX: 1,
          scaleY: 1,
          angle: 360,
          duration: ms * 0.38,
          ease: 'Back.easeOut',
        });
        sparks(kit, piece.x + g.x, piece.y + g.y, 4, piece.px * 0.35);
      }),
    );
  },

  async wobble(kit, piece, index, ms) {
    const dir = index % 2 === 0 ? -1 : 1;
    await Promise.all([
      kit.tween({
        targets: piece.container,
        angle: dir * 9,
        duration: ms / 2,
        yoyo: true,
        ease: 'Sine.easeInOut',
      }),
      glint(kit, piece, 0.45, ms * 0.85),
    ]);
  },

  async celebrate(kit, piece, ms) {
    void kit.sparkles(piece.x, piece.y, 12, capturePaint.warn, piece.px * 1.3, 700);
    await Promise.all([
      glint(kit, piece, 0.9, ms * 0.8),
      kit.tween({
        targets: piece.container,
        scaleX: 1.12,
        scaleY: 1.12,
        duration: ms / 2,
        yoyo: true,
        ease: 'Quad.easeOut',
      }),
    ]);
  },

  async breakOut(kit, piece, ms) {
    // 螺丝一颗接一颗崩飞（抛物线 + 打转），然后两半被撬开、弹走
    const screws = kit.get('screws');
    const step = ms * 0.08;
    const flying = Promise.all(
      screws.map(async (object, i) => {
        await kit.wait(i * step);
        const g = object as Phaser.GameObjects.Graphics;
        const startX = g.x;
        const startY = g.y;
        const dir = startX < 0 ? -1 : 1;
        const endX = startX + dir * piece.px * (0.9 + kit.look.next() * 0.6);
        const endY = startY + piece.px * 1.4;
        sparks(kit, piece.x + startX, piece.y + startY, 3, piece.px * 0.3);
        await kit.progress(ms * 0.5, 'Linear', (t) => {
          g.setPosition(
            startX + (endX - startX) * t,
            startY - Math.sin(t * Math.PI) * piece.px * 0.6 + (endY - startY) * t * t,
          );
          g.setAngle(dir * 900 * t);
          g.setAlpha(1 - t * t);
        });
      }),
    );
    // 螺丝崩到一半，两半被撬开
    await kit.wait(ms * 0.45);
    await Promise.all([
      flying,
      kit.tween({
        targets: piece.left,
        x: -piece.px * 0.9,
        y: piece.px * 0.4,
        angle: -35,
        alpha: 0,
        duration: ms * 0.5,
        ease: 'Back.easeIn',
      }),
      kit.tween({
        targets: piece.right,
        x: piece.px * 0.9,
        y: piece.px * 0.4,
        angle: 35,
        alpha: 0,
        duration: ms * 0.5,
        ease: 'Back.easeIn',
      }),
    ]);
  },
};
