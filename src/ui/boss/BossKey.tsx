import { useEffect } from 'react';
import { restoreTitle } from '../hooks/useTitleNotice';
import { setPaused } from '../pause';
import { BossSheet, BOSS_TITLE } from './BossSheet';
import { installBossIcon } from './boss-icon';
import { isBossMode, setBossMode, useBossMode } from './boss-mode';

/** 断点 768px 以上才响应老板键，即宽于 768px。 */
const WIDE_QUERY = '(min-width: 769px)';

/**
 * 老板键：电脑端按 Esc 进入 / 退出老板模式。
 * 监听挂在 window 上：弹出层的 Esc 处理在 document 上，会先执行并 preventDefault，
 * 这样有弹出层时 Esc 只关弹出层，不会顺带切到假表格。
 */
export function BossKey() {
  const boss = useBossMode();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) {
        return;
      }
      if (!window.matchMedia(WIDE_QUERY).matches) {
        return;
      }
      setBossMode(!isBossMode());
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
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
