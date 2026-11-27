import { describe, expect, it } from 'vitest';
import { ParticleBudget } from './budget';

describe('ParticleBudget', () => {
  it('超过上限就不再登记，注销后又能登记', () => {
    const budget = new ParticleBudget(2);
    expect(budget.acquire()).toBe(true);
    expect(budget.acquire()).toBe(true);
    expect(budget.acquire()).toBe(false);
    expect(budget.count).toBe(2);
    budget.release();
    expect(budget.acquire()).toBe(true);
  });

  it('注销比登记多时不会变成负数', () => {
    const budget = new ParticleBudget(3);
    budget.release();
    expect(budget.count).toBe(0);
  });
});
