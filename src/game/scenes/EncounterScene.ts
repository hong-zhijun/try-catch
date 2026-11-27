import Phaser from 'phaser';
import { createRng } from '../../core/rng';
import { findCreature, findCreatureBySpecial } from '../../core/spawn';
import { localParts } from '../../core/time';
import { locations } from '../../data/locations';
import { sizeScale } from '../../data/sizes';
import type { LocationId } from '../../data/types';
import { gameClock } from '../../state/game-store';
import { familyColor, theme, toPhaserColor } from '../../ui/theme';

/** 遭遇画面的逻辑尺寸（16:9）。 */
export const ENCOUNTER_WIDTH = 960;
export const ENCOUNTER_HEIGHT = 540;

/** 传给场景 init 的数据。 */
export interface EncounterSceneData {
  creatureId: string;
  location: LocationId;
  shiny: boolean;
  displayScale: number;
  hidden: boolean;
  /** 空指针抓到之前显示为虚线圆加 null，不加载立绘。 */
  unknown: boolean;
}

// 03 文档 3.1：待机浮动周期 2.4 秒（每只随机 ±20%），上下 4px，缩放 1.00–1.03
const IDLE_PERIOD_MS = 2400;
const IDLE_RISE_PX = 4;
const IDLE_SCALE_MAX = 1.03;
// 03 文档 2.8：精灵基准高度约画面的 0.5，水平翻转朝左
const CREATURE_HEIGHT_RATIO = 0.5;
const CREATURE_X_RATIO = 0.72;
const CREATURE_Y_RATIO = 0.36;
// 03 文档 3.3：捕捉演出的各个时间参数
const ENTRANCE_MS = 400;
const BRACKET_FLY_MS = 400;
const BRACKET_OPEN_MS = 200;
const SHAKE_COUNT = 3;
const SHAKE_HALF_MS = 250;
/** 晃动时括号左右移动的幅度。 */
const SHAKE_AMPLITUDE = 16;
const SEAL_LAND_MS = 150;
const PARTICLE_COUNT = 30;
/** 括号里那行代码左右滚动的幅度，和括号合拢后的缝宽一起决定布局。 */
const CODE_TRAVEL = 18;
/** 代码和括号内边之间至少留的余量。 */
const CODE_MARGIN = 8;
// 闪光：色相转 150°（与样张 .shiny 的 hue-rotate(150deg) 一致）
const SHINY_HUE_DEG = 150;
// 天台白天的时段：06:00–18:00（M2 任务说明）
const DAY_START_MINUTES = 6 * 60;
const DAY_END_MINUTES = 18 * 60;
/** 括号里滚过的代码行。 */
const CODE_LINES = ['catch (e) {', 'e.retry();', 'return e;', 'throw e;', 'e.stack;', '// retry'];
/** 滴答姆阶段变化 / 变身时，显示尺寸缓动的时长（M4 任务说明）。 */
const DISPLAY_SCALE_MS = 300;
/** 空指针的虚线圆：虚线一段一段画，段数越多线越密。 */
const NULL_RING_SEGMENTS = 24;
const NULL_RING_LINE_WIDTH = 3;

export class EncounterScene extends Phaser.Scene {
  private encounter: EncounterSceneData | null = null;
  /** preload 和 create 用同一个背景名，避免跨过 06:00 / 18:00 时取到没加载的图。 */
  private background = '';
  private creature: Phaser.GameObjects.Image | null = null;
  /** 空指针的虚线圆和 null 字样。 */
  private nullArt: Phaser.GameObjects.Container | null = null;
  private creatureHome = new Phaser.Math.Vector2(0, 0);
  private creatureSize = 0;
  private creatureBaseScale = 1;
  private idleTween: Phaser.Tweens.Tween | null = null;
  private resizeTween: Phaser.Tweens.Tween | null = null;
  private capturing = false;
  /** 纯表现用的随机数源，不消耗游戏的随机数序列。 */
  private readonly look = createRng();

  constructor() {
    super({ key: 'encounter' });
  }

  init(data: EncounterSceneData): void {
    this.encounter = data;
  }

  preload(): void {
    const data = this.requireEncounter();
    this.background = backgroundName(data.location, gameClock.now());
    this.load.image(`bg-${this.background}`, `/assets/bg/${this.background}.webp`);

    if (data.unknown) {
      return;
    }
    this.load.image(`creature-${data.creatureId}`, `/assets/creatures/${data.creatureId}.webp`);

    // 滴答姆在页面停留期间会变成溢出姆，先把溢出姆的图也载入，换图时不用再等加载。
    const creature = findCreature(data.creatureId);
    if (creature.special === 'tick-slime') {
      const overflow = findCreatureBySpecial('overflow');
      if (overflow !== undefined) {
        this.load.image(`creature-${overflow.id}`, `/assets/creatures/${overflow.id}.webp`);
      }
    }
  }

  create(): void {
    const data = this.requireEncounter();
    const width = this.scale.width;
    const height = this.scale.height;

    this.add.image(0, 0, `bg-${this.background}`).setOrigin(0, 0).setDisplaySize(width, height);

    this.creatureSize = this.sizeOf(data);
    this.creatureHome.set(width * CREATURE_X_RATIO, height * CREATURE_Y_RATIO);

    // hidden（海森堡虫）时只留背景，现身之后再补入场动画
    if (data.hidden) {
      return;
    }
    if (data.unknown) {
      this.createNullArt();
      return;
    }
    this.createCreature(true);
  }

  /**
   * 页面停留期间遭遇发生变化时由 EncounterPage 调用：
   * 隐身/现身、空指针样式、滴答姆变阶段（尺寸缓动）、变身（换图并闪一下）。
   */
  applyEncounter(next: EncounterSceneData): void {
    const prev = this.encounter;
    this.encounter = next;
    if (prev === null) {
      return;
    }

    if (next.hidden) {
      if (!prev.hidden || this.creature !== null || this.nullArt !== null) {
        this.clearArt();
      }
      return;
    }
    if (prev.hidden) {
      this.showArt(true);
      return;
    }
    if (next.unknown) {
      if (!prev.unknown || this.creature !== null) {
        this.createNullArt();
      }
      return;
    }
    if (prev.unknown) {
      this.createCreature(true);
      return;
    }
    if (prev.creatureId !== next.creatureId || prev.shiny !== next.shiny) {
      this.swapCreature();
      return;
    }
    if (prev.displayScale !== next.displayScale) {
      this.resizeCreature(DISPLAY_SCALE_MS);
    }
  }

  /** 按当前 encounter 重画：空指针用虚线圆，其他用立绘，entrance 控制入场动画。 */
  private showArt(entrance: boolean): void {
    if (this.requireEncounter().unknown) {
      this.createNullArt();
    } else {
      this.createCreature(entrance);
    }
  }

  /** 创建精灵立绘。entrance 为 true 时播 400ms 的入场动画。 */
  private createCreature(entrance: boolean): void {
    this.clearArt();
    const data = this.requireEncounter();
    const size = this.sizeOf(data);
    const sprite = this.add
      .image(this.creatureHome.x, this.creatureHome.y, this.textureKey(data))
      .setDisplaySize(size, size)
      .setFlipX(true)
      .setDepth(10)
      .setAlpha(0);
    this.creature = sprite;
    this.creatureSize = size;
    this.creatureBaseScale = sprite.scaleX;

    if (!entrance) {
      sprite.setAlpha(1);
      this.startIdle();
      return;
    }

    // 入场 400ms：从 0.8 倍、透明放大淡入
    sprite.setScale(this.creatureBaseScale * 0.8);
    this.tweens.add({
      targets: sprite,
      scaleX: this.creatureBaseScale,
      scaleY: this.creatureBaseScale,
      alpha: 1,
      duration: ENTRANCE_MS,
      ease: 'Quad.easeOut',
      onComplete: () => this.startIdle(),
    });
  }

  /** 空指针：虚线圆 + 等宽 null，全程用 Graphics 画，不加载立绘。 */
  private createNullArt(): void {
    this.clearArt();
    const data = this.requireEncounter();
    const size = this.sizeOf(data);
    this.creatureSize = size;

    const graphics = this.add.graphics();
    graphics.lineStyle(NULL_RING_LINE_WIDTH, toPhaserColor(theme['--c-ink-3']), 1);
    const radius = size * 0.55;
    const step = (Math.PI * 2) / NULL_RING_SEGMENTS;
    for (let i = 0; i < NULL_RING_SEGMENTS; i += 2) {
      graphics.beginPath();
      graphics.arc(0, 0, radius, i * step, (i + 1) * step, false);
      graphics.strokePath();
    }

    const label = this.add
      .text(0, 0, 'null', {
        fontFamily: theme['--font-num'],
        fontSize: theme['--fs-56'],
        color: theme['--c-ink-3'],
        fontStyle: 'bold',
      })
      .setOrigin(0.5);

    this.nullArt = this.add
      .container(this.creatureHome.x, this.creatureHome.y, [graphics, label])
      .setDepth(10);
  }

  /** 变身：换成新精灵的立绘，闪一下，尺寸按 0.3 秒缓动到新参数。 */
  private swapCreature(): void {
    const sprite = this.creature;
    if (sprite === null) {
      this.showArt(true);
      return;
    }
    this.idleTween?.stop();
    this.idleTween = null;
    const data = this.requireEncounter();
    sprite.setTexture(this.textureKey(data));
    sprite.setAlpha(1);
    this.flashAt(sprite.x, sprite.y, this.creatureSize);
    this.resizeCreature(DISPLAY_SCALE_MS);
  }

  /** 把显示尺寸缓动到当前参数（滴答姆阶段变化 / 变身）。 */
  private resizeCreature(duration: number): void {
    const sprite = this.creature;
    if (sprite === null) {
      return;
    }
    const data = this.requireEncounter();
    const size = this.sizeOf(data);
    const baseScale = size / sprite.width;
    this.creatureSize = size;
    this.creatureBaseScale = baseScale;

    // 捕捉演出正在缩放精灵，别和演出抢同一个属性
    if (this.capturing) {
      sprite.setScale(baseScale);
      return;
    }

    this.idleTween?.stop();
    this.idleTween = null;
    this.resizeTween?.stop();
    this.resizeTween = this.tweens.add({
      targets: sprite,
      scaleX: baseScale,
      scaleY: baseScale,
      duration,
      ease: 'Quad.easeOut',
      onComplete: () => {
        this.resizeTween = null;
        this.startIdle();
      },
    });
  }

  /** 精灵位置的白闪，变身时用。 */
  private flashAt(x: number, y: number, size: number): void {
    const flash = this.add
      .rectangle(x, y, size, size, toPhaserColor(theme['--c-sheet']), 0)
      .setDepth(12);
    this.tweens.add({
      targets: flash,
      alpha: 0.85,
      duration: 120,
      yoyo: true,
      ease: 'Quad.easeOut',
      onComplete: () => flash.destroy(),
    });
  }

  /** 清掉当前的立绘 / 虚线圆和它们的补间。 */
  private clearArt(): void {
    this.idleTween?.stop();
    this.idleTween = null;
    this.resizeTween?.stop();
    this.resizeTween = null;
    this.creature?.destroy();
    this.creature = null;
    this.nullArt?.destroy();
    this.nullArt = null;
  }

  /** 当前遭遇下精灵的显示边长（像素）。 */
  private sizeOf(data: EncounterSceneData): number {
    const creature = findCreature(data.creatureId);
    return this.scale.height * CREATURE_HEIGHT_RATIO * sizeScale[creature.size] * data.displayScale;
  }

  /** 立绘的贴图键，闪光时用色相旋转后的版本。 */
  private textureKey(data: EncounterSceneData): string {
    const base = `creature-${data.creatureId}`;
    return data.shiny ? this.hueRotatedTexture(base) : base;
  }

  /**
   * 播放捕捉演出，结束后 resolve。
   * success 为 true 时盖章，false 时括号碎裂、精灵跳回原位。
   */
  async playCapture(success: boolean, name: string): Promise<void> {
    if (this.capturing) {
      return;
    }
    this.capturing = true;
    try {
      await (success ? this.playSuccess(name) : this.playFailure());
    } finally {
      this.capturing = false;
    }
  }

  /** 成功：括号定住、盖章、粒子。 */
  private async playSuccess(name: string): Promise<void> {
    const width = this.scale.width;
    const height = this.scale.height;
    const centerX = width / 2;
    const centerY = height / 2;

    await this.bringBracketsIn();

    // 盖章和 caught 文字一起出现，落章后震一下
    const seal = this.buildSeal(centerX, centerY);
    await Promise.all([
      this.tweenAsync({
        targets: seal,
        scaleX: 1,
        scaleY: 1,
        duration: SEAL_LAND_MS,
        ease: 'Cubic.easeOut',
      }),
      this.flyCaughtText(name),
    ]);
    this.cameras.main.shake(120, 0.004);
    // 从括号（精灵所在位置）向外迸出，层级压在公章下面
    this.burstParticles(this.creatureHome.x, this.creatureHome.y, this.creatureColor());
    // 让章和粒子停一下再结束，页面随后弹 Toast
    await this.wait(450);
  }

  /** 失败：括号碎裂、弹出 Uncaught Exception、精灵跳回原位。 */
  private async playFailure(): Promise<void> {
    const width = this.scale.width;
    const height = this.scale.height;
    const centerX = width / 2;
    const centerY = height / 2;

    const brackets = await this.bringBracketsIn();
    this.breakBrackets(brackets.left, brackets.right);

    const failure = this.add
      .text(centerX, centerY, 'Uncaught Exception', {
        fontFamily: theme['--font-num'],
        fontSize: theme['--fs-26'],
        color: theme['--c-seal'],
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setDepth(40)
      .setAlpha(0)
      .setScale(0.7);

    await Promise.all([
      (async () => {
        await this.tweenAsync({
          targets: failure,
          alpha: 1,
          scaleX: 1,
          scaleY: 1,
          duration: 120,
          ease: 'Back.easeOut',
        });
        await this.wait(480);
        await this.tweenAsync({ targets: failure, alpha: 0, duration: 150 });
        failure.destroy();
      })(),
      this.restoreCreature(),
    ]);

    this.startIdle();
  }

  /**
   * 括号入场：从左下沿抛物线飞到精灵处（400ms），再张开框住精灵（200ms），
   * 同时精灵缩小变亮淡出。晃动 3 次，每次 500ms，每晃一次滚过一行代码。
   */
  private async bringBracketsIn(): Promise<{
    left: Phaser.GameObjects.Text;
    right: Phaser.GameObjects.Text;
  }> {
    const width = this.scale.width;
    const height = this.scale.height;
    const centerX = this.creatureHome.x;
    const centerY = this.creatureHome.y;

    this.idleTween?.stop();
    this.idleTween = null;
    if (this.creature) {
      this.creature
        .setPosition(this.creatureHome.x, this.creatureHome.y)
        .setScale(this.creatureBaseScale)
        .setAlpha(1);
    }

    const style = {
      fontFamily: theme['--font-num'],
      fontSize: theme['--fs-120'],
      color: theme['--c-ink'],
      fontStyle: 'bold',
    };
    const left = this.add.text(0, 0, '{', style).setOrigin(0.5).setDepth(20);
    const right = this.add.text(0, 0, '}', style).setOrigin(0.5).setDepth(20);

    // 缝宽按最长的一行代码算，保证代码完整落在两个括号之间；
    // 张开的幅度必须比合拢大，否则「合拢」会变成往外撑
    const codeStyle = {
      fontFamily: theme['--font-num'],
      fontSize: theme['--fs-18'],
      color: theme['--c-ink'],
    };
    const codeWidth = this.measureLongestCodeLine(codeStyle);
    const closedOffset = Math.max(
      left.width / 2 + CODE_MARGIN + SHAKE_AMPLITUDE + CODE_TRAVEL + codeWidth / 2,
      this.creatureSize * 0.3,
      54,
    );
    const openOffset = Math.max(
      this.creatureSize * 0.45,
      closedOffset + Math.max(this.creatureSize * 0.15, 28),
    );

    const startX = width * 0.14;
    const startY = height * 0.86;
    left.setPosition(startX - 26, startY);
    right.setPosition(startX + 26, startY);

    // 1. 抛物线飞到精灵处
    const leftFrom = { x: left.x, y: left.y };
    const rightFrom = { x: right.x, y: right.y };
    const leftTo = { x: centerX - 30, y: centerY };
    const rightTo = { x: centerX + 30, y: centerY };
    const apexY = Math.min(startY, centerY) - 140;
    const progress = { t: 0 };
    await this.tweenAsync({
      targets: progress,
      t: 1,
      duration: BRACKET_FLY_MS,
      ease: 'Sine.easeOut',
      onUpdate: () => {
        const t = progress.t;
        left.setPosition(
          quadratic(leftFrom.x, (leftFrom.x + leftTo.x) / 2, leftTo.x, t),
          quadratic(leftFrom.y, apexY, leftTo.y, t),
        );
        right.setPosition(
          quadratic(rightFrom.x, (rightFrom.x + rightTo.x) / 2, rightTo.x, t),
          quadratic(rightFrom.y, apexY, rightTo.y, t),
        );
      },
    });

    // 2. 括号张开框住精灵，精灵缩小变亮淡出
    await Promise.all([
      this.tweenAsync({
        targets: left,
        x: centerX - openOffset,
        duration: BRACKET_OPEN_MS,
        ease: 'Quad.easeOut',
      }),
      this.tweenAsync({
        targets: right,
        x: centerX + openOffset,
        duration: BRACKET_OPEN_MS,
        ease: 'Quad.easeOut',
      }),
      this.shrinkCreature(),
    ]);

    // 3. 合拢到能完整放下最长一行代码的宽度
    await Promise.all([
      this.tweenAsync({
        targets: left,
        x: centerX - closedOffset,
        duration: 150,
        ease: 'Quad.easeIn',
      }),
      this.tweenAsync({
        targets: right,
        x: centerX + closedOffset,
        duration: 150,
        ease: 'Quad.easeIn',
      }),
    ]);

    // 4. 晃动 3 次，每次 500ms，每晃一次滚过一行代码
    for (let i = 0; i < SHAKE_COUNT; i++) {
      const direction = i % 2 === 0 ? -1 : 1;
      const code = this.add
        .text(centerX, centerY, CODE_LINES[i % CODE_LINES.length], codeStyle)
        .setOrigin(0.5)
        .setDepth(21)
        .setAlpha(0);

      await Promise.all([
        this.tweenAsync({
          targets: left,
          x: centerX - closedOffset + direction * SHAKE_AMPLITUDE,
          duration: SHAKE_HALF_MS,
          yoyo: true,
          ease: 'Sine.easeInOut',
        }),
        this.tweenAsync({
          targets: right,
          x: centerX + closedOffset + direction * SHAKE_AMPLITUDE,
          duration: SHAKE_HALF_MS,
          yoyo: true,
          ease: 'Sine.easeInOut',
        }),
        this.rollCodeLine(code, centerX),
      ]);
      code.destroy();
    }

    return { left, right };
  }

  /** 量出最长一行代码的宽度，用来决定两个括号之间留多宽。 */
  private measureLongestCodeLine(style: Phaser.Types.GameObjects.Text.TextStyle): number {
    const longest = CODE_LINES.reduce((a, b) => (a.length >= b.length ? a : b));
    const probe = this.add.text(0, 0, longest, style).setVisible(false);
    const width = probe.width;
    probe.destroy();
    return width;
  }

  /** 括号中间滚过一行代码：从右往左滚一小段，淡入再淡出，始终落在括号之间。 */
  private async rollCodeLine(code: Phaser.GameObjects.Text, centerX: number): Promise<void> {
    code.setPosition(centerX + CODE_TRAVEL, code.y);
    await this.tweenAsync({
      targets: code,
      alpha: 1,
      x: centerX - CODE_TRAVEL,
      duration: SHAKE_HALF_MS,
      ease: 'Sine.easeInOut',
    });
    await this.tweenAsync({ targets: code, alpha: 0, duration: SHAKE_HALF_MS });
  }

  /** 精灵缩小到 0.3 倍、加白闪、淡出。 */
  private async shrinkCreature(): Promise<void> {
    const sprite = this.creature;
    if (!sprite) {
      return;
    }
    const flash = this.add
      .rectangle(
        sprite.x,
        sprite.y,
        this.creatureSize,
        this.creatureSize,
        toPhaserColor(theme['--c-sheet']),
        0,
      )
      .setDepth(12);

    await Promise.all([
      this.tweenAsync({
        targets: sprite,
        scaleX: this.creatureBaseScale * 0.3,
        scaleY: this.creatureBaseScale * 0.3,
        alpha: 0,
        duration: BRACKET_OPEN_MS,
        ease: 'Quad.easeIn',
      }),
      this.tweenAsync({
        targets: flash,
        alpha: 0.85,
        duration: 120,
        yoyo: true,
        ease: 'Quad.easeOut',
      }),
    ]);
    flash.destroy();
  }

  /** 失败后精灵从 0.3 倍弹回原位。 */
  private async restoreCreature(): Promise<void> {
    const sprite = this.creature;
    if (!sprite) {
      return;
    }
    sprite.setScale(this.creatureBaseScale * 0.3).setAlpha(0);
    await this.tweenAsync({
      targets: sprite,
      scaleX: this.creatureBaseScale,
      scaleY: this.creatureBaseScale,
      alpha: 1,
      y: this.creatureHome.y,
      duration: 300,
      ease: 'Back.easeOut',
    });
  }

  /** 画双圈红章 + 宋体「已捕获」，从 1.6 倍缩到 1.0 倍。 */
  private buildSeal(x: number, y: number): Phaser.GameObjects.Container {
    const color = toPhaserColor(theme['--c-seal']);
    const circles = this.add.graphics();
    circles.lineStyle(6, color, 1);
    circles.strokeCircle(0, 0, 64);
    circles.lineStyle(2, color, 1);
    circles.strokeCircle(0, 0, 54);

    const label = this.add
      .text(0, 0, '已捕获', {
        fontFamily: theme['--font-title'],
        fontSize: theme['--fs-30'],
        color: theme['--c-seal'],
        fontStyle: 'bold',
      })
      .setOrigin(0.5);

    // 正片叠底：容器本身不参与绘制，所以设在每个子对象上
    circles.setBlendMode(Phaser.BlendModes.MULTIPLY);
    label.setBlendMode(Phaser.BlendModes.MULTIPLY);

    const seal = this.add.container(x, y, [circles, label]).setDepth(40);
    seal.setScale(1.6).setRotation(Phaser.Math.DegToRad(-16)).setAlpha(0.88);
    return seal;
  }

  /** 成功后在章上方出现等宽字 caught: {名称}。 */
  private async flyCaughtText(name: string): Promise<void> {
    const width = this.scale.width;
    const height = this.scale.height;
    const text = this.add
      .text(width / 2, height / 2 - 132, `caught: ${name}`, {
        fontFamily: theme['--font-num'],
        fontSize: theme['--fs-26'],
        color: theme['--c-ink'],
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setDepth(40)
      .setAlpha(0);
    await this.tweenAsync({ targets: text, alpha: 1, duration: 150, ease: 'Quad.easeOut' });
  }

  /** 括号碎成几块向外飞散淡出。 */
  private breakBrackets(left: Phaser.GameObjects.Text, right: Phaser.GameObjects.Text): void {
    const color = toPhaserColor(theme['--c-ink']);
    for (const [brace, direction] of [
      [left, -1],
      [right, 1],
    ] as const) {
      for (let i = 0; i < 3; i++) {
        const shard = this.add
          .rectangle(brace.x + (i - 1) * 12, brace.y + (i - 1) * 44, 12, 48, color, 1)
          .setDepth(20);
        this.tweens.add({
          targets: shard,
          x: shard.x + direction * (70 + i * 30),
          y: shard.y + (i - 1) * 36,
          angle: direction * (40 + i * 30),
          alpha: 0,
          duration: 400,
          ease: 'Quad.easeOut',
          onComplete: () => shard.destroy(),
        });
      }
      brace.destroy();
    }
  }

  /** 族群色的小方块粒子，向外飞散淡出。 */
  private burstParticles(x: number, y: number, color: number): void {
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const size = 6 + Math.floor(this.look.next() * 5);
      const angle = (Math.PI * 2 * i) / PARTICLE_COUNT + this.look.next() * 0.3;
      const distance = 90 + this.look.next() * 120;
      const particle = this.add.rectangle(x, y, size, size, color, 1).setDepth(30);
      this.tweens.add({
        targets: particle,
        x: x + Math.cos(angle) * distance,
        y: y + Math.sin(angle) * distance,
        angle: 180,
        alpha: 0,
        duration: 600 + this.look.next() * 300,
        ease: 'Quad.easeOut',
        onComplete: () => particle.destroy(),
      });
    }
  }

  /** 待机浮动：周期 2.4 秒 × (0.8–1.2)，上下 4px，缩放 1.00–1.03，正弦缓动。 */
  private startIdle(): void {
    const sprite = this.creature;
    if (!sprite) {
      return;
    }
    this.idleTween?.stop();
    const factor = 0.8 + this.look.next() * 0.4;
    this.idleTween = this.tweens.add({
      targets: sprite,
      y: this.creatureHome.y - IDLE_RISE_PX,
      scaleX: this.creatureBaseScale * IDLE_SCALE_MAX,
      scaleY: this.creatureBaseScale * IDLE_SCALE_MAX,
      duration: (IDLE_PERIOD_MS * factor) / 2,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }

  /**
   * 生成闪光用的换色贴图：用 Phaser 的 ColorMatrix.hue 算出色相旋转矩阵，
   * 直接烘进一张 CanvasTexture。这样 Canvas 渲染回退时也能看到换色。
   */
  private hueRotatedTexture(key: string): string {
    const rotated = `${key}-shiny`;
    if (this.textures.exists(rotated)) {
      return rotated;
    }
    const source = this.textures.get(key).getSourceImage();
    if (!(source instanceof HTMLImageElement || source instanceof HTMLCanvasElement)) {
      return key;
    }
    const canvas = document.createElement('canvas');
    canvas.width = source.width;
    canvas.height = source.height;
    const context = canvas.getContext('2d');
    if (!context) {
      return key;
    }
    context.drawImage(source, 0, 0);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const matrix = new Phaser.Display.ColorMatrix().hue(SHINY_HUE_DEG).getData();
    const pixels = image.data;
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i];
      const g = pixels[i + 1];
      const b = pixels[i + 2];
      const a = pixels[i + 3];
      pixels[i] = clamp255(
        r * matrix[0] + g * matrix[1] + b * matrix[2] + a * matrix[3] + matrix[4],
      );
      pixels[i + 1] = clamp255(
        r * matrix[5] + g * matrix[6] + b * matrix[7] + a * matrix[8] + matrix[9],
      );
      pixels[i + 2] = clamp255(
        r * matrix[10] + g * matrix[11] + b * matrix[12] + a * matrix[13] + matrix[14],
      );
      pixels[i + 3] = clamp255(
        r * matrix[15] + g * matrix[16] + b * matrix[17] + a * matrix[18] + matrix[19],
      );
    }
    context.putImageData(image, 0, 0);
    this.textures.addCanvas(rotated, canvas);
    return rotated;
  }

  private creatureColor(): number {
    const creature = findCreature(this.requireEncounter().creatureId);
    return toPhaserColor(familyColor[creature.family]);
  }

  private requireEncounter(): EncounterSceneData {
    if (this.encounter === null) {
      throw new Error('遭遇场景没有拿到 init 数据');
    }
    return this.encounter;
  }

  /** 把补间包成 Promise，演出按顺序 await。 */
  private tweenAsync(config: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
    return new Promise((resolve) => {
      this.tweens.add({
        ...config,
        onComplete: () => resolve(),
      });
    });
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      this.time.delayedCall(ms, () => resolve());
    });
  }
}

/** 地点背景：有天台夜景的地点按 06:00–18:00 分白天和夜晚。 */
function backgroundName(location: LocationId, now: number): string {
  const def = locations[location];
  if (def.nightBackground === undefined) {
    return def.background;
  }
  const { minutes } = localParts(now);
  const day = minutes >= DAY_START_MINUTES && minutes < DAY_END_MINUTES;
  return day ? def.background : def.nightBackground;
}

/** 二次贝塞尔曲线在 t 处的值。 */
function quadratic(from: number, control: number, to: number, t: number): number {
  const inverse = 1 - t;
  return inverse * inverse * from + 2 * inverse * t * control + t * t * to;
}

function clamp255(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}
