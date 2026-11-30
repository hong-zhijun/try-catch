import { describe, expect, it } from 'vitest';
import { breakpointConfig, errorLines, fillerLines } from '../../../data/breakpoint-config';
import { captureConfig } from '../../../data/capture-config';
import { buildTrack, errorBand, errorRowRange, previewMs } from './breakpoint-view';

const TOTAL = breakpointConfig.trackLines;

describe('buildTrack', () => {
  it('一圈的行数等于 trackLines，行号从 firstLineNo 连续往下', () => {
    const rows = buildTrack({ start: 0.5, width: 0.1 }, 'bug');
    expect(rows).toHaveLength(TOTAL);
    expect(rows[0].no).toBe(breakpointConfig.firstLineNo);
    expect(rows[TOTAL - 1].no).toBe(breakpointConfig.firstLineNo + TOTAL - 1);
  });

  it('报错段：第一行是 throw，后面是调用栈，其余是普通代码', () => {
    // 6 / 24 = 0.25 → 第 6 行开始；宽 3 行 → 第 6、7、8 行
    const rows = buildTrack({ start: 6 / TOTAL, width: 3 / TOTAL }, 'office');
    expect(rows[6]).toMatchObject({ kind: 'error', text: errorLines.office.throwLine });
    expect(rows[7]).toMatchObject({ kind: 'stack', text: errorLines.office.stack[0] });
    expect(rows[8]).toMatchObject({ kind: 'stack', text: errorLines.office.stack[1] });
    expect(rows[5].kind).toBe('plain');
    expect(rows[9].kind).toBe('plain');
    expect(rows.filter((row) => row.kind !== 'plain')).toHaveLength(3);
  });

  it('调用栈比报错段短时循环取', () => {
    const rows = buildTrack({ start: 0, width: 5 / TOTAL }, 'life');
    const stack = errorLines.life.stack;
    expect(rows.slice(1, 5).map((row) => row.text)).toEqual([
      stack[0],
      stack[1],
      stack[0],
      stack[1],
    ]);
  });

  it('不同族群的 throw 文字不同', () => {
    const zone = { start: 0.4, width: 0.1 };
    const bug = buildTrack(zone, 'bug').find((row) => row.kind === 'error');
    const mystic = buildTrack(zone, 'mystic').find((row) => row.kind === 'error');
    expect(bug?.text).toBe(errorLines.bug.throwLine);
    expect(mystic?.text).toBe(errorLines.mystic.throwLine);
  });

  it('普通代码按行号循环取 fillerLines', () => {
    const rows = buildTrack({ start: 0.9, width: 0.05 }, 'stack');
    expect(rows[0].text).toBe(fillerLines[0]);
    expect(rows[fillerLines.length].text).toBe(fillerLines[0]);
  });
});

describe('errorRowRange', () => {
  it('不足一行时也至少占一行', () => {
    expect(errorRowRange({ start: 0.5, width: 0.001 })).toEqual({ first: 12, end: 13 });
  });

  it('贴着 0 和贴着 1 都不越界', () => {
    expect(errorRowRange({ start: 0, width: 0.08 })).toEqual({ first: 0, end: 2 });
    const tail = errorRowRange({ start: 0.92, width: 0.08 });
    expect(tail.end).toBe(TOTAL);
    expect(tail.first).toBeGreaterThanOrEqual(0);
  });

  it('跨行的小数位置向外取整', () => {
    // 0.3 × 24 = 7.2 → 7；(0.3 + 0.12) × 24 = 10.08 → 11
    expect(errorRowRange({ start: 0.3, width: 0.12 })).toEqual({ first: 7, end: 11 });
  });
});

describe('errorBand', () => {
  it('按精确值换算成行', () => {
    expect(errorBand({ start: 0.25, width: 0.125 })).toEqual({ top: 6, height: 3 });
  });
});

describe('previewMs', () => {
  const { visibleLines, cursorRow } = breakpointConfig;

  it('按露出的行数和滚动速度算', () => {
    // 断点在第 1 行、露 7 行：下面 5.5 行；一圈 24 行 2400ms → 每行 100ms
    expect(previewMs(2400, 7, 1)).toBeCloseTo(550);
  });

  it('满血 DEBUG：电脑端至少能提前 0.3 秒、手机端 0.25 秒看到报错段过来', () => {
    const debug = captureConfig.debug.oneWayMs;
    expect(previewMs(debug, visibleLines.desktop, cursorRow.desktop)).toBeGreaterThanOrEqual(300);
    expect(previewMs(debug, visibleLines.mobile, cursorRow.mobile)).toBeGreaterThanOrEqual(250);
  });

  it('断点行在可见区以内', () => {
    expect(cursorRow.desktop).toBeLessThan(visibleLines.desktop);
    expect(cursorRow.mobile).toBeLessThan(visibleLines.mobile);
  });
});

describe('buildTrack 的长相（11 文档 2.1）', () => {
  it('NaN 精：报错行写 NaN，其余行照常', () => {
    const rows = buildTrack({ start: 6 / TOTAL, width: 3 / TOTAL }, 'office', 'nan');
    expect(rows[6]).toMatchObject({ kind: 'error', text: 'NaN' });
    expect(rows[7]).toMatchObject({ kind: 'stack', text: errorLines.office.stack[0] });
    expect(rows[5].kind).toBe('plain');
  });

  it('普通的长相和不传一样', () => {
    const zone = { start: 0.4, width: 0.1 };
    expect(buildTrack(zone, 'bug', 'normal')).toEqual(buildTrack(zone, 'bug'));
  });
});
