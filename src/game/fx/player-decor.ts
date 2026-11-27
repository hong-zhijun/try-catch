import Phaser from 'phaser';
import type { FamilyId, StageId } from '../../data/types';
import { familyColor, theme, toPhaserColor } from '../../ui/theme';
import { fxTextureKey } from './texture';

/**
 * rc 的描边和 stable 的剪影都比精灵大 4%；stable 的光晕大 12%，低透明度、加法混合。
 * TODO(规则待定): 光晕的透明度（0.35）、光环的大小和透明度、呼吸幅度（3%）都是我目测定的，文档只写了「低透明度」「扁椭圆」「轻微呼吸」。
 */
const OUTLINE_SCALE = 1.04;
const HALO_SCALE = 1.12;
const HALO_ALPHA = 0.35;
/** 光环：压扁的椭圆，宽 0.9 倍、高 0.28 倍（相对精灵的显示尺寸），画在脚下。 */
const RING_WIDTH = 0.9;
const RING_HEIGHT = 0.28;
const RING_ALPHA = 0.85;
const RING_DROP = 0.42;
/** 光环轻微呼吸：在 1 到 1.03 倍之间来回，一个周期 1.5 秒。 */
const BREATH_AMOUNT = 0.03;
const BREATH_MS = 1500;
/** 层级：光晕在最底，描边和光环在精灵后面一层（精灵是 10）。 */
const HALO_DEPTH = 8;
const BEHIND_DEPTH = 9;

/** 一个附属物：它的倍数（相对精灵当前的缩放）和透明度。 */
interface Piece {
  readonly image: Phaser.GameObjects.Image;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly alpha: number;
  /** 光环：画在脚下，不跟着精灵的旋转。 */
  readonly ring: boolean;
  /** 只有光环呼吸。 */
  readonly breathe: boolean;
}

/**
 * 我方精灵的阶段附属物（B7 第 5 节）：rc 蓝笔描边；stable 族群色剪影加光晕；lts 脚下光环。
 * 每帧跟着精灵的位置、缩放、旋转和透明度摆放，所以待机、冲刺、受击、倒下时它一起动。
 * 只作用在我方精灵，野生方没有。
 */
export class PlayerDecor {
  private readonly scene: Phaser.Scene;
  private pieces: Piece[] = [];
  private readonly breath = { t: 0 };
  private breathTween: Phaser.Tweens.Tween | null = null;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  /** 按阶段加附属物。texture 是精灵用的立绘键（闪光时是换色后的）。alpha、beta 没有附属物。 */
  show(stage: StageId, texture: string, family: FamilyId): void {
    this.clear();
    if (stage === 'rc') {
      this.addSilhouette(texture, toPhaserColor(theme['--c-pen']));
    } else if (stage === 'stable') {
      const color = toPhaserColor(familyColor[family]);
      this.addSilhouette(texture, color);
      this.addHalo(color);
    } else if (stage === 'lts') {
      this.addRing(toPhaserColor(theme['--c-manila']));
    }
  }

  /** 每帧调用：按精灵当前的位置、缩放、旋转和透明度摆放附属物。 */
  follow(sprite: Phaser.GameObjects.Image | null): void {
    if (sprite === null || this.pieces.length === 0) {
      return;
    }
    const breathing = 1 + BREATH_AMOUNT * this.breath.t;
    for (const piece of this.pieces) {
      const k = piece.breathe ? breathing : 1;
      const y = piece.ring ? sprite.y + sprite.displayHeight * RING_DROP : sprite.y;
      piece.image
        .setPosition(sprite.x, y)
        .setRotation(piece.ring ? 0 : sprite.rotation)
        .setScale(sprite.scaleX * piece.scaleX * k, sprite.scaleY * piece.scaleY * k)
        .setAlpha(sprite.alpha * piece.alpha);
    }
  }

  /** 去掉所有附属物和呼吸补间（倒下、换人时）。 */
  clear(): void {
    this.breathTween?.stop();
    this.breathTween = null;
    for (const piece of this.pieces) {
      piece.image.destroy();
    }
    this.pieces = [];
  }

  /** 剪影：同一张立绘染成纯色，比精灵大一圈，画在后面。 */
  private addSilhouette(texture: string, color: number): void {
    const image = this.scene.add
      .image(0, 0, texture)
      .setTint(color)
      .setTintMode(Phaser.TintModes.FILL)
      .setDepth(BEHIND_DEPTH);
    this.pieces.push({
      image,
      scaleX: OUTLINE_SCALE,
      scaleY: OUTLINE_SCALE,
      alpha: 1,
      ring: false,
      breathe: false,
    });
  }

  /** 光晕：用 fx-glow（没有就退回代码画的圆）加法混合，比精灵大 12%。 */
  private addHalo(color: number): void {
    const image = this.scene.add
      .image(0, 0, fxTextureKey(this.scene, 'glow'))
      .setTint(color)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(HALO_DEPTH);
    this.pieces.push({
      image,
      scaleX: HALO_SCALE,
      scaleY: HALO_SCALE,
      alpha: HALO_ALPHA,
      ring: false,
      breathe: false,
    });
  }

  /** 脚下的光环：压扁的 fx-glow，manila 色，轻微呼吸。 */
  private addRing(color: number): void {
    const image = this.scene.add
      .image(0, 0, fxTextureKey(this.scene, 'glow'))
      .setTint(color)
      .setDepth(BEHIND_DEPTH);
    this.pieces.push({
      image,
      scaleX: RING_WIDTH,
      scaleY: RING_HEIGHT,
      alpha: RING_ALPHA,
      ring: true,
      breathe: true,
    });
    this.breath.t = 0;
    this.breathTween = this.scene.tweens.add({
      targets: this.breath,
      t: 1,
      duration: BREATH_MS,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }
}
