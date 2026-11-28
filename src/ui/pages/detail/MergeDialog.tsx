import { useState } from 'react';
import { localParts } from '../../../core/time';
import { versionOf } from '../../../core/individual';
import type { Individual } from '../../../core/save';
import { findCreature } from '../../../core/spawn';
import { mergeCandidates, mergeCostOf, nextStage } from '../../../core/stage';
import { stageConfig, stageNames } from '../../../data/stage-config';
import { indentLabels, scheduleLabels } from '../../../data/traits';
import { useGame } from '../../../state/game-store';
import { useSession } from '../../../state/session-store';
import { Button } from '../../components/Button';
import { Check } from '../../components/Check';
import { CreatureArt } from '../../components/CreatureArt';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/toast/useToast';
import { cx } from '../../cx';
import styles from './MergeDialog.module.css';

export interface MergeDialogProps {
  /** 要升阶的个体（目标）。 */
  individual: Individual;
  onClose: () => void;
}

/**
 * 合并分支弹窗（B5）：左边是下一阶段立绘的剪影和结果说明，右边是候选材料，勾够 mergeCost 只才能合并。
 * 合并前再弹一个红头文件确认（不可逆）。成功后弹成功提示，然后关掉弹窗，列表跟着存档刷新。
 * 电脑端左右排，手机端上下排（CSS 断点处理）。
 */
export function MergeDialog({ individual, onClose }: MergeDialogProps) {
  const save = useGame((s) => s.save);
  const now = useGame((s) => s.now);
  const mergeBranch = useGame((s) => s.mergeBranch);
  const locked = useSession((s) => s.locked);
  const toast = useToast();
  const [picked, setPicked] = useState<string[]>([]);
  const [noticeOpen, setNoticeOpen] = useState(false);

  const creature = findCreature(individual.creatureId);
  const cost = mergeCostOf(individual);
  const next = nextStage(individual.stage);
  if (cost === null || next === null) {
    // LTS 没有下一阶，履历表里不显示入口，这里只是兜底
    return null;
  }
  // C4：交换中的个体不能当材料（界面传 locked，S23）
  const candidates = mergeCandidates(save, individual.uid, locked);
  // 候选变了（比如材料已经不在收藏里）就只算还在的那些
  const chosen = picked.filter((uid) => candidates.some((item) => item.uid === uid));

  const toggle = (uid: string) => {
    setPicked((prev) => {
      if (prev.includes(uid)) return prev.filter((x) => x !== uid);
      return prev.length < cost ? [...prev, uid] : prev;
    });
  };

  const confirm = () => {
    setNoticeOpen(false);
    try {
      mergeBranch(individual.uid, chosen);
    } catch (error) {
      console.warn('合并分支失败', error);
      toast({ type: 'error', title: '合并没有完成', text: '材料不符合要求，请重新选择。' });
      return;
    }
    toast({ type: 'success', title: `${creature.name} 升到 ${versionOf(individual.level, next)}` });
    onClose();
  };

  return (
    <>
      <Modal
        open
        title={`合并分支：${creature.name} ${versionOf(individual.level, individual.stage)}`}
        onClose={onClose}
        footer={
          <>
            <Button onClick={onClose}>取消</Button>
            <Button
              variant="primary"
              disabled={chosen.length !== cost}
              onClick={() => setNoticeOpen(true)}
            >
              合并
            </Button>
          </>
        }
      >
        <div className={styles.pair}>
          <div className={styles.preview}>
            <div className={styles.previewArt}>
              <CreatureArt
                id={creature.id}
                size={creature.size}
                state="silhouette"
                stage={next}
                scaleBySize={false}
              />
            </div>
            <p className={styles.result}>
              合并后：{stageNames[next]}，等级上限 Lv.{stageConfig.levelCap[next]}，属性 +
              {Math.round(stageConfig.statBonusPerStage * 100)}%
            </p>
          </div>

          <div className={styles.materials}>
            <p className={styles.need}>
              需要合并 <span className="num">{cost}</span> 只，已选{' '}
              <span className="num">{chosen.length}</span> 只
            </p>
            <ul className={styles.list}>
              {candidates.map((item) => {
                const on = chosen.includes(item.uid);
                return (
                  <li key={item.uid} className={styles.row}>
                    <div className={styles.thumb}>
                      <CreatureArt
                        id={creature.id}
                        size={creature.size}
                        state="normal"
                        shiny={item.shiny}
                        stage={item.stage}
                        scaleBySize={false}
                      />
                    </div>
                    <div className={styles.info}>
                      <span className={cx('num', styles.version)}>
                        {versionOf(item.level, item.stage)}
                      </span>
                      <span className={styles.traits}>
                        {indentLabels[item.traits.indent]} · {scheduleLabels[item.traits.schedule]}{' '}
                        · {item.traits.editor}
                      </span>
                    </div>
                    <Check
                      checked={on}
                      disabled={!on && chosen.length >= cost}
                      onChange={() => toggle(item.uid)}
                    >
                      作材料
                    </Check>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </Modal>

      <Modal
        open={noticeOpen}
        variant="notice"
        title="合并确认"
        signer="捕获登记处"
        date={dateText(now)}
        onClose={() => setNoticeOpen(false)}
        footer={
          <>
            <Button onClick={() => setNoticeOpen(false)}>再想想</Button>
            <Button variant="primary" onClick={confirm}>
              确认合并
            </Button>
          </>
        }
      >
        <p>被合并的 {chosen.length} 只精灵会消失，不能撤销。</p>
      </Modal>
    </>
  );
}

/** 红头文件的落款日期，按游戏时间写。 */
function dateText(now: number): string {
  const [year, month, day] = localParts(now).date.split('-').map(Number);
  return `${year} 年 ${month} 月 ${day} 日`;
}
