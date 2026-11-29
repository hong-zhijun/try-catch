/**
 * 捕捉演出的共用骨架（U3 B2）：出手 → 分开（精灵被吸进去）→ 合上 → 晃三下 → 抓到（庆祝 + 公章）或坏掉（精灵弹回 + 红字）。
 * 断错行只有一段「擦着飞过去」；减少动态时只淡入淡出。各段时长来自 plan.ts，各个块的手感在 styles/ 里。
 * 演出里建的对象都登记在 CaptureKit 上，结束（或中途出错）时统一清掉。
 */
import type { CatchResult } from '../../core/catch-block';
import type { CatchBlockId } from '../../data/catch-blocks';
import { BlockPiece, CaptureKit, type CaptureHost } from './kit';
import { blockTimings, REDUCED_TIMING, WOBBLE_COUNT } from './plan';
import { catchAllStyle } from './styles/catch-all';
import { exceptionStyle } from './styles/exception';
import { runtimeStyle } from './styles/runtime';
import { throwableStyle } from './styles/throwable';
import type { BlockStyle, Point } from './styles/types';
import { typoStyle } from './styles/typo';

const STYLES: Record<CatchBlockId, BlockStyle> = {
  typo: typoStyle,
  runtime: runtimeStyle,
  exception: exceptionStyle,
  throwable: throwableStyle,
  'catch-all': catchAllStyle,
};

/** 张开时两半各离中线多远（图标边长的比例）。 */
const OPEN_GAP = 0.32;
/** 捕获块的显示边长：精灵边长的这么多，夹在上下限之间。 */
const ICON_RATIO = 0.7;
const ICON_MIN = 110;
const ICON_MAX = 170;
/** 出手的起点（画面左下，玩家这边），占画面宽高的比例。 */
const THROW_FROM = { x: 0.14, y: 0.86 };

export interface CaptureShowOptions {
  block: CatchBlockId;
  result: CatchResult;
  /** 抓到时 caught: 后面写的名字。 */
  name: string;
  /** 系统开了减少动态效果。 */
  reducedMotion: boolean;
}

/** 失败时画面中间那行红字。 */
function failureText(result: CatchResult): string {
  switch (result) {
    case 'too-small':
      return 'TooBroadError';
    case 'zone-miss':
      return 'Breakpoint missed';
    default:
      return 'Uncaught Exception';
  }
}

function iconPx(host: CaptureHost): number {
  return Math.min(ICON_MAX, Math.max(ICON_MIN, host.size * ICON_RATIO));
}

/** 播一场捕捉演出，播完 resolve。抓到时精灵保持隐藏（页面随后收尾），其余情况精灵回到原位并恢复待机。 */
export async function playCaptureShow(
  host: CaptureHost,
  options: CaptureShowOptions,
): Promise<void> {
  const kit = new CaptureKit(host, options.block);
  host.stopIdle();
  try {
    if (options.reducedMotion) {
      await playReduced(kit, options);
    } else if (options.result === 'zone-miss') {
      await playMiss(kit, options);
    } else {
      await playFull(kit, options);
    }
  } finally {
    kit.cleanup();
  }
  if (options.result !== 'caught') {
    host.startIdle();
  }
}

async function playFull(kit: CaptureKit, options: CaptureShowOptions): Promise<void> {
  const { host } = kit;
  const timing = blockTimings[options.block];
  const style = STYLES[options.block];
  const px = iconPx(host);
  const from: Point = { x: kit.width * THROW_FROM.x, y: kit.height * THROW_FROM.y };
  const to: Point = { x: host.home.x, y: host.home.y };
  const piece = new BlockPiece(kit, from.x, from.y, px);

  // 1. 出手
  await style.throwIn(kit, piece, { from, to }, timing.throw);
  // 2. 两半分开，精灵被吸进中间；合上
  await Promise.all([
    piece.spread(kit, px * OPEN_GAP, timing.open, 'Quad.easeOut'),
    host.shrinkCreature(timing.open),
  ]);
  await style.close(kit, piece, timing.close);
  // 3. 晃三下，每下底下滚过一行代码
  for (let i = 0; i < WOBBLE_COUNT; i++) {
    await Promise.all([
      style.wobble(kit, piece, i, timing.wobble),
      kit.codeLine(i, piece.x, piece.y + px * 0.78, timing.wobble),
    ]);
  }
  // 4. 结果
  if (options.result === 'caught') {
    await style.celebrate(kit, piece, timing.celebrate);
    await host.stampSeal(options.name, style.sealScale, false);
    return;
  }
  await Promise.all([
    style.breakOut(kit, piece, timing.break),
    host.restoreCreature(false),
    kit.shout(failureText(options.result), timing.break),
  ]);
}

/** 断错行：块照它的方式飞过来，但擦着精灵飞过去、转着掉出画面；精灵往旁边一闪。 */
async function playMiss(kit: CaptureKit, options: CaptureShowOptions): Promise<void> {
  const { host } = kit;
  const total = blockTimings[options.block].miss;
  const style = STYLES[options.block];
  const px = iconPx(host);
  const from: Point = { x: kit.width * THROW_FROM.x, y: kit.height * THROW_FROM.y };
  const past: Point = { x: host.home.x + host.size * 0.55, y: host.home.y - host.size * 0.12 };
  const piece = new BlockPiece(kit, from.x, from.y, px);

  await Promise.all([
    style.throwIn(kit, piece, { from, to: past }, total * 0.45),
    (async () => {
      await kit.wait(total * 0.25);
      await host.dodgeCreature(total * 0.4);
    })(),
  ]);
  await Promise.all([
    kit.tween({
      targets: piece.container,
      x: past.x + kit.width * 0.25,
      y: kit.height + px,
      angle: 540,
      duration: total * 0.4,
      ease: 'Quad.easeIn',
    }),
    kit.shout(failureText('zone-miss'), total * 0.55),
    kit.undim(total * 0.3),
  ]);
}

/** 减少动态：不飞、不晃、不震、不闪、没有粒子。块淡入在精灵位置，然后直接给结果。 */
async function playReduced(kit: CaptureKit, options: CaptureShowOptions): Promise<void> {
  const { host } = kit;
  const px = iconPx(host);
  const missed = options.result === 'zone-miss';
  const at: Point = missed
    ? { x: host.home.x + host.size * 0.55, y: host.home.y }
    : { x: host.home.x, y: host.home.y };
  const piece = new BlockPiece(kit, at.x, at.y, px);
  piece.container.setAlpha(0);
  await Promise.all([
    kit.tween({ targets: piece.container, alpha: 1, duration: REDUCED_TIMING.fadeIn }),
    missed ? Promise.resolve() : host.fadeCreature(0, REDUCED_TIMING.fadeIn),
  ]);
  if (options.result === 'caught') {
    await host.stampSeal(options.name, 1, true);
    return;
  }
  await Promise.all([
    kit.tween({ targets: piece.container, alpha: 0, duration: REDUCED_TIMING.result / 2 }),
    missed ? Promise.resolve() : host.restoreCreature(true),
    kit.shout(failureText(options.result), REDUCED_TIMING.result),
  ]);
}
