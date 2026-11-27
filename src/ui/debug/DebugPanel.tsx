import { useEffect, useState, useSyncExternalStore } from 'react';
import { creatures } from '../../data/creatures';
import { locations } from '../../data/locations';
import type { LocationId } from '../../data/types';
import { formatClock, formatClockSec, localParts, parseLocalDateTime } from '../../core/time';
import { gameClock, useGame } from '../../state/game-store';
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
  const debug = useGame((s) => s.debug);
  // 时间输入框：没有编辑时跟随游戏时间，编辑后保留输入，点 set 或做其他动作后回到跟随
  const [draft, setDraft] = useState<string | null>(null);
  const [place, setPlace] = useState<LocationId>('workspace');
  const [creatureId, setCreatureId] = useState(creatures[0].id);

  const speed = gameClock.getSpeed();
  const timeValue = draft ?? `${localParts(now).date}T${formatClock(now)}`;
  const placeList = Object.values(locations);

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
            const found = placeList.find((l) => l.id === e.target.value);
            if (found) {
              setPlace(found.id);
            }
          }}
        >
          {placeList.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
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
        <button type="button" className={styles.warn} onClick={act(() => debug.clearEncounters())}>
          clear encounters
        </button>
      </div>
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
