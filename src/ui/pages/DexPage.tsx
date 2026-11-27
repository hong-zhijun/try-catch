import { Fragment, useState } from 'react';
import { dexStatus, evolutionChains, hasShiny, ltsCollected } from '../../core/dex';
import { findCreature } from '../../core/spawn';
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

/** 图鉴页（样张 3）：收集进度、族群筛选、按进化链分组。 */
export function DexPage() {
  const save = useGame((s) => s.save);
  const [selected, setSelected] = useState<Record<FamilyId, boolean>>(allFamilies);
  const [grouped, setGrouped] = useState(false);

  const total = creatures.length;
  const caughtCount = save.dex.caught.length;
  const ltsCount = ltsCollected(save);
  const visible = creatures.filter((creature) => selected[creature.family]);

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
        .map((chain) => chain.filter((id) => selected[findCreature(id).family]))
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
        <Check checked={grouped} onChange={setGrouped}>
          按进化链分组
        </Check>
      </div>

      {grouped ? (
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
