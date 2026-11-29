import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { AreaId } from '../data/areas';

/** 界面状态，不进存档：楼层页当前显示哪个区域（07 E5）。刷新页面回到 3F。 */
export interface UiState {
  currentArea: AreaId;
  setCurrentArea(area: AreaId): void;
}

export const uiStore: StoreApi<UiState> = createStore<UiState>()((set) => ({
  currentArea: 'floor-3',
  setCurrentArea(area) {
    set({ currentArea: area });
  },
}));

/** 界面里取界面状态的 hook，selector 与 zustand 相同。 */
export function useUiStore<T>(selector: (state: UiState) => T): T {
  return useStore(uiStore, selector);
}
