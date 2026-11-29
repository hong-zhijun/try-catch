/**
 * 紫水晶捕获块 catch (...)（U3 B3）：最华丽。不扔：画面暗下来，三颗光点从边缘螺旋着绕过来，块在精灵身边闪现；
 * 合上时两半从远处带着残影飞回来、白光一闪；光点一直绕着转，每晃一下块亮一次；
 * 挣脱时水晶炸成碎片、闪白；抓到时三颗光点收成「...」，停一拍后炸开一大圈光。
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

/** 三颗光点的状态：绕着中心转（angle、radius），也可以被别的段落接管。 */
interface Orbit {
  dots: Phaser.GameObjects.Container[];
  center: { x: number; y: number };
  radius: number;
  angle: number;
  /** 每帧转多少弧度。 */
  speed: number;
  /** false 时不再每帧摆位置（收成「...」或飞走时由补间接管）。 */
  driving: boolean;
}

const orbits = new WeakMap<CaptureKit, Orbit>();

/** 一颗光点：洋红实心圆，外面一圈 glow。 */
function dot(kit: CaptureKit, size: number): Phaser.GameObjects.Container {
  const glow = kit.scene.add.image(0, 0, fxTextureKey(kit.scene, 'glow'));
  glow
    .setDisplaySize(size * 4, size * 4)
    .setTint(capturePaint.fatal)
    .setAlpha(0.7);
  const core = kit.scene.add
    .circle(0, 0, size, capturePaint.sheet, 1)
    .setStrokeStyle(3, capturePaint.fatal, 1);
  return kit.track(kit.scene.add.container(0, 0, [glow, core]).setDepth(CAPTURE_DEPTH.spark));
}

/** 放置三颗光点：均匀分布在圆周上。 */
function placeOrbit(orbit: Orbit): void {
  orbit.dots.forEach((d, i) => {
    const a = orbit.angle + (Math.PI * 2 * i) / orbit.dots.length;
    d.setPosition(
      orbit.center.x + Math.cos(a) * orbit.radius,
      orbit.center.y + Math.sin(a) * orbit.radius * 0.55,
    );
    // 转到后面（上半圈）时压到块的后面
    d.setDepth(Math.sin(a) < 0 ? CAPTURE_DEPTH.behind : CAPTURE_DEPTH.spark);
  });
}

/** 水晶碎片：洋红三角，白边，往外飞、打转、淡出。 */
function shatter(
  kit: CaptureKit,
  x: number,
  y: number,
  count: number,
  reach: number,
  ms: number,
): Promise<void> {
  const jobs: Promise<void>[] = [];
  for (let i = 0; i < count; i++) {
    const s = 10 + kit.look.next() * 16;
    const shard = kit.particle(() => {
      const g = kit.scene.add.graphics().setPosition(x, y).setDepth(CAPTURE_DEPTH.spark);
      g.fillStyle(i % 3 === 0 ? capturePaint.sheet : capturePaint.fatal, 1);
      g.fillTriangle(-s / 2, s / 2, s / 2, s / 3, -s / 6, -s / 2);
      g.lineStyle(1.5, capturePaint.sheet, 0.9).strokeTriangle(
        -s / 2,
        s / 2,
        s / 2,
        s / 3,
        -s / 6,
        -s / 2,
      );
      return g;
    });
    const angle = (Math.PI * 2 * i) / count + kit.look.next() * 0.4;
    const distance = reach * (0.5 + kit.look.next() * 0.7);
    jobs.push(
      kit.fling(shard, {
        x: x + Math.cos(angle) * distance,
        y: y + Math.sin(angle) * distance + 40,
        angle: (kit.look.next() * 2 - 1) * 540,
        alpha: 0,
        duration: ms * (0.7 + kit.look.next() * 0.3),
        ease: 'Cubic.easeOut',
      }),
    );
  }
  return Promise.all(jobs).then(() => undefined);
}

/** 残影：半块图标的影子，淡出。side 是左半（-1）还是右半（1）。 */
function afterimage(kit: CaptureKit, piece: BlockPiece, side: -1 | 1): void {
  const half = side < 0 ? piece.left : piece.right;
  const ghost = kit.particle(() => {
    const image = kit.scene.add.image(
      piece.x + half.x,
      piece.y + half.y,
      catchBlockTextureKey(kit.block),
    );
    const w = image.width;
    return image
      .setCrop(side < 0 ? 0 : w / 2, 0, w / 2, image.height)
      .setScale(piece.halfScale)
      .setTint(capturePaint.fatal)
      .setAlpha(0.45)
      .setDepth(CAPTURE_DEPTH.behind);
  });
  void kit.fling(ghost, { alpha: 0, duration: 220, ease: 'Quad.easeOut' });
}

export const catchAllStyle: BlockStyle = {
  sealScale: 1.15,

  async throwIn(kit, piece, { to }, ms) {
    const c = piece.container;
    c.setPosition(to.x, to.y).setScale(0).setAlpha(0);
    // 1. 暗幕
    void kit.dim(0.35, 200);
    // 2. 三颗光点从画面边缘螺旋着收到精灵周围
    const size = Math.max(9, piece.px * 0.075);
    const orbit: Orbit = {
      dots: [dot(kit, size), dot(kit, size), dot(kit, size)],
      center: { x: to.x, y: to.y },
      radius: Math.max(kit.width, kit.height),
      angle: 0,
      speed: 0.09,
      driving: true,
    };
    orbits.set(kit, orbit);
    placeOrbit(orbit);
    const target = piece.px * 0.85;
    const start = orbit.radius;
    await kit.progress(ms * 0.65, 'Cubic.easeOut', (t) => {
      orbit.radius = start + (target - start) * t;
      orbit.angle += 0.12;
      placeOrbit(orbit);
    });
    // 之后光点一直自己绕着转，直到别的段落接管
    kit.everyFrame(() => {
      if (orbit.driving) {
        orbit.angle += orbit.speed;
        placeOrbit(orbit);
      }
    });
    // 3. 闪现：中心一团光炸开，块从 0 弹到 1.2 再回 1
    const flash = kit.fx('glow', to.x, to.y, piece.px * 0.4, capturePaint.fatal);
    void kit.tween({
      targets: flash,
      scaleX: flash.scaleX * 5,
      scaleY: flash.scaleY * 5,
      alpha: 0,
      duration: ms * 0.5,
      ease: 'Cubic.easeOut',
    });
    await kit.tween({
      targets: c,
      scaleX: 1.2,
      scaleY: 1.2,
      alpha: 1,
      duration: ms * 0.22,
      ease: 'Back.easeOut',
    });
    await kit.tween({
      targets: c,
      scaleX: 1,
      scaleY: 1,
      duration: ms * 0.13,
      ease: 'Quad.easeOut',
    });
  },

  async close(kit, piece, ms) {
    // 两半先被甩到远处，再带着残影飞回来，合上时白光一闪
    const far = piece.px * 2.4;
    await piece.spread(kit, far, ms * 0.25, 'Quad.easeOut');
    let last = 0;
    await kit.progress(ms * 0.6, 'Cubic.easeIn', (t) => {
      piece.setGap(far * (1 - t));
      if (t - last > 0.12) {
        last = t;
        afterimage(kit, piece, -1);
        afterimage(kit, piece, 1);
      }
    });
    piece.setGap(0);
    kit.flash(110);
    kit.shake(90, 0.004);
    void kit.ring(piece.x, piece.y, piece.px * 0.5, piece.px * 2.2, capturePaint.fatal, 420);
    await kit.wait(ms * 0.15);
  },

  async wobble(kit, piece, index, ms) {
    // 晃的同时后面的光晕亮一下，光点转快一点
    const dir = index % 2 === 0 ? -1 : 1;
    const orbit = orbits.get(kit);
    if (orbit !== undefined) {
      orbit.speed = 0.16;
    }
    const halo = kit
      .fx('glow', piece.x, piece.y, piece.px * 1.6, capturePaint.fatal)
      .setAlpha(0)
      .setDepth(CAPTURE_DEPTH.behind);
    await Promise.all([
      kit.tween({
        targets: piece.container,
        angle: dir * 10,
        duration: ms / 2,
        yoyo: true,
        ease: 'Sine.easeInOut',
      }),
      kit.tween({
        targets: halo,
        alpha: 0.85,
        duration: ms / 2,
        yoyo: true,
        ease: 'Sine.easeInOut',
      }),
    ]);
    halo.destroy();
    if (orbit !== undefined) {
      orbit.speed = 0.09;
    }
  },

  async celebrate(kit, piece, ms) {
    // 三颗光点收到块的正中排成「...」，停一拍，炸开一大圈光、闪白、撤暗幕
    const orbit = orbits.get(kit);
    const gap = piece.px * 0.16;
    if (orbit !== undefined) {
      orbit.driving = false;
      await Promise.all(
        orbit.dots.map((d, i) =>
          kit.tween({
            targets: d,
            x: piece.x + (i - 1) * gap,
            y: piece.y,
            scaleX: 0.8,
            scaleY: 0.8,
            duration: ms * 0.4,
            ease: 'Cubic.easeInOut',
            onStart: () => d.setDepth(CAPTURE_DEPTH.text - 1),
          }),
        ),
      );
    }
    await kit.wait(ms * 0.2);
    kit.flash(120);
    kit.shake(160, 0.008);
    const burst = kit.fx('glow', piece.x, piece.y, piece.px * 0.6, capturePaint.fatal);
    void kit.tween({
      targets: burst,
      scaleX: burst.scaleX * 7,
      scaleY: burst.scaleY * 7,
      alpha: 0,
      duration: 700,
      ease: 'Cubic.easeOut',
    });
    void kit.sparkles(piece.x, piece.y, 18, capturePaint.fatal, piece.px * 1.8, 800);
    void kit.ring(piece.x, piece.y, piece.px * 0.6, piece.px * 3.4, capturePaint.fatal, 650);
    if (orbit !== undefined) {
      for (const d of orbit.dots) {
        void kit.tween({
          targets: d,
          scaleX: 2.5,
          scaleY: 2.5,
          alpha: 0,
          duration: ms * 0.4,
          ease: 'Quad.easeOut',
        });
      }
    }
    void kit.undim(400);
    await kit.wait(ms * 0.4);
  },

  async breakOut(kit, piece, ms) {
    // 水晶炸成碎片：块消失、碎片四散、闪白；光点往外飞走；撤暗幕
    const orbit = orbits.get(kit);
    kit.flash(120);
    kit.shake(160, 0.008);
    piece.container.setVisible(false);
    void kit.ring(piece.x, piece.y, piece.px * 0.4, piece.px * 2.6, capturePaint.fatal, 500);
    const jobs: Promise<void>[] = [shatter(kit, piece.x, piece.y, 14, piece.px * 1.8, ms * 0.85)];
    if (orbit !== undefined) {
      orbit.driving = false;
      orbit.dots.forEach((d, i) => {
        const a = orbit.angle + (Math.PI * 2 * i) / orbit.dots.length;
        jobs.push(
          kit.tween({
            targets: d,
            x: d.x + Math.cos(a) * kit.width * 0.6,
            y: d.y + Math.sin(a) * kit.height * 0.6,
            alpha: 0,
            duration: ms * 0.7,
            ease: 'Quad.easeIn',
          }),
        );
      });
    }
    jobs.push(kit.undim(ms * 0.6));
    await Promise.all(jobs);
  },
};
