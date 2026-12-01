/**
 * 线上事故页和工作台区块的文案（纯函数）。
 */
import { findIncidentBoss } from '../../../core/incident';
import { findCreature } from '../../../core/spawn';
import { incidentConfig } from '../../../data/incident-config';
import type { IncidentView } from '../../../shared/api';

const MINUTE = 60_000;

/** 一段时长写成「2 天 5 小时」「3 小时 20 分」「15 分钟」；不到 1 分钟按 1 分钟。 */
export function durationText(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / MINUTE));
  const days = Math.floor(minutes / (24 * 60));
  const hours = Math.floor((minutes % (24 * 60)) / 60);
  const rest = minutes % 60;
  if (days > 0) return hours > 0 ? `${days} 天 ${hours} 小时` : `${days} 天`;
  if (hours > 0) return rest > 0 ? `${hours} 小时 ${rest} 分` : `${hours} 小时`;
  return `${rest} 分钟`;
}

/** 数字加千分位：12345 → 12,345。 */
export function numberText(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

/** 血条下面的字：「剩 12,345 / 20,000」。 */
export function hpText(maxHp: number, damage: number): string {
  return `剩 ${numberText(Math.max(0, maxHp - damage))} / ${numberText(maxHp)}`;
}

/** Boss 的身份一行：「事故龙 · Lv.40 · 3 条命」。 */
export function bossLineText(bossId: string): string {
  const boss = findIncidentBoss(bossId);
  return `${findCreature(boss.creatureId).name} · Lv.${boss.level} · ${incidentConfig.lives} 条命`;
}

/** 状态一行：进行中写还剩多久，结束了写结果。 */
export function statusText(incident: IncidentView): string {
  switch (incident.status) {
    case 'open':
      return `还剩 ${durationText(incident.endsInMs)}`;
    case 'resolved':
      return '已解决';
    case 'expired':
      return '没修好，事故自己过去了';
  }
}

/** 下一次事故：「下一次大约 1 天 19 小时后」；马上就来时写「下一次马上就来」。 */
export function nextText(nextInMs: number | null): string | null {
  if (nextInMs === null) return null;
  return nextInMs <= 0 ? '下一次马上就来' : `下一次大约 ${durationText(nextInMs)}后`;
}

/** 出战按钮上的字：「出战 · 今天还剩 3 次」。 */
export function attackLabel(attacksLeft: number): string {
  return `出战 · 今天还剩 ${attacksLeft} 次`;
}

/**
 * 出战按钮不能点的原因（写在悬停提示里）；能点返回 null。按顺序：事故不在进行中、没有出战队伍、次数用完。
 */
export function attackBlockedReason(
  incident: IncidentView | null,
  attacksLeft: number,
  teamSize: number,
): string | null {
  if (incident === null || incident.status !== 'open') return '现在没有进行中的事故';
  if (teamSize === 0) return '先在队伍页安排出战队伍';
  if (attacksLeft <= 0) return '今天的出战次数用完了，明天再来';
  return null;
}

/** 我自己的一行：「我打掉 1,234 · 第 2 名 · 出战 3 次」；没打过写「我还没出战」。 */
export function mineText(incident: IncidentView): string {
  const { mine } = incident;
  if (mine.rank === null) return '我还没出战';
  return `我打掉 ${numberText(mine.damage)} · 第 ${mine.rank} 名 · 出战 ${mine.attacks} 次`;
}
