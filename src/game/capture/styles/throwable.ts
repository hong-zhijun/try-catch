/**
 * 红钢捕获块 catch (Throwable)（U3 B3）：重。从画面顶上砸下来（震屏、扬灰）；合上时铁箍滑进来箍住、挂锁「咔」地扣上；
 * 晃得小但每下都震；挣脱时锁梁弹开、铁箍崩断、一圈红色冲击波把两半推开；抓到时锁上闪钥匙光、红环扩散、重震。
 */
import Phaser from 'phaser';
import { CAPTURE_DEPTH, capturePaint, type BlockPiece, type CaptureKit } from '../kit';
import type { BlockStyle } from './types';

/** 铁箍：一条横着的钢带，两端各两颗铆钉。宽 w、高 h，画在原点。 */
function band(kit: CaptureKit, w: number, h: number): Phaser.GameObjects.Graphics {
  const g = kit.scene.add.graphics();
  g.fillStyle(capturePaint.steel, 1).fillRoundedRect(-w / 2, -h / 2, w, h, h * 0.3);
  g.fillStyle(capturePaint.steelLight, 0.9).fillRect(-w / 2 + 4, -h / 2 + 3, w - 8, h * 0.22);
  g.lineStyle(2.5, capturePaint.ink, 1).strokeRoundedRect(-w / 2, -h / 2, w, h, h * 0.3);
  g.fillStyle(capturePaint.steelLight, 1);
  for (const x of [-w * 0.4, -w * 0.3, w * 0.3, w * 0.4]) {
    g.fillCircle(x, 0, h * 0.16);
    g.lineStyle(1.5, capturePaint.ink, 1).strokeCircle(x, 0, h * 0.16);
  }
  return g;
}

/** 挂锁：金色锁身加钢锁梁、钥匙孔。锁身中心在原点，锁梁画在上面。 */
function padlock(
  kit: CaptureKit,
  s: number,
): {
  body: Phaser.GameObjects.Graphics;
  shackle: Phaser.GameObjects.Graphics;
} {
  const body = kit.scene.add.graphics();
  body.fillStyle(capturePaint.warn, 1).fillRoundedRect(-s / 2, -s * 0.35, s, s * 0.8, s * 0.15);
  body
    .lineStyle(2.5, capturePaint.ink, 1)
    .strokeRoundedRect(-s / 2, -s * 0.35, s, s * 0.8, s * 0.15);
  body.fillStyle(capturePaint.ink, 1).fillCircle(0, 0, s * 0.11);
  body.fillTriangle(-s * 0.07, s * 0.02, s * 0.07, s * 0.02, 0, s * 0.25);
  const shackle = kit.scene.add.graphics();
  shackle.lineStyle(s * 0.14, capturePaint.ink, 1);
  shackle.beginPath();
  shackle.arc(0, -s * 0.35, s * 0.3, Math.PI, 0, false);
  shackle.strokePath();
  shackle.lineStyle(s * 0.09, capturePaint.steelLight, 1);
  shackle.beginPath();
  shackle.arc(0, -s * 0.35, s * 0.3, Math.PI, 0, false);
  shackle.strokePath();
  return { body, shackle };
}

/** 锁扣上的那一下：几道放射状的短冲击线。 */
function impactLines(kit: CaptureKit, x: number, y: number, reach: number): void {
  for (let i = 0; i < 8; i++) {
    const angle = (Math.PI * 2 * i) / 8;
    const line = kit.particle(() =>
      kit.scene.add
        .rectangle(
          x + Math.cos(angle) * reach * 0.5,
          y + Math.sin(angle) * reach * 0.5,
          14,
          3,
          capturePaint.ink,
          1,
        )
        .setRotation(angle)
        .setDepth(CAPTURE_DEPTH.spark),
    );
    void kit.fling(line, {
      x: x + Math.cos(angle) * reach,
      y: y + Math.sin(angle) * reach,
      alpha: 0,
      scaleX: 0.3,
      duration: 220,
      ease: 'Quad.easeOut',
    });
  }
}

/** 块的底边（扬灰的地方）。 */
function baseY(piece: BlockPiece): number {
  return piece.y + piece.px * 0.48;
}

export const throwableStyle: BlockStyle = {
  sealScale: 1.1,

  async throwIn(kit, piece, { to }, ms) {
    // 从画面顶上垂直砸下来，落地震屏、扬灰、压扁一下
    const c = piece.container;
    c.setPosition(to.x, -piece.px).setScale(1.1).setAngle(-8);
    await kit.tween({
      targets: c,
      y: to.y,
      angle: 0,
      scaleX: 1,
      scaleY: 1,
      duration: ms * 0.75,
      ease: 'Cubic.easeIn',
    });
    kit.shake(200, 0.012);
    void kit.dust(c.x, baseY(piece), 6, piece.px * 1.2, 600);
    await kit.tween({
      targets: c,
      scaleX: 1.12,
      scaleY: 0.86,
      duration: ms * 0.125,
      yoyo: true,
      ease: 'Quad.easeOut',
    });
  },

  async close(kit, piece, ms) {
    // 两半「哐」地合上；铁箍从中间往两边展开箍住；挂锁从上面落下来扣上，「咔」
    await piece.spread(kit, 0, ms * 0.25, 'Quad.easeIn');
    kit.shake(90, 0.005);
    const ring = kit.track(band(kit, piece.px * 1.02, piece.px * 0.16).setScale(0, 1));
    const lockSize = piece.px * 0.26;
    const lock = padlock(kit, lockSize);
    kit.track(lock.body);
    kit.track(lock.shackle);
    const lockGroup = kit.track(
      kit.scene.add
        .container(0, piece.px * 0.02 - piece.px * 0.5, [lock.shackle, lock.body])
        .setAlpha(0),
    );
    piece.container.add([ring, lockGroup]);
    kit.keep('band', [ring]);
    kit.keep('lock', [lockGroup, lock.shackle]);
    await kit.tween({ targets: ring, scaleX: 1, duration: ms * 0.3, ease: 'Back.easeOut' });
    await kit.tween({
      targets: lockGroup,
      y: piece.px * 0.02 + lockSize * 0.15,
      alpha: 1,
      duration: ms * 0.3,
      ease: 'Bounce.easeOut',
    });
    impactLines(kit, piece.x, piece.y + piece.px * 0.02, piece.px * 0.45);
    kit.shake(70, 0.004);
    await kit.wait(ms * 0.15);
  },

  async wobble(kit, piece, index, ms) {
    // 沉：角度小，每下都轻震、脚下扬一点灰
    const dir = index % 2 === 0 ? -1 : 1;
    await kit.tween({
      targets: piece.container,
      angle: dir * 6,
      duration: ms / 2,
      ease: 'Sine.easeOut',
    });
    kit.shake(80, 0.003);
    void kit.dust(piece.x + dir * piece.px * 0.3, baseY(piece), 2, piece.px * 0.5, 450);
    await kit.tween({ targets: piece.container, angle: 0, duration: ms / 2, ease: 'Sine.easeIn' });
  },

  async celebrate(kit, piece, ms) {
    // 钥匙光：锁上闪一颗金星；一圈红环扩散；重震
    const lockY = piece.y + piece.px * 0.06;
    const star = kit.fx('sparkle', piece.x, lockY, piece.px * 0.2, capturePaint.warn).setAlpha(0);
    await kit.tween({
      targets: star,
      alpha: 1,
      scaleX: star.scaleX * 3,
      scaleY: star.scaleY * 3,
      angle: 90,
      duration: ms * 0.4,
      ease: 'Back.easeOut',
    });
    kit.shake(220, 0.014);
    void kit.ring(piece.x, piece.y, piece.px * 0.6, piece.px * 3.2, capturePaint.error, 600);
    void kit.dust(piece.x, baseY(piece), 6, piece.px * 1.4, 600);
    await kit.tween({ targets: star, alpha: 0, duration: ms * 0.6, ease: 'Quad.easeIn' });
  },

  async breakOut(kit, piece, ms) {
    // 锁梁弹开、锁飞走；铁箍断成两截；红色冲击波把两半推开
    const [lockGroup, shackle] = kit.get('lock') as [
      Phaser.GameObjects.Container,
      Phaser.GameObjects.Graphics,
    ];
    const [ring] = kit.get('band') as [Phaser.GameObjects.Graphics];
    if (shackle !== undefined) {
      await kit.tween({
        targets: shackle,
        y: -piece.px * 0.12,
        duration: ms * 0.12,
        ease: 'Back.easeOut',
      });
    }
    kit.shake(200, 0.01);
    void kit.ring(piece.x, piece.y, piece.px * 0.5, piece.px * 2.8, capturePaint.error, 500);
    const jobs: Promise<void>[] = [];
    if (lockGroup !== undefined) {
      jobs.push(
        kit.tween({
          targets: lockGroup,
          y: -piece.px * 1.6,
          x: piece.px * 0.3,
          angle: 400,
          alpha: 0,
          duration: ms * 0.7,
          ease: 'Cubic.easeOut',
        }),
      );
    }
    if (ring !== undefined) {
      // 铁箍：原来那条收起来，换成两截各自往外飞
      ring.setVisible(false);
      for (const dir of [-1, 1]) {
        const half = kit.track(
          band(kit, piece.px * 0.5, piece.px * 0.16).setPosition(
            piece.x + dir * piece.px * 0.25,
            piece.y,
          ),
        );
        half.setDepth(CAPTURE_DEPTH.front);
        jobs.push(
          kit.tween({
            targets: half,
            x: half.x + dir * piece.px * 1.6,
            y: half.y + piece.px * 0.5,
            angle: dir * 160,
            alpha: 0,
            duration: ms * 0.75,
            ease: 'Cubic.easeOut',
          }),
        );
      }
    }
    for (const [half, dir] of [
      [piece.left, -1],
      [piece.right, 1],
    ] as const) {
      jobs.push(
        kit.tween({
          targets: half,
          x: dir * piece.px * 1.3,
          y: piece.px * 0.25,
          angle: dir * 40,
          alpha: 0,
          duration: ms * 0.8,
          ease: 'Cubic.easeOut',
        }),
      );
    }
    await Promise.all(jobs);
  },
};
