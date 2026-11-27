import type Phaser from 'phaser';
import type { FxGlyph, FxStep, FxTexture } from '../../data/skill-fx';
import { theme } from '../../ui/theme';
import type { FxContext } from './context';
import { paintOf, type FxPaint } from './paint';
import { addTexture } from './texture';

/** 故障字符（bug 系的投射）。 */
const GLITCH_CHARS = ['#', '%', '&', '?', '!', '0', '1', 'X', 'E', '@'];
/** 代码绘制的代码行。 */
const CODE_SNIPPETS = [
  'catch (e) {',
  'e.retry();',
  'return e;',
  'throw e;',
  'e.stack;',
  '// retry',
];
/** 弹窗的内边距、标题条高度；便利贴的边长；波浪线的线宽。 */
const POPUP_PAD = 10;
const POPUP_BAR = 6;
const STICKY_SIZE = 64;
const SQUIGGLE_WIDTH = 3;

/**
 * 代码绘制的内容，返回一个以 (0, 0) 为中心的游戏对象，由调用方摆放。
 * text 是弹窗、便利贴、字符上写的文字，不写用默认值；width 是波浪线的长度。
 */
export function makeGlyph(
  ctx: FxContext,
  glyph: Exclude<FxGlyph, 'scanline'>,
  paint: FxPaint,
  width: number,
  text: string | undefined,
): Phaser.GameObjects.GameObject {
  const { scene, look } = ctx;
  switch (glyph) {
    case 'chars': {
      const chars = text ?? Array.from({ length: 3 }, () => look.pick(GLITCH_CHARS)).join('');
      return scene.add.text(0, 0, chars, monoStyle(paint, theme['--fs-22'], true)).setOrigin(0.5);
    }
    case 'code':
      return scene.add
        .text(0, 0, text ?? look.pick(CODE_SNIPPETS), monoStyle(paint, theme['--fs-18'], false))
        .setOrigin(0.5);
    // TODO(规则待定): 不写文字时的默认文案（Error、TODO）是我定的，文案待定。
    case 'popup':
      return popup(scene, paint, text ?? 'Error');
    case 'sticky':
      return sticky(scene, paint, text ?? 'TODO');
    case 'squiggle':
      return squiggle(scene, paint, width);
  }
}

/**
 * 特效本体：贴图和代码绘制的内容（写了哪样都要）装进一个容器，方便整体移动、缩放、淡出。
 * 两样都没写时用 fallbackTexture。step.scale 作用在整个容器上；basePx 是贴图的基准边长（不含 scale）。
 */
export function makePayload(
  ctx: FxContext,
  step: FxStep,
  paint: FxPaint,
  basePx: number,
  fallbackTexture: FxTexture,
): Phaser.GameObjects.Container {
  const glyph = step.glyph === 'scanline' ? undefined : step.glyph;
  const parts: Phaser.GameObjects.GameObject[] = [];
  if (step.texture !== undefined || glyph === undefined) {
    parts.push(addTexture(ctx.scene, step.texture ?? fallbackTexture, 0, 0, basePx, paint));
  }
  if (glyph !== undefined) {
    parts.push(makeGlyph(ctx, glyph, paint, basePx, step.text));
  }
  return ctx.scene.add.container(0, 0, parts).setScale(step.scale ?? 1);
}

function monoStyle(
  paint: FxPaint,
  fontSize: string,
  bold: boolean,
): Phaser.Types.GameObjects.Text.TextStyle {
  return {
    fontFamily: theme['--font-num'],
    fontSize,
    color: paint.css,
    fontStyle: bold ? 'bold' : 'normal',
  };
}

/** 报错弹窗：白底圆角框，顶上一条族群色的标题条，中间是文字。 */
function popup(scene: Phaser.Scene, paint: FxPaint, text: string): Phaser.GameObjects.Container {
  const label = scene.add
    .text(0, 0, text, {
      fontFamily: theme['--font-num'],
      fontSize: theme['--fs-15'],
      color: theme['--c-ink'],
      fontStyle: 'bold',
    })
    .setOrigin(0.5);
  const width = label.width + POPUP_PAD * 2;
  const height = label.height + POPUP_PAD;
  const radius = parseFloat(theme['--radius']);
  const box = scene.add.graphics();
  box
    .fillStyle(paintOf('sheet').num, 1)
    .fillRoundedRect(-width / 2, -height / 2, width, height, radius);
  box.lineStyle(2, paint.num, 1).strokeRoundedRect(-width / 2, -height / 2, width, height, radius);
  box.fillStyle(paint.num, 1).fillRect(-width / 2, -height / 2, width, POPUP_BAR);
  return scene.add.container(0, 0, [box, label]);
}

/** 便利贴：马克笔黄的方块，边是族群色，写着字。 */
function sticky(scene: Phaser.Scene, paint: FxPaint, text: string): Phaser.GameObjects.Container {
  const note = paintOf('marker');
  const half = STICKY_SIZE / 2;
  const box = scene.add.graphics();
  box.fillStyle(note.num, note.alpha).fillRect(-half, -half, STICKY_SIZE, STICKY_SIZE);
  box.lineStyle(2, paint.num, 1).strokeRect(-half, -half, STICKY_SIZE, STICKY_SIZE);
  const label = scene.add
    .text(0, 0, text, {
      fontFamily: theme['--font-hand'],
      fontSize: theme['--fs-15'],
      color: theme['--c-ink'],
    })
    .setOrigin(0.5);
  return scene.add.container(0, 0, [box, label]);
}

/** 波浪线：报错下面那种红色波浪下划线，宽 width。 */
function squiggle(scene: Phaser.Scene, paint: FxPaint, width: number): Phaser.GameObjects.Graphics {
  const line = scene.add.graphics();
  line.lineStyle(SQUIGGLE_WIDTH, paint.num, 1);
  line.beginPath();
  const half = width / 2;
  for (let x = -half; x <= half; x += 4) {
    const y = Math.sin(((x + half) / Math.max(width, 1)) * Math.PI * 6) * 5;
    if (x === -half) {
      line.moveTo(x, y);
    } else {
      line.lineTo(x, y);
    }
  }
  line.strokePath();
  return line;
}
