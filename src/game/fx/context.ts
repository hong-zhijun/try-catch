import type Phaser from 'phaser';
import type { Rng } from '../../core/rng';
import type { FxStep } from '../../data/skill-fx';
import type { SkillDef } from '../../data/types';
import type { ParticleBudget } from './budget';
import type { FxPaint } from './paint';

/** 一只精灵在画面上的位置和大小。读的是当前值：动画中它会移动，特效要跟着它。 */
export interface FxAnchor {
  readonly x: number;
  readonly y: number;
  /** 精灵的显示边长（像素），特效按它缩放。 */
  readonly size: number;
  /** 立绘；空指针没有立绘时为 null。 */
  readonly sprite: Phaser.GameObjects.Image | null;
}

/** 一次出招的特效上下文。 */
export interface FxContext {
  readonly scene: Phaser.Scene;
  readonly budget: ParticleBudget;
  /** 纯表现用的随机数，不消耗游戏的随机数序列。 */
  readonly look: Rng;
  readonly lowQuality: boolean;
  /** 施法者：投射、光束的起点，增益的位置。 */
  readonly from: FxAnchor;
  /** 受击方：投射、光束的终点，爆开、状态的位置。 */
  readonly to: FxAnchor;
  /** 这一招的技能：必杀演出写它的名字，头顶图标用它的编号找贴图（G1）。 */
  readonly skill: SkillDef;
}

/** 模板拿到的已解析参数：这一步的配置、时长、数量（已按低画质减半）和颜色。 */
export interface FxSpec {
  readonly step: FxStep;
  readonly durationMs: number;
  readonly count: number;
  readonly paint: FxPaint;
}

/** 各层的深度：精灵在 10、锥桶在 11，特效盖在精灵上面（光晕除外，它在精灵后面）。 */
export const FX_DEPTH = {
  buffHalo: 9,
  beam: 24,
  status: 26,
  projectile: 27,
  burst: 28,
  buffSpark: 29,
  /** 头顶的技能图标（G1）：盖在精灵和普通特效上面，screen 以下。 */
  headIcon: 30,
  screen: 36,
  scanline: 37,
  /** 必杀演出（G1）：压暗、图标和技能名，盖住画面上的一切（包括伤害数字和公章）。 */
  cutin: 45,
} as const;

/**
 * 把补间包成 Promise，演出按顺序 await。补间结束（或被停掉）时执行 after，只执行一次，
 * 用来销毁对象、注销粒子；被停掉时也会 resolve，免得整段演出卡住。
 */
export function tweenAsync(
  scene: Phaser.Scene,
  config: Phaser.Types.Tweens.TweenBuilderConfig,
  after?: () => void,
): Promise<void> {
  return new Promise((resolve) => {
    let finished = false;
    const finish = (): void => {
      if (finished) {
        return;
      }
      finished = true;
      after?.();
      resolve();
    };
    scene.tweens.add({ ...config, onComplete: finish, onStop: finish });
  });
}

/** 等 ms 毫秒，用场景的计时器（补间暂停时它照常走）。 */
export function wait(scene: Phaser.Scene, ms: number): Promise<void> {
  return new Promise((resolve) => {
    scene.time.delayedCall(ms, () => resolve());
  });
}

const frozen = new WeakMap<Phaser.Scene, number>();

/**
 * 顿帧：整个画面的补间暂停 ms 毫秒，计时器不受影响。
 * 几个顿帧叠在一起时，最后一个结束才恢复补间，不会提前恢复。
 */
export async function freezeFrame(scene: Phaser.Scene, ms: number): Promise<void> {
  const depth = frozen.get(scene) ?? 0;
  if (depth === 0) {
    scene.tweens.pauseAll();
  }
  frozen.set(scene, depth + 1);
  await wait(scene, ms);
  const left = (frozen.get(scene) ?? 1) - 1;
  frozen.set(scene, left);
  if (left === 0) {
    scene.tweens.resumeAll();
  }
}

/** 二次贝塞尔曲线在 t 处的值。 */
export function quadratic(from: number, control: number, to: number, t: number): number {
  const inverse = 1 - t;
  return inverse * inverse * from + 2 * inverse * t * control + t * t * to;
}
