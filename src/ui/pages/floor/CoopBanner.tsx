import { useCallback, useState } from 'react';
import { findCreature } from '../../../core/spawn';
import { apiClient, syncEngine } from '../../../net/services';
import type { CoopView } from '../../../shared/api';
import { sessionStore, useSession } from '../../../state/session-store';
import { placeName } from '../../broadcast-text';
import { Button } from '../../components/Button';
import { Countdown } from '../../components/Countdown';
import { useToast } from '../../components/toast/useToast';
import styles from './CoopBanner.module.css';

/**
 * 楼层页顶部的协作求助横条（C6，4.3，S33）：别人在某个地点遇到了死锁双蛇、挂着求助时，每个求助一行：
 * 「{owner} 在{地点}遇到了死锁双蛇，{n} 秒内点这里一起抓」+「一起抓」。倒数到 0 这一行消失。
 * 点「一起抓」：帮忙（服务器给两个人各一张交付单），拿到的这张立刻应用、上传、确认（和交换同意的流程一样）；
 * 成功的提示由同步引擎的 onDelivered 负责；失败弹错误提示，并把这一条从横条里去掉。
 */
export function CoopBanner() {
  const open = useSession((s) => s.coopOpen);
  const toast = useToast();
  /** 正在帮忙的求助编号（按钮置灰，防止连点）。 */
  const [busy, setBusy] = useState<number | null>(null);

  const drop = useCallback((id: number) => {
    sessionStore.setState((state) => ({
      coopOpen: state.coopOpen.filter((item) => item.id !== id),
    }));
  }, []);

  const join = async (view: CoopView) => {
    setBusy(view.id);
    try {
      const joined = await apiClient.joinCoop(view.id);
      await syncEngine.applyDeliveries([joined.delivery]);
    } catch (error) {
      toast({
        type: 'error',
        title: '没能一起抓',
        text: error instanceof Error ? error.message : '出错了',
      });
    } finally {
      drop(view.id);
      setBusy(null);
    }
  };

  if (open.length === 0) {
    return null;
  }
  return (
    <section className={styles.strip} aria-label="协作求助">
      <ul className={styles.list}>
        {open.map((view) => (
          <CoopRow
            key={view.id}
            view={view}
            busy={busy === view.id}
            onJoin={() => void join(view)}
            onExpire={() => drop(view.id)}
          />
        ))}
      </ul>
    </section>
  );
}

interface CoopRowProps {
  view: CoopView;
  busy: boolean;
  onJoin: () => void;
  onExpire: () => void;
}

/**
 * 横条里的一行。倒数从挂载时的 expiresInMs 开始，之后不随轮询重置（同一个求助只倒数一次）。
 * TODO(规则待定): 刷新页面后这一行从轮询拿到的 expiresInMs 重新倒数，可能比真实剩余时间多几秒（轮询间隔为准）；文档没写精度要求。
 */
function CoopRow({ view, busy, onJoin, onExpire }: CoopRowProps) {
  const name = findCreature(view.creatureId).name;
  return (
    <li className={styles.row}>
      <p className={styles.text}>
        {view.owner.name} 在{placeName(view.location)}遇到了{name}，
        <span className={styles.secs}>
          <Countdown fromMs={view.expiresInMs} onDone={onExpire} />
        </span>{' '}
        秒内点这里一起抓
      </p>
      <Button variant="primary" className={styles.join} disabled={busy} onClick={onJoin}>
        一起抓
      </Button>
    </li>
  );
}
