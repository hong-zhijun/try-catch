import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import { pointerPos, type Zone } from '../../core/capture';
import styles from './Ruler.module.css';

export interface RulerProps {
  /** 显示用的判定区。 */
  zone: Zone;
  /** 判定区的颜色，用族群色。 */
  color: string;
  /** 指针单程时间（毫秒）。 */
  oneWayMs: number;
  /** 指针是否在移动，由外部状态机决定。 */
  running: boolean;
  /** 停笔时回调，参数是 0–1 的指针位置。 */
  onStop: (pos: number) => void;
  attemptsLeft: number;
  attemptsTotal: number;
  /** 不可用：不响应点击和空格。 */
  disabled?: boolean;
}

export interface RulerHandle {
  /** 按当前位置停笔，等同点击尺子。 */
  stop: () => void;
}

const IDLE_POSITION = 0;

/**
 * 直尺时机条（03 文档 2.8）。running 时用 requestAnimationFrame 驱动红笔指针，
 * 点击尺子、按空格或调用 stop() 都按当前位置回调 onStop。
 * 指针位置直接改 DOM，不逐帧 setState。
 */
export const Ruler = forwardRef<RulerHandle, RulerProps>(function Ruler(
  {
    zone,
    color,
    oneWayMs,
    running,
    onStop,
    attemptsLeft,
    attemptsTotal,
    disabled = false,
  },
  ref,
) {
  const nibRef = useRef<HTMLDivElement>(null);
  const positionRef = useRef(IDLE_POSITION);
  const onStopRef = useRef(onStop);

  useEffect(() => {
    onStopRef.current = onStop;
  });

  const stop = useCallback(() => {
    if (!running || disabled) {
      return;
    }
    onStopRef.current(positionRef.current);
  }, [running, disabled]);

  useImperativeHandle(ref, () => ({ stop }), [stop]);

  // 指针：动画计时用 performance.now，属于纯表现用途
  useEffect(() => {
    if (!running || disabled) {
      return;
    }
    const started = performance.now();
    let frame = 0;
    const tick = (): void => {
      const pos = pointerPos(performance.now() - started, oneWayMs);
      positionRef.current = pos;
      if (nibRef.current) {
        nibRef.current.style.left = `${pos * 100}%`;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running, disabled, oneWayMs]);

  // 空格停笔，只在指针移动时响应，并阻止页面滚动
  useEffect(() => {
    if (!running || disabled) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.code === 'Space') {
        e.preventDefault();
        stop();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [running, disabled, stop]);

  const tries = Array.from({ length: attemptsTotal }, (_, index) =>
    index < attemptsLeft ? '☐' : '☒',
  ).join(' ');

  return (
    <>
      <div
        className={styles.ruler}
        role="button"
        tabIndex={0}
        aria-label="点击停笔"
        aria-disabled={disabled || !running}
        onClick={stop}
      >
        <div
          className={styles.hl}
          style={{
            left: `${zone.start * 100}%`,
            width: `${zone.width * 100}%`,
            background: color,
          }}
        />
        <div ref={nibRef} className={styles.nib} />
      </div>
      <div className={styles.meta}>
        <span>点击尺子或按空格停笔</span>
        <span className={styles.tries}>剩余 {tries}</span>
      </div>
    </>
  );
});
