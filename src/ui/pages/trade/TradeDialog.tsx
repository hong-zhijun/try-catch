import { useEffect, useState } from 'react';
import { versionOf } from '../../../core/individual';
import { findCreature } from '../../../core/spawn';
import { apiClient, syncEngine } from '../../../net/services';
import type { PublicIndividual } from '../../../shared/api';
import { sessionStore, useSession } from '../../../state/session-store';
import { useGame } from '../../../state/game-store';
import type { StageId } from '../../../data/types';
import { Button } from '../../components/Button';
import { CreatureArt } from '../../components/CreatureArt';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/toast/useToast';
import { cx } from '../../cx';
import { offerCandidates } from './trade-offers';
import styles from './TradeDialog.module.css';

export interface TradeDialogProps {
  /** 对方：编号和用户名。 */
  player: { id: number; name: string };
  onClose: () => void;
}

/** 选格子用的一只精灵（对方的和自己的都先整理成这个样子）。 */
interface PickItem {
  uid: string;
  creatureId: string;
  level: number;
  stage: StageId;
  shiny: boolean;
}

type TheirState =
  | { status: 'loading' }
  | { status: 'ready'; list: PublicIndividual[] }
  | { status: 'error'; message: string };

/**
 * 交换弹窗（C4，4.2）：第一步选对方的一只（要的），第二步选自己给出的一只（交换中的不能选），
 * 下面一行确认文字，「发出请求」。发出前先 flush()（刚抓的要先传上去）。
 * 电脑端两步左右排，手机端上下排，网格手机端每行 3 个。
 */
export function TradeDialog({ player, onClose }: TradeDialogProps) {
  const save = useGame((s) => s.save);
  const locked = useSession((s) => s.locked);
  const toast = useToast();
  const [theirs, setTheirs] = useState<TheirState>({ status: 'loading' });
  const [wantUid, setWantUid] = useState<string | null>(null);
  const [giveUid, setGiveUid] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiClient.collection(player.id).then(
      (list) => {
        if (!cancelled) setTheirs({ status: 'ready', list });
      },
      (error: unknown) => {
        if (!cancelled) setTheirs({ status: 'error', message: messageOf(error) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [player.id]);

  const offers = offerCandidates(save);
  const want = theirs.status === 'ready' ? theirs.list.find((item) => item.uid === wantUid) : undefined;
  const give = save.collection.find((item) => item.uid === giveUid);
  const canSend = want !== undefined && give !== undefined && !locked.includes(give.uid);

  const send = async () => {
    if (want === undefined || give === undefined || !canSend) return;
    setSending(true);
    try {
      // 刚抓的要先传上去，服务器才认得出这只精灵
      await syncEngine.flush();
      await apiClient.createTrade({ toId: player.id, giveUid: give.uid, wantUid: want.uid });
      // 立刻锁定，不等下一次轮询（S23）
      sessionStore.setState((state) => ({ locked: [...state.locked, give.uid] }));
      toast({ type: 'success', title: `请求已发出，等 ${player.name} 回应（24 小时内有效）` });
      onClose();
    } catch (error) {
      toast({ type: 'error', title: '请求没有发出', text: messageOf(error) });
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      open
      size="wide"
      title={`和 ${player.name} 交换`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button variant="primary" disabled={!canSend || sending} onClick={() => void send()}>
            发出请求
          </Button>
        </>
      }
    >
      <div className={styles.steps}>
        <section className={styles.step} aria-label="他的精灵">
          <h4 className={styles.cap}>① 你想要他的哪一只</h4>
          {theirs.status === 'loading' && <p className={styles.notice}>正在读取…</p>}
          {theirs.status === 'error' && <p className={styles.notice}>{theirs.message}</p>}
          {theirs.status === 'ready' && theirs.list.length === 0 && (
            <p className={styles.notice}>他还没有精灵</p>
          )}
          {theirs.status === 'ready' && theirs.list.length > 0 && (
            <ul className={styles.grid}>
              {theirs.list.map((item) => (
                <li key={item.uid}>
                  <PickButton
                    item={item}
                    pressed={item.uid === wantUid}
                    onPress={() => setWantUid(item.uid)}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={styles.step} aria-label="我的精灵">
          <h4 className={styles.cap}>② 你给出哪一只</h4>
          {offers.length === 0 ? (
            <p className={styles.notice}>
              {save.collection.length === 0 ? '你还没有精灵' : '没有可以给出的精灵'}
            </p>
          ) : (
            <ul className={styles.grid}>
              {offers.map((item) => {
                const isLocked = locked.includes(item.uid);
                return (
                  <li key={item.uid}>
                    <PickButton
                      item={item}
                      pressed={item.uid === giveUid}
                      disabled={isLocked}
                      note={isLocked ? '交换中' : undefined}
                      onPress={() => setGiveUid(item.uid)}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* 选一只填一只，没选的位置写「？」：看得出还差哪一步，不用另写说明 */}
      <p className={styles.confirm}>
        用你的 <PickLabel item={give} /> 换 {player.name} 的 <PickLabel item={want} />
      </p>
    </Modal>
  );
}

/** 确认行里的一只：「v0.5 警告虫」；还没选写「？」。 */
function PickLabel({ item }: { item: PickItem | undefined }) {
  if (item === undefined) {
    return <span className={styles.blank}>？</span>;
  }
  return (
    <b>
      {versionOf(item.level, item.stage)} {findCreature(item.creatureId).name}
    </b>
  );
}

/** 一个可以点的格子：小立绘、名字和版本号、闪光标记；被选中时加边框。 */
function PickButton({
  item,
  pressed,
  disabled = false,
  note,
  onPress,
}: {
  item: PickItem;
  pressed: boolean;
  disabled?: boolean;
  note?: string;
  onPress: () => void;
}) {
  const creature = findCreature(item.creatureId);
  return (
    <button
      type="button"
      className={cx(styles.pick, pressed && styles.on)}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onPress}
    >
      <span className={styles.art}>
        <CreatureArt
          id={creature.id}
          size={creature.size}
          state="normal"
          shiny={item.shiny}
          stage={item.stage}
          scaleBySize={false}
        />
      </span>
      <span className={cx('num', styles.ver)}>
        {creature.name} {versionOf(item.level, item.stage)}
        {item.shiny ? ' ✦' : ''}
      </span>
      {note !== undefined && <span className={styles.note}>{note}</span>}
    </button>
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '出错了';
}
