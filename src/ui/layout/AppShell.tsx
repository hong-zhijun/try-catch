import { useState, type ReactNode } from 'react';
import { currentSlot, formatClock } from '../../core/time';
import { account } from '../../net/services';
import { useGame } from '../../state/game-store';
import { useSession, type SyncStatus } from '../../state/session-store';
import { Button } from '../components/Button';
import { cx } from '../cx';
import styles from './AppShell.module.css';

/** 顶栏和底部导航里的页签。 */
export type ShellTab = 'floor' | 'dex' | 'team';

/** 同步状态的文字（C2 3.6）。 */
const SYNC_LABEL: Record<SyncStatus, string> = {
  idle: '准备中…',
  syncing: '同步中…',
  synced: '已同步',
  offline: '离线，稍后补传',
  error: '同步出错',
  outdated: '有新版本，请刷新',
};

const TABS: { id: ShellTab; label: string; href: string }[] = [
  { id: 'floor', label: '楼层', href: '#/' },
  { id: 'dex', label: '图鉴', href: '#/dex' },
  { id: 'team', label: '队伍', href: '#/team' },
];

export interface AppShellProps {
  /** 当前页签，高亮对应的导航。 */
  active: ShellTab;
  children: ReactNode;
}

/**
 * 应用框架：顶栏（logo、导航、时间和时段）、手机底部导航、主内容区。
 * 时间和时段从游戏状态的 now 计算。
 */
export function AppShell({ active, children }: AppShellProps) {
  const now = useGame((s) => s.now);
  const slot = currentSlot(now);
  const user = useSession((s) => s.user);
  const status = useSession((s) => s.status);
  const [leaving, setLeaving] = useState(false);

  const logout = async () => {
    setLeaving(true);
    try {
      await account.logout();
    } finally {
      setLeaving(false);
    }
  };

  return (
    <>
      <header className={styles.topbar}>
        <div className={styles.inner}>
          <div className={styles.brand}>
            try <b>{'{'}</b> catch <b>{'}'}</b>
            <small>捕获登记处</small>
          </div>
          <nav className={styles.nav} aria-label="主导航">
            {TABS.map((tab) => (
              <a
                key={tab.id}
                href={tab.href}
                className={cx(tab.id === active && styles.on)}
                aria-current={tab.id === active ? 'page' : undefined}
              >
                {tab.label}
              </a>
            ))}
          </nav>
          <div className={styles.now}>
            <span className={styles.time}>{formatClock(now)}</span>
            <span className={styles.slot}>{slot.label}</span>
          </div>
          {user !== null && (
            <div className={styles.account}>
              <span className={styles.sync} data-status={status} title={SYNC_LABEL[status]}>
                <i className={styles.dot} aria-hidden="true" />
                <span className={styles.syncText}>{SYNC_LABEL[status]}</span>
              </span>
              <span className={styles.who}>{user.name}</span>
              <Button
                size="sm"
                className={styles.logout}
                onClick={() => void logout()}
                disabled={leaving}
              >
                <span className={styles.logoutText}>退出登录</span>
                <span className={styles.logoutName}>{user.name}</span>
              </Button>
            </div>
          )}
        </div>
      </header>

      <main className={styles.page}>{children}</main>

      <nav className={styles.tabbar} aria-label="底部导航">
        {TABS.map((tab) => (
          <a
            key={tab.id}
            href={tab.href}
            className={cx(tab.id === active && styles.on)}
            aria-current={tab.id === active ? 'page' : undefined}
          >
            {tab.label}
          </a>
        ))}
      </nav>
    </>
  );
}
