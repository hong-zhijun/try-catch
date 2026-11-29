/**
 * 捕捉演出（U3 B）的公共工具：场景接口、捕获块的左右两半、粒子、清理。
 * 演出里建的所有对象都登记在 kit 上，演出结束（或中途出错）时统一销毁，不在画面上留残渣。
 */
import Phaser from 'phaser';
import type { Rng } from '../../core/rng';
import { catchBlockIcon, type CatchBlockId } from '../../data/catch-blocks';
import type { FxTexture } from '../../data/skill-fx';
import { theme, toPhaserColor } from '../../ui/theme';
import type { ParticleBudget } from '../fx/budget';
import { tweenAsync, wait } from '../fx/context';
import { fxTextureKey } from '../fx/texture';

/** 演出用到的场景能力（EncounterScene 实现）。精灵本身的缩放、淡出、弹回、公章都由场景负责。 */
export interface CaptureHost {
  readonly scene: Phaser.Scene;
  /** 纯表现用的随机数。 */
  readonly look: Rng;
  readonly budget: ParticleBudget;
  /** 野生精灵的位置和显示边长。 */
  readonly home: { readonly x: number; readonly y: number };
  readonly size: number;
  stopIdle(): void;
  startIdle(): void;
  /** 精灵缩小、变亮、淡出（被吸进捕获块）。 */
  shrinkCreature(ms: number): Promise<void>;
  /** 精灵从缩小状态弹回原位。still：减少动态时只淡入。 */
  restoreCreature(still: boolean): Promise<void>;
  /** 精灵直接淡到某个透明度（减少动态用）。 */
  fadeCreature(alpha: number, ms: number): Promise<void>;
  /** 精灵往旁边一闪躲开再回来（断错行）。 */
  dodgeCreature(ms: number): Promise<void>;
  /** 公章 + caught 文字 + 粒子 + 震屏。scale：公章大小；still：减少动态时不缩放、不撒粒子、不震。 */
  stampSeal(name: string, scale: number, still: boolean): Promise<void>;
}

/** 演出的层级：暗幕只压背景（精灵在 10，像打了一束光），捕获块和特效在上面，文字和公章最上。 */
export const CAPTURE_DEPTH = {
  overlay: 5,
  behind: 18,
  piece: 22,
  front: 26,
  spark: 30,
  text: 40,
} as const;

/** 捕获块图标的贴图键（场景 preload 时按这个名字加载）。 */
export function catchBlockTextureKey(id: CatchBlockId): string {
  return `item-catch-${id}`;
}

/** 场景 preload 时调用：加载五张捕获块图标。 */
export function preloadCatchBlocks(scene: Phaser.Scene, ids: readonly CatchBlockId[]): void {
  for (const id of ids) {
    scene.load.image(catchBlockTextureKey(id), catchBlockIcon(id));
  }
}

/** 颜色：只用 theme 的值。 */
export const capturePaint = {
  ink: toPhaserColor(theme['--c-ink']),
  sheet: toPhaserColor(theme['--c-sheet']),
  seal: toPhaserColor(theme['--c-seal']),
  sealDark: toPhaserColor(theme['--c-seal-d']),
  manila: toPhaserColor(theme['--c-manila']),
  manilaDark: toPhaserColor(theme['--c-manila-d']),
  steel: toPhaserColor(theme['--c-clip']),
  steelLight: toPhaserColor(theme['--c-steel']),
  info: toPhaserColor(theme['--c-r-info']),
  warn: toPhaserColor(theme['--c-r-warn']),
  error: toPhaserColor(theme['--c-r-error']),
  fatal: toPhaserColor(theme['--c-r-fatal']),
  smoke: toPhaserColor(theme['--c-ink-3']),
} as const;

/** 晃的时候捕获块下面滚过的代码行。 */
const CODE_LINES = ['catch (e) {', 'e.retry();', 'throw e;', 'e.stack;', '// retry', 'return e;'];

/** 二次贝塞尔曲线在 t 处的值。 */
export function quad(a: number, control: number, b: number, t: number): number {
  const u = 1 - t;
  return u * u * a + 2 * u * t * control + t * t * b;
}

/**
 * 捕获块：一张图标按中线切成左右两半（同一张贴图建两个 Image，各自 setCrop），装在一个容器里。
 * 容器管整体的位置、旋转、缩放；两半各自管张开、合上。中间的核心球也跟着裂成两半，像胶囊打开。
 */
export class BlockPiece {
  readonly container: Phaser.GameObjects.Container;
  readonly left: Phaser.GameObjects.Image;
  readonly right: Phaser.GameObjects.Image;
  /** 两半的基准缩放（图标显示成 px 见方）。 */
  readonly halfScale: number;
  /** 显示边长。 */
  readonly px: number;

  constructor(kit: CaptureKit, x: number, y: number, px: number) {
    const scene = kit.scene;
    const key = catchBlockTextureKey(kit.block);
    this.px = px;
    this.left = scene.add.image(0, 0, key);
    this.right = scene.add.image(0, 0, key);
    const frameWidth = this.left.width;
    const frameHeight = this.left.height;
    this.left.setCrop(0, 0, frameWidth / 2, frameHeight);
    this.right.setCrop(frameWidth / 2, 0, frameWidth / 2, frameHeight);
    this.halfScale = px / Math.max(frameWidth, frameHeight);
    this.left.setScale(this.halfScale);
    this.right.setScale(this.halfScale);
    this.container = kit.track(
      scene.add.container(x, y, [this.left, this.right]).setDepth(CAPTURE_DEPTH.piece),
    );
  }

  get x(): number {
    return this.container.x;
  }

  get y(): number {
    return this.container.y;
  }

  /** 两半各自离中线多远（像素，局部坐标）。 */
  setGap(gap: number): this {
    this.left.x = -gap;
    this.right.x = gap;
    return this;
  }

  /** 两半补间到离中线 gap 的位置。 */
  async spread(kit: CaptureKit, gap: number, ms: number, ease: string): Promise<void> {
    await Promise.all([
      kit.tween({ targets: this.left, x: -gap, duration: ms, ease }),
      kit.tween({ targets: this.right, x: gap, duration: ms, ease }),
    ]);
  }

  /** 两半一起改颜色（tint）；null 清掉。 */
  tint(color: number | null): void {
    for (const half of [this.left, this.right]) {
      if (color === null) {
        half.clearTint();
      } else {
        half.setTint(color);
      }
    }
  }
}

/**
 * 一场捕捉演出的上下文：登记对象、补间、粒子（受同屏上限约束）、震屏、闪白、暗幕、文字，最后统一清理。
 */
export class CaptureKit {
  readonly host: CaptureHost;
  readonly block: CatchBlockId;
  private readonly owned = new Set<Phaser.GameObjects.GameObject>();
  private readonly particles = new Set<Phaser.GameObjects.GameObject>();
  private readonly updaters = new Set<() => void>();
  private overlayRect: Phaser.GameObjects.Rectangle | null = null;
  /** 各个块自己的小零件（螺丝、铁箍、挂锁、光点……），按名字存，后面的段落接着用。 */
  readonly parts = new Map<string, Phaser.GameObjects.GameObject[]>();

  constructor(host: CaptureHost, block: CatchBlockId) {
    this.host = host;
    this.block = block;
  }

  get scene(): Phaser.Scene {
    return this.host.scene;
  }

  get look(): Rng {
    return this.host.look;
  }

  get width(): number {
    return this.scene.scale.width;
  }

  get height(): number {
    return this.scene.scale.height;
  }

  /** 登记一个对象：演出结束时销毁。 */
  track<T extends Phaser.GameObjects.GameObject>(object: T): T {
    this.owned.add(object);
    object.once(Phaser.GameObjects.Events.DESTROY, () => this.owned.delete(object));
    return object;
  }

  /** 补间成 Promise（被停掉也会 resolve，不卡住演出）。 */
  tween(config: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
    return tweenAsync(this.scene, config);
  }

  wait(ms: number): Promise<void> {
    return wait(this.scene, ms);
  }

  /** 按进度 0 → 1 跑一段自定义动画（每帧回调）。 */
  progress(ms: number, ease: string, onUpdate: (t: number) => void): Promise<void> {
    const state = { t: 0 };
    return this.tween({
      targets: state,
      t: 1,
      duration: ms,
      ease,
      onUpdate: () => onUpdate(state.t),
    });
  }

  shake(ms: number, intensity: number): void {
    this.scene.cameras.main.shake(ms, intensity);
  }

  /** 整个画面闪一下白。 */
  flash(ms: number): void {
    const white = capturePaint.sheet;
    this.scene.cameras.main.flash(ms, (white >> 16) & 255, (white >> 8) & 255, white & 255);
  }

  /** 每帧调用 fn，直到演出结束（水晶的光点绕圈用）。 */
  everyFrame(fn: () => void): () => void {
    const handler = (): void => fn();
    this.scene.events.on(Phaser.Scenes.Events.UPDATE, handler);
    const remove = (): void => {
      this.scene.events.off(Phaser.Scenes.Events.UPDATE, handler);
      this.updaters.delete(remove);
    };
    this.updaters.add(remove);
    return remove;
  }

  /** 拉上暗幕（墨色半透明，盖住背景和精灵）。 */
  async dim(alpha: number, ms: number): Promise<void> {
    if (this.overlayRect === null) {
      this.overlayRect = this.track(
        this.scene.add
          .rectangle(this.width / 2, this.height / 2, this.width, this.height, capturePaint.ink, 1)
          .setDepth(CAPTURE_DEPTH.overlay)
          .setAlpha(0),
      );
    }
    await this.tween({ targets: this.overlayRect, alpha, duration: ms, ease: 'Quad.easeOut' });
  }

  /** 撤掉暗幕。 */
  async undim(ms: number): Promise<void> {
    const overlay = this.overlayRect;
    if (overlay === null) {
      return;
    }
    this.overlayRect = null;
    await this.tween({ targets: overlay, alpha: 0, duration: ms, ease: 'Quad.easeIn' });
    overlay.destroy();
  }

  /**
   * 生成一个粒子：先占同屏粒子名额，满了返回 null（调用方跳过）。粒子销毁时归还名额。
   */
  particle<T extends Phaser.GameObjects.GameObject>(make: () => T): T | null {
    if (!this.host.budget.acquire()) {
      return null;
    }
    const object = this.track(make());
    this.particles.add(object);
    object.once(Phaser.GameObjects.Events.DESTROY, () => {
      if (this.particles.delete(object)) {
        this.host.budget.release();
      }
    });
    return object;
  }

  /** 粒子补间：播完销毁。 */
  fling<T extends Phaser.GameObjects.GameObject>(
    object: T | null,
    config: Omit<Phaser.Types.Tweens.TweenBuilderConfig, 'targets'>,
  ): Promise<void> {
    if (object === null) {
      return Promise.resolve();
    }
    return tweenAsync(this.scene, { ...config, targets: object }, () => object.destroy());
  }

  /** 特效贴图（public/assets/fx），染色，px 见方。 */
  fx(name: FxTexture, x: number, y: number, px: number, color: number): Phaser.GameObjects.Image {
    return this.track(
      this.scene.add
        .image(x, y, fxTextureKey(this.scene, name))
        .setDisplaySize(px, px)
        .setTint(color)
        .setDepth(CAPTURE_DEPTH.spark),
    );
  }

  /** 一圈扩散的冲击波环。 */
  async ring(
    x: number,
    y: number,
    from: number,
    to: number,
    color: number,
    ms: number,
  ): Promise<void> {
    const ring = this.fx('shockwave', x, y, from, color).setAlpha(0.9);
    const scale = ring.scaleX;
    await this.tween({
      targets: ring,
      scaleX: (scale * to) / from,
      scaleY: (scale * to) / from,
      alpha: 0,
      duration: ms,
      ease: 'Cubic.easeOut',
    });
    ring.destroy();
  }

  /** 从 (x, y) 往四周迸出 count 颗 sparkle。 */
  sparkles(
    x: number,
    y: number,
    count: number,
    color: number,
    reach: number,
    ms: number,
  ): Promise<void> {
    const jobs: Promise<void>[] = [];
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + this.look.next() * 0.5;
      const distance = reach * (0.6 + this.look.next() * 0.6);
      const size = 18 + this.look.next() * 22;
      const spark = this.particle(() =>
        this.scene.add
          .image(x, y, fxTextureKey(this.scene, 'sparkle'))
          .setDisplaySize(size, size)
          .setTint(color)
          .setDepth(CAPTURE_DEPTH.spark),
      );
      jobs.push(
        this.fling(spark, {
          x: x + Math.cos(angle) * distance,
          y: y + Math.sin(angle) * distance,
          angle: 180,
          alpha: 0,
          duration: ms * (0.7 + this.look.next() * 0.3),
          ease: 'Quad.easeOut',
        }),
      );
    }
    return Promise.all(jobs).then(() => undefined);
  }

  /** 地面扬起几团灰（smoke 贴图，往两边散开）。 */
  dust(x: number, y: number, count: number, spread: number, ms: number): Promise<void> {
    const jobs: Promise<void>[] = [];
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const size = 50 + this.look.next() * 40;
      const puff = this.particle(() =>
        this.scene.add
          .image(x + side * this.look.next() * 20, y, fxTextureKey(this.scene, 'smoke'))
          .setDisplaySize(size, size)
          .setTint(capturePaint.smoke)
          .setAlpha(0.55)
          .setDepth(CAPTURE_DEPTH.front),
      );
      jobs.push(
        this.fling(puff, {
          x: x + side * spread * (0.5 + this.look.next() * 0.6),
          y: y - 10 - this.look.next() * 20,
          scaleX: (puff?.scaleX ?? 1) * 1.6,
          scaleY: (puff?.scaleY ?? 1) * 1.6,
          alpha: 0,
          duration: ms,
          ease: 'Quad.easeOut',
        }),
      );
    }
    return Promise.all(jobs).then(() => undefined);
  }

  /** 捕获块下面滚过一行代码（晃的时候用），从右往左、淡入淡出。 */
  async codeLine(index: number, x: number, y: number, ms: number): Promise<void> {
    const text = this.track(
      this.scene.add
        .text(x + 18, y, CODE_LINES[index % CODE_LINES.length], {
          fontFamily: theme['--font-num'],
          fontSize: theme['--fs-18'],
          color: theme['--c-ink'],
          fontStyle: 'bold',
          backgroundColor: theme['--c-sheet'],
          padding: { x: 6, y: 2 },
        })
        .setOrigin(0.5)
        .setDepth(CAPTURE_DEPTH.text)
        .setAlpha(0),
    );
    await this.tween({
      targets: text,
      alpha: 1,
      x: x - 18,
      duration: ms / 2,
      ease: 'Sine.easeInOut',
    });
    await this.tween({ targets: text, alpha: 0, duration: ms / 2 });
    text.destroy();
  }

  /** 画面中间弹出一行红字（Uncaught Exception 等），停一会儿淡出。 */
  async shout(message: string, ms: number): Promise<void> {
    const text = this.track(
      this.scene.add
        .text(this.width / 2, this.height / 2, message, {
          fontFamily: theme['--font-num'],
          fontSize: theme['--fs-26'],
          color: theme['--c-seal'],
          fontStyle: 'bold',
          backgroundColor: theme['--c-sheet'],
          padding: { x: 10, y: 4 },
        })
        .setOrigin(0.5)
        .setDepth(CAPTURE_DEPTH.text)
        .setAlpha(0)
        .setScale(0.7),
    );
    const show = Math.min(120, ms * 0.2);
    const fade = Math.min(150, ms * 0.25);
    await this.tween({
      targets: text,
      alpha: 1,
      scaleX: 1,
      scaleY: 1,
      duration: show,
      ease: 'Back.easeOut',
    });
    await this.wait(Math.max(0, ms - show - fade));
    await this.tween({ targets: text, alpha: 0, duration: fade });
    text.destroy();
  }

  /** 存一组零件。 */
  keep(name: string, objects: Phaser.GameObjects.GameObject[]): void {
    this.parts.set(name, objects);
  }

  /** 取一组零件（没有时是空数组）。 */
  get(name: string): Phaser.GameObjects.GameObject[] {
    return this.parts.get(name) ?? [];
  }

  /** 演出结束：停掉每帧回调，销毁登记过的所有对象（粒子名额随之归还）。 */
  cleanup(): void {
    for (const remove of [...this.updaters]) {
      remove();
    }
    for (const object of [...this.owned]) {
      if (object instanceof Phaser.GameObjects.Container) {
        this.scene.tweens.killTweensOf(object.list);
      }
      this.scene.tweens.killTweensOf(object);
      object.destroy();
    }
    this.owned.clear();
    this.overlayRect = null;
    this.parts.clear();
  }
}
