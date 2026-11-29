import type { AreaDef } from '../../../data/areas';
import type { ToastInput } from '../../components/toast/toast-bus';

/**
 * 点了未开放的区域：提示还差几种精灵解锁。楼层的电梯面板和工作台的楼层巡查格子都用这一句（U1 3.3、4.2）。
 */
export function lockedAreaToast(area: AreaDef, caughtCount: number): ToastInput {
  return {
    type: 'info',
    title: '还没开放',
    text: `再收集 ${area.unlockAt - caughtCount} 种精灵解锁 ${area.name}`,
  };
}
