import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { DutyRunView } from '../../shared/api';
import { RunPanel } from './DutyPage';

function runOf(over: Partial<DutyRunView> = {}): DutyRunView {
  return {
    id: 1,
    status: 'open',
    alertIndex: 1,
    cleared: 1,
    rounds: 8,
    pendingChoice: false,
    offer: [],
    buff: null,
    members: [
      {
        uid: 'u1',
        creatureId: '003',
        level: 60,
        stage: 'lts',
        shiny: false,
        hp: 100,
        maxHp: 200,
        fallen: false,
      },
      {
        uid: 'u2',
        creatureId: '024',
        level: 55,
        stage: 'rc',
        shiny: false,
        hp: 0,
        maxHp: 180,
        fallen: true,
      },
    ],
    ...over,
  };
}

const noop = () => undefined;

describe('RunPanel', () => {
  it('出战前：显示当前告警、体力、加成和出战按钮', () => {
    const html = renderToStaticMarkup(
      <RunPanel
        run={runOf({ buff: { atk: 1.2 } })}
        busy={false}
        onFight={noop}
        onChoose={vi.fn()}
        onLeave={noop}
      />,
    );
    expect(html).toContain('P2 队列积压');
    expect(html).toContain('第 2 / 5 关');
    expect(html).toContain('100 / 200');
    expect(html).toContain('下一场 攻击 +20%');
    expect(html).toContain('处理 P2 告警');
  });

  it('选卡阶段：三张方案都在，没有出战按钮', () => {
    const html = renderToStaticMarkup(
      <RunPanel
        run={runOf({
          pendingChoice: true,
          offer: [
            { id: 'hotfix', name: '热修复', text: '全体存活回复 40% 体力上限' },
            { id: 'rush', name: '加急', text: '下一场全体攻击 +20%' },
            { id: 'coffee', name: '咖啡', text: '下一场全体速度 +20%' },
          ],
        })}
        busy={false}
        onFight={noop}
        onChoose={vi.fn()}
        onLeave={noop}
      />,
    );
    expect(html).toContain('热修复');
    expect(html).toContain('加急');
    expect(html).toContain('咖啡');
    expect(html).not.toContain('处理 P2 告警');
  });
});
