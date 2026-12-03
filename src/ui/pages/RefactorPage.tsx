import { Fragment, useState } from 'react';
import { workingUids } from '../../core/dispatch';
import { oppositeSchedule, versionOf } from '../../core/individual';
import {
  busyReasonOf,
  editorEffectText,
  flipSchedule,
  flipScheduleBlockedReason,
  formatIndent,
  formatIndentBlockedReason,
  indentEffectText,
  oppositeIndent,
  pairBlockedReason,
  pairExpPreview,
  pairProgram,
  pairsLeft,
  reinstallEditor,
  reinstallEditorBlockedReason,
  scheduleEffectText,
  type PairReport,
  type RefactorReport,
} from '../../core/refactor';
import type { Individual, SaveV10 } from '../../core/save';
import { findCreature } from '../../core/spawn';
import { levelCapOf } from '../../core/stage';
import { findSkill } from '../../core/stats';
import { refactorConfig, type EditorName } from '../../data/refactor-config';
import { editors, indentLabels, scheduleLabels, traitConfig } from '../../data/traits';
import { evolutionQueue } from '../../state/evolution-queue';
import { useGame } from '../../state/game-store';
import { useSession } from '../../state/session-store';
import { Button } from '../components/Button';
import { Clip } from '../components/Clip';
import { CreatureArt } from '../components/CreatureArt';
import { FamilyLabel } from '../components/FamilyLabel';
import { Modal } from '../components/Modal';
import { PageHead } from '../components/PageHead';
import { RarityStamp } from '../components/RarityStamp';
import { StageStamp } from '../components/StageStamp';
import { useToast } from '../components/toast/useToast';
import { cx } from '../cx';
import { defaultRosterFilter, rosterGroups, rosterTags, type RosterFilter } from './roster/roster';
import { RosterFilterBar } from './roster/RosterFilterBar';
import { RosterList, RosterRow } from './roster/RosterRow';
import styles from './RefactorPage.module.css';

type PickMode = 'subject' | 'mentor' | 'junior';

type ConfirmState =
  | { kind: 'indent'; uid: string }
  | { kind: 'schedule'; uid: string }
  | { kind: 'editor-random'; uid: string }
  | { kind: 'editor-target'; uid: string; editor: EditorName };

type ActionOutcome<T> = { ok: true; report: T } | { ok: false; error: string };

function defaultSubjectOf(save: SaveV10, locked: readonly string[]): Individual | undefined {
  for (const uid of save.team) {
    const found = save.collection.find((item) => item.uid === uid);
    if (found !== undefined && busyReasonOf(save, uid, locked) === null) {
      return found;
    }
  }
  const idle = save.collection.find((item) => busyReasonOf(save, item.uid, locked) === null);
  return idle ?? save.collection[0];
}

function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : '操作失败';
}

/**
 * 重构工坊（v0.6，#/refactor）：左/上半「词条重构」，右/下半「结对走查」。
 */
export function RefactorPage() {
  const save = useGame((s) => s.save);
  const now = useGame((s) => s.now);
  const mutateSave = useGame((s) => s.mutateSave);
  const locked = useSession((s) => s.locked);
  const toast = useToast();

  const [subjectUid, setSubjectUid] = useState<string | null>(null);
  const [pickedEditor, setPickedEditor] = useState<EditorName | null>(null);
  const [mentorUid, setMentorUid] = useState<string | null>(null);
  const [juniorUid, setJuniorUid] = useState<string | null>(null);
  const [pickMode, setPickMode] = useState<PickMode | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  const subject =
    (subjectUid === null
      ? undefined
      : save.collection.find((item) => item.uid === subjectUid)) ??
    defaultSubjectOf(save, locked);

  const targetEditor: EditorName =
    subject !== undefined && pickedEditor !== null && pickedEditor !== subject.traits.editor
      ? pickedEditor
      : (editors.find((ed) => ed !== subject?.traits.editor) ?? editors[0]);

  const mentor =
    mentorUid === null ? undefined : save.collection.find((item) => item.uid === mentorUid);
  const junior =
    juniorUid === null ? undefined : save.collection.find((item) => item.uid === juniorUid);

  const left = pairsLeft(save, now);
  const working = workingUids(save);

  const runRefactor = (action: ConfirmState) => {
    const outcome = mutateSave<ActionOutcome<RefactorReport>>((cur, at, rng) => {
      try {
        if (action.kind === 'indent') {
          const out = formatIndent(cur, action.uid, at, locked);
          return { save: out.save, result: { ok: true, report: out.report } };
        }
        if (action.kind === 'schedule') {
          const out = flipSchedule(cur, action.uid, at, locked);
          return { save: out.save, result: { ok: true, report: out.report } };
        }
        if (action.kind === 'editor-random') {
          const out = reinstallEditor(cur, action.uid, null, at, rng, locked);
          return { save: out.save, result: { ok: true, report: out.report } };
        }
        const out = reinstallEditor(cur, action.uid, action.editor, at, rng, locked);
        return { save: out.save, result: { ok: true, report: out.report } };
      } catch (error) {
        return { save: cur, result: { ok: false, error: errorMessageOf(error) } };
      }
    });

    setConfirm(null);
    if (!outcome.ok) {
      toast({ type: 'error', title: '无法重构', text: outcome.error });
      return;
    }

    const { report } = outcome;
    const ind = save.collection.find((item) => item.uid === report.uid);
    const petName = ind === undefined ? '' : findCreature(ind.creatureId).name;

    if (report.kind === 'indent') {
      toast({
        type: 'success',
        title: 'Prettier 格式化完成',
        text: `${petName}：${indentLabels[report.from]} → ${indentLabels[report.to]}`,
      });
      return;
    }
    if (report.kind === 'schedule') {
      toast({
        type: 'success',
        title: '倒时差完成',
        text: `${petName}：${scheduleLabels[report.from]} → ${scheduleLabels[report.to]}`,
      });
      return;
    }
    const skillSuffix =
      report.learnedSkill === null
        ? ''
        : ` · 领悟「${findSkill(report.learnedSkill).name}」`;
    toast({
      type: 'success',
      title: '重装 IDE 完成',
      text: `${petName}：${report.from} → ${report.to}${skillSuffix}`,
    });
  };

  const runPair = () => {
    if (mentor === undefined || junior === undefined) {
      return;
    }
    const outcome = mutateSave<ActionOutcome<PairReport>>((cur, at) => {
      try {
        const out = pairProgram(cur, mentor.uid, junior.uid, at, locked);
        return { save: out.save, result: { ok: true, report: out.report } };
      } catch (error) {
        return { save: cur, result: { ok: false, error: errorMessageOf(error) } };
      }
    });

    if (!outcome.ok) {
      toast({ type: 'error', title: '无法开始走查', text: outcome.error });
      return;
    }

    const { report } = outcome;
    const parts: string[] = [`+${report.expGained} EXP`];
    if (report.levelsGained.length > 0) {
      const top = report.levelsGained[report.levelsGained.length - 1];
      parts.push(`升至 Lv.${top}（+${report.levelsGained.length} 级）`);
    }
    if (report.newSkills.length > 0) {
      parts.push(`新学 ${report.newSkills.map((id) => findSkill(id).name).join('、')}`);
    }
    if (report.evolvedFrom !== null && report.evolvedTo !== null) {
      parts.push(`进化为 ${findCreature(report.evolvedTo).name}`);
      evolutionQueue.getState().push([
        {
          from: report.evolvedFrom,
          to: report.evolvedTo,
          shiny: report.shiny,
          stage: report.stage,
        },
      ]);
    }
    toast({
      type: 'success',
      title: '结对走查完成',
      text: parts.join(' · '),
    });
  };

  return (
    <section className={styles.page} aria-label="重构工坊">
      <PageHead
        title="重构工坊"
        extra={
          <span className={styles.headMeta}>
            复用点 <span className="num">{save.supplies.points}</span> · 结对剩余{' '}
            <span className="num">
              {left} / {refactorConfig.dailyPairs}
            </span>{' '}
            次
          </span>
        }
      />

      <div className={styles.grid}>
        <TraitRefactorCard
          save={save}
          locked={locked}
          working={working}
          subject={subject}
          targetEditor={targetEditor}
          onPickSubject={() => setPickMode('subject')}
          onSelectEditor={setPickedEditor}
          onRequestConfirm={setConfirm}
        />

        <PairProgramCard
          save={save}
          now={now}
          locked={locked}
          working={working}
          mentor={mentor}
          junior={junior}
          pairsRemaining={left}
          onPickMentor={() => setPickMode('mentor')}
          onPickJunior={() => setPickMode('junior')}
          onClearMentor={() => setMentorUid(null)}
          onClearJunior={() => setJuniorUid(null)}
          onStartPair={runPair}
        />
      </div>

      {pickMode !== null && (
        <CreaturePickModal
          mode={pickMode}
          save={save}
          locked={locked}
          working={working}
          mentor={mentor}
          junior={junior}
          onPick={(uid) => {
            if (pickMode === 'subject') {
              setSubjectUid(uid);
            } else if (pickMode === 'mentor') {
              setMentorUid(uid);
            } else {
              setJuniorUid(uid);
            }
            setPickMode(null);
          }}
          onClose={() => setPickMode(null)}
        />
      )}

      {confirm !== null && (
        <RefactorConfirmModal
          action={confirm}
          save={save}
          locked={locked}
          onConfirm={() => runRefactor(confirm)}
          onClose={() => setConfirm(null)}
        />
      )}
    </section>
  );
}

interface TraitRefactorCardProps {
  save: SaveV10;
  locked: readonly string[];
  working: readonly string[];
  subject: Individual | undefined;
  targetEditor: EditorName;
  onPickSubject: () => void;
  onSelectEditor: (editor: EditorName) => void;
  onRequestConfirm: (state: ConfirmState) => void;
}

function TraitRefactorCard({
  save,
  locked,
  working,
  subject,
  targetEditor,
  onPickSubject,
  onSelectEditor,
  onRequestConfirm,
}: TraitRefactorCardProps) {
  if (subject === undefined) {
    return (
      <article className={styles.card} aria-label="词条重构">
        <Clip className={styles.clip} />
        <header className={styles.cardHead}>
          <h2 className={styles.cardTitle}>词条重构</h2>
        </header>
        <p className={styles.empty}>暂无精灵</p>
      </article>
    );
  }

  const creature = findCreature(subject.creatureId);
  const tags = rosterTags(subject.uid, save.team, save.defense, locked, working);
  const busyReason = busyReasonOf(save, subject.uid, locked);
  const indentReason = formatIndentBlockedReason(save, subject.uid, locked);
  const scheduleReason = flipScheduleBlockedReason(save, subject.uid, locked);
  const randomReason = reinstallEditorBlockedReason(save, subject.uid, null, locked);
  const targetReason = reinstallEditorBlockedReason(save, subject.uid, targetEditor, locked);

  return (
    <article className={styles.card} aria-label="词条重构">
      <Clip className={styles.clip} />
      <header className={styles.cardHead}>
        <h2 className={styles.cardTitle}>词条重构</h2>
        <span className={styles.cardQuota}>
          复用点 <span className="num">{save.supplies.points}</span>
        </span>
      </header>

      <div className={styles.subjectBox}>
        <div className={styles.thumb}>
          <CreatureArt
            id={creature.id}
            size={creature.size}
            state="normal"
            shiny={subject.shiny}
            stage={subject.stage}
            scaleBySize={false}
          />
        </div>
        <div className={styles.subjectInfo}>
          <div className={styles.subjectNameRow}>
            <span className={styles.subjectName}>{creature.name}</span>
            {subject.shiny && <span className={styles.shiny}>✦</span>}
            <FamilyLabel family={creature.family} />
          </div>
          <div className={styles.subjectMeta}>
            <span className="num">
              #{creature.id} · {versionOf(subject.level, subject.stage)}
            </span>
            <StageStamp stage={subject.stage} />
            {tags.map((tag) => (
              <span
                key={tag}
                className={cx(
                  styles.statusTag,
                  (tag === '打工中' || tag === '交换中') && styles.statusBusy,
                )}
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
        <div className={styles.slotBtns}>
          <Button size="sm" onClick={onPickSubject}>
            换一只
          </Button>
        </div>
      </div>

      <ul className={styles.traitList}>
        <li className={styles.traitItem}>
          <div className={styles.traitHeader}>
            <span className={styles.traitLabel}>缩进</span>
            <span className={styles.traitValue}>{indentLabels[subject.traits.indent]}</span>
            <span className={styles.effectTag}>{indentEffectText(subject.traits.indent)}</span>
          </div>
          <div className={styles.traitActions}>
            <Button
              size="sm"
              disabled={indentReason !== null}
              title={indentReason ?? undefined}
              onClick={() => onRequestConfirm({ kind: 'indent', uid: subject.uid })}
            >
              Prettier 格式化 · <span className="num">{refactorConfig.costs.formatIndent}</span> 点
            </Button>
          </div>
        </li>

        <li className={styles.traitItem}>
          <div className={styles.traitHeader}>
            <span className={styles.traitLabel}>作息</span>
            <span className={styles.traitValue}>{scheduleLabels[subject.traits.schedule]}</span>
            <span className={styles.effectTag}>{scheduleEffectText(subject.traits.schedule)}</span>
          </div>
          <div className={styles.traitActions}>
            <Button
              size="sm"
              disabled={scheduleReason !== null}
              title={scheduleReason ?? undefined}
              onClick={() => onRequestConfirm({ kind: 'schedule', uid: subject.uid })}
            >
              倒时差 · <span className="num">{refactorConfig.costs.flipSchedule}</span> 点
            </Button>
          </div>
        </li>

        <li className={styles.traitItem}>
          <div className={styles.traitHeader}>
            <span className={styles.traitLabel}>编辑器</span>
            <span className={styles.traitCode}>{subject.traits.editor}</span>
            <span className={styles.effectTag}>
              {editorEffectText(subject.traits.editor, subject.level)}
            </span>
          </div>
          <div className={styles.editorChips} role="group" aria-label="目标编辑器">
            {editors.map((ed) => {
              const isCurrent = ed === subject.traits.editor;
              const isSelected = !isCurrent && ed === targetEditor;
              return (
                <button
                  key={ed}
                  type="button"
                  aria-pressed={isSelected}
                  disabled={isCurrent || busyReason !== null}
                  title={isCurrent ? '已安装该编辑器' : (busyReason ?? undefined)}
                  className={cx(styles.editorChip, isSelected && styles.editorChipActive)}
                  onClick={() => onSelectEditor(ed)}
                >
                  {ed}
                </button>
              );
            })}
          </div>
          <div className={styles.traitActions}>
            <Button
              size="sm"
              disabled={randomReason !== null}
              title={randomReason ?? undefined}
              onClick={() => onRequestConfirm({ kind: 'editor-random', uid: subject.uid })}
            >
              随机重装 · <span className="num">{refactorConfig.costs.reinstallRandom}</span> 点
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={targetReason !== null}
              title={targetReason ?? undefined}
              onClick={() =>
                onRequestConfirm({
                  kind: 'editor-target',
                  uid: subject.uid,
                  editor: targetEditor,
                })
              }
            >
              指定安装 {targetEditor} ·{' '}
              <span className="num">{refactorConfig.costs.reinstallTarget}</span> 点
            </Button>
          </div>
        </li>
      </ul>
    </article>
  );
}

interface PairProgramCardProps {
  save: SaveV10;
  now: number;
  locked: readonly string[];
  working: readonly string[];
  mentor: Individual | undefined;
  junior: Individual | undefined;
  pairsRemaining: number;
  onPickMentor: () => void;
  onPickJunior: () => void;
  onClearMentor: () => void;
  onClearJunior: () => void;
  onStartPair: () => void;
}

function PairProgramCard({
  save,
  now,
  locked,
  working,
  mentor,
  junior,
  pairsRemaining,
  onPickMentor,
  onPickJunior,
  onClearMentor,
  onClearJunior,
  onStartPair,
}: PairProgramCardProps) {
  const preview =
    mentor !== undefined && junior !== undefined ? pairExpPreview(mentor, junior) : null;
  const blocked = pairBlockedReason(
    save,
    mentor?.uid ?? null,
    junior?.uid ?? null,
    now,
    locked,
  );

  return (
    <article className={styles.card} aria-label="结对走查">
      <Clip className={styles.clip} />
      <header className={styles.cardHead}>
        <h2 className={styles.cardTitle}>结对走查</h2>
        <span className={styles.cardQuota}>
          今日剩余{' '}
          <span className="num">
            {pairsRemaining} / {refactorConfig.dailyPairs}
          </span>{' '}
          次
        </span>
      </header>

      <div className={styles.pairSlots}>
        <PairSlot
          role="导师"
          emptyLabel="+ 选择导师"
          member={mentor}
          save={save}
          locked={locked}
          working={working}
          showCap={false}
          onPick={onPickMentor}
          onClear={onClearMentor}
        />
        <PairSlot
          role="新人"
          emptyLabel="+ 选择新人"
          member={junior}
          save={save}
          locked={locked}
          working={working}
          showCap
          onPick={onPickJunior}
          onClear={onClearJunior}
        />
      </div>

      <div className={styles.previewBox}>
        <div className={styles.previewLeft}>
          <span className={styles.previewLabel}>预计经验</span>
          {preview === null ? (
            <span className={styles.previewExp}>—</span>
          ) : (
            <>
              <span className={styles.previewExp}>+{preview.exp} EXP</span>
              {preview.sameFamily && <RarityStamp rarity="error" text="同栈 ×1.5" />}
            </>
          )}
        </div>
        {preview !== null && (
          <span className={styles.previewFormula}>
            {preview.sameFamily
              ? `基础 ${preview.baseExp} × ${refactorConfig.sameFamilyMultiplier}`
              : `基础 ${preview.baseExp}`}
          </span>
        )}
      </div>

      <div className={styles.pairActions}>
        <Button
          variant="primary"
          disabled={blocked !== null}
          title={blocked ?? undefined}
          onClick={onStartPair}
        >
          开始走查 · 剩余{' '}
          <span className="num">
            {pairsRemaining} / {refactorConfig.dailyPairs}
          </span>{' '}
          次
        </Button>
      </div>
    </article>
  );
}

interface PairSlotProps {
  role: string;
  emptyLabel: string;
  member: Individual | undefined;
  save: SaveV10;
  locked: readonly string[];
  working: readonly string[];
  showCap: boolean;
  onPick: () => void;
  onClear: () => void;
}

function PairSlot({
  role,
  emptyLabel,
  member,
  save,
  locked,
  working,
  showCap,
  onPick,
  onClear,
}: PairSlotProps) {
  if (member === undefined) {
    return (
      <div className={styles.roleBlock}>
        <div className={styles.roleHeader}>
          <span className={styles.roleTitle}>{role}</span>
        </div>
        <button type="button" className={styles.slotEmpty} onClick={onPick}>
          {emptyLabel}
        </button>
      </div>
    );
  }

  const creature = findCreature(member.creatureId);
  const tags = rosterTags(member.uid, save.team, save.defense, locked, working);
  const cap = levelCapOf(member);

  return (
    <div className={styles.roleBlock}>
      <div className={styles.roleHeader}>
        <span className={styles.roleTitle}>{role}</span>
      </div>
      <div className={styles.subjectBox}>
        <div className={styles.thumb}>
          <CreatureArt
            id={creature.id}
            size={creature.size}
            state="normal"
            shiny={member.shiny}
            stage={member.stage}
            scaleBySize={false}
          />
        </div>
        <div className={styles.subjectInfo}>
          <div className={styles.subjectNameRow}>
            <span className={styles.subjectName}>{creature.name}</span>
            {member.shiny && <span className={styles.shiny}>✦</span>}
            <FamilyLabel family={creature.family} />
          </div>
          <div className={styles.subjectMeta}>
            <span className="num">
              #{creature.id} · {versionOf(member.level, member.stage)}
              {showCap ? `（上限 Lv.${cap}）` : ''}
            </span>
            <StageStamp stage={member.stage} />
            {tags.map((tag) => (
              <span
                key={tag}
                className={cx(
                  styles.statusTag,
                  (tag === '打工中' || tag === '交换中') && styles.statusBusy,
                )}
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
        <div className={styles.slotBtns}>
          <Button size="sm" onClick={onPick}>
            更换
          </Button>
          <Button size="sm" onClick={onClear}>
            清空
          </Button>
        </div>
      </div>
    </div>
  );
}

interface CreaturePickModalProps {
  mode: PickMode;
  save: SaveV10;
  locked: readonly string[];
  working: readonly string[];
  mentor: Individual | undefined;
  junior: Individual | undefined;
  onPick: (uid: string) => void;
  onClose: () => void;
}

function CreaturePickModal({
  mode,
  save,
  locked,
  working,
  mentor,
  junior,
  onPick,
  onClose,
}: CreaturePickModalProps) {
  const [filter, setFilter] = useState<RosterFilter>(defaultRosterFilter);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set<string>());

  const groups = rosterGroups(save.collection, filter);
  const filtered =
    filter.query.trim() !== '' || filter.family !== 'all' || filter.rarity !== 'all';

  const modalTitle =
    mode === 'subject' ? '选择重构精灵' : mode === 'mentor' ? '选择导师' : '选择新人';

  const toggleGroup = (creatureId: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(creatureId)) {
        next.delete(creatureId);
      } else {
        next.add(creatureId);
      }
      return next;
    });
  };

  const disabledReasonFor = (item: Individual): string | null => {
    const busy = busyReasonOf(save, item.uid, locked);
    if (busy !== null) {
      return busy;
    }
    if (mode === 'mentor') {
      if (junior !== undefined && item.uid === junior.uid) {
        return '同一只精灵不能自导自演';
      }
      if (item.level <= 1) {
        return '导师等级必须高于新人';
      }
      if (junior !== undefined && item.level <= junior.level) {
        return '导师等级必须高于新人';
      }
    }
    if (mode === 'junior') {
      if (mentor !== undefined && item.uid === mentor.uid) {
        return '同一只精灵不能自导自演';
      }
      if (item.level >= levelCapOf(item)) {
        return '新人已达当前阶段等级上限';
      }
      if (mentor !== undefined && mentor.level <= item.level) {
        return '导师等级必须高于新人';
      }
    }
    return null;
  };

  const renderRow = (item: Individual, sub: boolean, more?: number) => {
    const creature = findCreature(item.creatureId);
    const reason = disabledReasonFor(item);
    return (
      <RosterRow
        key={item.uid}
        item={item}
        sub={sub}
        tags={rosterTags(item.uid, save.team, save.defense, locked, working)}
        note={
          <span className={styles.pickNote}>
            <FamilyLabel family={creature.family} />
            <span>
              {scheduleLabels[item.traits.schedule]} · {indentLabels[item.traits.indent]} ·{' '}
              <span className="num">{item.traits.editor}</span>
            </span>
          </span>
        }
        stack={
          more === undefined
            ? undefined
            : {
                more,
                open: expanded.has(item.creatureId),
                onToggle: () => toggleGroup(item.creatureId),
              }
        }
        actions={
          <Button
            size="sm"
            variant="primary"
            disabled={reason !== null}
            title={reason ?? undefined}
            onClick={() => onPick(item.uid)}
          >
            选这只
          </Button>
        }
      />
    );
  };

  return (
    <Modal open size="wide" title={modalTitle} onClose={onClose}>
      <RosterFilterBar value={filter} onChange={setFilter} />
      {groups.length === 0 ? (
        <div className={styles.noMatch}>
          <p className={styles.empty}>
            {filtered && save.collection.length > 0 ? '没有符合条件的精灵' : '没有可选的精灵'}
          </p>
          {filtered && save.collection.length > 0 && (
            <Button
              size="sm"
              onClick={() => setFilter({ ...defaultRosterFilter(), sort: filter.sort })}
            >
              清空筛选
            </Button>
          )}
        </div>
      ) : (
        <RosterList>
          {groups.map((group) => {
            const [best, ...rest] = group.items;
            return (
              <Fragment key={group.creatureId}>
                {renderRow(best, false, rest.length)}
                {expanded.has(group.creatureId) && rest.map((item) => renderRow(item, true))}
              </Fragment>
            );
          })}
        </RosterList>
      )}
    </Modal>
  );
}

interface RefactorConfirmModalProps {
  action: ConfirmState;
  save: SaveV10;
  locked: readonly string[];
  onConfirm: () => void;
  onClose: () => void;
}

interface ConfirmSummary {
  title: string;
  cost: number;
  beforeText: string;
  afterText: string;
  extraSkillName: string | null;
  blockedReason: string | null;
}

function confirmSummaryOf(
  action: ConfirmState,
  save: SaveV10,
  locked: readonly string[],
  ind: Individual,
): ConfirmSummary {
  if (action.kind === 'indent') {
    const from = ind.traits.indent;
    const to = oppositeIndent(from);
    return {
      title: 'Prettier 格式化',
      cost: refactorConfig.costs.formatIndent,
      beforeText: `${indentLabels[from]}（${indentEffectText(from)}）`,
      afterText: `${indentLabels[to]}（${indentEffectText(to)}）`,
      extraSkillName: null,
      blockedReason: formatIndentBlockedReason(save, ind.uid, locked),
    };
  }
  if (action.kind === 'schedule') {
    const from = ind.traits.schedule;
    const to = oppositeSchedule(from);
    return {
      title: '倒时差',
      cost: refactorConfig.costs.flipSchedule,
      beforeText: `${scheduleLabels[from]}（${scheduleEffectText(from)}）`,
      afterText: `${scheduleLabels[to]}（${scheduleEffectText(to)}）`,
      extraSkillName: null,
      blockedReason: flipScheduleBlockedReason(save, ind.uid, locked),
    };
  }
  if (action.kind === 'editor-random') {
    const others = editors.filter((ed) => ed !== ind.traits.editor).join(' / ');
    return {
      title: '随机重装 IDE',
      cost: refactorConfig.costs.reinstallRandom,
      beforeText: `${ind.traits.editor}（${editorEffectText(ind.traits.editor, ind.level)}）`,
      afterText: `其余随机（${others}）`,
      extraSkillName: null,
      blockedReason: reinstallEditorBlockedReason(save, ind.uid, null, locked),
    };
  }
  const skillId = traitConfig.editorSkill[action.editor];
  const extraSkillName =
    ind.level >= traitConfig.editorSkillLevel && !ind.learned.includes(skillId)
      ? findSkill(skillId).name
      : null;
  return {
    title: '指定安装 IDE',
    cost: refactorConfig.costs.reinstallTarget,
    beforeText: `${ind.traits.editor}（${editorEffectText(ind.traits.editor, ind.level)}）`,
    afterText: `${action.editor}（${editorEffectText(action.editor, ind.level)}）`,
    extraSkillName,
    blockedReason: reinstallEditorBlockedReason(save, ind.uid, action.editor, locked),
  };
}

function RefactorConfirmModal({
  action,
  save,
  locked,
  onConfirm,
  onClose,
}: RefactorConfirmModalProps) {
  const ind = save.collection.find((item) => item.uid === action.uid);
  if (ind === undefined) {
    return null;
  }

  const creature = findCreature(ind.creatureId);
  const { title, cost, beforeText, afterText, extraSkillName, blockedReason } = confirmSummaryOf(
    action,
    save,
    locked,
    ind,
  );
  const remainingAfter = save.supplies.points - cost;

  return (
    <Modal
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button
            variant="primary"
            disabled={blockedReason !== null}
            title={blockedReason ?? undefined}
            onClick={onConfirm}
          >
            确认 · <span className="num">{cost}</span> 点
          </Button>
        </>
      }
    >
      <table className={styles.confirmTable}>
        <tbody>
          <tr>
            <th>精灵</th>
            <td>
              {creature.name}{' '}
              <span className="num">{versionOf(ind.level, ind.stage)}</span>
            </td>
          </tr>
          <tr>
            <th>变更前</th>
            <td>{beforeText}</td>
          </tr>
          <tr>
            <th>变更后</th>
            <td className={styles.diffAfter}>{afterText}</td>
          </tr>
          {extraSkillName !== null && (
            <tr>
              <th>新学技能</th>
              <td className={styles.diffAfter}>{extraSkillName}</td>
            </tr>
          )}
          <tr>
            <th>消耗复用点</th>
            <td>
              <span className={cx('num', styles.costStrong)}>{cost} 点</span>
              <span className={styles.diffArrow}>·</span>
              <span className="num">
                {save.supplies.points} → {Math.max(0, remainingAfter)}
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </Modal>
  );
}
