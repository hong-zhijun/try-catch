/**
 * 弹出层的打开顺序。嵌套时（比如遭遇弹窗里的「确认离开」）只有栈顶那一层响应 Esc 和焦点陷阱。
 * 这个模块不碰 DOM，方便用 Vitest 直接测试；键盘事件由 Modal 统一分发给栈顶。
 */

/** 一层弹出层在栈里的登记。 */
export interface ModalEntry {
  /** 弹出层的唯一标识，关闭时按它移除。 */
  id: symbol;
  /** Esc：交给栈顶的弹出层关闭自己。 */
  onEscape: () => void;
  /** Tab：交给栈顶的弹出层做焦点陷阱。 */
  onTab: (event: KeyboardEvent) => void;
  /** 在栈顶时，电脑端的 Esc 交给老板键。 */
  allowBossKey?: boolean;
}

export interface ModalStack {
  /** 压入一层。同一个 id 只会登记一次。 */
  push(entry: ModalEntry): void;
  /** 移除一层，不管它在栈的哪个位置（外层可能比内层先关）。不在栈里时什么也不做。 */
  remove(id: symbol): void;
  /** 栈顶的那一层；没有弹出层打开时返回 undefined。 */
  top(): ModalEntry | undefined;
  /** 没有任何弹出层打开。 */
  isEmpty(): boolean;
}

export function createModalStack(): ModalStack {
  const entries: ModalEntry[] = [];
  return {
    push(entry) {
      if (!entries.some((item) => item.id === entry.id)) {
        entries.push(entry);
      }
    },
    remove(id) {
      const index = entries.findIndex((item) => item.id === id);
      if (index !== -1) {
        entries.splice(index, 1);
      }
    },
    top() {
      return entries[entries.length - 1];
    },
    isEmpty() {
      return entries.length === 0;
    },
  };
}

/** 应用里所有弹出层共用的一份栈。 */
export const modalStack = createModalStack();
