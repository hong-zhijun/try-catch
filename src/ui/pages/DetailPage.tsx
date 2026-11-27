import { Fragment, useEffect } from 'react';
import { dexStatus, evolutionChains } from '../../core/dex';
import { formatEvolutionCondition, habitatText } from '../../core/describe';
import { versionOf } from '../../core/individual';
import { findCreature } from '../../core/spawn';
import { formatMonthDayTime } from '../../core/time';
import { creatures } from '../../data/creatures';
import { locations } from '../../data/locations';
import { sizeLabels } from '../../data/sizes';
import { indentLabels, scheduleLabels } from '../../data/traits';
import type { CreatureDef } from '../../data/types';
import { useGame } from '../../state/game-store';
import type { Individual } from '../../core/save';
import { CreatureArt } from '../components/CreatureArt';
import { Clip } from '../components/Clip';
import { FamilyLabel } from '../components/FamilyLabel';
import { Modal } from '../components/Modal';
import { RarityStamp } from '../components/RarityStamp';
import { cx } from '../cx';
import { navigate } from '../router';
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
                  <th>版本</th>
                  <th>缩进</th>
                  <th>作息</th>
                  <th>编辑器</th>
                  <th />
                  <th>捕获于</th>
                </tr>
              </thead>
              <tbody>
                {owned.map((individual) => (
                  <tr key={individual.uid}>
                    <td className="num">{versionOf(individual.level)}</td>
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
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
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
