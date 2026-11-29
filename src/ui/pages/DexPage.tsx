import { Fragment, useState } from 'react';
import { creatureAreaIds } from '../../core/areas';
import { dexStatus, evolutionChains, hasShiny, ltsCollected } from '../../core/dex';
import { findCreature } from '../../core/spawn';
import { areas, type AreaId } from '../../data/areas';
import { creatures } from '../../data/creatures';
import { families } from '../../data/families';
import type { FamilyId } from '../../data/types';
import { useGame } from '../../state/game-store';
import { Check } from '../components/Check';
import { FileCard } from '../components/FileCard';
import { navigate } from '../router';
import styles from './DexPage.module.css';

const FAMILY_IDS = Object.keys(families) as FamilyId[];

function allFamilies(): Record<FamilyId, boolean> {
  const selected = {} as Record<FamilyId, boolean>;
  for (const id of FAMILY_IDS) {
    selected[id] = true;
  }
  return selected;
}

/** 每只精灵所属的区域（按出没地点算，见 core/areas.ts 的 creatureAreaIds）。 */
const AREA_IDS_BY_CREATURE = new Map<string, AreaId[]>(
  creatures.map((creature) => [creature.id, creatureAreaIds(creature, creatures)]),
);

/** 图鉴页（样张 3）：收集进度、族群筛选、区域筛选、按进化链分组。 */
export function DexPage() {
  const save = useGame((s) => s.save);
  const [selected, setSelected] = useState<Record<FamilyId, boolean>>(allFamilies);
  /** 区域筛选是单选：'all' 或一个区域编号；和族群筛选叠加。 */
  const [areaId, setAreaId] = useState<AreaId | 'all'>('all');
  const [grouped, setGrouped] = useState(false);

  const total = creatures.length;
  const caughtCount = save.dex.caught.length;
  const ltsCount = ltsCollected(save);
  const inArea = (creatureId: string) =>
    areaId === 'all' || (AREA_IDS_BY_CREATURE.get(creatureId) ?? []).includes(areaId);
  const visible = creatures.filter(
    (creature) => selected[creature.family] && inArea(creature.id),
  );
  const anyFamily = FAMILY_IDS.some((id) => selected[id]);

  const cardOf = (creatureId: string) => {
    const creature = findCreature(creatureId);
    const status = dexStatus(save, creatureId);
    return (
      <FileCard
        key={creatureId}
        creature={creature}
        status={status}
        shiny={hasShiny(save, creatureId)}
        lts={save.dex.bestStage[creatureId] === 'lts'}
        onClick={status === 'unseen' ? undefined : () => navigate(`/dex/${creatureId}`)}
      />
    );
  };

  const chains = grouped
    ? evolutionChains()
        .map((chain) =>
          chain.filter((id) => selected[findCreature(id).family] && inArea(id)),
        )
        .filter((chain) => chain.length > 0)
    : [];

  return (
    <>
      <div className={styles.top}>
        <div className={styles.prog}>
          已收集 <span className="num">{caughtCount} / {total}</span>
          <span
            className={styles.bar}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={caughtCount}
            aria-label="收集进度"
          >
            <i style={{ width: `${total === 0 ? 0 : (caughtCount / total) * 100}%` }} />
          </span>
        </div>
        <div className={styles.prog}>
          LTS 收集 <span className="num">{ltsCount} / {total}</span>
        </div>
        <div className={styles.filters}>
          {FAMILY_IDS.map((id) => (
            <Check
              key={id}
              checked={selected[id]}
              onChange={() => setSelected((prev) => ({ ...prev, [id]: !prev[id] }))}
            >
              {families[id].name}
            </Check>
          ))}
        </div>
        <div className={styles.filters} role="group" aria-label="区域">
          <Check checked={areaId === 'all'} onChange={() => setAreaId('all')}>
            全部区域
          </Check>
          {areas.map((area) => (
            <Check
              key={area.id}
              checked={areaId === area.id}
              onChange={(checked) => setAreaId(checked ? area.id : 'all')}
            >
              {area.name}
            </Check>
          ))}
        </div>
        <Check checked={grouped} onChange={setGrouped}>
          按进化链分组
        </Check>
      </div>

      {visible.length === 0 ? (
        <p className={styles.empty}>{anyFamily ? '没有符合条件的精灵' : '没有勾选族群'}</p>
      ) : grouped ? (
        <div className={styles.chains}>
          {chains.map((chain) => (
            <div className={styles.chain} key={chain[0]}>
              {chain.map((id, index) => (
                <Fragment key={id}>
                  {index > 0 && (
                    <span className={styles.arrow} aria-hidden="true">
                      →
                    </span>
                  )}
                  <div className={styles.chainItem}>{cardOf(id)}</div>
                </Fragment>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div className={styles.files}>{visible.map((creature) => cardOf(creature.id))}</div>
      )}
    </>
  );
}
