import { Fragment, useEffect, useState } from 'react';
import { dexStatus, evolutionChains } from '../../core/dex';
import { formatEvolutionCondition, habitatText } from '../../core/describe';
import { versionOf } from '../../core/individual';
import { mergeCandidates, mergeCostOf } from '../../core/stage';
import { findCreature } from '../../core/spawn';
import { formatMonthDayTime } from '../../core/time';
import { creatures } from '../../data/creatures';
import { locations } from '../../data/locations';
import { sizeLabels } from '../../data/sizes';
import { indentLabels, scheduleLabels } from '../../data/traits';
import type { CreatureDef } from '../../data/types';
import { useGame } from '../../state/game-store';
import type { Individual } from '../../core/save';
import { Button } from '../components/Button';
import { CreatureArt } from '../components/CreatureArt';
import { Clip } from '../components/Clip';
import { FamilyLabel } from '../components/FamilyLabel';
import { Modal } from '../components/Modal';
import { RarityStamp } from '../components/RarityStamp';
import { StageStamp } from '../components/StageStamp';
import { cx } from '../cx';
import { navigate } from '../router';
import { MergeDialog } from './detail/MergeDialog';
import styles from './DetailPage.module.css';

export interface DetailPageProps {
  id: string;
}

/**
 * 精灵履历表弹窗（样张 4）：盖在图鉴上面。已捕获显示完整档案，遇到未抓显示剪影和「照片待补」。
 * 「×」关闭回到图鉴（#/dex）。
 */
export function DetailPage({ id }: DetailPageProps) {
  const save = useGame((s) => s.save);
  /** 正在合并分支的个体 uid；null 表示没有打开合并弹窗。 */
  const [mergingUid, setMergingUid] = useState<string | null>(null);
  const creature = creatures.find((item) => item.id === id);
  const status = creature === undefined ? 'unseen' : dexStatus(save, creature.id);

  // 未建档的精灵不该从图鉴进来；直接访问 URL 时回到图鉴。
  // TODO(规则待定): 文档没写未建档精灵的详情页怎么显示，这里先回图鉴。
  useEffect(() => {
    if (creature === undefined || status === 'unseen') {
      navigate('/dex');
    }
  }, [creature, status]);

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
  const merging = owned.find((individual) => individual.uid === mergingUid);

  return (
    <Modal open size="wide" title="精灵履历表" onClose={() => navigate('/dex')}>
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
                  {caught && (
                    <span className="muted">体型 · {sizeLabels[creature.size]}</span>
                  )}
                </span>
              </td>
            </tr>
            <tr>
              <th>出没</th>
              <td>
                <Habitat creature={creature} habitats={habitats} />
              </td>
            </tr>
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
                            <span className={styles.arr}>
                              {formatEvolutionCondition(node)} →
                            </span>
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
          <div className={styles.cap}>在 职 记 录 · {owned.length} 只</div>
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
                  <th />
                </tr>
              </thead>
              <tbody>
                {owned.map((individual) => {
                  // 合并分支（B5）：LTS 没有下一阶，不显示；候选不够时按钮不可用，写出还差几只
                  const cost = mergeCostOf(individual);
                  const missing =
                    cost === null ? 0 : Math.max(0, cost - mergeCandidates(save, individual.uid).length);
                  // C3：在防守队里的，合并按钮不可用（原因写「在防守队里」）
                  // TODO(规则待定): 文档只写了防守队里的不可合并，出战队伍里的照旧可以合并，两者不一致，待定。
                  const inDefense = save.defense.includes(individual.uid);
                  return (
                    <tr key={individual.uid}>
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
                        </span>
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
                      </td>
                      <td className={styles.merge}>
                        {cost !== null && (
                          <Button
                            size="sm"
                            disabled={missing > 0 || inDefense}
                            title={
                              inDefense
                                ? '在防守队里'
                                : missing > 0
                                  ? `还需要 ${missing} 只同种个体`
                                  : undefined
                            }
                            onClick={() => setMergingUid(individual.uid)}
                          >
                            合并分支
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {merging !== undefined && (
          <MergeDialog
            key={merging.uid}
            individual={merging}
            onClose={() => setMergingUid(null)}
          />
        )}
      </div>
    </Modal>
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

/** 在职记录的「捕获于」：开局赠送写「入职礼物」。 */
function caughtText(individual: Individual): string {
  if (individual.location === 'starter') {
    return '入职礼物';
  }
  return `${formatMonthDayTime(individual.caughtAt)} · ${locations[individual.location].name}`;
}
