import type { Brought, SettleReport } from '../../../core/dispatch';
import type { GrowthReport } from '../../../core/growth';
import type { SaveV10 } from '../../../core/save';
import { findCreature } from '../../../core/spawn';
import { catchBlockIcon, findCatchBlock } from '../../../data/catch-blocks';
import { useGame } from '../../../state/game-store';
import { Button } from '../../components/Button';
import { CreatureArt } from '../../components/CreatureArt';
import { Modal } from '../../components/Modal';
import { ResultStamp } from '../../components/ResultStamp';
import { formatGrowth } from '../encounter/battle-log';
import { grewOf, pointsName, settleStamp, titleLine } from './dispatch-view';
import styles from './SettleDialog.module.css';

export interface SettleDialogProps {
  report: SettleReport;
  /** 这次的经验和升级（settleDispatch 的 growth）。 */
  growth: readonly GrowthReport[];
  /** 「好的」、「×」、遮罩、Esc 都走这里。 */
  onClose: () => void;
}

/**
 * 收工结果弹窗（11 文档 W36）：干成盖「干成了」章、没干成盖「没干成」章；触发组合写一行，第一次发现再盖「发现新组合」；
 * 工作日志几行（等宽）；奖励清单（复用点或辛苦费、每只的经验和升级、带回来的东西）；新称号一行一个。
 * 进化的个体由调用方交给进化队列，关掉这个弹窗之后依次弹。
 */
export function SettleDialog({ report, growth, onClose }: SettleDialogProps) {
  const save = useGame((s) => s.save);
  const stamp = settleStamp(report.success);
  const growthLines = growth.filter(grewOf).flatMap((item) => {
    const ind = save.collection.find((member) => member.uid === item.uid);
    return ind === undefined
      ? []
      : formatGrowth(item, findCreature(ind.creatureId).name, ind.stage);
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={report.name}
      footer={
        <Button variant="primary" onClick={onClose}>
          好的
        </Button>
      }
    >
      <div className={styles.verdict}>
        <ResultStamp result={stamp.result} size="mid" label={stamp.label} />
      </div>

      {report.combo !== null && (
        <p className={styles.combo}>
          组合：{report.combo.name}
          {report.combo.first && (
            <ResultStamp result="win" label="发现新组合" className={styles.found} />
          )}
        </p>
      )}

      <section className={styles.block}>
        <h4 className={styles.sub}>工作日志</h4>
        <div className={styles.log}>
          {report.journal.map((line, index) => (
            <div key={index}>{line}</div>
          ))}
        </div>
      </section>

      <section className={styles.block}>
        <h4 className={styles.sub}>奖励</h4>
        <ul className={styles.rewards}>
          <li>
            {pointsName(report.success)} <span className="num">+{report.points}</span>
          </li>
          {growthLines.map((line, index) => (
            <li key={`growth-${index}`}>{line}</li>
          ))}
          {report.brought.map((item, index) => (
            <BroughtLine key={`brought-${index}`} item={item} save={save} />
          ))}
        </ul>
      </section>

      {report.titles.length > 0 && (
        <section className={styles.block}>
          <h4 className={styles.sub}>称号</h4>
          <ul className={styles.rewards}>
            {report.titles.map(({ uid, title }) => {
              const ind = save.collection.find((member) => member.uid === uid);
              const name = ind === undefined ? '' : findCreature(ind.creatureId).name;
              return <li key={`${uid}-${title.id}`}>{titleLine(name, title.name)}</li>;
            })}
          </ul>
        </section>
      )}
    </Modal>
  );
}

/** 带回来的一样东西（W21）：捕获块写图标和名字；精灵写小立绘和「{名} Lv.N 加入了花名册」；复用点一行。 */
function BroughtLine({ item, save }: { item: Brought; save: SaveV10 }) {
  switch (item.kind) {
    case 'block':
      return (
        <li className={styles.brought}>
          <img
            className={styles.icon}
            src={catchBlockIcon(item.block)}
            alt=""
            draggable={false}
          />
          <span>
            {findCatchBlock(item.block).name} <span className="num">×{item.count}</span>
          </span>
        </li>
      );
    case 'points':
      return (
        <li>
          复用点 <span className="num">+{item.count}</span>
        </li>
      );
    case 'creature': {
      const creature = findCreature(item.creatureId);
      const ind = save.collection.find((member) => member.uid === item.uid);
      return (
        <li className={styles.brought}>
          <span className={styles.art}>
            <CreatureArt
              id={creature.id}
              size={creature.size}
              state="normal"
              shiny={ind?.shiny ?? false}
              stage={ind?.stage}
              scaleBySize={false}
            />
          </span>
          <span>
            {ind === undefined
              ? `${creature.name} 加入了花名册`
              : `${creature.name} Lv.${ind.level} 加入了花名册`}
          </span>
        </li>
      );
    }
  }
}
