import { useState } from 'react';
import { versionOf } from '../../../core/individual';
import type { Individual } from '../../../core/save';
import { findCreature } from '../../../core/spawn';
import { findSkill } from '../../../core/stats';
import { battleConfig } from '../../../data/battle-config';
import { Button } from '../../components/Button';
import { Check } from '../../components/Check';
import { FamilyDot } from '../../components/FamilyDot';
import { Modal } from '../../components/Modal';
import { SkillIcon } from '../../components/SkillIcon';
import { cx } from '../../cx';
import { skillMetaText } from '../../skill-meta';
import styles from './LoadoutDialog.module.css';

export interface LoadoutDialogProps {
  individual: Individual;
  onClose: () => void;
  /** 保存：传出的技能已经按学会的顺序排好。 */
  onSave: (skills: string[]) => void;
}

/**
 * 换技能弹窗（B4）：列出这只个体学会的全部技能，最多勾 4 个、至少 1 个。
 * 调用方用 key={uid} 挂载，每次打开都从它当前的出战技能开始。
 */
export function LoadoutDialog({ individual, onClose, onSave }: LoadoutDialogProps) {
  const [selected, setSelected] = useState<string[]>(individual.loadout);
  const creature = findCreature(individual.creatureId);
  const full = selected.length >= battleConfig.loadoutSize;

  /** 勾上或取消一个；结果按学会的顺序排，保存后的出战顺序也是这个顺序。 */
  const toggle = (id: string, on: boolean) => {
    setSelected(
      individual.learned.filter((skill) => (skill === id ? on : selected.includes(skill))),
    );
  };

  return (
    <Modal
      open
      title="换技能"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button variant="primary" onClick={() => onSave(selected)}>
            保存
          </Button>
        </>
      }
    >
      <p className={styles.head}>
        <span>
          {creature.name}{' '}
          <span className="num">{versionOf(individual.level, individual.stage)}</span>
        </span>
        <span className={cx('num', styles.count)}>
          已选 {selected.length} / {battleConfig.loadoutSize}
        </span>
      </p>
      <div className={styles.list}>
        {individual.learned.map((id) => {
          const skill = findSkill(id);
          const checked = selected.includes(id);
          // 已经勾着的最后一个不能取消（至少 1 个）；没勾的在已经满 4 个时不能再勾
          const disabled = checked ? selected.length <= 1 : full;
          return (
            <div key={id} className={styles.item}>
              <Check checked={checked} disabled={disabled} onChange={(on) => toggle(id, on)}>
                <span className={styles.title}>
                  <SkillIcon skill={skill} />
                  <span className={styles.name}>{skill.name}</span>
                </span>
                <span className={cx('num', styles.meta)}>
                  <FamilyDot family={skill.family} />
                  {skillMetaText(skill)}
                </span>
              </Check>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
