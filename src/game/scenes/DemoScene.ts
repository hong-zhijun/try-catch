import Phaser from 'phaser';
import { creatures } from '../../data/creatures';
import { sizeScale } from '../../data/sizes';

/** 画布的逻辑尺寸，FIT 模式下按容器等比缩放。 */
export const LOGICAL_WIDTH = 640;
export const LOGICAL_HEIGHT = 360;

// 素材检查用的示例精灵，只为验证 Phaser 能加载和播放图片，不是游戏逻辑。
const DEMO_CREATURE_ID = '001';
// 大体型（缩放 1.0）的显示宽度占画面宽度的比例，取自样张 .stage .enemy（26%）。
const LARGE_WIDTH_RATIO = 0.26;
// 待机浮动：周期 2.4 秒，上下 4px，缩放 1.00–1.03，正弦缓动（03 文档 3.1）。
// TODO(规则待定): 03 文档 3.1 写「每只随机 ±20%」，M0 只有一只示例精灵，先固定 2.4 秒。
const IDLE_PERIOD_MS = 2400;
const IDLE_RISE_PX = 4;
const IDLE_SCALE_MAX = 1.03;

export class DemoScene extends Phaser.Scene {
  constructor() {
    super({ key: 'demo' });
  }

  preload(): void {
    this.load.image('bg-workspace', '/assets/bg/workspace.webp');
    this.load.image('creature', `/assets/creatures/${DEMO_CREATURE_ID}.webp`);
  }

  create(): void {
    this.add
      .image(0, 0, 'bg-workspace')
      .setOrigin(0, 0)
      .setDisplaySize(LOGICAL_WIDTH, LOGICAL_HEIGHT);

    const creature = creatures.find((c) => c.id === DEMO_CREATURE_ID);
    if (!creature) {
      throw new Error(`找不到示例精灵 ${DEMO_CREATURE_ID}`);
    }

    // 右上方，位置与 .enemy（right 12%、top 10%）一致
    const size = LOGICAL_WIDTH * LARGE_WIDTH_RATIO * sizeScale[creature.size];
    const x = LOGICAL_WIDTH * 0.88 - size / 2;
    const y = LOGICAL_HEIGHT * 0.1 + size / 2;

    const sprite = this.add.image(x, y, 'creature').setDisplaySize(size, size);
    const baseScale = sprite.scaleX;

    this.tweens.add({
      targets: sprite,
      y: y - IDLE_RISE_PX,
      scaleX: baseScale * IDLE_SCALE_MAX,
      scaleY: baseScale * IDLE_SCALE_MAX,
      duration: IDLE_PERIOD_MS / 2,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }
}
