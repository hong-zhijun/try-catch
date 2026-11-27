import { useEffect } from 'react';
import { modalStack } from '../components/modal-stack';
import { restoreTitle } from '../hooks/useTitleNotice';
import { setPaused } from '../pause';
import { BossSheet, BOSS_TITLE } from './BossSheet';
import { installBossIcon } from './boss-icon';
import { isBossMode, setBossMode, useBossMode } from './boss-mode';

/** 断点 768px 以上才响应老板键，即宽于 768px。 */
const WIDE_QUERY = '(min-width: 769px)';

/**
 * 老板键：电脑端按 Esc 进入 / 退出老板模式。
 * 监听挂在 window 的捕获阶段：
 * - 老板模式里 Esc 只用来退出，并阻止事件继续往下传，盖在下面的弹出层不会被顺带关掉；
 * - 普通模式下有弹出层打开时，Esc 交给弹出层（它在 document 上只关最上面一层），老板键不进入；
 *   例外是最上层标了 allowBossKey 的遭遇弹窗：抓到一半也能一键切走，遭遇原样保留。
 */
export function BossKey() {
  const boss = useBossMode();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      if (isBossMode()) {
        event.stopPropagation();
        setBossMode(false);
        return;
      }
      if (!window.matchMedia(WIDE_QUERY).matches) {
        return;
      }
      const top = modalStack.top();
      if (top !== undefined && top.allowBossKey !== true) {
        return;
      }
      // 遭遇弹窗里也能进老板模式：拦下事件，弹窗不会把 Esc 当成「离开」
      event.stopPropagation();
      setBossMode(true);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  useEffect(() => {
    if (!boss) {
      return;
    }
    setPaused('boss', true);
    document.title = BOSS_TITLE;
    const restoreIcon = installBossIcon();
    return () => {
      setPaused('boss', false);
      restoreTitle();
      restoreIcon();
    };
  }, [boss]);

  return boss ? <BossSheet /> : null;
}
