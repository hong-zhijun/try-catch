import Phaser from 'phaser';

/** 有动画在播时的帧率上限，静止时的帧率上限（01 文档第 7 节）。 */
export const FPS_ACTIVE = 60;
export const FPS_IDLE = 30;
/** 没有动画之后，过多久才降到静止的帧率。 */
export const IDLE_DELAY_MS = 500;

/**
 * 按有没有动画在播，切换 Phaser 主循环的帧率上限。
 * 用 game.loop.setFPSLimit（Phaser 4 的运行时接口）。game.loop.targetFps 只影响内部计时，不改变实际帧率，不能用。
 * 动画开始时设 60；所有动画结束后等 500ms 再设 30。场景关闭时恢复成不限制。
 */
export class FrameRateGovernor {
  private readonly scene: Phaser.Scene;
  /** 正在播的动画数。 */
  private active = 0;
  /** 当前设置的上限，0 表示不限制。 */
  private limit = 0;
  private timer: Phaser.Time.TimerEvent | null = null;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  /** 场景 create 时调用：先按静止处理，并在场景关闭时恢复不限制。 */
  start(): void {
    this.scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.cancelIdle();
      this.apply(0);
    });
    this.scheduleIdle();
  }

  /** 开始一段动画，返回结束它的函数（只需要调一次）。 */
  begin(): () => void {
    this.active += 1;
    this.cancelIdle();
    this.apply(FPS_ACTIVE);
    let ended = false;
    return () => {
      if (ended) {
        return;
      }
      ended = true;
      this.active -= 1;
      if (this.active === 0) {
        this.scheduleIdle();
      }
    };
  }

  /** 一段固定时长的动画（补间没有 Promise 的时候用），到点自动结束。 */
  pulse(ms: number): void {
    const end = this.begin();
    this.scene.time.delayedCall(ms, end);
  }

  private scheduleIdle(): void {
    this.cancelIdle();
    this.timer = this.scene.time.delayedCall(IDLE_DELAY_MS, () => {
      this.timer = null;
      if (this.active === 0) {
        this.apply(FPS_IDLE);
      }
    });
  }

  private cancelIdle(): void {
    this.timer?.remove(false);
    this.timer = null;
  }

  private apply(limit: number): void {
    if (this.limit === limit) {
      return;
    }
    this.limit = limit;
    this.scene.game.loop.setFPSLimit(limit);
  }
}
