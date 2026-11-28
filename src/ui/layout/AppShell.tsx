import { useState, type ReactNode } from 'react';
import { currentSlot, formatClock } from '../../core/time';
import { account } from '../../net/services';
import { useGame } from '../../state/game-store';
import { useSession, type SyncStatus } from '../../state/session-store';
import { Button } from '../components/Button';
import { cx } from '../cx';
import styles from './AppShell.module.css';

/** 顶栏和底部导航里的页签。 */
export type ShellTab = 'floor' | 'dex' | 'team' | 'colleagues' | 'inbox';

/** 同步状态的文字（C2 3.6）。 */
const SYNC_LABEL: Record<SyncStatus, string> = {
  idle: '准备中…',
  syncing: '同步中…',
  synced: '已同步',
  offline: '离线，稍后补传',
  error: '同步出错',
  outdated: '有新版本，请刷新',
};

/** 页签顺序：楼层、图鉴、队伍、同事、收件箱（C3，4.2）。 */
const TABS: { id: ShellTab; label: string; href: string }[] = [
  { id: 'floor', label: '楼层', href: '#/' },
  { id: 'dex', label: '图鉴', href: '#/dex' },
  { id: 'team', label: '队伍', href: '#/team' },
  { id: 'colleagues', label: '同事', href: '#/colleagues' },
  { id: 'inbox', label: '收件箱', href: '#/inbox' },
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
  const unread = useSession((s) => s.unreadBattles);
  const pendingTrades = useSession((s) => s.pendingTrades);
  const [leaving, setLeaving] = useState(false);

  /** 收件箱的红点数字（C4，4.1）：未读战报 + 发给我的、还在等回应的交换请求。 */
  const inboxCount = unread + pendingTrades;
  /** 收件箱有没处理的东西时，页签旁边一个印章红小圆点加数字。 */
  const badgeOf = (id: ShellTab) =>
    id === 'inbox' && inboxCount > 0 ? (
      <span className={styles.badge} title={`${inboxCount} 件没处理（战报、交换请求）`}>
        {inboxCount}
      </span>
    ) : null;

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
                {badgeOf(tab.id)}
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
            {badgeOf(tab.id)}
          </a>
        ))}
      </nav>
    </>
  );
}
