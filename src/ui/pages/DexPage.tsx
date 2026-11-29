import { Fragment, useState } from 'react';
import { creatureAreaIds } from '../../core/areas';
import { dexStatus, evolutionChains, hasShiny, ltsCollected } from '../../core/dex';
import { findCreature } from '../../core/spawn';
import type { AreaId } from '../../data/areas';
import { creatures } from '../../data/creatures';
import { useGame } from '../../state/game-store';
import { Button } from '../components/Button';
import { FileCard } from '../components/FileCard';
import { PageHead } from '../components/PageHead';
import { navigate } from '../router';
import { DexFilterDialog, DexToolbar } from './dex/DexToolbar';
import { activeFilterCount, defaultFilters, FAMILY_IDS, type DexFilterState } from './dex/filters';
import styles from './DexPage.module.css';

/** 每只精灵所属的区域（按出没地点算，见 core/areas.ts 的 creatureAreaIds）。 */
const AREA_IDS_BY_CREATURE = new Map<string, AreaId[]>(
  creatures.map((creature) => [creature.id, creatureAreaIds(creature, creatures)]),
);

/**
 * 图鉴页（样张 3，U1 5）：页头，检索栏（电脑端一行，手机端在「筛选」弹窗里），下面是档案卡网格或进化链分组。
 * 筛选状态在这个组件里，打开精灵履历表再关掉时还在。
 */
export function DexPage() {
  const save = useGame((s) => s.save);
  const [filters, setFilters] = useState<DexFilterState>(defaultFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const total = creatures.length;
  const caughtCount = save.dex.caught.length;
  const ltsCount = ltsCollected(save);
  const { families: selected, areaId, grouped } = filters;
  const inArea = (creatureId: string) =>
    areaId === 'all' || (AREA_IDS_BY_CREATURE.get(creatureId) ?? []).includes(areaId);
  const visible = creatures.filter(
    (creature) => selected[creature.family] && inArea(creature.id),
  );
  const anyFamily = FAMILY_IDS.some((id) => selected[id]);
  const active = activeFilterCount(filters);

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
        .map((chain) => chain.filter((id) => selected[findCreature(id).family] && inArea(id)))
        .filter((chain) => chain.length > 0)
    : [];

  return (
    <>
      <PageHead
        title="图鉴"
        extra={
          <span className={styles.headExtra}>
            {/* 09 R29：花名册的入口 */}
            <a className={styles.rosterLink} href="#/roster">
              花名册 →
            </a>
            <Button
              size="sm"
              className={styles.filterBtn}
              aria-haspopup="dialog"
              onClick={() => setFiltersOpen(true)}
            >
              {active > 0 ? `筛选 · ${active}` : '筛选'}
            </Button>
          </span>
        }
      />

      <DexToolbar
        caught={caughtCount}
        lts={ltsCount}
        total={total}
        value={filters}
        onChange={setFilters}
      />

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

      {filtersOpen && (
        <DexFilterDialog
          value={filters}
          onChange={setFilters}
          onClose={() => setFiltersOpen(false)}
        />
      )}
    </>
  );
}
