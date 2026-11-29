import type Phaser from 'phaser';
import type { FxTexture } from '../../data/skill-fx';
import { paintOf, type FxPaint } from './paint';

/** 退回贴图的边长（像素），和正式贴图一样是 512。 */
const FALLBACK_PX = 512;

/**
 * 特效贴图的键。preload 没加载成功时，退回成代码画的白色圆（白色才能染色），不报错、不卡住。
 */
export function fxTextureKey(scene: Phaser.Scene, name: FxTexture): string {
  const key = `fx-${name}`;
  if (scene.textures.exists(key)) {
    return key;
  }
  const fallback = `fx-fallback-${name}`;
  if (scene.textures.exists(fallback)) {
    return fallback;
  }
  const texture = scene.textures.createCanvas(fallback, FALLBACK_PX, FALLBACK_PX);
  if (texture === null) {
    return key;
  }
  const context = texture.getContext();
  const center = FALLBACK_PX / 2;
  const gradient = context.createRadialGradient(center, center, 0, center, center, center);
  const white = paintOf('sheet').num;
  const rgb = `${(white >> 16) & 255}, ${(white >> 8) & 255}, ${white & 255}`;
  gradient.addColorStop(0, `rgba(${rgb}, 1)`);
  gradient.addColorStop(0.5, `rgba(${rgb}, 0.6)`);
  gradient.addColorStop(1, `rgba(${rgb}, 0)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, FALLBACK_PX, FALLBACK_PX);
  texture.refresh();
  return fallback;
}

/**
 * 技能图标贴图的键（G1，K2）：预加载时用同一个键加载 public/assets/skills/{id}.webp。
 * 图标还没画好或加载失败时 textures.exists 为假，演出里跳过图标（K4）。
 */
export function skillTextureKey(skillId: string): string {
  return `skill-${skillId}`;
}

/**
 * 加一张特效贴图：染成指定颜色，显示成 px 见方。用正常混合：纸色的背景上加法混合会把颜色冲成白的，
 * 橙色的火焰、蓝色的光束都看不出来。
 */
export function addTexture(
  scene: Phaser.Scene,
  name: FxTexture,
  x: number,
  y: number,
  px: number,
  paint: FxPaint,
): Phaser.GameObjects.Image {
  return scene.add.image(x, y, fxTextureKey(scene, name)).setDisplaySize(px, px).setTint(paint.num);
}
