/** 键值存储接口。存档只通过它读写，以后换 IndexedDB 只改这一层。 */
export interface KeyValueStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

/**
 * 浏览器 localStorage。除了这个文件，其他地方不许直接碰 localStorage。
 * 读失败按没有存档处理；写失败抛出，由调用方决定怎么办。
 */
export const localStorageAdapter: KeyValueStorage = {
  get(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (error) {
      throw new Error(`写入存储失败：${key}`, { cause: error });
    }
  },
  remove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch (error) {
      throw new Error(`删除存储失败：${key}`, { cause: error });
    }
  },
};
