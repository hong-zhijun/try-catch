import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { IterationView } from '../../shared/api';
import { IterationBody } from './IterationPage';

const NOW = Date.UTC(2026, 11, 2, 12 - 8, 0);

function viewOf(over: Partial<IterationView> = {}): IterationView {
  return {
    id: 1,
    label: 'v2026.W49',
    startsAt: Date.UTC(2026, 10, 30, 10 - 8, 0),
    endsAt: Date.UTC(2026, 11, 4, 18 - 8, 0),
    target: 600,
    commits: 320,
    participants: 7,
    status: 'open',
    achieved: null,
    endsInMs: 0,
    nextInMs: 0,
    board: [
      { rank: 1, userId: 2, name: '乙', commits: 90 },
      { rank: 2, userId: 1, name: '甲', commits: 40 },
    ],
    mine: { commits: 40, rank: 2, catch: 25, pvpWin: 3, incident: 3, duty: 0 },
    rewarded: false,
    reward: null,
    ...over,
  };
}

describe('IterationBody', () => {
  it('进行中：标签、全楼进度、我的贡献明细和名次都在', () => {
    const html = renderToStaticMarkup(<IterationBody iteration={viewOf()} now={NOW} meId={1} />);
    expect(html).toContain('v2026.W49');
    expect(html).toContain('还剩');
    expect(html).toContain('320');
    expect(html).toContain('600');
    expect(html).toContain('25 只');
    // 25 抓 + 3 胜 ×3 + 3 次 ×2 = 40
    expect(html).toContain('40');
    expect(html).toContain('第 2 名');
    expect(html).toContain('乙');
  });

  it('已发版：写达成和我的奖励，不再写还剩多久', () => {
    const html = renderToStaticMarkup(
      <IterationBody
        iteration={viewOf({
          status: 'settled',
          achieved: true,
          rewarded: true,
          reward: { blocks: { runtime: 5, exception: 3 }, points: 30 },
          mine: { commits: 40, rank: 2, catch: 25, pvpWin: 3, incident: 3, duty: 0 },
        })}
        now={NOW}
        meId={1}
      />,
    );
    expect(html).toContain('已发版');
    expect(html).toContain('达成');
    expect(html).toContain('复用点');
    expect(html).not.toContain('还剩');
  });

  it('没参与：名次写未参与，没有奖励', () => {
    const html = renderToStaticMarkup(
      <IterationBody
        iteration={viewOf({
          status: 'settled',
          achieved: false,
          mine: { commits: 0, rank: null, catch: 0, pvpWin: 0, incident: 0, duty: 0 },
          reward: null,
        })}
        now={NOW}
        meId={9}
      />,
    );
    expect(html).toContain('未参与');
    expect(html).toContain('没打满');
    expect(html).toContain('本周没有提交');
  });
});
