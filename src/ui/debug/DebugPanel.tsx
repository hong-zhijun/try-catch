import { useEffect, useState, useSyncExternalStore } from 'react';
import { creatures } from '../../data/creatures';
import { areas } from '../../data/areas';
import { locations } from '../../data/locations';
import type { LocationId } from '../../data/types';
import { versionOf } from '../../core/individual';
import { findCreature } from '../../core/spawn';
import { findSkill } from '../../core/stats';
import { formatClock, formatClockSec, localParts, parseLocalDateTime } from '../../core/time';
import { gameClock, gameStore, useGame } from '../../state/game-store';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { useToast } from '../components/toast/useToast';
import { cx } from '../cx';
import styles from './DebugPanel.module.css';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const SPEEDS = [1, 60, 600];
/** 断点 768px 以上才显示，即宽于 768px。 */
const WIDE_QUERY = '(min-width: 769px)';

/**
 * 开发用调试面板：只在开发环境、电脑宽度下出现，按反引号键开关，固定在右下角。
 * 改的是游戏时钟和世界；刷新页面后游戏时钟回到真实时间。
 */
export function DebugPanel() {
  const wide = useSyncExternalStore(subscribeWide, isWide, () => false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === '`' && !isTypingTarget(e.target)) {
        setOpen((value) => !value);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!wide || !open) {
    return null;
  }
  return <Panel />;
}

function Panel() {
  const now = useGame((s) => s.now);
  const nextShiny = useGame((s) => s.nextShiny);
  const forceHold = useGame((s) => s.forceHold);
  const debug = useGame((s) => s.debug);
  const toast = useToast();
  // 时间输入框：没有编辑时跟随游戏时间，编辑后保留输入，点 set 或做其他动作后回到跟随
  const [draft, setDraft] = useState<string | null>(null);
  const [place, setPlace] = useState<LocationId>('workspace');
  const [creatureId, setCreatureId] = useState(creatures[0].id);
  const [resetOpen, setResetOpen] = useState(false);
  const [allLevel, setAllLevel] = useState('30');
  const [expAmount, setExpAmount] = useState('100');
  const [cloneCount, setCloneCount] = useState('3');

  const speed = gameClock.getSpeed();
  const timeValue = draft ?? `${localParts(now).date}T${formatClock(now)}`;
  const [year, month, day] = localParts(now).date.split('-').map(Number);
  const docNo = `捕字〔${year}〕1 号`;
  const dateText = `${year} 年 ${month} 月 ${day} 日`;

  /** 执行一个调试动作，之后时间输入框跟随游戏时间。 */
  const act = (run: () => void) => () => {
    run();
    setDraft(null);
  };

  const applyTime = () => {
    const ms = parseLocalDateTime(timeValue);
    if (ms === null) {
      return;
    }
    debug.setTime(ms);
    setDraft(null);
  };

  /** 队伍第一只加经验：升级、学技能、进化都用 Toast 提示，和战斗结算走同一套规则。 */
  const giveLeaderExp = () => {
    const { save } = gameStore.getState();
    const leader = save.collection.find((item) => item.uid === save.team[0]);
    const amount = Number.parseInt(expAmount, 10);
    if (leader === undefined || Number.isNaN(amount) || amount < 1) {
      return;
    }
    const name = findCreature(leader.creatureId).name;
    for (const report of debug.giveExp(amount)) {
      toast({ type: 'info', title: `${name} 获得 ${report.expGained} 经验` });
      const top = report.levelsGained.at(-1);
      if (top !== undefined) {
        const learned = report.newSkills.map((id) => `「${findSkill(id).name}」`).join(' ');
        toast({
          type: 'success',
          title: `${name} 升到 ${versionOf(top, leader.stage)}`,
          text: learned === '' ? undefined : `学会了 ${learned}`,
        });
      }
      if (report.evolvedTo !== null) {
        toast({ type: 'success', title: `进化成了 ${findCreature(report.evolvedTo).name}` });
      }
    }
  };

  /** 复制队伍第一只的同种个体（B5，用来测合并）：不进队伍，最多 10 只。 */
  const cloneLeader = () => {
    const { save } = gameStore.getState();
    const leader = save.collection.find((item) => item.uid === save.team[0]);
    const count = Number.parseInt(cloneCount, 10);
    if (leader === undefined || Number.isNaN(count) || count < 1) {
      return;
    }
    const copies = Math.min(10, count);
    debug.cloneTeamLeader(copies);
    toast({
      type: 'info',
      title: `复制了 ${copies} 只 ${findCreature(leader.creatureId).name}`,
      text: '没有进队伍，在履历表里可以合并分支。',
    });
  };

  const confirmReset = () => {
    debug.resetSave();
    setResetOpen(false);
    toast({ type: 'success', title: '存档已重置', text: '回到开局状态。' });
  };

  return (
    <aside className={styles.panel} aria-label="调试面板">
      <div className={styles.title}>$ debug</div>
      <div className={styles.line}>
        now {localParts(now).date} {formatClockSec(now)} · speed ×{speed}
      </div>

      <div className={styles.row}>
        time
        <input type="datetime-local" value={timeValue} onChange={(e) => setDraft(e.target.value)} />
        <button type="button" onClick={applyTime}>
          set
        </button>
        <button type="button" onClick={act(() => debug.resetClock())}>
          real
        </button>
      </div>

      <div className={styles.row}>
        <button type="button" onClick={act(() => debug.advance(10 * MINUTE_MS))}>
          +10m
        </button>
        <button type="button" onClick={act(() => debug.advance(HOUR_MS))}>
          +1h
        </button>
        speed
        {SPEEDS.map((value) => (
          <button
            key={value}
            type="button"
            className={cx(speed === value && styles.on)}
            onClick={act(() => debug.setSpeed(value))}
          >
            ×{value}
          </button>
        ))}
      </div>

      <div className={styles.row}>
        spawn
        <select
          value={place}
          onChange={(e) => {
            const found = areas
              .flatMap((area) => area.locations)
              .find((id) => id === e.target.value);
            if (found) {
              setPlace(found);
            }
          }}
        >
          {areas.map((area) => (
            <optgroup key={area.id} label={area.name}>
              {area.locations.map((id) => (
                <option key={id} value={id}>
                  {locations[id].name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <select value={creatureId} onChange={(e) => setCreatureId(e.target.value)}>
          {creatures.map((c) => (
            <option key={c.id} value={c.id}>
              {c.id} {c.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={styles.on}
          onClick={act(() => debug.forceSpawn(place, creatureId))}
        >
          go
        </button>
      </div>

      <div className={styles.row}>
        <button
          type="button"
          className={nextShiny ? styles.on : styles.warn}
          onClick={act(() => debug.setNextShiny(!nextShiny))}
        >
          next shiny: {nextShiny ? 'on' : 'off'}
        </button>
        <button
          type="button"
          className={forceHold ? styles.on : styles.warn}
          onClick={act(() => debug.setForceHold(!forceHold))}
        >
          按住判定必定成功: {forceHold ? 'on' : 'off'}
        </button>
        <button type="button" className={styles.warn} onClick={act(() => debug.clearEncounters())}>
          clear encounters
        </button>
        <button type="button" className={styles.danger} onClick={() => setResetOpen(true)}>
          reset save
        </button>
      </div>

      <div className={styles.row}>
        我方全部设为 Lv.
        <input
          type="number"
          min={1}
          max={60}
          value={allLevel}
          onChange={(e) => setAllLevel(e.target.value)}
        />
        <button
          type="button"
          onClick={() => {
            const level = Number.parseInt(allLevel, 10);
            if (!Number.isNaN(level)) {
              debug.setCollectionLevel(level);
            }
          }}
        >
          设置
        </button>
      </div>

      <div className={styles.row}>
        队伍第一只 +经验
        <input
          type="number"
          min={1}
          value={expAmount}
          onChange={(e) => setExpAmount(e.target.value)}
        />
        <button type="button" onClick={giveLeaderExp}>
          加经验
        </button>
      </div>

      <div className={styles.row}>
        复制第一只队员
        <input
          type="number"
          min={1}
          max={10}
          value={cloneCount}
          onChange={(e) => setCloneCount(e.target.value)}
        />
        <button type="button" onClick={cloneLeader}>
          复制
        </button>
      </div>

      <div className={styles.row}>
        <button type="button" onClick={act(() => debug.markAllCaught())}>
          图鉴全部记为已捕获
        </button>
      </div>

      {/* 09 文档：捕获块和领用的调试 */}
      <div className={styles.row}>
        <button type="button" onClick={act(() => debug.addSupplies(10, 100))}>
          捕获块各 +10、复用点 +100
        </button>
        <button type="button" onClick={act(() => debug.resetClaim())}>
          今天可以再领一次
        </button>
      </div>

      {/* 10 文档 G8：道馆次数 */}
      <div className={styles.row}>
        <button type="button" onClick={act(() => debug.resetGymUsage())}>
          重置道馆次数
        </button>
      </div>

      {/* 11 文档 W39：派遣 */}
      <div className={styles.row}>
        <button type="button" onClick={act(() => debug.rerollDispatchBoard())}>
          重刷今天的工单
        </button>
        <button type="button" onClick={act(() => debug.finishDispatchJobs())}>
          进行中的工单立刻干完
        </button>
      </div>

      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        variant="notice"
        title="关于重置存档的通知"
        docNo={docNo}
        signer="捕获登记处"
        date={dateText}
        footer={
          <>
            <Button onClick={() => setResetOpen(false)}>取消</Button>
            <Button variant="primary" onClick={confirmReset}>
              重置存档
            </Button>
          </>
        }
      >
        <p>重置后，图鉴、已捕获的全部精灵和捕获记录都会被清空，无法恢复。</p>
        <p>确认重置的，请点击「重置存档」。</p>
      </Modal>
    </aside>
  );
}

function subscribeWide(onChange: () => void): () => void {
  const media = window.matchMedia(WIDE_QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function isWide(): boolean {
  return window.matchMedia(WIDE_QUERY).matches;
}

/** 正在输入文字时不响应反引号键。 */
function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}
