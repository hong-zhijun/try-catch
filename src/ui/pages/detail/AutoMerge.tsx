import { useState } from 'react';
import { versionOf } from '../../../core/individual';
import { autoMergePlan } from '../../../core/stage';
import { findCreature } from '../../../core/spawn';
import { stageNames } from '../../../data/stage-config';
import { useGame } from '../../../state/game-store';
import { useSession } from '../../../state/session-store';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/toast/useToast';
import { dateText } from './notice-date';
import styles from './AutoMerge.module.css';

export interface AutoMergeProps {
  creatureId: string;
}

/**
 * 一键合并（履历表，花名册打开时才有）：把这种精灵里最好的那只用同种材料一路升上去（规则见 core/stage.ts 的 autoMergePlan）。
 * 按钮上写升到哪一阶、用掉几只；凑不够时按钮不可用。点了先弹红头文件，列出谁升到什么版本、哪几只会消失。
 */
export function AutoMerge({ creatureId }: AutoMergeProps) {
  const save = useGame((s) => s.save);
  const now = useGame((s) => s.now);
  const mergeByPlan = useGame((s) => s.mergeByPlan);
  const locked = useSession((s) => s.locked);
  const toast = useToast();
  const [open, setOpen] = useState(false);

  const creature = findCreature(creatureId);
  const plan = autoMergePlan(save, creatureId, locked);
  const target =
    plan === null ? undefined : save.collection.find((item) => item.uid === plan.targetUid);
  const materialUids = plan === null ? [] : plan.steps.flatMap((step) => step.materialUids);
  const materials = save.collection.filter((item) => materialUids.includes(item.uid));
  const finalStage = plan === null ? null : plan.steps[plan.steps.length - 1].to;

  const confirm = () => {
    setOpen(false);
    if (plan === null || target === undefined || finalStage === null) {
      return;
    }
    try {
      mergeByPlan(plan);
    } catch (error) {
      console.warn('一键合并失败', error);
      toast({ type: 'error', title: '合并没有完成', text: '精灵有变化，请再点一次。' });
      return;
    }
    toast({
      type: 'success',
      title: `${creature.name} 升到 ${versionOf(target.level, finalStage)}`,
    });
  };

  return (
    <>
      <Button
        size="sm"
        disabled={plan === null}
        title={plan === null ? '同种材料不够，或者没有能升阶的' : undefined}
        onClick={() => setOpen(true)}
      >
        一键合并
        {target !== undefined && finalStage !== null && (
          <span className="num">
            {' '}
            → {stageNames[finalStage]} · 用 {materials.length} 只
          </span>
        )}
      </Button>

      {target !== undefined && finalStage !== null && (
        <Modal
          open={open}
          variant="notice"
          title="合并确认"
          signer="捕获登记处"
          date={dateText(now)}
          onClose={() => setOpen(false)}
          footer={
            <>
              <Button onClick={() => setOpen(false)}>再想想</Button>
              <Button variant="primary" onClick={confirm}>
                确认合并
              </Button>
            </>
          }
        >
          <p className={styles.line}>
            {creature.name} <span className="num">{versionOf(target.level, target.stage)}</span>{' '}
            升到 <span className="num">{stageNames[finalStage]}</span>（
            <span className="num">{versionOf(target.level, finalStage)}</span>）
          </p>
          <p className={styles.line}>
            用掉 <span className="num">{materials.length}</span> 只：
            <span className="num">
              {materials.map((item) => versionOf(item.level, item.stage)).join('、')}
            </span>
          </p>
          <p className={styles.line}>被合并的精灵会消失，不能撤销。</p>
        </Modal>
      )}
    </>
  );
}
