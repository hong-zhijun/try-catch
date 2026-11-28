import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { StageId } from '../data/types';

/** 一次进化演出（C4，S27）：换到手的个体当场进化时放进队列，App 层依次弹 EvolutionDialog。 */
export interface EvolutionNotice {
  /** 进化前的编号。 */
  from: string;
  /** 进化后的编号。 */
  to: string;
  shiny: boolean;
  stage: StageId;
}

export interface EvolutionQueueState {
  /** 还没弹的，第一个是当前要弹的。 */
  items: EvolutionNotice[];
  push(items: EvolutionNotice[]): void;
  /** 当前这个弹完了，移到下一个。 */
  shift(): void;
}

export function createEvolutionQueue(): StoreApi<EvolutionQueueState> {
  return createStore<EvolutionQueueState>()((set, get) => ({
    items: [],
    push(items) {
      set({ items: [...get().items, ...items] });
    },
    shift() {
      set({ items: get().items.slice(1) });
    },
  }));
}

/** 应用里共用的进化演出队列。 */
export const evolutionQueue = createEvolutionQueue();

/** 界面里取进化演出队列的 hook，selector 与 zustand 相同。 */
export function useEvolutionQueue<T>(selector: (state: EvolutionQueueState) => T): T {
  return useStore(evolutionQueue, selector);
}
