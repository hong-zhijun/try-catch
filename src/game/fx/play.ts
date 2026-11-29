import { fxTemplates, type FxColor, type FxStep, type FxTemplate } from '../../data/skill-fx';
import type { FamilyId } from '../../data/types';
import { playBeam } from './beam';
import { playBuff } from './buff';
import { playBurst } from './burst';
import { playCutin } from './cutin';
import { tweenAsync, type FxContext, type FxSpec } from './context';
import { playIcon } from './icon';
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

/**
 * 必杀演出（cutin）和头顶图标（icon）：不是出招本身。不算落点，冲刺也跳过它们去看后面的第一步（G1）。
 */
const LEAD_IN: ReadonlySet<FxTemplate> = new Set<FxTemplate>(['cutin', 'icon']);

const PLAYERS: Record<FxTemplate, (ctx: FxContext, spec: FxSpec) => Promise<void>> = {
  projectile: playProjectile,
  beam: playBeam,
  burst: playBurst,
  buff: playBuff,
  status: playStatus,
  screen: playScreen,
  cutin: playCutin,
  icon: playIcon,
};

/**
 * 播一个技能的特效步骤（03 文档 3.4）。
 * 没写 parallel 的步骤各占一组，组内同时播，组和组依次播。
 * 落点那一组播完调用 onImpact：界面在这一刻改体力、写日志，受击表现也从这里开始。
 * 找不到落点（全都是自己身上的效果）时，所有步骤播完才调用。
 */
export async function playFxSteps(
  ctx: FxContext,
  steps: readonly FxStep[],
  family: FamilyId | 'common',
  onImpact: () => void,
): Promise<void> {
  const groups = groupSteps(steps);
  const impact = impactGroupIndex(groups);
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

/**
 * 找落点：第一个真正打到对方身上的组的下标，没有时为 -1。增益、必杀演出、头顶图标都不算（G1）。
 * TODO(规则待定): 「哪一步算落到对方身上」是我定的：第一个非增益、非演出的组。文档没写。
 */
export function impactGroupIndex(groups: readonly (readonly FxStep[])[]): number {
  return groups.findIndex((group) =>
    group.some((step) => step.template !== 'buff' && !LEAD_IN.has(step.template)),
  );
}

/** 把步骤分组：parallel 的并进上一组，其余各开一组。 */
export function groupSteps(steps: readonly FxStep[]): FxStep[][] {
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

/** 第一个真正出招的步骤：跳过开头的必杀演出和头顶图标。冲刺的判断看它（G1）。 */
export function firstActingStep(steps: readonly FxStep[]): FxStep | undefined {
  return steps.find((step) => !LEAD_IN.has(step.template));
}

/**
 * K9：同一只精灵第二次及以后用同一个必杀，必杀演出的时长减半（默认 900ms → 450ms）。
 * 返回新的数组，配置本身不动；其他步骤原样保留。
 */
export function shortenCutin(steps: readonly FxStep[]): FxStep[] {
  return steps.map((step) =>
    step.template === 'cutin'
      ? { ...step, durationMs: (step.durationMs ?? fxTemplates.cutin.durationMs) / 2 }
      : step,
  );
}

/**
 * K9（G1）：登记一次必杀的使用，key 是「出招方 + 精灵 + 技能」。返回登记前是否已经有过（有过就缩短演出）。
 * seen 由场景持有，enterBattle 时清空。纯逻辑，不依赖 Phaser。
 */
export function markSeen(seen: Set<string>, key: string): boolean {
  if (seen.has(key)) {
    return true;
  }
  seen.add(key);
  return false;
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
