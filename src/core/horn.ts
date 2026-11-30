import { specialConfig } from '../data/special-config';

/**
 * 广播喇叭花是否还在有效期内（J3，12 文档 2.3）：广播的游戏时间 at 离现在不超过 windowMs 就算有效。
 * 前后都算：发的人和收的人的时钟可能差一点。服务器用同一个判断，拒绝太早或太晚的广播。
 * TODO(规则待定): 文档只写了「超过有效期的不处理」，没写「晚太多」是多少；这里未来方向的时间也按 windowMs 算。
 */
export function isHornFresh(at: number, now: number): boolean {
  return Math.abs(now - at) <= specialConfig.horn.windowMs;
}
