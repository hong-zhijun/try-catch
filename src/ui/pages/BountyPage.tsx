import { useEffect, useState } from 'react';
import { areaOf, isAreaUnlocked } from '../../core/areas';
import {
  activeBountyOrders,
  bisectBlockedReason,
  bisectIdleLocations,
  bisectNextCost,
  bisectRemaining,
  bountySlotOf,
  canClaimCatchOrder,
  claimBountyOrder,
  ensureBountyBoard,
  isFreeBisectAvailable,
  orderProgress,
  runBisect,
  submitBountySample,
  submitCandidates,
  type SubmitCandidate,
} from '../../core/bounty';
import type { BountyOrder, Individual, SaveV10 } from '../../core/save';
import { findCreature } from '../../core/spawn';
import { bundleText, gameDay } from '../../core/supply';
import { areas, type AreaId } from '../../data/areas';
import { bountyConfig } from '../../data/bounty-config';
import { locations } from '../../data/locations';
import { stageNames } from '../../data/stage-config';
import { indentLabels, scheduleLabels } from '../../data/traits';
import type { LocationId } from '../../data/types';
import { useGame } from '../../state/game-store';
import { useSession } from '../../state/session-store';
import { Button } from '../components/Button';
import { Clip } from '../components/Clip';
import { CreatureArt } from '../components/CreatureArt';
import { FamilyLabel } from '../components/FamilyLabel';
import { LockIcon } from '../components/LockIcon';
import { Modal } from '../components/Modal';
import { PageHead } from '../components/PageHead';
import { ProgressBar } from '../components/ProgressBar';
import { RarityStamp } from '../components/RarityStamp';
import { Seal } from '../components/Seal';
import { StageStamp } from '../components/StageStamp';
import { useToast } from '../components/toast/useToast';
import { cx } from '../cx';
import { navigate } from '../router';
import styles from './BountyPage.module.css';

interface BisectHit {
  location: LocationId;
  creatureId: string;
  isUnseen: boolean;
}

/**
 * 悬赏看板页（#/bounty）：
 * 上半区为每日 3 张悬赏通缉单（普通抓捕、进阶抓捕、样本征集），下半区为 git bisect 二分追踪雷达。
 */
export function BountyPage() {
  const save = useGame((s) => s.save);
  const now = useGame((s) => s.now);
  const mutateSave = useGame((s) => s.mutateSave);
  const locked = useSession((s) => s.locked);
  const toast = useToast();

  const [selectedArea, setSelectedArea] = useState<AreaId | null>(null);
  const [bisectHit, setBisectHit] = useState<BisectHit | null>(null);
  const [pickingOrderId, setPickingOrderId] = useState<string | null>(null);
  const [confirmUid, setConfirmUid] = useState<string | null>(null);

  const day = gameDay(now);
  useEffect(() => {
    mutateSave((s, t, rng) => ({
      save: ensureBountyBoard(s, t, rng),
      result: null,
    }));
  }, [mutateSave, day]);

  const orders = activeBountyOrders(save, now);
  const claimedCount = orders.filter((item) => item.claimed).length;
  const caughtCount = save.dex.caught.length;

  // 若先前选择的区域因读档回退等原因未解锁，回退为全楼自动搜寻
  const activeArea: AreaId | null =
    selectedArea !== null &&
    areas.some((area) => area.id === selectedArea && isAreaUnlocked(area, caughtCount))
      ? selectedArea
      : null;

  const bisectLeft = bisectRemaining(save, now);
  const freeBisect = isFreeBisectAvailable(save, now);
  const nextCost = bisectNextCost(save, now);
  const allIdleCount = bisectIdleLocations(save, null).length;
  const bisectBlock = bisectBlockedReason(save, activeArea, now);

  const pickingOrder =
    pickingOrderId === null
      ? null
      : (orders.find((item) => item.id === pickingOrderId && !item.claimed) ?? null);
  const pickingCandidates =
    pickingOrder === null ? [] : submitCandidates(save, pickingOrder, locked);
  const confirmingItem: Individual | null =
    pickingOrder === null || confirmUid === null
      ? null
      : (save.collection.find((ind) => ind.uid === confirmUid) ?? null);

  const handleClaim = (order: BountyOrder) => {
    const res = mutateSave((s, t) => {
      const out = claimBountyOrder(s, order.id, t);
      return { save: 'error' in out ? s : out.save, result: out };
    });
    if ('error' in res) {
      toast({ type: 'error', title: '无法领赏', text: res.error });
      return;
    }
    toast({
      type: 'success',
      title: `已领赏「${res.order.title}」`,
      text: rewardSummary(res.order),
    });
  };

  const handleConfirmSubmit = () => {
    if (pickingOrder === null || confirmingItem === null) {
      return;
    }
    const res = mutateSave((s, t) => {
      const out = submitBountySample(s, pickingOrder.id, confirmingItem.uid, t, locked);
      return { save: 'error' in out ? s : out.save, result: out };
    });
    if ('error' in res) {
      toast({ type: 'error', title: '移交失败', text: res.error });
      return;
    }
    setConfirmUid(null);
    setPickingOrderId(null);
    toast({
      type: 'success',
      title: `样本已移交 · ${res.order.title}`,
      text: rewardSummary(res.order),
    });
  };

  const handleRunBisect = () => {
    const res = mutateSave((s, t, rng) => {
      const out = runBisect(s, activeArea, t, rng);
      return { save: 'error' in out ? s : out.save, result: out };
    });
    if ('error' in res) {
      toast({ type: 'error', title: '无法启动追踪', text: res.error });
      return;
    }
    setBisectHit({
      location: res.location,
      creatureId: res.creatureId,
      isUnseen: res.isUnseen,
    });
  };

  const bisectBtnLabel =
    bisectLeft <= 0
      ? '今日定位次数已用完'
      : nextCost === 0
        ? '启动 git bisect（本次免费）'
        : `启动 git bisect（−${nextCost} 复用点）`;

  return (
    <section className={styles.page} aria-label="悬赏看板">
      <PageHead
        title="悬赏看板"
        extra={
          <span className={styles.points}>
            复用点 <span className="num">{save.supplies.points}</span>
          </span>
        }
      />

      <section className={styles.section} aria-label="今日悬赏通缉单">
        <div className={styles.sectionHead}>
          <h2 className={styles.sub}>今日悬赏通缉单</h2>
          <span className={styles.subMeta}>
            已结案 <span className="num">{claimedCount} / {orders.length || bountyConfig.dailySlots.length}</span>
          </span>
        </div>

        <ul className={styles.orderGrid}>
          {orders.map((order) => (
            <li key={order.id}>
              <BountyOrderCard
                order={order}
                save={save}
                now={now}
                locked={locked}
                onClaim={() => handleClaim(order)}
                onPickSample={() => {
                  setConfirmUid(null);
                  setPickingOrderId(order.id);
                }}
              />
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.section} aria-label="git bisect 追踪雷达">
        <div className={styles.sectionHead}>
          <h2 className={styles.sub}>
            <span className="num">git bisect</span> 追踪雷达
          </h2>
          <div className={styles.radarTags}>
            <span className={styles.quotaTag}>
              今日剩余 <span className="num">{bisectLeft} / {bountyConfig.dailyBisects}</span> 次
            </span>
            <span className={freeBisect && bisectLeft > 0 ? styles.freeTag : styles.costTag}>
              {bisectLeft === 0
                ? '今日已用完'
                : freeBisect
                  ? '本次免费'
                  : `每次 ${nextCost} 复用点`}
            </span>
          </div>
        </div>

        <div className={styles.radarPanel}>
          <Clip className={styles.radarClip} />

          <div className={styles.areaGroup} role="group" aria-label="搜寻范围">
            <button
              type="button"
              className={cx(
                styles.areaBtn,
                styles.areaAll,
                activeArea === null && styles.areaBtnActive,
              )}
              aria-pressed={activeArea === null}
              onClick={() => setSelectedArea(null)}
            >
              <span>全楼自动搜寻</span>
              <span className={cx('num', styles.areaIdle)}>空闲 {allIdleCount}</span>
            </button>

            {areas.map((area) => {
              const unlocked = isAreaUnlocked(area, caughtCount);
              const idleCount = unlocked ? bisectIdleLocations(save, area.id).length : 0;
              return (
                <button
                  key={area.id}
                  type="button"
                  className={cx(styles.areaBtn, activeArea === area.id && styles.areaBtnActive)}
                  aria-pressed={activeArea === area.id}
                  disabled={!unlocked}
                  title={
                    !unlocked
                      ? `图鉴捕获满 ${area.unlockAt} 种解锁（当前 ${caughtCount} 种）`
                      : `${area.name}：空闲房间 ${idleCount}`
                  }
                  onClick={() => setSelectedArea(area.id)}
                >
                  <span>
                    {!unlocked && <LockIcon className={styles.areaLock} />}{' '}
                    <span className="num">{area.code}</span> {area.label}
                  </span>
                  {unlocked && <span className={cx('num', styles.areaIdle)}>空闲 {idleCount}</span>}
                </button>
              );
            })}
          </div>

          <div className={styles.radarAction}>
            <Button
              variant="primary"
              disabled={bisectBlock !== null}
              title={bisectBlock ?? undefined}
              onClick={handleRunBisect}
            >
              {bisectBtnLabel}
            </Button>
          </div>

          {bisectHit !== null && <BisectResultCard hit={bisectHit} save={save} />}
        </div>
      </section>

      {pickingOrder !== null && (
        <SamplePickerModal
          order={pickingOrder}
          candidates={pickingCandidates}
          onSelect={(uid) => setConfirmUid(uid)}
          onClose={() => {
            setConfirmUid(null);
            setPickingOrderId(null);
          }}
        />
      )}

      {pickingOrder !== null && confirmingItem !== null && (
        <ConfirmSubmitModal
          order={pickingOrder}
          individual={confirmingItem}
          onConfirm={handleConfirmSubmit}
          onCancel={() => setConfirmUid(null)}
        />
      )}
    </section>
  );
}

function rewardSummary(order: BountyOrder): string {
  const blocks = bundleText(order.blocks);
  return blocks.length > 0 ? `+${order.points} 复用点 · ${blocks}` : `+${order.points} 复用点`;
}

interface BountyOrderCardProps {
  order: BountyOrder;
  save: SaveV10;
  now: number;
  locked: readonly string[];
  onClaim: () => void;
  onPickSample: () => void;
}

function BountyOrderCard({
  order,
  save,
  now,
  locked,
  onClaim,
  onPickSample,
}: BountyOrderCardProps) {
  const slot = bountySlotOf(order);
  const meta = bountyConfig.slotMeta[slot];
  const progress = orderProgress(save, order, now);
  const canClaim = canClaimCatchOrder(save, order, now);

  const candidates = order.kind === 'submit' ? submitCandidates(save, order, locked) : [];
  const eligibleCount = candidates.filter((item) => item.busyReason === null).length;
  const submitDisabledReason =
    save.collection.length <= 1
      ? '全收藏至少要留 1 只精灵'
      : candidates.length === 0
        ? '收藏里没有符合条件的精灵'
        : null;

  return (
    <article className={cx(styles.card, order.claimed && styles.cardClaimed)}>
      <Clip className={styles.clip} />
      <header className={styles.cardHead}>
        <h3 className={styles.cardTitle}>{order.title}</h3>
        <RarityStamp rarity={meta.rarity} text={meta.label} />
      </header>

      <OrderConditionRow order={order} />

      <div className={styles.progRow}>
        <ProgressBar
          value={progress}
          max={order.target}
          label={`${order.title}进度`}
          className={styles.progBar}
        />
        <span className={cx('num', styles.progNum)}>
          {progress} / {order.target}
        </span>
      </div>

      <p className={styles.reward}>{rewardSummary(order)}</p>

      <footer className={styles.cardFoot}>
        {order.claimed ? (
          <>
            <Seal text="已结案" size={50} className={styles.doneSeal} />
            <Button size="sm" disabled title="今日该悬赏已结案">
              已领赏
            </Button>
          </>
        ) : order.kind !== 'submit' ? (
          <Button
            size="sm"
            variant="primary"
            disabled={!canClaim}
            title={canClaim ? undefined : `还差 ${order.target - progress} 只达标`}
            onClick={onClaim}
          >
            领赏
          </Button>
        ) : (
          <Button
            size="sm"
            variant={eligibleCount > 0 ? 'primary' : 'default'}
            disabled={submitDisabledReason !== null}
            title={submitDisabledReason ?? undefined}
            onClick={onPickSample}
          >
            {eligibleCount > 0 ? `选样本移交（${eligibleCount}）` : '查看候选'}
          </Button>
        )}
      </footer>
    </article>
  );
}

function OrderConditionRow({ order }: { order: BountyOrder }) {
  if (order.kind === 'catch-any') {
    return (
      <div className={styles.condRow}>
        <span>
          今日捕获任意精灵 <span className="num">×{order.target}</span>
        </span>
      </div>
    );
  }
  if (order.kind === 'catch-family') {
    return (
      <div className={styles.condRow}>
        {order.family !== undefined && <FamilyLabel family={order.family} />}
        <span>
          今日捕获 <span className="num">×{order.target}</span>
        </span>
      </div>
    );
  }
  if (order.kind === 'catch-rarity') {
    return (
      <div className={styles.condRow}>
        {order.minRarity !== undefined && <RarityStamp rarity={order.minRarity} />}
        <span>
          及以上 · 今日捕获 <span className="num">×{order.target}</span>
        </span>
      </div>
    );
  }
  return (
    <div className={styles.condRow}>
      <span>
        移交样本 <span className="num">×1</span>
      </span>
      {order.family !== undefined && <FamilyLabel family={order.family} />}
      {order.minRarity !== undefined && <RarityStamp rarity={order.minRarity} />}
      {order.minLevel !== undefined && (
        <span className={cx('num', styles.reqChip)}>Lv.{order.minLevel}+</span>
      )}
      {order.indent !== undefined && (
        <span className={styles.reqChip}>{indentLabels[order.indent]}</span>
      )}
      {order.schedule !== undefined && (
        <span className={styles.reqChip}>{scheduleLabels[order.schedule]}</span>
      )}
      {order.editor !== undefined && <span className={styles.reqChip}>{order.editor}</span>}
      {order.minStage !== undefined && (
        <span className={styles.reqChip}>{stageNames[order.minStage]} 及以上</span>
      )}
    </div>
  );
}

function BisectResultCard({ hit, save }: { hit: BisectHit; save: SaveV10 }) {
  const liveEncounter = save.world.locations[hit.location].encounter;
  const shownId = liveEncounter?.disguise ?? hit.creatureId;
  const creature = findCreature(shownId);
  const loc = locations[hit.location];
  const area = areaOf(hit.location);

  return (
    <div className={cx(styles.hitCard, hit.isUnseen && styles.hitCardUnseen)}>
      <div className={styles.hitArt}>
        <CreatureArt
          id={creature.id}
          size={creature.size}
          state={hit.isUnseen ? 'silhouette' : 'normal'}
          scaleBySize={false}
        />
      </div>
      <div className={styles.hitBody}>
        <div className={styles.hitTop}>
          <span className={styles.hitRoom}>
            @{area.code} · {loc.name}
          </span>
          {hit.isUnseen ? (
            <span className={styles.unseenBadge}>新物种信号！</span>
          ) : (
            <RarityStamp rarity={creature.rarity} />
          )}
        </div>
        <p className={styles.hitSpecies}>
          {hit.isUnseen ? '未知物种剪影（图鉴未收录）' : creature.name}
        </p>
      </div>
      <div className={styles.hitJump}>
        <Button
          variant="primary"
          disabled={liveEncounter === null}
          title={liveEncounter === null ? '该房间的遭遇已结束' : undefined}
          onClick={() => navigate(`/encounter/${hit.location}`)}
        >
          立即前往捕捉 →
        </Button>
      </div>
    </div>
  );
}

interface SamplePickerModalProps {
  order: BountyOrder;
  candidates: readonly SubmitCandidate[];
  onSelect: (uid: string) => void;
  onClose: () => void;
}

function SamplePickerModal({ order, candidates, onSelect, onClose }: SamplePickerModalProps) {
  return (
    <Modal open size="wide" title={`选样本 · ${order.title}`} onClose={onClose}>
      {candidates.length === 0 ? (
        <p className={styles.candEmpty}>收藏里没有符合条件的精灵</p>
      ) : (
        <ul className={styles.candList}>
          {candidates.map(({ individual, busyReason }) => {
            const creature = findCreature(individual.creatureId);
            const busy = busyReason !== null;
            return (
              <li key={individual.uid} className={cx(styles.candRow, busy && styles.candRowBusy)}>
                <div className={styles.candThumb}>
                  <CreatureArt
                    id={creature.id}
                    size={creature.size}
                    state="normal"
                    shiny={individual.shiny}
                    stage={individual.stage}
                    scaleBySize={false}
                  />
                </div>
                <div className={styles.candInfo}>
                  <div className={styles.candNameRow}>
                    <span className={styles.candName}>{creature.name}</span>
                    {individual.shiny && <span className={styles.shinyBadge}>✦ 闪光</span>}
                    {busy ? (
                      <span className={styles.busyBadge}>{busyReason}</span>
                    ) : (
                      <span className={styles.freeBadge}>可移交</span>
                    )}
                  </div>
                  <div className={styles.candMeta}>
                    <span className="num">
                      #{creature.id} · Lv.{individual.level}
                    </span>
                    <StageStamp stage={individual.stage} />
                    <FamilyLabel family={creature.family} />
                    <span>
                      {indentLabels[individual.traits.indent]} ·{' '}
                      {scheduleLabels[individual.traits.schedule]} · {individual.traits.editor}
                    </span>
                  </div>
                </div>
                <div className={styles.candAction}>
                  <Button
                    size="sm"
                    variant={busy ? 'default' : 'primary'}
                    disabled={busy}
                    title={busyReason ?? undefined}
                    onClick={() => onSelect(individual.uid)}
                  >
                    {busy ? '不可移交' : '选这只'}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}

interface ConfirmSubmitModalProps {
  order: BountyOrder;
  individual: Individual;
  onConfirm: () => void;
  onCancel: () => void;
}

function ConfirmSubmitModal({ order, individual, onConfirm, onCancel }: ConfirmSubmitModalProps) {
  const creature = findCreature(individual.creatureId);
  return (
    <Modal
      open
      title="确认移交样本？"
      onClose={onCancel}
      footer={
        <>
          <Button onClick={onCancel}>取消</Button>
          <Button variant="primary" onClick={onConfirm}>
            确认移交
          </Button>
        </>
      }
    >
      <div className={styles.confirmBox}>
        <div className={styles.confirmArt}>
          <CreatureArt
            id={creature.id}
            size={creature.size}
            state="normal"
            shiny={individual.shiny}
            stage={individual.stage}
            scaleBySize={false}
          />
        </div>
        <div className={styles.candInfo}>
          <div className={styles.candNameRow}>
            <span className={styles.candName}>{creature.name}</span>
            {individual.shiny && <span className={styles.shinyBadge}>✦ 闪光</span>}
          </div>
          <div className={styles.candMeta}>
            <span className="num">Lv.{individual.level}</span>
            <StageStamp stage={individual.stage} />
            <span>
              {indentLabels[individual.traits.indent]} ·{' '}
              {scheduleLabels[individual.traits.schedule]} · {individual.traits.editor}
            </span>
          </div>
        </div>
      </div>

      {individual.shiny && (
        <p className={styles.shinyWarn}>✦ 闪光预警：你选中的是一只稀有的闪光精灵！</p>
      )}

      <p className={styles.dangerText}>这只精灵移交后将从收藏永久消失。</p>
      <p className={styles.confirmReward}>移交报酬：{rewardSummary(order)}</p>
    </Modal>
  );
}
