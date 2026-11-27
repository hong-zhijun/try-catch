import type { BattleEvent, BattleState } from '../../../core/battle';

/**
 * 界面上显示的战况。播放事件时按事件里报告的伤害、回复和换人逐步变化，好让体力条、飘字和工牌同时变化；
 * 回合结束后整个替换成引擎返回的 state，以它为准。
 */
export interface HpView {
  /** 我方每只的体力，顺序与队伍一致。 */
  player: number[];
  wild: number;
  /** 此刻在场的我方下标（换人事件播出时才变）。 */
  active: number;
}

/** 直接取 state 里的体力和在场的下标。 */
export function hpViewOf(state: BattleState): HpView {
  return {
    player: state.player.map((fighter) => fighter.hp),
    wild: state.wild.hp,
    active: state.active,
  };
}

/**
 * 播出一个事件之后界面上的战况。只做加减和换人：伤害和回复在引擎里已经限制过（不超过对方剩下的、
 * 不超过最大体力），这里不重新计算伤害。不修改入参。
 */
export function hpAfterEvent(view: HpView, event: BattleEvent): HpView {
  if (event.type === 'switch') {
    return { ...view, active: event.to };
  }
  if (event.type !== 'move') {
    return view;
  }
  const { active } = view;
  if (event.side === 'player') {
    return {
      player: view.player.map((hp, index) => (index === active ? hp + event.healed : hp)),
      wild: Math.max(0, view.wild - event.damage),
      active,
    };
  }
  return {
    player: view.player.map((hp, index) => (index === active ? Math.max(0, hp - event.damage) : hp)),
    wild: view.wild + event.healed,
    active,
  };
}

/** 能不能换人：队伍里除了在场的，还有没倒下的。 */
export function canSwitch(state: BattleState): boolean {
  return state.player.some((fighter, index) => index !== state.active && fighter.hp > 0);
}
