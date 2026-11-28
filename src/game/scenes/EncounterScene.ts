import Phaser from 'phaser';
import { createRng } from '../../core/rng';
import { findCreature, findCreatureBySpecial } from '../../core/spawn';
import { localParts } from '../../core/time';
import { locations } from '../../data/locations';
import { sizeScale } from '../../data/sizes';
import { fxConfig, fxOf, fxTextureNames, type FxStep } from '../../data/skill-fx';
import type { FamilyId, LocationId, StageId } from '../../data/types';
import { gameClock } from '../../state/game-store';
import { ParticleBudget } from '../fx/budget';
import { freezeFrame, type FxAnchor, type FxContext } from '../fx/context';
import { FrameRateGovernor } from '../fx/fps';
import { playGather } from '../fx/gather';
import { playFxSteps } from '../fx/play';
import { PlayerDecor } from '../fx/player-decor';
import { artCandidates, headOf } from '../../ui/stage-art';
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
  /**
   * 野生方（C3：PvP 的防守方）的发布阶段，立绘按阶段挑（artCandidates）；不给按 alpha。
   * 遭遇页的野生精灵不给。阶段特效（描边、光晕）野生方暂时不加。TODO(规则待定): 防守方的阶段特效。
   */
  stage?: StageId;
}

/** 战斗里的一方：我方或野生方。 */
export type BattleSide = 'player' | 'wild';

/**
 * 派上场的我方精灵。shiny 决定立绘要不要换色；stage 决定立绘文件（B5），alpha 还会在头顶加锥桶。
 */
export interface BattlePlayer {
  creatureId: string;
  shiny: boolean;
  stage: StageId;
}

/** 一次出招在画面上要表现的内容（来自 move 事件）。skill 是技能编号，用来查特效配置（B7）。 */
export interface BattleMove {
  skill: string;
  hit: boolean;
  damage: number;
  crit: boolean;
  healed: number;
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
// 战斗（03 文档 3.1、3.2；B3 任务说明第 3 节）
/** 我方精灵在画面左下的位置（占画面宽、高的比例）。 */
const PLAYER_X_RATIO = 0.26;
const PLAYER_Y_RATIO = 0.7;
/** 我方精灵的尺寸：按体型规则再乘这个系数。 */
const PLAYER_SCALE = 0.9;
/** 蓄力：朝反方向后移，横向拉宽、纵向压扁。 */
const CHARGE_MS = 150;
const CHARGE_BACK_PX = 12;
const CHARGE_WIDEN = 1.1;
const CHARGE_SQUASH = 0.9;
/** 冲刺：沿两只精灵的连线前移，横向压扁、纵向拉长，加速。 */
const DASH_MS = 120;
const DASH_PX = 40;
const DASH_SQUASH = 0.9;
const DASH_STRETCH = 1.1;
/** 回位：带轻微回弹。 */
const RECOVER_MS = 200;
/** 受击：闪白 80ms；抖动左右 ±6px、3 次、共 150ms；击退倾斜 8°，200ms 内回正。 */
const FLASH_MS = 80;
const SHAKE_PX = 6;
const SHAKE_CYCLES = 3;
const SHAKE_MS = 150;
const KNOCK_DEG = 8;
const KNOCK_UP_MS = 80;
const KNOCK_BACK_MS = 120;
/** 顿帧：命中瞬间整个画面暂停，暴击更长。 */
const HITSTOP_MS = 80;
const HITSTOP_CRIT_MS = 120;
/** 震屏：普通命中轻微，暴击较强。 */
const SHAKE_HIT = { ms: 120, intensity: 0.004 };
const SHAKE_CRIT = { ms: 200, intensity: 0.01 };
/** 伤害数字：向上飘 30px 并淡出，700ms。 */
const NUMBER_RISE_PX = 30;
const NUMBER_MS = 700;
/** 倒下：变灰、下沉 20px、淡出，共 600ms，同时飘出报错。 */
const FAINT_MS = 600;
const FAINT_SINK_PX = 20;
const FAINT_TEXT = 'Process exited with code 1';
/** 换人时我方旧精灵淡出的时间。 */
const SWITCH_OUT_MS = 200;
/** alpha 的锥桶（B5）：宽度约我方精灵的 22%。 */
const CONE_URL = '/assets/acc/cone.webp';
const CONE_KEY = 'acc-cone';
const CONE_WIDTH_RATIO = 0.22;
/** 暴击时伤害数字换成的报错文案（03 文档 3.2）。 */
const CRIT_TEXTS = [
  'NullPointerException',
  'OOM',
  'Segmentation fault',
  '503 Service Unavailable',
  'Stack Overflow',
];

/** 场上一只精灵：立绘（空指针没有立绘，为 null）、基准位置和尺寸、基准缩放。 */
interface Figure {
  sprite: Phaser.GameObjects.Image | null;
  home: Phaser.Math.Vector2;
  size: number;
  baseScale: number;
}

/** 单位方向，从攻击方指向受击方。 */
interface Direction {
  x: number;
  y: number;
}

/**
 * 立绘的贴图键。基础立绘和 preload 用的 creature-{编号} 一致，升阶立绘带后缀（creature-001-rc）。
 */
function artTextureKey(url: string): string {
  const file = url.slice(url.lastIndexOf('/') + 1, -'.webp'.length);
  return `creature-${file}`;
}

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
  /** 战斗中我方在场的精灵（左下）。还没上场时为 null。 */
  private player: Phaser.GameObjects.Image | null = null;
  private playerHome = new Phaser.Math.Vector2(0, 0);
  private playerSize = 0;
  private playerBaseScale = 1;
  private playerIdle: Phaser.Tweens.Tween | null = null;
  /** 我方精灵头顶的锥桶（只有 alpha 有），和它的头顶位置。 */
  private playerCone: { sprite: Phaser.GameObjects.Image; head: { x: number; y: number } } | null =
    null;
  /** 特效的同屏粒子计数（上限在 fxConfig）、帧率控制（B7）。 */
  private readonly particles = new ParticleBudget(fxConfig.maxParticles);
  private readonly fps = new FrameRateGovernor(this);
  /** 我方精灵身上的阶段附属物：rc 描边、stable 光晕、lts 光环（B7 第 5 节）。 */
  private readonly decor = new PlayerDecor(this);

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

    // 特效贴图（B7）：加载失败时用到它的地方退回代码画的圆，不卡住
    for (const name of fxTextureNames) {
      this.load.image(`fx-${name}`, `/assets/fx/${name}.webp`);
    }

    if (data.unknown) {
      return;
    }
    // 野生方的立绘按阶段挑（C3）：候选都加载，create 时用第一个加载成功的（alpha 只有基础立绘）
    for (const url of artCandidates(data.creatureId, data.stage ?? 'alpha')) {
      this.load.image(artTextureKey(url), url);
    }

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
    this.fps.start();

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
    // 野生精灵入场：字符拼合（B7 第 4 节），和精灵淡入同时播
    void playGather(
      this,
      this.look,
      this.particles,
      this.creatureHome.x,
      this.creatureHome.y,
      this.creatureSize,
      familyColor[findCreature(data.creatureId).family],
    );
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

  /**
   * 野生方换了一只（B8，竞态双子）：旧的 200ms 淡出，新的按入场播（字符拼合、淡入）。
   * next 是新精灵的画布数据，之后 applyEncounter 就按它比较。战斗里用，页面不在战斗中时不调用。
   */
  async switchWild(next: EncounterSceneData): Promise<void> {
    // 替补的立绘（C3，按阶段）可能还没加载：先加载，再淡出旧的
    if (!next.unknown && !next.hidden) {
      await this.ensureArt(next.creatureId, next.stage ?? 'alpha');
    }
    await this.animating(async () => {
      const old = this.creature;
      if (old !== null) {
        this.idleTween?.stop();
        this.idleTween = null;
        await this.tweenAsync({
          targets: old,
          alpha: 0,
          duration: SWITCH_OUT_MS,
          ease: 'Quad.easeIn',
        });
      }
      this.clearArt();
      this.encounter = next;
      this.creatureSize = this.sizeOf(next);
      this.showArt(true);
      if (!next.unknown && !next.hidden) {
        void playGather(
          this,
          this.look,
          this.particles,
          this.creatureHome.x,
          this.creatureHome.y,
          this.creatureSize,
          familyColor[findCreature(next.creatureId).family],
        );
      }
    });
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
    this.fps.pulse(ENTRANCE_MS);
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
    this.fps.pulse(duration);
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

  /** 立绘的贴图键：按阶段挑第一个已经加载的（C3），闪光时用色相旋转后的版本。 */
  private textureKey(data: EncounterSceneData): string {
    const base = this.artKeyOf(data.creatureId, data.stage ?? 'alpha');
    return data.shiny ? this.hueRotatedTexture(base) : base;
  }

  /** 按阶段的立绘候选里第一个已经加载的贴图键；都没有时用第一个（Phaser 会显示缺图占位）。 */
  private artKeyOf(creatureId: string, stage: StageId): string {
    const keys = artCandidates(creatureId, stage).map(artTextureKey);
    return keys.find((key) => this.textures.exists(key)) ?? keys[0];
  }

  /** 按阶段加载野生方的立绘：依次试候选，第一个加载成功的为止（和 ensureTexture 的做法一样）。 */
  private async ensureArt(creatureId: string, stage: StageId): Promise<void> {
    for (const url of artCandidates(creatureId, stage)) {
      const key = artTextureKey(url);
      if (!this.textures.exists(key)) {
        await this.loadImage(key, url);
      }
      if (this.textures.exists(key)) {
        return;
      }
    }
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
      await this.animating(() => (success ? this.playSuccess(name) : this.playFailure()));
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
    this.idleTween = this.idleTo(sprite, this.creatureHome, this.creatureBaseScale);
  }

  /** 待机浮动的补间，野生和我方精灵共用。 */
  private idleTo(
    sprite: Phaser.GameObjects.Image,
    home: Phaser.Math.Vector2,
    baseScale: number,
  ): Phaser.Tweens.Tween {
    const factor = 0.8 + this.look.next() * 0.4;
    return this.tweens.add({
      targets: sprite,
      y: home.y - IDLE_RISE_PX,
      scaleX: baseScale * IDLE_SCALE_MAX,
      scaleY: baseScale * IDLE_SCALE_MAX,
      duration: (IDLE_PERIOD_MS * factor) / 2,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }

  // ---------- 战斗（B3）：我方精灵在左下，野生方仍是右上的那只 ----------

  /** 进入战斗：在左下放我方精灵（不翻转，立绘本来就朝右），尺寸按体型规则 × 0.9，播 400ms 入场。 */
  async enterBattle(player: BattlePlayer): Promise<void> {
    await this.animating(async () => {
      this.stopIdle('player');
      this.player?.destroy();
      this.player = null;
      this.clearPlayerCone();
      this.decor.clear();
      await this.showPlayer(player);
    });
  }

  /** 换人：当前我方精灵 200ms 淡出，新的播入场。 */
  async switchPlayer(player: BattlePlayer): Promise<void> {
    await this.animating(async () => {
      this.stopIdle('player');
      const old = this.player;
      if (old !== null) {
        await this.tweenAsync({
          targets: old,
          alpha: 0,
          duration: SWITCH_OUT_MS,
          ease: 'Quad.easeIn',
        });
        old.destroy();
        this.player = null;
      }
      this.clearPlayerCone();
      this.decor.clear();
      await this.showPlayer(player);
    });
  }

  /**
   * 锥桶跟着我方精灵走：动画会移动、缩放、淡入淡出精灵，所以每帧按它的位置、尺寸和透明度摆放（B5）。
   * 锥桶的底边落在头顶位置（headOf）那一点上。
   */
  update(): void {
    this.placePlayerCone();
    this.decor.follow(this.player);
  }

  /** 按我方精灵当前的位置、尺寸和透明度摆放锥桶；没有锥桶时什么也不做。 */
  private placePlayerCone(): void {
    const cone = this.playerCone;
    const sprite = this.player;
    if (cone === null || sprite === null) {
      return;
    }
    const width = sprite.displayWidth;
    const height = sprite.displayHeight;
    const coneSize = width * CONE_WIDTH_RATIO;
    cone.sprite.setDisplaySize(coneSize, coneSize);
    cone.sprite.setPosition(
      sprite.x - width / 2 + cone.head.x * width,
      sprite.y - height / 2 + cone.head.y * height,
    );
    cone.sprite.setAlpha(sprite.alpha);
  }

  /** 去掉我方精灵头顶的锥桶（换人、重新上场时）。 */
  private clearPlayerCone(): void {
    this.playerCone?.sprite.destroy();
    this.playerCone = null;
  }

  /**
   * 一次出招（B7：特效按技能配置播）。流程：蓄力 150ms → 冲刺（只给近战感强的技能，见 dashes）
   * → 特效步骤 → 落到对方身上（onImpact：界面改体力、写日志，受击表现从这里开始）→ 回位。
   * 命中且有伤害时，受击方顿帧、闪白、抖动、击退，镜头震屏，并飘伤害数字；没命中飘灰色 miss，特效照播；
   * 有回复时在攻击方头顶飘 +N HP。
   */
  async playMove(side: BattleSide, move: BattleMove, onImpact?: () => void): Promise<void> {
    const attacker = this.figureOf(side);
    const target = this.figureOf(otherSide(side));
    if (attacker === null || target === null) {
      onImpact?.();
      return;
    }
    const dx = target.home.x - attacker.home.x;
    const dy = target.home.y - attacker.home.y;
    const length = Math.hypot(dx, dy) || 1;
    const dir: Direction = { x: dx / length, y: dy / length };
    const { steps, family } = fxOf(move.skill);

    await this.animating(async () => {
      this.stopIdle(side);
      this.resetPose(attacker);
      await this.charge(attacker, dir);
      if (dashes(steps, family)) {
        await this.dash(attacker, dir);
      }
      // 落到对方身上时才开始受击表现；reaction 记下它，特效全部播完后等它收尾
      let reaction: Promise<void> = Promise.resolve();
      const ctx: FxContext = {
        scene: this,
        budget: this.particles,
        look: this.look,
        lowQuality: fxConfig.lowQuality,
        from: anchorOf(attacker),
        to: anchorOf(target),
      };
      await playFxSteps(ctx, steps, family, () => {
        onImpact?.();
        reaction = this.react(attacker, target, move, dir);
      });
      await reaction;
    });
    if (move.healed > 0) {
      this.floatText(attacker, `+${move.healed} HP`, theme['--c-pen']);
    }
    this.restartIdle(side);
  }

  /** 蓄力 150ms：朝反方向后移 12px，横向拉宽 1.1、纵向压扁 0.9。 */
  private async charge(figure: Figure, dir: Direction): Promise<void> {
    const sprite = figure.sprite;
    if (sprite === null) {
      return;
    }
    const base = figure.baseScale;
    await this.tweenAsync({
      targets: sprite,
      x: figure.home.x - dir.x * CHARGE_BACK_PX,
      y: figure.home.y - dir.y * CHARGE_BACK_PX,
      scaleX: base * CHARGE_WIDEN,
      scaleY: base * CHARGE_SQUASH,
      duration: CHARGE_MS,
      ease: 'Sine.easeOut',
    });
  }

  /** 冲刺 120ms：沿连线前移 40px，横向 0.9、纵向 1.1，加速。 */
  private async dash(figure: Figure, dir: Direction): Promise<void> {
    const sprite = figure.sprite;
    if (sprite === null) {
      return;
    }
    const base = figure.baseScale;
    await this.tweenAsync({
      targets: sprite,
      x: figure.home.x + dir.x * DASH_PX,
      y: figure.home.y + dir.y * DASH_PX,
      scaleX: base * DASH_SQUASH,
      scaleY: base * DASH_STRETCH,
      duration: DASH_MS,
      ease: 'Cubic.easeIn',
    });
  }

  /**
   * 受击表现：命中且有伤害 → 顿帧、飘伤害数字、震屏，受击方闪白、抖动、击退，攻击方同时回位；
   * 没命中飘灰色 miss，攻击方回位。
   */
  private async react(
    attacker: Figure,
    target: Figure,
    move: BattleMove,
    dir: Direction,
  ): Promise<void> {
    if (move.hit && move.damage > 0) {
      await this.hitStop(move.crit ? HITSTOP_CRIT_MS : HITSTOP_MS);
      const text = move.crit ? this.look.pick(CRIT_TEXTS) : `-${move.damage} HP`;
      this.floatText(target, text, theme['--c-seal']);
      const shake = move.crit ? SHAKE_CRIT : SHAKE_HIT;
      this.cameras.main.shake(shake.ms, shake.intensity);
      await Promise.all([this.recoil(target, dir), this.recover(attacker)]);
      return;
    }
    if (!move.hit) {
      this.floatText(target, 'miss', theme['--c-ink-3']);
    }
    await this.recover(attacker);
  }

  /**
   * 状态效果的数值（B6a）：有伤害时该侧精灵闪白、左右抖动（不冲刺、不击退），飘 -N HP；有回复时飘 +N HP。
   * 只有文字的效果不用调这里，界面只写日志。
   */
  async playEffect(side: BattleSide, effect: { damage?: number; healed?: number }): Promise<void> {
    const figure = this.figureOf(side);
    if (figure === null) {
      return;
    }
    await this.animating(async () => {
      this.stopIdle(side);
      this.resetPose(figure);
      if ((effect.damage ?? 0) > 0) {
        this.floatText(figure, `-${effect.damage} HP`, theme['--c-seal']);
        await this.flinch(figure);
      }
      if ((effect.healed ?? 0) > 0) {
        this.floatText(figure, `+${effect.healed} HP`, theme['--c-pen']);
      }
    });
    this.restartIdle(side);
  }

  /** 受击但不击退：闪白 80ms，然后左右抖动。 */
  private async flinch(figure: Figure): Promise<void> {
    const sprite = figure.sprite;
    if (sprite === null) {
      return;
    }
    sprite.setTint(toPhaserColor(theme['--c-sheet'])).setTintMode(Phaser.TintModes.FILL);
    await this.wait(FLASH_MS);
    sprite.clearTint().setTintMode(Phaser.TintModes.MULTIPLY);
    await this.shakeFigure(figure);
  }

  /** 一只精灵倒下：变灰、下沉 20px、淡出，共 600ms，同时飘出 Process exited with code 1。 */
  async playFaint(side: BattleSide): Promise<void> {
    const figure = this.figureOf(side);
    if (figure === null) {
      return;
    }
    await this.animating(async () => {
      this.stopIdle(side);
      this.resetPose(figure);
      this.floatText(figure, FAINT_TEXT, theme['--c-ink-2']);
      const sprite = figure.sprite;
      if (sprite === null) {
        return;
      }
      const gray = new Phaser.Display.ColorMatrix().grayscale(1).getData();
      sprite.setTexture(this.recolorTexture(sprite.texture.key, '-gray', gray));
      await this.tweenAsync({
        targets: sprite,
        y: figure.home.y + FAINT_SINK_PX,
        alpha: 0,
        duration: FAINT_MS,
        ease: 'Quad.easeIn',
      });
      // 倒下：阶段附属物和精灵一起消失（B7 第 5 节）
      if (side === 'player') {
        this.decor.clear();
      }
    });
  }

  /**
   * 我方精灵入场：先按需加载立绘（按阶段挑文件），alpha 再加载锥桶，放在左下，播 400ms 入场。
   * 入场时字符拼合（B7 第 4 节）；阶段附属物（B7 第 5 节）挂在精灵上，跟着它动。
   */
  private async showPlayer(player: BattlePlayer): Promise<void> {
    const creature = findCreature(player.creatureId);
    const key = await this.ensureTexture(player.creatureId, player.stage, player.shiny);
    const coneKey = player.stage === 'alpha' ? await this.ensureCone() : null;
    const size = this.scale.height * CREATURE_HEIGHT_RATIO * sizeScale[creature.size] * PLAYER_SCALE;
    this.playerHome.set(this.scale.width * PLAYER_X_RATIO, this.scale.height * PLAYER_Y_RATIO);
    this.playerSize = size;
    const sprite = this.add
      .image(this.playerHome.x, this.playerHome.y, key)
      .setDisplaySize(size, size)
      .setDepth(10)
      .setAlpha(0);
    this.player = sprite;
    this.playerBaseScale = sprite.scaleX;
    if (coneKey !== null) {
      const cone = this.add
        .image(0, 0, coneKey)
        .setOrigin(0.5, 1)
        .setDepth(11);
      this.playerCone = { sprite: cone, head: headOf(creature) };
      this.placePlayerCone();
    }
    this.decor.show(player.stage, key, creature.family);
    this.decor.follow(sprite);
    // 入场 400ms：和野生精灵一样，从 0.8 倍透明放大淡入；字符拼合同时播
    sprite.setScale(this.playerBaseScale * 0.8);
    await Promise.all([
      this.tweenAsync({
        targets: sprite,
        scaleX: this.playerBaseScale,
        scaleY: this.playerBaseScale,
        alpha: 1,
        duration: ENTRANCE_MS,
        ease: 'Quad.easeOut',
      }),
      playGather(
        this,
        this.look,
        this.particles,
        this.playerHome.x,
        this.playerHome.y,
        size,
        familyColor[creature.family],
      ),
    ]);
    this.restartIdle('player');
  }

  /**
   * 按需加载立绘：按 artCandidates 依次尝试，第一个加载成功的用；闪光返回换色后的贴图。
   * 全部失败时返回最后一个候选的键（Phaser 会显示缺图占位）。
   * 战斗开始后才知道我方精灵，所以不能放在 preload 里。
   */
  private async ensureTexture(creatureId: string, stage: StageId, shiny: boolean): Promise<string> {
    let key = `creature-${creatureId}`;
    for (const url of artCandidates(creatureId, stage)) {
      key = artTextureKey(url);
      if (!this.textures.exists(key)) {
        await this.loadImage(key, url);
      }
      if (this.textures.exists(key)) {
        break;
      }
    }
    return shiny ? this.hueRotatedTexture(key) : key;
  }

  /** 锥桶贴图：没加载过就加载；加载失败返回 null，就不画锥桶。 */
  private async ensureCone(): Promise<string | null> {
    if (!this.textures.exists(CONE_KEY)) {
      await this.loadImage(CONE_KEY, CONE_URL);
    }
    return this.textures.exists(CONE_KEY) ? CONE_KEY : null;
  }

  /** 加载一张图进贴图表。成功或失败都会 resolve；失败时贴图表里没有这个键。 */
  private loadImage(key: string, url: string): Promise<void> {
    return new Promise((resolve) => {
      this.load.once(Phaser.Loader.Events.COMPLETE, () => resolve());
      this.load.image(key, url);
      this.load.start();
    });
  }

  /** 场上这一方的精灵。我方还没上场时为 null；空指针的野生方没有立绘，sprite 为 null。 */
  private figureOf(side: BattleSide): Figure | null {
    if (side === 'wild') {
      if (this.creature === null && this.nullArt === null) {
        return null;
      }
      return {
        sprite: this.creature,
        home: this.creatureHome,
        size: this.creatureSize,
        baseScale: this.creatureBaseScale,
      };
    }
    if (this.player === null) {
      return null;
    }
    return {
      sprite: this.player,
      home: this.playerHome,
      size: this.playerSize,
      baseScale: this.playerBaseScale,
    };
  }

  private stopIdle(side: BattleSide): void {
    if (side === 'wild') {
      this.idleTween?.stop();
      this.idleTween = null;
    } else {
      this.playerIdle?.stop();
      this.playerIdle = null;
    }
  }

  /** 出招回位、入场之后，待机浮动重新开始。 */
  private restartIdle(side: BattleSide): void {
    if (side === 'wild') {
      this.startIdle();
      return;
    }
    const sprite = this.player;
    if (sprite === null) {
      return;
    }
    this.playerIdle?.stop();
    this.playerIdle = this.idleTo(sprite, this.playerHome, this.playerBaseScale);
  }

  /** 把精灵拉回基准位置、基准缩放和水平角度，动作开始前调用。 */
  private resetPose(figure: Figure): void {
    figure.sprite?.setPosition(figure.home.x, figure.home.y).setScale(figure.baseScale).setAngle(0);
  }

  /** 顿帧：整个画面的补间暂停 ms 毫秒，计时器不受影响（和特效的卡顿共用一套计数）。 */
  private async hitStop(ms: number): Promise<void> {
    await freezeFrame(this, ms);
  }

  /** 受击：闪白 80ms（整只染成白色），然后抖动和击退。 */
  private async recoil(figure: Figure, dir: Direction): Promise<void> {
    const sprite = figure.sprite;
    if (sprite === null) {
      return;
    }
    sprite.setTint(toPhaserColor(theme['--c-sheet'])).setTintMode(Phaser.TintModes.FILL);
    await this.wait(FLASH_MS);
    sprite.clearTint().setTintMode(Phaser.TintModes.MULTIPLY);
    await Promise.all([this.shakeFigure(figure), this.knockBack(figure, dir)]);
  }

  /** 抖动：左右 ±6px，3 次，共 150ms，结束回到原位。 */
  private async shakeFigure(figure: Figure): Promise<void> {
    const sprite = figure.sprite;
    if (sprite === null) {
      return;
    }
    const steps = SHAKE_CYCLES * 2;
    for (let i = 0; i < steps; i++) {
      const offset = i % 2 === 0 ? -SHAKE_PX : SHAKE_PX;
      await this.tweenAsync({
        targets: sprite,
        x: figure.home.x + offset,
        duration: SHAKE_MS / steps,
        ease: 'Linear',
      });
    }
    sprite.setX(figure.home.x);
  }

  /** 击退：朝被推的方向倾斜 8°，再回正，共 200ms。 */
  private async knockBack(figure: Figure, dir: Direction): Promise<void> {
    const sprite = figure.sprite;
    if (sprite === null) {
      return;
    }
    const angle = dir.x >= 0 ? KNOCK_DEG : -KNOCK_DEG;
    await this.tweenAsync({ targets: sprite, angle, duration: KNOCK_UP_MS, ease: 'Quad.easeOut' });
    await this.tweenAsync({ targets: sprite, angle: 0, duration: KNOCK_BACK_MS, ease: 'Quad.easeIn' });
  }

  /** 回位：200ms，带轻微回弹。 */
  private async recover(figure: Figure): Promise<void> {
    const sprite = figure.sprite;
    if (sprite === null) {
      return;
    }
    await this.tweenAsync({
      targets: sprite,
      x: figure.home.x,
      y: figure.home.y,
      scaleX: figure.baseScale,
      scaleY: figure.baseScale,
      duration: RECOVER_MS,
      ease: 'Back.easeOut',
    });
  }

  /** 在精灵头顶飘一行等宽字：向上飘 30px 并淡出，700ms。 */
  private floatText(figure: Figure | null, text: string, color: string): void {
    if (figure === null) {
      return;
    }
    const top = figure.home.y - figure.size / 2;
    const label = this.add
      .text(figure.home.x, top, text, {
        fontFamily: theme['--font-num'],
        fontSize: theme['--fs-22'],
        color,
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setDepth(40);
    this.tweens.add({
      targets: label,
      y: top - NUMBER_RISE_PX,
      alpha: 0,
      duration: NUMBER_MS,
      ease: 'Quad.easeOut',
      onComplete: () => label.destroy(),
    });
  }

  /**
   * 按颜色矩阵生成一张换色贴图，烘进 CanvasTexture（Canvas 渲染回退时也能看到换色）。已经生成过就直接用。
   * 闪光（色相旋转）和倒下（灰度）共用这一段。
   */
  private recolorTexture(key: string, suffix: string, matrix: Float32Array): string {
    const recolored = `${key}${suffix}`;
    if (this.textures.exists(recolored)) {
      return recolored;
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
    this.textures.addCanvas(recolored, canvas);
    return recolored;
  }

  /** 闪光的换色贴图：色相转 150°。 */
  private hueRotatedTexture(key: string): string {
    const matrix = new Phaser.Display.ColorMatrix().hue(SHINY_HUE_DEG).getData();
    return this.recolorTexture(key, '-shiny', matrix);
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

  /**
   * 包住一段演出：演出期间帧率上限 60，全部结束后静止 500ms 降到 30（B7，01 文档第 7 节）。
   */
  private async animating<T>(run: () => Promise<T>): Promise<T> {
    const end = this.fps.begin();
    try {
      return await run();
    } finally {
      end();
    }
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

/** 战斗里另一方。 */
function otherSide(side: BattleSide): BattleSide {
  return side === 'player' ? 'wild' : 'player';
}

/**
 * 精灵的特效锚点：读的是当前位置（动画中它会动，特效要跟着它），没有立绘时用基准位置。
 */
function anchorOf(figure: Figure): FxAnchor {
  const sprite = figure.sprite;
  const home = figure.home;
  return {
    get x() {
      return sprite?.x ?? home.x;
    },
    get y() {
      return sprite?.y ?? home.y;
    },
    size: figure.size,
    sprite,
  };
}

/**
 * 要不要冲刺：通用技能和第一步是「范围」爆开的近战感强的技能冲刺；
 * 投射、光束只蓄力后原地发射，增益（自己身上）也不冲。
 * TODO(规则待定): 「近战感强」是我按第一步的模板判断的（范围就冲，投射、光束不冲），文档没有逐个定。
 */
function dashes(steps: readonly FxStep[], family: FamilyId | 'common'): boolean {
  switch (steps[0]?.template) {
    case 'burst':
      return true;
    case 'screen':
    case 'status':
      return family === 'common';
    default:
      return false;
  }
}
