import type Phaser from 'phaser';
import type { Rng } from '../../core/rng';
import { theme } from '../../ui/theme';
import type { ParticleBudget } from './budget';
import { tweenAsync } from './context';

/** 入场拼合用的等宽字符（03 文档 3.1）。 */
const GATHER_CHARS = ['{', '}', ';', '<', '>', '/', '=', '0', '1'];
/** 字符数：20 到 30 个。 */
const GATHER_MIN = 20;
const GATHER_RANGE = 11;
/** 散布的范围（相对精灵尺寸）。 */
const SCATTER = 0.9;
/** 聚拢到精灵中心所用的时间（毫秒）。 */
const GATHER_MS = 400;
/** 字符在精灵上面一层。 */
const GATHER_DEPTH = 12;

/**
 * 入场「字符拼合」（03 文档 3.1）：先在精灵周围随机散布 20–30 个等宽字符（族群色），
 * 400ms 内向精灵中心聚拢并淡出。精灵本身的淡入由调用方同时播。字符计入粒子上限。
 */
export function playGather(
  scene: Phaser.Scene,
  look: Rng,
  budget: ParticleBudget,
  x: number,
  y: number,
  size: number,
  css: string,
): Promise<void> {
  const count = GATHER_MIN + look.int(0, GATHER_RANGE - 1);
  const style = {
    fontFamily: theme['--font-num'],
    fontSize: theme['--fs-18'],
    color: css,
    fontStyle: 'bold',
  };
  const chars: Phaser.GameObjects.Text[] = [];
  const tasks: Promise<void>[] = [];
  for (let i = 0; i < count; i++) {
    if (!budget.acquire()) {
      break;
    }
    const startX = x + (look.next() - 0.5) * size * SCATTER;
    const startY = y + (look.next() - 0.5) * size * SCATTER;
    const char = scene.add
      .text(startX, startY, look.pick(GATHER_CHARS), style)
      .setOrigin(0.5)
      .setDepth(GATHER_DEPTH);
    chars.push(char);
    tasks.push(
      tweenAsync(scene, {
        targets: char,
        x,
        y,
        alpha: 0,
        duration: GATHER_MS,
        ease: 'Quad.easeIn',
      }),
    );
  }
  return Promise.all(tasks).then(() => {
    for (const char of chars) {
      char.destroy();
      budget.release();
    }
  });
}
