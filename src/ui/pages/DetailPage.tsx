import { Fragment, useEffect, useState } from 'react';
import { dexStatus, evolutionChains } from '../../core/dex';
import { formatEvolutionCondition, habitatText } from '../../core/describe';
import { titlesOf } from '../../core/dispatch';
import { versionOf } from '../../core/individual';
import { mergeCandidates, mergeCostOf } from '../../core/stage';
import { isUnidentified } from '../../core/specials';
import { archiveBlockedReason } from '../../core/supply';
import { findCreature } from '../../core/spawn';
import { findSkill } from '../../core/stats';
import { formatMonthDay, formatMonthDayTime, localParts } from '../../core/time';
import { creatures } from '../../data/creatures';
import { locations } from '../../data/locations';
import { dexHintOf } from '../../data/special-config';
import { sizeLabels } from '../../data/sizes';
import { indentLabels, scheduleLabels } from '../../data/traits';
import type { CreatureDef, Evolution } from '../../data/types';
import { useGame } from '../../state/game-store';
import { useSession, type FirstCatchInfo } from '../../state/session-store';
import type { Individual } from '../../core/save';
import { Button } from '../components/Button';
import { CreatureArt } from '../components/CreatureArt';
import { Clip } from '../components/Clip';
import { FamilyLabel } from '../components/FamilyLabel';
import { Modal } from '../components/Modal';
import { RarityStamp } from '../components/RarityStamp';
import { ReviewStamp } from '../components/ReviewStamp';
import { SkillIcon } from '../components/SkillIcon';
import { StageStamp } from '../components/StageStamp';
import { TitleChip } from '../components/TitleChip';
import { cx } from '../cx';
import { navigate } from '../router';
import { ArchiveDialog } from './detail/ArchiveDialog';
import { AutoMerge } from './detail/AutoMerge';
import { MergeDialog } from './detail/MergeDialog';
import { jobOfUid, workingLabel, workLine } from './dispatch/dispatch-view';
import styles from './DetailPage.module.css';

/** 在职记录默认显示几行；更多的收在「展开全部」里，同种抓得多时弹窗不会越拉越长。 */
const OWNED_SHOWN = 5;

export interface DetailPageProps {
  id: string;
  /** 关掉回到哪里：默认图鉴；从花名册打开时回花名册（09 R35）。 */
  backTo?: string;
  /** 显示合并分支、归档按钮：只有从花名册打开时才有，图鉴打开的只看资料（09 R48）。 */
  manage?: boolean;
}

/**
 * 精灵履历表弹窗（样张 4）：盖在图鉴上面。已捕获显示完整档案，遇到未抓显示剪影和「照片待补」。
 * 「×」关闭回到图鉴（#/dex）。
 */
export function DetailPage({ id, backTo = '/dex', manage = false }: DetailPageProps) {
  const save = useGame((s) => s.save);
  /** 游戏时钟：打工中的倒计时用。 */
  const now = useGame((s) => s.now);
  /** 交换中（锁定）的个体 uid（C4，S23）：履历表标「交换中」，合并时不能当目标也不能当材料。 */
  const locked = useSession((s) => s.locked);
  /** 每种精灵的首抓（C5，S31）：轮询时更新。 */
  const firstCatches = useSession((s) => s.firstCatches);
  /** 正在合并分支的个体 uid；null 表示没有打开合并弹窗。 */
  const [mergingUid, setMergingUid] = useState<string | null>(null);
  /** 正在确认归档的个体 uid（09 R23）；null 表示没有打开确认框。 */
  const [archivingUid, setArchivingUid] = useState<string | null>(null);
  /** 在职记录是否展开全部。 */
  const [showAllOwned, setShowAllOwned] = useState(false);
  const creature = creatures.find((item) => item.id === id);
  const status = creature === undefined ? 'unseen' : dexStatus(save, creature.id);

  // 未建档的精灵不该从图鉴进来；直接访问 URL 时回到图鉴。
  // TODO(规则待定): 文档没写未建档精灵的详情页怎么显示，这里先回图鉴。
  useEffect(() => {
    if (creature === undefined || status === 'unseen') {
      navigate(backTo);
    }
  }, [creature, status, backTo]);

  if (creature === undefined || status === 'unseen') {
    return null;
  }

  const caught = status === 'caught';
  const owned = save.collection
    .filter((individual) => individual.creatureId === creature.id)
    .sort((a, b) => b.caughtAt - a.caughtAt);
  const hasShinyIndividual = owned.some((individual) => individual.shiny);
  const chain = evolutionChains().find((item) => item.includes(creature.id)) ?? [creature.id];
  const habitats = habitatText(creature);
  /** 特殊捕捉的做法（12 文档 3.2）：没有文案的（普通精灵、Hello World 蛋）为 null，这一行不显示。 */
  const dexHint = dexHintOf(creature.special);
  const merging = owned.find((individual) => individual.uid === mergingUid);
  const archiving = owned.find((individual) => individual.uid === archivingUid);
  const ownedShown = showAllOwned ? owned : owned.slice(0, OWNED_SHOWN);

  return (
    <Modal open size="wide" title="精灵履历表" onClose={() => navigate(backTo)}>
      <div>
        <table className={styles.rtable}>
          <tbody>
            <tr>
              <th>名称</th>
              <td className={styles.name}>{creature.name}</td>
              <td rowSpan={4} className={styles.photo}>
                <Clip className={styles.clip} />
                <div className={styles.photoArt}>
                  <CreatureArt
                    id={creature.id}
                    size="large"
                    state={caught ? 'normal' : 'silhouette'}
                  />
                </div>
                {caught && hasShinyIndividual && (
                  <span className={styles.shinyNote}>
                    <span className={styles.shinyMark}>✦</span> 有闪光个体
                  </span>
                )}
              </td>
            </tr>
            <tr>
              <th>编号</th>
              <td className="num">#{creature.id}</td>
            </tr>
            <tr>
              <th>族群</th>
              <td>
                <span className={styles.tags}>
                  <FamilyLabel family={creature.family} />
                  <RarityStamp rarity={creature.rarity} />
                  {caught && <span className="muted">体型 · {sizeLabels[creature.size]}</span>}
                </span>
              </td>
            </tr>
            <tr>
              <th>出没</th>
              <td>
                <Habitat creature={creature} habitats={habitats} />
              </td>
            </tr>
            {/* 首抓（C5，S31）：空指针自己还没抓到之前这一行不显示（保持 null 的神秘感） */}
            {!isUnidentified(creature, save.dex.caught) && (
              <tr>
                <th>首抓</th>
                <td colSpan={2}>
                  <FirstCatchText info={firstCatches[creature.id]} />
                </td>
              </tr>
            )}
            {dexHint !== null && (
              <tr>
                <th>捕捉</th>
                <td colSpan={2}>{dexHint}</td>
              </tr>
            )}
            <tr>
              <th>外形</th>
              <td colSpan={2} className={styles.desc}>
                {caught ? creature.description : <span className="hand">照片待补</span>}
              </td>
            </tr>
            <tr>
              <th>进化</th>
              <td colSpan={2}>
                {caught ? (
                  <div className={styles.evo}>
                    {chain.map((nodeId, index) => {
                      const node = findCreature(nodeId);
                      const nodeStatus = dexStatus(save, nodeId);
                      return (
                        <Fragment key={nodeId}>
                          {index > 0 && (
                            <span className={styles.arr}>{formatEvolutionCondition(node)} →</span>
                          )}
                          <div className={styles.mini}>
                            {nodeStatus === 'unseen' ? (
                              <span className={styles.miniUnknown}>？</span>
                            ) : (
                              <CreatureArt
                                id={nodeId}
                                size="large"
                                state={nodeStatus === 'seen' ? 'silhouette' : 'normal'}
                              />
                            )}
                          </div>
                        </Fragment>
                      );
                    })}
                  </div>
                ) : (
                  <span className="hand">待建档</span>
                )}
              </td>
            </tr>
          </tbody>
        </table>

        <div className={styles.owned}>
          <div className={styles.capRow}>
            <div className={styles.cap}>在 职 记 录 · {owned.length} 只</div>
            {manage && owned.length > 0 && <AutoMerge creatureId={creature.id} />}
          </div>
          {owned.length === 0 ? (
            <p className={styles.empty}>暂无在职记录</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th />
                  <th>版本</th>
                  <th>缩进</th>
                  <th>作息</th>
                  <th>编辑器</th>
                  <th />
                  <th>捕获于</th>
                  {manage && <th />}
                </tr>
              </thead>
              <tbody>
                {ownedShown.map((individual) => {
                  // 合并分支（B5）：LTS 没有下一阶，不显示；候选不够时按钮不可用，按钮上写出「已有 / 需要」
                  const cost = mergeCostOf(individual);
                  const have =
                    cost === null
                      ? 0
                      : Math.min(cost, mergeCandidates(save, individual.uid, locked).length);
                  const missing = cost === null ? 0 : cost - have;
                  // C3：在防守队里的，合并按钮不可用（原因写「在防守队里」）
                  // TODO(规则待定): 文档只写了防守队里的不可合并，出战队伍里的照旧可以合并，两者不一致，待定。
                  const inDefense = save.defense.includes(individual.uid);
                  // C4：交换中的不能当目标（原因写「交换中」）
                  const isLocked = locked.includes(individual.uid);
                  // 09 R7 ①②：只剩一只、在队伍或防守队、交换中的不能归档，按钮上写原因
                  const archiveReason = archiveBlockedReason(save, [individual.uid], locked);
                  // 打工中（11 文档 W15、W37）：标「打工中 · 还有 X」，不能合并、不能归档
                  const job = jobOfUid(save, individual.uid);
                  // 称号（W29、W31）和打工次数（W28）写在版本下面
                  const titles = titlesOf(individual);
                  const workCounts = workLine(individual.work);
                  const reviewState = reviewStateOf(
                    individual,
                    reviewEvolutionOf(creature.id),
                    isReviewResult(creature.id),
                  );
                  return (
                    <Fragment key={individual.uid}>
                      <tr className={styles.mainRow}>
                        <td className={styles.thumbCell}>
                          {/* 每只个体的小立绘：按阶段换图，alpha 有锥桶、颜色发灰（B5） */}
                          <div className={styles.rowThumb}>
                            <CreatureArt
                              id={creature.id}
                              size={creature.size}
                              state="normal"
                              shiny={individual.shiny}
                              stage={individual.stage}
                              scaleBySize={false}
                            />
                          </div>
                        </td>
                        <td className="num">
                          <span className={styles.ver}>
                            {versionOf(individual.level, individual.stage)}
                            <StageStamp stage={individual.stage} />
                            {reviewState !== null && <ReviewStamp state={reviewState} />}
                            {isLocked && <span className={styles.locked}>交换中</span>}
                            {inDefense && <span className={styles.locked}>防守中</span>}
                            {job !== undefined && (
                              <span className={cx(styles.locked, styles.working)}>
                                {workingLabel(job, now)}
                              </span>
                            )}
                          </span>
                          {titles.length > 0 && (
                            <span className={styles.titles}>
                              {titles.map((title) => (
                                <TitleChip key={title.id} name={title.name} />
                              ))}
                            </span>
                          )}
                          {workCounts !== null && <span className={styles.work}>{workCounts}</span>}
                        </td>
                        <td className={cx('hand', styles.trait)}>
                          {indentLabels[individual.traits.indent]}
                        </td>
                        <td className={cx('hand', styles.trait)}>
                          {scheduleLabels[individual.traits.schedule]}
                        </td>
                        <td className="num">{individual.traits.editor}</td>
                        <td>{individual.shiny ? '✦' : ''}</td>
                        <td className={cx('num', 'muted', styles.when)}>
                          {caughtText(individual)}
                          {individual.received !== undefined && (
                            <span className={cx('hand', styles.received)}>
                              从 {individual.received.from} 换来 ·{' '}
                              {formatMonthDay(individual.received.at)}
                            </span>
                          )}
                        </td>
                        {manage && (
                          <td className={styles.merge}>
                            {cost !== null && (
                              <Button
                                size="sm"
                                disabled={missing > 0 || inDefense || isLocked || job !== undefined}
                                title={
                                  inDefense
                                    ? '在防守队里'
                                    : isLocked
                                      ? '交换中'
                                      : job !== undefined
                                        ? '打工中'
                                        : missing > 0
                                        ? `还需要 ${missing} 只同种个体`
                                        : undefined
                                }
                                onClick={() => setMergingUid(individual.uid)}
                              >
                                合并分支
                                {missing > 0 && (
                                  <span className="num">
                                    {' '}
                                    {have}/{cost}
                                  </span>
                                )}
                              </Button>
                            )}
                            <Button
                              size="sm"
                              disabled={archiveReason !== null}
                              title={archiveReason ?? '换成复用点'}
                              onClick={() => setArchivingUid(individual.uid)}
                            >
                              归档
                            </Button>
                          </td>
                        )}
                      </tr>
                      {/* 学会的全部技能：带着的 4 个笔色框出来，其余铅笔灰 */}
                      <tr className={styles.skillRow}>
                        <td className={styles.skillPad} />
                        <td colSpan={manage ? 7 : 6}>
                          <ul className={styles.skills} aria-label="学会的技能">
                            {individual.learned.map((id) => {
                              const skill = findSkill(id);
                              const equipped = individual.loadout.includes(id);
                              return (
                                <li
                                  key={id}
                                  className={cx(styles.skill, equipped && styles.equipped)}
                                  title={equipped ? '出战技能' : undefined}
                                >
                                  <SkillIcon skill={skill} />
                                  {skill.name}
                                </li>
                              );
                            })}
                          </ul>
                        </td>
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
          {owned.length > OWNED_SHOWN && (
            <button
              type="button"
              className={styles.toggle}
              aria-expanded={showAllOwned}
              onClick={() => setShowAllOwned((on) => !on)}
            >
              {showAllOwned ? '收起' : `展开全部 ${owned.length} 只`}
            </button>
          )}
        </div>

        {archiving !== undefined && (
          <ArchiveDialog
            key={archiving.uid}
            individual={archiving}
            onClose={() => setArchivingUid(null)}
          />
        )}
        {merging !== undefined && (
          <MergeDialog key={merging.uid} individual={merging} onClose={() => setMergingUid(null)} />
        )}
      </div>
    </Modal>
  );
}

/** 首抓（C5，S31）：「{用户名} · {YYYY-MM-DD}」（本地日期）；没有记录写「还没人抓到」。 */
function FirstCatchText({ info }: { info: FirstCatchInfo | undefined }) {
  if (info === undefined) {
    return <span className="hand">还没人抓到</span>;
  }
  return (
    <>
      {info.userName} · <span className="num">{localParts(info.at).date}</span>
    </>
  );
}

/** 出没：地点 · 时段；多个地点用「；」连接。不在野外刷新时写「不在野外出没」。 */
function Habitat({
  creature,
  habitats,
}: {
  creature: CreatureDef;
  habitats: ReturnType<typeof habitatText>;
}) {
  if (habitats === null) {
    return <>不在野外出没</>;
  }
  return (
    <>
      {habitats.map((habitat, index) => (
        <span key={`${creature.id}-${habitat.location}-${index}`}>
          {index > 0 && '；'}
          {habitat.location} · <span className="num">{habitat.windows}</span>
        </span>
      ))}
    </>
  );
}

/**
 * 这种精灵的 Code Review 进化（C4，S27）：它是某个 review: true 进化的 from 时返回那条进化，否则 null。
 * 一只精灵最多一条（锈甲蟹、缩进蛇）。
 */
function reviewEvolutionOf(creatureId: string): Evolution | null {
  const found = creatures.find(
    (creature) => creature.evolution?.review === true && creature.evolution.from === creatureId,
  );
  return found?.evolution ?? null;
}

/**
 * 这种精灵是不是某个 review 进化的产物（它是 to）：借用检查蟹这样的。C4 的本地验证要求这种精灵换到手的个体盖「已 Review」。
 * TODO(规则待定): 任务说明 4.5 只写了 from 的精灵才显示章，验证步骤又要求 to 的精灵（借用检查蟹）盖「已 Review」，这里两者都照做。
 */
function isReviewResult(creatureId: string): boolean {
  return creatures.some(
    (creature) => creature.evolution?.review === true && creature.id === creatureId,
  );
}

/**
 * 在职记录的 Code Review 章（C4，4.5）：已经交换过盖「已 Review」（只对 Code Review 链上的精灵，即 from 或 to）；
 * 否则等级够了盖「待 Review」（只对 from）；其他不盖章。
 */
function reviewStateOf(
  individual: Individual,
  evolution: Evolution | null,
  isResult: boolean,
): 'reviewed' | 'pending' | null {
  if (individual.reviewed && (evolution !== null || isResult)) {
    return 'reviewed';
  }
  if (evolution === null) {
    return null;
  }
  return evolution.level !== undefined && individual.level >= evolution.level ? 'pending' : null;
}

/** 在职记录的「捕获于」：开局赠送写「入职礼物」。 */
function caughtText(individual: Individual): string {
  if (individual.location === 'starter') {
    return '入职礼物';
  }
  // 派遣带回的不是捕获地点（11 文档 W42）
  if (individual.location === 'dispatch') {
    return '派遣带回';
  }
  return `${formatMonthDayTime(individual.caughtAt)} · ${locations[individual.location].name}`;
}
