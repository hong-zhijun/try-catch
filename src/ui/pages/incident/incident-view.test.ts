import { describe, expect, it } from 'vitest';
import { incidentBosses, incidentConfig } from '../../../data/incident-config';
import type { IncidentView } from '../../../shared/api';
import {
  attackBlockedReason,
  attackLabel,
  bossLineText,
  durationText,
  hpText,
  mineText,
  nextText,
  statusText,
} from './incident-view';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

function view(patch: Partial<IncidentView> = {}): IncidentView {
  return {
    id: 1,
    bossId: incidentBosses[0].id,
    status: 'open',
    maxHp: 20000,
    damage: 7655,
    startedAt: 0,
    endsAt: 3 * DAY,
    endsInMs: 2 * DAY + 5 * HOUR,
    skills: [],
    board: [],
    mine: { damage: 0, attacks: 0, rank: null },
    ...patch,
  };
}

describe('线上事故的文案', () => {
  it('时长：天和小时、小时和分、分钟；不到 1 分钟按 1 分钟', () => {
    expect(durationText(2 * DAY + 5 * HOUR)).toBe('2 天 5 小时');
    expect(durationText(2 * DAY)).toBe('2 天');
    expect(durationText(3 * HOUR + 20 * MIN)).toBe('3 小时 20 分');
    expect(durationText(3 * HOUR)).toBe('3 小时');
    expect(durationText(15 * MIN)).toBe('15 分钟');
    expect(durationText(10)).toBe('1 分钟');
  });

  it('血条：剩多少 / 一共多少，带千分位', () => {
    expect(hpText(20000, 7655)).toBe('剩 12,345 / 20,000');
    expect(hpText(100, 150)).toBe('剩 0 / 100');
  });

  it('Boss 一行写精灵名、等级和命数', () => {
    const boss = incidentBosses[0];
    expect(bossLineText(boss.id)).toContain(`Lv.${boss.level}`);
    expect(bossLineText(boss.id)).toContain(`${incidentConfig.lives} 条命`);
  });

  it('状态：进行中写还剩多久，解决了、没修好各一句', () => {
    expect(statusText(view())).toBe('还剩 2 天 5 小时');
    expect(statusText(view({ status: 'resolved' }))).toBe('已解决');
    expect(statusText(view({ status: 'expired' }))).toBe('没修好，事故自己过去了');
  });

  it('下一次：有进行中的不写；马上就来；多久以后', () => {
    expect(nextText(null)).toBeNull();
    expect(nextText(0)).toBe('下一次马上就来');
    expect(nextText(DAY + 19 * HOUR)).toBe('下一次大约 1 天 19 小时后');
  });

  it('出战按钮：次数写在按钮上；不能点时按顺序给原因', () => {
    expect(attackLabel(3)).toBe('出战 · 今天还剩 3 次');
    expect(attackBlockedReason(null, 3, 3)).toBe('现在没有进行中的事故');
    expect(attackBlockedReason(view({ status: 'resolved' }), 3, 3)).toBe('现在没有进行中的事故');
    expect(attackBlockedReason(view(), 3, 0)).toBe('先在队伍页安排出战队伍');
    expect(attackBlockedReason(view(), 0, 3)).toBe('今天的出战次数用完了，明天再来');
    expect(attackBlockedReason(view(), 1, 3)).toBeNull();
  });

  it('我自己的一行', () => {
    expect(mineText(view())).toBe('我还没出战');
    expect(mineText(view({ mine: { damage: 1234, attacks: 3, rank: 2 } }))).toBe(
      '我打掉 1,234 · 第 2 名 · 出战 3 次',
    );
  });
});
