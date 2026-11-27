/**
 * 同屏粒子计数（01 文档第 7 节，上限是 fxConfig.maxParticles）。
 * 模板生成的粒子先 acquire，满了就不再生成；粒子销毁时 release。纯逻辑，不依赖 Phaser。
 */
export class ParticleBudget {
  private readonly max: number;
  private live = 0;

  constructor(max: number) {
    this.max = max;
  }

  /** 登记一个粒子。已经满了返回 false，调用方跳过生成。 */
  acquire(): boolean {
    if (this.live >= this.max) {
      return false;
    }
    this.live += 1;
    return true;
  }

  /** 粒子销毁时注销。 */
  release(): void {
    this.live = Math.max(0, this.live - 1);
  }

  /** 当前登记的粒子数。 */
  get count(): number {
    return this.live;
  }
}
