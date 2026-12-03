import { describe, expect, it } from 'vitest';
import { matchRoute } from './router';

describe('matchRoute（U1 路由表，docs/tasks/U1.md 第 1.1 节）', () => {
  it('工作台是 /，楼层是 /floor', () => {
    expect(matchRoute('/')).toEqual({ name: 'home' });
    expect(matchRoute('')).toEqual({ name: 'home' });
    expect(matchRoute('/floor')).toEqual({ name: 'floor' });
    expect(matchRoute('/floor/')).toEqual({ name: 'floor' });
  });

  it('遭遇：/encounter/:location，地点要认识', () => {
    expect(matchRoute('/encounter/workspace')).toEqual({
      name: 'encounter',
      location: 'workspace',
    });
    expect(matchRoute('/encounter/nowhere')).toBeNull();
  });

  it('图鉴和精灵履历表：/dex、/dex/:id（编号要认识）', () => {
    expect(matchRoute('/dex')).toEqual({ name: 'dex' });
    expect(matchRoute('/dex/001')).toEqual({ name: 'detail', id: '001' });
    expect(matchRoute('/dex/nope')).toBeNull();
  });

  it('队伍、同事、收件箱：都是工作台上的弹窗', () => {
    expect(matchRoute('/team')).toEqual({ name: 'team' });
    expect(matchRoute('/colleagues')).toEqual({ name: 'colleagues' });
    expect(matchRoute('/colleagues/')).toEqual({ name: 'colleagues' });
    expect(matchRoute('/inbox')).toEqual({ name: 'inbox' });
    expect(matchRoute('/inbox/')).toEqual({ name: 'inbox' });
    expect(matchRoute('/supply')).toEqual({ name: 'supply' });
    expect(matchRoute('/bag')).toEqual({ name: 'bag' });
    expect(matchRoute('/roster')).toEqual({ name: 'roster' });
    expect(matchRoute('/roster/001')).toEqual({ name: 'roster-detail', id: '001' });
    expect(matchRoute('/roster/999')).toBeNull();
  });

  it('线上事故：/incident 是整页，和道馆同级', () => {
    expect(matchRoute('/incident')).toEqual({ name: 'incident' });
    expect(matchRoute('/incident/')).toEqual({ name: 'incident' });
    expect(matchRoute('/incident/1')).toBeNull();
  });

  it('版本迭代：/iteration 是整页，和道馆同级', () => {
    expect(matchRoute('/iteration')).toEqual({ name: 'iteration' });
    expect(matchRoute('/iteration/')).toEqual({ name: 'iteration' });
    expect(matchRoute('/iteration/1')).toBeNull();
  });

  it('值班室：/duty 是整页，和道馆同级', () => {
    expect(matchRoute('/duty')).toEqual({ name: 'duty' });
    expect(matchRoute('/duty/')).toEqual({ name: 'duty' });
    expect(matchRoute('/duty/1')).toBeNull();
  });

  it('v0.6 五个新玩法都是整页路由', () => {
    expect(matchRoute('/refactor')).toEqual({ name: 'refactor' });
    expect(matchRoute('/review')).toEqual({ name: 'review' });
    expect(matchRoute('/stress')).toEqual({ name: 'stress' });
    expect(matchRoute('/bounty')).toEqual({ name: 'bounty' });
    expect(matchRoute('/archeology')).toEqual({ name: 'archeology' });
  });

  it('道馆：/gym 是整页，和花名册同级', () => {
    expect(matchRoute('/gym')).toEqual({ name: 'gym' });
    expect(matchRoute('/gym/')).toEqual({ name: 'gym' });
    expect(matchRoute('/gym/qa')).toBeNull();
  });

  it('派遣：/dispatch 是整页，和道馆同级', () => {
    expect(matchRoute('/dispatch')).toEqual({ name: 'dispatch' });
    expect(matchRoute('/dispatch/')).toEqual({ name: 'dispatch' });
    expect(matchRoute('/dispatch/qa')).toBeNull();
  });

  it('战报回放：/battle/:id 盖在收件箱上，编号是数字', () => {
    expect(matchRoute('/battle/123')).toEqual({ name: 'battle', id: 123 });
    expect(matchRoute('/battle/abc')).toBeNull();
  });

  it('从同事页挑战后的战报：/colleagues/battle/:id 盖在同事页上', () => {
    expect(matchRoute('/colleagues/battle/5')).toEqual({ name: 'challenge', id: 5 });
    expect(matchRoute('/colleagues/battle/abc')).toBeNull();
  });

  it('素材检查页不变：/dev/assets', () => {
    expect(matchRoute('/dev/assets')).toEqual({ name: 'assets' });
  });

  it('不认识的路径返回 null（由 App 跳到 /）', () => {
    expect(matchRoute('/nope')).toBeNull();
    expect(matchRoute('/floor/extra')).toBeNull();
  });
});
