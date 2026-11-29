import { describe, expect, it } from 'vitest';
import { matchRoute } from './router';

describe('matchRoute（C3 新增的页面）', () => {
  it('同事、收件箱是底层页面', () => {
    expect(matchRoute('/colleagues')).toEqual({ name: 'colleagues' });
    expect(matchRoute('/inbox')).toEqual({ name: 'inbox' });
    expect(matchRoute('/inbox/')).toEqual({ name: 'inbox' });
  });

  it('战报回放：#/battle/123，编号是数字', () => {
    expect(matchRoute('/battle/123')).toEqual({ name: 'battle', id: 123 });
    expect(matchRoute('/battle/abc')).toBeNull();
  });

  it('从同事页挑战后的战报：#/colleagues/battle/123', () => {
    expect(matchRoute('/colleagues/battle/123')).toEqual({ name: 'challenge', id: 123 });
    expect(matchRoute('/colleagues/battle/abc')).toBeNull();
  });

  it('原来的页面不受影响', () => {
    expect(matchRoute('/team')).toEqual({ name: 'team' });
    expect(matchRoute('/')).toEqual({ name: 'floor' });
  });
});
