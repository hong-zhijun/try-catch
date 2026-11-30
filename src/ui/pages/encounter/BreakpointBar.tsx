import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  type CSSProperties,
} from 'react';
import { scrollPos, type Zone } from '../../../core/capture';
import type { BarLook } from '../../../core/specials';
import { breakpointConfig } from '../../../data/breakpoint-config';
import type { FamilyId } from '../../../data/types';
import { cx } from '../../cx';
import { usePaused } from '../../pause';
import { buildTrack, errorBand } from './breakpoint-view';
import styles from './BreakpointBar.module.css';

export interface BreakpointBarProps {
  /** 显示用的判定区（报错段画在这里；差一虫真正的判定区由调用方经 hitZone 换算）。 */
  zone: Zone;
  /** 精灵的族群：决定 throw 那行写什么。 */
  family: FamilyId;
  /** 滚完一圈的毫秒数（captureParams 的 oneWayMs）。 */
  oneWayMs: number;
  /** 代码是否在滚，由外部状态机决定。停下时停在原位不动。 */
  running: boolean;
  /**
   * 打断点时回调：参数是 0–1 的滚动位置，和这一轮已经滚过的毫秒数（暂停不计；光标萤的亮灭按它算）。
   */
  onStop: (pos: number, elapsedMs: number) => void;
  attemptsLeft: number;
  attemptsTotal: number;
  /** 打完断点后断点行闪一下：命中闪黄，没命中不闪；null 不闪。 */
  mark?: 'hit' | 'miss' | null;
  /** 不可用：不响应点击和空格。 */
  disabled?: boolean;
  /** 长相（11 文档 2.1）：nan 不画报错段、报错行写 NaN；white 代码窗口整片白。不传是普通的。 */
  look?: BarLook;
  /** 滚到的位置（0–1），按这一轮已经滚过的毫秒数算。不传用 scrollPos（单步蜗传 barPos）。 */
  posOf?: (elapsedMs: number) => number;
  /** 报错段这一刻亮不亮（光标萤）。不传恒为亮。每帧只改一个样式变量，不逐帧 setState。 */
  bandOn?: (elapsedMs: number) => boolean;
}

export interface BreakpointBarHandle {
  /** 按当前位置打断点，等同点击代码窗口。 */
  stop: () => void;
}

const TRACK = breakpointConfig.trackLines;

/** 每帧要改的几个元素：代码内容层、小地图上的可见区滑块和断点指针。 */
interface Movers {
  content: HTMLDivElement | null;
  thumb: HTMLDivElement | null;
  head: HTMLDivElement | null;
}

/**
 * 滚到位置 pos：把一圈里 pos 那一点对到断点行的中线上（单位是行，乘行高在 CSS 里做；中间那一遍是第 2 圈）；
 * 小地图上的断点指针放在 pos，可见区滑块从断点行往上数 cursor + 0.5 行开始。
 */
function placeAt({ content, thumb, head }: Movers, pos: number): void {
  if (content !== null) {
    const shift = 0.5 - TRACK - pos * TRACK;
    content.style.transform = `translateY(calc(var(--line) * (var(--cursor) + ${shift})))`;
  }
  if (head !== null) {
    head.style.top = `${pos * 100}%`;
  }
  if (thumb !== null) {
    thumb.style.top = `calc(${pos * 100}% - (var(--cursor) + 0.5) * ${100 / TRACK}%)`;
  }
}

/**
 * 打断点条（U3，取代直尺时机条）：一段代码往上滚，靠上的一行是断点（红点、虚线），下面多露几行好提前看到报错段。
 * 右边是滚动条小地图：整圈的缩略、报错段的红标记和断点的位置，和原来看整把尺子一样能预判。
 * 报错段（红色高亮带）滚到断点行时点代码窗口、按空格或调用 stop() 打断点，回调当前滚动位置。
 * 滚动直接改内容层的 transform，不逐帧 setState；内容铺三遍，滚过一圈时无缝接上。
 */
export const BreakpointBar = forwardRef<BreakpointBarHandle, BreakpointBarProps>(
  function BreakpointBar(
    {
      zone,
      family,
      oneWayMs,
      running,
      onStop,
      attemptsLeft,
      attemptsTotal,
      mark = null,
      disabled = false,
      look = 'normal',
      posOf,
      bandOn,
    },
    ref,
  ) {
    const windowRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const thumbRef = useRef<HTMLDivElement>(null);
    const headRef = useRef<HTMLDivElement>(null);
    const positionRef = useRef(0);
    /** 已经滚过的时间。暂停时保存下来，恢复后从这里继续。 */
    const elapsedRef = useRef(0);
    /** 最近一帧的已滚过时间，打断点时和位置一起交给 onStop。 */
    const elapsedNowRef = useRef(0);
    const paused = usePaused();
    const onStopRef = useRef(onStop);
    const posOfRef = useRef(posOf);
    const bandOnRef = useRef(bandOn);
    /** 报错段上一次写进窗口的显隐，没变就不再写样式。 */
    const bandShownRef = useRef<boolean | null>(null);

    useEffect(() => {
      onStopRef.current = onStop;
      posOfRef.current = posOf;
      bandOnRef.current = bandOn;
    });

    const rows = useMemo(() => buildTrack(zone, family, look), [zone, family, look]);
    const band = errorBand(zone);

    // 第一次画出来时放在 0（报错段在下面，往上滚过来）
    useLayoutEffect(() => {
      placeAt(
        { content: contentRef.current, thumb: thumbRef.current, head: headRef.current },
        positionRef.current,
      );
    }, []);

    const stop = useCallback(() => {
      if (!running || disabled || paused) {
        return;
      }
      onStopRef.current(positionRef.current, elapsedNowRef.current);
    }, [running, disabled, paused]);

    useImperativeHandle(ref, () => ({ stop }), [stop]);

    // 滚动：动画计时用 performance.now，属于纯表现用途。
    // 暂停时停掉 requestAnimationFrame 并记下滚过的时间，恢复后接着滚；停下（running 为 false）时停在原位。
    useEffect(() => {
      if (!running || disabled || paused) {
        return;
      }
      const started = performance.now() - elapsedRef.current;
      let frame = 0;
      const tick = (): void => {
        const elapsed = performance.now() - started;
        const posFn = posOfRef.current;
        const pos = posFn === undefined ? scrollPos(elapsed, oneWayMs) : posFn(elapsed);
        positionRef.current = pos;
        elapsedNowRef.current = elapsed;
        placeAt(
          { content: contentRef.current, thumb: thumbRef.current, head: headRef.current },
          pos,
        );
        // 光标萤的报错段亮灭：只改窗口上的一个样式变量（代码窗口和小地图的报错标记都看它），变了才写
        const bandFn = bandOnRef.current;
        if (bandFn !== undefined) {
          const shown = bandFn(elapsed);
          if (shown !== bandShownRef.current) {
            bandShownRef.current = shown;
            windowRef.current?.style.setProperty('--band-visibility', shown ? 'visible' : 'hidden');
            // 报错行的红字也跟着灭（看起来和普通代码一样），免得灭着时还看得出报错行、以为打中了却不算
            if (windowRef.current !== null) {
              windowRef.current.dataset.band = shown ? 'on' : 'off';
            }
          }
        }
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
      return () => {
        cancelAnimationFrame(frame);
        elapsedRef.current = performance.now() - started;
      };
    }, [running, disabled, oneWayMs, paused]);

    // 空格打断点，只在滚动时响应，并阻止页面滚动；暂停时不响应
    useEffect(() => {
      if (!running || disabled || paused) {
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
    }, [running, disabled, paused, stop]);

    const tries = Array.from({ length: attemptsTotal }, (_, index) =>
      index < attemptsLeft ? '☐' : '☒',
    ).join(' ');

    const vars = {
      '--visible': breakpointConfig.visibleLines.desktop,
      '--visible-sm': breakpointConfig.visibleLines.mobile,
      '--cursor-lg': breakpointConfig.cursorRow.desktop,
      '--cursor-sm': breakpointConfig.cursorRow.mobile,
      '--track': TRACK,
    } as CSSProperties;

    /** 一圈代码；铺三遍（上一圈、这一圈、下一圈）。NaN 精不画报错段（红色高亮带）。 */
    const lap = (copy: number) => (
      <div key={copy} className={styles.lap} aria-hidden="true">
        {look !== 'nan' && (
          <div
            className={styles.band}
            style={{
              top: `calc(var(--line) * ${band.top})`,
              height: `calc(var(--line) * ${band.height})`,
            }}
          />
        )}
        {rows.map((row) => (
          <div key={row.no} className={cx(styles.row, styles[row.kind])}>
            <span className={styles.no}>{row.no}</span>
            <span className={styles.text}>{row.text}</span>
          </div>
        ))}
      </div>
    );

    return (
      <>
        <div
          ref={windowRef}
          className={cx(
            styles.window,
            (disabled || !running) && styles.idle,
            look === 'white' && styles.blank,
          )}
          style={vars}
          role="button"
          tabIndex={0}
          aria-label="打断点"
          aria-disabled={disabled || !running}
          onClick={stop}
        >
          <div ref={contentRef} className={styles.content}>
            {[0, 1, 2].map(lap)}
          </div>
          {/* 断点行：固定在窗口里，红点加上下两条虚线；打完断点后命中闪黄 */}
          <div className={cx(styles.cursor, mark === 'hit' && styles.hit)}>
            <span className={styles.dot} />
          </div>
          {/* 滚动条小地图（U3 补充）：整圈代码的缩略，红标记是报错段，滑块是看得到的那几行，横线是断点 */}
          <div className={styles.map} aria-hidden="true">
            {look !== 'nan' && (
              <div
                className={styles.mapMark}
                style={{ top: `${zone.start * 100}%`, height: `${zone.width * 100}%` }}
              />
            )}
            <div ref={thumbRef} className={styles.mapThumb} />
            <div ref={headRef} className={styles.mapHead} />
          </div>
        </div>
        <div className={styles.meta}>
          <span>
            报错行滚到 <span className={styles.hintDot}>●</span> 时点「打断点」
            <span className={styles.kbd}>，或按空格</span>
          </span>
          <span className={styles.tries}>剩余 {tries}</span>
        </div>
      </>
    );
  },
);
