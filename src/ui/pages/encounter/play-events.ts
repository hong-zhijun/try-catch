import type { BattleEvent, BattleResult } from '../../../core/battle';
import type { CatchResult } from '../../../core/catch-block';
import type { CatchBlockId } from '../../../data/catch-blocks';
import type {
  BattlePlayer,
  EncounterScene,
  EncounterSceneData,
} from '../../../game/scenes/EncounterScene';
import { formatBattleEvent, type LogKind } from './battle-log';
import { hpAfterEvent, type HpView } from './battle-view';

/** 画布上播放用到的演出（EncounterScene 的这几个方法；测试里可以换成假的）。 */
export type PlaybackScene = Pick<
  EncounterScene,
  'switchPlayer' | 'playMove' | 'playFaint' | 'playEffect' | 'playCapture' | 'switchWild'
>;

/**
 * 按顺序播出一串战斗事件（遭遇页的战斗、战报回放共用，C3 4.5）：每个事件演完再播下一个，同时写日志、
 * 逐步改显示的体力，并在画布上做对应的演出（换人、出招、倒下、特效、替补上场）。
 * 这里只管顺序和「播什么」；界面相关的事（写 store、写 state、结束时怎么收尾）由调用方通过 hooks 提供。
 */
export interface PlaybackHooks {
  /** 页面还挂着。演出是异步的，回来时可能已经离开了，这时停止播放。 */
  alive(): boolean;
  /** 在画布上演出；没有画布或演出出错时跳过。 */
  perform(run: (scene: PlaybackScene) => Promise<void>): Promise<void>;
  /** 我方第 index 只：写日志用的显示名，和派上场时画布上的样子。 */
  player(index: number): { name: string; sprite: BattlePlayer };
  /** 野生方这一刻在场的那只的显示名（替补上场之后就是替补）。 */
  wildName(): string;
  /**
   * 替补上场（wild-switch）：页面记下新的野生方（遭遇页写 store、换掉 battle.wild；回放页换它的画面）。
   * 返回替补的体力，以及画布上替补的样子（null 时不换画布）。
   */
  wildSwitch(): { hp: number; sprite: EncounterSceneData | null };
  /** 日志写给哪种战斗（不写时是遭遇野生精灵）。 */
  logKind?: LogKind;
  /** 这次捕捉用的捕获块代码写法（挣脱的日志行用）。没有捕捉时不写。 */
  captureBlock?: string;
  /** 这次捕捉用的捕获块（U3：演出按它播）。没有捕捉时不写。 */
  captureBlockId?: CatchBlockId;
  /** 这次没中要替代普通捕捉失败行的特殊说法（回滚鼹鼠、Vim 隐士）。没有时不写。 */
  captureMissLine?: string;
  /** 把这一步的战况写到界面上：体力，和一行日志（null 没有日志行）。 */
  reveal(view: HpView, line: string | null): void;
}

/** 播放结束的方式：播完（返回当前体力）、遇到 end 事件（战斗结束）、页面已经离开。 */
export type PlaybackOutcome =
  { kind: 'done'; view: HpView } | { kind: 'ended'; result: BattleResult } | { kind: 'aborted' };

/**
 * 播放一串事件。start 是播放前界面上的体力（hpViewOf 取得）。
 * 每个事件：先按 hpAfterEvent 算出播完这一步的体力（替补上场时体力换成替补的），写日志行，
 * 然后做画布演出。move 的体力和日志在冲刺落地时才写（onImpact）；其他事件立刻写。
 */
export async function playBattleEvents(
  start: HpView,
  events: readonly BattleEvent[],
  hooks: PlaybackHooks,
): Promise<PlaybackOutcome> {
  let shown = start;
  for (const event of events) {
    if (!hooks.alive()) {
      return { kind: 'aborted' };
    }
    const switched = event.type === 'wild-switch' ? hooks.wildSwitch() : null;
    const base = hpAfterEvent(shown, event);
    const after = switched === null ? base : { ...base, wild: switched.hp };
    shown = after;
    const names = {
      player: hooks.player(after.active).name,
      wild: hooks.wildName(),
      block: hooks.captureBlock,
      missLine: hooks.captureMissLine,
    };
    const line = formatBattleEvent(event, names, hooks.logKind);
    let revealed = false;
    const reveal = (): void => {
      if (revealed) {
        return;
      }
      revealed = true;
      hooks.reveal(after, line);
    };
    if (event.type !== 'move') {
      reveal();
    }
    switch (event.type) {
      case 'switch':
        await hooks.perform((scene) => scene.switchPlayer(hooks.player(event.to).sprite));
        break;
      case 'move':
        await hooks.perform((scene) =>
          scene.playMove(
            event.side,
            {
              skill: event.skill,
              hit: event.hit,
              damage: event.damage,
              crit: event.crit,
              healed: event.healed,
            },
            reveal,
          ),
        );
        // 没有场景（或演出出错）时也要把体力和日志补上
        reveal();
        break;
      case 'faint':
        await hooks.perform((scene) => scene.playFaint(event.side));
        break;
      case 'effect':
        // 有数字的效果在该侧飘数字并闪白；只有文字的只写日志（reveal 已经写过）
        if (event.damage !== undefined || event.healed !== undefined) {
          await hooks.perform((scene) =>
            scene.playEffect(event.side, { damage: event.damage, healed: event.healed }),
          );
        }
        break;
      case 'capture': {
        const show = captureShowOf(event, hooks.captureBlockId, names.wild);
        await hooks.perform((scene) => scene.playCapture(show));
        break;
      }
      case 'wild-switch': {
        // 替补入场：旧的淡出，新的入场（页面已经记下新的野生方）
        const sprite = switched?.sprite ?? null;
        if (sprite !== null) {
          await hooks.perform((scene) => scene.switchWild(sprite));
        }
        break;
      }
      case 'end':
        return { kind: 'ended', result: event.result };
    }
  }
  if (!hooks.alive()) {
    return { kind: 'aborted' };
  }
  return { kind: 'done', view: shown };
}

/**
 * 战斗里的捕捉事件换算成捕捉演出（U3 B1）：抓到 → caught；接住了没按住 → broke-free；其余（断错行，
 * 以及战斗里按挣脱记日志的接不住以外的情况）→ zone-miss。没给捕获块时按拼写捕获块播（回放里不会有捕捉）。
 */
export function captureShowOf(
  event: { hit: boolean; brokeFree?: boolean },
  block: CatchBlockId | undefined,
  name: string,
): { block: CatchBlockId; result: CatchResult; name: string } {
  const result: CatchResult = event.hit
    ? 'caught'
    : event.brokeFree === true
      ? 'broke-free'
      : 'zone-miss';
  return { block: block ?? 'typo', result, name };
}
