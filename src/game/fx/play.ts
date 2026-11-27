import { fxTemplates, type FxColor, type FxStep, type FxTemplate } from '../../data/skill-fx';
import type { FamilyId } from '../../data/types';
import { playBeam } from './beam';
import { playBuff } from './buff';
import { playBurst } from './burst';
import { tweenAsync, type FxContext, type FxSpec } from './context';
import { playProjectile } from './projectile';
import { paintOf } from './paint';
import { playScreen } from './screen';
import { playStatus } from './status';

/** 震屏强度：轻的同普通命中，重的同暴击（entrance 和 playMove 里的数值）。 */
const SHAKE = {
  light: { ms: 120, intensity: 0.004 },
  heavy: { ms: 200, intensity: 0.01 },
} as const;
/** 目标闪烁：每次变暗到的透明度和半程时长（毫秒）。 */
const FLICKER_ALPHA = 0.1;
const FLICKER_HALF_MS = 60;

const PLAYERS: Record<FxTemplate, (ctx: FxContext, spec: FxSpec) => Promise<void>> = {
  projectile: playProjectile,
  beam: playBeam,
  burst: playBurst,
  buff: playBuff,
  status: playStatus,
  screen: playScreen,
};

/**
 * 播一个技能的特效步骤（03 文档 3.4）。
 * TODO(规则待定): 「哪一步算落到对方身上」是我定的：第一个非增益的组。文档没写。
 * 没写 parallel 的步骤各占一组，组内同时播，组和组依次播。
 * 第一组里有打到对方身上的步骤（不是纯增益）时，那一组播完调用 onImpact：界面在这一刻改体力、写日志，
 * 受击表现也从这里开始。全都是自己身上的效果时，所有步骤播完才调用。
 */
export async function playFxSteps(
  ctx: FxContext,
  steps: readonly FxStep[],
  family: FamilyId | 'common',
  onImpact: () => void,
): Promise<void> {
  const groups = groupSteps(steps);
  const impact = groups.findIndex((group) => group.some((step) => step.template !== 'buff'));
  const defaultColor: FxColor = family === 'common' ? 'ink' : family;
  let impacted = false;
  for (let i = 0; i < groups.length; i++) {
    await Promise.all(groups[i].map((step) => playStep(ctx, step, defaultColor)));
    if (i === impact) {
      impacted = true;
      onImpact();
    }
  }
  if (!impacted) {
    onImpact();
  }
}

/** 把步骤分组：parallel 的并进上一组，其余各开一组。 */
function groupSteps(steps: readonly FxStep[]): FxStep[][] {
  const groups: FxStep[][] = [];
  for (const step of steps) {
    const last = groups[groups.length - 1];
    if (step.parallel === true && last !== undefined) {
      last.push(step);
    } else {
      groups.push([step]);
    }
  }
  return groups;
}

/** 播一步：解析时长、数量（低画质减半）和颜色，震屏和闪烁随它一起。 */
function playStep(ctx: FxContext, step: FxStep, defaultColor: FxColor): Promise<void> {
  const base = fxTemplates[step.template];
  const count = step.count ?? base.count;
  const spec: FxSpec = {
    step,
    durationMs: step.durationMs ?? base.durationMs,
    count: ctx.lowQuality ? Math.max(1, Math.floor(count / 2)) : count,
    paint: paintOf(step.color ?? defaultColor),
  };
  if (step.shake === 'light' || step.shake === 'heavy') {
    ctx.scene.cameras.main.shake(SHAKE[step.shake].ms, SHAKE[step.shake].intensity);
  }
  const run = PLAYERS[step.template](ctx, spec);
  if (step.flicker === undefined) {
    return run;
  }
  return Promise.all([run, flicker(ctx, step.flicker)]).then(() => undefined);
}

/** 目标闪烁几次：立绘变暗再亮回来。目标没有立绘（空指针）时不闪。 */
async function flicker(ctx: FxContext, times: number): Promise<void> {
  const sprite = ctx.to.sprite;
  if (sprite === null) {
    return;
  }
  for (let i = 0; i < times; i++) {
    await tweenAsync(ctx.scene, {
      targets: sprite,
      alpha: FLICKER_ALPHA,
      duration: FLICKER_HALF_MS,
      yoyo: true,
      ease: 'Linear',
    });
  }
}
