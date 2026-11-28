import { describe, expect, it } from 'vitest';
import type { BroadcastItem } from '../shared/api';
import { broadcastText } from './broadcast-text';

function item(overrides: Partial<BroadcastItem>): BroadcastItem {
  return {
    id: 1,
    userId: 2,
    userName: '老王',
    creatureId: '034',
    shiny: false,
    location: 'rooftop',
    at: 0,
    ...overrides,
  };
}

describe('broadcastText（C5，S30）', () => {
  it('普通：用户名、地点、精灵名', () => {
    expect(
      broadcastText(item({ creatureId: '014', userName: '小李', location: 'server-room' }), []),
    ).toBe('小李 在机房抓到了借用检查蟹');
  });

  it('闪光：文字里带「闪光」二字', () => {
    expect(broadcastText(item({ shiny: true }), [])).toBe('老王 在天台抓到了闪光能跑神');
  });

  it('空指针：图鉴里还没抓到过，名字写 null', () => {
    expect(
      broadcastText(item({ creatureId: '010', userName: '阿张', location: 'workspace' }), []),
    ).toBe('阿张 在工位区抓到了null');
    expect(
      broadcastText(item({ creatureId: '010', userName: '阿张', location: 'workspace' }), ['034']),
    ).toBe('阿张 在工位区抓到了null');
  });

  it('空指针：图鉴里已经抓到过，显示真实名字', () => {
    expect(
      broadcastText(item({ creatureId: '010', userName: '阿张', location: 'workspace' }), ['010']),
    ).toBe('阿张 在工位区抓到了空指针');
  });
});
