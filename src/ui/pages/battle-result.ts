import type { PvpResult } from '../../core/pvp';
import type { MatchResult } from '../components/ResultStamp';

/**
 * 战报的结果从看的人的角度（C3，4.4、4.5）：挑战方赢是胜，防守方赢是负；平局是平。
 * 服务器存的是挑战方视角的结果（attacker / defender / draw），这里按 meId 换算。
 */
export function viewResult(
  battle: { result: PvpResult; attacker: { id: number }; defender: { id: number } },
  meId: number,
): MatchResult {
  if (battle.result === 'draw') return 'draw';
  const iAmAttacker = battle.attacker.id === meId;
  const attackerWon = battle.result === 'attacker';
  return attackerWon === iAmAttacker ? 'win' : 'lose';
}
