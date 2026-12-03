import { useEffect, useState, type MouseEvent } from 'react';
import {
  adjacentCounts,
  allTreasuresDug,
  digBlockedReason,
  digCell,
  ensureArcheologyBoard,
  isTreasureKind,
  resetArcheologyBoard,
  resetBlockedReason,
  toggleFlag,
  treasuresDug,
  treasuresTotal,
  type DigOutcome,
} from '../../core/archeology';
import { versionOf } from '../../core/individual';
import type { ArcheologyCell, ArcheologyCellKind, Individual } from '../../core/save';
import { findCreature } from '../../core/spawn';
import { bundleText, gameDay } from '../../core/supply';
import { archeologyConfig } from '../../data/archeology-config';
import { findCatchBlock } from '../../data/catch-blocks';
import { locations } from '../../data/locations';
import { indentLabels, scheduleLabels } from '../../data/traits';
import { useGame } from '../../state/game-store';
import { Button } from '../components/Button';
import { Clip } from '../components/Clip';
import { CreatureArt } from '../components/CreatureArt';
import { Modal } from '../components/Modal';
import { PageHead } from '../components/PageHead';
import { RarityStamp } from '../components/RarityStamp';
import { ResultStamp } from '../components/ResultStamp';
import { useToast } from '../components/toast/useToast';
import { cx } from '../cx';
import styles from './ArcheologyPage.module.css';

type ToolMode = 'dig' | 'flag';

interface FossilNotice {
  individual: Individual;
  cell: ArcheologyCell;
  perfectBonus: boolean;
}

const KIND_LABELS: Record<ArcheologyCellKind, string> = {
  empty: '普通提交',
  points: '复用点遗物',
  block: '封存捕获块',
  fossil: '远古精灵胶囊',
  trap: 'DO NOT TOUCH 屎山',
};

function cellTreasureLabel(cell: ArcheologyCell): string {
  if (cell.kind === 'points') {
    return `+${cell.points ?? archeologyConfig.pointsRange.min}点`;
  }
  if (cell.kind === 'block') {
    return cell.blockId !== undefined ? findCatchBlock(cell.blockId).short : '捕获块';
  }
  if (cell.kind === 'fossil') {
    return cell.creatureId !== undefined ? findCreature(cell.creatureId).name : '胶囊';
  }
  return '';
}

function describeCellHarvest(cell: ArcheologyCell, lastOutcome: DigOutcome | null): string {
  if (cell.kind === 'points') {
    const pts = cell.points ?? archeologyConfig.pointsRange.min;
    return `收获 +${pts} 复用点（探针 −1）`;
  }
  if (cell.kind === 'block') {
    const name = cell.blockId !== undefined ? findCatchBlock(cell.blockId).name : '捕获块';
    return `收获 ${name} ×1（探针 −1）`;
  }
  if (cell.kind === 'fossil') {
    const name = cell.creatureId !== undefined ? findCreature(cell.creatureId).name : '远古精灵';
    const place = locations[archeologyConfig.fossilLocation].name;
    return `解封 ${name}（Lv.${archeologyConfig.fossilLevel}）@${place}（探针 −1）`;
  }
  if (cell.kind === 'trap') {
    const spent =
      lastOutcome !== null && lastOutcome.cell.hash === cell.hash
        ? lastOutcome.probesSpent
        : archeologyConfig.digCost + archeologyConfig.trapExtraCost;
    return `触发屎山崩塌 · 探针 −${spent}`;
  }
  return '无遗物产出（探针 −1）';
}

/**
 * 祖传考古（v0.6，路由 #/archeology）：5×5 封存扇区双维度扫雷探宝。
 */
export function ArcheologyPage() {
  const save = useGame((s) => s.save);
  const now = useGame((s) => s.now);
  const mutateSave = useGame((s) => s.mutateSave);
  const toast = useToast();

  const [mode, setMode] = useState<ToolMode>('dig');
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [lastOutcome, setLastOutcome] = useState<DigOutcome | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [unsealedFossil, setUnsealedFossil] = useState<FossilNotice | null>(null);

  const day = gameDay(now);
  useEffect(() => {
    mutateSave((s, n, r) => ({ save: ensureArcheologyBoard(s, n, r), result: null }));
  }, [mutateSave, day]);

  const arch = save.archeology;
  const cells = arch?.cells ?? [];
  const probes = arch?.probes ?? archeologyConfig.initialProbes;
  const extraBoards = arch?.extraBoards ?? 0;
  const perfectClaimed = arch?.perfectClaimed ?? false;

  const dugTreasures = treasuresDug(cells);
  const totalTreasures = treasuresTotal(cells);
  const allCleared = allTreasuresDug(cells);
  const extraLeft = Math.max(0, archeologyConfig.maxExtraBoards - extraBoards);
  const resetReason = resetBlockedReason(save, now);

  // 当前在底部详情条展示的已翻开格子：优先取最近操作/选中的那格，否则取盘面上第一格已翻开的
  const activeDugIndex =
    selectedIndex !== null && cells[selectedIndex]?.dug
      ? selectedIndex
      : cells.findIndex((c) => c.dug);
  const activeCell = activeDugIndex >= 0 ? cells[activeDugIndex] : undefined;
  const activeRadar =
    activeDugIndex >= 0 ? adjacentCounts(cells, activeDugIndex) : { treasures: 0, traps: 0 };

  const handleToggleFlag = (index: number) => {
    const target = cells[index];
    if (!target || target.dug) {
      return;
    }
    mutateSave((s) => ({ save: toggleFlag(s, index), result: null }));
  };

  const handleCellClick = (index: number) => {
    const target = cells[index];
    if (!target) {
      return;
    }
    if (target.dug) {
      setSelectedIndex(index);
      return;
    }
    if (mode === 'flag') {
      handleToggleFlag(index);
      return;
    }

    const blocked = digBlockedReason(save, index);
    if (blocked !== null) {
      toast({ type: 'warn', title: '无法挖掘', text: blocked });
      return;
    }

    const res = mutateSave((s, n, r) => {
      const dug = digCell(s, index, n, r);
      return { save: dug.save, result: dug };
    });

    if (res.error !== null || res.outcome === null) {
      toast({ type: 'warn', title: '无法挖掘', text: res.error ?? '无法挖掘' });
      return;
    }

    const { outcome } = res;
    setLastOutcome(outcome);
    setSelectedIndex(index);

    if (outcome.cell.kind === 'trap') {
      toast({
        type: 'error',
        title: `踩中屎山（探针 −${outcome.probesSpent}）`,
        text: `#${outcome.cell.hash}：${outcome.cell.message}`,
      });
    } else if (outcome.cell.kind === 'points') {
      toast({
        type: 'success',
        title: `挖出 +${outcome.pointsGained} 复用点`,
        text: `#${outcome.cell.hash}：${outcome.cell.message}`,
      });
    } else if (outcome.cell.kind === 'block') {
      const blockName =
        outcome.blockGained !== undefined ? findCatchBlock(outcome.blockGained).name : '捕获块';
      toast({
        type: 'success',
        title: `挖出 ${blockName} ×1`,
        text: `#${outcome.cell.hash}：${outcome.cell.message}`,
      });
    } else if (outcome.cell.kind === 'fossil' && outcome.fossil !== undefined) {
      setUnsealedFossil({
        individual: outcome.fossil,
        cell: outcome.cell,
        perfectBonus: outcome.perfectBonus,
      });
    }

    if (outcome.perfectBonus) {
      toast({
        type: 'success',
        title: '完美考古全清！',
        text: `+${archeologyConfig.perfectReward.points} 复用点、${bundleText(archeologyConfig.perfectReward.blocks)}`,
      });
    }
  };

  const handleCellContextMenu = (event: MouseEvent<HTMLButtonElement>, index: number) => {
    event.preventDefault();
    handleToggleFlag(index);
  };

  const handleConfirmReset = () => {
    const err = mutateSave((s, n, r) => {
      const res = resetArcheologyBoard(s, n, r);
      return { save: res.save, result: res.error };
    });
    setConfirmReset(false);
    if (err !== null) {
      toast({ type: 'error', title: '无法开启新扇区', text: err });
      return;
    }
    setSelectedIndex(null);
    setLastOutcome(null);
    setMode('dig');
    toast({
      type: 'info',
      title: '已开启下一层扇区',
      text: `配发 ${archeologyConfig.initialProbes} 根探针`,
    });
  };

  const fossilCreature =
    unsealedFossil !== null ? findCreature(unsealedFossil.individual.creatureId) : undefined;

  return (
    <section className={styles.page} aria-label="祖传考古">
      <PageHead
        title="祖传考古"
        extra={
          <span className={styles.pointsExtra}>
            复用点 <span className="num">{save.supplies.points}</span>
          </span>
        }
      />

      <div className={styles.toolbar}>
        <Clip className={styles.clip} />
        <div className={styles.stats}>
          <span className={styles.statItem}>
            探针
            <b
              className={cx(
                styles.statValue,
                probes === 0 ? styles.statZero : probes <= 3 && styles.statLow,
              )}
            >
              {probes} / {archeologyConfig.initialProbes}
            </b>
          </span>
          <span className={styles.statItem}>
            遗产
            <b className={cx(styles.statValue, allCleared && styles.statCleared)}>
              {dugTreasures} / {totalTreasures}
            </b>
          </span>
          <span className={styles.statItem}>
            扇区
            <b className={styles.statValue}>
              {extraBoards + 1} / {1 + archeologyConfig.maxExtraBoards}
            </b>
          </span>
          {allCleared && <ResultStamp result="win" label="全清" className={styles.clearStamp} />}
        </div>

        <div className={styles.actions}>
          <div className={styles.modeGroup} role="group" aria-label="操作模式">
            <Button
              size="sm"
              className={cx(mode === 'dig' && styles.modeDigActive)}
              aria-pressed={mode === 'dig'}
              onClick={() => setMode('dig')}
            >
              挖掘
            </Button>
            <Button
              size="sm"
              className={cx(mode === 'flag' && styles.modeFlagActive)}
              aria-pressed={mode === 'flag'}
              onClick={() => setMode('flag')}
            >
              插旗勿动
            </Button>
          </div>

          <Button
            size="sm"
            className={styles.resetBtn}
            disabled={resetReason !== null}
            title={resetReason ?? undefined}
            onClick={() => setConfirmReset(true)}
          >
            {extraLeft > 0
              ? `开启下一层扇区 · ${archeologyConfig.extraBoardCost} 点（剩 ${extraLeft}）`
              : '今日额外扇区已满'}
          </Button>
        </div>
      </div>

      {cells.length > 0 && (
        <div className={styles.boardWrap}>
          <div className={styles.folderTab}>
            <span>COBOL-VAULT</span>
            <span>SECTOR-0{extraBoards + 1}</span>
          </div>
          <div className={cx(styles.folderBody, perfectClaimed && styles.folderGold)}>
            <div className={styles.grid} role="grid" aria-label="5×5 封存扇区棋盘">
              {cells.map((cell, index) => {
                const adj = cell.dug ? adjacentCounts(cells, index) : null;
                const treasure = isTreasureKind(cell.kind);
                const selected = cell.dug && activeDugIndex === index;
                const cellTitle = !cell.dug
                  ? cell.flagged
                    ? `#${cell.hash}（已标勿动）`
                    : `#${cell.hash}`
                  : `#${cell.hash} · 宝 ${adj?.treasures ?? 0} · 雷 ${adj?.traps ?? 0}`;

                return (
                  <button
                    key={cell.hash}
                    type="button"
                    title={cellTitle}
                    aria-label={cellTitle}
                    onClick={() => handleCellClick(index)}
                    onContextMenu={(e) => handleCellContextMenu(e, index)}
                    className={cx(
                      styles.cell,
                      !cell.dug && !cell.flagged && styles.cellSealed,
                      !cell.dug && !cell.flagged && probes === 0 && styles.cellExhausted,
                      !cell.dug && cell.flagged && styles.cellFlagged,
                      cell.dug && cell.kind === 'empty' && styles.cellEmpty,
                      cell.dug && treasure && styles.cellTreasure,
                      cell.dug && cell.kind === 'trap' && styles.cellTrap,
                      selected && styles.cellSelected,
                    )}
                  >
                    <span className={styles.cellHash}>#{cell.hash}</span>

                    {!cell.dug && !cell.flagged && (
                      <>
                        <span className={styles.sealLabel}>封存</span>
                        <span className={styles.cellSpacer} aria-hidden="true" />
                      </>
                    )}

                    {!cell.dug && cell.flagged && (
                      <>
                        <span className={styles.flagStamp}>勿动</span>
                        <span className={styles.cellSpacer} aria-hidden="true" />
                      </>
                    )}

                    {cell.dug && cell.kind === 'empty' && adj !== null && (
                      <>
                        <span className={styles.radarMain}>
                          <span
                            className={
                              adj.treasures > 0 ? styles.radarTreasure : styles.radarZero
                            }
                          >
                            宝{adj.treasures}
                          </span>
                          <span className={adj.traps > 0 ? styles.radarTrap : styles.radarZero}>
                            雷{adj.traps}
                          </span>
                        </span>
                        <span className={styles.cellSpacer} aria-hidden="true" />
                      </>
                    )}

                    {cell.dug && treasure && adj !== null && (
                      <>
                        <span
                          className={
                            cell.kind === 'fossil' ? styles.fossilTag : styles.treasureTag
                          }
                        >
                          {cellTreasureLabel(cell)}
                        </span>
                        <span className={styles.radarSub}>
                          <span
                            className={
                              adj.treasures > 0 ? styles.radarTreasure : styles.radarZero
                            }
                          >
                            宝{adj.treasures}
                          </span>
                          <span className={adj.traps > 0 ? styles.radarTrap : styles.radarZero}>
                            雷{adj.traps}
                          </span>
                        </span>
                      </>
                    )}

                    {cell.dug && cell.kind === 'trap' && adj !== null && (
                      <>
                        <span className={styles.trapTag}>屎山</span>
                        <span className={styles.radarSub}>
                          <span
                            className={
                              adj.treasures > 0 ? styles.radarTreasure : styles.radarZero
                            }
                          >
                            宝{adj.treasures}
                          </span>
                          <span className={adj.traps > 0 ? styles.radarTrap : styles.radarZero}>
                            雷{adj.traps}
                          </span>
                        </span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div
        className={cx(
          styles.commitCard,
          activeCell?.kind === 'empty' && styles.commitCardEmpty,
          activeCell !== undefined && isTreasureKind(activeCell.kind) && styles.commitCardTreasure,
          activeCell?.kind === 'trap' && styles.commitCardTrap,
        )}
        aria-live="polite"
      >
        {activeCell === undefined ? (
          <p className={styles.quietCommit}>尚未翻开提交记录</p>
        ) : (
          <>
            <div className={styles.commitHead}>
              <span className={styles.commitHash}>commit #{activeCell.hash}</span>
              <span className={styles.commitKind}>{KIND_LABELS[activeCell.kind]}</span>
              <span className="num">
                周围：宝 {activeRadar.treasures} · 雷 {activeRadar.traps}
              </span>
            </div>
            <p className={styles.commitMsg}>「{activeCell.message}」</p>
            <p
              className={cx(
                styles.commitFeedback,
                isTreasureKind(activeCell.kind) && styles.feedbackTreasure,
                activeCell.kind === 'trap' && styles.feedbackTrap,
              )}
            >
              {describeCellHarvest(activeCell, lastOutcome)}
            </p>
          </>
        )}
        {perfectClaimed && (
          <p className={styles.perfectBanner}>
            完美考古奖已发：<span className="num">+{archeologyConfig.perfectReward.points}</span>{' '}
            复用点、{bundleText(archeologyConfig.perfectReward.blocks)}
          </p>
        )}
      </div>

      <Modal
        open={confirmReset}
        title="开启下一层扇区？"
        onClose={() => setConfirmReset(false)}
        footer={
          <>
            <Button onClick={() => setConfirmReset(false)}>算了</Button>
            <Button variant="primary" onClick={handleConfirmReset}>
              开启 · {archeologyConfig.extraBoardCost} 点
            </Button>
          </>
        }
      >
        <ul className={styles.modalList}>
          <li>
            消耗 <span className="num">{archeologyConfig.extraBoardCost}</span> 复用点（当前{' '}
            <span className="num">{save.supplies.points}</span> 点）
          </li>
          <li>
            新扇区配发 <span className="num">{archeologyConfig.initialProbes}</span> 根探针（今日剩余额外次数{' '}
            <span className="num">
              {extraLeft} / {archeologyConfig.maxExtraBoards}
            </span>
            ）
          </li>
          {!allCleared && (
            <li className={styles.modalWarn}>
              放弃当前扇区尚未挖出的 <span className="num">{totalTreasures - dugTreasures}</span>{' '}
              处遗产与剩余 <span className="num">{probes}</span> 根探针
            </li>
          )}
        </ul>
      </Modal>

      <Modal
        open={unsealedFossil !== null}
        title="远古精灵胶囊解封！"
        onClose={() => setUnsealedFossil(null)}
        footer={
          <Button variant="primary" onClick={() => setUnsealedFossil(null)}>
            收入收藏
          </Button>
        }
      >
        {unsealedFossil !== null && fossilCreature !== undefined && (
          <div className={styles.fossilModal}>
            <div className={styles.fossilArt}>
              <CreatureArt
                id={fossilCreature.id}
                size={fossilCreature.size}
                state="normal"
                shiny={unsealedFossil.individual.shiny}
                stage={unsealedFossil.individual.stage}
              />
            </div>
            <div className={styles.fossilTitleRow}>
              <span className={styles.fossilName}>
                {fossilCreature.name}
                {unsealedFossil.individual.shiny && (
                  <span className={styles.shinyStar} aria-label="闪光">
                    {' '}
                    ★
                  </span>
                )}
              </span>
              <RarityStamp rarity={fossilCreature.rarity} />
            </div>
            <p className={styles.fossilMeta}>
              <span className="num">
                {versionOf(unsealedFossil.individual.level, unsealedFossil.individual.stage)}
              </span>{' '}
              · {indentLabels[unsealedFossil.individual.traits.indent]} ·{' '}
              {scheduleLabels[unsealedFossil.individual.traits.schedule]} ·{' '}
              {unsealedFossil.individual.traits.editor}
            </p>
            <p className={styles.fossilMeta}>
              #{unsealedFossil.cell.hash} · @{locations[archeologyConfig.fossilLocation].name}
            </p>
            {unsealedFossil.perfectBonus && (
              <p className={styles.perfectBanner}>
                同时达成完美考古全清：+{archeologyConfig.perfectReward.points} 复用点、
                {bundleText(archeologyConfig.perfectReward.blocks)}
              </p>
            )}
          </div>
        )}
      </Modal>
    </section>
  );
}
