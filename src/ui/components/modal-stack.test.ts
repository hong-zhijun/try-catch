import { describe, expect, it } from 'vitest';
import { createModalStack, type ModalEntry } from './modal-stack';

/** 只关心栈的先后顺序，回调用不到。 */
function entry(name: string): ModalEntry {
  return { id: Symbol(name), onEscape: () => {}, onTab: () => {} };
}

describe('弹出层栈', () => {
  it('最后打开的那一层是栈顶', () => {
    const stack = createModalStack();
    const outer = entry('outer');
    const inner = entry('inner');
    stack.push(outer);
    stack.push(inner);
    expect(stack.top()).toBe(inner);
  });

  it('内层关掉后，外层回到栈顶', () => {
    const stack = createModalStack();
    const outer = entry('outer');
    const inner = entry('inner');
    stack.push(outer);
    stack.push(inner);
    stack.remove(inner.id);
    expect(stack.top()).toBe(outer);
    expect(stack.isEmpty()).toBe(false);
  });

  it('外层先关（比如路由切走）时，内层仍是栈顶', () => {
    const stack = createModalStack();
    const outer = entry('outer');
    const inner = entry('inner');
    stack.push(outer);
    stack.push(inner);
    stack.remove(outer.id);
    expect(stack.top()).toBe(inner);
  });

  it('全部关掉后栈为空', () => {
    const stack = createModalStack();
    const only = entry('only');
    stack.push(only);
    stack.remove(only.id);
    expect(stack.top()).toBeUndefined();
    expect(stack.isEmpty()).toBe(true);
  });

  it('同一个 id 重复压入只登记一次，关一次就全部关掉', () => {
    const stack = createModalStack();
    const only = entry('only');
    stack.push(only);
    stack.push(only);
    stack.remove(only.id);
    expect(stack.isEmpty()).toBe(true);
  });

  it('关掉不在栈里的弹出层不报错，也不影响栈顶', () => {
    const stack = createModalStack();
    const outer = entry('outer');
    stack.push(outer);
    stack.remove(entry('never-opened').id);
    expect(stack.top()).toBe(outer);
  });
});
