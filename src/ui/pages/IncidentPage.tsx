import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { findIncidentBoss, incidentTitleOf } from '../../core/incident';
import type { PvpRecord } from '../../core/pvp';
import type { SaveV10 } from '../../core/save';
import { apiClient, syncEngine } from '../../net/services';
import type { IncidentResponse, IncidentView } from '../../shared/api';
import { useGame } from '../../state/game-store';
import { sessionStore, useSession } from '../../state/session-store';
import { Button } from '../components/Button';
import { Clip } from '../components/Clip';
import { CreatureArt } from '../components/CreatureArt';
import { PageHead } from '../components/PageHead';
import { ProgressBar } from '../components/ProgressBar';
import { ResultStamp } from '../components/ResultStamp';
import { useToast } from '../components/toast/useToast';
import { cx } from '../cx';
import { AttackDialog } from './incident/AttackDialog';
import { IncidentHints } from './incident/IncidentHints';
import {
  attackBlockedReason,
  attackLabel,
  bossLineText,
  hpText,
  mineText,
  nextText,
  numberText,
  statusText,
} from './incident/incident-view';
import styles from './IncidentPage.module.css';

/** 回放弹窗要用 Phaser，动态加载，不进首屏的 JS（同战报回放）。 */
const ReplayDialog = lazy(() =>
  import('./ReplayPage').then((module) => ({ default: module.ReplayDialog })),
);

type Loaded =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: IncidentResponse };

/** 刚打完的一场：回放、算进血条的体力、有没有打空。 */
interface Fought {
  record: PvpRecord;
  damage: number;
  finished: boolean;
  bossId: string;
}

/**
 * 线上事故（全楼一起打的 Boss）：整页，和道馆同级。
 * 上面一张事故卡：Boss 立绘、事故名、身份、还剩多久、全楼共用的血条、我的贡献、出战按钮（次数写在按钮上）。
 * 下面是贡献榜。点出战先弹确认（列出当前出战队伍），确认后把存档传上去（服务器用云端的出战队伍打），打完弹回放，播完盖「−打掉的体力」章。
 */
export function IncidentPage() {
  const save = useGame((s) => s.save);
  const me = useSession((s) => s.user);
  const toast = useToast();
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [fought, setFought] = useState<Fought | null>(null);
  /** 出战确认开着的那次事故。 */
  const [confirming, setConfirming] = useState<IncidentView | null>(null);

  const apply = useCallback((data: IncidentResponse) => {
    setLoaded({ status: 'ready', data });
    // 工作台区块跟着更新，不用等下一次轮询
    const incident = data.incident;
    sessionStore.setState({
      incident:
        incident !== null && incident.status === 'open'
          ? {
              id: incident.id,
              bossId: incident.bossId,
              maxHp: incident.maxHp,
              damage: incident.damage,
            }
          : null,
    });
  }, []);

  const reload = useCallback(() => {
    apiClient.incident().then(apply, (error: unknown) => {
      setLoaded({ status: 'error', message: messageOf(error) });
    });
  }, [apply]);

  useEffect(() => {
    reload();
  }, [reload]);

  const attack = async (incident: IncidentView) => {
    setConfirming(null);
    setBusy(true);
    try {
      await syncEngine.flush();
      const result = await apiClient.attackIncident();
      apply(result);
      setFought({ ...result.attack, bossId: incident.bossId });
    } catch (error) {
      toast({ type: 'error', title: '没能出战', text: messageOf(error) });
      reload();
    } finally {
      setBusy(false);
    }
  };

  // 打空了的话，奖励单由同步引擎取来应用，到账时弹提示（incident-notice），这里不再另弹
  const closeReplay = () => {
    setFought(null);
  };

  return (
    <section className={styles.page} aria-label="线上事故">
      <PageHead title="线上事故" />

      {loaded.status === 'loading' && <p className={styles.notice}>正在读取…</p>}
      {loaded.status === 'error' && (
        <div className={styles.failed}>
          <p className={styles.notice}>{loaded.message}</p>
          <Button onClick={reload}>重试</Button>
        </div>
      )}
      {loaded.status === 'ready' && (
        <IncidentBody
          data={loaded.data}
          save={save}
          meId={me?.id ?? -1}
          busy={busy}
          onAttack={setConfirming}
        />
      )}

      {confirming !== null && loaded.status === 'ready' && (
        <AttackDialog
          bossId={confirming.bossId}
          bossSkills={confirming.skills}
          save={save}
          attacksLeft={loaded.data.attacksLeft}
          onClose={() => setConfirming(null)}
          onConfirm={() => void attack(confirming)}
        />
      )}

      {fought !== null && (
        <Suspense fallback={null}>
          <ReplayDialog
            record={fought.record}
            title={`出战：${incidentTitleOf(fought.bossId)}`}
            attackerOwner={me?.name ?? ''}
            defenderOwner="事故"
            stamp={
              <ResultStamp
                result={fought.finished ? 'win' : 'draw'}
                label={fought.finished ? '解决了' : `−${numberText(fought.damage)}`}
                size="big"
              />
            }
            onClose={closeReplay}
          />
        </Suspense>
      )}
    </section>
  );
}

interface IncidentBodyProps {
  data: IncidentResponse;
  save: SaveV10;
  meId: number;
  busy: boolean;
  onAttack: (incident: IncidentView) => void;
}

function IncidentBody({ data, save, meId, busy, onAttack }: IncidentBodyProps) {
  const { incident, attacksLeft, nextInMs } = data;
  const next = nextText(nextInMs);

  if (incident === null) {
    return (
      <article className={styles.card}>
        <Clip className={styles.clip} />
        <p className={styles.quiet}>暂时没有线上事故</p>
        {next !== null && <p className={styles.next}>{next}</p>}
      </article>
    );
  }

  const boss = findIncidentBoss(incident.bossId);
  const blocked = attackBlockedReason(incident, attacksLeft, save.team.length);
  const open = incident.status === 'open';

  return (
    <>
      <article className={cx(styles.card, !open && styles.ended)}>
        <Clip className={styles.clip} />
        <div className={styles.head}>
          <div className={styles.art}>
            <CreatureArt id={boss.creatureId} size="large" state="normal" stage={boss.stage} />
          </div>
          <div className={styles.info}>
            <h2 className={styles.title}>{incidentTitleOf(incident.bossId)}</h2>
            <p className={styles.boss}>{bossLineText(incident.bossId)}</p>
            <p className={cx(styles.status, open && styles.live)}>{statusText(incident)}</p>
            {!open && next !== null && <p className={styles.next}>{next}</p>}
          </div>
          {incident.status === 'resolved' && (
            <ResultStamp result="win" label="已解决" size="mid" className={styles.stamp} />
          )}
        </div>

        <div className={styles.hp}>
          <ProgressBar
            className={styles.bar}
            value={Math.max(0, incident.maxHp - incident.damage)}
            max={incident.maxHp}
            label="事故血条"
          />
          <span className={styles.hpText}>{hpText(incident.maxHp, incident.damage)}</span>
        </div>

        {open && <IncidentHints bossId={incident.bossId} skills={incident.skills} save={save} />}

        <div className={styles.actions}>
          <span className={styles.mine}>{mineText(incident)}</span>
          {open && (
            <span title={blocked ?? undefined} className={styles.attackWrap}>
              <Button
                variant="primary"
                className={styles.attack}
                disabled={blocked !== null || busy}
                onClick={() => onAttack(incident)}
              >
                {busy ? '出战中…' : attackLabel(attacksLeft)}
              </Button>
            </span>
          )}
        </div>
      </article>

      <section className={styles.boardBox} aria-label="贡献榜">
        <h3 className={styles.sub}>贡献榜</h3>
        {incident.board.length === 0 ? (
          <p className={styles.notice}>还没人出战</p>
        ) : (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>名次</th>
                <th>同事</th>
                <th className={styles.numCol}>打掉</th>
                <th className={styles.numCol}>出战</th>
              </tr>
            </thead>
            <tbody>
              {incident.board.map((entry) => (
                <tr key={entry.userId} className={cx(entry.userId === meId && styles.meRow)}>
                  <td className={styles.rank}>{entry.rank}</td>
                  <td className={styles.name}>{entry.name}</td>
                  <td className={styles.numCol}>{numberText(entry.damage)}</td>
                  <td className={styles.numCol}>{entry.attacks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '出错了';
}
