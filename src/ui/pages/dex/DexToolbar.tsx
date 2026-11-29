import { areas } from '../../../data/areas';
import type { FamilyId } from '../../../data/types';
import { Button } from '../../components/Button';
import { Check } from '../../components/Check';
import { FamilyLabel } from '../../components/FamilyLabel';
import { Modal } from '../../components/Modal';
import { ProgressBar } from '../../components/ProgressBar';
import { cx } from '../../cx';
import { defaultFilters, FAMILY_IDS, type DexFilterState } from './filters';
import styles from './DexToolbar.module.css';

export interface DexFilterProps {
  value: DexFilterState;
  onChange: (next: DexFilterState) => void;
}

export interface DexToolbarProps extends DexFilterProps {
  /** 已收集的种数。 */
  caught: number;
  /** LTS 收集的种数。 */
  lts: number;
  /** 图鉴的总种数。 */
  total: number;
}

/**
 * 图鉴的检索栏（U1 5.1）：电脑端一行（进度、LTS、族群标签、区域、按进化链分组）；
 * 手机端只留进度两行，筛选在「筛选」弹窗里（DexFilterDialog）。
 */
export function DexToolbar({ caught, lts, total, value, onChange }: DexToolbarProps) {
  return (
    <div className={styles.bar}>
      <div className={styles.progress}>
        <span className={styles.prog}>
          已收集 <span className="num">{caught} / {total}</span>
        </span>
        <ProgressBar className={styles.barFit} value={caught} max={total} label="收集进度" />
      </div>
      <span className={cx('num', styles.lts)}>
        LTS 收集 {lts} / {total}
      </span>
      <div className={styles.inline}>
        <DexFilters value={value} onChange={onChange} />
      </div>
    </div>
  );
}

export interface DexFilterDialogProps extends DexFilterProps {
  onClose: () => void;
}

/**
 * 手机端的「筛选」弹窗（U1 5.2）：普通弹窗（手机上是底部抽屉）。改动立即生效，「完成」关闭。
 * 「恢复默认」把三组都恢复成默认。
 */
export function DexFilterDialog({ value, onChange, onClose }: DexFilterDialogProps) {
  return (
    <Modal
      open
      title="筛选"
      onClose={onClose}
      footer={
        <>
          <Button className={styles.reset} onClick={() => onChange(defaultFilters())}>
            恢复默认
          </Button>
          <Button variant="primary" onClick={onClose}>
            完成
          </Button>
        </>
      }
    >
      <DexFilters value={value} onChange={onChange} stacked />
    </Modal>
  );
}

/**
 * 三组筛选：族群标签（可以按，取消就灰掉）、区域下拉框、按进化链分组。
 * 电脑端排成一行（DexToolbar 里）；弹窗里 stacked 竖排，区域下拉框撑满宽度。
 */
function DexFilters({ value, onChange, stacked = false }: DexFilterProps & { stacked?: boolean }) {
  const toggleFamily = (id: FamilyId) =>
    onChange({ ...value, families: { ...value.families, [id]: !value.families[id] } });

  return (
    <div className={cx(styles.filters, stacked && styles.stacked)}>
      <div className={styles.families} role="group" aria-label="族群">
        {FAMILY_IDS.map((id) => (
          <FamilyLabel
            key={id}
            family={id}
            pressed={value.families[id]}
            onToggle={() => toggleFamily(id)}
          />
        ))}
      </div>
      <span className={styles.select}>
        <select
          aria-label="区域"
          className={styles.native}
          value={value.areaId}
          onChange={(event) => {
            const picked = areas.find((area) => area.id === event.currentTarget.value);
            onChange({ ...value, areaId: picked?.id ?? 'all' });
          }}
        >
          <option value="all">全部区域</option>
          {areas.map((area) => (
            <option key={area.id} value={area.id}>
              {area.name}
            </option>
          ))}
        </select>
      </span>
      <Check checked={value.grouped} onChange={(grouped) => onChange({ ...value, grouped })}>
        按进化链分组
      </Check>
    </div>
  );
}
