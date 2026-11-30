import { useState, type ReactNode } from 'react';
import { currentSlot, formatClock } from '../../core/time';
import { account } from '../../net/services';
import { useGame } from '../../state/game-store';
import { hasSeenGuide, markGuideSeen } from '../../state/guide-seen';
import { useSession, type SyncStatus } from '../../state/session-store';
import { localStorageAdapter } from '../../state/storage';
import { Button } from '../components/Button';
import { ChangelogDialog } from '../pages/changelog/ChangelogDialog';
import { GuideDialog } from '../pages/guide/GuideDialog';
import styles from './AppShell.module.css';

/** 同步状态的文字（C2 3.6）。 */
const SYNC_LABEL: Record<SyncStatus, string> = {
  idle: '准备中…',
  syncing: '同步中…',
  synced: '已同步',
  offline: '离线，稍后补传',
  error: '同步出错',
  outdated: '有新版本，请刷新',
};

export interface AppShellProps {
  children: ReactNode;
}

/**
 * 应用框架（U1 1.2）：顶栏只有 logo（回工作台）、时间和时段、玩法说明、更新日志、同步状态、用户名、退出登录；
 * 页面导航和手机底部导航都已去掉，各功能是工作台上的区块。时间和时段从游戏状态的 now 计算。
 * 玩法说明：每个账号第一次进游戏时自动弹一次，关掉后记下来；之后点顶栏的「玩法」再看。
 * 更新日志：电脑端在「玩法」旁边；手机端顶栏放不下第二个按钮（360px 宽会溢出），从玩法说明底部进。
 */
export function AppShell({ children }: AppShellProps) {
  const now = useGame((s) => s.now);
  const slot = currentSlot(now);
  const user = useSession((s) => s.user);
  const status = useSession((s) => s.status);
  const [leaving, setLeaving] = useState(false);
  const [guideOpen, setGuideOpen] = useState(
    () => user !== null && !hasSeenGuide(localStorageAdapter, user.id),
  );

  const [changelogOpen, setChangelogOpen] = useState(false);

  const closeGuide = () => {
    setGuideOpen(false);
    if (user !== null) {
      markGuideSeen(localStorageAdapter, user.id);
    }
  };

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
          <a className={styles.brand} href="#/">
            try <b>{'{'}</b> catch <b>{'}'}</b>
            <small>捕获登记处</small>
          </a>
          <div className={styles.now}>
            <span className={styles.time}>{formatClock(now)}</span>
            <span className={styles.slot}>{slot.label}</span>
          </div>
          {user !== null && (
            <div className={styles.account}>
              <Button
                size="sm"
                className={styles.guide}
                onClick={() => setGuideOpen(true)}
                aria-label="玩法说明"
                title="玩法说明"
              >
                <span className={styles.guideText}>玩法</span>
                <span className={styles.guideMark} aria-hidden="true">
                  ?
                </span>
              </Button>
              <Button size="sm" className={styles.changelog} onClick={() => setChangelogOpen(true)}>
                更新日志
              </Button>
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
      <GuideDialog
        open={guideOpen}
        onClose={closeGuide}
        onOpenChangelog={() => {
          closeGuide();
          setChangelogOpen(true);
        }}
      />
      <ChangelogDialog open={changelogOpen} onClose={() => setChangelogOpen(false)} />
    </>
  );
}
